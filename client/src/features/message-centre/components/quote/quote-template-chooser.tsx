import { useMemo, useState } from "react";
import { useChannels } from "@/features/conversations";
import { useChannelHealth } from "@/features/integrations/api/use-channels-extra";
import { useQuoteTemplateSettings, useSaveQuoteTemplateSettings, useWhatsappTemplates } from "@/features/integrations/api/use-whatsapp-templates";
import { apiErrorMessage, channelName, connectedWhatsappChannels } from "@/features/integrations/lib/whatsapp-channels";
import { extractPlaceholders } from "@/features/integrations/lib/template-placeholders";
import type { TemplateVariableSource } from "@/features/integrations/types";
import { isDirty } from "../../lib/dirty";
import {
  NO_CHOICE,
  QUOTE_SOURCES,
  approvedTemplates,
  chooseTemplate,
  choiceProblem,
  savedChoice,
  savedOnOtherNumber,
  setMapping,
  templateKey,
  toTemplateSettings,
  type TemplateChoice,
} from "../../lib/quote-template-choice";
import { useRegisterDirty } from "../../state/dirty-guard";
import { Chip } from "../chip";
import { BTN_PRIMARY_SMALL, ERROR_TEXT, FIELD_TITLE, HELP, INPUT, MONO, NOTE_BOX, WARN_BOX } from "../classes";

/**
 * Which approved template carries the quote when the client's 24-hour window has closed. Uses the same endpoints and
 * mapping rules as the Integrations quote card it replaces. Saves on its own button.
 */
