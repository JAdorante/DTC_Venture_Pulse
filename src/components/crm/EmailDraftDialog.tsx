import { useEffect, useState } from "react";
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sparkles, Mail, Copy, Loader2 } from "lucide-react";
import { draftEmail } from "@/utils/anthropic.functions";
import type { Contact } from "@/lib/types";
import { toast } from "sonner";

interface EmailDraftDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contact: Contact | null;
  /** Called when the user opens the draft in their mail client, so the caller can log the interaction. */
  onSent?: (subject: string) => void;
  /** Pre-fill the "what should this accomplish" field (e.g. from a detected signal). */
  initialPurpose?: string;
  /** Pre-fill the details field. */
  initialNotes?: string;
}

const TONES = ["Warm", "Professional", "Brief", "Formal"];

// Sender name/org persist locally so they don't have to be retyped each time.
const SENDER_NAME_KEY = "dtc.email.senderName";
const SENDER_ORG_KEY = "dtc.email.senderOrg";

export function EmailDraftDialog({ open, onOpenChange, contact, onSent, initialPurpose, initialNotes }: EmailDraftDialogProps) {
  const [purpose, setPurpose] = useState("");
  const [tone, setTone] = useState("Warm");
  const [notes, setNotes] = useState("");
  const [senderName, setSenderName] = useState("");
  const [senderOrg, setSenderOrg] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);

  useEffect(() => {
    if (!open) return;
    if (typeof window !== "undefined") {
      setSenderName(window.localStorage.getItem(SENDER_NAME_KEY) || "");
      setSenderOrg(window.localStorage.getItem(SENDER_ORG_KEY) || "");
    }
    if (initialPurpose !== undefined) setPurpose(initialPurpose);
    if (initialNotes !== undefined) setNotes(initialNotes);
  }, [open, initialPurpose, initialNotes]);

  const reset = () => {
    setPurpose("");
    setTone("Warm");
    setNotes("");
    setSubject("");
    setBody("");
    setBusy(false);
    setHasDraft(false);
  };

  const primaryEmail = contact?.email?.split(";")[0]?.trim() || contact?.email || "";

  const generate = async () => {
    if (!contact || !purpose.trim()) {
      toast.error("Add what the email should accomplish first.");
      return;
    }
    setBusy(true);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SENDER_NAME_KEY, senderName.trim());
      window.localStorage.setItem(SENDER_ORG_KEY, senderOrg.trim());
    }
    try {
      const history = (contact.interactions || [])
        .slice(0, 6)
        .map((i) => `${i.date} · ${i.type}: ${i.summary}`);
      const res = await draftEmail({
        data: {
          contactName: contact.name,
          contactTitle: contact.title,
          contactCompany: contact.company,
          contactSector: contact.sector,
          purpose: purpose.trim(),
          tone,
          notes: notes.trim() || undefined,
          history,
          senderName: senderName.trim() || undefined,
          senderOrg: senderOrg.trim() || undefined,
        },
      });
      if (!res.found) {
        toast.error(res.error || "Claude could not draft this email.");
        return;
      }
      setSubject(res.subject || "");
      setBody(res.body || "");
      setHasDraft(true);
    } catch (e) {
      console.error("draftEmail failed", e);
      toast.error("Drafting failed — see console.");
    } finally {
      setBusy(false);
    }
  };

  const openInMail = () => {
    if (!primaryEmail) {
      toast.error("This contact has no email address.");
      return;
    }
    const url = `mailto:${encodeURIComponent(primaryEmail)}?subject=${encodeURIComponent(
      subject,
    )}&body=${encodeURIComponent(body)}`;
    window.location.href = url;
    onSent?.(subject);
    toast.success("Opened in your email client · interaction logged");
    reset();
    onOpenChange(false);
  };

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(`Subject: ${subject}\n\n${body}`);
      toast.success("Copied to clipboard");
    } catch {
      toast.error("Could not copy.");
    }
  };

  if (!contact) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) reset(); onOpenChange(o); }}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            Draft email with Claude
          </DialogTitle>
          <DialogDescription className="text-xs">
            To {contact.name}
            {contact.title ? ` · ${contact.title}` : ""}
            {contact.company ? ` at ${contact.company}` : ""}
            {primaryEmail ? ` · ${primaryEmail}` : " · no email on file"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2 space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
                What should this email accomplish?
              </Label>
              <Input
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Invite to our June portfolio dinner"
                className="h-8 text-sm"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Tone</Label>
              <Select value={tone} onValueChange={setTone}>
                <SelectTrigger className="h-8 text-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TONES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1">
            <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">
              Details to include <span className="font-normal normal-case">(optional — dates, links, specifics)</span>
            </Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Thursday June 19, 6pm at our SF office. RSVP link: …"
              className="h-16 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Your name (sign-off)</Label>
              <Input value={senderName} onChange={(e) => setSenderName(e.target.value)} placeholder="Jordan" className="h-8 text-sm" />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Your firm (optional)</Label>
              <Input value={senderOrg} onChange={(e) => setSenderOrg(e.target.value)} placeholder="DTC" className="h-8 text-sm" />
            </div>
          </div>

          <Button onClick={generate} disabled={busy || !purpose.trim()} className="w-full" variant={hasDraft ? "outline" : "default"}>
            {busy ? (
              <><Loader2 className="h-4 w-4 animate-spin" /> Drafting…</>
            ) : (
              <><Sparkles className="h-4 w-4" /> {hasDraft ? "Regenerate" : "Draft with Claude"}</>
            )}
          </Button>

          {hasDraft && (
            <div className="space-y-3 border-t border-border pt-3">
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Subject</Label>
                <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="h-8 text-sm" />
              </div>
              <div className="space-y-1">
                <Label className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground">Body</Label>
                <Textarea value={body} onChange={(e) => setBody(e.target.value)} className="h-56 text-sm font-mono" />
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          {hasDraft && (
            <Button variant="outline" onClick={copyAll}><Copy className="h-4 w-4" /> Copy</Button>
          )}
          <Button onClick={openInMail} disabled={!hasDraft || !primaryEmail}>
            <Mail className="h-4 w-4" /> Open in email
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
