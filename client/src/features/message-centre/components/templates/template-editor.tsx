import { useEffect, useMemo, useRef, useState } from "react";
import { useSaveLiveDetails, useSaveTemplateDraft, useSubmitTemplateDraft } from "../../api/use-templates";
import { apiErrorMessage } from "../../lib/api-error";
import { isDirty } from "../../lib/dirty";
import {
  applyBodyEdit,
  applyDetailPick,
  assignNext,
  buildChecklist,
  clearAssignment,
  completeAssignment,
  draftIdOf,
  blockedChangeNote,
  editorFromItem,
  editorMode,
  emptyAssignment,
  isNameLocked,
  languageLabel,
  mappingPills,

  previewBody,
  rejectionBox,
  sendBlockReason,
  sendButtonLabel,
  detailKeysFor,
  isBalanceTemplate,
  toDraftInput,
  type EditorState,

} from "../../lib/template-editor";
import { pendingPill } from "../../lib/template-list";
import { useRegisterDirty } from "../../state/dirty-guard";
import { LIMITS, type MessageDetailKey, type MessageTemplateItem, type WhatsappConnectionState } from "../../types";
import {
  BTN_DANGER_OUTLINE,
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD,
  CARD_PAD_EDITOR,
  ERROR_BOX,
  ERROR_TEXT,
  FIELD_LABEL,
  FIELD_TITLE,
  H2,
  SR_ONLY,
  WARN_BOX,
  NOTE_BOX,
} from "../classes";
import { DetailChips } from "../detail-chips";
import { LimitedInput, LimitedTextarea } from "../char-counter";
import { PhonePreview } from "../phone-preview";
import { Segmented } from "../segmented";
import { StatusPill } from "../status-pill";

interface TemplateEditorProps {
  /** The template being edited, or null for a brand-new one. */
  item: MessageTemplateItem | null;
  items: readonly MessageTemplateItem[];
  channelId: string;
  connection: WhatsappConnectionState | undefined;
  /** Red text under the buttons. Kept by the tab so it survives the editor reloading after a save. */
  error: string | null;
  onError: (message: string | null) => void;
  onNotice: (message: string) => void;
  /** A draft was created or updated: the tab selects it. */
  onSaved: (saved: MessageTemplateItem) => void;
  onRequestDelete: (what: "template" | "changes") => void;
}

const CATEGORY_OPTIONS = [
  { value: "UTILITY", label: "Utility" },
  { value: "MARKETING", label: "Marketing" },
] as const;

