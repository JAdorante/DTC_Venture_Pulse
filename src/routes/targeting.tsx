import { createFileRoute } from "@tanstack/react-router";
import { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useFilterOptions } from "@/lib/filter-options-context";
import { enrichContact } from "@/utils/apollo.functions";
import type { ApolloEnrichmentResult } from "@/utils/apollo.server";
import { toast } from "sonner";
import {
  Search,
  Plus,
  Upload,
  ArrowUpRight,
  Pencil,
  ExternalLink,
  X,
  Save,
  Telescope,
  Briefcase,
  Mail,
  MapPin,
  Link2,
  Calendar,
  PhoneCall,
  MessageSquare,
  AlertCircle,
  FileUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { fetchTargets } from "@/utils/sheets.functions";
import { NetworkBuilderDialog } from "@/components/crm/NetworkBuilderDialog";
import type { TargetLead, PipelineStage, OutreachAttempt } from "@/lib/types";
import { useTargetingFilters } from "@/lib/targeting-filter-context";
import { useTargetSelection } from "@/lib/target-selection-context";

export const Route = createFileRoute("/targeting")({
  head: () => ({
    meta: [
      { title: "Targeting — VenturePulse" },
      { name: "description", content: "DTC network prospecting pipeline" },
    ],
  }),
  loader: () => fetchTargets(),
  component: TargetingPage,
});

const stages: PipelineStage[] = ["Prospecting", "Researching", "Outreach Sent", "Ready to Promote"];

const outreachMethodIcons: Record<string, typeof MessageSquare> = {
  Email: Mail,
  LinkedIn: Link2,
  Call: PhoneCall,
  Meeting: Calendar,
  "Event Invite": Calendar,
  Note: MessageSquare,
};

const outreachMethodColors: Record<string, string> = {
  Email: "bg-slate-100 text-slate-600 border-slate-200",
  LinkedIn: "bg-blue-100 text-blue-700 border-blue-200",
  Call: "bg-sky-100 text-sky-700 border-sky-200",
  Meeting: "bg-purple-100 text-purple-700 border-purple-200",
  "Event Invite": "bg-emerald-100 text-emerald-700 border-emerald-200",
  Note: "bg-gray-100 text-gray-600 border-gray-200",
};

function stageBadgeClass(stage: PipelineStage) {
  switch (stage) {
    case "Prospecting":
      return "bg-muted text-muted-foreground";
    case "Researching":
      return "bg-blue-50 text-blue-700 border-blue-200";
    case "Outreach Sent":
      return "bg-amber-50 text-amber-700 border-amber-200";
    case "Ready to Promote":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";
  }
}

const actionBtnClass = "h-7 text-[11px] font-medium";

function TargetingPage() {
  const { filters } = useTargetingFilters();
  const { selectedIds, toggleId, toggleAll: contextToggleAll, setFilteredTargets, setOnBulkUpdate } = useTargetSelection();
  const { updateOptions } = useFilterOptions();
  const loaderData = Route.useLoaderData();
  const [targets, setTargets] = useState<TargetLead[]>(loaderData);

  useEffect(() => {
    const targetSectors = [...new Set(targets.map((t) => t.sector).filter(Boolean))].sort();
    const targetCities = [...new Set(targets.map((t) => t.location).filter(Boolean))].sort();
    const targetOrigins = [...new Set(targets.map((t) => t.originSource).filter(Boolean))].sort();
    updateOptions({ targetSectors, targetCities, targetOrigins });
  }, [targets, updateOptions]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [activeTarget, setActiveTarget] = useState<TargetLead | null>(null);
  const [newTargetOpen, setNewTargetOpen] = useState(false);
  const [networkBuilderOpen, setNetworkBuilderOpen] = useState(false);
  const [bulkImportOpen, setBulkImportOpen] = useState(false);
  const [logAttemptOpen, setLogAttemptOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editData, setEditData] = useState<Partial<TargetLead>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);

  // New target form
  const [newName, setNewName] = useState("");
  const [newLinkedin, setNewLinkedin] = useState("");
  const [newLocation, setNewLocation] = useState("");
  const [newOrigin, setNewOrigin] = useState("");

  // Bulk import
  const [bulkText, setBulkText] = useState("");
  const [bulkSource, setBulkSource] = useState("");
  const [customSource, setCustomSource] = useState("");

  const knownSources = [...new Set(targets.map((t) => t.originSource).filter(Boolean))].sort();
  const effectiveSource = bulkSource === "__custom__" ? customSource.trim() : bulkSource;

  // Log attempt form
  const [attemptMethod, setAttemptMethod] = useState("Email");
  const [attemptSummary, setAttemptSummary] = useState("");
  const [enriching, setEnriching] = useState(false);
  const [apolloResult, setApolloResult] = useState<ApolloEnrichmentResult | null>(null);
  const [apolloReviewOpen, setApolloReviewOpen] = useState(false);
  const [apolloMessage, setApolloMessage] = useState<{ title: string; description: string } | null>(null);
  const [selectedApolloFields, setSelectedApolloFields] = useState<Record<string, boolean>>({});

  const filtered = useMemo(() => {
    return targets.filter((t) => {
      if (filters.search && !t.name.toLowerCase().includes(filters.search.toLowerCase()) && !t.company.toLowerCase().includes(filters.search.toLowerCase())) return false;
      if (filters.stage !== "all" && t.stage !== filters.stage) return false;
      if (filters.sector !== "all" && t.sector !== filters.sector) return false;
      if (filters.city !== "all" && t.location !== filters.city) return false;
      if (filters.origin !== "all" && t.originSource !== filters.origin) return false;
      return true;
    });
  }, [targets, filters]);

  // Sync filtered targets and bulk update handler with context
  useEffect(() => {
    setFilteredTargets(filtered);
  }, [filtered, setFilteredTargets]);

  const handleBulkTargetUpdate = useCallback((updatedTargets: TargetLead[]) => {
    setTargets((prev) => {
      const updatedMap = new Map(updatedTargets.map((t) => [t.id, t]));
      return prev.map((t) => updatedMap.get(t.id) || t);
    });
  }, []);

  useEffect(() => {
    setOnBulkUpdate(handleBulkTargetUpdate);
    return () => setOnBulkUpdate(undefined);
  }, [handleBulkTargetUpdate, setOnBulkUpdate]);

  const allSelected = filtered.length > 0 && filtered.every((t) => selectedIds.has(t.id));

  const openDetail = (target: TargetLead) => {
    setActiveTarget(target);
    setDetailOpen(true);
    setEditing(false);
  };

  const updateTarget = (updated: TargetLead) => {
    setTargets((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setActiveTarget(updated);
  };

  const handleNewTarget = () => {
    if (!newName.trim()) return;
    const lead: TargetLead = {
      id: `t-${Date.now()}`,
      name: newName.trim(),
      title: "",
      company: "",
      linkedinUrl: newLinkedin.trim(),
      email: "",
      phone: "",
      location: newLocation.trim(),
      sector: "",
      stage: "Prospecting",
      originSource: newOrigin.trim(),
      outreach: [],
      notes: "",
    };
    setTargets((prev) => [lead, ...prev]);
    setNewTargetOpen(false);
    setNewName("");
    setNewLinkedin("");
    setNewLocation("");
    setNewOrigin("");
  };

  const handleBulkImport = () => {
    const lines = bulkText.trim().split("\n").filter(Boolean);
    const newLeads: TargetLead[] = lines.map((line, i) => {
      const parts = line.split(",").map((s) => s.trim());
      return {
        id: `t-import-${Date.now()}-${i}`,
        name: parts[0] || "",
        title: "",
        company: parts[1] || "",
        linkedinUrl: parts[2] || "",
        email: "",
        phone: "",
        location: "",
        sector: "",
        stage: "Prospecting",
        originSource: effectiveSource || "Bulk Import",
        outreach: [],
        notes: "",
      };
    });
    setTargets((prev) => [...newLeads, ...prev]);
    setBulkImportOpen(false);
    setBulkText("");
    setBulkSource("");
    setCustomSource("");
  };

  const handleCsvUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        const lines = text.trim().split("\n").filter(Boolean);
        // Skip header row if it looks like one
        const start = lines[0]?.toLowerCase().includes("name") ? 1 : 0;
        const newLeads: TargetLead[] = lines.slice(start).map((line, i) => {
          const parts = line.split(",").map((s) => s.trim().replace(/^"/, "").replace(/"$/, ""));
          return {
            id: `t-csv-${Date.now()}-${i}`,
            name: parts[0] || "",
            title: "",
            company: parts[1] || "",
            linkedinUrl: parts[2] || "",
            email: parts[3] || "",
            phone: "",
            location: parts[4] || "",
            sector: "",
            stage: "Prospecting",
            originSource: effectiveSource || "CSV Import",
            outreach: [],
            notes: "",
          };
        });
        setTargets((prev) => [...newLeads, ...prev]);
        setBulkImportOpen(false);
        setBulkSource("");
        setCustomSource("");
      }
    };
    reader.readAsText(file);
    // Reset file input
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleLogAttempt = () => {
    if (!activeTarget || !attemptSummary.trim()) return;
    const attempt: OutreachAttempt = {
      id: `o-${Date.now()}`,
      date: new Date().toISOString().split("T")[0],
      method: attemptMethod,
      summary: attemptSummary.trim(),
    };
    const updated = { ...activeTarget, outreach: [attempt, ...activeTarget.outreach] };
    updateTarget(updated);
    setLogAttemptOpen(false);
    setAttemptSummary("");
  };

  // --- Apollo enrichment for targeting ---
  const getTargetEnrichmentFields = (result: ApolloEnrichmentResult) => {
    if (!activeTarget) return [];
    const location = [result.city, result.state, result.country].filter(Boolean).join(", ");
    return [
      result.title ? { key: "title", label: "Title", apolloValue: result.title, currentValue: activeTarget.title || "", targetField: "title", canApply: true } : null,
      result.company ? { key: "company", label: "Company", apolloValue: result.company, currentValue: activeTarget.company || "", targetField: "company", canApply: true } : null,
      result.email ? { key: "email", label: "Email", apolloValue: result.email, currentValue: activeTarget.email || "", targetField: "email", canApply: true } : null,
      result.phone ? { key: "phone", label: "Phone", apolloValue: result.phone, currentValue: activeTarget.phone || "", targetField: "phone", canApply: true } : null,
      location ? { key: "location", label: "Location", apolloValue: location, currentValue: activeTarget.location || "", targetField: "location", canApply: true } : null,
      result.linkedinUrl ? { key: "linkedinUrl", label: "LinkedIn", apolloValue: result.linkedinUrl, currentValue: activeTarget.linkedinUrl || "", targetField: "linkedinUrl", canApply: true } : null,
      result.headline ? { key: "headline", label: "Headline", apolloValue: result.headline, currentValue: "", canApply: false } : null,
    ].filter(Boolean) as Array<{ key: string; label: string; apolloValue: string; currentValue: string; targetField?: string; canApply: boolean }>;
  };

  const handleTargetEnrich = async () => {
    if (!activeTarget) return;
    setEnriching(true);
    try {
      const nameParts = activeTarget.name.split(" ");
      const firstName = nameParts[0] || "";
      const lastName = nameParts.slice(1).join(" ") || "";
      const result = await enrichContact({
        data: {
          email: activeTarget.email || undefined,
          firstName,
          lastName,
          company: activeTarget.company || undefined,
          linkedinUrl: activeTarget.linkedinUrl || undefined,
        },
      });

      if (result.accessDenied) {
        setApolloMessage({ title: "Apollo access issue", description: result.error || "Apollo enrichment is not available." });
        setApolloResult(null);
        setSelectedApolloFields({});
        setApolloReviewOpen(true);
        return;
      }
      if (!result.found) {
        setApolloMessage({ title: "No Apollo match found", description: result.error || "No matching person found in Apollo." });
        setApolloResult(null);
        setSelectedApolloFields({});
        setApolloReviewOpen(true);
        return;
      }

      setApolloResult(result);
      const fields = getTargetEnrichmentFields(result);
      const defaults: Record<string, boolean> = {};
      fields.forEach((f) => { if (f.canApply) defaults[f.key] = f.apolloValue !== f.currentValue; });
      setSelectedApolloFields(defaults);
      setApolloMessage({ title: "Apollo enrichment results", description: `Review the data Apollo found for ${activeTarget.name}.` });
      setApolloReviewOpen(true);
    } catch (e) {
      console.error("Apollo enrichment failed:", e);
      setApolloMessage({ title: "Apollo request failed", description: "The enrichment request failed." });
      setApolloResult(null);
      setSelectedApolloFields({});
      setApolloReviewOpen(true);
    } finally {
      setEnriching(false);
    }
  };

  const applyTargetApolloFields = () => {
    if (!apolloResult || !activeTarget) return;
    const fields = getTargetEnrichmentFields(apolloResult);
    const updates: Partial<TargetLead> = {};
    fields.forEach((f) => {
      if (f.canApply && f.targetField && selectedApolloFields[f.key]) {
        (updates as Record<string, string>)[f.targetField] = f.apolloValue;
      }
    });
    updateTarget({ ...activeTarget, ...updates });
    const count = Object.values(selectedApolloFields).filter(Boolean).length;
    toast.success(`Applied ${count} field${count !== 1 ? "s" : ""} from Apollo`);
    setApolloReviewOpen(false);
    setApolloResult(null);
    setApolloMessage(null);
  };

  const updateStage = (id: string, stage: PipelineStage) => {
    setTargets((prev) => prev.map((t) => (t.id === id ? { ...t, stage } : t)));
    if (activeTarget?.id === id) setActiveTarget((prev) => prev ? { ...prev, stage } : prev);
  };

  const promoteSelected = () => {
    setTargets((prev) =>
      prev.map((t) => (selectedIds.has(t.id) ? { ...t, stage: "Ready to Promote" } : t))
    );
  };

  const startEditing = () => {
    if (!activeTarget) return;
    setEditData({
      name: activeTarget.name,
      title: activeTarget.title,
      company: activeTarget.company,
      email: activeTarget.email,
      phone: activeTarget.phone,
      location: activeTarget.location,
      linkedinUrl: activeTarget.linkedinUrl,
      sector: activeTarget.sector,
      originSource: activeTarget.originSource,
      notes: activeTarget.notes,
    });
    setEditing(true);
  };

  const saveEdits = () => {
    if (!activeTarget) return;
    updateTarget({ ...activeTarget, ...editData });
    setEditing(false);
  };

  const sortedOutreach = activeTarget ? [...activeTarget.outreach].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()) : [];

  return (
    <div className="flex flex-col h-[calc(100vh-3rem)]">
      {/* Header */}
      <div className="px-6 py-4 border-b border-border bg-background shrink-0">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold text-foreground">Prospecting Pipeline</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {filtered.length} target{filtered.length !== 1 ? "s" : ""} in pipeline
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className={actionBtnClass}
              onClick={() => setNetworkBuilderOpen(true)}
            >
              <Telescope className="h-3 w-3 mr-1" />
              Find Contacts
            </Button>
            <Button
              variant="outline"
              size="sm"
              className={actionBtnClass}
              onClick={() => setBulkImportOpen(true)}
            >
              <Upload className="h-3 w-3 mr-1" />
              Bulk Import
            </Button>
            <Button
              size="sm"
              className={actionBtnClass}
              onClick={() => setNewTargetOpen(true)}
            >
              <Plus className="h-3 w-3 mr-1" />
              New Target
            </Button>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <Checkbox checked={allSelected} onCheckedChange={contextToggleAll} />
              </TableHead>
              <TableHead className="text-[10px] uppercase tracking-wider font-semibold">Target Name</TableHead>
              <TableHead className="text-[10px] uppercase tracking-wider font-semibold">Company</TableHead>
              <TableHead className="text-[10px] uppercase tracking-wider font-semibold">Stage</TableHead>
              <TableHead className="text-[10px] uppercase tracking-wider font-semibold">Location</TableHead>
              <TableHead className="text-[10px] uppercase tracking-wider font-semibold">Intel</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((t) => (
              <TableRow
                key={t.id}
                className={`cursor-pointer ${activeTarget?.id === t.id && detailOpen ? "bg-accent/50" : ""}`}
                onClick={() => openDetail(t)}
              >
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    checked={selectedIds.has(t.id)}
                    onCheckedChange={() => toggleId(t.id)}
                  />
                </TableCell>
                <TableCell className="font-medium text-sm">{t.name}</TableCell>
                <TableCell className="text-sm text-muted-foreground">{t.company}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={`text-[10px] font-semibold ${stageBadgeClass(t.stage)}`}>
                    {t.stage}
                  </Badge>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{t.location}</TableCell>
                <TableCell>
                  <span className="text-xs text-muted-foreground">
                    {t.outreach.length} attempt{t.outreach.length !== 1 ? "s" : ""}
                  </span>
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-12 text-muted-foreground text-sm">
                  No targets match your filters.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Bottom action bar */}
      {selectedIds.size > 0 && (
        <div className="border-t border-border bg-muted/30 px-6 py-3 flex items-center justify-between shrink-0">
          <p className="text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">{selectedIds.size}</span> selected
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className={actionBtnClass}>
              <Search className="h-3 w-3 mr-1" />
              Research (Apollo)
            </Button>
            <Button size="sm" className={actionBtnClass} onClick={promoteSelected}>
              <ArrowUpRight className="h-3 w-3 mr-1" />
              Promote All
            </Button>
          </div>
        </div>
      )}

      {/* Detail Sheet (slides in from right, matching CRM) */}
      <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
        <SheetContent className="w-full sm:max-w-2xl overflow-hidden flex flex-col">
          {activeTarget && (
            <>
              <SheetHeader className="pb-4 border-b border-border shrink-0">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-full bg-accent flex items-center justify-center">
                      <span className="text-lg font-bold text-foreground">
                        {activeTarget.name.split(" ").map((n) => n[0]).join("")}
                      </span>
                    </div>
                    <div>
                      <SheetTitle className="text-base">{activeTarget.name}</SheetTitle>
                      <SheetDescription className="flex items-center gap-1">
                        <Briefcase className="h-3 w-3" />
                        {activeTarget.title || "No title"} · {activeTarget.company || "No company"} · {activeTarget.location || "No location"}
                      </SheetDescription>
                    </div>
                  </div>
                  <Badge variant="outline" className={`text-[10px] font-semibold ${stageBadgeClass(activeTarget.stage)}`}>
                    {activeTarget.stage}
                  </Badge>
                </div>
              </SheetHeader>

              <ScrollArea className="flex-1 -mx-6 px-6">
                <div className="py-5 space-y-0">
                  {/* Profile Data */}
                  <section className="border-b border-border pb-6">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
                        Profile Data
                      </h3>
                      <div className="flex items-center gap-1">
                        {editing ? (
                          <>
                            <Button variant="ghost" size="sm" className={actionBtnClass} onClick={() => setEditing(false)}>
                              <X className="h-3 w-3 mr-1" />
                              Cancel
                            </Button>
                            <Button size="sm" className={actionBtnClass} onClick={saveEdits}>
                              <Save className="h-3 w-3 mr-1" />
                              Save
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button variant="outline" size="sm" className={actionBtnClass} onClick={startEditing}>
                              <Pencil className="h-3 w-3 mr-1" />
                              Edit
                            </Button>
                            <Button variant="outline" size="sm" className={actionBtnClass} onClick={handleTargetEnrich} disabled={enriching}>
                              <Telescope className="h-3 w-3 mr-1" />
                              {enriching ? "Enriching…" : "Update with Apollo"}
                            </Button>
                          </>
                        )}
                      </div>
                    </div>

                    {editing ? (
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Name</label>
                          <Input className="h-8 text-sm" value={editData.name || ""} onChange={(e) => setEditData({ ...editData, name: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Title</label>
                          <Input className="h-8 text-sm" value={editData.title || ""} onChange={(e) => setEditData({ ...editData, title: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Company</label>
                          <Input className="h-8 text-sm" value={editData.company || ""} onChange={(e) => setEditData({ ...editData, company: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Email</label>
                          <Input className="h-8 text-sm" value={editData.email || ""} onChange={(e) => setEditData({ ...editData, email: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Phone</label>
                          <Input className="h-8 text-sm" value={editData.phone || ""} onChange={(e) => setEditData({ ...editData, phone: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Location</label>
                          <Input className="h-8 text-sm" value={editData.location || ""} onChange={(e) => setEditData({ ...editData, location: e.target.value })} />
                        </div>
                        <div className="col-span-2">
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">LinkedIn URL</label>
                          <Input className="h-8 text-sm" value={editData.linkedinUrl || ""} onChange={(e) => setEditData({ ...editData, linkedinUrl: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Sector</label>
                          <Input className="h-8 text-sm" value={editData.sector || ""} onChange={(e) => setEditData({ ...editData, sector: e.target.value })} />
                        </div>
                        <div>
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Origin Source</label>
                          <Input className="h-8 text-sm" value={editData.originSource || ""} onChange={(e) => setEditData({ ...editData, originSource: e.target.value })} />
                        </div>
                        <div className="col-span-2">
                          <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Notes</label>
                          <Textarea className="text-sm min-h-[60px]" value={editData.notes || ""} onChange={(e) => setEditData({ ...editData, notes: e.target.value })} />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2 text-sm">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Briefcase className="h-3.5 w-3.5 shrink-0" />
                          <span className="font-medium text-foreground">{activeTarget.title || "—"}</span>
                          <span className="text-muted-foreground/60">·</span>
                          <span>{activeTarget.company || "—"}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Mail className="h-3.5 w-3.5 shrink-0" />
                          {activeTarget.email ? (
                            <a href={`mailto:${activeTarget.email}`} className="text-primary hover:underline">
                              {activeTarget.email}
                            </a>
                          ) : (
                            <span>—</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <PhoneCall className="h-3.5 w-3.5 shrink-0" />
                          <span>{activeTarget.phone || "—"}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span>{activeTarget.location || "—"}</span>
                        </div>
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <Link2 className="h-3.5 w-3.5 shrink-0" />
                          {activeTarget.linkedinUrl ? (
                            <a href={activeTarget.linkedinUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline inline-flex items-center gap-1">
                              LinkedIn Profile <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span>—</span>
                          )}
                        </div>
                        {activeTarget.originSource && (
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Search className="h-3.5 w-3.5 shrink-0" />
                            <span>Source: <span className="font-medium text-foreground">{activeTarget.originSource}</span></span>
                          </div>
                        )}
                        {activeTarget.notes && (
                          <div className="mt-2 p-2 rounded bg-accent/50 text-xs text-foreground">
                            {activeTarget.notes}
                          </div>
                        )}
                      </div>
                    )}
                  </section>

                  {/* Outreach Trail */}
                  <section className="border-b border-border py-6">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
                        Outreach Trail · {activeTarget.outreach.length} entries
                      </h3>
                      <Button
                        variant="outline"
                        size="sm"
                        className={actionBtnClass}
                        onClick={() => setLogAttemptOpen(true)}
                      >
                        <Plus className="h-3 w-3 mr-1" />
                        Log Activity
                      </Button>
                    </div>

                    {sortedOutreach.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic">No outreach recorded yet.</p>
                    ) : (
                      <div className="relative">
                        <div className="absolute left-3.5 top-0 bottom-0 w-px bg-border" />
                        <div className="space-y-3">
                          {sortedOutreach.map((o) => {
                            const Icon = outreachMethodIcons[o.method] || MessageSquare;
                            const colorClass = outreachMethodColors[o.method] || outreachMethodColors.Note;
                            return (
                              <div key={o.id} className="flex gap-3 relative">
                                <div className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 z-10 border ${colorClass}`}>
                                  <Icon className="h-3.5 w-3.5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider">{o.method}</span>
                                    <span className="text-[10px] text-muted-foreground">{o.date}</span>
                                  </div>
                                  <p className="text-xs text-foreground mt-0.5">{o.summary}</p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </section>

                  {/* Pipeline Strategy */}
                  <section className="pt-6">
                    <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground mb-3">
                      Pipeline Strategy
                    </h3>
                    <div className="mb-4">
                      <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground block mb-1">Current Stage</span>
                      <Select
                        value={activeTarget.stage}
                        onValueChange={(v) => updateStage(activeTarget.id, v as PipelineStage)}
                      >
                        <SelectTrigger className="h-9 text-sm">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {stages.map((s) => (
                            <SelectItem key={s} value={s}>{s}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <Button
                      className={`w-full ${actionBtnClass}`}
                      variant="outline"
                      onClick={() => updateStage(activeTarget.id, "Ready to Promote")}
                      disabled={activeTarget.stage === "Ready to Promote"}
                    >
                      <ArrowUpRight className="h-3 w-3 mr-1" />
                      Promote to CRM
                    </Button>
                  </section>
                </div>
              </ScrollArea>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Network builder — Apollo discovery search */}
      <NetworkBuilderDialog
        open={networkBuilderOpen}
        onOpenChange={setNetworkBuilderOpen}
        onAdded={(t) => setTargets((prev) => [t, ...prev])}
      />

      {/* New Target Dialog */}
      <Dialog open={newTargetOpen} onOpenChange={setNewTargetOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Track New Lead</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Target Name</label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Full name" className="h-9 text-sm" />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">LinkedIn URL</label>
              <Input value={newLinkedin} onChange={(e) => setNewLinkedin(e.target.value)} placeholder="https://linkedin.com/in/..." className="h-9 text-sm" />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Location</label>
              <Input value={newLocation} onChange={(e) => setNewLocation(e.target.value)} placeholder="City, State" className="h-9 text-sm" />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Origin Source</label>
              <Input value={newOrigin} onChange={(e) => setNewOrigin(e.target.value)} placeholder="How did you find them?" className="h-9 text-sm" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewTargetOpen(false)}>Cancel</Button>
            <Button onClick={handleNewTarget} disabled={!newName.trim()}>Begin Research</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Import Dialog */}
      <Dialog open={bulkImportOpen} onOpenChange={setBulkImportOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bulk Import</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                Origin Source
              </label>
              <Select value={bulkSource} onValueChange={setBulkSource}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue placeholder="Select or add source..." />
                </SelectTrigger>
                <SelectContent>
                  {knownSources.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                  <SelectItem value="__custom__">+ Add new source</SelectItem>
                </SelectContent>
              </Select>
              {bulkSource === "__custom__" && (
                <Input
                  className="h-9 text-sm mt-2"
                  value={customSource}
                  onChange={(e) => setCustomSource(e.target.value)}
                  placeholder="Enter source name..."
                />
              )}
            </div>

            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-2 block">
                Upload CSV File
              </label>
              <p className="text-xs text-muted-foreground mb-2">
                Columns: Name, Company, LinkedIn URL, Email, Location
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                onChange={handleCsvUpload}
                className="hidden"
              />
              <Button
                variant="outline"
                className="w-full h-9 text-sm"
                onClick={() => fileInputRef.current?.click()}
              >
                <FileUp className="h-4 w-4 mr-2" />
                Choose CSV File
              </Button>
            </div>

            <div className="relative flex items-center gap-3">
              <div className="flex-1 border-t border-border" />
              <span className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">or paste</span>
              <div className="flex-1 border-t border-border" />
            </div>

            <div>
              <p className="text-xs text-muted-foreground mb-2">Format: Name, Company, LinkedIn URL</p>
              <Textarea
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={"John Doe, Acme Inc, https://linkedin.com/in/johndoe\nJane Smith, Beta Corp, https://linkedin.com/in/janesmith"}
                className="min-h-[100px] text-sm"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkImportOpen(false)}>Cancel</Button>
            <Button onClick={handleBulkImport} disabled={!bulkText.trim()}>Start Import</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Log Attempt Dialog */}
      <Dialog open={logAttemptOpen} onOpenChange={setLogAttemptOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Log Outreach Activity</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Method</label>
              <Select value={attemptMethod} onValueChange={setAttemptMethod}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Email">Email</SelectItem>
                  <SelectItem value="LinkedIn">LinkedIn</SelectItem>
                  <SelectItem value="Call">Call</SelectItem>
                  <SelectItem value="Meeting">Meeting</SelectItem>
                  <SelectItem value="Event Invite">Event Invite</SelectItem>
                  <SelectItem value="Note">Note</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">Summary</label>
              <Textarea
                value={attemptSummary}
                onChange={(e) => setAttemptSummary(e.target.value)}
                placeholder="What happened?"
                className="min-h-[80px] text-sm"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLogAttemptOpen(false)}>Cancel</Button>
            <Button onClick={handleLogAttempt} disabled={!attemptSummary.trim()}>Log Activity</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Apollo Enrichment Review Dialog */}
      <Dialog open={apolloReviewOpen} onOpenChange={setApolloReviewOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Telescope className="h-4 w-4" />
              Apollo Enrichment Results
            </DialogTitle>
          </DialogHeader>
          {(apolloMessage || apolloResult) && (
            <div className="space-y-3 max-h-[60vh] overflow-y-auto">
              {apolloMessage && (
                <div className="rounded-md border border-border bg-muted/40 p-3 space-y-1">
                  <div className="text-sm font-medium text-foreground">{apolloMessage.title}</div>
                  <p className="text-sm text-muted-foreground">{apolloMessage.description}</p>
                </div>
              )}
              {apolloResult && (
                <>
                  {getTargetEnrichmentFields(apolloResult).map((field) => {
                    const changed = field.apolloValue !== field.currentValue;
                    return (
                      <div
                        key={field.key}
                        className={`rounded-md border p-3 space-y-1 ${selectedApolloFields[field.key] ? "border-primary/50 bg-primary/5" : "border-border"}`}
                      >
                        <div className="flex items-center gap-2">
                          {field.canApply ? (
                            <Checkbox
                              id={`target-apollo-${field.key}`}
                              checked={selectedApolloFields[field.key] || false}
                              onCheckedChange={(checked) =>
                                setSelectedApolloFields((prev) => ({ ...prev, [field.key]: !!checked }))
                              }
                            />
                          ) : (
                            <div className="h-4 w-4 rounded-sm border border-border bg-muted" />
                          )}
                          <label htmlFor={`target-apollo-${field.key}`} className="text-xs font-semibold uppercase tracking-wider text-muted-foreground cursor-pointer">
                            {field.label}
                          </label>
                          {changed && <Badge variant="secondary" className="text-[10px] h-4 px-1.5">New</Badge>}
                          {!field.canApply && <Badge variant="outline" className="text-[10px] h-4 px-1.5">Preview only</Badge>}
                        </div>
                        <div className="ml-6 space-y-0.5">
                          <div className="text-sm font-medium text-foreground break-all">{field.apolloValue}</div>
                          {field.currentValue && field.currentValue !== field.apolloValue && (
                            <div className="text-xs text-muted-foreground line-through break-all">{field.currentValue}</div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {apolloResult.employmentHistory && apolloResult.employmentHistory.length > 0 && (
                    <div className="rounded-md border border-border p-3 space-y-2">
                      <div className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Employment History</div>
                      {apolloResult.employmentHistory.map((job, i) => (
                        <div key={i} className="ml-2 text-sm">
                          <span className="font-medium">{job.title}</span> at {job.company}
                          {job.current && <Badge variant="secondary" className="text-[10px] h-4 px-1.5 ml-2">Current</Badge>}
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setApolloReviewOpen(false); setApolloResult(null); setApolloMessage(null); }}>
              Close
            </Button>
            <Button onClick={applyTargetApolloFields} disabled={!apolloResult || !Object.values(selectedApolloFields).some(Boolean)}>
              Apply Selected
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
