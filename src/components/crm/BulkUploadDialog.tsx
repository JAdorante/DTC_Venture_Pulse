import { useMemo, useState } from "react";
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
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { EventPicker } from "@/components/events/EventPicker";
import { addContact, addEvent as addEventToSheet, addPortcoIntro, addNote } from "@/utils/sheets.functions";
import { enrichContact } from "@/utils/apollo.functions";
import { toast } from "sonner";

interface BulkUploadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Known portfolio-company names, surfaced as suggestions for portco tagging. */
  portcoOptions?: string[];
  /** Emails of contacts that already exist — used to auto-skip duplicate rows. */
  existingEmails?: string[];
  /** Called after a successful import so the caller can refresh its data. */
  onImported?: () => void | Promise<void>;
}

interface ParsedRow {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  location: string;
  prime: string;
  sector: string;
}

type FieldKey = keyof ParsedRow;
type Mapping = Record<FieldKey, number>;

// The importable fields, in display order. Name + email are required.
const FIELDS: { key: FieldKey; label: string; required?: boolean }[] = [
  { key: "name", label: "Name", required: true },
  { key: "email", label: "Email", required: true },
  { key: "title", label: "Title" },
  { key: "company", label: "Company" },
  { key: "phone", label: "Phone" },
  { key: "location", label: "Location" },
  { key: "prime", label: "Prime" },
  { key: "sector", label: "Sector" },
];

const NO_COLUMN = -1;

function emptyMapping(): Mapping {
  return { name: NO_COLUMN, title: NO_COLUMN, company: NO_COLUMN, email: NO_COLUMN, phone: NO_COLUMN, location: NO_COLUMN, prime: NO_COLUMN, sector: NO_COLUMN };
}

