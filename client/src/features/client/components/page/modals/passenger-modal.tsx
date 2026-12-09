import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { downscalePassportPhoto } from "@/lib/passport-image";
import { requestErrorMessage } from "@/lib/request-error";
import { clientPassengerApi } from "@/features/client/api/client-passenger.api";
import { PASSPORT_SCANNED_MESSAGE, applyPassportRead } from "@/features/client/lib/passport-scan";
import type { ClientPassenger } from "@/features/client/api/client-passenger.api";
import { useClientPassengerMutations } from "@/features/client/api/use-client-passengers";
import {
  PASSENGER_SEXES,
  PASSENGER_TITLES,
  draftFromPassenger,
  draftToInput,
  passengerDraftErrors,
  passengerFullName,
  passengerSexLabel,
  passengerSaveBlockedReason,
  passportExpiryDeadlineLabel,
  type PassengerDraft,
} from "@/features/client/lib/client-passengers";

function serverMessage(err: unknown): string | null {
  const message = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  return typeof message === "string" && message ? message : null;
}

const ERROR_CLASS = "text-[12px] text-destructive";

/** Radix Select items cannot have an empty value, so "not stated" uses a placeholder value. */
const NOT_STATED = "none";

interface PassengerModalProps {
  clientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** null = adding a new passenger. */
  passenger: ClientPassenger | null;
  /** Earliest future travel date (YYYY-MM-DD); the passport must be valid for more than 6 months after it (or after today when null). */
  nextDeparture?: string | null;
}

/**
 * Add / edit a passenger. For the lead only the passport fields are editable -
 * name and date of birth come from the client's own details.
 */
