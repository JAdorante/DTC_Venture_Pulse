import { createServerFn } from "@tanstack/react-start";
import { buildContacts, buildTargets, buildPortfolioCompanies, buildAppEvents, addContactRow, appendSheetRow, ensureTab, fetchSheetTab, updateSheetCell, TAB_NAMES, APP_EVENT_HEADERS } from "./sheets.server";
import { sampleContacts, sampleTargets, samplePortfolioCompanies } from "@/lib/sample-data";
import type { AsanaEvent } from "@/lib/types";

export const fetchContacts = createServerFn({ method: "GET" }).handler(
  async () => {
    try {
      return await buildContacts();
    } catch (error) {
      console.error("Failed to fetch contacts from Google Sheets:", error);
      return sampleContacts;
    }
  }
);

export const fetchTargets = createServerFn({ method: "GET" }).handler(
  async () => {
    try {
      return await buildTargets();
    } catch (error) {
      console.error("Failed to fetch targets from Google Sheets:", error);
      return sampleTargets;
    }
  }
);

export const fetchPortfolioCompanies = createServerFn({ method: "GET" }).handler(
  async () => {
    try {
      return await buildPortfolioCompanies();
    } catch (error) {
      console.error("Failed to fetch portfolio companies from Google Sheets:", error);
      return samplePortfolioCompanies;
    }
  }
);

// App-added events (stored in the Sheet's "App Events" tab — never written to Asana).
export const fetchAppEvents = createServerFn({ method: "GET" }).handler(
  async (): Promise<AsanaEvent[]> => {
    try {
      return await buildAppEvents();
    } catch (error) {
      console.error("Failed to fetch app events from Google Sheets:", error);
      return [];
    }
  }
);

export const addAppEvent = createServerFn({ method: "POST" })
  .inputValidator((data: {
    name: string;
    date: string;
    status?: string;
    type?: string;
    lead?: string;
    format?: string;
    role?: string;
    sectors?: string[];
    portcos?: string[];
  }) => data)
  .handler(async ({ data }) => {
    await ensureTab(TAB_NAMES.appEvents, APP_EVENT_HEADERS);
    // Column order must match APP_EVENT_HEADERS:
    // Name, Date, Status, Type, Lead, Format, Role, Sectors, PortCos
    await appendSheetRow(TAB_NAMES.appEvents, [
      data.name,
      data.date,
      data.status || "",
      data.type || "",
      data.lead || "",
      data.format || "",
      data.role || "",
      (data.sectors || []).join(", "),
      (data.portcos || []).join(", "),
    ]);
    return { success: true };
  });

// ── Write-back functions ─────────────────────────────────────

export const addNote = createServerFn({ method: "POST" })
  .inputValidator((data: { contactEmail: string; noteContent: string; requiresFollowUp: boolean }) => data)
  .handler(async ({ data }) => {
    const now = new Date().toISOString().split("T")[0];
    await appendSheetRow(TAB_NAMES.interactions, [
      data.contactEmail,
      now,
      data.noteContent,
      data.requiresFollowUp ? "TRUE" : "FALSE",
      "FALSE",
    ]);
    return { success: true };
  });

export const addEvent = createServerFn({ method: "POST" })
  .inputValidator((data: { contactEmail: string; eventName: string; type: string }) => data)
  .handler(async ({ data }) => {
    const now = new Date().toISOString().split("T")[0];
    await appendSheetRow(TAB_NAMES.events, [
      data.contactEmail,
      data.eventName,
      now,
      data.type,
    ]);
    return { success: true };
  });

export const addPortcoIntro = createServerFn({ method: "POST" })
  .inputValidator((data: { contactEmail: string; portcoName: string }) => data)
  .handler(async ({ data }) => {
    const now = new Date().toISOString().split("T")[0];
    await appendSheetRow(TAB_NAMES.portcoIntros, [
      data.contactEmail,
      data.portcoName,
      now,
    ]);
    return { success: true };
  });

