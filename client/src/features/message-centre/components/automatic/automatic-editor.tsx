import { useMemo, useState } from "react";
import { useChannels } from "@/features/conversations";
import { useChannelHealth } from "@/features/integrations/api/use-channels-extra";
import { channelName, connectedWhatsappChannels } from "@/features/integrations/lib/whatsapp-channels";
import { useAutoUpcoming, useSendAutoTest, useUpdateAutoMessage } from "../../api/use-auto-messages";
import { useMessageTemplates } from "../../api/use-templates";
import { apiErrorMessage } from "../../lib/api-error";
import {
  APPROVED_ONLY_NOTE,
  SMS_BODY_MAX,
  chipViews,
  daysLabel,
  draftFromItem,
  draftProblems,
  editorFields,
  hasProblems,
  hasTestSend,
  showsSendAs,
  STAFF_DEFAULT_WORDING,
  STAFF_MERGE_HINT,
  isStaffSentKey,
  timingText,
  toUpdate,
  testBlockedReason,
  upcomingView,
  type AutoDraft,
  type ChipSource,
} from "../../lib/auto-messages";
import { isDirty } from "../../lib/dirty";
import { useRegisterDirty } from "../../state/dirty-guard";
import { useTabNavigation } from "../../state/tab-navigation";
import type { AutoMessageItem, TestSendResult } from "../../types";
import { CharCounter } from "../char-counter";
import { Chip } from "../chip";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  ERROR_TEXT,
  FIELD_LABEL,
  FIELD_TITLE,
  HELP,
  INPUT,
  LINK_BUTTON,
  NOTE_BOX,
  TEXTAREA,
} from "../classes";
import { Segmented } from "../segmented";
import { StatusBanner } from "../status-banner";

type Outcome = { kind: "saved" } | { kind: "test"; result: TestSendResult } | { kind: "error"; text: string };

const SEND_AS_OPTIONS = [
  { value: "shop", label: "The shop" },
  { value: "agent", label: "The client's agent" },
] as const;

interface TemplateChipsProps {
  item: AutoMessageItem;
  draft: AutoDraft;
  onPick: (template: AutoDraft["template"]) => void;
}

/** Approved-only template chips for one WhatsApp number. Not-approved templates show dimmed with their status. */
function TemplateChips({ item, draft, onPick }: TemplateChipsProps) {
  const { goToTab } = useTabNavigation();
  const channels = useChannels(true);
  const health = useChannelHealth(true);
  const numbers = useMemo(() => connectedWhatsappChannels(channels.data, health.data), [channels.data, health.data]);
  const [pickedNumber, setPickedNumber] = useState<string | null>(null);
  const number = numbers.find((c) => c.id === pickedNumber) ?? numbers.find((c) => c.id === item.template?.channelId) ?? numbers[0];
  const list = useMessageTemplates(number?.id ?? null);

  const sources = useMemo<ChipSource[]>(
    () =>
      (list.data?.items ?? [])
        .filter((t) => t.liveTemplateId !== null)
        .map((t) => ({ name: t.name, language: t.language, status: t.status, hasDetails: t.details !== null })),
    [list.data],
  );
  const chips = number ? chipViews(sources, draft.template, number.id) : [];
  const needsDetails = chips.some((c) => c.disabled && c.title?.startsWith("Set what goes"));

  if (channels.isLoading || (number && list.isLoading)) {
    return <p className={HELP} data-testid="auto-templates-loading">Loading WhatsApp templates...</p>;
  }
  if (!number) {
    return (
      <p className={HELP} data-testid="auto-templates-no-number">
        No WhatsApp number is connected, so there is no template to choose.
      </p>
    );
  }
  if (list.isError) {
    return (
      <p className={HELP} data-testid="auto-templates-error">
        Templates couldn't be loaded, so none can be chosen right now.
      </p>
    );
  }

  return (
    <div data-testid="auto-template-chooser">
      <div className={FIELD_TITLE}>WhatsApp template</div>
      {numbers.length > 1 ? (
        <div className="mb-2" data-testid="auto-template-numbers">
          <Segmented
            ariaLabel="WhatsApp number"
            value={number.id}
            options={numbers.map((c) => ({ value: c.id, label: channelName(c) }))}
            onChange={setPickedNumber}
          />
        </div>
      ) : null}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="WhatsApp template" data-testid="auto-template-options">
        {chips.map((c) => (
          <span key={c.id} data-testid={`auto-template-chip-${c.id}`} data-disabled={c.disabled} data-selected={c.selected}>
            <Chip mono selected={c.selected} disabled={c.disabled} title={c.title} onClick={() => {
              const t = sources.find((s) => `${s.name}::${s.language}` === c.id);
              if (t) onPick({ name: t.name, language: t.language, channelId: number.id });
            }}>
              {c.label}
            </Chip>
          </span>
        ))}
      </div>
      <p className={`${HELP} mt-2`} data-testid="auto-approved-only-note">{APPROVED_ONLY_NOTE}</p>
      {chips.length === 0 ? (
        <p className={`${HELP} mt-1`} data-testid="auto-no-templates">
          There are no templates on this number yet. Request one in WhatsApp templates.
        </p>
      ) : null}
      {needsDetails ? (
        <p className={`${HELP} mt-1`} data-testid="auto-needs-details">
          A template that is greyed out has details that were never set here.{" "}
          <button type="button" className={LINK_BUTTON} onClick={() => goToTab("templates")} data-testid="link-auto-set-details">
            Set them in WhatsApp templates
          </button>
        </p>
      ) : null}
    </div>
  );
}