// Minimal CSV parser supporting quoted fields and embedded commas/newlines.
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') { inQuotes = false; }
      else { cell += ch; }
    } else {
      if (ch === '"') inQuotes = true;
      else if (ch === ",") { row.push(cell); cell = ""; }
      else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
      else if (ch === "\r") { /* skip */ }
      else cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

// Header alias -> field. Used to pre-fill the mapping on upload.
const HEADER_MAP: Record<string, FieldKey> = {
  name: "name",
  "full name": "name",
  title: "title",
  role: "title",
  company: "company",
  organization: "company",
  email: "email",
  "email address": "email",
  phone: "phone",
  "phone number": "phone",
  location: "location",
  city: "location",
  prime: "prime",
  "relationship prime": "prime",
  sector: "sector",
  industry: "sector",
};

// Best-guess mapping from the header row, leaving anything unrecognized unmapped.
function autoMap(headers: string[]): Mapping {
  const result = emptyMapping();
  headers.forEach((h, i) => {
    const field = HEADER_MAP[h.trim().toLowerCase()];
    if (field && result[field] === NO_COLUMN) result[field] = i;
  });
  return result;
}

// Best-effort Apollo enrichment for a single row — fills ONLY the blank fields
// (title, company, phone, location), never overwriting what the CSV provided.
// Returns the row unchanged on no-match or error so import never blocks.
async function enrichRow(r: ParsedRow): Promise<{ row: ParsedRow; enriched: boolean }> {
  if (r.title && r.company && r.phone && r.location) return { row: r, enriched: false };
  const parts = r.name.trim().split(/\s+/);
  const firstName = parts[0] || "";
  const lastName = parts.slice(1).join(" ");
  try {
    const result = await enrichContact({
      data: {
        email: r.email || undefined,
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        company: r.company || undefined,
      },
    });
    if (!result.found) return { row: r, enriched: false };
    const apolloLocation = [result.city, result.state].filter(Boolean).join(", ");
    const row: ParsedRow = {
      ...r,
      title: r.title || result.title || "",
      company: r.company || result.company || "",
      phone: r.phone || result.phone || "",
      location: r.location || apolloLocation,
    };
    const enriched =
      row.title !== r.title || row.company !== r.company ||
      row.phone !== r.phone || row.location !== r.location;
    return { row, enriched };
  } catch (e) {
    console.error("apollo enrich failed", r.email, e);
    return { row: r, enriched: false };
  }
}

export function BulkUploadDialog({ open, onOpenChange, portcoOptions = [], existingEmails = [], onImported }: BulkUploadDialogProps) {
  const [grid, setGrid] = useState<string[][] | null>(null);
  const [mapping, setMapping] = useState<Mapping>(emptyMapping());
  const [eventName, setEventName] = useState("");
  const [portcoName, setPortcoName] = useState("");
  const [source, setSource] = useState("");
  // Hands-off by default: imported contacts are auto-enriched unless unchecked.
  const [enrichOnImport, setEnrichOnImport] = useState(true);
  const [busy, setBusy] = useState(false);

  const headers = grid?.[0] ?? [];
  const missingRequired = mapping.name === NO_COLUMN || mapping.email === NO_COLUMN;

  const handleFile = async (file: File) => {
    const text = await file.text();
    const g = parseCsv(text);
    if (g.length < 2) {
      setGrid(null);
      toast.error("That file has no data rows.");
      return;
    }
    setGrid(g);
    setMapping(autoMap(g[0]));
  };

  const setFieldColumn = (field: FieldKey, idx: number) =>
    setMapping((m) => ({ ...m, [field]: idx }));

  // Build importable rows from the current column mapping, then dedupe by email
  // (against existing contacts and within the file). Recomputes as you remap.
  const { rows, skipped } = useMemo(() => {
    if (!grid || grid.length < 2) return { rows: [] as ParsedRow[], skipped: 0 };
    const cell = (r: string[], idx: number) => (idx >= 0 && idx < r.length ? (r[idx] || "").trim() : "");
    const mapped: ParsedRow[] = grid.slice(1).map((r) => ({
      name: cell(r, mapping.name),
      title: cell(r, mapping.title),
      company: cell(r, mapping.company),
      email: cell(r, mapping.email),
      phone: cell(r, mapping.phone),
      location: cell(r, mapping.location),
      prime: cell(r, mapping.prime),
      sector: cell(r, mapping.sector),
    })).filter((r) => r.name && r.email);

    const existing = new Set(existingEmails.map((e) => e.trim().toLowerCase()).filter(Boolean));
    const seen = new Set<string>();
    const unique: ParsedRow[] = [];
    let dupes = 0;
    for (const r of mapped) {
      const key = r.email.trim().toLowerCase();
      if (existing.has(key) || seen.has(key)) {
        dupes++;
        continue;
      }
      seen.add(key);
      unique.push(r);
    }
    return { rows: unique, skipped: dupes };
  }, [grid, mapping, existingEmails]);

  const reset = () => {
    setGrid(null);
    setMapping(emptyMapping());
    setEventName("");
    setPortcoName("");
    setSource("");
    setEnrichOnImport(true);
    setBusy(false);
  };

  const submit = async () => {
    if (rows.length === 0) return;
    setBusy(true);
    const evt = eventName.trim();
    const portco = portcoName.trim();
    const src = source.trim();
    let added = 0;
    let enrichedCount = 0;
    let taggedEvent = 0;
    let taggedPortco = 0;
    let taggedSource = 0;
    for (const original of rows) {
      let r = original;
      if (enrichOnImport) {
        const res = await enrichRow(original);
        r = res.row;
        if (res.enriched) enrichedCount++;
      }
      try {
        await addContact({
          data: {
            name: r.name,
            role: r.title,
            company: r.company,
            email: r.email,
            phone: r.phone,
            location: r.location,
            prime: r.prime,
            sector: r.sector,
            temperature: "Warm",
          },
        });
        added++;
        // Each tag is best-effort and independent — a failure on one doesn't
        // block the others or the import as a whole.
        if (evt) {
          try {
            await addEventToSheet({ data: { contactEmail: r.email, eventName: evt, type: "attended" } });
            taggedEvent++;
          } catch (e) {
            console.error("event tag failed", r.email, e);
          }
        }
        if (portco) {
          try {
            await addPortcoIntro({ data: { contactEmail: r.email, portcoName: portco } });
            taggedPortco++;
          } catch (e) {
            console.error("portco tag failed", r.email, e);
          }
        }
        if (src) {
          try {
            await addNote({ data: { contactEmail: r.email, noteContent: `Source: ${src}`, requiresFollowUp: false } });
            taggedSource++;
          } catch (e) {
            console.error("source tag failed", r.email, e);
          }
        }
      } catch (e) {
        console.error("add contact failed", r.email, e);
      }
    }
    setBusy(false);

    const failed = rows.length - added;
    const parts = [`Imported ${added} contact${added !== 1 ? "s" : ""}`];
    if (enrichOnImport) parts.push(`${enrichedCount} enriched`);
    if (evt) parts.push(`${taggedEvent} → event "${evt}"`);
    if (portco) parts.push(`${taggedPortco} → portco "${portco}"`);
    if (src) parts.push(`${taggedSource} → source "${src}"`);
    const message = parts.join(" · ");
    if (failed > 0) toast.warning(`${message} · ${failed} failed (see console)`);
    else toast.success(message);

    // Refresh the caller's data (re-runs the route loader) so the new contacts
    // show up immediately and stay accounted for by dedupe on the next upload.
    if (added > 0) await onImported?.();

    reset();
    onOpenChange(false);
  };

  const preview = useMemo(() => rows.slice(0, 8), [rows]);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Bulk import contacts</DialogTitle>
          <DialogDescription className="text-xs">
            Upload a CSV. Columns are auto-matched by header — adjust the mapping below if anything is off.
            Name and email are required. Optionally tag everyone by event, portfolio company, and/or source.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div>
            <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">CSV file</Label>
            <Input
              type="file"
              accept=".csv,text/csv"
              className="h-9 text-xs"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
              }}
            />
          </div>

          {grid && (
            <>
              {/* Column mapping */}
              <div>
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                  Map columns
                </Label>
                <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                  {FIELDS.map((field) => {
                    const unsetRequired = field.required && mapping[field.key] === NO_COLUMN;
                    return (
                      <div key={field.key} className="flex items-center gap-2">
                        <span
                          className={`text-[11px] w-20 shrink-0 ${unsetRequired ? "text-destructive font-medium" : "text-muted-foreground"}`}
                        >
                          {field.label}{field.required ? " *" : ""}
                        </span>
                        <Select
                          value={String(mapping[field.key])}
                          onValueChange={(v) => setFieldColumn(field.key, Number(v))}
                        >
                          <SelectTrigger className="h-8 text-xs flex-1">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={String(NO_COLUMN)}>— Not mapped —</SelectItem>
                            {headers.map((h, i) => (
                              <SelectItem key={i} value={String(i)}>
                                {h.trim() || `Column ${i + 1}`}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    );
                  })}
                </div>
                {missingRequired && (
                  <p className="text-[11px] text-destructive mt-1.5">
                    Map both Name and Email to enable import.
                  </p>
                )}
              </div>

              {rows.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                        Tag as attendees of event
                      </Label>
                      <EventPicker value={eventName} onChange={setEventName} placeholder="Pick an Asana event…" />
                    </div>
                    <div>
                      <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                        Tag with portfolio company
                      </Label>
                      <Input
                        list="bulk-portco-options"
                        value={portcoName}
                        onChange={(e) => setPortcoName(e.target.value)}
                        placeholder="Portfolio company…"
                        className="h-9 text-xs"
                      />
                      <datalist id="bulk-portco-options">
                        {portcoOptions.map((name) => (
                          <option key={name} value={name} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                        Tag with source
                      </Label>
                      <Input
                        value={source}
                        onChange={(e) => setSource(e.target.value)}
                        placeholder='e.g. "RSA 2026", "Apollo"'
                        className="h-9 text-xs"
                      />
                    </div>
                  </div>

                  <label className="flex items-start gap-2 text-xs text-muted-foreground cursor-pointer">
                    <Checkbox
                      checked={enrichOnImport}
                      onCheckedChange={(v) => setEnrichOnImport(v === true)}
                      className="mt-0.5"
                    />
                    <span>
                      Auto-enrich missing fields with Apollo (title, company, phone, location).
                      <span className="text-muted-foreground/70"> On by default — uncheck to skip for large/quota-sensitive imports.</span>
                    </span>
                  </label>

                  <div>
                    <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 block">
                      Preview · {rows.length} valid row{rows.length !== 1 ? "s" : ""}
                      {skipped > 0 && ` · ${skipped} duplicate${skipped !== 1 ? "s" : ""} skipped`}
                    </Label>
                    <ScrollArea className="h-48 border border-border rounded">
                      <table className="w-full text-[11px]">
                        <thead className="bg-muted/40 sticky top-0">
                          <tr className="text-left">
                            <th className="px-2 py-1 font-semibold">Name</th>
                            <th className="px-2 py-1 font-semibold">Email</th>
                            <th className="px-2 py-1 font-semibold">Company</th>
                            <th className="px-2 py-1 font-semibold">Title</th>
                          </tr>
                        </thead>
                        <tbody>
                          {preview.map((r, i) => (
                            <tr key={i} className="border-t border-border">
                              <td className="px-2 py-1">{r.name}</td>
                              <td className="px-2 py-1 text-muted-foreground">{r.email}</td>
                              <td className="px-2 py-1">{r.company}</td>
                              <td className="px-2 py-1 text-muted-foreground">{r.title}</td>
                            </tr>
                          ))}
                          {rows.length > preview.length && (
                            <tr><td colSpan={4} className="px-2 py-1 text-muted-foreground italic">…and {rows.length - preview.length} more</td></tr>
                          )}
                        </tbody>
                      </table>
                    </ScrollArea>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  {missingRequired
                    ? "Map Name and Email above to continue."
                    : skipped > 0
                      ? `All ${skipped} row${skipped !== 1 ? "s" : ""} are already in your contacts.`
                      : "No importable rows — check your column mapping."}
                </p>
              )}
            </>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={rows.length === 0 || busy} onClick={submit}>
            {busy
              ? enrichOnImport ? "Enriching & importing…" : "Importing…"
              : `Import ${rows.length || ""} contact${rows.length === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