export function QuoteTemplateChooser() {
  const channels = useChannels(true);
  const health = useChannelHealth(true);
  const numbers = useMemo(() => connectedWhatsappChannels(channels.data, health.data), [channels.data, health.data]);
  const savedSettings = useQuoteTemplateSettings(true);
  const save = useSaveQuoteTemplateSettings();

  const [pickedNumber, setPickedNumber] = useState<string | null>(null);
  const number = numbers.find((c) => c.id === pickedNumber) ?? numbers.find((c) => c.id === savedSettings.data?.channelId) ?? numbers[0];
  const list = useWhatsappTemplates(number?.id ?? null);
  const approved = useMemo(() => approvedTemplates(list.data?.templates ?? []), [list.data]);

  const saved = savedSettings.data;
  const initial = useMemo<TemplateChoice>(() => (number ? savedChoice(saved, approved, number.id) : NO_CHOICE), [saved, approved, number]);
  const [edit, setEdit] = useState<TemplateChoice | null>(null);
  const choice = edit ?? initial;
  const dirty = edit !== null && isDirty(initial, edit);
  useRegisterDirty("quote-template", dirty);

  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const template = choice.key ? approved.find((t) => templateKey(t) === choice.key) : undefined;
  const placeholders = template ? extractPlaceholders(template.body_text) : [];
  const problem = choiceProblem(choice);
  const otherNumber = number ? savedOnOtherNumber(saved, number.id) : false;
  const loading = channels.isLoading || savedSettings.isLoading || list.isLoading;
  const failed = channels.isError || savedSettings.isError || list.isError;

  const onSave = async () => {
    if (!number) return;
    setMessage(null);
    try {
      await save.mutateAsync(toTemplateSettings(choice, approved, number.id));
      setEdit(null);
      setMessage({ tone: "ok", text: template ? "Quote template saved." : "Quote template cleared." });
    } catch (err) {
      setMessage({ tone: "error", text: apiErrorMessage(err, "Couldn't save the template.") });
    }
  };

  if (loading) return <p className={HELP} data-testid="quote-template-loading">Loading WhatsApp templates...</p>;
  if (failed) {
    return (
      <p className={HELP} data-testid="quote-template-error">
        Templates couldn't be loaded, so none can be chosen right now.
      </p>
    );
  }
  if (!number) {
    return (
      <p className={HELP} data-testid="quote-template-no-number">
        No WhatsApp number is connected, so there is no template to choose.
      </p>
    );
  }

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-[#E3E8EF] pt-3" data-testid="quote-template-chooser">
      {numbers.length > 1 ? (
        <div>
          <div className={FIELD_TITLE}>WhatsApp number</div>
          <div className="flex flex-wrap gap-1.5" data-testid="quote-template-numbers">
            {numbers.map((c) => (
              <Chip
                key={c.id}
                selected={c.id === number.id}
                onClick={() => {
                  setPickedNumber(c.id);
                  setEdit(null);
                }}
              >
                {channelName(c)}
              </Chip>
            ))}
          </div>
        </div>
      ) : null}

      {otherNumber ? (
        <p className={WARN_BOX} data-testid="quote-template-other-number">
          The saved quote template, <b>{saved?.templateName}</b>, is on a different number. Saving here replaces it.
        </p>
      ) : null}

      <div>
        <div className={FIELD_TITLE}>Quote template</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quote template" data-testid="quote-template-options">
          <Chip selected={choice.key === null} onClick={() => setEdit(chooseTemplate(null, approved, saved))}>
            None
          </Chip>
          {approved.map((t) => (
            <Chip key={t.id} mono selected={choice.key === templateKey(t)} onClick={() => setEdit(chooseTemplate(templateKey(t), approved, saved))}>
              {t.name}
            </Chip>
          ))}
        </div>
        {approved.length === 0 ? (
          <p className={`${HELP} mt-2`} data-testid="quote-template-no-approved">
            Only templates Meta has approved can be chosen. Request one in WhatsApp templates and wait for approval.
          </p>
        ) : (
          <p className={`${HELP} mt-2`}>Only templates Meta has approved can be chosen.</p>
        )}
      </div>

      {template && placeholders.length > 0 ? (
        <div className="flex flex-col gap-2" data-testid="quote-template-mapping">
          <div className={FIELD_TITLE}>What goes in each placeholder</div>
          {placeholders.map((p) => {
            const mapping = choice.mappings[p];
            if (!mapping) return null;
            return (
              <div key={p} className="flex flex-wrap items-center gap-2" data-testid={`quote-template-mapping-${p}`}>
                <code className={`${MONO} min-w-[52px] rounded-[10px] bg-[#F1F4F8] px-2 py-2.5 text-center text-[12px] font-semibold`}>{`{{${p}}}`}</code>
                <select
                  className={`${INPUT} w-[190px]`}
                  aria-label={`What goes in {{${p}}}`}
                  value={mapping.source}
                  data-testid={`select-quote-template-source-${p}`}
                  onChange={(e) => setEdit(setMapping(choice, p, { source: e.target.value as TemplateVariableSource }))}
                >
                  {QUOTE_SOURCES.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                {mapping.source === "custom" ? (
                  <input
                    type="text"
                    className={`${INPUT} min-w-[160px] flex-1`}
                    aria-label={`Fixed text for {{${p}}}`}
                    placeholder="Text to send"
                    maxLength={200}
                    value={mapping.text ?? ""}
                    data-testid={`input-quote-template-text-${p}`}
                    onChange={(e) => setEdit(setMapping(choice, p, { text: e.target.value }))}
                  />
                ) : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {template ? (
        <p className={NOTE_BOX} data-testid="quote-template-body">
          {template.body_text}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={BTN_PRIMARY_SMALL} disabled={!dirty || problem !== null || save.isPending} onClick={() => void onSave()} data-testid="button-save-quote-template">
          {save.isPending ? "Saving..." : "Save template"}
        </button>
        {dirty && problem ? (
          <span className={HELP} data-testid="quote-template-problem">
            {problem}
          </span>
        ) : dirty ? (
          <span className={HELP} data-testid="quote-template-unsaved">
            Unsaved changes
          </span>
        ) : null}
        {message ? (
          <span className={message.tone === "error" ? ERROR_TEXT : "text-[13px] font-semibold text-[#047857]"} role="status" data-testid="quote-template-message">
            {message.text}
          </span>
        ) : null}
      </div>
    </div>
  );
}
