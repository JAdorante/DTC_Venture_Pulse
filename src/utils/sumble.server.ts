// Sumble integration — company / technographic / org-intelligence data.
// Docs: https://docs.sumble.com/api   Base: https://api.sumble.com/v6/
// Auth: Authorization: Bearer <SUMBLE_API_KEY>  (read server-side only).
//
// Request/response shapes below match Sumble's documented v6 schemas
// (organizations.md / jobs.md). Every response includes credits_used /
// credits_remaining, which we surface so the UI can show the cost of a call.

import { callClaudeJSON } from "./anthropic.server";

const SUMBLE_API_URL = "https://api.sumble.com/v6";

// Concrete JSON type — TanStack server functions require serializable returns.
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface SumbleResponse<T extends JsonValue = JsonValue> {
  found: boolean;
  error?: string;
  /** "no_key" | "unauthorized" | "no_credits" | "rate_limited" | "bad_request" | "server" | "network" */
  errorCode?: string;
  status?: number;
  data?: T;
}

// ── Typed shapes used by the PortCo Intelligence UI ──────────────
export interface SumbleOrg { id: number; slug?: string; name?: string; domain?: string; }
export interface SumbleJob {
  id: number;
  title: string;
  date?: string;
  jobFunction?: string;
  location?: string;
  teams?: string;
  technologies?: string;
  url?: string;
}
export interface SumbleTech {
  name: string;
  lastJobPost?: string;
  jobsCount?: number;
  peopleCount?: number;
  teamsCount?: number;
}
export interface SumbleBrief { ready: boolean; title?: string; body?: string; url?: string; }
export interface SumbleCredits { used?: number; remaining?: number; }

function sumbleErrorCode(status: number): string {
  switch (status) {
    case 401: return "unauthorized";
    case 402: return "no_credits";
    case 429: return "rate_limited";
    case 400: return "bad_request";
    default: return status >= 500 ? "server" : "error";
  }
}

function sumbleErrorMessage(code: string, status: number): string {
  switch (code) {
    case "unauthorized": return "Sumble API key is invalid or missing.";
    case "no_credits": return "Sumble request failed: insufficient credits.";
    case "rate_limited": return "Sumble rate limit hit (10 req/sec). Try again shortly.";
    case "bad_request": return "Sumble rejected the request (bad parameters).";
    case "server": return "Sumble server error — try again later.";
    default: return `Sumble API error (${status}).`;
  }
}