export function PassengerModal({ clientId, open, onOpenChange, passenger, nextDeparture = null }: PassengerModalProps) {
  const { toast } = useToast();
  const { saveLead, create, update, remove } = useClientPassengerMutations(clientId);
  const [draft, setDraft] = useState<PassengerDraft>(() => draftFromPassenger(passenger));
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isLead = !!passenger?.isLead;
  const isEdit = !!passenger && !isLead;
  const [scanning, setScanning] = useState(false);
  const scanInput = useRef<HTMLInputElement>(null);
  const pending = saveLead.isPending || create.isPending || update.isPending || remove.isPending || scanning;
  // Add and edit (lead passport included) need all six fields and a valid passport; the server enforces the same rules.
  const errors = passengerDraftErrors(draft, { nextDeparture, isLead });
  const blockedReason = passengerSaveBlockedReason(errors);
  const canSave = blockedReason === null;
  const deadline = passportExpiryDeadlineLabel(nextDeparture);

  useEffect(() => {
    if (open) {
      setDraft(draftFromPassenger(passenger));
      setConfirmDelete(false);
    }
  }, [open, passenger]);

  const set = (patch: Partial<PassengerDraft>) => setDraft((d) => ({ ...d, ...patch }));
  const done = (title: string) => {
    toast({ title });
    onOpenChange(false);
  };
  const failed = (title: string) => toast({ title, variant: "destructive" });

  const save = async () => {
    if (!canSave) return;
    const input = draftToInput(draft);
    try {
      if (isLead) {
        await saveLead.mutateAsync({
          passportNumber: input.passportNumber,
          passportExpiry: input.passportExpiry,
          passportNonUk: input.passportNonUk,
          nationality: input.nationality,
          sex: input.sex,
          passportIssueDate: input.passportIssueDate,
        });
        done("Passport details saved");
      } else if (passenger?.id) {
        await update.mutateAsync({ passengerId: passenger.id, input });
        done("Passenger updated");
      } else {
        await create.mutateAsync(input);
        done("Passenger added");
      }
    } catch (err) {
      failed(serverMessage(err) ?? "Failed to save passenger");
    }
  };

  // Reads a passport photo and fills only the empty fields. Nothing is saved until staff press Save.
  const scan = async (file: File) => {
    setScanning(true);
    try {
      const photo = await downscalePassportPhoto(file);
      const read = await clientPassengerApi.readPassport(clientId, photo);
      setDraft((d) => applyPassportRead(d, read, { isLead }));
      toast({ title: PASSPORT_SCANNED_MESSAGE });
    } catch (err) {
      toast({ title: "Couldn't read that passport", description: requestErrorMessage(err, "Try a clearer photo, or type the details in."), variant: "destructive" });
    } finally {
      setScanning(false);
    }
  };

  const doDelete = async () => {
    if (!passenger?.id) return;
    try {
      await remove.mutateAsync(passenger.id);
      setConfirmDelete(false);
      done("Passenger deleted");
    } catch {
      setConfirmDelete(false);
      failed("Failed to delete passenger");
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] max-w-[520px] overflow-y-auto rounded-2xl" data-testid="dialog-passenger">
          <DialogHeader>
            <DialogTitle>{isLead ? "Lead passenger passport" : isEdit ? "Edit passenger" : "Add passenger"}</DialogTitle>
            <DialogDescription>
              {isLead
                ? "Name and date of birth come from the client's details."
                : isEdit
                  ? `Details for ${passengerFullName(passenger)}.`
                  : "Saved on the client so you can reuse them on quotes."}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
            noValidate
            className="grid gap-4"
          >
            <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">
              {!isLead && (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor="passenger-title">Title</Label>
                    <Select value={draft.title || undefined} onValueChange={(v) => set({ title: v })}>
                      <SelectTrigger id="passenger-title" data-testid="select-passenger-title">
                        <SelectValue placeholder="Select title" />
                      </SelectTrigger>
                      <SelectContent>
                        {PASSENGER_TITLES.map((t) => (
                          <SelectItem key={t} value={t}>
                            {t}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <span aria-hidden />
                  <div className="grid gap-1.5">
                    <Label htmlFor="passenger-first-name">First name</Label>
                    <Input id="passenger-first-name" value={draft.firstName} onChange={(e) => set({ firstName: e.target.value })} data-testid="input-passenger-first-name" />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="passenger-surname">Surname</Label>
                    <Input id="passenger-surname" value={draft.surname} onChange={(e) => set({ surname: e.target.value })} data-testid="input-passenger-surname" />
                  </div>
                  <div className="col-span-2 grid gap-1.5">
                    <Label htmlFor="passenger-dob">Date of birth</Label>
                    <Input id="passenger-dob" type="date" value={draft.dateOfBirth} onChange={(e) => set({ dateOfBirth: e.target.value })} data-testid="input-passenger-dob" />
                  </div>
                </>
              )}
              <div className="grid gap-1.5">
                <Label htmlFor="passenger-passport-number">Passport number</Label>
                <Input
                  id="passenger-passport-number"
                  maxLength={20}
                  value={draft.passportNumber}
                  onChange={(e) => set({ passportNumber: e.target.value })}
                  data-testid="input-passenger-passport-number"
                />
                <label className="flex items-center gap-2 text-[12px] text-muted-foreground" htmlFor="passenger-non-uk">
                  <input
                    id="passenger-non-uk"
                    type="checkbox"
                    checked={draft.passportNonUk}
                    onChange={(e) => set({ passportNonUk: e.target.checked })}
                    data-testid="checkbox-passenger-non-uk"
                  />
                  Non-UK passport
                </label>
                {draft.passportNumber.trim() && errors.passportNumber && (
                  <p className={ERROR_CLASS} data-testid="passenger-passport-number-error">
                    {errors.passportNumber}
                  </p>
                )}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="passenger-passport-expiry">Passport expiry</Label>
                <Input
                  id="passenger-passport-expiry"
                  type="date"
                  value={draft.passportExpiry}
                  onChange={(e) => set({ passportExpiry: e.target.value })}
                  data-testid="input-passenger-passport-expiry"
                />
                {draft.passportExpiry && errors.passportExpiry ? (
                  <p className={ERROR_CLASS} data-testid="passenger-passport-expiry-error">
                    {errors.passportExpiry}
                  </p>
                ) : (
                  <p className="text-[12px] text-muted-foreground" data-testid="passenger-passport-expiry-hint">
                    Must expire after {deadline} (6 months past travel)
                  </p>
                )}
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="passenger-nationality">Nationality</Label>
                <Input
                  id="passenger-nationality"
                  maxLength={100}
                  value={draft.nationality}
                  onChange={(e) => set({ nationality: e.target.value })}
                  data-testid="input-passenger-nationality"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="passenger-sex">Sex</Label>
                <Select value={draft.sex || NOT_STATED} onValueChange={(v) => set({ sex: v === NOT_STATED ? "" : v })}>
                  <SelectTrigger id="passenger-sex" data-testid="select-passenger-sex">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NOT_STATED}>Not stated</SelectItem>
                    {PASSENGER_SEXES.map((s) => (
                      <SelectItem key={s} value={s}>
                        {passengerSexLabel(s)} ({s})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="col-span-2 grid gap-1.5">
                <Label htmlFor="passenger-passport-issue">Passport issue date</Label>
                <Input
                  id="passenger-passport-issue"
                  type="date"
                  value={draft.passportIssueDate}
                  onChange={(e) => set({ passportIssueDate: e.target.value })}
                  data-testid="input-passenger-passport-issue"
                />
              </div>
            </div>
            {blockedReason && (
              <p className={ERROR_CLASS} data-testid="passenger-save-blocked-reason">
                {blockedReason}
              </p>
            )}
            <DialogFooter className="gap-2 sm:justify-between">
              <div>
                {isEdit && (
                  <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" disabled={pending} onClick={() => setConfirmDelete(true)} data-testid="button-delete-passenger">
                    Delete
                  </Button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  ref={scanInput}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  data-testid="input-scan-passport"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (file) void scan(file);
                  }}
                />
                <Button type="button" variant="outline" disabled={pending} onClick={() => scanInput.current?.click()} data-testid="button-scan-passport">
                  {scanning && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {scanning ? "Reading…" : "Scan passport"}
                </Button>
                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={!canSave || pending} data-testid="button-save-passenger">
                  {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this passenger?</AlertDialogTitle>
            <AlertDialogDescription>They will be removed from this client's saved passengers.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void doDelete()} data-testid="button-confirm-delete-passenger">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
