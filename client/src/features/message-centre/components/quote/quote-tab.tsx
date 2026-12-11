import { useRef, useState } from "react";
import { SAMPLE_VALUES } from "@shared/messages/details";
import { useQuoteMessage, useSaveQuoteMessage, useSendQuoteTest } from "../../api/use-quote-message";
import { isDirty } from "../../lib/dirty";
import {
  DAYS_ERROR,
  QUOTE_DETAIL_KEYS,
  QUOTE_MESSAGE_MAX,
  draftFromSettings,
  draftProblems,
  hasProblems,
  insertQuoteDetail,
  messageLength,
  previewText,
  testBlockedReason,
  toQuoteInput,
  whatsappNote,
  type QuoteDraft,
} from "../../lib/quote-message";
import { noteTemplateName } from "../../lib/quote-template-choice";
import { useRegisterDirty } from "../../state/dirty-guard";
import { useTabNavigation } from "../../state/tab-navigation";
import { useQuoteTemplateSettings } from "@/features/integrations/api/use-whatsapp-templates";
import type { MessageDetailKey, QuoteMessageSettings, TestSendResult } from "../../types";
import { CharCounter } from "../char-counter";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  CARD,
  CARD_PAD_EDITOR,
  ERROR_TEXT,
  FIELD_LABEL,
  H2,
  HELP,
  INPUT,
  LINK_BUTTON,
  MONO,
  NOTE_BOX,
  SETTING_ROW,
  SUBTITLE,
  TEXTAREA,
} from "../classes";
import { DetailChips } from "../detail-chips";
import { PhonePreview } from "../phone-preview";
import { StatusBanner } from "../status-banner";
import { Switch } from "../switch";
import { QuoteTemplateChooser } from "./quote-template-chooser";

type Outcome =
  | { kind: "saved" }
  | { kind: "test"; result: TestSendResult }
  | { kind: "error"; text: string };

function errorText(err: unknown, fallback: string): string {
  const e = err as { message?: string; response?: { data?: { message?: string } } } | null;
  return e?.response?.data?.message || e?.message || fallback;
}

interface QuoteEditorProps {
  settings: QuoteMessageSettings;
}