// Core request helper — handles auth, JSON, GET/POST, and Sumble error codes.
async function sumbleFetch<T extends JsonValue = JsonValue>(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
): Promise<SumbleResponse<T>> {
  const apiKey = process.env.SUMBLE_API_KEY;
  if (!apiKey) {
    return { found: false, error: "SUMBLE_API_KEY is not configured", errorCode: "no_key" };
  }

  let res: Response;
  try {
    res = await fetch(`${SUMBLE_API_URL}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(method === "POST" ? { "Content-Type": "application/json" } : {}),
      },
      ...(method === "POST" ? { body: JSON.stringify(body || {}) } : {}),
    });
  } catch (err) {
    return { found: false, error: err instanceof Error ? err.message : "Request to Sumble failed", errorCode: "network" };
  }

  if (!res.ok) {
    const code = sumbleErrorCode(res.status);
    let detail = sumbleErrorMessage(code, res.status);
    try {
      const errBody = (await res.json()) as { error?: string; message?: string };
      if (errBody?.message || errBody?.error) detail = String(errBody.message || errBody.error);
    } catch {
      /* keep default message */
    }
    return { found: false, error: detail, errorCode: code, status: res.status };
  }

  let data: T;
  try {
    data = (await res.json()) as T;
  } catch {
    return { found: false, error: "Could not parse Sumble response", errorCode: "server", status: res.status };
  }
  return { found: true, data, status: res.status };
}

// ── Parsers (tolerant: unknown fields ignored, missing fields → undefined) ──
function asObj(v: JsonValue | undefined): Record<string, JsonValue> {
  return v && typeof v === "object" && !Array.isArray(v) ? v : {};
}
function asArr(v: JsonValue | undefined): JsonValue[] {
  return Array.isArray(v) ? v : [];
}
function str(v: JsonValue | undefined): string | undefined {
  return typeof v === "string" && v ? v : v != null && typeof v !== "object" ? String(v) : undefined;
}
function num(v: JsonValue | undefined): number | undefined {
  return typeof v === "number" ? v : undefined;
}

function parseCredits(data: JsonValue | undefined): SumbleCredits {
  const d = asObj(data);
  return { used: num(d.credits_used), remaining: num(d.credits_remaining) };
}

function parseMatch(data: JsonValue | undefined): SumbleOrg | null {
  const results = asArr(asObj(data).results);
  const first = asObj(results[0]);
  const match = asObj(first.match);
  const id = num(match.id);
  if (id == null) return null;
  return { id, slug: str(match.slug), name: str(match.name), domain: str(match.domain) };
}

function parseJobs(data: JsonValue | undefined): SumbleJob[] {
  return asArr(asObj(data).jobs).map((j) => {
    const o = asObj(j);
    return {
      id: num(o.id) ?? 0,
      title: str(o.job_title) || "",
      date: str(o.datetime_pulled),
      jobFunction: str(o.primary_job_function),
      location: str(o.location),
      teams: str(o.teams),
      technologies: str(o.matched_technologies),
      url: str(o.url),
    };
  });
}

function parseTechnologies(data: JsonValue | undefined): SumbleTech[] {
  return asArr(asObj(data).technologies).map((t) => {
    const o = asObj(t);
    return {
      name: str(o.name) || "",
      lastJobPost: str(o.last_job_post),
      jobsCount: num(o.jobs_count),
      peopleCount: num(o.people_count),
      teamsCount: num(o.teams_count),
    };
  }).filter((t) => t.name);
}

// ══════════════════════════════════════════════════════════════
// High-level PortCo Intelligence orchestration
// ══════════════════════════════════════════════════════════════

export interface PortcoIntelResult {
  found: boolean;
  error?: string;
  errorCode?: string;
  /** Company couldn't be matched in Sumble's database. */
  notFound?: boolean;
  org?: SumbleOrg;
  jobs: SumbleJob[];
  credits?: SumbleCredits;
  /** A previously-generated brief, when served from cache. */
  brief?: SumbleBrief;
  /** True when this came from the sheet cache (no Sumble call / no credits spent). */
  cached?: boolean;
  /** Date the intel was fetched from Sumble (YYYY-MM-DD). */
  fetchedAt?: string;
}

// match → jobs. The cheaper core load (match = 1 credit, jobs ≈ 2-3 each).
export async function buildPortcoIntel(
  name: string,
  website?: string,
  location?: string,
  jobLimit = 8,
): Promise<PortcoIntelResult> {
  const matchRes = await sumbleFetch("POST", "/organizations/match", {
    organizations: [{ name, url: website || undefined, location: location || undefined }],
  });
  if (!matchRes.found) {
    return { found: false, error: matchRes.error, errorCode: matchRes.errorCode, jobs: [] };
  }
  const org = parseMatch(matchRes.data);
  if (!org) {
    return { found: true, notFound: true, jobs: [], credits: parseCredits(matchRes.data) };
  }

  const domain = org.domain || website;
  let jobs: SumbleJob[] = [];
  let credits = parseCredits(matchRes.data);
  if (domain) {
    const jobsRes = await sumbleFetch("POST", "/jobs/find", {
      organization: { domain },
      filters: {}, // required key (Sumble returns 422 without it)
      include_descriptions: false,
      limit: jobLimit,
      offset: 0,
    });
    if (jobsRes.found) {
      jobs = parseJobs(jobsRes.data);
      credits = parseCredits(jobsRes.data); // newest remaining balance
    }
  }
  return { found: true, org, jobs, credits };
}

export interface PortcoBriefResult {
  found: boolean;
  error?: string;
  errorCode?: string;
  /** Sumble is still generating the brief — retry shortly. */
  pending?: boolean;
  brief?: SumbleBrief;
  credits?: SumbleCredits;
}

// Intelligence brief is GET by org id and may return 202 (pending). ~50 credits.
export async function buildPortcoBrief(organizationId: number): Promise<PortcoBriefResult> {
  const res = await sumbleFetch("GET", `/organizations/${organizationId}/intelligence-brief`);
  if (!res.found) {
    return { found: false, error: res.error, errorCode: res.errorCode };
  }
  const d = asObj(res.data);
  if (res.status === 202 || str(d.status) === "pending") {
    return { found: true, pending: true };
  }
  return {
    found: true,
    brief: { ready: true, title: str(d.title), body: str(d.body), url: str(d.sumble_url) },
    credits: parseCredits(res.data),
  };
}

export interface PortcoTechResult {
  found: boolean;
  error?: string;
  errorCode?: string;
  technologies: SumbleTech[];
  credits?: SumbleCredits;
}

// Full detected tech stack via enrich. Cost scales with #technologies (~5 each),
// so the UI gates this behind an explicit opt-in button.
export async function buildPortcoTechStack(domain: string): Promise<PortcoTechResult> {
  const res = await sumbleFetch("POST", "/organizations/enrich", {
    organization: { domain },
    filters: {},
  });
  if (!res.found) {
    return { found: false, error: res.error, errorCode: res.errorCode, technologies: [] };
  }
  return { found: true, technologies: parseTechnologies(res.data), credits: parseCredits(res.data) };
}

// ══════════════════════════════════════════════════════════════
// Network Finder — discover people to add to the network
// Pipeline: resolve focus → technology → companies (orgs/find) →
// people at each company (people/find). Apollo handles emails on add.
// ══════════════════════════════════════════════════════════════

export interface SumbleProspect {
  name: string;
  title: string;
  jobLevel?: string;
  jobFunction?: string;
  location?: string;
  linkedinUrl?: string;
  company: string;
  companyDomain?: string;
  industry?: string;
  /** Set when this prospect came from an Apollo people-search (reveal by id on add). */
  apolloId?: string;
}

export interface ProspectsResult {
  found: boolean;
  error?: string;
  errorCode?: string;
  prospects: SumbleProspect[];
  credits?: SumbleCredits;
  /** The technology name Sumble matched the focus term to. */
  focusResolved?: string;
  companiesScanned?: number;
}

interface OrgLite { id: number; name: string; domain?: string; industry?: string; employees?: number; }

function parseOrgs(data: JsonValue | undefined): OrgLite[] {
  return asArr(asObj(data).organizations).map((o) => {
    const r = asObj(o);
    return {
      id: num(r.id) ?? 0,
      name: str(r.name) || "",
      domain: str(r.domain),
      industry: str(r.industry),
      employees: num(r.total_employees),
    };
  }).filter((o) => o.id);
}

function parsePeople(data: JsonValue | undefined): Array<Omit<SumbleProspect, "company" | "companyDomain" | "industry">> {
  return asArr(asObj(data).people).map((p) => {
    const r = asObj(p);
    return {
      name: str(r.name) || "",
      title: str(r.job_title) || "",
      jobLevel: str(r.job_level),
      jobFunction: str(r.job_function),
      location: str(r.location),
      linkedinUrl: str(r.linkedin_url),
    };
  }).filter((p) => p.name);
}

export interface ProspectCriteria {
  focus: string;
  jobLevels?: string[];
  jobFunctions?: string[];
  countries?: string[];
  /** Optional post-filter on Sumble's coarse industry field. */
  industry?: string;
  /** Optional company-size bands (keys of SIZE_BANDS) — post-filter on headcount. */
  sizes?: string[];
  companyLimit?: number;
  perCompany?: number;
}

// Company-size bands (by employee headcount). Sumble has no size filter param, so
// we filter the response's total_employees against these ranges.
export const SIZE_BANDS: Record<string, { label: string; min: number; max: number }> = {
  micro: { label: "Micro (1–9)", min: 1, max: 9 },
  smb: { label: "SMB (10–250)", min: 10, max: 250 },
  mid_market: { label: "Mid-market (251–1k)", min: 251, max: 1000 },
  enterprise: { label: "Enterprise (1k+)", min: 1001, max: Infinity },
};

function matchesSize(employees: number | undefined, sizes: string[]): boolean {
  if (sizes.length === 0) return true;
  if (employees == null) return false; // unknown headcount can't satisfy a size filter
  return sizes.some((key) => {
    const band = SIZE_BANDS[key];
    return band && employees >= band.min && employees <= band.max;
  });
}

export async function buildProspects(c: ProspectCriteria): Promise<ProspectsResult> {
  const companyLimit = Math.min(10, Math.max(1, c.companyLimit ?? 5));
  const perCompany = Math.min(10, Math.max(1, c.perCompany ?? 5));

  // Sumble's organizations/find needs a search anchor. Use the focus term if given,
  // otherwise fall back to the industry field — so neither field is individually
  // required, but at least one must be present.
  const focus = (c.focus || "").trim();
  const industry = (c.industry || "").trim();
  const term = focus || industry;
  if (!term) {
    return { found: false, prospects: [], error: "Provide a focus/technology or an industry to search." };
  }
  // Only post-filter by industry when it's a SEPARATE filter (i.e. focus drove the
  // search). When industry IS the anchor, don't also filter by it.
  const applyIndustryFilter = !!industry && !!focus;
  const sizes = (c.sizes || []).filter((s) => SIZE_BANDS[s]);
  const applySizeFilter = sizes.length > 0;
  const overfetch = applyIndustryFilter || applySizeFilter;

  // 1. Resolve the term to a Sumble technology (orgs/find needs one).
  const techRes = await sumbleFetch("POST", "/technologies/find", { query: term });
  if (!techRes.found) return { found: false, error: techRes.error, errorCode: techRes.errorCode, prospects: [] };
  const techs = asArr(asObj(techRes.data).technologies);
  const techName = str(asObj(techs[0]).name);
  if (!techName) {
    return {
      found: false,
      prospects: [],
      error: `Sumble couldn't match "${term}" to a technology. Try a technology, tool, or platform name (e.g. "Kubernetes", "Splunk", "Snowflake").`,
    };
  }

  // 2. Find companies using that technology. Over-fetch when post-filtering.
  const orgLimit = overfetch ? Math.min(50, companyLimit * 4) : companyLimit;
  const orgsRes = await sumbleFetch("POST", "/organizations/find", {
    filters: { query: term, technologies: [techName] },
    limit: orgLimit,
    offset: 0,
  });
  if (!orgsRes.found) return { found: false, error: orgsRes.error, errorCode: orgsRes.errorCode, prospects: [], focusResolved: techName };
  let orgs = parseOrgs(orgsRes.data);
  if (applyIndustryFilter) {
    const want = industry.toLowerCase();
    orgs = orgs.filter((o) => (o.industry || "").toLowerCase().includes(want));
  }
  if (applySizeFilter) {
    orgs = orgs.filter((o) => matchesSize(o.employees, sizes));
  }
  orgs = orgs.filter((o) => o.domain).slice(0, companyLimit);

  // 3. Find people at each company (sequential — Sumble allows 10 req/sec).
  const prospects: SumbleProspect[] = [];
  let credits = parseCredits(orgsRes.data);
  const peopleFilters: Record<string, unknown> = {};
  if (c.jobFunctions?.length) peopleFilters.job_functions = c.jobFunctions;
  if (c.jobLevels?.length) peopleFilters.job_levels = c.jobLevels;
  if (c.countries?.length) peopleFilters.countries = c.countries;

  for (const org of orgs) {
    const peopleRes = await sumbleFetch("POST", "/people/find", {
      organization: { domain: org.domain },
      filters: peopleFilters,
      limit: perCompany,
      offset: 0,
    });
    if (!peopleRes.found) continue;
    credits = parseCredits(peopleRes.data);
    for (const p of parsePeople(peopleRes.data)) {
      prospects.push({ ...p, company: org.name, companyDomain: org.domain, industry: org.industry });
    }
  }

  return { found: true, prospects, credits, focusResolved: techName, companiesScanned: orgs.length };
}

