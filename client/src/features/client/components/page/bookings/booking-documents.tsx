import { useState } from "react";
import type { BookingDocFile, BookingDocGroup, BookingDocSection } from "@shared/booking-checklist";
import { FileText, Loader2, Trash2, Upload } from "lucide-react";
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
import { cn } from "@/lib/utils";
import { FILES_FOOTNOTE, checkUploadFiles, fileMeta, sectionState, visibilityText } from "@/features/client/lib/booking-checklist-view";

type UploadSection = Exclude<BookingDocSection, "other">;

interface BookingDocumentsProps {
  bookingId: string;
  groups: BookingDocGroup[];
  readOnly: boolean;
  now: Date;
  /** Sends the files; resolves null on success or the message to show under the section. */
  onUpload: (section: UploadSection, files: File[], onProgress: (percent: number) => void) => Promise<string | null>;
  onSetVisible: (fileId: string, clientVisible: boolean) => void;
  onDelete: (file: BookingDocFile) => void;
  /** File ids with a visibility change or delete in flight. */
  pendingFileIds: ReadonlySet<string>;
}

function FileRow({ bookingId, file, readOnly, now, pending, onSetVisible, onAskDelete }: {
  bookingId: string;
  file: BookingDocFile;
  readOnly: boolean;
  now: Date;
  pending: boolean;
  onSetVisible: (fileId: string, clientVisible: boolean) => void;
  onAskDelete: (file: BookingDocFile) => void;
}) {
  const label = visibilityText(file.clientVisible);
  return (
    <div className="flex items-center gap-2 border-t border-[#EEF1F5] pt-2 dark:border-border" data-testid={`booking-file-${file.id}`} data-booking-id={bookingId}>
      <FileText className="h-4 w-4 flex-none text-[#4B5563]" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[12px] font-medium" title={file.name} data-testid={`booking-file-name-${file.id}`}>
          {file.name}
        </span>
        <span className="text-[11px] text-[#4B5563] dark:text-muted-foreground">{fileMeta(file, now)}</span>
      </span>
      {readOnly ? (
        <span
          className={cn("whitespace-nowrap rounded-full border px-2 py-1 text-[11px] font-semibold", file.clientVisible ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" : "border-[#E5E7EB] bg-white text-[#4B5563]")}
          data-testid={`booking-file-visibility-${file.id}`}
          data-visible={file.clientVisible ? "true" : "false"}
        >
          {label}
        </span>
      ) : (
        <>
          <button
            type="button"
            role="switch"
            aria-checked={file.clientVisible}
            aria-label={`${file.name}: ${label}`}
            disabled={pending}
            onClick={() => onSetVisible(file.id, !file.clientVisible)}
            data-testid={`booking-file-visibility-${file.id}`}
            data-visible={file.clientVisible ? "true" : "false"}
            className={cn(
              "min-h-8 whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold transition disabled:cursor-wait disabled:opacity-60",
              file.clientVisible ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]" : "border-[#E5E7EB] bg-white text-[#4B5563] dark:bg-card",
            )}
          >
            {label}
          </button>
          <button
            type="button"
            aria-label={`Delete ${file.name}`}
            disabled={pending}
            onClick={() => onAskDelete(file)}
            data-testid={`booking-file-delete-${file.id}`}
            className="grid h-9 w-9 flex-none place-items-center rounded-[10px] border border-[#E5E7EB] bg-white text-[#B91C1C] transition hover:bg-[#FEF2F2] disabled:opacity-50 dark:bg-card"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}

function SectionBox({ bookingId, group, readOnly, now, pendingFileIds, onUpload, onSetVisible, onAskDelete }: {
  bookingId: string;
  group: BookingDocGroup;
  readOnly: boolean;
  now: Date;
  pendingFileIds: ReadonlySet<string>;
  onUpload: BookingDocumentsProps["onUpload"];
  onSetVisible: BookingDocumentsProps["onSetVisible"];
  onAskDelete: (file: BookingDocFile) => void;
}) {
  const state = sectionState(group);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uploading = progress !== null;
  const section = group.section;
  const canUpload = !readOnly && section !== "other";

  const pick = async (list: FileList | null, input: HTMLInputElement) => {
    const files = Array.from(list ?? []);
    input.value = "";
    if (files.length === 0 || section === "other") return;
    const problem = checkUploadFiles(files);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setProgress(0);
    const failure = await onUpload(section, files, setProgress);
    setProgress(null);
    setError(failure);
  };

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[#EEF1F5] bg-[#F8FAFC] px-3 py-2.5 dark:border-border dark:bg-muted/40" data-testid={`booking-doc-${bookingId}-${section}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0">
          <b className="text-[13px] font-semibold">{group.label}</b>
          <span className={cn("block text-[11px] font-semibold", state.complete ? "text-[#047857]" : "text-[#6B7280]")} data-testid={`booking-doc-state-${bookingId}-${section}`}>
            {state.text}
          </span>
        </span>
        {canUpload && (
          <label
            className={cn(
              "relative inline-flex min-h-9 flex-none items-center gap-1.5 rounded-[10px] border border-[#F59E0B] bg-white px-3 text-[12px] font-semibold text-[#B45309] focus-within:outline focus-within:outline-[3px] focus-within:outline-offset-2 focus-within:outline-[#F59E0B] dark:bg-card",
              uploading ? "cursor-wait opacity-70" : "cursor-pointer",
            )}
          >
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Upload className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden="true" />}
            {uploading ? `Uploading ${progress}%` : "Upload"}
            <span className="sr-only">{group.label}</span>
            <input
              type="file"
              multiple
              accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,application/pdf,image/jpeg,image/png,image/gif,image/webp"
              disabled={uploading}
              onChange={(e) => void pick(e.target.files, e.target)}
              data-testid={`booking-doc-upload-${bookingId}-${section}`}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait"
            />
          </label>
        )}
      </div>
      {error && (
        <p role="alert" className="break-words text-[12px] font-semibold text-[#B91C1C]" data-testid={`booking-doc-error-${bookingId}-${section}`}>
          {error}
        </p>
      )}
      {group.files.map((file) => (
        <FileRow key={file.id} bookingId={bookingId} file={file} readOnly={readOnly} now={now} pending={pendingFileIds.has(file.id)} onSetVisible={onSetVisible} onAskDelete={onAskDelete} />
      ))}
    </div>
  );
}

/** The four paperwork sections (plus "Other documents" when it has files): upload, "Client sees" switch, delete with confirm. */
export function BookingDocuments({ bookingId, groups, readOnly, now, onUpload, onSetVisible, onDelete, pendingFileIds }: BookingDocumentsProps) {
  const [toDelete, setToDelete] = useState<BookingDocFile | null>(null);

  return (
    <div data-testid={`booking-documents-${bookingId}`}>
      <div className="mb-2 text-[13px] font-semibold">Documents</div>
      <div className="flex flex-col gap-2">
        {groups.map((group) => (
          <SectionBox
            key={group.section}
            bookingId={bookingId}
            group={group}
            readOnly={readOnly}
            now={now}
            pendingFileIds={pendingFileIds}
            onUpload={onUpload}
            onSetVisible={onSetVisible}
            onAskDelete={setToDelete}
          />
        ))}
      </div>
      <p className="mb-0 mt-2 text-[11px] text-[#4B5563] dark:text-muted-foreground">{FILES_FOOTNOTE}</p>
      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this file?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              {toDelete ? `"${toDelete.name}" will be removed from the booking and the client's Customer Hub. This can't be undone.` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              data-testid="booking-file-delete-confirm"
              onClick={() => {
                if (toDelete) onDelete(toDelete);
                setToDelete(null);
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