function ComingUp({ item }: { item: AutoMessageItem }) {
  const upcoming = useAutoUpcoming(item.key);
  let body;
  if (upcoming.isLoading) body = <p className={HELP} data-testid="auto-upcoming-loading">Loading...</p>;
  else if (upcoming.isError || !upcoming.data) {
    body = (
      <p className={HELP} data-testid="auto-upcoming-error">
        What is coming up couldn't be loaded.
      </p>
    );
  } else {
    const view = upcomingView(upcoming.data);
    if (view.kind === "rows") {
      body = (
        <div data-testid="auto-upcoming-rows">
          {view.rows.map((r, i) => (
            <div key={`${r.who}-${r.when}-${i}`} className="border-t border-[#F1F4F8] py-2.5" data-testid={`auto-upcoming-row-${i}`}>
              <b className="font-medium">{r.who}</b>
              <div className="text-[12px] text-[#4B5563]">{r.when}</div>
            </div>
          ))}
        </div>
      );
    } else {
      body = (
        <p className={HELP} data-testid={view.kind === "event" ? "auto-upcoming-event" : "auto-upcoming-empty"}>
          {view.text}
        </p>
      );
    }
  }
  return (
    <div className="min-w-0 flex-[1_1_280px]" data-testid="auto-upcoming">
      <div className="mb-2.5 text-[13px] font-semibold">Coming up</div>
      {body}
    </div>
  );
}

interface AutomaticEditorProps {
  item: AutoMessageItem;
  channel: "whatsapp" | "sms";
  /** Asks to close the pop-up (which asks first when something is unsaved). */
  onClose: () => void;
}