// ══════════════════════════════════════════════════════════════
// Customer Discovery Engine — turn a PORTFOLIO COMPANY into a list of
// likely CUSTOMERS, scored by technographic fit + buying signals.
//
// Pipeline (per portfolio company):
//   1. profileSeller (Claude)  → comparable technologies + ICP + decision roles
//   2. discover (Sumble)       → companies already using comparable tech
//   3. score (heuristic)       → tech overlap + industry/size + hiring hits
//   4. enrich top N (Sumble)   → hiring signals + decision-makers
//   5. outreach (Claude)       → angle + suggested match per opportunity
//
// Hybrid by design: the heuristic scores EVERY candidate cheaply; Claude only
// runs twice (one profile call + one batch outreach call) to respect the
// Anthropic per-minute token limit and keep cost predictable.
// ══════════════════════════════════════════════════════════════

/** Claude-derived (or heuristic-fallback) profile of what the portco SELLS. */
export interface SellerProfile {
  category: string;
  valueProp: string;
  /** Searchable in Sumble — competitor/adjacent products a prospect would use. */
  comparableTechnologies: string[];
  /** Industries a good customer tends to be in. */
  targetIndustries: string[];
  /** Job functions for decision-makers (people/find). */
  targetRoles: string[];
  /** Subset of C-Team / VP / Director / Manager / Senior. */
  targetJobLevels: string[];
  /** Phrases in job posts that signal a need (displacement / adoption). */
  buyingSignalKeywords: string[];
  minEmployees?: number;
  maxEmployees?: number;
}

