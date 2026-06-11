import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Search, Loader2, Linkedin, Sparkles, UserPlus } from "lucide-react";
import { findProspects, addProspectsToContacts } from "@/utils/prospects.functions";
import type { SumbleProspect } from "@/utils/sumble.server";
import { toast } from "sonner";

interface NetworkFinderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported?: () => void | Promise<void>;
}

const JOB_LEVELS = ["C-Team", "VP", "Director", "Manager", "Senior"];
// Keys must match SIZE_BANDS in sumble.server.ts.
const SIZE_OPTIONS: { key: string; label: string }[] = [
  { key: "micro", label: "Micro (1–9)" },
  { key: "smb", label: "SMB (10–250)" },
  { key: "mid_market", label: "Mid-market (251–1k)" },
  { key: "enterprise", label: "Enterprise (1k+)" },
];

export function NetworkFinderDialog({ open, onOpenChange, onImported }: NetworkFinderDialogProps) {
  const [focus, setFocus] = useState("");
  const [industry, setIndustry] = useState("");
  const [levels, setLevels] = useState<Set<string>>(new Set());
  const [sizes, setSizes] = useState<Set<string>>(new Set());
  const [jobFunctions, setJobFunctions] = useState("");
  const [country, setCountry] = useState("");
  const [companyLimit, setCompanyLimit] = useState("5");
  const [perCompany, setPerCompany] = useState("5");

  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [prospects, setProspects] = useState<SumbleProspect[] | null>(null);
  const [resolved, setResolved] = useState<string | undefined>();
  const [creditsLeft, setCreditsLeft] = useState<number | undefined>();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [notConfigured, setNotConfigured] = useState(false);

  const reset = () => {
    setFocus(""); setIndustry(""); setLevels(new Set()); setSizes(new Set()); setJobFunctions(""); setCountry("");
    setCompanyLimit("5"); setPerCompany("5");
    setProspects(null); setResolved(undefined); setCreditsLeft(undefined);
    setSelected(new Set()); setSearching(false); setAdding(false); setNotConfigured(false);
  };

  const toggleLevel = (l: string) => {
    setLevels((prev) => {
      const n = new Set(prev);
      if (n.has(l)) n.delete(l); else n.add(l);
      return n;
    });
  };

  const toggleSize = (s: string) => {
    setSizes((prev) => {
      const n = new Set(prev);
      if (n.has(s)) n.delete(s); else n.add(s);
      return n;
    });
  };

  const estCredits = Number(companyLimit) * 5 + Number(companyLimit) * Number(perCompany) + 1;
  // No focus/industry anchor → Apollo people-attribute search (instead of Sumble).
  const apolloMode = !focus.trim() && !industry.trim();
  const anyCriteria = !!(focus.trim() || industry.trim() || jobFunctions.trim() || levels.size || sizes.size || country.trim());

  const search = async () => {
    if (!anyCriteria) {
      toast.error("Add a focus/industry, or at least one of role, seniority, size, or country.");
      return;
    }
    setSearching(true);
    setProspects(null);
    setSelected(new Set());
    try {
      const res = await findProspects({
        data: {
          focus: focus.trim(),
          industry: industry.trim() || undefined,
          jobLevels: levels.size ? [...levels] : undefined,
          sizes: sizes.size ? [...sizes] : undefined,
          jobFunctions: jobFunctions.trim() ? jobFunctions.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
          countries: country.trim() ? country.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
          companyLimit: Number(companyLimit),
          perCompany: Number(perCompany),
        },
      });
      if (res.errorCode === "no_key") { setNotConfigured(true); return; }
      if (!res.found) { toast.error(res.error || "Search failed."); return; }
      setProspects(res.prospects);
      setResolved(res.focusResolved);
      setCreditsLeft(res.credits?.remaining);
      // Select all by default.
      setSelected(new Set(res.prospects.map((_, i) => i)));
      if (res.prospects.length === 0) toast.info("No people found — try a broader focus or fewer filters.");
      else toast.success(`Found ${res.prospects.length} people across ${res.companiesScanned} companies`);
    } catch (e) {
      console.error("findProspects failed", e);
      toast.error("Search failed — see console.");
    } finally {
      setSearching(false);
    }
  };

  const toggle = (i: number) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(i)) n.delete(i); else n.add(i);
      return n;
    });
  };
  const allSelected = prospects != null && prospects.length > 0 && selected.size === prospects.length;
  const toggleAll = () => {
    if (!prospects) return;
    setSelected(allSelected ? new Set() : new Set(prospects.map((_, i) => i)));
  };

  const addSelected = async () => {
    if (!prospects || selected.size === 0) return;
    setAdding(true);
    try {
      const chosen = prospects.filter((_, i) => selected.has(i));
      const res = await addProspectsToContacts({ data: { prospects: chosen, focus: focus.trim() } });
      const parts = [`Added ${res.added} cold contact${res.added !== 1 ? "s" : ""}`];
      if (res.enriched) parts.push(`${res.enriched} enriched`);
      if (res.duplicates) parts.push(`${res.duplicates} duplicate${res.duplicates !== 1 ? "s" : ""} skipped`);
      if (res.failed) parts.push(`${res.failed} failed`);
      if (res.failed) toast.warning(parts.join(" · "));
      else toast.success(parts.join(" · "));
      if (res.added > 0) await onImported?.();
      reset();
      onOpenChange(false);
    } catch (e) {
      console.error("addProspectsToContacts failed", e);
      toast.error("Adding failed — see console.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" /> Find people to add to your network
          </DialogTitle>
          <DialogDescription className="text-xs">
            Sumble finds people at companies in your focus area; Apollo fills in their contact info on add.
            New contacts enter as <span className="font-medium">Cold</span>. With no focus/industry, it searches Apollo by role, seniority, size, and country.
          </DialogDescription>
        </DialogHeader>

        {notConfigured ? (
          <div className="rounded border border-dashed border-border p-4 text-xs text-muted-foreground">
            Sumble isn't connected. Add <span className="font-mono">SUMBLE_API_KEY</span> to your{" "}
            <span className="font-mono">.env</span> to enable network finding.
          </div>
        ) : (
          <div className="space-y-4 py-1">
            {/* Criteria */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                  Industry / focus <span className="font-normal normal-case">(or use industry)</span>
                </Label>
                <Input
                  value={focus}
                  onChange={(e) => setFocus(e.target.value)}
                  placeholder="Cybersecurity, Kubernetes, Snowflake…"
                  className="h-8 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                  Industry filter <span className="font-normal normal-case">(optional)</span>
                </Label>
                <Input
                  value={industry}
                  onChange={(e) => setIndustry(e.target.value)}
                  placeholder="e.g. Finance and Insurance"
                  className="h-8 text-sm"
                />
              </div>
            </div>

            <div>
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                Seniority <span className="font-normal normal-case">(optional)</span>
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {JOB_LEVELS.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => toggleLevel(l)}
                    className={`text-[11px] px-2 py-1 rounded border ${
                      levels.has(l) ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-accent"
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                Company size <span className="font-normal normal-case">(optional)</span>
              </Label>
              <div className="flex flex-wrap gap-1.5">
                {SIZE_OPTIONS.map((s) => (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => toggleSize(s.key)}
                    className={`text-[11px] px-2 py-1 rounded border ${
                      sizes.has(s.key) ? "bg-primary text-primary-foreground border-primary" : "border-border hover:bg-accent"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                  Job function <span className="font-normal normal-case">(optional)</span>
                </Label>
                <Input
                  value={jobFunctions}
                  onChange={(e) => setJobFunctions(e.target.value)}
                  placeholder="Engineering, Security"
                  className="h-8 text-sm"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                  Country <span className="font-normal normal-case">(optional)</span>
                </Label>
                <Input
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  placeholder="United States"
                  className="h-8 text-sm"
                />
              </div>
            </div>

            <div className="flex items-end gap-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground"># Companies</Label>
                <Select value={companyLimit} onValueChange={setCompanyLimit}>
                  <SelectTrigger className="h-8 text-sm w-20"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[3, 5, 8, 10].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">People / company</Label>
                <Select value={perCompany} onValueChange={setPerCompany}>
                  <SelectTrigger className="h-8 text-sm w-20"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[3, 5, 8, 10].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex-1 text-right text-[10px] text-muted-foreground">
                {apolloMode ? "Apollo people search · uses Apollo credits on add" : `~${estCredits} Sumble credits / search`}
              </div>
              <Button onClick={search} disabled={searching || !anyCriteria}>
                {searching ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Searching…</> : <><Search className="h-4 w-4 mr-1" /> Search</>}
              </Button>
            </div>

            {/* Results */}
            {prospects && prospects.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                    {prospects.length} found
                    {resolved && <span className="font-normal normal-case"> · matched “{resolved}”</span>}
                  </Label>
                  {creditsLeft != null && (
                    <span className="text-[10px] text-muted-foreground">{creditsLeft.toLocaleString()} credits left</span>
                  )}
                </div>
                <ScrollArea className="h-64 border border-border rounded">
                  <table className="w-full text-[11px]">
                    <thead className="bg-muted/40 sticky top-0">
                      <tr className="text-left">
                        <th className="px-2 py-1 w-8"><Checkbox checked={allSelected} onCheckedChange={toggleAll} /></th>
                        <th className="px-2 py-1 font-semibold">Name</th>
                        <th className="px-2 py-1 font-semibold">Title</th>
                        <th className="px-2 py-1 font-semibold">Company</th>
                        <th className="px-2 py-1 font-semibold">Industry</th>
                        <th className="px-2 py-1 font-semibold">Location</th>
                        <th className="px-2 py-1 w-8"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {prospects.map((p, i) => (
                        <tr key={i} className="border-t border-border">
                          <td className="px-2 py-1"><Checkbox checked={selected.has(i)} onCheckedChange={() => toggle(i)} /></td>
                          <td className="px-2 py-1 font-medium">
                            {p.name}
                            {p.jobLevel && <Badge variant="secondary" className="ml-1 text-[9px] px-1 py-0">{p.jobLevel}</Badge>}
                          </td>
                          <td className="px-2 py-1 text-muted-foreground">{p.title}</td>
                          <td className="px-2 py-1">{p.company}</td>
                          <td className="px-2 py-1 text-muted-foreground">{p.industry || "—"}</td>
                          <td className="px-2 py-1 text-muted-foreground">{p.location || "—"}</td>
                          <td className="px-2 py-1">
                            {p.linkedinUrl && (
                              <a href={p.linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-primary"><Linkedin className="h-3 w-3" /></a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollArea>
              </div>
            )}
            {prospects && prospects.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-3">
                No people found. Try a broader focus, fewer filters, or more companies.
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button
            onClick={addSelected}
            disabled={adding || !prospects || selected.size === 0}
          >
            {adding ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" /> Adding…</> : <><UserPlus className="h-4 w-4 mr-1" /> Add {selected.size || ""} as Cold</>}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
