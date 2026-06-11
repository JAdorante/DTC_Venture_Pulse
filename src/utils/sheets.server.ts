import type {
  Contact,
  TargetLead,
  PortfolioCompany,
  Interaction,
  PortfolioEmployee,
  PortfolioEvent,
  PortfolioIntro,
  Temperature,
  InteractionType,
  PipelineStage,
  PortfolioDomain,
  OutreachAttempt,
  AsanaEvent,
  EventFormat,
} from "@/lib/types";

// ── Cache ────────────────────────────────────────────────────
const TTL_MS = 5 * 60 * 1000; // 5 minutes
const cache = new Map<string, { data: string[][]; ts: number }>();

function getCached(key: string): string[][] | null {
  const entry = cache.get(key);
  if (entry && Date.now() - entry.ts < TTL_MS) return entry.data;
  return null;
}
function setCache(key: string, data: string[][]) {
  cache.set(key, { data, ts: Date.now() });
}

// ── Google Auth (OAuth2 Refresh Token → access token) ────────
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 30_000) {
    return cachedToken.token;
  }

  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const refreshToken = process.env.GOOGLE_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Google OAuth2 credentials (GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN) are not configured");
  }

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Google token refresh failed [${res.status}]: ${body}`);
  }

  const { access_token, expires_in } = (await res.json()) as {
    access_token: string;
    expires_in: number;
  };

  cachedToken = { token: access_token, expiresAt: Date.now() + expires_in * 1000 };
  return access_token;
}

// ── Fetch a single sheet tab ─────────────────────────────────
export async function fetchSheetTab(tabName: string): Promise<string[][]> {
  const cached = getCached(tabName);
  if (cached) return cached;

  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SPREADSHEET_ID secret is not configured");

  const token = await getAccessToken();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(tabName)}`;

  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets API error for tab "${tabName}" [${res.status}]: ${body}`);
  }

  const json = (await res.json()) as { values?: string[][] };
  const rows = json.values || [];
  setCache(tabName, rows);
  return rows;
}

// ── Append a row to a sheet tab ──────────────────────────────
export async function appendSheetRow(tabName: string, values: string[]): Promise<void> {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SPREADSHEET_ID secret is not configured");

  const token = await getAccessToken();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(tabName)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ values: [values] }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets append error for tab "${tabName}" [${res.status}]: ${body}`);
  }

  // Invalidate cache for this tab
  cache.delete(tabName);
}

// ── Append multiple rows to a sheet tab in one call ──────────
export async function appendSheetRows(tabName: string, rows: string[][]): Promise<void> {
  if (rows.length === 0) return;
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SPREADSHEET_ID secret is not configured");

  const token = await getAccessToken();
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(tabName)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`;

  const res = await fetch(url, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ values: rows }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets append error for tab "${tabName}" [${res.status}]: ${body}`);
  }
  cache.delete(tabName);
}

// ── Ensure a tab exists (creating it with a header row if not) ─
export async function ensureTab(tabName: string, headers: string[]): Promise<void> {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SPREADSHEET_ID secret is not configured");
  const token = await getAccessToken();
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}`;

  // Is the tab already present?
  const metaRes = await fetch(`${base}?fields=sheets.properties.title`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (metaRes.ok) {
    const meta = (await metaRes.json()) as { sheets?: Array<{ properties?: { title?: string } }> };
    const titles = (meta.sheets || []).map((s) => s.properties?.title);
    if (titles.includes(tabName)) return;
  }

  // Create the tab.
  const addRes = await fetch(`${base}:batchUpdate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: tabName } } }] }),
  });
  if (!addRes.ok) {
    const body = await addRes.text();
    // A 400 "already exists" race is harmless; anything else is a real failure.
    if (!body.includes("already exists")) {
      throw new Error(`Sheets addSheet error for "${tabName}" [${addRes.status}]: ${body}`);
    }
  }

  // Write the header row.
  const headerUrl = `${base}/values/${encodeURIComponent(`${tabName}!A1`)}?valueInputOption=USER_ENTERED`;
  await fetch(headerUrl, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ values: [headers] }),
  });
  cache.delete(tabName);
}

