import { useState, useMemo, useEffect } from "react";
import type { Contact, ContactFilters as Filters } from "@/lib/types";
import { ContactCard } from "./ContactCard";
import { ContactTable } from "./ContactTable";
import { ContactDetail } from "./ContactDetail";
import { Button } from "@/components/ui/button";
import { LayoutGrid, List } from "lucide-react";
import { useSelection } from "@/lib/selection-context";

interface ContactListProps {
  contacts: Contact[];
  filters: Filters;
}

export function ContactList({ contacts, filters }: ContactListProps) {
  const [view, setView] = useState<"cards" | "table">("cards");
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [localContacts, setLocalContacts] = useState(contacts);
  const { setFilteredContacts, clearSelection, setOnBulkUpdate } = useSelection();

  const filtered = useMemo(() => {
    return localContacts.filter((c) => {
      if (filters.search) {
        const q = filters.search.toLowerCase();
        if (
          !c.name.toLowerCase().includes(q) &&
          !c.company.toLowerCase().includes(q) &&
          !c.email.toLowerCase().includes(q)
        )
          return false;
      }
      if (filters.sector !== "all" && c.sector !== filters.sector) return false;
      if (filters.temperature !== "all" && c.temperature !== filters.temperature) return false;
      if (filters.prime !== "all" && c.prime !== filters.prime) return false;
      if (filters.areaOfInterest !== "all" && !c.areasOfInterest.includes(filters.areaOfInterest)) return false;
      if (filters.followUpOnly && !c.followUpPending) return false;
      return true;
    });
  }, [localContacts, filters]);

  useEffect(() => {
    setFilteredContacts(filtered);
  }, [filtered, setFilteredContacts]);

  useEffect(() => {
    setOnBulkUpdate((updatedContacts: Contact[]) => {
      setLocalContacts((prev) => {
        const map = new Map(updatedContacts.map((c) => [c.id, c]));
        return prev.map((c) => map.get(c.id) || c);
      });
    });
    return () => setOnBulkUpdate(undefined);
  }, [setOnBulkUpdate]);

  const handleSelect = (contact: Contact) => {
    setSelectedContact(contact);
    setDetailOpen(true);
  };

  const handleContactUpdate = (updated: Contact) => {
    setLocalContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    setSelectedContact(updated);
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground">
          <span className="font-semibold text-foreground">{filtered.length}</span> contacts
        </p>
        <div className="flex items-center gap-1">
          <Button
            variant={view === "cards" ? "default" : "ghost"}
            size="icon"
            className="h-8 w-8"
            onClick={() => { setView("cards"); clearSelection(); }}
          >
            <LayoutGrid className="h-4 w-4" />
          </Button>
          <Button
            variant={view === "table" ? "default" : "ghost"}
            size="icon"
            className="h-8 w-8"
            onClick={() => setView("table")}
          >
            <List className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {view === "cards" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((contact) => (
            <ContactCard key={contact.id} contact={contact} onClick={() => handleSelect(contact)} />
          ))}
        </div>
      ) : (
        <ContactTable contacts={filtered} onSelect={handleSelect} />
      )}

      <ContactDetail
        contact={selectedContact}
        open={detailOpen}
        onOpenChange={setDetailOpen}
        onContactUpdate={handleContactUpdate}
      />
    </div>
  );
}