export interface OppEvidence {
  /** Comparable technologies this company is detected using. */
  techMatches: string[];
  /** Job titles whose posting matched a buying-signal keyword. */
  hiringHits: string[];
  industryMatch: boolean;
  sizeMatch: boolean;
}

export interface OpportunityCompany {
  name: string;
  domain?: string;
  industry?: string;
  employees?: number;
  /** 0-100 heuristic fit. */
  fitScore: number;
  likelihood: "High" | "Medium" | "Low";
  evidence: OppEvidence;
  /** One line on why this fits the portfolio company. */
  suggestedMatch: string;
  /** Recommended outreach angle based on observed gaps / tech in use. */
  outreachAngle: string;
  decisionMakers: SumbleProspect[];
}

export interface DiscoveryResult {
  found: boolean;
  error?: string;
  errorCode?: string;
  /** The portfolio company we prospected FOR. */
  seller: string;
  profile?: SellerProfile;
  opportunities: OpportunityCompany[];
  credits?: SumbleCredits;
  generatedAt?: string;
  cached?: boolean;
  /** True when Claude profiled the seller / wrote outreach (vs. heuristic-only). */
  usedClaude: boolean;
}

export interface DiscoveryOptions {
  companyName: string;
  sector?: string;
  description?: string;
  website?: string;
  maxTechnologies?: number;
  companiesPerTech?: number;
  topN?: number;
  peoplePerCompany?: number;
}

