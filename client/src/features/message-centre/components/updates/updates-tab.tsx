import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2, Search } from "lucide-react";
import { DETAIL_LABELS } from "@shared/messages/details";
import { cn } from "@/lib/utils";
import { useCreateQuickReply, useDeleteQuickReply, useQuickReplies, useUpdateQuickReply } from "../../api/use-quick-replies";
import { isDirty } from "../../lib/dirty";
import {
  NEW_UPDATE_ID,
  UPDATE_CHANNELS,
  UPDATE_DETAIL_KEYS,
  VISIBILITY_OPTIONS,
  bodyCounter,
  clampBody,
  deleteQuestion,
  draftFromReply,
  draftProblem,
  emptyDraft,
  filterReplies,
  insertAtCursor,
  privateOption,
  serverMessage,
  snippetOf,
  toInput,
  toggleChannel,
  usedLabel,
  type UpdateDraft,
} from "../../lib/updates";
import { LIMITS, type MessageDetailKey, type QuickReply } from "../../types";
import { useDiscardGuard, useRegisterDirty } from "../../state/dirty-guard";
import {
  BTN_DANGER,
  BTN_DANGER_OUTLINE,
  BTN_PRIMARY,
  BTN_PRIMARY_SMALL,
  BTN_SECONDARY_SMALL,
  CARD,
  CARD_PAD_EDITOR,
  CARD_PAD_LIST,
  CHIP_BASE,
  CHIP_OFF,
  CHIP_ON,
  DETAIL_CHIP,
  ERROR_TEXT,
  FIELD_LABEL,
  FIELD_TITLE,
  H2,
  HELP,
  INPUT,
  NOTE_BOX,
  SEGMENT_BASE,
  SEGMENT_OFF,
  SEGMENT_ON,
  SEGMENTED,
  TEXTAREA,
} from "../classes";
import { CharCounter } from "../char-counter";
import { ListButton } from "../list-button";
import { StatusBanner } from "../status-banner";
import { GeneralUpdateTemplateChooser } from "./general-update-template-chooser";

const WHATSAPP_NOTE =
  "On WhatsApp, a written update can only go to a client who has messaged you in the last 24 hours. After that, Travana will ask the agent to pick an approved template instead.";

