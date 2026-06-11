import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { scanSignals, fetchSignals } from "@/utils/anthropic.functions";
import type { SignalScanResult, SignalRecommendation, SignalAwarenessItem } from "@/utils/anthropic.server";
import type { Contact } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EmailDraftDialog } from "@/components/crm/EmailDraftDialog";
import {
  Radar,
  Sparkles,
  Mail,
  Copy,
  ExternalLink,
  AlertTriangle,
  Loader2,
  Newspaper,
  Wand2,
} from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/signals")({
  head: () => ({
    meta: [
      { title: "Signals — VenturePulse" },
      { name: "description", content: "Relationship radar: recent news mapped to your network" },
    ],
  }),
  loader: () => fetchSignals(),
  component: SignalsPage,
});

const urgencyClass: Record<string, string> = {
  High: "bg-red-50 text-red-700 border-red-200",
  Medium: "bg-amber-50 text-amber-700 border-amber-200",
  Low: "bg-slate-100 text-slate-600 border-slate-200",
};

const categoryClass: Record<string, string> = {
  "Funding/M&A": "bg-emerald-50 text-emerald-700 border-emerald-200",
  "Product/Milestone": "bg-blue-50 text-blue-700 border-blue-200",
  "Executive Movement": "bg-purple-50 text-purple-700 border-purple-200",
  "Thought Leadership": "bg-indigo-50 text-indigo-700 border-indigo-200",
  "Partnership/Customer Win": "bg-teal-50 text-teal-700 border-teal-200",
  "Crisis/Regulatory": "bg-red-50 text-red-700 border-red-200",
  "Industry Trend": "bg-sky-50 text-sky-700 border-sky-200",
  "Personal Milestone": "bg-pink-50 text-pink-700 border-pink-200",
};

// Build a minimal Contact for the email dialog from a recommendation.
function contactFromRec(rec: SignalRecommendation): Contact {
  return {
    id: `signal-${rec.email || rec.person}`,
    name: rec.person,
    title: "",
    company: rec.company,
    email: rec.email,
    phone: "",
    address: "",
    prime: "",
    sector: "",
    areasOfInterest: [],
    temperature: "Warm",
    portCoIntros: [],
    eventsAttended: [],
    eventsInvited: [],
    interactions: [],
  };
}