const VALID_LEVELS = ["C-Team", "VP", "Director", "Manager", "Senior"];

const DISCOVERY_SYSTEM = `You are a B2B sales-intelligence analyst. Given a venture-backed company's product, you profile it so we can find its likely CUSTOMERS using technographic data (which companies use which technologies, and what they hire for).

Think about competitive displacement and adjacency: a company that already uses a COMPARABLE or COMPETING product understands the category, has budget, and is a viable target.

Return ONLY a JSON object, no prose, no markdown fences, in exactly this shape:
{
  "category": "short product category",
  "valueProp": "one sentence on what it does",
  "comparableTechnologies": ["..."],
  "targetIndustries": ["..."],
  "targetRoles": ["..."],
  "targetJobLevels": ["..."],
  "buyingSignalKeywords": ["..."],
  "minEmployees": 0,
  "maxEmployees": 0
}

Rules:
- comparableTechnologies: 3-6 REAL, named products/tools/platforms a prospect company would actually use or post jobs about (competitors and adjacent tools), e.g. "Splunk", "Snowflake", "Datadog", "Okta". These drive the search — be concrete, no generic categories.
- targetIndustries: 2-5 industries a strong customer is in (plain English).
- targetRoles: 2-4 decision-maker job FUNCTIONS (e.g. "Engineering", "Security", "Data", "IT", "Operations").
- targetJobLevels: choose from exactly these values: C-Team, VP, Director, Manager, Senior.
- buyingSignalKeywords: 3-6 short phrases that would appear in a prospect's job postings when they have the need this product solves.
- minEmployees / maxEmployees: rough headcount band for an ideal customer (use 0 for "no limit").`;

function buildSellerPrompt(o: DiscoveryOptions): string {
  const lines: string[] = [];
  lines.push(`Company: ${o.companyName}`);
  if (o.sector) lines.push(`Focus area / sector: ${o.sector}`);
  if (o.website) lines.push(`Website: ${o.website}`);
  if (o.description) lines.push(`What they do: ${o.description}`);
  lines.push("");
  lines.push("Profile this company's product and its ideal customer per the schema.");
  return lines.join("\n");
}

