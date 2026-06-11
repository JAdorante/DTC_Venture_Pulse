// Anthropic (Claude) integration — drafts outreach emails for CRM contacts.
// Uses the Messages API: POST https://api.anthropic.com/v1/messages
// Key is read server-side from ANTHROPIC_API_KEY and never exposed to the client.

const ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";
// Sonnet is fast + strong for short-form drafting. Change here to use Opus.
const MODEL = "claude-sonnet-4-6";

export interface EmailDraftInput {
  /** Recipient contact. */
  contactName: string;
  contactTitle?: string;
  contactCompany?: string;
  contactSector?: string;
  /** What the email should accomplish (e.g. "Invite to our June portfolio dinner"). */
  purpose: string;
  /** "Warm" | "Professional" | "Brief" — steers voice/length. */
  tone?: string;
  /** Anything the sender wants woven in (dates, links, specifics). */
  notes?: string;
  /** Recent interaction summaries, newest first — gives Claude history to reference. */
  history?: string[];
  /** Who the email is from (sender name / signature). */
  senderName?: string;
  senderOrg?: string;
}

export interface EmailDraftResult {
  found: boolean;
  subject?: string;
  body?: string;
  error?: string;
}

function buildPrompt(input: EmailDraftInput): string {
  const lines: string[] = [];
  lines.push(`Recipient: ${input.contactName}`);
  if (input.contactTitle) lines.push(`Title: ${input.contactTitle}`);
  if (input.contactCompany) lines.push(`Company: ${input.contactCompany}`);
  if (input.contactSector) lines.push(`Sector: ${input.contactSector}`);
  lines.push("");
  lines.push(`Goal of this email: ${input.purpose}`);
  if (input.notes) lines.push(`Details to include: ${input.notes}`);
  lines.push(`Desired tone: ${input.tone || "Warm"}`);
  if (input.history && input.history.length > 0) {
    lines.push("");
    lines.push("Recent interaction history with this contact (newest first):");
    for (const h of input.history.slice(0, 6)) lines.push(`- ${h}`);
  }
  lines.push("");
  lines.push(
    `Sender: ${input.senderName || "[Your name]"}${input.senderOrg ? `, ${input.senderOrg}` : ""}`,
  );
  return lines.join("\n");
}

const SYSTEM_PROMPT = `You are an assistant that drafts concise, professional outreach emails for a venture capital relationship manager.

Rules:
- Write a complete email: a short subject line and a body.
- Keep it brief and human — usually 3 short paragraphs or fewer. Respect the requested tone.
- Reference the interaction history naturally when it helps; never invent facts, dates, links, or commitments that weren't provided.
- Use the sender name in the sign-off. If the sender name is a placeholder like "[Your name]", leave the sign-off as a placeholder rather than inventing one.
- Do not use placeholders for things you were given. Do not add "[insert ...]" unless the detail is genuinely missing and essential.
- Output ONLY a JSON object, no markdown, no preamble, in exactly this shape:
{"subject": "...", "body": "..."}
The body should use real newlines (\\n) between paragraphs.`;

