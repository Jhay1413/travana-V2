import { useEffect } from "react";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { startPointerEventsWatchdog } from "@/components/shared/form-drawer";
import { getClientPhoneError } from "@/features/client/lib/client-phone";
import type { ClientCreateForm } from "@/features/client/components/hooks/use-client-create-form";
import { CLIENT_TITLES, ClientFormDialog, ClientFormField, ClientSelectField } from "./client-form-dialog";

const CLIENT_TYPES = ["Time Waster", "New Client", "Repeat Client", "VIP Client", "Family Member", "Banned"] as const;

interface AddClientModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: ClientCreateForm;
  setForm: (updater: (prev: ClientCreateForm) => ClientCreateForm) => void;
  postcodeSearch: string;
  setPostcodeSearch: (value: string) => void;
  postcodeLoading: boolean;
  postcodeError: string;
  onLookupPostcode: () => void;
  onSubmit: () => void;
  isPending: boolean;
}

/** New client. Same dialog, layout and controls as the edit form (see client-form-dialog.tsx). */
export function AddClientModal({
  open,
  onOpenChange,
  form,
  setForm,
  postcodeSearch,
  setPostcodeSearch,
  postcodeLoading,
  postcodeError,
  onLookupPostcode,
  onSubmit,
  isPending,
}: AddClientModalProps) {
  // Opened from a dropdown menu: guard against body pointer-events staying locked after close.
  useEffect(() => {
    startPointerEventsWatchdog();
  }, []);

  const phoneError = getClientPhoneError(form.phone);
  const canSave = !!form.firstName && !!form.lastName && !!form.phone && !phoneError;
  const set = (key: keyof ClientCreateForm) => (value: string) => setForm((f) => ({ ...f, [key]: value }));

  return (
    <ClientFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="New client"
      description="Add a new client's contact and address details."
      submitLabel="Create client"
      canSave={canSave}
      isPending={isPending}
      onSubmit={onSubmit}
      data-testid="dialog-new-client"
      submitTestId="button-save-client"
    >
      <ClientSelectField
        id="new-client-clientType"
        label="Client type"
        value={form.clientType}
        onChange={set("clientType")}
        options={CLIENT_TYPES}
        placeholder="Select client type"
        testId="select-client-type"
      />
      <ClientSelectField
        id="new-client-title"
        label="Title"
        value={form.title}
        onChange={set("title")}
        options={CLIENT_TITLES}
        placeholder="Select title"
        testId="select-title"
      />
      <ClientFormField id="new-client-firstName" label="First name" value={form.firstName} onChange={set("firstName")} testId="input-first-name" />
      <ClientFormField id="new-client-lastName" label="Surname" value={form.lastName} onChange={set("lastName")} testId="input-last-name" />
      <ClientFormField
        id="new-client-phone"
        label="Phone"
        type="tel"
        value={form.phone}
        onChange={set("phone")}
        testId="input-phone"
        isPhone
        phoneError={phoneError}
        phoneErrorTestId="error-phone"
      />
      <ClientFormField id="new-client-email" label="Email" type="email" value={form.email} onChange={set("email")} testId="input-email" />
      <ClientFormField id="new-client-dob" label="Date of birth" type="date" value={form.dob} onChange={set("dob")} testId="input-dob" />
      <div className="col-span-2 grid gap-1.5">
        <Label htmlFor="new-client-postcodeSearch">Postcode search</Label>
        <div className="flex gap-2">
          <Input
            id="new-client-postcodeSearch"
            value={postcodeSearch}
            onChange={(e) => setPostcodeSearch(e.target.value.toUpperCase())}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), onLookupPostcode())}
            placeholder="Enter postcode (e.g. SW1A 1AA)"
            className="flex-1"
            data-testid="input-postcode-search"
          />
          <Button
            type="button"
            variant="outline"
            onClick={onLookupPostcode}
            disabled={postcodeLoading || !postcodeSearch.trim()}
            data-testid="button-lookup-postcode"
          >
            {postcodeLoading ? (
              <span className="flex items-center gap-2">
                <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
                Looking up...
              </span>
            ) : (
              <>
                <Search className="mr-2 h-4 w-4" />
                Find
              </>
            )}
          </Button>
        </div>
        {postcodeError && (
          <p className={`text-xs ${postcodeError.includes("found!") ? "text-green-600" : "text-destructive"}`}>{postcodeError}</p>
        )}
      </div>
      <ClientFormField id="new-client-houseNumber" label="House number / name" value={form.houseNumber} onChange={set("houseNumber")} testId="input-house-number" />
      <ClientFormField id="new-client-street" label="Street" value={form.street} onChange={set("street")} testId="input-street" />
      <ClientFormField id="new-client-city" label="Town / city" value={form.city} onChange={set("city")} testId="input-city" />
      <ClientFormField id="new-client-postcode" label="Postcode" value={form.postcode} onChange={set("postcode")} testId="input-postcode" />
      <ClientFormField id="new-client-country" label="Country" value={form.country} onChange={set("country")} testId="input-country" />
    </ClientFormDialog>
  );
}
