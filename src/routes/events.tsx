import { useMemo, useState } from "react";
import { createFileRoute, useRouter } from "@tanstack/react-router";
import { fetchAsanaEvents } from "@/utils/asana.functions";
import { fetchContacts, addEvent as addEventToSheet, fetchAppEvents, addAppEvent } from "@/utils/sheets.functions";
import type { AsanaEvent, Contact } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Calendar as CalendarIcon,
  List,
  Users,
  MapPin,
  Building2,
  ChevronLeft,
  ChevronRight,
  Plus,
  Check,
  Video,
  MapPinned,
} from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { colorForLead, colorForSector } from "@/lib/event-colors";

export const Route = createFileRoute("/events")({
  head: () => ({
    meta: [
      { title: "Events — VenturePulse" },
      { name: "description", content: "Track Asana-sourced events and Network attendance" },
    ],
  }),
  loader: async () => {
    const [asanaEvents, appEvents, contacts] = await Promise.all([
      fetchAsanaEvents().catch((): AsanaEvent[] => []),
      fetchAppEvents().catch((): AsanaEvent[] => []),
      fetchContacts().catch((): Contact[] => []),
    ]);
    // App-added events first so newest local additions are easy to spot.
    const events = [...(appEvents as AsanaEvent[]), ...(asanaEvents as AsanaEvent[])];
    return { events, contacts: contacts as Contact[] };
  },
  component: EventsPage,
});

// App-added events get an "app-" gid prefix so we can mark them in the UI.
function isAppEvent(e: AsanaEvent): boolean {
  return e.gid.startsWith("app-");
}

const EVENT_TYPES = ["conference", "dinner", "webinar", "meeting"] as const;
const EVENT_FORMATS = ["in-person", "virtual", "hybrid"] as const;
const EVENT_ROLES = ["hosted", "sponsored"] as const;

function findAttendees(contacts: Contact[], eventName: string) {
  const target = eventName.trim().toLowerCase();
  const attended: Contact[] = [];
  const invited: Contact[] = [];
  for (const c of contacts) {
    if ((c.eventsAttended || []).some((e) => e.trim().toLowerCase() === target)) attended.push(c);
    else if ((c.eventsInvited || []).some((e) => e.trim().toLowerCase() === target)) invited.push(c);
  }
  return { attended, invited };
}

interface Filters {
  lead: string; // "" = all
  format: string;
  sector: string;
}

