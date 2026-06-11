import { createServerFn } from "@tanstack/react-start";
import { buildProspects, type ProspectsResult, type SumbleProspect } from "./sumble.server";
import { enrichPerson, searchPeople } from "./apollo.server";
import {
  buildContacts,
  addContactRow,
  appendSheetRows,
  ensureTab,
  TAB_NAMES,
  SUMBLE_PROSPECT_HEADERS,
} from "./sheets.server";

const today = () => new Date().toISOString().split("T")[0];

function prospectLogRow(p: SumbleProspect, focus: string, status: string, email = ""): string[] {
  return [
    today(),
    focus,
    p.industry || "",
    p.name,
    p.title || "",
    p.jobLevel || "",
    p.company,
    p.companyDomain || "",
    p.location || "",
    p.linkedinUrl || "",
    status,
    email,
  ];
}

// ── Apollo attribute-search mode ─────────────────────────────────
// When no focus/industry anchor is given, Sumble can't search (it discovers
// companies BY technology). Instead search Apollo by people attributes —
// role / seniority / company-size / country — which Apollo supports natively.
interface ProspectInput {
  focus: string;
  jobLevels?: string[];
  jobFunctions?: string[];
  countries?: string[];
  industry?: string;
  sizes?: string[];
  companyLimit?: number;
  perCompany?: number;
}

const SENIORITY_TO_APOLLO: Record<string, string> = {
  "C-Team": "c_suite", VP: "vp", Director: "director", Manager: "manager", Senior: "senior",
};
// Apollo organization_num_employees_ranges expects "min,max" strings.
const SIZE_TO_APOLLO_RANGE: Record<string, string> = {
  micro: "1,9", smb: "10,250", mid_market: "251,1000", enterprise: "1001,1000000",
};

async function apolloAttributeSearch(data: ProspectInput): Promise<ProspectsResult> {
  const titles = (data.jobFunctions || []).map((s) => s.trim()).filter(Boolean);
  const seniorities = (data.jobLevels || []).map((l) => SENIORITY_TO_APOLLO[l]).filter(Boolean);
  const employeeRanges = (data.sizes || []).map((s) => SIZE_TO_APOLLO_RANGE[s]).filter(Boolean);
  const locations = (data.countries || []).map((s) => s.trim()).filter(Boolean);

  if (!titles.length && !seniorities.length && !employeeRanges.length && !locations.length) {
    return {
      found: false,
      prospects: [],
      error: "Add a focus/industry, or at least one of role, seniority, company size, or country.",
    };
  }

  const perPage = Math.min(100, Math.max(5, (data.companyLimit ?? 5) * (data.perCompany ?? 5)));
  let res;
  try {
    res = await searchPeople({ titles, seniorities, locations, employeeRanges, perPage });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    if (/APOLLO_API_KEY/.test(msg)) return { found: false, prospects: [], error: "APOLLO_API_KEY is not configured." };
    return { found: false, prospects: [], error: "Apollo search failed — see console." };
  }
  if (res.accessDenied) {
    return { found: false, prospects: [], error: res.error || "Apollo people-search isn't accessible on this plan." };
  }
  // Apollo results are obfuscated (first name + title + company + id); the Apollo
  // id lets us reveal full contact info on add (enrichPerson by id).
  const prospects: SumbleProspect[] = res.people.map((p) => ({
    name: p.firstName,
    title: p.title,
    company: p.company,
    apolloId: p.id,
  }));
  const companies = new Set(prospects.map((p) => p.company.toLowerCase()).filter(Boolean));
  return { found: true, prospects, focusResolved: "Apollo people search", companiesScanned: companies.size };
}

