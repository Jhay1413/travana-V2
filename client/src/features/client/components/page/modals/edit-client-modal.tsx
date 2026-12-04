import type { ClientEditForm } from "@/features/client/components/hooks/use-client-edit-form";
import { CLIENT_TITLES, ClientFormDialog, ClientFormField, ClientSelectField } from "./client-form-dialog";

interface FieldDef {
  key: keyof ClientEditForm;
  label: string;
  type?: string;
  span?: 2;
}

const FIELDS: FieldDef[] = [
  { key: "firstName", label: "First name" },
  { key: "surename", label: "Surname" },
  { key: "phoneNumber", label: "Phone", type: "tel" },
  { key: "email", label: "Email", type: "email" },
  { key: "DOB", label: "Date of birth", type: "date" },
  { key: "houseNumber", label: "House number / name" },
  { key: "street", label: "Street", span: 2 },
  { key: "city", label: "Town / city" },
  { key: "post_code", label: "Postcode" },
  { key: "country", label: "Country" },
];

interface EditClientModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  form: ClientEditForm;
  setForm: (form: ClientEditForm) => void;
  onSave: () => void;
  isPending: boolean;
  /** Inline error for the phone field (only set when the number was changed). */
  phoneError?: string | null;
}

/**
 * Edit details. Only profile fields are ever sent; the server rejects portal
 * PIN, status, merge/split links and VIP fields, and the shared edit hook never
 * includes them.
 */
export function EditClientModal({ open, onOpenChange, form, setForm, onSave, isPending, phoneError }: EditClientModalProps) {
  const canSave = !!form.firstName.trim() && !!form.surename.trim() && !!form.phoneNumber.trim() && !phoneError;

  return (
    <ClientFormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Edit client details"
      description="These show on quotes, the portal and in the Inbox."
      submitLabel="Save changes"
      canSave={canSave}
      isPending={isPending}
      onSubmit={onSave}
      data-testid="dialog-edit-client"
      submitTestId="button-save-client"
    >
      <ClientSelectField
        id="edit-client-title"
        label="Title"
        value={form.title}
        onChange={(v) => setForm({ ...form, title: v })}
        options={CLIENT_TITLES}
        placeholder="Select title"
        testId="select-title"
      />
      <span aria-hidden />
      {FIELDS.map((f) => (
        <ClientFormField
          key={f.key}
          id={`edit-client-${f.key}`}
          label={f.label}
          type={f.type}
          span={f.span}
          value={form[f.key]}
          onChange={(v) => setForm({ ...form, [f.key]: v })}
          testId={`input-edit-${f.key}`}
          isPhone={f.key === "phoneNumber"}
          phoneError={phoneError}
          phoneErrorTestId="error-edit-phone"
        />
      ))}
    </ClientFormDialog>
  );
}
