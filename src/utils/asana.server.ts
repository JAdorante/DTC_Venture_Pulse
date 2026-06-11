// Asana API integration — server-only.
// Uses a Personal Access Token (PAT) bearer auth against https://app.asana.com/api/1.0/.
// In-memory caching avoids hammering Asana's 150 req/min rate limit.

import type { PortfolioEvent, AsanaEvent } from "@/lib/types";

const ASANA_BASE = "https://app.asana.com/api/1.0";
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface AsanaCustomField {
  gid: string;
  name: string;
  type: string;
  display_value?: string | null;
  text_value?: string | null;
  number_value?: number | null;
  enum_value?: { gid: string; name: string } | null;
  multi_enum_values?: { gid: string; name: string }[] | null;
}

interface AsanaTask {
  gid: string;
  name: string;
  due_on?: string | null;
  due_at?: string | null;
  completed?: boolean;
  custom_fields?: AsanaCustomField[];
}

interface CacheEntry<T> {
  value: T;
  expires: number;
}
const cache = new Map<string, CacheEntry<unknown>>();

function getCached<T>(key: string): T | undefined {
  const e = cache.get(key);
  if (!e) return undefined;
  if (Date.now() > e.expires) {
    cache.delete(key);
    return undefined;
  }
  return e.value as T;
}
function setCached<T>(key: string, value: T) {
  cache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
}