export function TemplateEditor({ item, items, channelId, connection, error, onError, onNotice, onSaved, onRequestDelete }: TemplateEditorProps) {
  const mode = editorMode(item);
  const saved = useMemo(() => editorFromItem(item), [item]);
  const [editor, setEditor] = useState<EditorState>(saved);
  const [balanceOptIn, setBalanceOptIn] = useState(false);
  const alreadyBalance = isBalanceTemplate(item, editor.details);
  const forBalance = alreadyBalance || balanceOptIn;
  const [assigned, setAssigned] = useState<(MessageDetailKey | null)[]>(() => emptyAssignment(saved.body));
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const cursorRef = useRef<number | null>(null);

  const saveDraft = useSaveTemplateDraft();
  const submitDraft = useSubmitTemplateDraft();
  const saveDetails = useSaveLiveDetails();
  const busy = saveDraft.isPending || submitDraft.isPending || saveDetails.isPending;

  const detailsOnly = mode.kind === "details-only";
  const readonly = mode.kind === "readonly";
  const nameLocked = isNameLocked(mode);
  const dirty = detailsOnly ? assigned.some((slot) => slot !== null) : isDirty(saved, editor);
  useRegisterDirty("templates", dirty);

  // Put the cursor back after the inserted detail.
  useEffect(() => {
    const at = cursorRef.current;
    if (at === null) return;
    cursorRef.current = null;
    bodyRef.current?.focus();
    bodyRef.current?.setSelectionRange(at, at);
  }, [editor.body]);

  const checklist = useMemo(() => buildChecklist(editor, items, item, nameLocked), [editor, items, item, nameLocked]);
  const blockReason = sendBlockReason(connection, checklist);
  const rejected = rejectionBox(item);
  const blocked = blockedChangeNote(item);
  const extraPill = item ? pendingPill(item) : null;

  const edit = (patch: Partial<EditorState>) => {
    onError(null);
    setEditor((current) => ({ ...current, ...patch }));
  };

  const pickDetail = (key: MessageDetailKey) => {
    onError(null);
    if (detailsOnly) {
      setAssigned((current) => assignNext(current, key));
      return;
    }
    const at = bodyRef.current?.selectionStart ?? editor.body.length;
    const next = applyDetailPick(editor, at, key);
    cursorRef.current = next.cursor;
    setEditor(next.editor);
  };

  const store = async (): Promise<MessageTemplateItem | null> => {
    const draftId = mode.kind === "draft" || mode.kind === "live-edit" ? mode.draftId : null;
    try {
      const result = await saveDraft.mutateAsync({ draftId, input: toDraftInput(editor, channelId, mode) });
      onSaved(result);
      return result;
    } catch (err) {
      onError(apiErrorMessage(err));
      return null;
    }
  };

  const onSaveDraft = async () => {
    onError(null);
    const result = await store();
    if (result) onNotice(item?.status === "approved" ? "Saved. The approved version keeps working until you send these changes to Meta." : "Draft saved.");
  };

  const onSend = async () => {
    onError(null);
    const result = await store();
    if (!result) return;
    const id = draftIdOf(result);
    if (!id) {
      onError("Saved, but Meta was not sent the template. Please try Send again.");
      return;
    }
    try {
      const submitted = await submitDraft.mutateAsync(id);
      // The key changes from draft:<id> to live:<providerId> once sent: follow it, or the list falls back to the first template.
      onSaved(submitted);
      onNotice(`${editor.name.trim()} sent to Meta. You’ll see the result here, usually within minutes.`);
    } catch (err) {
      onError(apiErrorMessage(err));
    }
  };

  const onSaveDetails = async () => {
    if (mode.kind !== "details-only") return;
    const complete = completeAssignment(assigned);
    if (!complete) return;
    onError(null);
    try {
      const result = await saveDetails.mutateAsync({ templateId: mode.templateId, channelId, details: complete });
      onSaved(result);
      onNotice("Details saved. Nothing was sent to Meta.");
    } catch (err) {
      onError(apiErrorMessage(err));
    }
  };

  const heading = item ? item.name : "New template";
  const pillStatus = item ? item.status : "draft";
  const complete = completeAssignment(assigned);
  const pills = mappingPills(detailsOnly ? assigned : editor.details);
  const preview = previewBody(editor.body, detailsOnly ? assigned : editor.details);

  return (
    <section aria-labelledby="mc-te" className={`${CARD} ${CARD_PAD_EDITOR} flex flex-[2_1_640px] flex-wrap gap-6`} data-testid="template-editor">
      <div className="flex min-w-0 flex-[1.3_1_360px] flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2.5">
          <h2 id="mc-te" className={H2} data-testid="template-editor-heading">
            {heading}
          </h2>
          <span className="flex flex-wrap justify-end gap-1" data-testid="template-editor-status">
            <StatusPill status={pillStatus} />
            {extraPill ? <StatusPill status={extraPill} /> : null}
          </span>
        </div>

        {rejected ? (
          <div className={ERROR_BOX} data-testid="template-rejected-box">
            <b className="font-semibold text-[#B91C1C]">Meta rejected this template.</b>
            {rejected.reason ? <span data-testid="template-rejected-reason"> {rejected.reason}</span> : null}
          </div>
        ) : null}
        {mode.kind === "live-edit" ? (
          <div className={WARN_BOX} data-testid="template-approved-note">
            Changing an approved template sends a new version to Meta. The approved version keeps working until the new one is approved.
          </div>
        ) : null}
        {blocked ? (
          <div className={WARN_BOX} data-testid="template-blocked-note">
            {blocked.reason ? <p className="m-0">{blocked.reason}</p> : null}
            <p className="m-0">{blocked.advice}</p>
          </div>
        ) : null}
        {readonly && !blocked ? (
          <div className={NOTE_BOX} data-testid="template-readonly-note">
            This template is with Meta. You can change it once Meta has replied.
          </div>
        ) : null}
        {detailsOnly ? (
          <div className={NOTE_BOX} data-testid="template-details-only-note">
            This template wasn&rsquo;t written in Travana, so Travana doesn&rsquo;t know which booking detail fills each number. Choose them below, in order.
            Nothing is sent to Meta.
          </div>
        ) : null}

        <div data-testid="template-name">
          <LimitedInput
            label="Template name"
            value={editor.name}
            onChange={(name) => edit({ name })}
            max={100}
            mono
            disabled={nameLocked || readonly}
            help={
              nameLocked
                ? "The name stays the same. Meta gets the new version under a numbered name that Travana chooses."
                : "Lower case, numbers and underscores only, for example balance_reminder"
            }
          />
        </div>

        <div className="flex flex-wrap gap-[18px]">
          <div>
            <div className={FIELD_TITLE}>Category</div>
            <div data-testid="template-category">
              <Segmented
                ariaLabel="Category"
                value={editor.category}
                options={CATEGORY_OPTIONS.map((o) => ({ ...o, disabled: detailsOnly || readonly }))}
                onChange={(category) => edit({ category })}
              />
            </div>
          </div>
          <div>
            <div className={FIELD_TITLE}>Language</div>
            <div
              className="flex min-h-[44px] items-center rounded-[12px] bg-[#F1F4F8] px-3.5 text-[13px] font-semibold"
              data-testid="template-language"
            >
              {languageLabel(item?.language ?? "en_GB")}
            </div>
          </div>
        </div>

        <div data-testid="template-header">
          <LimitedInput label="Header, optional" value={editor.header} onChange={(header) => edit({ header })} max={LIMITS.header} disabled={detailsOnly || readonly} />
        </div>

        <div data-testid="template-body">
          <LimitedTextarea
            ref={bodyRef}
            label="Message"
            value={editor.body}
            onChange={(body) => {
              onError(null);
              setEditor((current) => applyBodyEdit(current, body));
            }}
            max={LIMITS.body}
            unit="characters"
            rows={6}
            disabled={detailsOnly || readonly}
          />
        </div>

        <div>
          <div data-testid="template-detail-chips">
            <DetailChips heading="Add a detail from the booking" keys={detailKeysFor(forBalance)} onPick={pickDetail} disabled={readonly || (detailsOnly && complete !== null)} />
          </div>
          {!alreadyBalance && !readonly ? (
            <label className="mt-2 flex cursor-pointer items-center gap-2 text-[12px] text-[#4B5563]" data-testid="template-balance-toggle">
              <input type="checkbox" checked={balanceOptIn} onChange={(e) => setBalanceOptIn(e.target.checked)} />
              This template is for balance reminders (adds the amount and due date)
            </label>
          ) : null}
          {pills.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5" data-testid="template-mapping">
              {pills.map((pill, i) => (
                <span
                  key={pill.token}
                  className="inline-flex items-center gap-1 rounded-[8px] bg-[#F1F4F8] px-2.5 py-1 text-[12px]"
                  data-testid={`template-mapping-${i + 1}`}
                >
                  <b className="font-mono font-semibold">{pill.token}</b> = {pill.field}
                  {detailsOnly && pill.set ? (
                    <button
                      type="button"
                      className="ml-1 cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-[#4B5563] underline"
                      onClick={() => setAssigned((current) => clearAssignment(current, i))}
                      aria-label={`Clear ${pill.token}`}
                      data-testid={`template-mapping-clear-${i + 1}`}
                    >
                      Clear
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <div data-testid="template-footer">
          <LimitedInput label="Footer, optional" value={editor.footer} onChange={(footer) => edit({ footer })} max={LIMITS.footer} disabled={detailsOnly || readonly} />
        </div>

        <div data-testid="template-button">
          <LimitedInput
            label="Button, optional"
            value={editor.buttonText}
            onChange={(buttonText) => edit({ buttonText })}
            max={LIMITS.button}
            placeholder="For example: Pay balance"
            disabled={detailsOnly || readonly}
            help="Opens the booking's link in Travana"
          />
        </div>
      </div>

      <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
        <div className={FIELD_LABEL}>Preview</div>
        <PhonePreview header={editor.header} body={preview} footer={editor.footer} button={editor.buttonText} />

        {detailsOnly ? null : (
          <div data-testid="template-checklist">
            <div className="mb-1 text-[13px] font-semibold">Before you send it to Meta</div>
            {checklist.map((row) => (
              <div key={row.id} className="flex items-start gap-2 py-[5px] text-[13px]" data-testid={`template-check-${row.id}`} data-ok={row.ok}>
                <span
                  aria-hidden="true"
                  className={`grid h-5 w-5 flex-none place-items-center rounded-full text-[12px] font-bold ${row.ok ? "bg-[#D1FAE5] text-[#047857]" : "bg-[#FEE2E2] text-[#B91C1C]"}`}
                >
                  {row.ok ? "✓" : "!"}
                </span>
                <span>
                  <span className={SR_ONLY}>{row.ok ? "Passed: " : "Needs fixing: "}</span>
                  {row.label}
                  {row.problem ? <span className="block text-[12px] text-[#B91C1C]">{row.problem}</span> : null}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          {detailsOnly ? (
            <button
              type="button"
              className={BTN_PRIMARY}
              onClick={() => void onSaveDetails()}
              disabled={busy || complete === null}
              data-testid="template-save-details"
            >
              {busy ? "Saving..." : "Save details"}
            </button>
          ) : readonly ? null : (
            <>
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={() => void onSend()}
                disabled={busy || blockReason !== null}
                aria-describedby="mc-send-reason"
                data-testid="template-send"
              >
                {busy ? "Working..." : sendButtonLabel(item, mode)}
              </button>
              <button type="button" className={BTN_SECONDARY} onClick={() => void onSaveDraft()} disabled={busy || (item !== null && !dirty)} data-testid="template-save-draft">
                Save draft
              </button>
            </>
          )}
          {blocked ? (
            <button type="button" className={BTN_DANGER_OUTLINE} onClick={() => onRequestDelete("changes")} disabled={busy} data-testid="template-abandon-change">
              Abandon this change
            </button>
          ) : item?.pendingChange && item.pendingChange.state !== "waiting" ? (
            <button type="button" className={BTN_DANGER_OUTLINE} onClick={() => onRequestDelete("changes")} disabled={busy} data-testid="template-discard-changes">
              Discard changes
            </button>
          ) : null}
          {item ? (
            <button type="button" className={BTN_DANGER_OUTLINE} onClick={() => onRequestDelete("template")} disabled={busy} data-testid="template-delete">
              Delete
            </button>
          ) : null}
        </div>
        {!detailsOnly && !readonly && blockReason ? (
          <p id="mc-send-reason" className="m-0 text-[13px] text-[#4B5563]" data-testid="template-send-reason">
            {blockReason}
          </p>
        ) : null}
        {error ? (
          <span role="status" className={ERROR_TEXT} data-testid="template-error">
            {error}
          </span>
        ) : null}
      </div>
    </section>
  );
}

