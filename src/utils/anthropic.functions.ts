import { createServerFn } from "@tanstack/react-start";
import {
  draftEmail as runDraftEmail,
  scanSignals as runScanSignals,
  type EmailDraftResult,
  type SignalScanResult,
  type SignalPerson,
  type SignalRecommendation,
  type SignalAwarenessItem,
} from "./anthropic.server";
import {
  buildContacts,
  buildPortfolioCompanies,
  fetchSheetTab,
  appendSheetRows,
  ensureTab,
  TAB_NAMES,
  SIGNAL_HEADERS,
} from "./sheets.server";

// Draft an outreach email with Claude. Runs server-side so the API key stays secret.
export const draftEmail = createServerFn({ method: "POST" })
  .inputValidator((data: {
    contactName: string;
    contactTitle?: string;
    contactCompany?: string;
    contactSector?: string;
    purpose: string;
    tone?: string;
    notes?: string;
    history?: string[];
    senderName?: string;
    senderOrg?: string;
  }) => data)
  .handler(async ({ data }): Promise<EmailDraftResult> => {
    try {
      return await runDraftEmail(data);
    } catch (err) {
      console.error("[anthropic] draftEmail failed:", err);
      return { found: false, error: err instanceof Error ? err.message : "Draft failed" };
    }
  });

const STRENGTH_BY_TEMPERATURE: Record<string, string> = {
  Hot: "strong",
  Warm: "medium",
  Cold: "weak",
};

// ── Signal persistence (Google Sheet "Signals" tab) ──────────────

interface StoredSignal {
  id: string;
  dateFound: string;
  type: "recommendation" | "awareness";
  status: string;
  person: string;
  company: string;
  email: string;
  category: string;
  signal: string;
  sourceUrl: string;
  subject: string;
  body: string;
  relevance: number;
  justification: string;
  urgency: string;
  timing: string;
}

