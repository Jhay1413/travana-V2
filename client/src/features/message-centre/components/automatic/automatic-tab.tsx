import { useRef, useState } from "react";
import { ConfirmDialog } from "@/features/team";
import { useAutoMessages, useSetAutoSwitch, useSetQuietHours, useUpdateAutoMessage } from "../../api/use-auto-messages";
import { apiErrorMessage, readApiError } from "../../lib/api-error";
import { AGENCY_WIDE_NOTE, SCHEDULER_OFF_LINE, channelCarrierKey, refusalText, splitItems } from "../../lib/auto-messages";
import { useDiscardGuard } from "../../state/dirty-guard";
import type { AutoMessageKey } from "../../types";
import { BTN_SECONDARY, CARD, CARD_PAD_EDITOR, ERROR_TEXT, FIELD_TITLE, H2, HELP, SUBTITLE, WARN_BOX } from "../classes";
import { Segmented } from "../segmented";
import { Switch } from "../switch";
import { AutomaticEditorDialog } from "./automatic-editor-dialog";
import { AutomaticTable } from "./automatic-table";
import { StaffSentTable } from "./staff-sent-table";

const CHANNEL_OPTIONS = [
  { value: "whatsapp", label: "WhatsApp" },
  { value: "sms", label: "Text message" },
] as const;

type Channel = (typeof CHANNEL_OPTIONS)[number]["value"];

type RowErrors = Partial<Record<AutoMessageKey, string>>;