function QuoteEditor({ settings }: QuoteEditorProps) {
  const { goToTab } = useTabNavigation();
  const save = useSaveQuoteMessage();
  const test = useSendQuoteTest();
  const templateSettings = useQuoteTemplateSettings(true);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const saved = draftFromSettings(settings);
  const [edit, setEdit] = useState<QuoteDraft | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const draft = edit ?? saved;
  const dirty = edit !== null && isDirty(saved, edit);
  useRegisterDirty("quote", dirty);

  const problems = draftProblems(draft);
  const blocked = testBlockedReason(dirty, problems);
  const note = whatsappNote(noteTemplateName(templateSettings.data, settings.whatsappTemplate?.name ?? null));

  const change = (patch: Partial<QuoteDraft>) => {
    setEdit({ ...draft, ...patch });
    setOutcome(null);
  };

  const onPick = (key: MessageDetailKey) => {
    const el = textareaRef.current;
    const cursor = el?.selectionStart ?? draft.text.length;
    const next = insertQuoteDetail(draft.text, cursor, key);
    change({ text: next.text });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const onSave = async () => {
    if (hasProblems(problems)) return;
    setOutcome(null);
    try {
      await save.mutateAsync(toQuoteInput(draft));
      setEdit(null);
      setOutcome({ kind: "saved" });
    } catch (err) {
      setOutcome({ kind: "error", text: errorText(err, "Couldn't save the message. Please try again.") });
    }
  };

  const onTest = async () => {
    setOutcome(null);
    try {
      setOutcome({ kind: "test", result: await test.mutateAsync() });
    } catch (err) {
      setOutcome({ kind: "error", text: errorText(err, "The test message couldn't be sent. Please try again.") });
    }
  };

  const messageErrorId = "quote-message-error";
  const daysErrorId = "quote-days-error";

  return (
    <div className="flex flex-wrap items-start gap-[22px]" data-testid="quote-tab">
      <section aria-labelledby="ql" className={`${CARD} ${CARD_PAD_EDITOR} flex flex-1 basis-[560px] flex-col gap-4`} style={{ flexGrow: 1.4 }}>
        <div>
          <h2 id="ql" className={H2}>Quote link message</h2>
          <p className={SUBTITLE}>What the client gets when an agent sends a quote</p>
        </div>

        <div className={NOTE_BOX} data-testid="quote-whatsapp-note">
          {note.text}
          {note.templateName ? (
            <>
              {" "}
              <b className={MONO} style={{ fontWeight: 600 }} data-testid="quote-whatsapp-template-name">{note.templateName}</b>.
            </>
          ) : null}{" "}
          <button type="button" className={LINK_BUTTON} onClick={() => goToTab("templates")} data-testid="link-edit-whatsapp-templates">
            Edit it in WhatsApp templates
          </button>
          <QuoteTemplateChooser />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className={FIELD_LABEL}>
            Message
            <textarea
              ref={textareaRef}
              rows={6}
              value={draft.text}
              onChange={(e) => change({ text: e.target.value })}
              aria-invalid={problems.message !== null}
              aria-describedby={`quote-message-count${problems.message ? ` ${messageErrorId}` : ""}`}
              className={TEXTAREA}
              data-testid="textarea-quote-message"
            />
          </label>
          <div data-testid="quote-message-count">
            <CharCounter id="quote-message-count" count={messageLength(draft.text)} max={QUOTE_MESSAGE_MAX} unit="characters" />
          </div>
          {problems.message ? (
            <p id={messageErrorId} className={ERROR_TEXT} role="alert" data-testid="quote-message-error">
              {problems.message}
            </p>
          ) : null}
        </div>

        <div data-testid="quote-detail-chips">
          <DetailChips keys={QUOTE_DETAIL_KEYS} onPick={onPick} />
        </div>

        <div className="flex flex-col">
          <div className={SETTING_ROW} data-testid="quote-setting-sign-off">
            <span>
              <b className="font-medium">Sign off with the agent's name</b>
              <span className={`${HELP} block`}>The agent's name goes before the agency name at the end of the message.</span>
            </span>
            <Switch checked={draft.signOff} onChange={(next) => change({ signOff: next })} label="Sign off with the agent's name" />
          </div>
          <div className={`${SETTING_ROW} flex-wrap`} data-testid="quote-setting-days">
            <label htmlFor="quote-days" className="font-medium">
              Quote link works for, days
            </label>
            <input
              id="quote-days"
              type="text"
              inputMode="numeric"
              value={draft.days}
              onChange={(e) => change({ days: e.target.value })}
              aria-invalid={problems.days !== null}
              aria-describedby={problems.days ? daysErrorId : undefined}
              className={`${INPUT} w-20 text-right text-[15px]`}
              data-testid="input-quote-days"
            />
            {problems.days ? (
              <p id={daysErrorId} className={`${ERROR_TEXT} w-full text-right`} role="alert" data-testid="quote-days-error">
                {DAYS_ERROR}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" className={BTN_PRIMARY} disabled={!dirty || hasProblems(problems) || save.isPending} onClick={() => void onSave()} data-testid="button-save-quote-message">
            {save.isPending ? "Saving..." : "Save"}
          </button>
          <button type="button" className={BTN_SECONDARY} disabled={blocked !== null || test.isPending} title={blocked ?? undefined} onClick={() => void onTest()} data-testid="button-quote-test">
            {test.isPending ? "Sending..." : "Send me a test"}
          </button>
          {dirty && !hasProblems(problems) ? (
            <span className={HELP} data-testid="quote-unsaved">
              Unsaved changes. The test sends the saved message.
            </span>
          ) : null}
        </div>

        {outcome?.kind === "saved" ? <div data-testid="quote-saved"><StatusBanner>Saved.</StatusBanner></div> : null}
        {outcome?.kind === "error" ? <div data-testid="quote-error"><StatusBanner tone="error">{outcome.text}</StatusBanner></div> : null}
        {outcome?.kind === "test" && outcome.result.status === "sent" ? (
          <div data-testid="quote-test-sent"><StatusBanner>{outcome.result.message}</StatusBanner></div>
        ) : null}
        {outcome?.kind === "test" && outcome.result.status === "not_sent" ? (
          <p className={NOTE_BOX} role="status" data-testid="quote-test-not-sent">
            {outcome.result.message}
          </p>
        ) : null}
      </section>

      <section aria-label="Preview" className={`${CARD} ${CARD_PAD_EDITOR} min-w-0 flex-1 basis-[320px]`} data-testid="quote-preview">
        <div className="mb-2.5 text-[13px] font-semibold">Preview</div>
        <PhonePreview variant="plain" body={previewText(draft.text, draft.signOff)}>
          <div className="mt-1.5 max-w-[92%] overflow-hidden rounded-[12px] bg-white shadow-[0_1px_1px_rgba(0,0,0,.12)]" data-testid="quote-preview-card">
            <div className="h-[90px]" style={{ background: "linear-gradient(135deg, #FDE68A, #F59E0B 60%, #2D4262)" }} />
            <div className="px-3 py-2 text-[12px]">
              <b className="block font-semibold">Your {SAMPLE_VALUES.destination} holiday</b>
              Tap to view your quote
            </div>
          </div>
        </PhonePreview>
      </section>
    </div>
  );
}

/** Quote link message: one message for every channel, the WhatsApp rule, two settings, save and a test to yourself. */
export function QuoteTab() {
  const query = useQuoteMessage();
  if (query.isLoading) return <p className={HELP} data-testid="quote-loading">Loading the quote message...</p>;
  if (query.isError || !query.data) {
    return (
      <div className={`${CARD} ${CARD_PAD_EDITOR} flex flex-wrap items-center gap-3`} data-testid="quote-load-error">
        <p className={ERROR_TEXT}>The quote message couldn't be loaded.</p>
        <button type="button" className={BTN_SECONDARY} onClick={() => void query.refetch()} data-testid="button-quote-retry">
          Try again
        </button>
      </div>
    );
  }
  return <QuoteEditor settings={query.data} />;
}
