import type { ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { PHONE_INPUT_MAX_LENGTH } from "@shared/phone";
import { PASSENGER_TITLES } from "@/features/client/lib/client-passengers";

/**
 * The one dialog shell + field controls for the Edit client and New client forms,
 * so the two share layout, spacing, labels and footer and cannot drift apart.
 */

interface ClientFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  submitLabel: string;
  canSave: boolean;
  isPending: boolean;
  onSubmit: () => void;
  "data-testid": string;
  submitTestId: string;
  children: ReactNode;
}

export function ClientFormDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel,
  canSave,
  isPending,
  onSubmit,
  "data-testid": testId,
  submitTestId,
  children,
}: ClientFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[600px] overflow-y-auto rounded-2xl" data-testid={testId}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (canSave) onSubmit();
          }}
          noValidate
          className="grid gap-4"
        >
          <div className="grid grid-cols-2 gap-x-4 gap-y-3.5">{children}</div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave || isPending} data-testid={submitTestId}>
              {isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface ClientFormFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  testId: string;
  type?: string;
  span?: 2;
  isPhone?: boolean;
  /** Inline error under the phone field. */
  phoneError?: string | null;
  phoneErrorTestId?: string;
}

/** Label + text input, styled exactly like the edit form's fields. */
export function ClientFormField({ id, label, value, onChange, testId, type, span, isPhone, phoneError, phoneErrorTestId }: ClientFormFieldProps) {
  return (
    <div className={span === 2 ? "col-span-2 grid gap-1.5" : "grid gap-1.5"}>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={isPhone ? PHONE_INPUT_MAX_LENGTH : undefined}
        aria-invalid={isPhone ? !!phoneError : undefined}
        data-testid={testId}
      />
      {isPhone && phoneError && (
        <p className="text-xs text-destructive" data-testid={phoneErrorTestId}>
          {phoneError}
        </p>
      )}
    </div>
  );
}

interface ClientSelectFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: ReadonlyArray<string>;
  placeholder: string;
  testId: string;
}

/** Label + select, styled like the edit form's Title select. */
export function ClientSelectField({ id, label, value, onChange, options, placeholder, testId }: ClientSelectFieldProps) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value || undefined} onValueChange={onChange}>
        <SelectTrigger id={id} data-testid={testId}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={o}>
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export const CLIENT_TITLES = PASSENGER_TITLES;