function EventsPage() {
  const { events, contacts } = Route.useLoaderData() as {
    events: AsanaEvent[];
    contacts: Contact[];
  };
  const router = useRouter();
  const [view, setView] = useState<"list" | "calendar">("list");
  const [selected, setSelected] = useState<AsanaEvent | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>({ lead: "", format: "", sector: "" });
  const appEventCount = useMemo(() => events.filter(isAppEvent).length, [events]);

  const leads = useMemo(
    () => Array.from(new Set(events.map((e) => e.lead).filter((v): v is string => !!v))).sort(),
    [events]
  );
  const formats = useMemo(
    () => Array.from(new Set(events.map((e) => e.format).filter((v): v is NonNullable<AsanaEvent["format"]> => !!v))).sort(),
    [events]
  );
  const sectors = useMemo(
    () => Array.from(new Set(events.flatMap((e) => e.sectors || []).filter(Boolean))).sort(),
    [events]
  );

  const filtered = useMemo(
    () =>
      events.filter(
        (e) =>
          (!filters.lead || e.lead === filters.lead) &&
          (!filters.format || e.format === filters.format) &&
          (!filters.sector || (e.sectors || []).includes(filters.sector))
      ),
    [events, filters]
  );

  const today = new Date().toISOString().split("T")[0];
  const upcoming = useMemo(
    () => filtered.filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)),
    [filtered, today]
  );
  const past = useMemo(
    () => filtered.filter((e) => e.date < today).sort((a, b) => b.date.localeCompare(a.date)),
    [filtered, today]
  );

  return (
    <div className="p-6 max-w-[1500px] mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-lg font-bold text-foreground">Events</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Asana + app-added · {filtered.length} of {events.length} event
            {events.length !== 1 ? "s" : ""}
            {appEventCount > 0 && <span> · {appEventCount} added here</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-md border border-border p-0.5">
            <Button
              variant={view === "list" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setView("list")}
            >
              <List className="h-3.5 w-3.5 mr-1.5" /> List
            </Button>
            <Button
              variant={view === "calendar" ? "secondary" : "ghost"}
              size="sm"
              className="h-7 text-xs"
              onClick={() => setView("calendar")}
            >
              <CalendarIcon className="h-3.5 w-3.5 mr-1.5" /> Calendar
            </Button>
          </div>
          <Button size="sm" className="h-8 text-xs" onClick={() => setAddOpen(true)}>
            <Plus className="h-3.5 w-3.5 mr-1.5" /> Add event
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-[200px_1fr] gap-6">
        <FiltersPanel
          filters={filters}
          setFilters={setFilters}
          leads={leads}
          formats={formats}
          sectors={sectors}
        />
        <div className="min-w-0">
          {events.length === 0 ? (
            <div className="text-center py-16 border border-dashed border-border rounded-lg">
              <CalendarIcon className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
              <p className="text-sm text-muted-foreground">
                No events found in the Asana Events project.
              </p>
              <Button size="sm" className="h-8 text-xs mt-3" onClick={() => setAddOpen(true)}>
                <Plus className="h-3.5 w-3.5 mr-1.5" /> Add an event
              </Button>
            </div>
          ) : view === "list" ? (
            <ListView
              upcoming={upcoming}
              past={past}
              all={filtered}
              contacts={contacts}
              onSelect={setSelected}
            />
          ) : (
            <CalendarView events={filtered} leads={leads} sectors={sectors} onSelect={setSelected} />
          )}
        </div>
      </div>

      <EventDetailSheet event={selected} contacts={contacts} onClose={() => setSelected(null)} />

      <AddEventDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        leadOptions={leads}
        portcoOptions={Array.from(new Set(events.flatMap((e) => e.portcos))).sort()}
        sectorOptions={sectors}
        onAdded={() => router.invalidate()}
      />
    </div>
  );
}

// ─── Filters sidebar ────────────────────────────────────────
function FiltersPanel({
  filters,
  setFilters,
  leads,
  formats,
  sectors,
}: {
  filters: Filters;
  setFilters: (f: Filters) => void;
  leads: string[];
  formats: string[];
  sectors: string[];
}) {
  const reset = () => setFilters({ lead: "", format: "", sector: "" });
  const active = !!(filters.lead || filters.format || filters.sector);
  return (
    <aside className="space-y-5 text-xs">
      <div className="flex items-center justify-between">
        <div className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
          Filters
        </div>
        {active && (
          <button onClick={reset} className="text-[10px] text-primary hover:underline">
            Clear
          </button>
        )}
      </div>

      <FilterGroup
        label="Event Lead"
        options={leads}
        value={filters.lead}
        onChange={(v) => setFilters({ ...filters, lead: v })}
        renderSwatch={(v) => <Swatch color={colorForLead(v).solid} />}
      />

      <FilterGroup
        label="Format"
        options={formats}
        value={filters.format}
        onChange={(v) => setFilters({ ...filters, format: v })}
        renderSwatch={(v) =>
          v === "virtual" ? (
            <Video className="h-3 w-3 text-muted-foreground" />
          ) : (
            <MapPinned className="h-3 w-3 text-muted-foreground" />
          )
        }
      />

      <FilterGroup
        label="Sector"
        options={sectors}
        value={filters.sector}
        onChange={(v) => setFilters({ ...filters, sector: v })}
        renderSwatch={(v) => {
          const c = colorForSector(v);
          return c ? <Swatch color={c.solid} /> : null;
        }}
      />
    </aside>
  );
}

