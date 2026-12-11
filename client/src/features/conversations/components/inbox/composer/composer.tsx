import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import { Loader2, Paperclip, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { RenderedReply } from "@shared/messages/message-centre.contract";
import { useAiSuggestReply } from "../../../api/use-conversations-mutations";
import type { AiReplyTone } from "../../../api/conversations.api";
import type { WhatsappWindow } from "../../../api/whatsapp-updates.api";
import type { Conversation } from "../../../types";
import { UPDATE_MAX_CHARS, appendReply, conversationFeatures, fillInNote, quickReplyChannel, type ComposerMode } from "../lib";
import { CHANNEL_META, Segmented } from "../shared";
import { AttachmentChips } from "./attachment-chips";
import { EmojiPopover } from "./emoji-popover";
import { LunaPopover } from "./luna-popover";
import { QuickReplyPopover } from "./quick-reply-popover";
import { useAttachments, type PendingAttachment } from "./use-attachments";
import { useTypingPing } from "./use-typing-ping";
import { WindowNote } from "./window-note";

const TEXTAREA_EMPTY_HEIGHT_PX = 62;
const TEXTAREA_FILLED_HEIGHT_PX = 104;
const TEXTAREA_MAX_HEIGHT_PX = 200;
const DRAFT_DEBOUNCE_MS = 300;

export interface ComposerDraft {
  tab: "reply" | "note";
  reply: string;
  note: string;
}

/** What the owner can call on a mounted composer. */
export interface ComposerHandle {
  /** Replaces the reply text, switches to Reply and saves the draft right away. */
  setReplyText(text: string): void;
}

export interface ComposerProps {
  conversation: Conversation;
  draft: ComposerDraft;
  onDraftChange(d: ComposerDraft): void;
  onSend(text: string, attachments: PendingAttachment[]): Promise<void> | void;
  onAddNote(text: string): Promise<void> | void;
  /** Sends the text through the General update template (WhatsApp, window closed). */
  onSendUpdate(text: string): Promise<void> | void;
  /** How the reply box behaves; defaults to a normal reply. */
  replyMode?: ComposerMode;
  /** The WhatsApp window, for the countdown and the closed-window note. */
  whatsappWindow?: WhatsappWindow;
  isSending: boolean;
  firstName: string;
  generateEnquiry: ReactNode;
  /** Filled with the composer's handle while it is mounted. */
  composerRef?: MutableRefObject<ComposerHandle | null>;
}

export function Composer({
  conversation,
  draft,
  onDraftChange,
  onSend,
  onAddNote,
  onSendUpdate,
  replyMode = "free",
  whatsappWindow,
  isSending,
  firstName,
  generateEnquiry,
  composerRef,
}: ComposerProps) {
  const { toast } = useToast();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { pingTyping, sendTypingStop } = useTypingPing(conversation.id);
  const { attachments, uploading, ready, pickFiles, removeAttachment, clearAttachments } = useAttachments();
  const redraft = useAiSuggestReply();
  // True while the reply text is a Luna insert the agent hasn't touched yet.
  const [lunaDrafted, setLunaDrafted] = useState(false);
  // "Fill in: First name" after a ready-made reply left details it could not resolve.
  const [fillIn, setFillIn] = useState<string | null>(null);

  // A portal chat is plain text only: no notes tab, attachments, WhatsApp window, Luna or enquiry button.
  const features = conversationFeatures(conversation);
  const [mode, setMode] = useState<"reply" | "note">(features.internalNotes ? draft.tab : "reply");
  // The box is driven by local state so a keystroke re-renders only the composer;
  // the owner's draft store is told after a pause (and on mode switch / send /
  // unmount). Seeded once - the composer is keyed per conversation.
  const [local, setLocalState] = useState({ reply: draft.reply, note: draft.note });
  const localRef = useRef(local);
  const tabRef = useRef<"reply" | "note">(draft.tab);
  const onDraftChangeRef = useRef(onDraftChange);
  onDraftChangeRef.current = onDraftChange;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirtyRef = useRef(false);

  const setLocal = useCallback((next: { reply: string; note: string }) => {
    localRef.current = next;
    setLocalState(next);
  }, []);

  const flush = useCallback((tab?: "reply" | "note") => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    dirtyRef.current = false;
    onDraftChangeRef.current({ tab: tab ?? tabRef.current, ...localRef.current });
  }, []);

  const scheduleFlush = useCallback(() => {
    dirtyRef.current = true;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => flush(), DRAFT_DEBOUNCE_MS);
  }, [flush]);

  // Flush any pending text when the composer goes away (conversation switch).
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (dirtyRef.current) onDraftChangeRef.current({ tab: tabRef.current, ...localRef.current });
    },
    [],
  );

  const text = mode === "note" ? local.note : local.reply;
  // Internal notes are text-only in SendSeven's API - there's no attachments
  // field on the internal-notes endpoint - so the picker is disabled in note mode.
  const updateMode = mode === "reply" && replyMode === "update";
  const blockedMode = mode === "reply" && replyMode === "blocked";
  const canAttach = features.attachments && mode === "reply" && !updateMode && !blockedMode;
  // Ready-made replies exist for WhatsApp, Messenger, Instagram and the portal; email and SMS have none.
  const replyChannel = quickReplyChannel(conversation.channel);
  const channelLabel = CHANNEL_META[conversation.channel].label;

  const setText = (value: string) => {
    setLocal(mode === "note" ? { ...localRef.current, note: value } : { ...localRef.current, reply: value });
    scheduleFlush();
  };

  const setReplyText = (value: string) => {
    setLocal({ ...localRef.current, reply: value });
    tabRef.current = "reply";
    setMode("reply");
    flush("reply");
  };

  const setReplyTextRef = useRef(setReplyText);
  setReplyTextRef.current = setReplyText;
  useEffect(() => {
    if (!composerRef) return;
    composerRef.current = { setReplyText: (value) => setReplyTextRef.current(value) };
    return () => {
      composerRef.current = null;
    };
  }, [composerRef]);

  // Auto-size: 62px empty, 104px once there is text, growing with the content.
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    const base = text ? TEXTAREA_FILLED_HEIGHT_PX : TEXTAREA_EMPTY_HEIGHT_PX;
    el.style.height = "auto";
    // scrollHeight excludes the border (box-sizing: border-box), so add it back or a scrollbar appears.
    const border = el.offsetHeight - el.clientHeight;
    const wanted = Math.max(el.scrollHeight + border, base);
    el.style.height = `${Math.min(wanted, TEXTAREA_MAX_HEIGHT_PX)}px`;
    el.style.overflowY = wanted > TEXTAREA_MAX_HEIGHT_PX ? "auto" : "hidden";
  }, [text, mode]);

  // Insert at the caret rather than appending, and hand focus back so typing
  // continues where the emoji landed.
  const insertEmoji = (emoji: string) => {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + emoji + text.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      const caret = start + emoji.length;
      el?.setSelectionRange(caret, caret);
    });
  };

  const insertFromLuna = (value: string) => {
    setReplyText(value);
    setLunaDrafted(true);
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  // A ready-made reply goes in after whatever is already typed. It is never sent from here.
  const insertQuickReply = (rendered: RenderedReply) => {
    setReplyText(appendReply(localRef.current.reply, rendered.text));
    setFillIn(fillInNote(rendered.unresolved));
    requestAnimationFrame(() => textareaRef.current?.focus());
  };

  const redo = (tone?: AiReplyTone) => {
    if (redraft.isPending) return;
    redraft.mutate(
      { id: conversation.id, tone, count: 1 },
      {
        onSuccess: ({ suggestion }) => insertFromLuna(suggestion),
        onError: (err) =>
          toast({ title: "Couldn't generate a reply", description: (err as Error).message, variant: "destructive" }),
      },
    );
  };

  const submit = async () => {
    const trimmed = text.trim();
    // Never send mid-upload — the ids aren't in yet.
    if ((mode === "reply" && uploading) || isSending || blockedMode) return;
    // An attachment on its own is a valid reply; text is otherwise required.
    if (!trimmed && !(canAttach && ready.length > 0)) {
      toast({ title: "Write something first." });
      return;
    }
    if (updateMode && attachments.length > 0) {
      toast({ title: "Attachments cannot be sent in an update", description: "Remove them to send." });
      return;
    }
    if (updateMode && trimmed.length > UPDATE_MAX_CHARS) {
      toast({ title: `Updates can be up to ${UPDATE_MAX_CHARS} characters.` });
      return;
    }
    sendTypingStop();
    try {
      if (mode === "note") await onAddNote(trimmed);
      else if (updateMode) await onSendUpdate(trimmed);
      else await onSend(trimmed, ready);
    } catch {
      // The owner reports the failure; keep the text so nothing is lost.
      return;
    }
    // Clear only what was submitted; anything typed while the send was in
    // flight stays in the box.
    const current = localRef.current;
    const field = mode === "note" ? "note" : "reply";
    const live = current[field];
    const remaining = live === text ? "" : live.startsWith(text) ? live.slice(text.length) : live;
    setLocal({ ...current, [field]: remaining });
    flush();
    if (mode === "reply") {
      clearAttachments();
      if (!remaining) {
        setLunaDrafted(false);
        setFillIn(null);
      }
    }
  };

  return (
    <div className="border-t border-social-border px-4 pb-4 pt-3" data-testid="conversation-composer">
      {features.internalNotes && (
        <Segmented
          value={mode}
          onChange={(tab) => {
            tabRef.current = tab;
            setMode(tab);
            flush(tab);
          }}
          items={[
            { value: "reply", label: "Reply" },
            { value: "note", label: "Internal note" },
          ]}
          height={38}
          variant="black"
          className="w-[236px]"
        />
      )}

      {features.whatsappWindow && mode === "reply" && <WindowNote mode={replyMode} window={whatsappWindow} firstName={firstName} />}

      {mode === "reply" && lunaDrafted && text && (
        <div className="mt-3 flex items-center gap-2 rounded-[10px] bg-[#F5F3FF] px-3 py-1.5 text-[12px] text-[#6D28D9] dark:bg-violet-500/10 dark:text-violet-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span className="font-medium">Drafted by Luna. Check it before you send.</span>
          <span className="ml-auto flex items-center gap-1">
            {redraft.isPending && <Loader2 className="h-3 w-3 animate-spin" />}
            <button type="button" onClick={() => redo()} disabled={redraft.isPending} className="rounded px-1.5 py-0.5 font-semibold hover:bg-white/60 dark:hover:bg-white/10 disabled:opacity-50">
              Redo
            </button>
            <button type="button" onClick={() => redo("short")} disabled={redraft.isPending} className="rounded px-1.5 py-0.5 font-semibold hover:bg-white/60 dark:hover:bg-white/10 disabled:opacity-50">
              Shorter
            </button>
            <button type="button" onClick={() => redo("friendly")} disabled={redraft.isPending} className="rounded px-1.5 py-0.5 font-semibold hover:bg-white/60 dark:hover:bg-white/10 disabled:opacity-50">
              Friendlier
            </button>
          </span>
        </div>
      )}

      <textarea
        ref={textareaRef}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          if (mode === "reply" && lunaDrafted && !e.target.value) setLunaDrafted(false);
          if (!e.target.value.trim()) setFillIn(null);
          // Clearing the box is as much a "stopped" as pausing is.
          if (e.target.value.trim()) pingTyping();
          else sendTypingStop();
        }}
        onKeyDown={(e) => {
          // Ctrl/Cmd+Enter sends; Enter and Shift+Enter both insert a newline.
          if (e.key !== "Enter") return;
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            void submit();
          } else if (e.shiftKey) {
            e.preventDefault();
            const el = e.currentTarget;
            const start = el.selectionStart;
            setText(el.value.slice(0, start) + "\n" + el.value.slice(el.selectionEnd));
            requestAnimationFrame(() => el.setSelectionRange(start + 1, start + 1));
          }
        }}
        disabled={blockedMode}
        placeholder={
          mode === "note"
            ? "Write an internal note. Only your team can see it."
            : updateMode
              ? `Write the update for ${firstName}…`
              : blockedMode
                ? "Replies are paused until a General update template is set."
                : `Reply to ${firstName} on ${channelLabel}…`
        }
        // Native browser spellcheck, stated explicitly so it can't be lost, with
        // the dictionary pinned to en-GB — on a US-locale machine the browser
        // otherwise flags "organise"/"colour" in every outbound message.
        spellCheck
        lang="en-GB"
        className={cn(
          // Same box as the quote page's Inbox tab (ClientChatsTab): light grey reply box, amber note box.
          "mt-3 block w-full resize-none rounded-xl border px-3.5 py-2.5 text-[14px] leading-[1.55] outline-none transition focus-visible:ring-2 focus-visible:ring-black/10",
          mode === "note"
            ? "border-amber-400/40 bg-amber-400/5"
            : "border-black/10 bg-black/[0.02] dark:border-white/10 dark:bg-white/[0.03]",
          blockedMode && "cursor-not-allowed opacity-60",
        )}
        data-testid="conversation-composer-input"
      />
      <div className="mt-1 flex justify-end gap-3 text-right text-[11px] text-muted-foreground">
        {updateMode && (
          <span
            className={cn(text.trim().length > UPDATE_MAX_CHARS && "font-semibold text-destructive")}
            data-testid="composer-update-counter"
          >
            {text.trim().length}/{UPDATE_MAX_CHARS}
          </span>
        )}
        <span>Ctrl+Enter to send</span>
      </div>

      {mode === "reply" && fillIn && text.trim() && (
        <p
          className="mt-1 rounded-[10px] bg-amber-50 px-3 py-1.5 text-[12px] font-medium text-amber-800 dark:bg-amber-400/10 dark:text-amber-300"
          role="status"
          data-testid="composer-quick-reply-fill-in"
        >
          {fillIn}
        </p>
      )}

      {attachments.length > 0 && (
        <div className="mt-2">
          {updateMode && (
            <p className="mb-1 text-[12px] font-medium text-destructive" data-testid="composer-update-attachments-note">
              Attachments can't be sent in an update. Remove them to send.
            </p>
          )}
          <AttachmentChips attachments={attachments} onRemove={removeAttachment} />
        </div>
      )}

      {features.attachments && (
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            pickFiles(e.target.files);
            // Reset so picking the same file twice in a row still fires onChange.
            e.target.value = "";
          }}
          data-testid="conversation-composer-file-input"
        />
      )}

      <div className="mt-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <EmojiPopover onPick={insertEmoji} />
          {replyChannel && (
            <QuickReplyPopover
              conversationId={conversation.id}
              channel={replyChannel}
              disabled={mode === "note" || isSending || blockedMode}
              onInsert={insertQuickReply}
            />
          )}
          {features.attachments && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={!canAttach}
              title={canAttach ? "Attach a file" : "Attachments aren't supported on internal notes"}
              aria-label="Attach a file"
              className="grid h-9 w-9 place-items-center rounded-[10px] border border-social-border text-black/55 transition hover:bg-black/5 hover:text-black disabled:cursor-not-allowed disabled:opacity-40 dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white"
              data-testid="conversation-composer-attach"
            >
              <Paperclip className="h-4.5 w-4.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {features.createEnquiryFromChat && generateEnquiry}
          {features.lunaSuggestions && (
            <LunaPopover
              conversationId={conversation.id}
              firstName={firstName}
              disabled={isSending || blockedMode}
              onInsert={insertFromLuna}
            />
          )}
          <Button
            type="button"
            onClick={() => void submit()}
            disabled={(mode === "reply" && uploading) || isSending || blockedMode || (updateMode && (text.trim().length > UPDATE_MAX_CHARS || attachments.length > 0))}
            title={mode === "reply" && uploading ? "Waiting for the upload to finish…" : "Ctrl+Enter to send"}
            className="h-9 gap-2 rounded-[10px] bg-social-orange px-4 text-[13px] font-semibold text-[#1F2937] hover:bg-social-orange-text"
            data-testid="conversation-send"
          >
            {isSending || (mode === "reply" && uploading) ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            {mode === "note" ? "Add note" : updateMode ? "Send update" : "Send"}
          </Button>
        </div>
      </div>
    </div>
  );
}