export async function draftEmail(input: EmailDraftInput): Promise<EmailDraftResult> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { found: false, error: "ANTHROPIC_API_KEY is not configured" };
  }

  let res: Response;
  try {
    res = await fetch(ANTHROPIC_API_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1024,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: buildPrompt(input) }],
      }),
    });
  } catch (err) {
    return { found: false, error: err instanceof Error ? err.message : "Request to Claude failed" };
  }

  if (!res.ok) {
    let detail = `Claude API error (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      /* ignore parse error */
    }
    return { found: false, error: detail };
  }

  let data: { content?: Array<{ type: string; text?: string }> };
  try {
    data = await res.json();
  } catch {
    return { found: false, error: "Could not parse Claude response" };
  }

  const text = (data.content || [])
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text as string)
    .join("")
    .trim();

  if (!text) return { found: false, error: "Claude returned an empty response" };

  // Claude is instructed to return raw JSON; strip any stray code fences just in case.
  const cleaned = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  try {
    const parsed = JSON.parse(cleaned) as { subject?: string; body?: string };
    return {
      found: true,
      subject: (parsed.subject || "").trim(),
      body: (parsed.body || "").trim(),
    };
  } catch {
    // Fall back to using the whole response as the body if JSON parsing fails.
    return { found: true, subject: "", body: text };
  }
}

// ── Generic JSON completion ──────────────────────────────────────
// A single, reusable Claude call that returns a parsed JSON object. No tools,
// no streaming — used by features that need structured reasoning (e.g. the
// Customer Discovery engine). Retries transient 429s like scanSignals.
export interface ClaudeJSONResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  /** "no_key" | "rate_limited" | "network" | "parse" | "error" */
  errorCode?: string;
}

export async function callClaudeJSON<T>(
  system: string,
  user: string,
  maxTokens = 2000,
): Promise<ClaudeJSONResult<T>> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { ok: false, error: "ANTHROPIC_API_KEY is not configured", errorCode: "no_key" };

  const body = JSON.stringify({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: "user", content: user }],
  });

  const maxAttempts = 3;
  let lastError = "";
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body,
      });
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Request to Claude failed", errorCode: "network" };
    }

    if (res.ok) {
      let data: { content?: Array<{ type: string; text?: string }> };
      try {
        data = await res.json();
      } catch {
        return { ok: false, error: "Could not parse Claude response", errorCode: "parse" };
      }
      const text = (data.content || [])
        .filter((b) => b.type === "text" && b.text)
        .map((b) => b.text as string)
        .join("\n")
        .trim();
      if (!text) return { ok: false, error: "Claude returned an empty response", errorCode: "parse" };
      const json = extractJsonObject(text);
      if (!json) return { ok: false, error: "Claude did not return parseable JSON", errorCode: "parse" };
      try {
        return { ok: true, data: JSON.parse(json) as T };
      } catch {
        return { ok: false, error: "Claude returned malformed JSON", errorCode: "parse" };
      }
    }

    let detail = `Claude API error (${res.status})`;
    try {
      const b = (await res.clone().json()) as { error?: { message?: string } };
      if (b?.error?.message) detail = b.error.message;
    } catch {
      /* ignore */
    }
    if (res.status === 429 && attempt < maxAttempts) {
      const retryAfter = Number(res.headers.get("retry-after")) || attempt * 15;
      await new Promise((r) => setTimeout(r, Math.min(60, retryAfter) * 1000));
      lastError = detail;
      continue;
    }
    return { ok: false, error: lastError || detail, errorCode: res.status === 429 ? "rate_limited" : "error" };
  }
}

// `extractJsonObject` is defined below (hoisted via function declaration) and
// also reused by scanSignals.

// ── Signal Scan (relationship radar) ─────────────────────────────
// Uses Claude + the server-side web_search tool to find recent news about the
// firm's portfolio + network companies, attribute each signal to people in the
// network, and draft warm outreach. Claude runs the search loop internally and
// returns a single final message; we parse the JSON out of it.

export interface SignalPortco {
  name: string;
  sector?: string;
  stage?: string;
  themes?: string;
}

export interface SignalPerson {
  name: string;
  title?: string;
  company?: string;
  strength?: string;
  sector?: string;
  email?: string;
  lastContact?: string;
}

export interface SignalScanInput {
  windowDays: number;
  portcos: SignalPortco[];
  /** Network companies to also scan for news (search targets). */
  companies: string[];
  /** Network people — the attribution pool. */
  people: SignalPerson[];
}

export interface SignalRecommendation {
  person: string;
  company: string;
  email: string;
  category: string;
  signal: string;
  sourceUrl?: string;
  subject: string;
  body: string;
  relevance: number;
  justification: string;
  urgency: "High" | "Medium" | "Low" | string;
  timing: string;
}

export interface SignalAwarenessItem {
  company: string;
  person?: string;
  category: string;
  summary: string;
  sourceUrl?: string;
}

export interface SignalScanResult {
  found: boolean;
  error?: string;
  recommendations: SignalRecommendation[];
  otherSignals: SignalAwarenessItem[];
  compliance: string[];
  /** How many signals this scan added to the store (0 when just reading). */
  newCount?: number;
  /** Raw model text, kept for debugging when JSON parsing fails. */
  raw?: string;
}

const SIGNAL_SYSTEM_PROMPT = `You are a relationship-intelligence analyst for a venture capital firm. You scan recent public news and attribute it to people in the firm's network, then draft warm, high-signal outreach.

Method:
1. SEARCH the web for recent developments (within the configured window) about the listed portfolio companies, their sectors/themes, and the listed network companies. Use web search liberally; prefer reputable sources (company blogs, news outlets, regulatory filings). Do NOT fabricate news — every signal must be grounded in a real search result with a URL.
2. CATEGORIZE each real signal into exactly one of: "Funding/M&A", "Product/Milestone", "Executive Movement", "Thought Leadership", "Partnership/Customer Win", "Crisis/Regulatory", "Industry Trend", "Personal Milestone".
3. ATTRIBUTE each signal to one or more people from the provided network list, with a relevance score 1-10. Direct (they work at / are named in the company) scores highest; strong-indirect (same sector + thesis overlap) and warm-connection (investor/advisor/portfolio overlap) can also qualify. ONLY produce an outreach recommendation when relevance >= 7.
4. DRAFT outreach for each qualifying attribution: a warm personalized subject (<8 words) and a 2-3 sentence body that references the specific signal, adds genuine value, and suggests a concrete next step (congrats, call, intro, share insight). Never spammy or purely self-serving. Use the person's real email from the list.
5. FLAG any compliance/confidentiality concerns (e.g. material non-public info, regulated communications) in the compliance array.

Output ONLY a single JSON object, no prose, no markdown fences, in exactly this shape:
{
  "recommendations": [
    {"person":"","company":"","email":"","category":"","signal":"","sourceUrl":"","subject":"","body":"","relevance":0,"justification":"","urgency":"High|Medium|Low","timing":"this week|next 7 days|within month"}
  ],
  "otherSignals": [
    {"company":"","person":"","category":"","summary":"","sourceUrl":""}
  ],
  "compliance": []
}
Sort recommendations by relevance then urgency (highest first) and include at most 10. Put real-but-lower-relevance or unattributed signals in otherSignals. If you find no real signals, return empty arrays. Body text uses real \\n newlines.`;

function buildSignalPrompt(input: SignalScanInput): string {
  const lines: string[] = [];
  lines.push(`News window: the last ${input.windowDays} days. Today's context: treat anything older as stale.`);
  lines.push("");
  lines.push("PORTFOLIO COMPANIES (primary search targets):");
  for (const p of input.portcos) {
    const bits = [p.name];
    if (p.sector) bits.push(`sector: ${p.sector}`);
    if (p.stage) bits.push(`stage: ${p.stage}`);
    if (p.themes) bits.push(`themes: ${p.themes}`);
    lines.push(`- ${bits.join(" | ")}`);
  }
  if (input.companies.length > 0) {
    lines.push("");
    lines.push("OTHER NETWORK COMPANIES (also scan):");
    lines.push(input.companies.join(", "));
  }
  lines.push("");
  lines.push("NETWORK PEOPLE (attribution pool — Name | Company | sector | email):");
  for (const person of input.people) {
    lines.push(
      `- ${person.name} | ${person.company || ""} | ${person.sector || ""} | ${person.email || ""}`,
    );
  }
  return lines.join("\n");
}

