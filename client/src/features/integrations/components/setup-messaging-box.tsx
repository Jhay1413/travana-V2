import { useSetUpMessaging } from "../api/use-channels-extra";
import { BTN_AMBER, PAGE_CARD } from "./page-classes";

/** Shown while the agency has no messaging workspace (sign-up's one attempt to create it did not work). */
export function SetupMessagingBox({ canWrite }: { canWrite: boolean }) {
  const setUp = useSetUpMessaging();
  return (
    <section className={`${PAGE_CARD} flex flex-col items-start gap-3 p-[22px]`} data-testid="integrations-not-provisioned">
      <p className="m-0 text-[13px] text-[#4B5563]">
        {canWrite
          ? "Your messaging workspace isn't set up yet. Set it up to connect WhatsApp, Messenger, Instagram and Telegram."
          : "Your messaging workspace isn't set up yet. Ask your agency admin to set it up."}
      </p>
      {canWrite && (
        <button type="button" className={BTN_AMBER} disabled={setUp.isPending} onClick={() => setUp.mutate()} data-testid="button-setup-messaging">
          {setUp.isPending ? "Setting up…" : "Set up messaging"}
        </button>
      )}
      {setUp.isError && (
        <p role="alert" className="m-0 text-[13px] text-[#B91C1C]" data-testid="text-setup-messaging-error">
          {setUp.error.message}
        </p>
      )}
    </section>
  );
}