// Stable identity for a signal so re-scans don't store the same item twice.
// Anchored on who + (source URL or signal text) so the same news for the same
// person collapses to one row even if Claude phrases it slightly differently.
function signalId(type: string, who: string, what: string): string {
  const key = `${type}|${who.toLowerCase().trim()}|${what.toLowerCase().trim().slice(0, 200)}`;
  // FNV-1a 32-bit → hex, kept compact for the cell.
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function storedFromRec(r: SignalRecommendation, dateFound: string): StoredSignal {
  const who = r.email || r.person || "";
  return {
    id: signalId("recommendation", who, r.sourceUrl || r.signal || ""),
    dateFound,
    type: "recommendation",
    status: "New",
    person: r.person || "",
    company: r.company || "",
    email: r.email || "",
    category: r.category || "",
    signal: r.signal || "",
    sourceUrl: r.sourceUrl || "",
    subject: r.subject || "",
    body: r.body || "",
    relevance: r.relevance ?? 0,
    justification: r.justification || "",
    urgency: String(r.urgency || ""),
    timing: r.timing || "",
  };
}

function storedFromAwareness(a: SignalAwarenessItem, dateFound: string): StoredSignal {
  const who = a.person || a.company || "";
  return {
    id: signalId("awareness", who, a.sourceUrl || a.summary || ""),
    dateFound,
    type: "awareness",
    status: "New",
    person: a.person || "",
    company: a.company || "",
    email: "",
    category: a.category || "",
    signal: a.summary || "",
    sourceUrl: a.sourceUrl || "",
    subject: "",
    body: "",
    relevance: 0,
    justification: "",
    urgency: "",
    timing: "",
  };
}

function rowFromStored(s: StoredSignal): string[] {
  return [
    s.id, s.dateFound, s.type, s.status, s.person, s.company, s.email, s.category,
    s.signal, s.sourceUrl, s.subject, s.body, String(s.relevance), s.justification, s.urgency, s.timing,
  ];
}

async function fetchStoredSignals(): Promise<StoredSignal[]> {
  let rows: string[][] = [];
  try {
    rows = await fetchSheetTab(TAB_NAMES.signals);
  } catch {
    return []; // Tab doesn't exist yet — nothing stored.
  }
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const idx = (name: string) => headers.indexOf(name.toLowerCase());
  const col = {
    id: idx("ID"), dateFound: idx("Date Found"), type: idx("Type"), status: idx("Status"),
    person: idx("Person"), company: idx("Company"), email: idx("Email"), category: idx("Category"),
    signal: idx("Signal"), sourceUrl: idx("Source URL"), subject: idx("Subject"), body: idx("Body"),
    relevance: idx("Relevance"), justification: idx("Justification"), urgency: idx("Urgency"), timing: idx("Timing"),
  };
  const get = (row: string[], i: number) => (i >= 0 ? (row[i] || "").trim() : "");
  return rows.slice(1)
    .filter((row) => get(row, col.id))
    .map((row) => ({
      id: get(row, col.id),
      dateFound: get(row, col.dateFound),
      type: (get(row, col.type) as StoredSignal["type"]) || "awareness",
      status: get(row, col.status) || "New",
      person: get(row, col.person),
      company: get(row, col.company),
      email: get(row, col.email),
      category: get(row, col.category),
      signal: get(row, col.signal),
      sourceUrl: get(row, col.sourceUrl),
      subject: get(row, col.subject),
      body: get(row, col.body),
      relevance: Number(get(row, col.relevance)) || 0,
      justification: get(row, col.justification),
      urgency: get(row, col.urgency),
      timing: get(row, col.timing),
    }));
}

// Convert the flat stored list back into the page's result shape.
function resultFromStored(stored: StoredSignal[], compliance: string[], newCount: number): SignalScanResult {
  const recommendations: SignalRecommendation[] = stored
    .filter((s) => s.type === "recommendation")
    .sort((a, b) => b.relevance - a.relevance || (b.dateFound > a.dateFound ? 1 : -1))
    .map((s) => ({
      person: s.person, company: s.company, email: s.email, category: s.category,
      signal: s.signal, sourceUrl: s.sourceUrl, subject: s.subject, body: s.body,
      relevance: s.relevance, justification: s.justification, urgency: s.urgency, timing: s.timing,
    }));
  const otherSignals: SignalAwarenessItem[] = stored
    .filter((s) => s.type === "awareness")
    .map((s) => ({ company: s.company, person: s.person, category: s.category, summary: s.signal, sourceUrl: s.sourceUrl }));
  return { found: true, recommendations, otherSignals, compliance, newCount };
}

// Scan recent news for the firm's portfolio + network companies and attribute
// signals to network people. Pulls portcos + contacts from the sheet server-side
// so the client just triggers the run.
export const scanSignals = createServerFn({ method: "POST" })
  .inputValidator((data: { windowDays?: number; maxPeople?: number; maxCompanies?: number }) => data)
  .handler(async ({ data }): Promise<SignalScanResult> => {
    const windowDays = data.windowDays ?? 14;
    // Kept small on purpose: web search re-feeds the whole prompt on every
    // internal search turn, so a big attribution list compounds fast and trips
    // low per-minute token limits (Tier 1 = 30k input tokens/min).
    const maxPeople = data.maxPeople ?? 150;
    const maxCompanies = data.maxCompanies ?? 12;

    try {
      const [contacts, portfolio] = await Promise.all([
        buildContacts(),
        buildPortfolioCompanies(),
      ]);

      const portcos = portfolio.map((p) => ({
        name: p.name,
        sector: p.sector,
        themes: p.description,
      }));
      const portcoNames = new Set(portcos.map((p) => p.name.trim().toLowerCase()));

      // Attribution pool: people with an email, capped. Prefer warmer/stronger ties.
      const tempRank: Record<string, number> = { Hot: 0, Warm: 1, Cold: 2 };
      const people: SignalPerson[] = contacts
        .filter((c) => c.email)
        .sort((a, b) => (tempRank[a.temperature] ?? 3) - (tempRank[b.temperature] ?? 3))
        .slice(0, maxPeople)
        .map((c) => ({
          name: c.name,
          title: c.title,
          company: c.company,
          strength: STRENGTH_BY_TEMPERATURE[c.temperature] || "weak",
          sector: c.sector,
          email: c.email?.split(";")[0]?.trim(),
          lastContact: c.lastContact,
        }));

      // Extra network companies to scan: most common contact companies that aren't portcos.
      const counts = new Map<string, number>();
      for (const c of contacts) {
        const name = (c.company || "").trim();
        if (!name || portcoNames.has(name.toLowerCase())) continue;
        counts.set(name, (counts.get(name) || 0) + 1);
      }
      const companies = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, maxCompanies)
        .map(([name]) => name);

      const fresh = await runScanSignals({ windowDays, portcos, companies, people });
      // On an API/parse error, surface it without touching the store.
      if (!fresh.found) return fresh;

      // Build candidate rows and dedupe against what's already stored + within batch.
      const dateFound = new Date().toISOString().split("T")[0];
      const candidates = [
        ...fresh.recommendations.map((r) => storedFromRec(r, dateFound)),
        ...fresh.otherSignals.map((a) => storedFromAwareness(a, dateFound)),
      ];

      const existing = await fetchStoredSignals();
      const seen = new Set(existing.map((s) => s.id));
      const toAppend: StoredSignal[] = [];
      for (const c of candidates) {
        if (seen.has(c.id)) continue;
        seen.add(c.id);
        toAppend.push(c);
      }

      if (toAppend.length > 0) {
        await ensureTab(TAB_NAMES.signals, SIGNAL_HEADERS);
        await appendSheetRows(TAB_NAMES.signals, toAppend.map(rowFromStored));
      }

      // Return the full stored set (old + new) so the page shows everything.
      return resultFromStored([...existing, ...toAppend], fresh.compliance, toAppend.length);
    } catch (err) {
      console.error("[anthropic] scanSignals failed:", err);
      return {
        found: false,
        error: err instanceof Error ? err.message : "Signal scan failed",
        recommendations: [],
        otherSignals: [],
        compliance: [],
      };
    }
  });

// Load previously stored signals (used by the Signals page loader so they
// survive a refresh without re-running / re-paying for a scan).
export const fetchSignals = createServerFn({ method: "GET" }).handler(
  async (): Promise<SignalScanResult> => {
    try {
      const stored = await fetchStoredSignals();
      return resultFromStored(stored, [], 0);
    } catch (err) {
      console.error("[anthropic] fetchSignals failed:", err);
      return { found: true, recommendations: [], otherSignals: [], compliance: [], newCount: 0 };
    }
  },
);