function cleanStrArray(v: JsonValue | undefined, max: number): string[] {
  return asArr(v)
    .map((x) => (typeof x === "string" ? x.trim() : ""))
    .filter(Boolean)
    .slice(0, max);
}

function normalizeProfile(d: Record<string, JsonValue>): SellerProfile {
  const levels = cleanStrArray(d.targetJobLevels, 5).filter((l) =>
    VALID_LEVELS.some((v) => v.toLowerCase() === l.toLowerCase()),
  );
  return {
    category: str(d.category) || "",
    valueProp: str(d.valueProp) || "",
    comparableTechnologies: cleanStrArray(d.comparableTechnologies, 6),
    targetIndustries: cleanStrArray(d.targetIndustries, 5),
    targetRoles: cleanStrArray(d.targetRoles, 4),
    targetJobLevels: levels.length ? levels : ["VP", "Director"],
    buyingSignalKeywords: cleanStrArray(d.buyingSignalKeywords, 6),
    minEmployees: num(d.minEmployees) || undefined,
    maxEmployees: num(d.maxEmployees) || undefined,
  };
}

// Heuristic fallback when Claude is unavailable: use the portco's own focus as
// the single comparable "technology" and apply sensible role defaults.
function fallbackProfile(o: DiscoveryOptions): SellerProfile {
  const focus = (o.sector || o.companyName).trim();
  return {
    category: focus,
    valueProp: o.description?.slice(0, 160) || "",
    comparableTechnologies: [focus],
    targetIndustries: [],
    targetRoles: ["Engineering", "IT"],
    targetJobLevels: ["VP", "Director"],
    buyingSignalKeywords: [],
  };
}

async function profileSeller(o: DiscoveryOptions): Promise<{ profile: SellerProfile; usedClaude: boolean }> {
  const res = await callClaudeJSON<Record<string, JsonValue>>(DISCOVERY_SYSTEM, buildSellerPrompt(o), 1200);
  if (res.ok && res.data) {
    const profile = normalizeProfile(res.data);
    if (profile.comparableTechnologies.length > 0) return { profile, usedClaude: true };
  }
  return { profile: fallbackProfile(o), usedClaude: false };
}

function sizeWithin(employees: number | undefined, min?: number, max?: number): boolean {
  if (employees == null) return false;
  if (min && employees < min) return false;
  if (max && employees > max) return false;
  return !!(min || max); // only counts as a "match" when a band was specified
}

// 0-100. Tech overlap is the strongest signal (displacement), then industry/size
// fit, then active hiring against the buying-signal keywords.
function scoreFit(techMatches: number, industryMatch: boolean, sizeMatch: boolean, hiringHits: number): number {
  const tech = Math.min(techMatches, 3) * 15; // up to 45
  const industry = industryMatch ? 20 : 0;
  const size = sizeMatch ? 15 : 0;
  const hiring = Math.min(hiringHits, 4) * 5; // up to 20
  return Math.min(100, tech + industry + size + hiring);
}

function likelihoodFor(score: number): "High" | "Medium" | "Low" {
  if (score >= 70) return "High";
  if (score >= 45) return "Medium";
  return "Low";
}

interface Candidate {
  org: OrgLite;
  techMatches: string[];
  industryMatch: boolean;
  sizeMatch: boolean;
  hiringHits: string[];
  people: SumbleProspect[];
  score: number;
}