async function asanaFetch<T = unknown>(path: string): Promise<T> {
  const token = process.env.ASANA_ACCESS_TOKEN;
  if (!token) throw new Error("ASANA_ACCESS_TOKEN is not configured");

  const url = path.startsWith("http") ? path : `${ASANA_BASE}${path}`;
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Asana API ${res.status}: ${body.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

// Fetch all tasks in a project with custom fields expanded.
export async function fetchProjectTasks(
  projectGid: string,
  opts: { dueAfter?: string; dueBefore?: string } = {}
): Promise<AsanaTask[]> {
  const params = new URLSearchParams({
    opt_fields: "name,due_on,due_at,completed,custom_fields,custom_fields.name,custom_fields.type,custom_fields.display_value,custom_fields.enum_value,custom_fields.multi_enum_values,custom_fields.text_value,custom_fields.number_value",
    limit: "100",
  });
  if (opts.dueAfter) params.set("due_on.after", opts.dueAfter);
  if (opts.dueBefore) params.set("due_on.before", opts.dueBefore);

  const cacheKey = `tasks:${projectGid}:${params.toString()}`;
  const cached = getCached<AsanaTask[]>(cacheKey);
  if (cached) return cached;

  const all: AsanaTask[] = [];
  let url: string | null = `/projects/${projectGid}/tasks?${params.toString()}`;
  while (url) {
    const json: { data: AsanaTask[]; next_page?: { uri: string } | null } = await asanaFetch(url);
    all.push(...(json.data || []));
    url = json.next_page?.uri ?? null;
  }
  setCached(cacheKey, all);
  return all;
}

// Discovery helper — logs all custom field names + types on a project.
// Useful on first deploy to figure out what's actually available.
export async function discoverFields(projectGid: string, label: string): Promise<void> {
  try {
    const tasks = await fetchProjectTasks(projectGid);
    const fieldMap = new Map<string, string>();
    for (const t of tasks) {
      for (const f of t.custom_fields || []) {
        if (!fieldMap.has(f.name)) fieldMap.set(f.name, f.type);
      }
    }
    console.log(`[asana:${label}] project ${projectGid} — ${tasks.length} tasks, fields:`,
      Array.from(fieldMap.entries()).map(([n, t]) => `${n} (${t})`).join(", ") || "none");
  } catch (err) {
    console.error(`[asana:${label}] discovery failed:`, err);
  }
}

// Helper: extract a string value from a custom field regardless of type.
function fieldStringValue(f: AsanaCustomField): string {
  if (f.display_value) return f.display_value;
  if (f.enum_value?.name) return f.enum_value.name;
  if (f.multi_enum_values?.length) return f.multi_enum_values.map((v) => v.name).join(", ");
  if (f.text_value) return f.text_value;
  if (f.number_value != null) return String(f.number_value);
  return "";
}

// Build a name->fields map for portfolio companies (one task per portco).
// Keyed by lowercased name (for case-insensitive matching), but the original
// display name is preserved so the Asana project can populate the UI on its own.
export async function fetchPortcoFields(): Promise<Map<string, { name: string; fields: Record<string, string> }>> {
  const projectGid = process.env.ASANA_PORTCO_PROJECT_GID;
  if (!projectGid) return new Map();

  const tasks = await fetchProjectTasks(projectGid);
  const result = new Map<string, { name: string; fields: Record<string, string> }>();
  for (const t of tasks) {
    const fields: Record<string, string> = {};
    for (const f of t.custom_fields || []) {
      const v = fieldStringValue(f);
      if (v) fields[f.name] = v;
    }
    result.set(t.name.trim().toLowerCase(), { name: t.name.trim(), fields });
  }
  return result;
}

// Fetch events within rolling 12-month window (today−6mo … today+6mo)
// and explode multi-select portco field into per-company event entries.
export async function fetchPortfolioEvents(): Promise<Map<string, PortfolioEvent[]>> {
  const projectGid = process.env.ASANA_EVENTS_PROJECT_GID;
  if (!projectGid) return new Map();

  const today = new Date();
  const sixMoBack = new Date(today);
  sixMoBack.setMonth(sixMoBack.getMonth() - 6);
  const sixMoFwd = new Date(today);
  sixMoFwd.setMonth(sixMoFwd.getMonth() + 6);
  const fmt = (d: Date) => d.toISOString().split("T")[0];

  const tasks = await fetchProjectTasks(projectGid, {
    dueAfter: fmt(sixMoBack),
    dueBefore: fmt(sixMoFwd),
  });

  const todayStr = fmt(today);
  const byCompany = new Map<string, PortfolioEvent[]>();

  // Heuristic field name matching — we don't know exact labels yet, so match common patterns.
  const isPortcoField = (name: string) => /portco|portfolio|compan/i.test(name);
  const isRoleField = (name: string) => /host|sponsor|lead|role/i.test(name);

  for (const task of tasks) {
    const date = task.due_on || (task.due_at ? task.due_at.split("T")[0] : "");
    if (!date) continue;

    let portcos: string[] = [];
    let role: "hosted" | "sponsored" | undefined;

    for (const f of task.custom_fields || []) {
      if (isPortcoField(f.name) && f.multi_enum_values?.length) {
        portcos = f.multi_enum_values.map((v) => v.name);
      } else if (isRoleField(f.name)) {
        const v = fieldStringValue(f).toLowerCase();
        if (v.includes("host") || v.includes("led by us") || v.includes("we lead")) role = "hosted";
        else if (v.includes("sponsor")) role = "sponsored";
      }
    }
    if (portcos.length === 0) continue;

    const status: "completed" | "planned" = date < todayStr ? "completed" : "planned";

    for (const portco of portcos) {
      const key = portco.trim().toLowerCase();
      const entry: PortfolioEvent = {
        id: `asana-${task.gid}-${key}`,
        date,
        name: task.name,
        type: "conference",
        status,
        eventRole: role,
      };
      const list = byCompany.get(key) || [];
      list.push(entry);
      byCompany.set(key, list);
    }
  }
  return byCompany;
}

// Fetch ALL events in the Asana Events project within a wide window
// (12mo back, 24mo forward) — used by the /events page and the EventPicker dropdown.
// Returns a flat list, *not* exploded by portco.
export async function fetchAllAsanaEvents(): Promise<AsanaEvent[]> {
  const projectGid = process.env.ASANA_EVENTS_PROJECT_GID;
  if (!projectGid) return [];

  const today = new Date();
  const back = new Date(today); back.setMonth(back.getMonth() - 12);
  const fwd = new Date(today); fwd.setMonth(fwd.getMonth() + 24);
  const fmt = (d: Date) => d.toISOString().split("T")[0];

  const tasks = await fetchProjectTasks(projectGid, {
    dueAfter: fmt(back),
    dueBefore: fmt(fwd),
  });

  const todayStr = fmt(today);
  const isPortcoField = (name: string) => /portco|portfolio|compan/i.test(name);
  const isRoleField = (name: string) => /^role$|hosted|sponsor/i.test(name);
  const isLeadField = (name: string) => /event\s*lead|owner|lead$/i.test(name);
  const isTypeField = (name: string) => /^type$|event type/i.test(name);
  const isFormatField = (name: string) =>
    /in.?person|virtual|format|location\s*type|delivery/i.test(name);
  const isIndustryField = (name: string) =>
    /industry|vertical|sector|domain|theme/i.test(name);

  const parseFormat = (v: string): "in-person" | "virtual" | "hybrid" | undefined => {
    const s = v.toLowerCase();
    if (!s) return undefined;
    if (s.includes("hybrid")) return "hybrid";
    if (s.includes("virtual") || s.includes("online") || s.includes("remote") || s.includes("zoom") || s.includes("webinar")) return "virtual";
    if (s.includes("person") || s.includes("onsite") || s.includes("on-site") || s.includes("in-person")) return "in-person";
    return undefined;
  };

  const out: AsanaEvent[] = [];
  for (const task of tasks) {
    const date = task.due_on || (task.due_at ? task.due_at.split("T")[0] : "");
    if (!date) continue;

    let portcos: string[] = [];
    let role: "hosted" | "sponsored" | undefined;
    let type: AsanaEvent["type"] = "conference";
    let lead: string | undefined;
    let format: AsanaEvent["format"];
    let industry: string[] = [];

    for (const f of task.custom_fields || []) {
      if (isPortcoField(f.name) && f.multi_enum_values?.length) {
        portcos = f.multi_enum_values.map((v) => v.name);
      } else if (isLeadField(f.name)) {
        const v = fieldStringValue(f);
        if (v) lead = v;
      } else if (isFormatField(f.name)) {
        const v = fieldStringValue(f);
        const parsed = parseFormat(v);
        if (parsed) format = parsed;
      } else if (isIndustryField(f.name)) {
        // Industry is a multi-select in Asana — collect all values.
        if (f.multi_enum_values?.length) {
          industry = f.multi_enum_values.map((v) => v.name).filter(Boolean);
        } else {
          const v = fieldStringValue(f);
          if (v) industry = v.split(",").map((s) => s.trim()).filter(Boolean);
        }
      } else if (isRoleField(f.name)) {
        const v = fieldStringValue(f).toLowerCase();
        if (v.includes("host") || v.includes("led by us") || v.includes("we lead")) role = "hosted";
        else if (v.includes("sponsor")) role = "sponsored";
      } else if (isTypeField(f.name)) {
        const v = fieldStringValue(f).toLowerCase();
        if (v.includes("dinner")) type = "dinner";
        else if (v.includes("webinar")) type = "webinar";
        else if (v.includes("meeting")) type = "meeting";
        else type = "conference";
      }
    }

    if (type === "conference" && format === "virtual") type = "webinar";

    out.push({
      gid: task.gid,
      name: task.name,
      date,
      status: date < todayStr ? "completed" : "planned",
      portcos,
      role,
      type,
      lead,
      format,
      sectors: industry,
    });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}