/** Ready-made updates: the replies agents can drop into the Inbox composer. */
export function UpdatesTab() {
  const list = useQuickReplies();
  const create = useCreateQuickReply();
  const update = useUpdateQuickReply();
  const remove = useDeleteQuickReply();
  const guard = useDiscardGuard();

  const replies = useMemo(() => list.data ?? [], [list.data]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [baseline, setBaseline] = useState<UpdateDraft>(emptyDraft);
  const [draft, setDraft] = useState<UpdateDraft>(emptyDraft);
  const [query, setQuery] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const textRef = useRef<HTMLTextAreaElement>(null);

  const selected = useMemo(() => replies.find((r) => r.id === selectedId) ?? null, [replies, selectedId]);
  const isNew = selectedId === NEW_UPDATE_ID;
  const saving = create.isPending || update.isPending;

  const open = useCallback((reply: QuickReply | null) => {
    const next = reply ? draftFromReply(reply) : emptyDraft();
    setSelectedId(reply ? reply.id : NEW_UPDATE_ID);
    setBaseline(next);
    setDraft(next);
    setConfirmDelete(false);
    setError("");
  }, []);

  // First load, or the selected reply disappeared (deleted elsewhere): show the first one, or a blank form.
  useEffect(() => {
    if (!list.isSuccess) return;
    if (selectedId === NEW_UPDATE_ID) return;
    if (selectedId !== null && replies.some((r) => r.id === selectedId)) return;
    open(replies[0] ?? null);
  }, [list.isSuccess, replies, selectedId, open]);

  useRegisterDirty("updates", selectedId !== null && isDirty(baseline, draft));

  const visible = useMemo(() => filterReplies(replies, query), [replies, query]);
  const privacy = privateOption(isNew ? null : selected);

  const edit = (patch: Partial<UpdateDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError("");
    setMessage("");
  };

  const addDetail = (key: MessageDetailKey) => {
    const el = textRef.current;
    const cursor = el?.selectionStart ?? draft.text.length;
    const next = insertAtCursor(draft.text, cursor, key, (k) => DETAIL_LABELS[k]);
    const clamped = clampBody(next.text);
    if (clamped !== next.text) return;
    edit({ text: clamped });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const save = async () => {
    const problem = draftProblem(draft);
    if (problem) {
      setError(problem);
      return;
    }
    setError("");
    try {
      const input = toInput(draft);
      const saved = isNew || !selected ? await create.mutateAsync(input) : await update.mutateAsync({ id: selected.id, values: input });
      const next = draftFromReply(saved);
      setSelectedId(saved.id);
      setBaseline(next);
      setDraft(next);
      setMessage(isNew ? "Update saved. Agents can pick it when they reply." : "Update saved.");
    } catch (err) {
      setError(serverMessage(err));
    }
  };

  const doDelete = async () => {
    if (!selected) return;
    try {
      await remove.mutateAsync(selected.id);
      const rest = replies.filter((r) => r.id !== selected.id);
      open(rest[0] ?? null);
      setMessage("Update deleted.");
    } catch (err) {
      setConfirmDelete(false);
      setError(serverMessage(err));
    }
  };

  const select = (reply: QuickReply) => {
    if (reply.id === selectedId) return;
    guard(() => {
      setMessage("");
      open(reply);
    });
  };

  const startNew = () =>
    guard(() => {
      setMessage("");
      open(null);
    });

  const whatsappOn = draft.channels.includes("whatsapp");
  const heading = isNew ? "New update" : "Edit update";

  return (
    <div className="flex min-w-0 flex-col gap-[22px]" data-testid="updates-tab">
      {message ? (
        <div data-testid="updates-message">
          <StatusBanner>{message}</StatusBanner>
        </div>
      ) : null}
      <div className="flex flex-wrap items-start gap-[22px]">
        <section aria-labelledby="updates-list-h" className={cn(CARD, CARD_PAD_LIST, "flex flex-[1_1_380px] flex-col gap-2")} data-testid="updates-list">
          <div className="mb-1.5 flex items-center justify-between gap-2.5">
            <h2 id="updates-list-h" className={H2}>
              Ready-made updates
            </h2>
            <button type="button" onClick={startNew} className={BTN_PRIMARY_SMALL} data-testid="updates-new">
              New update
            </button>
          </div>
          <label className={cn("flex h-[44px] items-center gap-2 rounded-[12px] border border-[#CBD5E1] px-3 focus-within:ring-[3px] focus-within:ring-[#F59E0B]")}>
            <Search className="h-4 w-4 flex-none text-[#4B5563]" aria-hidden />
            <span className="sr-only">Search updates</span>
            <input
              type="search"
              placeholder="Search updates"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent text-[14px] outline-none"
              data-testid="updates-search"
            />
          </label>

          {list.isLoading ? (
            <div className="flex items-center gap-2 text-[13px] text-[#4B5563]" role="status" data-testid="updates-loading">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading
            </div>
          ) : list.isError ? (
            <div role="alert" className={cn(ERROR_TEXT, "flex flex-wrap items-center gap-2")} data-testid="updates-load-error">
              We couldn&rsquo;t load your updates.
              <button type="button" onClick={() => void list.refetch()} className={BTN_SECONDARY_SMALL} data-testid="updates-retry">
                Try again
              </button>
            </div>
          ) : replies.length === 0 ? (
            <p className={cn(NOTE_BOX, "m-0")} data-testid="updates-empty">
              No ready-made updates yet. Write one and agents can drop it into a reply from the Inbox.
            </p>
          ) : visible.length === 0 ? (
            <p className={cn(NOTE_BOX, "m-0")} data-testid="updates-no-results">
              No updates match &ldquo;{query.trim()}&rdquo;.
            </p>
          ) : (
            visible.map((reply) => (
              <div key={reply.id} data-testid={`updates-item-${reply.id}`}>
                <ListButton selected={reply.id === selectedId} onClick={() => select(reply)}>
                  <span className="flex w-full justify-between gap-2">
                    <b className="font-semibold">{reply.title}</b>
                    <span className="text-[12px] text-[#4B5563]" data-testid={`updates-item-used-${reply.id}`}>
                      {usedLabel(reply.useCount)}
                    </span>
                  </span>
                  <span className="w-full overflow-hidden text-ellipsis whitespace-nowrap text-left text-[12px] text-[#4B5563]">{snippetOf(reply.body)}</span>
                </ListButton>
              </div>
            ))
          )}
        </section>

        <section aria-labelledby="updates-editor-h" className={cn(CARD, CARD_PAD_EDITOR, "flex flex-[2_1_560px] flex-col gap-3.5")} data-testid="updates-editor">
          <h2 id="updates-editor-h" className={H2} data-testid="updates-editor-heading">
            {heading}
          </h2>

          <label className={FIELD_LABEL}>
            Name
            <input
              type="text"
              value={draft.title}
              maxLength={LIMITS.replyTitle}
              onChange={(e) => edit({ title: e.target.value.slice(0, LIMITS.replyTitle) })}
              className={INPUT}
              data-testid="updates-name"
            />
            <CharCounter count={draft.title.length} max={LIMITS.replyTitle} />
          </label>

          <label className={FIELD_LABEL}>
            Message
            <textarea
              ref={textRef}
              rows={6}
              value={draft.text}
              onChange={(e) => edit({ text: clampBody(e.target.value) })}
              className={TEXTAREA}
              data-testid="updates-message-input"
            />
            <span className={HELP} data-testid="updates-count">
              {bodyCounter(draft.text)}
            </span>
          </label>

          <div className="flex flex-wrap gap-1.5" data-testid="updates-details">
            {UPDATE_DETAIL_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => addDetail(key)}
                className={DETAIL_CHIP}
                data-testid={`updates-detail-${key}`}
              >
                + {DETAIL_LABELS[key]}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-6">
            <div>
              <div className={FIELD_TITLE}>Can be sent on</div>
              <div className="flex flex-wrap gap-1.5" data-testid="updates-channels">
                {UPDATE_CHANNELS.map((c) => {
                  const on = draft.channels.includes(c.value);
                  return (
                    <button
                      key={c.value}
                      type="button"
                      aria-pressed={on}
                      onClick={() => edit({ channels: toggleChannel(draft.channels, c.value) })}
                      className={cn(CHIP_BASE, "cursor-pointer", on ? CHIP_ON : CHIP_OFF)}
                      data-testid={`updates-channel-${c.value}`}
                    >
                      {c.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className={FIELD_TITLE}>Who can use it</div>
              <div role="group" aria-label="Who can use it" className={SEGMENTED} data-testid="updates-visibility">
                {VISIBILITY_OPTIONS.map((option) => {
                  const on = draft.visibility === option.value;
                  const blocked = option.value === "me" && privacy.disabled;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={on}
                      aria-disabled={blocked || undefined}
                      title={blocked ? privacy.reason : undefined}
                      onClick={() => {
                        if (!blocked) edit({ visibility: option.value });
                      }}
                      className={cn(SEGMENT_BASE, on ? SEGMENT_ON : SEGMENT_OFF, blocked && "cursor-not-allowed opacity-60")}
                      data-testid={`updates-visibility-${option.value}`}
                    >
                      {option.label}
                    </button>
                  );
                })}
              </div>
              {privacy.disabled ? (
                <p className={cn(HELP, "mt-1.5 max-w-[260px]")} data-testid="updates-visibility-reason">
                  {privacy.reason}
                </p>
              ) : null}
            </div>
          </div>

          {whatsappOn ? (
            <div className={NOTE_BOX} data-testid="updates-whatsapp-note">
              {WHATSAPP_NOTE}
              <GeneralUpdateTemplateChooser />
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2.5">
            <button type="button" onClick={() => void save()} disabled={saving} className={BTN_PRIMARY} data-testid="updates-save">
              {saving ? "Saving" : "Save update"}
            </button>
            {confirmDelete && selected ? (
              <span className="inline-flex items-center gap-2" data-testid="updates-delete-confirm">
                <span className="text-[13px] font-semibold text-[#B91C1C]" data-testid="updates-delete-question">
                  {deleteQuestion(selected.visibility)}
                </span>
                <button type="button" onClick={() => void doDelete()} disabled={remove.isPending} className={BTN_DANGER} data-testid="updates-delete-yes">
                  Yes, delete
                </button>
                <button type="button" onClick={() => setConfirmDelete(false)} className={BTN_SECONDARY_SMALL} data-testid="updates-delete-cancel">
                  Keep it
                </button>
              </span>
            ) : null}
            {!confirmDelete && !isNew && selected ? (
              <button type="button" onClick={() => setConfirmDelete(true)} className={BTN_DANGER_OUTLINE} data-testid="updates-delete">
                Delete
              </button>
            ) : null}
            <span role="status" className={ERROR_TEXT} data-testid="updates-error">
              {error}
            </span>
          </div>
        </section>
      </div>
    </div>
  );
}