function extractJsonObject(text: string): string | null {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) return text.slice(start, end + 1);
  return null;
}

export async function scanSignals(input: SignalScanInput): Promise<SignalScanResult> {
  const empty = { recommendations: [], otherSignals: [], compliance: [] };
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return { found: false, error: "ANTHROPIC_API_KEY is not configured", ...empty };

  // Search budget — kept very low because each search turn re-feeds the whole
  // prompt as input tokens, which compounds hard against per-minute rate limits.
  // 2-3 searches is about the ceiling that fits Anthropic Tier 1 (30k TPM).
  const maxUses = Math.min(3, Math.max(2, input.portcos.length));

  const requestBody = JSON.stringify({
    model: MODEL,
    max_tokens: 8000,
    system: SIGNAL_SYSTEM_PROMPT,
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: maxUses }],
    messages: [{ role: "user", content: buildSignalPrompt(input) }],
  });

  // Retry transient 429s (rate limits), honouring Retry-After when present.
  let res: Response;
  let lastError = "";
  const maxAttempts = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      res = await fetch(ANTHROPIC_API_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: requestBody,
      });
    } catch (err) {
      return { found: false, error: err instanceof Error ? err.message : "Request to Claude failed", ...empty };
    }

    if (res.ok) break;

    let detail = `Claude API error (${res.status})`;
    try {
      const body = (await res.clone().json()) as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch {
      /* ignore */
    }

    if (res.status === 429 && attempt < maxAttempts) {
      const retryAfter = Number(res.headers.get("retry-after")) || attempt * 20;
      await new Promise((r) => setTimeout(r, Math.min(60, retryAfter) * 1000));
      lastError = detail;
      continue;
    }

    if (res.status === 429) {
      return {
        found: false,
        error:
          "Anthropic rate limit hit (your org allows 30,000 input tokens/min). The scan was trimmed and retried but still exceeded it — wait a minute and try again, or raise your tier in the Anthropic console.",
        ...empty,
      };
    }
    return { found: false, error: lastError || detail, ...empty };
  }

  let data: { content?: Array<{ type: string; text?: string }> };
  try {
    data = await res.json();
  } catch {
    return { found: false, error: "Could not parse Claude response", ...empty };
  }

  const text = (data.content || [])
    .filter((b) => b.type === "text" && b.text)
    .map((b) => b.text as string)
    .join("\n")
    .trim();

  if (!text) return { found: false, error: "Claude returned no text (only tool calls)", ...empty };

  const json = extractJsonObject(text);
  if (!json) return { found: false, error: "Claude did not return parseable JSON", raw: text, ...empty };

  try {
    const parsed = JSON.parse(json) as {
      recommendations?: SignalRecommendation[];
      otherSignals?: SignalAwarenessItem[];
      compliance?: string[];
    };
    const recommendations = (parsed.recommendations || [])
      .filter((r) => (r.relevance ?? 0) >= 7)
      .sort((a, b) => (b.relevance ?? 0) - (a.relevance ?? 0))
      .slice(0, 10);
    return {
      found: true,
      recommendations,
      otherSignals: parsed.otherSignals || [],
      compliance: parsed.compliance || [],
    };
  } catch {
    return { found: false, error: "Claude returned malformed JSON", raw: text, ...empty };
  }
}
