import type { Contact } from "@/lib/types";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Checkbox } from "@/components/ui/checkbox";
import { TemperatureBadge } from "./TemperatureBadge";
import { ContactAvatar } from "./ContactAvatar";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { useSelection } from "@/lib/selection-context";

interface ContactTableProps {
  contacts: Contact[];
  onSelect: (contact: Contact) => void;
}

export function ContactTable({ contacts, onSelect }: ContactTableProps) {
  const { selectedIds, toggleId, toggleAll, allFilteredContacts } = useSelection();
  const allSelected = contacts.length > 0 && selectedIds.size === allFilteredContacts.length;

  return (
    <div className="rounded-lg border border-border bg-card">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-10">
              <Checkbox
                checked={allSelected}
                onCheckedChange={() => toggleAll()}
                aria-label="Select all"
              />
            </TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Contact</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Title</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Company</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Sector</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Area of Interest</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Contact Prime</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Status</TableHead>
            <TableHead className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Follow-up</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {contacts.map((contact) => {
            const hasOpenFollowUps = contact.interactions.some(
              (i) => i.isFollowUp && !i.followUpComplete
            );
            const allComplete = contact.interactions.some((i) => i.isFollowUp) && !hasOpenFollowUps;
            const isSelected = selectedIds.has(contact.id);

            return (
              <TableRow
                key={contact.id}
                className="cursor-pointer"
                data-state={isSelected ? "selected" : undefined}
              >
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => toggleId(contact.id)}
                    aria-label={`Select ${contact.name}`}
                  />
                </TableCell>
                <TableCell onClick={() => onSelect(contact)}>
                  <div className="flex items-center gap-2">
                    <ContactAvatar contact={contact} size="sm" />
                    <span className="text-sm font-medium text-foreground">{contact.name}</span>
                  </div>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground" onClick={() => onSelect(contact)}>{contact.title}</TableCell>
                <TableCell className="text-sm text-muted-foreground" onClick={() => onSelect(contact)}>{contact.company}</TableCell>
                <TableCell className="text-sm text-muted-foreground" onClick={() => onSelect(contact)}>{contact.sector}</TableCell>
                <TableCell className="text-sm text-muted-foreground" onClick={() => onSelect(contact)}>{contact.areasOfInterest.join(", ")}</TableCell>
                <TableCell className="text-sm text-muted-foreground" onClick={() => onSelect(contact)}>{contact.prime}</TableCell>
                <TableCell onClick={() => onSelect(contact)}>
                  <TemperatureBadge temperature={contact.temperature} />
                </TableCell>
                <TableCell onClick={() => onSelect(contact)}>
                  {hasOpenFollowUps && (
                    <div className="flex items-center gap-1 text-red-500">
                      <AlertCircle className="h-3.5 w-3.5" />
                      <span className="text-xs font-medium">Pending</span>
                    </div>
                  )}
                  {allComplete && (
                    <div className="flex items-center gap-1 text-emerald-600">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span className="text-xs font-medium">Done</span>
                    </div>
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