function FilterGroup({
  label,
  options,
  value,
  onChange,
  renderSwatch,
}: {
  label: string;
  options: string[];
  value: string;
  onChange: (v: string) => void;
  renderSwatch?: (v: string) => React.ReactNode;
}) {
  if (options.length === 0) return null;
  return (
    <div>
      <div className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1.5">
        {label}
      </div>
      <div className="space-y-0.5">
        <button
          onClick={() => onChange("")}
          className={`flex items-center w-full text-left px-2 py-1 rounded ${
            !value ? "bg-accent font-medium" : "hover:bg-accent/50"
          }`}
        >
          All
        </button>
        {options.map((o) => (
          <button
            key={o}
            onClick={() => onChange(o)}
            className={`flex items-center gap-2 w-full text-left px-2 py-1 rounded capitalize ${
              value === o ? "bg-accent font-medium" : "hover:bg-accent/50"
            }`}
          >
            {renderSwatch && renderSwatch(o)}
            <span className="truncate">{o}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function Swatch({ color }: { color: string }) {
  return (
    <span
      className="inline-block h-2.5 w-2.5 rounded-full shrink-0"
      style={{ backgroundColor: color }}
    />
  );
}

// ─── List view ──────────────────────────────────────────────
function ListView({
  upcoming,
  past,
  all,
  contacts,
  onSelect,
}: {
  upcoming: AsanaEvent[];
  past: AsanaEvent[];
  all: AsanaEvent[];
  contacts: Contact[];
  onSelect: (e: AsanaEvent) => void;
}) {
  return (
    <Tabs defaultValue="upcoming">
      <TabsList>
        <TabsTrigger value="upcoming" className="text-xs">
          Upcoming ({upcoming.length})
        </TabsTrigger>
        <TabsTrigger value="past" className="text-xs">
          Past ({past.length})
        </TabsTrigger>
        <TabsTrigger value="all" className="text-xs">
          All ({all.length})
        </TabsTrigger>
      </TabsList>
      <TabsContent value="upcoming">
        <EventTable events={upcoming} contacts={contacts} onSelect={onSelect} />
      </TabsContent>
      <TabsContent value="past">
        <EventTable events={past} contacts={contacts} onSelect={onSelect} />
      </TabsContent>
      <TabsContent value="all">
        <EventTable events={all} contacts={contacts} onSelect={onSelect} />
      </TabsContent>
    </Tabs>
  );
}

function EventTable({
  events,
  contacts,
  onSelect,
}: {
  events: AsanaEvent[];
  contacts: Contact[];
  onSelect: (e: AsanaEvent) => void;
}) {
  if (events.length === 0) {
    return <p className="text-xs text-muted-foreground py-8 text-center">No events.</p>;
  }
  return (
    <div className="border border-border rounded-md mt-3">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="text-[11px]">Date</TableHead>
            <TableHead className="text-[11px]">Name</TableHead>
            <TableHead className="text-[11px]">Lead</TableHead>
            <TableHead className="text-[11px]">Format</TableHead>
            <TableHead className="text-[11px]">Sector</TableHead>
            <TableHead className="text-[11px]">Role</TableHead>
            <TableHead className="text-[11px]">Portfolio Companies</TableHead>
            <TableHead className="text-[11px] text-right">Network attendees</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {events.map((e) => {
            const { attended, invited } = findAttendees(contacts, e.name);
            const leadC = colorForLead(e.lead);
            return (
              <TableRow key={e.gid} className="cursor-pointer" onClick={() => onSelect(e)}>
                <TableCell className="text-xs whitespace-nowrap">{e.date}</TableCell>
                <TableCell className="text-xs font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    {e.name}
                    {isAppEvent(e) && (
                      <Badge variant="outline" className="text-[9px] px-1 py-0 border-primary/40 text-primary">
                        App
                      </Badge>
                    )}
                  </span>
                </TableCell>
                <TableCell className="text-xs">
                  {e.lead ? (
                    <span
                      className="inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded text-[10px] font-medium"
                      style={{ backgroundColor: leadC.bg, color: leadC.fg }}
                    >
                      {e.lead}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-xs capitalize text-muted-foreground">
                  {e.format ? (
                    <span className="inline-flex items-center gap-1">
                      {e.format === "virtual" ? (
                        <Video className="h-3 w-3" />
                      ) : (
                        <MapPinned className="h-3 w-3" />
                      )}
                      {e.format}
                    </span>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-xs">
                  {e.sectors && e.sectors.length > 0 ? (
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {e.sectors.map((s) => {
                        const c = colorForSector(s);
                        return (
                          <span key={s} className="inline-flex items-center gap-1">
                            {c && <Swatch color={c.solid} />}
                            <span className="capitalize">{s}</span>
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-xs">
                  {e.role ? (
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {e.role}
                    </Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-xs text-muted-foreground max-w-[180px] truncate">
                  {e.portcos.length > 0 ? e.portcos.join(", ") : "—"}
                </TableCell>
                <TableCell className="text-xs text-right">
                  {attended.length}
                  {invited.length > 0 && (
                    <span className="text-muted-foreground"> · {invited.length} inv</span>
                  )}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

// ─── Calendar view ──────────────────────────────────────────
function CalendarView({
  events,
  leads,
  sectors,
  onSelect,
}: {
  events: AsanaEvent[];
  leads: string[];
  sectors: string[];
  onSelect: (e: AsanaEvent) => void;
}) {
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  const monthLabel = new Date(cursor.year, cursor.month, 1).toLocaleString("en-US", {
    month: "long",
    year: "numeric",
  });
  const firstDay = new Date(cursor.year, cursor.month, 1);
  const daysInMonth = new Date(cursor.year, cursor.month + 1, 0).getDate();
  const startWeekday = firstDay.getDay();

  const eventsByDay = useMemo(() => {
    const map = new Map<string, AsanaEvent[]>();
    for (const e of events) {
      const list = map.get(e.date) || [];
      list.push(e);
      map.set(e.date, list);
    }
    return map;
  }, [events]);

  const cells: { date: string | null; key: string }[] = [];
  for (let i = 0; i < startWeekday; i++) cells.push({ date: null, key: `pad-${i}` });
  for (let d = 1; d <= daysInMonth; d++) {
    const ds = `${cursor.year}-${String(cursor.month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ date: ds, key: ds });
  }

  const today = new Date().toISOString().split("T")[0];
  const prev = () =>
    setCursor((c) =>
      c.month === 0 ? { year: c.year - 1, month: 11 } : { year: c.year, month: c.month - 1 }
    );
  const next = () =>
    setCursor((c) =>
      c.month === 11 ? { year: c.year + 1, month: 0 } : { year: c.year, month: c.month + 1 }
    );

  return (
    <div className="border border-border rounded-md p-3">
      <div className="flex items-center justify-between mb-3">
        <div className="text-sm font-semibold">{monthLabel}</div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={prev}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => {
              const d = new Date();
              setCursor({ year: d.getFullYear(), month: d.getMonth() });
            }}
          >
            Today
          </Button>
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={next}>
            <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
          <div
            key={d}
            className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground text-center pb-1"
          >
            {d}
          </div>
        ))}
        {cells.map((cell) => {
          if (!cell.date) return <div key={cell.key} className="min-h-[88px]" />;
          const dayNum = Number(cell.date.split("-")[2]);
          const dayEvents = eventsByDay.get(cell.date) || [];
          const isToday = cell.date === today;
          return (
            <div
              key={cell.key}
              className={`min-h-[88px] border border-border rounded p-1 ${
                isToday ? "bg-primary/5 border-primary/30" : "bg-background"
              }`}
            >
              <div
                className={`text-[10px] font-medium mb-1 ${
                  isToday ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {dayNum}
              </div>
              <div className="space-y-0.5">
                {dayEvents.slice(0, 3).map((e, idx) => {
                  const lead = colorForLead(e.lead);
                  // First sector with a known color drives the indicator dot.
                  const dot = (e.sectors || [])
                    .map((s) => colorForSector(s))
                    .find((c): c is NonNullable<typeof c> => !!c);
                  const sectorLabel = (e.sectors || []).join(", ");
                  return (
                    <button
                      key={`${e.gid}-${idx}`}
                      onClick={() => onSelect(e)}
                      className="relative block w-full text-left text-[10px] truncate pl-3 pr-1 py-0.5 rounded hover:opacity-80"
                      style={{ backgroundColor: lead.bg, color: lead.fg }}
                      title={`${e.name}${e.lead ? ` · ${e.lead}` : ""}${sectorLabel ? ` · ${sectorLabel}` : ""}`}
                    >
                      {dot && (
                        <span
                          className="absolute left-1 top-1/2 -translate-y-1/2 h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: dot.solid }}
                        />
                      )}
                      {e.name}
                    </button>
                  );
                })}
                {dayEvents.length > 3 && (
                  <div className="text-[9px] text-muted-foreground px-1">
                    +{dayEvents.length - 3} more
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <Legend leads={leads} sectors={sectors} />
    </div>
  );
}

function Legend({ leads, sectors }: { leads: string[]; sectors: string[] }) {
  // Only show sector swatches we actually colorize (AI/Data/Security).
  const coloredSectors = sectors.filter((s) => !!colorForSector(s));
  if (leads.length === 0 && coloredSectors.length === 0) return null;
  return (
    <div className="mt-4 pt-3 border-t border-border grid grid-cols-2 gap-4 text-[10px]">
      {leads.length > 0 && (
        <div>
          <div className="uppercase tracking-wider font-semibold text-muted-foreground mb-1.5">
            Lead (background)
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {leads.map((l) => {
              const c = colorForLead(l);
              return (
                <span key={l} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-4 rounded-sm"
                    style={{ backgroundColor: c.bg, border: `1px solid ${c.border}` }}
                  />
                  <span className="capitalize">{l}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
      {coloredSectors.length > 0 && (
        <div>
          <div className="uppercase tracking-wider font-semibold text-muted-foreground mb-1.5">
            Sector (dot)
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {coloredSectors.map((s) => {
              const c = colorForSector(s);
              if (!c) return null;
              return (
                <span key={s} className="inline-flex items-center gap-1.5">
                  <Swatch color={c.solid} />
                  <span className="capitalize">{s}</span>
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Detail side sheet ──────────────────────────────────────
function EventDetailSheet({
  event,
  contacts,
  onClose,
}: {
  event: AsanaEvent | null;
  contacts: Contact[];
  onClose: () => void;
}) {
  const [bulkOpen, setBulkOpen] = useState(false);

  if (!event) return null;
  const { attended, invited } = findAttendees(contacts, event.name);
  const leadC = colorForLead(event.lead);

  return (
    <Sheet open={!!event} onOpenChange={(open) => { if (!open) onClose(); }}>
      <SheetContent className="w-full sm:max-w-xl overflow-hidden flex flex-col">
        <SheetHeader className="pb-4 border-b border-border shrink-0">
          <SheetTitle className="text-base">{event.name}</SheetTitle>
          {/* Use a div (not the default <p> SheetDescription renders) so we can
              nest Badge components without a <p>-inside-<div> hydration error. */}
          <SheetDescription asChild>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1">
                <CalendarIcon className="h-3 w-3" />
                {event.date}
              </span>
              <Badge variant="outline" className="text-[10px] capitalize">{event.status}</Badge>
              {event.role && <Badge variant="outline" className="text-[10px] capitalize">{event.role}</Badge>}
              <Badge variant="outline" className="text-[10px] capitalize">{event.type}</Badge>
              {event.format && (
                <span className="inline-flex items-center gap-1 text-[10px] capitalize">
                  {event.format === "virtual" ? <Video className="h-3 w-3" /> : <MapPinned className="h-3 w-3" />}
                  {event.format}
                </span>
              )}
              {event.lead && (
                <span
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium"
                  style={{ backgroundColor: leadC.bg, color: leadC.fg }}
                >
                  Lead: {event.lead}
                </span>
              )}
              {event.sectors && event.sectors.length > 0 && event.sectors.map((s) => {
                const c = colorForSector(s);
                return (
                  <span key={s} className="inline-flex items-center gap-1 text-[10px] capitalize">
                    {c && <Swatch color={c.solid} />}
                    {s}
                  </span>
                );
              })}
            </div>
          </SheetDescription>
        </SheetHeader>

        <ScrollArea className="flex-1 -mx-6 px-6">
          <div className="py-5 space-y-6">
            {event.portcos.length > 0 && (
              <section>
                <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground mb-2">
                  Portfolio Companies
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {event.portcos.map((p) => (
                    <Badge key={p} variant="secondary" className="text-[11px]">
                      <Building2 className="h-3 w-3 mr-1" />
                      {p}
                    </Badge>
                  ))}
                </div>
              </section>
            )}

            <section>
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground">
                  Network attendees ({attended.length})
                </h3>
                <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setBulkOpen(true)}>
                  <Plus className="h-3 w-3 mr-1" /> Bulk add
                </Button>
              </div>
              {attended.length === 0 ? (
                <p className="text-xs text-muted-foreground">No Network contacts logged as attendees yet.</p>
              ) : (
                <div className="space-y-1.5">
                  {attended.map((c) => (
                    <AttendeeRow key={c.id} contact={c} />
                  ))}
                </div>
              )}
            </section>

            {invited.length > 0 && (
              <section>
                <h3 className="text-[10px] uppercase tracking-widest font-semibold text-muted-foreground mb-2">
                  Invited ({invited.length})
                </h3>
                <div className="space-y-1.5">
                  {invited.map((c) => (
                    <AttendeeRow key={c.id} contact={c} />
                  ))}
                </div>
              </section>
            )}
          </div>
        </ScrollArea>

        <BulkAddAttendeesDialog
          open={bulkOpen}
          onOpenChange={setBulkOpen}
          eventName={event.name}
          contacts={contacts}
          alreadyAttending={new Set(attended.map((c) => c.id))}
        />
      </SheetContent>
    </Sheet>
  );
}

function AttendeeRow({ contact }: { contact: Contact }) {
  return (
    <div className="flex items-center justify-between border border-border rounded px-2 py-1.5">
      <div className="min-w-0">
        <div className="text-xs font-medium truncate">{contact.name}</div>
        <div className="text-[10px] text-muted-foreground truncate">
          {contact.title}{contact.company ? ` · ${contact.company}` : ""}
        </div>
      </div>
      {contact.location && (
        <div className="text-[10px] text-muted-foreground flex items-center gap-1 shrink-0">
          <MapPin className="h-2.5 w-2.5" />
          {contact.location}
        </div>
      )}
    </div>
  );
}

// ─── Add event dialog (saves to the Sheet, never to Asana) ──────
function parseTags(v: string): string[] {
  return v.split(/[,;]/).map((s) => s.trim()).filter(Boolean);
}

function AddEventDialog({
  open,
  onOpenChange,
  leadOptions,
  portcoOptions,
  sectorOptions,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  leadOptions: string[];
  portcoOptions: string[];
  sectorOptions: string[];
  onAdded: () => void | Promise<void>;
}) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [type, setType] = useState<string>("meeting");
  const [format, setFormat] = useState<string>("none");
  const [role, setRole] = useState<string>("none");
  const [lead, setLead] = useState("");
  const [sectorsText, setSectorsText] = useState("");
  const [portcosText, setPortcosText] = useState("");
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setName(""); setDate(""); setType("meeting"); setFormat("none");
    setRole("none"); setLead(""); setSectorsText(""); setPortcosText(""); setBusy(false);
  };

  const sectorChips = parseTags(sectorsText);
  const portcoChips = parseTags(portcosText);

  const submit = async () => {
    if (!name.trim() || !date) {
      toast.error("Event name and date are required.");
      return;
    }
    setBusy(true);
    try {
      await addAppEvent({
        data: {
          name: name.trim(),
          date,
          type,
          format: format === "none" ? "" : format,
          role: role === "none" ? "" : role,
          lead: lead.trim(),
          sectors: sectorChips,
          portcos: portcoChips,
        },
      });
      toast.success(`Added "${name.trim()}" to your events`);
      await onAdded();
      reset();
      onOpenChange(false);
    } catch (e) {
      console.error("addAppEvent failed", e);
      toast.error("Could not add the event — see console.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-primary" /> Add event
          </DialogTitle>
          <DialogDescription className="text-xs">
            Saved to your VenturePulse sheet. This does not write to Asana.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Event name</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="DTC Security Summit" className="h-8 text-sm" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Date</Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-8 text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Type</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="h-8 text-sm capitalize"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EVENT_TYPES.map((t) => <SelectItem key={t} value={t} className="capitalize">{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Format</Label>
              <Select value={format} onValueChange={setFormat}>
                <SelectTrigger className="h-8 text-sm capitalize"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {EVENT_FORMATS.map((f) => <SelectItem key={f} value={f} className="capitalize">{f}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">DTC role</Label>
              <Select value={role} onValueChange={setRole}>
                <SelectTrigger className="h-8 text-sm capitalize"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">—</SelectItem>
                  {EVENT_ROLES.map((r) => <SelectItem key={r} value={r} className="capitalize">{r}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Event lead</Label>
            <Input list="event-lead-options" value={lead} onChange={(e) => setLead(e.target.value)} placeholder="DTC, PortCo, Partner…" className="h-8 text-sm" />
            <datalist id="event-lead-options">
              {leadOptions.map((l) => <option key={l} value={l} />)}
            </datalist>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Sectors <span className="font-normal normal-case">(comma-separated)</span></Label>
            <Input list="event-sector-options" value={sectorsText} onChange={(e) => setSectorsText(e.target.value)} placeholder="AI, Security" className="h-8 text-sm" />
            <datalist id="event-sector-options">
              {sectorOptions.map((s) => <option key={s} value={s} />)}
            </datalist>
            {sectorChips.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {sectorChips.map((s) => <Badge key={s} variant="secondary" className="text-[10px] capitalize">{s}</Badge>)}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Portfolio companies <span className="font-normal normal-case">(comma-separated)</span></Label>
            <Input list="event-portco-options" value={portcosText} onChange={(e) => setPortcosText(e.target.value)} placeholder="Illumio, Netskope" className="h-8 text-sm" />
            <datalist id="event-portco-options">
              {portcoOptions.map((p) => <option key={p} value={p} />)}
            </datalist>
            {portcoChips.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {portcoChips.map((p) => <Badge key={p} variant="secondary" className="text-[10px]"><Building2 className="h-2.5 w-2.5 mr-1" />{p}</Badge>)}
              </div>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={submit} disabled={busy || !name.trim() || !date}>
            {busy ? "Adding…" : "Add event"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function BulkAddAttendeesDialog({
  open,
  onOpenChange,
  eventName,
  contacts,
  alreadyAttending,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  eventName: string;
  contacts: Contact[];
  alreadyAttending: Set<string>;
}) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const candidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts
      .filter((c) => !alreadyAttending.has(c.id))
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.company.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q)
      )
      .slice(0, 200);
  }, [contacts, query, alreadyAttending]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const submit = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    const targets = contacts.filter((c) => selected.has(c.id) && c.email);
    let ok = 0;
    for (const c of targets) {
      try {
        await addEventToSheet({ data: { contactEmail: c.email, eventName, type: "attended" } });
        ok++;
      } catch (e) {
        console.error("Failed to add event for", c.email, e);
      }
    }
    setBusy(false);
    toast.success(`Tagged ${ok} contact${ok !== 1 ? "s" : ""} as attendees of "${eventName}"`);
    setSelected(new Set());
    onOpenChange(false);
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
        <SheetHeader>
          <SheetTitle className="text-sm">Bulk add attendees</SheetTitle>
          <SheetDescription className="text-xs">
            Tag Network contacts as attendees of <span className="font-medium">{eventName}</span>.
          </SheetDescription>
        </SheetHeader>
        <div className="py-3">
          <Input
            placeholder="Search contacts…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <ScrollArea className="flex-1 -mx-6 px-6">
          <div className="space-y-1">
            {candidates.map((c) => {
              const isSelected = selected.has(c.id);
              return (
                <label
                  key={c.id}
                  className="flex items-center gap-2 border border-border rounded px-2 py-1.5 cursor-pointer hover:bg-accent"
                >
                  <Checkbox checked={isSelected} onCheckedChange={() => toggle(c.id)} />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate">{c.name}</div>
                    <div className="text-[10px] text-muted-foreground truncate">
                      {c.title}{c.company ? ` · ${c.company}` : ""}
                    </div>
                  </div>
                  <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                </label>
              );
            })}
            {candidates.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-6">No matching contacts.</p>
            )}
          </div>
        </ScrollArea>
        <div className="border-t border-border pt-3 flex items-center justify-between">
          <span className="text-xs text-muted-foreground">{selected.size} selected</span>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" className="h-8 text-xs" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button size="sm" className="h-8 text-xs" disabled={selected.size === 0 || busy} onClick={submit}>
              <Check className="h-3 w-3 mr-1" />
              {busy ? "Adding…" : `Add ${selected.size}`}
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