function SignalsPage() {
  const stored = Route.useLoaderData();
  const [windowDays, setWindowDays] = useState("14");
  const [scanning, setScanning] = useState(false);
  // Seed from stored signals so a refresh keeps showing them. Null only if nothing stored.
  const [result, setResult] = useState<SignalScanResult | null>(
    stored && (stored.recommendations.length > 0 || stored.otherSignals.length > 0) ? stored : null,
  );
  const [draftOpen, setDraftOpen] = useState(false);
  const [draftContact, setDraftContact] = useState<Contact | null>(null);
  const [draftSeed, setDraftSeed] = useState<{ purpose: string; notes: string }>({ purpose: "", notes: "" });

  const runScan = async () => {
    setScanning(true);
    setResult(null);
    try {
      const res = await scanSignals({ data: { windowDays: Number(windowDays) } });
      if (!res.found && res.error) {
        toast.error(res.error);
      } else {
        const total = res.recommendations.length + res.otherSignals.length;
        const newCount = res.newCount ?? 0;
        if (newCount === 0) toast.info(total > 0 ? "No new signals — showing stored ones." : "No signals found yet.");
        else toast.success(`${newCount} new signal${newCount !== 1 ? "s" : ""} added · ${total} total`);
      }
      setResult(res);
    } catch (e) {
      console.error("scanSignals failed", e);
      toast.error("Scan failed — see console.");
    } finally {
      setScanning(false);
    }
  };

  const openInMail = (rec: SignalRecommendation) => {
    if (!rec.email) {
      toast.error("No email on file for this contact.");
      return;
    }
    const url = `mailto:${encodeURIComponent(rec.email)}?subject=${encodeURIComponent(
      rec.subject,
    )}&body=${encodeURIComponent(rec.body)}`;
    window.location.href = url;
  };

  const copyRec = async (rec: SignalRecommendation) => {
    try {
      await navigator.clipboard.writeText(`Subject: ${rec.subject}\n\n${rec.body}`);
      toast.success("Copied draft");
    } catch {
      toast.error("Could not copy.");
    }
  };

  const refine = (rec: SignalRecommendation) => {
    setDraftContact(contactFromRec(rec));
    setDraftSeed({
      purpose: `${rec.category}: ${rec.signal}`,
      notes: rec.sourceUrl ? `Reference: ${rec.sourceUrl}` : "",
    });
    setDraftOpen(true);
  };

  // Group awareness signals by company.
  const grouped = (result?.otherSignals || []).reduce<Record<string, SignalAwarenessItem[]>>((acc, s) => {
    const key = s.company || "Other";
    (acc[key] ||= []).push(s);
    return acc;
  }, {});

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Radar className="h-5 w-5 text-primary" /> Signal Radar
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Claude scans recent news about your portfolio + network companies, maps it to people you know,
            and drafts warm outreach. Powered by web search.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Select value={windowDays} onValueChange={setWindowDays}>
            <SelectTrigger className="h-9 w-32 text-sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="7">Last 7 days</SelectItem>
              <SelectItem value="14">Last 14 days</SelectItem>
              <SelectItem value="30">Last 30 days</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={runScan} disabled={scanning}>
            {scanning ? <><Loader2 className="h-4 w-4 animate-spin" /> Scanning…</> : <><Sparkles className="h-4 w-4" /> Run scan</>}
          </Button>
        </div>
      </div>

      {scanning && (
        <div className="rounded-lg border border-border bg-muted/30 p-8 text-center text-sm text-muted-foreground">
          <Loader2 className="h-6 w-6 animate-spin mx-auto mb-3 text-primary" />
          Searching the web and reasoning over your network. This can take 30–90 seconds.
        </div>
      )}

      {!scanning && (!result || (result.recommendations.length === 0 && result.otherSignals.length === 0)) && (
        <div className="rounded-lg border border-dashed border-border p-10 text-center">
          <Newspaper className="h-8 w-8 mx-auto mb-3 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {result
              ? "No signals stored yet. A scan found nothing new in this window — try a wider window, or check the dev console if you expected results."
              : "Run a scan to surface recent news mapped to your relationships."}
          </p>
        </div>
      )}

      {result?.compliance && result.compliance.length > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
          <div className="flex items-center gap-2 text-amber-800 text-sm font-semibold mb-1">
            <AlertTriangle className="h-4 w-4" /> Compliance flags
          </div>
          <ul className="list-disc pl-6 text-xs text-amber-700 space-y-0.5">
            {result.compliance.map((c, i) => <li key={i}>{c}</li>)}
          </ul>
        </div>
      )}

      {result && result.recommendations.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Top Recommendations · {result.recommendations.length}
          </h2>
          {result.recommendations.map((rec, i) => (
            <div key={i} className="rounded-lg border border-border bg-card p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-sm">{rec.person}</span>
                    {rec.company && <span className="text-sm text-muted-foreground">· {rec.company}</span>}
                    <Badge variant="outline" className={`text-[10px] ${categoryClass[rec.category] || ""}`}>{rec.category}</Badge>
                  </div>
                  {rec.email && <div className="text-xs text-muted-foreground mt-0.5">{rec.email}</div>}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Badge variant="outline" className={`text-[10px] ${urgencyClass[rec.urgency] || ""}`}>{rec.urgency}</Badge>
                  <Badge variant="secondary" className="text-[10px]">{rec.relevance}/10</Badge>
                </div>
              </div>

              <div className="text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Signal:</span> {rec.signal}
                {rec.sourceUrl && (
                  <a href={rec.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-0.5 ml-1">
                    source <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="rounded border border-border bg-muted/30 p-3 space-y-1">
                <div className="text-xs font-semibold">{rec.subject}</div>
                <div className="text-xs text-muted-foreground whitespace-pre-wrap">{rec.body}</div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] text-muted-foreground italic">{rec.justification} · {rec.timing}</p>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => refine(rec)}>
                    <Wand2 className="h-3 w-3" /> Refine
                  </Button>
                  <Button variant="outline" size="sm" className="h-7 text-[11px]" onClick={() => copyRec(rec)}>
                    <Copy className="h-3 w-3" /> Copy
                  </Button>
                  <Button size="sm" className="h-7 text-[11px]" disabled={!rec.email} onClick={() => openInMail(rec)}>
                    <Mail className="h-3 w-3" /> Open in email
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </section>
      )}

      {result && result.otherSignals.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            All Other Signals · {result.otherSignals.length}
          </h2>
          {Object.entries(grouped).map(([company, items]) => (
            <div key={company} className="rounded-lg border border-border p-3">
              <div className="text-sm font-semibold mb-1.5">{company}</div>
              <ul className="space-y-1.5">
                {items.map((s, i) => (
                  <li key={i} className="text-xs text-muted-foreground flex items-start gap-2">
                    <Badge variant="outline" className={`text-[9px] shrink-0 ${categoryClass[s.category] || ""}`}>{s.category}</Badge>
                    <span>
                      {s.person && <span className="text-foreground font-medium">{s.person}: </span>}
                      {s.summary}
                      {s.sourceUrl && (
                        <a href={s.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-0.5 ml-1">
                          source <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      <EmailDraftDialog
        open={draftOpen}
        onOpenChange={setDraftOpen}
        contact={draftContact}
        initialPurpose={draftSeed.purpose}
        initialNotes={draftSeed.notes}
      />
    </div>
  );
}
