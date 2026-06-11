import { useState } from "react";
import { Users, BarChart3, Target, Search, Filter, Mail, Pencil, X, Telescope, Briefcase, Calendar, Radar, Sparkles } from "lucide-react";
import dtcLogo from "@/assets/dtc-logo.jpg";
import { Link, useLocation } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import type { ContactFilters, Contact, Interaction, TargetingFilters, PortfolioFilters } from "@/lib/types";
import { useFilterOptions } from "@/lib/filter-options-context";
import type { DashboardFilters } from "@/lib/dashboard-filter-context";
import { useSelection } from "@/lib/selection-context";
import { useTargetSelection } from "@/lib/target-selection-context";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { EventPicker } from "@/components/events/EventPicker";

import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@/components/ui/sidebar";

const navItems = [
  { title: "Network", url: "/crm", icon: Users },
  { title: "Targeting", url: "/targeting", icon: Target },
  { title: "Events", url: "/events", icon: Calendar },
  { title: "PortCo", url: "/portfolio", icon: Briefcase },
  { title: "Signals", url: "/signals", icon: Radar },
  { title: "Query", url: "/query", icon: Sparkles },
  { title: "Dashboard", url: "/dashboard", icon: BarChart3 },
];

interface AppSidebarProps {
  filters?: ContactFilters;
  onFiltersChange?: (filters: ContactFilters) => void;
  dashboardFilters?: DashboardFilters;
  onDashboardFiltersChange?: (filters: DashboardFilters) => void;
  targetingFilters?: TargetingFilters;
  onTargetingFiltersChange?: (filters: TargetingFilters) => void;
  portfolioFilters?: PortfolioFilters;
  onPortfolioFiltersChange?: (filters: PortfolioFilters) => void;
}

