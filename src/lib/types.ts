export type Temperature = "Hot" | "Warm" | "Cold";

export type InteractionType = "call" | "email" | "meeting" | "intro" | "event" | "note" | "follow-up";

export interface Interaction {
  id: string;
  date: string;
  type: InteractionType;
  summary: string;
  isFollowUp?: boolean;
  followUpComplete?: boolean;
}

export interface Contact {
  id: string;
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  address: string;
  prime: string;
  sector: string;
  areasOfInterest: string[];
  temperature: Temperature;
  portCoIntros: string[];
  eventsAttended: string[];
  eventsInvited: string[];
  interactions: Interaction[];
  lastContact?: string;
  followUpPending?: boolean;
  location?: string;
  linkedinUrl?: string;
  apolloEnriched?: boolean;
  apolloEnrichedDate?: string;
}

export interface ContactFilters {
  search: string;
  sector: string;
  temperature: string;
  prime: string;
  areaOfInterest: string;
  followUpOnly: boolean;
}

export type PipelineStage = "Prospecting" | "Researching" | "Outreach Sent" | "Ready to Promote";

export interface OutreachAttempt {
  id: string;
  date: string;
  method: string;
  summary: string;
}

export interface TargetLead {
  id: string;
  name: string;
  title: string;
  company: string;
  linkedinUrl: string;
  email: string;
  phone: string;
  location: string;
  sector: string;
  stage: PipelineStage;
  originSource: string;
  outreach: OutreachAttempt[];
  notes: string;
}

export interface TargetingFilters {
  search: string;
  stage: string;
  sector: string;
  city: string;
  origin: string;
}

export interface PortfolioEmployee {
  id: string;
  name: string;
  title: string;
  email: string;
  linkedinUrl: string;
}

export interface PortfolioEvent {
  id: string;
  date: string;
  name: string;
  type: "conference" | "dinner" | "webinar" | "meeting";
  status?: "completed" | "planned";
  eventRole?: "hosted" | "sponsored";
}

export interface PortfolioIntro {
  id: string;
  date: string;
  targetName: string;
  targetCompany: string;
  introducedBy: string;
  outcome: string;
}

export type PortfolioDomain = "Security" | "AI" | "Data" | "Cloud" | "Logistics" | "Supply Chain" | "Silicon";

export const portfolioDomains: PortfolioDomain[] = ["Security", "AI", "Data", "Cloud", "Logistics", "Supply Chain", "Silicon"];

export interface PortfolioCompany {
  id: string;
  name: string;
  sector: string;
  domain: PortfolioDomain;
  website: string;
  linkedinUrl: string;
  location: string;
  description: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  employees: PortfolioEmployee[];
  events: PortfolioEvent[];
  introductions: PortfolioIntro[];
  asanaFields?: Record<string, string>;
}

export interface PortfolioFilters {
  search: string;
  sector: string;
  domain: string;
  city: string;
  dtcPriority: string;
}

// Asana-sourced event surfaced across Network/PortCo/Events views.
export type EventFormat = "in-person" | "virtual" | "hybrid";
export type EventLead =
  | "DTC"
  | "PortCo"
  | "Partner"
  | "External"
  | "Other";

export interface AsanaEvent {
  gid: string;
  name: string;
  date: string; // YYYY-MM-DD
  status: "completed" | "planned";
  portcos: string[];
  role?: "hosted" | "sponsored";
  type: "conference" | "dinner" | "webinar" | "meeting";
  /** Who is leading the event (from Asana "Event Lead" field). */
  lead?: string;
  /** In-person / virtual / hybrid (from Asana). */
  format?: EventFormat;
  /** Sectors (Asana "Industry" multi-select). E.g. ["AI", "Security"]. */
  sectors: string[];
}