// Find people to expand the network. With a focus/industry it uses Sumble
// (technographic); with none it uses Apollo (people attributes). Logs found
// prospects to the Sumble Prospects tab.
export const findProspects = createServerFn({ method: "POST" })
  .inputValidator((data: ProspectInput) => data)
  .handler(async ({ data }): Promise<ProspectsResult> => {
    const hasAnchor = !!(data.focus?.trim() || data.industry?.trim());
    try {
      const res = hasAnchor ? await buildProspects(data) : await apolloAttributeSearch(data);
      // Log everything found (audit trail), best-effort.
      const logTerm = data.focus?.trim() || data.industry?.trim() || res.focusResolved || "Apollo search";
      if (res.found && res.prospects.length > 0) {
        try {
          await ensureTab(TAB_NAMES.sumbleProspects, SUMBLE_PROSPECT_HEADERS);
          await appendSheetRows(
            TAB_NAMES.sumbleProspects,
            res.prospects.map((p) => prospectLogRow(p, logTerm, "Found")),
          );
        } catch (e) {
          console.error("[prospects] log-found failed:", e);
        }
      }
      return res;
    } catch (err) {
      console.error("[prospects] findProspects failed:", err);
      return { found: false, error: err instanceof Error ? err.message : "Prospect search failed", prospects: [] };
    }
  });

export interface AddProspectsResult {
  success: boolean;
  added: number;
  duplicates: number;
  enriched: number;
  failed: number;
  error?: string;
}

// Enrich selected prospects via Apollo and add them as COLD contacts.
// Dedupes against existing contact emails. Logs each add to Sumble Prospects.
export const addProspectsToContacts = createServerFn({ method: "POST" })
  .inputValidator((data: { prospects: SumbleProspect[]; focus?: string }) => data)
  .handler(async ({ data }): Promise<AddProspectsResult> => {
    const result: AddProspectsResult = { success: true, added: 0, duplicates: 0, enriched: 0, failed: 0 };
    if (!data.prospects?.length) return result;

    // Existing emails for dedupe.
    let existing = new Set<string>();
    try {
      const contacts = await buildContacts();
      existing = new Set(
        contacts.flatMap((c) => (c.email || "").split(";").map((e) => e.trim().toLowerCase())).filter(Boolean),
      );
    } catch {
      /* if we can't read contacts, proceed without dedupe */
    }

    const logRows: string[][] = [];
    const seen = new Set<string>();

    for (const p of data.prospects) {
      // Apollo enrichment (email/phone/location/title) from name + company + LinkedIn.
      let email = "";
      let phone = "";
      let location = p.location || "";
      let title = p.title || "";
      let revealedName = "";
      const company = p.company || "";
      try {
        // Apollo-sourced prospects carry an id → reveal by id (exact). Sumble-sourced
        // ones enrich by name + company + LinkedIn.
        const parts = p.name.trim().split(/\s+/);
        const r = p.apolloId
          ? await enrichPerson({ id: p.apolloId, organizationName: company || undefined })
          : await enrichPerson({
              firstName: parts[0] || undefined,
              lastName: parts.slice(1).join(" ") || undefined,
              organizationName: company || undefined,
              linkedinUrl: p.linkedinUrl || undefined,
            });
        if (r.found) {
          result.enriched++;
          email = r.email || "";
          phone = r.phone || "";
          title = title || r.title || "";
          revealedName = r.name || "";
          const city = [r.city, r.state].filter(Boolean).join(", ");
          if (city) location = city;
        }
      } catch (e) {
        console.error("[prospects] enrich failed for", p.name, e);
      }

      const key = email.trim().toLowerCase();
      if (key && (existing.has(key) || seen.has(key))) {
        result.duplicates++;
        continue;
      }
      if (key) seen.add(key);

      try {
        await addContactRow({
          name: revealedName || p.name,
          role: title,
          company,
          email,
          phone,
          location,
          prime: "",
          sector: p.industry || "",
          temperature: "Cold", // new prospects always enter Cold
        });
        result.added++;
        logRows.push(prospectLogRow(p, data.focus || "", "Added", email));
      } catch (e) {
        console.error("[prospects] add failed for", p.name, e);
        result.failed++;
      }
    }

    // Log the adds to the Sumble Prospects tab (best-effort).
    if (logRows.length > 0) {
      try {
        await ensureTab(TAB_NAMES.sumbleProspects, SUMBLE_PROSPECT_HEADERS);
        await appendSheetRows(TAB_NAMES.sumbleProspects, logRows);
      } catch (e) {
        console.error("[prospects] log-added failed:", e);
      }
    }

    return result;
  });
