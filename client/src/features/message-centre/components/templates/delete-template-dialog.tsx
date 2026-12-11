import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { BTN_DANGER, BTN_SECONDARY_SMALL, ERROR_TEXT } from "../classes";

interface DeleteTemplateDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  /** The server's reason, for example the list of places the template is used. */
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

/** "Delete this template?" Stays open when the server refuses so the reason can be read. */
export function DeleteTemplateDialog({ open, title, description, confirmLabel, busy, error, onConfirm, onCancel }: DeleteTemplateDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && !busy && onCancel()}>
      <AlertDialogContent className="max-w-[460px] rounded-[20px] border-[#E3E8EF] p-6 sm:rounded-[20px]" data-testid="template-delete-dialog">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[18px] font-semibold">{title}</AlertDialogTitle>
          <AlertDialogDescription className="text-[14px] leading-relaxed text-[#4B5563]">{description}</AlertDialogDescription>
        </AlertDialogHeader>
        {error ? (
          <p role="alert" className={ERROR_TEXT} data-testid="template-delete-error">
            {error}
          </p>
        ) : null}
        <AlertDialogFooter className="gap-2">
          <button type="button" className={BTN_SECONDARY_SMALL} onClick={onCancel} disabled={busy} data-testid="template-delete-cancel" autoFocus>
            Keep it
          </button>
          <button type="button" className={BTN_DANGER} onClick={onConfirm} disabled={busy} data-testid="template-delete-confirm">
            {busy ? "Deleting..." : confirmLabel}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