export function AppSidebar({ filters, onFiltersChange, dashboardFilters, onDashboardFiltersChange, targetingFilters, onTargetingFiltersChange, portfolioFilters, onPortfolioFiltersChange }: AppSidebarProps) {
  const { state } = useSidebar();
  const collapsed = state === "collapsed";
  const location = useLocation();
  const currentPath = location.pathname;
  const { selectedContacts, selectedIds, clearSelection, onBulkUpdate } = useSelection();
  const { selectedTargets, selectedIds: targetSelectedIds, clearSelection: clearTargetSelection, onBulkUpdate: onTargetBulkUpdate } = useTargetSelection();
  const { options: filterOpts } = useFilterOptions();
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkEditType, setBulkEditType] = useState<"portco" | "event" | "note">("note");
  const [bulkPortCo, setBulkPortCo] = useState("");
  const [bulkEventName, setBulkEventName] = useState("");
  const [bulkEventType, setBulkEventType] = useState<"attended" | "invited">("attended");
  const [bulkNote, setBulkNote] = useState("");
  const [targetBulkEditOpen, setTargetBulkEditOpen] = useState(false);
  const [targetBulkNote, setTargetBulkNote] = useState("");

  const sectors = filterOpts.sectors;
  const primes = filterOpts.primes;
  const allAreas = filterOpts.areasOfInterest;
  const allCities = filterOpts.allCities;
  const portfolioCompanies = filterOpts.portfolioCompanies;
  const portfolioDomains = filterOpts.portfolioDomains;
  const portfolioCities = filterOpts.portfolioCities;
  const portfolioDtcPriorities = filterOpts.portfolioDtcPriorities;
  const targetSectors = filterOpts.targetSectors;
  const targetCities = filterOpts.targetCities;
  const targetOrigins = filterOpts.targetOrigins;

  const update = (partial: Partial<ContactFilters>) => {
    if (filters && onFiltersChange) onFiltersChange({ ...filters, ...partial });
  };
  const updateDash = (partial: Partial<DashboardFilters>) => {
    if (dashboardFilters && onDashboardFiltersChange) onDashboardFiltersChange({ ...dashboardFilters, ...partial });
  };
  const updateTarget = (partial: Partial<TargetingFilters>) => {
    if (targetingFilters && onTargetingFiltersChange) onTargetingFiltersChange({ ...targetingFilters, ...partial });
  };
  const updatePortfolio = (partial: Partial<PortfolioFilters>) => {
    if (portfolioFilters && onPortfolioFiltersChange) onPortfolioFiltersChange({ ...portfolioFilters, ...partial });
  };

  const showCrmFilters = currentPath === "/crm" && filters && onFiltersChange && !collapsed;
  const showDashboardFilters = currentPath === "/dashboard" && dashboardFilters && onDashboardFiltersChange && !collapsed;
  const showTargetingFilters = currentPath === "/targeting" && targetingFilters && onTargetingFiltersChange && !collapsed;
  const showPortfolioFilters = currentPath === "/portfolio" && portfolioFilters && onPortfolioFiltersChange && !collapsed;
  const showBulkActions = currentPath === "/crm" && selectedIds.size > 0 && !collapsed;
  const showTargetBulkActions = currentPath === "/targeting" && targetSelectedIds.size > 0 && !collapsed;

  const handleBulkEmail = () => {
    if (selectedContacts.length === 0) return;
    const emails = selectedContacts.map((c) => c.email).join(",");
    window.open(`mailto:${emails}`, "_self");

    // Log email interaction for each selected contact
    if (onBulkUpdate) {
      const now = new Date().toISOString().split("T")[0];
      const updated = selectedContacts.map((c) => ({
        ...c,
        interactions: [
          {
            id: `i-bulk-${Date.now()}-${c.id}`,
            date: now,
            type: "email" as const,
            summary: `Bulk email sent to ${selectedContacts.length} contacts`,
          },
          ...c.interactions,
        ],
        lastContact: now,
      }));
      onBulkUpdate(updated);
    }
  };

  const handleBulkEditSubmit = () => {
    if (!onBulkUpdate || selectedContacts.length === 0) return;
    const now = new Date().toISOString().split("T")[0];

    const updated = selectedContacts.map((c) => {
      const contact = { ...c };

      if (bulkEditType === "portco" && bulkPortCo && !contact.portCoIntros.includes(bulkPortCo)) {
        contact.portCoIntros = [...contact.portCoIntros, bulkPortCo];
        contact.interactions = [
          {
            id: `i-bulk-${Date.now()}-${c.id}`,
            date: now,
            type: "intro" as const,
            summary: `Bulk: Added portfolio company introduction — ${bulkPortCo}`,
          },
          ...contact.interactions,
        ];
        contact.lastContact = now;
      }

      if (bulkEditType === "event" && bulkEventName.trim()) {
        if (bulkEventType === "attended" && !contact.eventsAttended.includes(bulkEventName.trim())) {
          contact.eventsAttended = [...contact.eventsAttended, bulkEventName.trim()];
        } else if (bulkEventType === "invited" && !contact.eventsInvited.includes(bulkEventName.trim())) {
          contact.eventsInvited = [...contact.eventsInvited, bulkEventName.trim()];
        }
        contact.interactions = [
          {
            id: `i-bulk-${Date.now()}-${c.id}`,
            date: now,
            type: "event" as const,
            summary: `Bulk: ${bulkEventType === "attended" ? "Attended" : "Invited to"} — ${bulkEventName.trim()}`,
          },
          ...contact.interactions,
        ];
        contact.lastContact = now;
      }

      if (bulkEditType === "note" && bulkNote.trim()) {
        contact.interactions = [
          {
            id: `i-bulk-${Date.now()}-${c.id}`,
            date: now,
            type: "note" as const,
            summary: bulkNote.trim(),
          },
          ...contact.interactions,
        ];
        contact.lastContact = now;
      }

      return contact;
    });

    onBulkUpdate(updated);
    setBulkEditOpen(false);
    setBulkPortCo("");
    setBulkEventName("");
    setBulkNote("");
  };

  const handleTargetBulkEmail = () => {
    if (selectedTargets.length === 0) return;
    const emails = selectedTargets.map((t) => t.email).filter(Boolean).join(",");
    if (emails) window.open(`mailto:${emails}`, "_self");

    if (onTargetBulkUpdate) {
      const now = new Date().toISOString().split("T")[0];
      const updated = selectedTargets.map((t) => ({
        ...t,
        outreach: [
          {
            id: `o-bulk-${Date.now()}-${t.id}`,
            date: now,
            method: "Email",
            summary: `Bulk email sent to ${selectedTargets.length} targets`,
          },
          ...t.outreach,
        ],
      }));
      onTargetBulkUpdate(updated);
    }
  };

  const handleTargetBulkEditSubmit = () => {
    if (!onTargetBulkUpdate || selectedTargets.length === 0 || !targetBulkNote.trim()) return;
    const now = new Date().toISOString().split("T")[0];
    const updated = selectedTargets.map((t) => ({
      ...t,
      outreach: [
        {
          id: `o-bulk-${Date.now()}-${t.id}`,
          date: now,
          method: "Note",
          summary: targetBulkNote.trim(),
        },
        ...t.outreach,
      ],
    }));
    onTargetBulkUpdate(updated);
    setTargetBulkEditOpen(false);
    setTargetBulkNote("");
  };

  return (
    <>
      <Sidebar collapsible="icon">
        <SidebarHeader className="border-b border-sidebar-border px-4 py-4">
          <div className="flex items-center gap-2">
            <img src={dtcLogo} alt="Dell Technologies Capital" className="h-6 w-6 rounded" />
            {!collapsed && (
              <div>
                <h1 className="text-sm font-bold tracking-tight text-foreground">VenturePulse</h1>
                <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                  DTC Network Intelligence
                </p>
              </div>
            )}
          </div>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {navItems.map((item) => {
                  const isActive = currentPath === item.url;
                  return (
                    <SidebarMenuItem key={item.title}>
                      <SidebarMenuButton asChild isActive={isActive}>
                        <Link to={item.url}>
                          <item.icon className="h-4 w-4" />
                          {!collapsed && <span>{item.title}</span>}
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>

          {showCrmFilters && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel className="flex items-center gap-1.5">
                  <Filter className="h-3 w-3" />
                  Filters
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 space-y-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Search..."
                      value={filters.search}
                      onChange={(e) => update({ search: e.target.value })}
                      className="pl-8 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Sector
                    </label>
                    <Select value={filters.sector} onValueChange={(v) => update({ sector: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Sectors" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Sectors</SelectItem>
                        {sectors.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Temperature
                    </label>
                    <Select value={filters.temperature} onValueChange={(v) => update({ temperature: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All</SelectItem>
                        <SelectItem value="Hot">Hot</SelectItem>
                        <SelectItem value="Warm">Warm</SelectItem>
                        <SelectItem value="Cold">Cold</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Contact Prime
                    </label>
                    <Select value={filters.prime} onValueChange={(v) => update({ prime: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Primes" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Primes</SelectItem>
                        {primes.map((p) => (
                          <SelectItem key={p} value={p}>{p}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Area of Interest
                    </label>
                    <Select value={filters.areaOfInterest} onValueChange={(v) => update({ areaOfInterest: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Areas" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Areas</SelectItem>
                        {allAreas.map((a) => (
                          <SelectItem key={a} value={a}>{a}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <Checkbox
                      id="followup-sidebar"
                      checked={filters.followUpOnly}
                      onCheckedChange={(checked) => update({ followUpOnly: checked === true })}
                    />
                    <label htmlFor="followup-sidebar" className="text-xs font-medium text-muted-foreground cursor-pointer">
                      Follow-ups only
                    </label>
                  </div>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}

          {showDashboardFilters && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel className="flex items-center gap-1.5">
                  <Filter className="h-3 w-3" />
                  Filters
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 space-y-3">
                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Sector
                    </label>
                    <Select value={dashboardFilters.sector} onValueChange={(v) => updateDash({ sector: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Sectors" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Sectors</SelectItem>
                        {sectors.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Contact Prime
                    </label>
                    <Select value={dashboardFilters.prime} onValueChange={(v) => updateDash({ prime: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Primes" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Primes</SelectItem>
                        {primes.map((p) => (
                          <SelectItem key={p} value={p}>{p}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Temperature
                    </label>
                    <Select value={dashboardFilters.temperature} onValueChange={(v) => updateDash({ temperature: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All</SelectItem>
                        <SelectItem value="Hot">Hot</SelectItem>
                        <SelectItem value="Warm">Warm</SelectItem>
                        <SelectItem value="Cold">Cold</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      City
                    </label>
                    <Select value={dashboardFilters.city} onValueChange={(v) => updateDash({ city: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Cities" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Cities</SelectItem>
                        {allCities.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Portfolio Company
                    </label>
                    <Select value={dashboardFilters.portfolioCompany} onValueChange={(v) => updateDash({ portfolioCompany: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Companies" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Companies</SelectItem>
                        {portfolioCompanies.map((co) => (
                          <SelectItem key={co} value={co}>{co}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}

          {showTargetingFilters && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel className="flex items-center gap-1.5">
                  <Filter className="h-3 w-3" />
                  Filters
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 space-y-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Search targets..."
                      value={targetingFilters.search}
                      onChange={(e) => updateTarget({ search: e.target.value })}
                      className="pl-8 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Pipeline Stage
                    </label>
                    <Select value={targetingFilters.stage} onValueChange={(v) => updateTarget({ stage: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Stages" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Stages</SelectItem>
                        <SelectItem value="Prospecting">1. Prospecting</SelectItem>
                        <SelectItem value="Researching">2. Researching</SelectItem>
                        <SelectItem value="Outreach Sent">3. Outreach Sent</SelectItem>
                        <SelectItem value="Ready to Promote">4. Ready to Promote</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Sector Focus
                    </label>
                    <Select value={targetingFilters.sector} onValueChange={(v) => updateTarget({ sector: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Sectors" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Sectors</SelectItem>
                        {targetSectors.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      City / Location
                    </label>
                    <Select value={targetingFilters.city} onValueChange={(v) => updateTarget({ city: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Cities" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Cities</SelectItem>
                        {targetCities.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Origin Source
                    </label>
                    <Select value={targetingFilters.origin} onValueChange={(v) => updateTarget({ origin: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Sources" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Sources</SelectItem>
                        {targetOrigins.map((s) => (
                          <SelectItem key={s} value={s}>{s}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}

          {showPortfolioFilters && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel className="flex items-center gap-1.5">
                  <Filter className="h-3 w-3" />
                  Filters
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 space-y-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Search companies..."
                      value={portfolioFilters.search}
                      onChange={(e) => updatePortfolio({ search: e.target.value })}
                      className="pl-8 h-8 text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Domain
                    </label>
                    <Select value={portfolioFilters.domain} onValueChange={(v) => updatePortfolio({ domain: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Domains" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Domains</SelectItem>
                        {portfolioDomains.map((d) => (
                          <SelectItem key={d} value={d}>{d}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      City
                    </label>
                    <Select value={portfolioFilters.city} onValueChange={(v) => updatePortfolio({ city: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Cities" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Cities</SelectItem>
                        {portfolioCities.map((c) => (
                          <SelectItem key={c} value={c}>{c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      DTC Priority
                    </label>
                    <Select value={portfolioFilters.dtcPriority} onValueChange={(v) => updatePortfolio({ dtcPriority: v })}>
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="All Priorities" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All Priorities</SelectItem>
                        {portfolioDtcPriorities.map((p) => (
                          <SelectItem key={p} value={p}>{p}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}

          {showBulkActions && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Users className="h-3 w-3" />
                    Bulk Actions
                  </span>
                  <button onClick={clearSelection} className="text-muted-foreground hover:text-foreground">
                    <X className="h-3 w-3" />
                  </button>
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 space-y-2">
                  <p className="text-[10px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{selectedIds.size}</span> contact{selectedIds.size !== 1 ? "s" : ""} selected
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full h-8 text-xs justify-start"
                    onClick={handleBulkEmail}
                  >
                    <Mail className="h-3.5 w-3.5 mr-2" />
                    Bulk Email
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full h-8 text-xs justify-start"
                    onClick={() => setBulkEditOpen(true)}
                  >
                    <Pencil className="h-3.5 w-3.5 mr-2" />
                    Bulk Edit
                  </Button>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}

          {showTargetBulkActions && (
            <>
              <SidebarSeparator />
              <SidebarGroup>
                <SidebarGroupLabel className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <Target className="h-3 w-3" />
                    Bulk Actions
                  </span>
                  <button onClick={clearTargetSelection} className="text-muted-foreground hover:text-foreground">
                    <X className="h-3 w-3" />
                  </button>
                </SidebarGroupLabel>
                <SidebarGroupContent className="px-2 space-y-2">
                  <p className="text-[10px] text-muted-foreground">
                    <span className="font-semibold text-foreground">{targetSelectedIds.size}</span> target{targetSelectedIds.size !== 1 ? "s" : ""} selected
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full h-8 text-xs justify-start"
                    onClick={handleTargetBulkEmail}
                  >
                    <Mail className="h-3.5 w-3.5 mr-2" />
                    Bulk Email
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full h-8 text-xs justify-start"
                    onClick={() => setTargetBulkEditOpen(true)}
                  >
                    <Pencil className="h-3.5 w-3.5 mr-2" />
                    Bulk Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full h-8 text-xs justify-start"
                  >
                    <Telescope className="h-3.5 w-3.5 mr-2" />
                    Update with Apollo
                  </Button>
                </SidebarGroupContent>
              </SidebarGroup>
            </>
          )}
        </SidebarContent>
      </Sidebar>

      {/* Bulk Edit Dialog */}
      <Dialog open={bulkEditOpen} onOpenChange={setBulkEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bulk Edit — {selectedIds.size} Contact{selectedIds.size !== 1 ? "s" : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                Action Type
              </label>
              <Select value={bulkEditType} onValueChange={(v) => setBulkEditType(v as "portco" | "event" | "note")}>
                <SelectTrigger className="h-9 text-sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="portco">Add Portfolio Company Introduction</SelectItem>
                  <SelectItem value="event">Add Event</SelectItem>
                  <SelectItem value="note">Add Note</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {bulkEditType === "portco" && (
              <div>
                <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                  Portfolio Company
                </label>
                <Select value={bulkPortCo} onValueChange={setBulkPortCo}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder="Select company..." />
                  </SelectTrigger>
                  <SelectContent>
                    {portfolioCompanies.map((co) => (
                      <SelectItem key={co} value={co}>{co}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {bulkEditType === "event" && (
              <>
                <div>
                  <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                    Event Name
                  </label>
                  <EventPicker value={bulkEventName} onChange={setBulkEventName} />
                </div>
                <div>
                  <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                    Type
                  </label>
                  <Select value={bulkEventType} onValueChange={(v) => setBulkEventType(v as "attended" | "invited")}>
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="attended">Attended</SelectItem>
                      <SelectItem value="invited">Invited</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}

            {bulkEditType === "note" && (
              <div>
                <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                  Note
                </label>
                <Textarea
                  placeholder="Add a note for all selected contacts..."
                  value={bulkNote}
                  onChange={(e) => setBulkNote(e.target.value)}
                  className="text-sm min-h-[100px]"
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkEditOpen(false)}>Cancel</Button>
            <Button
              onClick={handleBulkEditSubmit}
              disabled={
                (bulkEditType === "portco" && !bulkPortCo) ||
                (bulkEditType === "event" && !bulkEventName.trim()) ||
                (bulkEditType === "note" && !bulkNote.trim())
              }
            >
              Apply to {selectedIds.size} Contact{selectedIds.size !== 1 ? "s" : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Target Bulk Edit Dialog */}
      <Dialog open={targetBulkEditOpen} onOpenChange={setTargetBulkEditOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Bulk Edit — {targetSelectedIds.size} Target{targetSelectedIds.size !== 1 ? "s" : ""}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div>
              <label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                Note / Activity
              </label>
              <Textarea
                placeholder="Add a note or activity for all selected targets..."
                value={targetBulkNote}
                onChange={(e) => setTargetBulkNote(e.target.value)}
                className="text-sm min-h-[100px]"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTargetBulkEditOpen(false)}>Cancel</Button>
            <Button onClick={handleTargetBulkEditSubmit} disabled={!targetBulkNote.trim()}>
              Apply to {targetSelectedIds.size} Target{targetSelectedIds.size !== 1 ? "s" : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