export const addContact = createServerFn({ method: "POST" })
  .inputValidator((data: {
    name: string;
    role: string;
    company: string;
    email: string;
    phone: string;
    location: string;
    prime: string;
    sector: string;
    temperature: string;
  }) => data)
  .handler(async ({ data }) => {
    await addContactRow(data);
    return { success: true };
  });

export const addTarget = createServerFn({ method: "POST" })
  .inputValidator((data: {
    firstName: string;
    lastName: string;
    company: string;
    role: string;
    linkedin: string;
    email: string;
    location: string;
    sector: string;
    stage: string;
    source: string;
    researchPurpose: string;
  }) => data)
  .handler(async ({ data }) => {
    const now = new Date().toISOString().split("T")[0];
    await appendSheetRow(TAB_NAMES.targets, [
      data.firstName,
      data.lastName,
      data.company,
      data.role,
      data.linkedin,
      data.email,
      data.location,
      data.sector,
      data.stage,
      data.source,
      data.researchPurpose,
      now,
      "",
    ]);
    return { success: true };
  });

export const resolveFollowUp = createServerFn({ method: "POST" })
  .inputValidator((data: { contactEmail: string; noteContent: string; resolved: boolean }) => data)
  .handler(async ({ data }) => {
    const rows = await fetchSheetTab(TAB_NAMES.interactions);
    if (rows.length < 2) return { success: false };

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const emailIdx = headers.indexOf("contact email");
    const noteIdx = headers.indexOf("note content");
    const resolvedIdx = headers.indexOf("follow up resolved");

    if (emailIdx === -1 || noteIdx === -1 || resolvedIdx === -1) {
      throw new Error("Could not find required columns in Notes tab");
    }

    // Find matching row (skip header, so data row 1 = sheet row 2)
    const emailLower = data.contactEmail.toLowerCase();
    for (let i = 1; i < rows.length; i++) {
      const rowEmail = (rows[i][emailIdx] || "").trim().toLowerCase();
      const rowNote = (rows[i][noteIdx] || "").trim();
      if (rowEmail === emailLower && rowNote === data.noteContent.trim()) {
        const colLetter = String.fromCharCode(65 + resolvedIdx); // A=0, B=1, ...
        const cellRange = `${colLetter}${i + 1}`;
        await updateSheetCell(TAB_NAMES.interactions, cellRange, data.resolved ? "TRUE" : "FALSE");
        return { success: true };
      }
    }
    return { success: false };
  });

// Update fields on an existing contact row (matched by email). Used to persist
// Apollo enrichment back to the sheet. Only the provided fields are written, and
// only those that have a matching column in the Contacts tab. Email is the match
// key and is never changed here (it identifies the row across the other tabs).
export const updateContact = createServerFn({ method: "POST" })
  .inputValidator((data: {
    email: string;
    title?: string;
    company?: string;
    phone?: string;
    location?: string;
  }) => data)
  .handler(async ({ data }) => {
    const rows = await fetchSheetTab(TAB_NAMES.contacts);
    if (rows.length < 2) return { success: false, updated: 0 };

    const headers = rows[0].map((h) => h.trim().toLowerCase());
    const emailIdx = headers.indexOf("email");
    if (emailIdx === -1) throw new Error("Could not find Email column in Contacts tab");

    // Map our field names to the actual Contacts sheet column headers.
    const FIELD_HEADERS: Record<string, string> = {
      title: "role",
      company: "company",
      phone: "phone number",
      location: "location",
    };

    const target = data.email.trim().toLowerCase();
    for (let i = 1; i < rows.length; i++) {
      if ((rows[i][emailIdx] || "").trim().toLowerCase() !== target) continue;

      let updated = 0;
      for (const [field, header] of Object.entries(FIELD_HEADERS)) {
        const value = (data as Record<string, string | undefined>)[field];
        if (value === undefined) continue;
        const colIdx = headers.indexOf(header);
        if (colIdx === -1) continue;
        const colLetter = String.fromCharCode(65 + colIdx); // Contacts is A–L, single letter
        await updateSheetCell(TAB_NAMES.contacts, `${colLetter}${i + 1}`, value);
        updated++;
      }
      return { success: true, updated };
    }
    return { success: false, updated: 0 };
  });