// ── Update a specific cell in a sheet tab ────────────────────
export async function updateSheetCell(tabName: string, cellRange: string, value: string): Promise<void> {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SPREADSHEET_ID secret is not configured");

  const token = await getAccessToken();
  const range = `${tabName}!${cellRange}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;

  const res = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ values: [[value]] }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets update error for "${range}" [${res.status}]: ${body}`);
  }

  cache.delete(tabName);
}

// ── Overwrite a whole row (starting at column A) ─────────────
export async function writeSheetRow(tabName: string, rowNumber: number, values: string[]): Promise<void> {
  const spreadsheetId = process.env.GOOGLE_SPREADSHEET_ID;
  if (!spreadsheetId) throw new Error("GOOGLE_SPREADSHEET_ID secret is not configured");

  const token = await getAccessToken();
  const range = `${tabName}!A${rowNumber}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`;

  const res = await fetch(url, {
    method: "PUT",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ values: [values] }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Sheets row write error for "${range}" [${res.status}]: ${body}`);
  }
  cache.delete(tabName);
}

// ── Column mapping helper ────────────────────────────────────
function mapRows<T>(
  rows: string[][],
  mapping: Record<string, string>
): T[] {
  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const fieldMap: Record<number, string> = {};

  for (const [sheetCol, fieldName] of Object.entries(mapping)) {
    const idx = headers.indexOf(sheetCol.toLowerCase());
    if (idx !== -1) fieldMap[idx] = fieldName;
  }

  return rows.slice(1).map((row) => {
    const obj: Record<string, string> = {};
    for (const [idx, field] of Object.entries(fieldMap)) {
      obj[field] = (row[Number(idx)] || "").trim();
    }
    return obj as unknown as T;
  });
}

// ══════════════════════════════════════════════════════════════
// COLUMN MAPPINGS — matched to actual Google Sheet
// Keys = sheet column header (case-insensitive), values = TS field
// ══════════════════════════════════════════════════════════════

// Tab names — matched to actual sheet
export const TAB_NAMES = {
  contacts: "Contacts",
  events: "Events",
  portcoIntros: "PortCos Introduced",
  interactions: "Notes",
  targets: "Targets",
  portfolio: "Portfolio Companies",
  signals: "Signals",
  appEvents: "App Events",
  portcoIntel: "PortCo Intel",
  sumbleProspects: "Sumble Prospects",
  customerDiscovery: "Customer Discovery",
  targetAccounts: "Target Accounts",
  llmLog: "LLM_Query_Log",
};

// Column order for the Target Accounts log (account-based people search + adds).
// Purpose distinguishes portfolio-development intros from investor/CVC outreach.
export const TARGET_ACCOUNT_HEADERS = [
  "Date",
  "Purpose",
  "Account",
  "Account Domain",
  "Role Searched",
  "Name",
  "Title",
  "Email",
  "Phone",
  "Location",
  "LinkedIn",
  "Status",
];

// Column order for the Customer Discovery cache tab. Like PortCo Intel, the full
// result is stored as JSON in the "Data" column; the flat columns are for
// human readability in the sheet.
export const CUSTOMER_DISCOVERY_HEADERS = [
  "Portfolio Company",
  "Generated At",
  "Opportunities",
  "Used Claude",
  "Credits Remaining",
  "Data",
];

// Audit-log columns for the LLM Query Tab (§5 of the spec). List-valued fields
// are stored as JSON strings so the whole record stays in one row.
export const LLM_QUERY_LOG_HEADERS = [
  "query_id",
  "session_id",
  "user",
  "timestamp_received",
  "timestamp_completed",
  "latency_ms",
  "input_text",
  "attachments_json",
  "clarification_json",
  "tools_called_json",
  "sources_json",
  "output_text",
  "output_artifacts_json",
  "model",
  "token_usage_json",
  "status",
  "review_required",
  "approved_by",
  "approved_at",
  "error_detail",
];

export interface AddContactInput {
  name: string;
  role: string;
  company: string;
  email: string;
  phone: string;
  location: string;
  prime: string;
  sector: string;
  temperature: string;
  /** Optional lead source / purpose tag — only written if the Contacts tab has a
   *  matching column (e.g. "Source", "Purpose", "Relationship Type"). */
  source?: string;
}

// Header-aware append to the Contacts tab: place each value in the column whose
// header matches, so the row aligns with WHATEVER order the columns are in.
// Shared by the addContact server fn and the prospect-importer.
export async function addContactRow(data: AddContactInput): Promise<void> {
  const now = new Date().toISOString().split("T")[0];
  const valueByHeader: Record<string, string> = {
    "name": data.name,
    "full name": data.name,
    "role": data.role,
    "title": data.role,
    "company": data.company,
    "organization": data.company,
    "email": data.email,
    "email address": data.email,
    "phone number": data.phone,
    "phone": data.phone,
    "location": data.location,
    "city": data.location,
    "relationship prime": data.prime,
    "prime": data.prime,
    "industry category": data.sector,
    "sector": data.sector,
    "relationship status": data.temperature,
    "follow up flag": "FALSE",
    "date added": now,
    // Lead-source / purpose tag — filled only when one of these columns exists.
    "source": data.source ?? "",
    "lead source": data.source ?? "",
    "origin": data.source ?? "",
    "purpose": data.source ?? "",
    "relationship type": data.source ?? "",
  };

  const rows = await fetchSheetTab(TAB_NAMES.contacts);
  const headers = (rows[0] || []).map((h) => h.trim().toLowerCase());

  if (headers.length === 0) {
    await appendSheetRow(TAB_NAMES.contacts, [
      data.name, data.role, data.company, data.email, data.phone, data.location,
      data.prime, data.sector, data.temperature, "FALSE", now,
    ]);
  } else {
    await appendSheetRow(TAB_NAMES.contacts, headers.map((h) => valueByHeader[h] ?? ""));
  }
}

// Column order for the PortCo Intel cache tab (Sumble results, cached to avoid
// re-spending credits). The full result is stored as JSON in the "Data" column;
// the flat columns are for human readability in the sheet.
export const PORTCO_INTEL_HEADERS = [
  "Company",
  "Org ID",
  "Org Name",
  "Domain",
  "Jobs Count",
  "Has Brief",
  "Fetched At",
  "Brief Fetched At",
  "Credits Remaining",
  "Data",
];

// Column order for the Sumble Prospects log (network-finder results + adds).
export const SUMBLE_PROSPECT_HEADERS = [
  "Date",
  "Focus",
  "Sumble Industry",
  "Name",
  "Title",
  "Job Level",
  "Company",
  "Company Domain",
  "Location",
  "LinkedIn",
  "Status",
  "Email",
];

// Column order for the App Events tab (events added in-app, NOT written to Asana).
export const APP_EVENT_HEADERS = [
  "Name",
  "Date",
  "Status",
  "Type",
  "Lead",
  "Format",
  "Role",
  "Sectors",
  "PortCos",
];

// Column order for the Signals tab (created on first scan).
export const SIGNAL_HEADERS = [
  "ID",
  "Date Found",
  "Type",
  "Status",
  "Person",
  "Company",
  "Email",
  "Category",
  "Signal",
  "Source URL",
  "Subject",
  "Body",
  "Relevance",
  "Justification",
  "Urgency",
  "Timing",
];

const CONTACT_COLS: Record<string, string> = {
  name: "name",
  role: "title",
  company: "company",
  email: "email",
  "phone number": "phone",
  location: "location",
  "relationship prime": "prime",
  "industry category": "sector",
  "relationship status": "temperature",
  "follow up flag": "followUpFlag",
  "date added": "dateAdded",
  urid: "urid",
};

const EVENT_COLS: Record<string, string> = {
  "contact email": "email",
  "event name": "eventName",
  date: "date",
  type: "type",
};

const PORTCO_INTRO_COLS: Record<string, string> = {
  "contact email": "email",
  "portco name": "portcoName",
  date: "date",
};

const INTERACTION_COLS: Record<string, string> = {
  "contact email": "email",
  timestamp: "date",
  "note content": "summary",
  "requires follow up": "isFollowUp",
  "follow up resolved": "followUpComplete",
};

const TARGET_COLS: Record<string, string> = {
  "first name": "firstName",
  "last name": "lastName",
  company: "company",
  role: "role",
  linkedin: "linkedinUrl",
  email: "email",
  location: "location",
  sector: "sector",
  stage: "stage",
  source: "originSource",
  "research purpose": "researchPurpose",
  "date added": "dateAdded",
  "last contacted": "lastContacted",
};

const PORTFOLIO_COLS: Record<string, string> = {
  "company name": "name",
  website: "website",
  "focus area(s)": "domain",
  hq: "location",
  summary: "description",
};

// ══════════════════════════════════════════════════════════════
// DATA BUILDERS
// ══════════════════════════════════════════════════════════════

export async function buildContacts(): Promise<Contact[]> {
  const [contactRows, eventRows, introRows, interactionRows] = await Promise.all([
    fetchSheetTab(TAB_NAMES.contacts),
    fetchSheetTab(TAB_NAMES.events).catch(() => [] as string[][]),
    fetchSheetTab(TAB_NAMES.portcoIntros).catch(() => [] as string[][]),
    fetchSheetTab(TAB_NAMES.interactions).catch(() => [] as string[][]),
  ]);

  const rawContacts = mapRows<Record<string, string>>(contactRows, CONTACT_COLS);
  const rawEvents = mapRows<Record<string, string>>(eventRows, EVENT_COLS);
  const rawIntros = mapRows<Record<string, string>>(introRows, PORTCO_INTRO_COLS);
  const rawInteractions = mapRows<Record<string, string>>(interactionRows, INTERACTION_COLS);

  // Group by email
  const eventsByEmail = groupBy(rawEvents, "email");
  const introsByEmail = groupBy(rawIntros, "email");
  const interactionsByEmail = groupBy(rawInteractions, "email");

  return rawContacts.map((c, idx) => {
    const email = c.email || "";
    const contactEvents = eventsByEmail[email] || [];
    const contactIntros = introsByEmail[email] || [];
    const contactInteractions = interactionsByEmail[email] || [];

    const eventsAttended = contactEvents
      .filter((e) => (e.type || "attended").toLowerCase() === "attended")
      .map((e) => e.eventName);
    const eventsInvited = contactEvents
      .filter((e) => (e.type || "").toLowerCase() === "invited")
      .map((e) => e.eventName);

    const portCoIntros = [...new Set(contactIntros.map((i) => i.portcoName).filter(Boolean))];

    const interactions: Interaction[] = contactInteractions.map((i, iIdx) => ({
      id: `i-${idx}-${iIdx}`,
      date: i.date || "",
      type: "note" as InteractionType,
      summary: i.summary || "",
      isFollowUp: i.isFollowUp?.toLowerCase() === "true",
      followUpComplete: i.followUpComplete?.toLowerCase() === "true",
    }));

    // Follow-up pending: either from Notes tab or from Contact's Follow Up Flag
    const followUpFromNotes = interactions.some(
      (i) => i.isFollowUp && !i.followUpComplete
    );
    const followUpFromFlag = c.followUpFlag?.toLowerCase() === "true";
    const followUpPending = followUpFromNotes || followUpFromFlag;

    // Map "Relationship Status" to Temperature
    const rawTemp = (c.temperature || "").trim();
    const temperature: Temperature =
      rawTemp === "Hot" || rawTemp === "Warm" || rawTemp === "Cold"
        ? rawTemp
        : "Cold";

    return {
      id: `c-${idx}`,
      name: c.name || "",
      title: c.title || "",
      company: c.company || "",
      email,
      phone: c.phone || "",
      address: "",
      prime: c.prime || "",
      sector: c.sector || "",
      areasOfInterest: [],
      temperature,
      portCoIntros,
      eventsAttended,
      eventsInvited: [...new Set([...eventsInvited, ...eventsAttended])],
      interactions,
      lastContact: c.dateAdded || interactions[0]?.date || "",
      followUpPending,
      location: c.location || "",
    };
  });
}

export async function buildTargets(): Promise<TargetLead[]> {
  const targetRows = await fetchSheetTab(TAB_NAMES.targets);
  const rawTargets = mapRows<Record<string, string>>(targetRows, TARGET_COLS);

  return rawTargets.map((t, idx) => {
    const firstName = t.firstName || "";
    const lastName = t.lastName || "";
    const name = [firstName, lastName].filter(Boolean).join(" ");

    return {
      id: `t-${idx}`,
      name,
      title: t.title || "",
      company: t.company || "",
      linkedinUrl: t.linkedinUrl || "",
      email: t.email || "",
      phone: t.phone || "",
      location: t.location || "",
      sector: t.sector || "",
      stage: (t.stage || "Prospecting") as PipelineStage,
      originSource: t.originSource || "",
      outreach: [],
      notes: t.researchPurpose || "",
    };
  });
}

export async function buildPortfolioCompanies(): Promise<PortfolioCompany[]> {
  const companyRows = await fetchSheetTab(TAB_NAMES.portfolio);
  const rawCompanies = mapRows<Record<string, string>>(companyRows, PORTFOLIO_COLS);

  return rawCompanies.map((c, idx) => {
    const name = c.name || "";

    // Parse Focus Area(s) as domain — map to closest PortfolioDomain
    const rawDomain = (c.domain || "").trim();
    const domainMap: Record<string, PortfolioDomain> = {
      security: "Security",
      ai: "AI",
      "artificial intelligence": "AI",
      data: "Data",
      cloud: "Cloud",
      infrastructure: "Cloud",
      logistics: "Logistics",
      "supply chain": "Supply Chain",
      silicon: "Silicon",
      "developer tools": "Cloud",
    };
    // Check each focus area keyword
    const domainLower = rawDomain.toLowerCase();
    let domain: PortfolioDomain = "Cloud";
    for (const [keyword, mapped] of Object.entries(domainMap)) {
      if (domainLower.includes(keyword)) {
        domain = mapped;
        break;
      }
    }

    return {
      id: `pc-${idx}`,
      name,
      sector: rawDomain,
      domain,
      website: c.website || "",
      linkedinUrl: "",
      location: c.location || "",
      description: c.description || "",
      contactName: "",
      contactEmail: "",
      contactPhone: "",
      employees: [],
      events: [],
      introductions: [],
    };
  });
}

// ── App-added events (stored in the Sheet, NEVER written to Asana) ──
// Returns the same AsanaEvent shape so they merge seamlessly with the
// Asana-sourced events on the Events page. gids are prefixed "app-" so the
// UI can mark them as locally added.
const APP_EVENT_COLS: Record<string, string> = {
  name: "name",
  date: "date",
  status: "status",
  type: "type",
  lead: "lead",
  format: "format",
  role: "role",
  sectors: "sectors",
  portcos: "portcos",
};

function splitList(v: string): string[] {
  return (v || "")
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export async function buildAppEvents(): Promise<AsanaEvent[]> {
  let rows: string[][] = [];
  try {
    rows = await fetchSheetTab(TAB_NAMES.appEvents);
  } catch {
    return []; // Tab doesn't exist yet — no app events.
  }
  const raw = mapRows<Record<string, string>>(rows, APP_EVENT_COLS);
  const today = new Date().toISOString().split("T")[0];

  return raw
    .filter((e) => (e.name || "").trim())
    .map((e, idx) => {
      const date = (e.date || "").trim();
      const status: AsanaEvent["status"] =
        (e.status || "").trim().toLowerCase() === "completed"
          ? "completed"
          : (e.status || "").trim().toLowerCase() === "planned"
            ? "planned"
            : date && date < today
              ? "completed"
              : "planned";
      const typeRaw = (e.type || "").trim().toLowerCase();
      const type = (["conference", "dinner", "webinar", "meeting"].includes(typeRaw)
        ? typeRaw
        : "meeting") as AsanaEvent["type"];
      const fmtRaw = (e.format || "").trim().toLowerCase();
      const format = (["in-person", "virtual", "hybrid"].includes(fmtRaw)
        ? fmtRaw
        : undefined) as EventFormat | undefined;
      const roleRaw = (e.role || "").trim().toLowerCase();
      const role = roleRaw === "hosted" || roleRaw === "sponsored" ? roleRaw : undefined;

      return {
        gid: `app-${idx}`,
        name: (e.name || "").trim(),
        date,
        status,
        portcos: splitList(e.portcos),
        role,
        type,
        lead: (e.lead || "").trim() || undefined,
        format,
        sectors: splitList(e.sectors),
      };
    });
}

// ── Utility ──────────────────────────────────────────────────
function groupBy(
  items: Record<string, string>[],
  key: string
): Record<string, Record<string, string>[]> {
  const map: Record<string, Record<string, string>[]> = {};
  for (const item of items) {
    const k = (item[key] || "").toLowerCase();
    if (!k) continue;
    if (!map[k]) map[k] = [];
    map[k].push(item);
  }
  return map;
}