// Claude batch pass: write an outreach angle + suggested-match line per company.
// One call for all top opportunities (token-efficient, rate-limit friendly).
async function enrichOutreach(seller: string, profile: SellerProfile, opps: OpportunityCompany[]): Promise<void> {
  if (opps.length === 0) return;
  const system = `You write concise B2B sales guidance. For each prospect company, given the SELLER's product and the evidence we found, return an outreach angle and a one-line fit rationale.

Return ONLY a JSON object: {"items":[{"index":0,"outreachAngle":"...","suggestedMatch":"..."}]}
- outreachAngle: 1-2 sentences. Reference the specific evidence (technologies they use / what they're hiring for) and the gap ${seller} fills. Concrete, not generic. No greeting.
- suggestedMatch: one line on why this company is a good fit for ${seller}.`;

  const lines: string[] = [];
  lines.push(`SELLER: ${seller} — ${profile.category}. ${profile.valueProp}`);
  lines.push(`What signals a customer: uses ${profile.comparableTechnologies.join(", ")}; hires around ${profile.buyingSignalKeywords.join(", ") || "n/a"}.`);
  lines.push("");
  lines.push("PROSPECTS:");
  opps.forEach((o, i) => {
    const ev: string[] = [];
    if (o.evidence.techMatches.length) ev.push(`uses ${o.evidence.techMatches.join(", ")}`);
    if (o.evidence.hiringHits.length) ev.push(`hiring: ${o.evidence.hiringHits.join(", ")}`);
    if (o.evidence.industryMatch) ev.push(`industry fit (${o.industry || ""})`);
    lines.push(`${i}. ${o.name}${o.industry ? ` [${o.industry}]` : ""} — ${ev.join("; ") || "comparable tech in use"}`);
  });

  const res = await callClaudeJSON<{ items?: Array<{ index?: number; outreachAngle?: string; suggestedMatch?: string }> }>(
    system,
    lines.join("\n"),
    1600,
  );
  if (!res.ok || !res.data?.items) return;
  for (const item of res.data.items) {
    const idx = typeof item.index === "number" ? item.index : -1;
    if (idx < 0 || idx >= opps.length) continue;
    if (item.outreachAngle) opps[idx].outreachAngle = String(item.outreachAngle).trim();
    if (item.suggestedMatch) opps[idx].suggestedMatch = String(item.suggestedMatch).trim();
  }
}