/** Automatic messages: quiet hours, the agency-wide channel, the table of every message and the edit pop-up. */
export function AutomaticTab() {
  const query = useAutoMessages();
  const setSwitch = useSetAutoSwitch();
  const setQuiet = useSetQuietHours();
  const updateChannel = useUpdateAutoMessage();
  const guard = useDiscardGuard();

  const [editing, setEditing] = useState<AutoMessageKey | null>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const [rowErrors, setRowErrors] = useState<RowErrors>({});
  const [busyKey, setBusyKey] = useState<AutoMessageKey | null>(null);
  const [topError, setTopError] = useState<string | null>(null);
  // The channel stays after the dialog shuts, so its wording does not change while it fades out.
  const [channelAsk, setChannelAsk] = useState<{ channel: Channel; open: boolean }>({ channel: "sms", open: false });

  if (query.isLoading) return <p className={HELP} data-testid="auto-loading">Loading the automatic messages...</p>;
  if (query.isError || !query.data) {
    return (
      <div className={`${CARD} ${CARD_PAD_EDITOR} flex flex-wrap items-center gap-3`} data-testid="auto-load-error">
        <p className={ERROR_TEXT}>The automatic messages couldn't be loaded.</p>
        <button type="button" className={BTN_SECONDARY} onClick={() => void query.refetch()} data-testid="button-auto-retry">
          Try again
        </button>
      </div>
    );
  }

  const view = query.data;
  // The staff-sent balance reminders sit in their own group below the table (no switch, no timing).
  const { automatic, staffSent } = splitItems(view.items);
  const current = view.items.find((i) => i.key === editing) ?? null;

  const onEdit = (key: AutoMessageKey, opener: HTMLButtonElement) => {
    openerRef.current = opener;
    setEditing(key);
  };

  const onSwitch = async (key: AutoMessageKey, on: boolean) => {
    setTopError(null);
    setRowErrors((e) => ({ ...e, [key]: undefined }));
    setBusyKey(key);
    try {
      await setSwitch.mutateAsync({ key, on });
    } catch (err) {
      const { status, message } = readApiError(err);
      const reason = refusalText(status, message ?? undefined) ?? apiErrorMessage(err, "Couldn't change this message. Please try again.");
      setRowErrors((e) => ({ ...e, [key]: reason }));
    } finally {
      setBusyKey(null);
    }
  };

  const onQuiet = async (on: boolean) => {
    setTopError(null);
    try {
      await setQuiet.mutateAsync(on);
    } catch (err) {
      setTopError(apiErrorMessage(err, "Couldn't change quiet hours. Please try again."));
    }
  };

  // The channel is agency-wide, so it is asked about before it is saved.
  const onChannel = (channel: Channel) => {
    if (channel !== view.channel) setChannelAsk({ channel, open: true });
  };

  const closeChannelAsk = () => setChannelAsk((ask) => ({ ...ask, open: false }));

  const saveChannel = async (channel: Channel) => {
    closeChannelAsk();
    if (channel === view.channel) return;
    const carrier = channelCarrierKey(automatic, view.channel);
    if (!carrier) return;
    setTopError(null);
    try {
      await updateChannel.mutateAsync({ key: carrier, input: { channel } });
    } catch (err) {
      setTopError(apiErrorMessage(err, "Couldn't change the channel. Please try again."));
    }
  };

  return (
    <div className="flex flex-col gap-[22px]" data-testid="automatic-tab">
      {!view.schedulerEnabled ? (
        <p className={WARN_BOX} role="status" data-testid="auto-scheduler-off">
          {SCHEDULER_OFF_LINE}
        </p>
      ) : null}

      <section aria-labelledby="auto-heading" className={`${CARD} ${CARD_PAD_EDITOR}`}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="auto-heading" className={H2}>Automatic messages</h2>
            <p className={SUBTITLE}>Sent by Travana on its own when something happens on a booking</p>
          </div>
          <div className="flex items-center gap-3 rounded-[12px] border border-[#E3E8EF] bg-[#F8FAFC] px-3.5 py-2" data-testid="auto-quiet-hours">
            <span>
              <b className="text-[13px] font-semibold">Quiet hours</b>
              <span className="block text-[12px] text-[#4B5563]">Nothing sends between 9pm and 8am</span>
            </span>
            <span className={setQuiet.isPending ? "pointer-events-none opacity-70" : undefined} data-testid="auto-quiet-switch" data-checked={view.quietHours.on}>
              <Switch checked={view.quietHours.on} onChange={(next) => void onQuiet(next)} label="Quiet hours" />
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2" data-testid="auto-send-on">
          <div>
            <div className={FIELD_TITLE}>Send on</div>
            <div data-testid="auto-channel-segmented">
              <Segmented
                ariaLabel="Send on"
                value={view.channel}
                options={CHANNEL_OPTIONS.map((o) => ({ ...o, disabled: updateChannel.isPending }))}
                onChange={onChannel}
              />
            </div>
          </div>
          <p className={`${HELP} mt-5`} data-testid="auto-send-on-note">{AGENCY_WIDE_NOTE}</p>
          {updateChannel.isPending ? (
            <p className={`${HELP} mt-5`} role="status" data-testid="auto-channel-saving">
              Saving...
            </p>
          ) : null}
        </div>
        {topError ? (
          <p className={`${ERROR_TEXT} mt-2`} role="alert" data-testid="auto-top-error">
            {topError}
          </p>
        ) : null}

        <AutomaticTable
          items={automatic}
          channel={view.channel}
          selectedKey={current?.key ?? null}
          rowErrors={rowErrors}
          busyKey={busyKey}
          onSwitch={(key, on) => void onSwitch(key, on)}
          onEdit={onEdit}
        />

        <StaffSentTable items={staffSent} selectedKey={current?.key ?? null} onEdit={onEdit} />
      </section>

      <ConfirmDialog
        open={channelAsk.open}
        title={`Send every automatic message by ${channelAsk.channel === "sms" ? "text message" : "WhatsApp"}?`}
        confirmLabel="Change"
        onConfirm={() => void saveChannel(channelAsk.channel)}
        onClose={closeChannelAsk}
        testId="auto-channel-confirm"
      >
        This changes how all automatic messages to customers are sent.
      </ConfirmDialog>

      {current ? (
        <AutomaticEditorDialog
          key={current.key}
          item={current}
          channel={view.channel}
          onClose={() => guard(() => setEditing(null))}
          onReturnFocus={() => openerRef.current?.focus()}
        />
      ) : null}
    </div>
  );
}