/** The edit form for one message, shown in the editor pop-up. Remount it (key) for another message. */
export function AutomaticEditor({ item, channel, onClose }: AutomaticEditorProps) {
  const update = useUpdateAutoMessage();
  const test = useSendAutoTest();
  const fields = editorFields(item, channel);
  const staffSent = isStaffSentKey(item.key);
  const saved = draftFromItem(item);
  const [edit, setEdit] = useState<AutoDraft | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const draft = edit ?? saved;
  const dirty = edit !== null && isDirty(saved, edit);
  useRegisterDirty("automatic", dirty);

  const problems = draftProblems(item, draft, fields);
  const blocked = testBlockedReason(dirty, problems);
  const change = (patch: Partial<AutoDraft>) => {
    setEdit({ ...draft, ...patch });
    setOutcome(null);
  };

  const onSave = async () => {
    if (hasProblems(problems)) return;
    const input = toUpdate(item, draft, fields);
    if (!input) return;
    setOutcome(null);
    try {
      await update.mutateAsync({ key: item.key, input });
      setEdit(null);
      setOutcome({ kind: "saved" });
    } catch (err) {
      setOutcome({ kind: "error", text: apiErrorMessage(err, "Couldn't save the message. Please try again.") });
    }
  };

  const onTest = async () => {
    setOutcome(null);
    try {
      setOutcome({ kind: "test", result: await test.mutateAsync(item.key) });
    } catch (err) {
      setOutcome({ kind: "error", text: apiErrorMessage(err, "The test message couldn't be sent. Please try again.") });
    }
  };

  return (
    <div className="flex min-w-0 flex-wrap gap-6" data-testid="auto-editor" data-key={item.key}>
      <div className="flex min-w-0 flex-[1.3_1_380px] flex-col gap-3.5">
        {fields.days ? (
          <div className="flex flex-wrap items-end gap-3.5">
            <label className={FIELD_LABEL}>
              {daysLabel(item.timing)}
              <input
                type="text"
                inputMode="numeric"
                value={draft.days}
                onChange={(e) => change({ days: e.target.value })}
                aria-invalid={problems.days !== null}
                aria-describedby={problems.days ? "auto-days-error" : undefined}
                className={`${INPUT} w-[90px] text-[15px]`}
                data-testid="input-auto-days"
              />
            </label>
            <div className="flex min-h-[44px] items-center text-[13px] text-[#374151]" data-testid="auto-trigger-text">
              {timingText(item.timing)}
            </div>
            {problems.days ? (
              <p id="auto-days-error" className={`${ERROR_TEXT} w-full`} role="alert" data-testid="auto-days-error">
                {problems.days}
              </p>
            ) : null}
          </div>
        ) : null}

        {fields.chips ? <TemplateChips item={item} draft={draft} onPick={(template) => change({ template })} /> : null}

        {fields.textarea ? (
          <div className="flex flex-col gap-1.5">
            <label className={FIELD_LABEL}>
              {staffSent ? "Text message wording (used when WhatsApp can't be used)" : "Message"}
              <textarea
                rows={4}
                value={draft.smsBody}
                maxLength={SMS_BODY_MAX}
                placeholder={staffSent ? STAFF_DEFAULT_WORDING[item.key] : undefined}
                onChange={(e) => change({ smsBody: e.target.value })}
                aria-invalid={problems.message !== null}
                aria-describedby={`auto-message-count${problems.message ? " auto-message-error" : ""}`}
                className={TEXTAREA}
                data-testid="textarea-auto-message"
              />
            </label>
            <div data-testid="auto-message-count">
              <CharCounter id="auto-message-count" count={draft.smsBody.length} max={SMS_BODY_MAX} unit="characters" />
            </div>
            {problems.message ? (
              <p id="auto-message-error" className={ERROR_TEXT} role="alert" data-testid="auto-message-error">
                {problems.message}
              </p>
            ) : null}
            {staffSent ? (
              <p className={HELP} data-testid="auto-staff-hint">
                Leave it blank to use the built-in wording. {STAFF_MERGE_HINT}
              </p>
            ) : null}
          </div>
        ) : null}

        {item.key === "portal_sign_in" && channel === "sms" ? (
          <p className={NOTE_BOX} data-testid="auto-sign-in-sms-note">
            The sign-in link goes out as a plain text message with the link in it.
          </p>
        ) : null}

        {item.key === "portal_sign_in" ? (
          <p className={NOTE_BOX} data-testid="auto-sign-in-lifetime-note">
            This message is used for both PIN resets and sign-in links your team sends. Don&apos;t state how long the link lasts in the template.
          </p>
        ) : null}

        {showsSendAs(item.key) ? (
          <div>
            <div className={FIELD_TITLE}>Send as</div>
            <div data-testid="auto-send-as">
              <Segmented ariaLabel="Send as" value={draft.sendAs} options={SEND_AS_OPTIONS} onChange={(sendAs) => change({ sendAs })} />
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={!dirty || hasProblems(problems) || update.isPending}
            onClick={() => void onSave()}
            data-testid="button-save-auto"
          >
            {update.isPending ? "Saving..." : "Save"}
          </button>
          {hasTestSend(item.key) ? (
            <button
              type="button"
              className={BTN_SECONDARY}
              disabled={blocked !== null || test.isPending}
              title={blocked ?? undefined}
              onClick={() => void onTest()}
              data-testid="button-auto-test"
            >
              {test.isPending ? "Sending..." : "Send me a test"}
            </button>
          ) : null}
          <button type="button" className={BTN_SECONDARY} onClick={onClose} data-testid="button-auto-close">
            {dirty ? "Cancel" : "Close"}
          </button>
          {dirty && !hasProblems(problems) && hasTestSend(item.key) ? (
            <span className={HELP} data-testid="auto-unsaved">
              Unsaved changes. The test sends the saved message.
            </span>
          ) : null}
        </div>

        {outcome?.kind === "saved" ? <div data-testid="auto-saved"><StatusBanner>Saved.</StatusBanner></div> : null}
        {outcome?.kind === "error" ? <div data-testid="auto-error"><StatusBanner tone="error">{outcome.text}</StatusBanner></div> : null}
        {outcome?.kind === "test" && outcome.result.status === "sent" ? (
          <div data-testid="auto-test-sent"><StatusBanner>{outcome.result.message}</StatusBanner></div>
        ) : null}
        {outcome?.kind === "test" && outcome.result.status === "not_sent" ? (
          <p className={NOTE_BOX} role="status" data-testid="auto-test-not-sent">
            {outcome.result.message}
          </p>
        ) : null}
      </div>

      {staffSent ? null : <ComingUp item={item} />}
    </div>
  );
}