export async function buildCustomerDiscovery(o: DiscoveryOptions): Promise<DiscoveryResult> {
  const maxTechnologies = Math.min(6, Math.max(1, o.maxTechnologies ?? 4));
  const companiesPerTech = Math.min(10, Math.max(1, o.companiesPerTech ?? 6));
  const topN = Math.min(10, Math.max(1, o.topN ?? 6));
  const peoplePerCompany = Math.min(5, Math.max(1, o.peoplePerCompany ?? 3));
  const generatedAt = new Date().toISOString().split("T")[0];

  if (!isSumbleConfigured()) {
    return { found: false, error: "SUMBLE_API_KEY is not configured", errorCode: "no_key", seller: o.companyName, opportunities: [], usedClaude: false };
  }

  // 1. Profile the seller (Claude, with heuristic fallback).
  const { profile, usedClaude } = await profileSeller(o);
  const techs = profile.comparableTechnologies.slice(0, maxTechnologies);

  // 2. Discover companies using each comparable technology; aggregate by domain.
  const orgMap = new Map<string, { org: OrgLite; techMatches: Set<string> }>();
  let credits: SumbleCredits | undefined;
  for (const tech of techs) {
    const techRes = await sumbleFetch("POST", "/technologies/find", { query: tech });
    if (!techRes.found) {
      if (techRes.errorCode === "unauthorized" || techRes.errorCode === "no_credits") {
        return { found: false, error: techRes.error, errorCode: techRes.errorCode, seller: o.companyName, profile, opportunities: [], usedClaude };
      }
      continue;
    }
    const techName = str(asObj(asArr(asObj(techRes.data).technologies)[0]).name) || tech;
    const orgsRes = await sumbleFetch("POST", "/organizations/find", {
      filters: { query: tech, technologies: [techName] },
      limit: companiesPerTech,
      offset: 0,
    });
    if (!orgsRes.found) continue;
    credits = parseCredits(orgsRes.data);
    for (const org of parseOrgs(orgsRes.data)) {
      if (!org.domain) continue;
      const key = org.domain.toLowerCase();
      const entry = orgMap.get(key) || { org, techMatches: new Set<string>() };
      entry.techMatches.add(tech);
      orgMap.set(key, entry);
    }
  }

  if (orgMap.size === 0) {
    return { found: true, seller: o.companyName, profile, opportunities: [], credits, generatedAt, usedClaude };
  }

  // 3. Heuristic score every candidate (cheap, deterministic).
  const wantIndustries = profile.targetIndustries.map((s) => s.toLowerCase()).filter(Boolean);
  let candidates: Candidate[] = [...orgMap.values()].map(({ org, techMatches }) => {
    const industryMatch = wantIndustries.length > 0 && wantIndustries.some((w) => (org.industry || "").toLowerCase().includes(w));
    const sizeMatch = sizeWithin(org.employees, profile.minEmployees, profile.maxEmployees);
    const tm = [...techMatches];
    return { org, techMatches: tm, industryMatch, sizeMatch, hiringHits: [], people: [], score: scoreFit(tm.length, industryMatch, sizeMatch, 0) };
  });
  candidates.sort((a, b) => b.score - a.score);

  // 4. Enrich the top N: hiring signals + decision-makers (credit-gated).
  const top = candidates.slice(0, topN);
  const peopleFilters: Record<string, unknown> = {};
  if (profile.targetRoles.length) peopleFilters.job_functions = profile.targetRoles;
  if (profile.targetJobLevels.length) peopleFilters.job_levels = profile.targetJobLevels;
  const kws = profile.buyingSignalKeywords.map((k) => k.toLowerCase()).filter(Boolean);

  for (const cand of top) {
    const domain = cand.org.domain;
    if (!domain) continue;

    // Hiring signals → match buying-signal keywords against recent postings.
    if (kws.length) {
      const jobsRes = await sumbleFetch("POST", "/jobs/find", {
        organization: { domain },
        filters: {},
        include_descriptions: false,
        limit: 6,
        offset: 0,
      });
      if (jobsRes.found) {
        credits = parseCredits(jobsRes.data) || credits;
        const hits = new Set<string>();
        for (const j of parseJobs(jobsRes.data)) {
          const hay = `${j.title} ${j.teams || ""} ${j.technologies || ""}`.toLowerCase();
          if (kws.some((k) => hay.includes(k)) && j.title) hits.add(j.title);
        }
        cand.hiringHits = [...hits].slice(0, 4);
      }
    }
    cand.score = scoreFit(cand.techMatches.length, cand.industryMatch, cand.sizeMatch, cand.hiringHits.length);

    // Decision-makers.
    const peopleRes = await sumbleFetch("POST", "/people/find", {
      organization: { domain },
      filters: peopleFilters,
      limit: peoplePerCompany,
      offset: 0,
    });
    if (peopleRes.found) {
      credits = parseCredits(peopleRes.data) || credits;
      cand.people = parsePeople(peopleRes.data).map((p) => ({
        ...p,
        company: cand.org.name,
        companyDomain: cand.org.domain,
        industry: cand.org.industry,
      }));
    }
  }
  top.sort((a, b) => b.score - a.score);

  // 5. Shape opportunities; heuristic angle first, then Claude refines (if available).
  const opportunities: OpportunityCompany[] = top.map((c) => ({
    name: c.org.name,
    domain: c.org.domain,
    industry: c.org.industry,
    employees: c.org.employees,
    fitScore: c.score,
    likelihood: likelihoodFor(c.score),
    evidence: { techMatches: c.techMatches, hiringHits: c.hiringHits, industryMatch: c.industryMatch, sizeMatch: c.sizeMatch },
    suggestedMatch: `${o.companyName} — already uses ${c.techMatches.join(", ") || "comparable tech"}.`,
    outreachAngle: c.techMatches.length
      ? `Uses ${c.techMatches.join(", ")}${c.hiringHits.length ? `; hiring for ${c.hiringHits.join(", ")}` : ""} — strong fit to introduce ${o.companyName}.`
      : `Comparable technology in use — candidate for ${o.companyName}.`,
    decisionMakers: c.people,
  }));

  if (usedClaude) {
    try {
      await enrichOutreach(o.companyName, profile, opportunities);
    } catch (e) {
      console.error("[discovery] outreach enrichment failed:", e); // non-fatal
    }
  }

  return { found: true, seller: o.companyName, profile, opportunities, credits, generatedAt, usedClaude };
}

// Resolve a company name → its primary domain via organizations/match (1 credit).
// Used by the Target Accounts finder to turn pasted company names into the
// domains Apollo's people-search needs. Returns null when no confident match.
export async function matchOrganization(
  name: string,
  website?: string,
  location?: string,
): Promise<{ org: SumbleOrg | null; credits: SumbleCredits; error?: string; errorCode?: string }> {
  const res = await sumbleFetch("POST", "/organizations/match", {
    organizations: [{ name, url: website || undefined, location: location || undefined }],
  });
  if (!res.found) return { org: null, credits: {}, error: res.error, errorCode: res.errorCode };
  return { org: parseMatch(res.data), credits: parseCredits(res.data) };
}

export function isSumbleConfigured(): boolean {
  return !!process.env.SUMBLE_API_KEY;
}
