import { useState } from "react";
import type { PortfolioCompany } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Target,
  Loader2,
  RefreshCw,
  ExternalLink,
  Linkedin,
  UserPlus,
  Sparkles,
  Cpu,
  Briefcase,
  Lightbulb,
} from "lucide-react";
import { discoverCustomers } from "@/utils/discovery.functions";
import { addProspectsToContacts } from "@/utils/prospects.functions";
import type { DiscoveryResult, OpportunityCompany, SumbleProspect } from "@/utils/sumble.server";
import { toast } from "sonner";

interface Props {
  company: PortfolioCompany;
  onImported?: () => void | Promise<void>;
}

// Fit-score → color (matches likelihood bands in the engine: ≥70 High, ≥45 Medium).
function scoreClasses(score: number): string {
  if (score >= 70) return "bg-emerald-500/15 text-emerald-600 border-emerald-500/30";
  if (score >= 45) return "bg-amber-500/15 text-amber-600 border-amber-500/30";
  return "bg-muted text-muted-foreground border-border";
}

export function CustomerDiscoveryPanel({ company, onImported }: Props) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [notConfigured, setNotConfigured] = useState(false);
  // Selected decision-makers, keyed "oppIndex:personIndex".
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [addingIdx, setAddingIdx] = useState<number | null>(null);

  const run = async (force = false) => {
    setLoading(true);
    if (force) setResult(null);
    try {
      const res = await discoverCustomers({
        data: {
          name: company.name,
          sector: company.sector,
          description: company.description,
          website: company.website,
          force,
        },
      });
      if (res.errorCode === "no_key") {
        setNotConfigured(true);
        return;
      }
      if (!res.found && res.error) {
        toast.error(res.error);
        return;
      }
      setResult(res);
      // Pre-select every decision-maker we found.
      const next = new Set<string>();
      res.opportunities.forEach((o, oi) => o.decisionMakers.forEach((_, pi) => next.add(`${oi}:${pi}`)));
      setSelected(next);
      if (res.opportunities.length === 0) {
        toast.info("No strong customer matches found. Try Refresh, or check the company's website/summary.");
      } else if (force) {
        toast.success(`Found ${res.opportunities.length} opportunities`);
      }
    } catch (e) {
      console.error("discoverCustomers failed", e);
      toast.error("Customer discovery failed — see console.");
    } finally {
      setLoading(false);
    }
  };

  const togglePerson = (key: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key);
      else n.add(key);
      return n;
    });
  };

  const addForOpportunity = async (opp: OpportunityCompany, oi: number) => {
    const chosen: SumbleProspect[] = opp.decisionMakers.filter((_, pi) => selected.has(`${oi}:${pi}`));
    if (chosen.length === 0) {
      toast.error("Select at least one person to add.");
      return;
    }
    setAddingIdx(oi);
    try {
      const res = await addProspectsToContacts({ data: { prospects: chosen, focus: company.name } });
      const parts = [`Added ${res.added} cold contact${res.added !== 1 ? "s" : ""}`];
      if (res.enriched) parts.push(`${res.enriched} enriched`);
      if (res.duplicates) parts.push(`${res.duplicates} dup${res.duplicates !== 1 ? "s" : ""} skipped`);
      if (res.failed) parts.push(`${res.failed} failed`);
      (res.failed ? toast.warning : toast.success)(parts.join(" · "));
      if (res.added > 0) await onImported?.();
    } catch (e) {
      console.error("addProspectsToContacts failed", e);
      toast.error("Adding failed — see console.");
    } finally {
      setAddingIdx(null);
    }
  };

  const header = (
    <div className="flex items-center justify-between mb-3">
      <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground flex items-center gap-1.5">
        <Target className="h-3 w-3 text-primary" /> Customer Discovery
      </h3>
      {result && result.opportunities.length > 0 && (
        <span className="flex items-center gap-2">
          {result.credits?.remaining != null && (
            <span className="text-[10px] text-muted-foreground">{result.credits.remaining.toLocaleString()} credits</span>
          )}
          <Button variant="ghost" size="sm" className="h-6 px-1.5 text-[10px]" onClick={() => run(true)} disabled={loading}>
            <RefreshCw className={`h-3 w-3 mr-1 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </span>
      )}
    </div>
  );

  if (notConfigured) {
    return (
      <div>
        {header}
        <div className="rounded border border-dashed border-border p-3 text-xs text-muted-foreground">
          Sumble isn't connected. Add <span className="font-mono">SUMBLE_API_KEY</span> to your{" "}
          <span className="font-mono">.env</span> to enable customer discovery.
        </div>
      </div>
    );
  }

  return (
    <div>
      {header}

      {!result ? (
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-muted-foreground">
            Find companies that already use comparable products and are likely customers for{" "}
            <span className="font-medium text-foreground">{company.name}</span>.
          </p>
          <Button size="sm" className="h-7 text-[11px] shrink-0" onClick={() => run()} disabled={loading}>
            {loading ? (
              <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Scanning…</>
            ) : (
              <><Target className="h-3 w-3 mr-1" /> Find customers</>
            )}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Run meta + seller profile */}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
            {result.generatedAt && (
              <span title={result.cached ? "Loaded from saved cache — no credits spent" : "Freshly generated"}>
                {result.cached ? "Saved" : "Generated"} {result.generatedAt}
              </span>
            )}
            <span className="flex items-center gap-1">
              <Sparkles className="h-2.5 w-2.5" />
              {result.usedClaude ? "Claude-scored" : "Heuristic-only"}
            </span>
          </div>

          {result.profile && result.profile.comparableTechnologies.length > 0 && (
            <div className="text-[11px] text-muted-foreground">
              <span className="font-medium text-foreground">Looking for customers using:</span>{" "}
              {result.profile.comparableTechnologies.join(", ")}
            </div>
          )}

          {result.opportunities.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No strong customer matches found. Try Refresh, or make sure the company's summary describes its product.
            </p>
          ) : (
            <div className="space-y-2.5">
              {result.opportunities.map((opp, oi) => (
                <OpportunityCard
                  key={`${opp.domain || opp.name}-${oi}`}
                  opp={opp}
                  oi={oi}
                  selected={selected}
                  onToggle={togglePerson}
                  onAdd={() => addForOpportunity(opp, oi)}
                  adding={addingIdx === oi}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function OpportunityCard({
  opp,
  oi,
  selected,
  onToggle,
  onAdd,
  adding,
}: {
  opp: OpportunityCompany;
  oi: number;
  selected: Set<string>;
  onToggle: (key: string) => void;
  onAdd: () => void;
  adding: boolean;
}) {
  const selectedCount = opp.decisionMakers.filter((_, pi) => selected.has(`${oi}:${pi}`)).length;

  return (
    <div className="border border-border rounded-md p-2.5 space-y-2">
      {/* Header: company + fit score */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold truncate">{opp.name}</span>
            {opp.domain && (
              <a
                href={`https://${opp.domain}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary shrink-0"
                title={opp.domain}
              >
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-1.5 text-[10px] text-muted-foreground">
            {opp.industry && <span>{opp.industry}</span>}
            {opp.employees != null && <span>· {opp.employees.toLocaleString()} emp</span>}
          </div>
        </div>
        <Badge variant="outline" className={`text-[10px] shrink-0 ${scoreClasses(opp.fitScore)}`}>
          {opp.fitScore} · {opp.likelihood}
        </Badge>
      </div>

      {/* Evidence chips */}
      <div className="flex flex-wrap gap-1">
        {opp.evidence.techMatches.map((t) => (
          <Badge key={`t-${t}`} variant="secondary" className="text-[9px] px-1 py-0 flex items-center gap-0.5">
            <Cpu className="h-2.5 w-2.5" /> {t}
          </Badge>
        ))}
        {opp.evidence.hiringHits.map((h) => (
          <Badge key={`h-${h}`} variant="secondary" className="text-[9px] px-1 py-0 flex items-center gap-0.5">
            <Briefcase className="h-2.5 w-2.5" /> {h}
          </Badge>
        ))}
        {opp.evidence.industryMatch && (
          <Badge variant="secondary" className="text-[9px] px-1 py-0">industry fit</Badge>
        )}
        {opp.evidence.sizeMatch && (
          <Badge variant="secondary" className="text-[9px] px-1 py-0">size fit</Badge>
        )}
      </div>

      {/* Outreach angle */}
      {opp.outreachAngle && (
        <div className="rounded bg-muted/40 border border-border/60 p-1.5 flex gap-1.5">
          <Lightbulb className="h-3 w-3 text-amber-500 shrink-0 mt-0.5" />
          <p className="text-[10px] text-muted-foreground leading-snug">{opp.outreachAngle}</p>
        </div>
      )}

      {/* Decision-makers */}
      {opp.decisionMakers.length > 0 ? (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-[9px] uppercase tracking-wider font-semibold text-muted-foreground">
              Decision-makers ({opp.decisionMakers.length})
            </span>
            <Button
              variant="outline"
              size="sm"
              className="h-6 px-1.5 text-[10px]"
              onClick={onAdd}
              disabled={adding || selectedCount === 0}
            >
              {adding ? (
                <><Loader2 className="h-3 w-3 mr-1 animate-spin" /> Adding…</>
              ) : (
                <><UserPlus className="h-3 w-3 mr-1" /> Add {selectedCount || ""} as Cold</>
              )}
            </Button>
          </div>
          {opp.decisionMakers.map((p, pi) => {
            const key = `${oi}:${pi}`;
            return (
              <div key={key} className="flex items-center gap-2 py-0.5">
                <Checkbox checked={selected.has(key)} onCheckedChange={() => onToggle(key)} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] font-medium truncate">{p.name}</span>
                    {p.jobLevel && <Badge variant="secondary" className="text-[8px] px-1 py-0">{p.jobLevel}</Badge>}
                  </div>
                  <p className="text-[10px] text-muted-foreground truncate">{p.title || "—"}</p>
                </div>
                {p.linkedinUrl && (
                  <a href={p.linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-primary shrink-0">
                    <Linkedin className="h-3 w-3" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-[10px] text-muted-foreground">No decision-makers surfaced for this company.</p>
      )}
    </div>
  );
}
