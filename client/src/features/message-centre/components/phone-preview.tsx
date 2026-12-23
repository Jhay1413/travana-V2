import type { ReactNode } from "react";
import { BUBBLE, PHONE_PLAIN, PHONE_WHATSAPP } from "./classes";

interface PhonePreviewProps {
  /** Bold line at the top of the bubble. Hidden when empty. */
  header?: string | null;
  /** The message, with details already filled in. Line breaks are kept. */
  body: string;
  /** Small grey line under the message. Hidden when empty. */
  footer?: string | null;
  /** Text of the button under the bubble. Hidden when empty. */
  button?: string | null;
  /** Time shown in the bubble. Defaults to the current time. */
  time?: string;
  /** whatsapp (beige background, default) or plain (grey, for text and chat messages). */
  variant?: "whatsapp" | "plain";
  /** Anything to show under the bubble, for example the quote link card. */
  children?: ReactNode;
}

function nowLabel(): string {
  return new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** A phone with one message bubble, as the client will see it. */
export function PhonePreview({ header, body, footer, button, time, variant = "whatsapp", children }: PhonePreviewProps) {
  return (
    <div className={variant === "whatsapp" ? PHONE_WHATSAPP : PHONE_PLAIN} data-testid="phone-preview">
      <div className={BUBBLE}>
        {header ? <b className="mb-1 block font-bold">{header}</b> : null}
        <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{body || " "}</div>
        {footer ? <div className="mt-1.5 text-[11px] text-[#6B7280]">{footer}</div> : null}
        <div className="mt-0.5 text-right text-[10px] text-[#6B7280]">{time ?? nowLabel()}</div>
      </div>
      {button ? (
        <div className="mt-1 max-w-[92%] rounded-[10px] bg-white p-[9px] text-center text-[13px] font-semibold text-[#0E7490]">{button}</div>
      ) : null}
      {children}
    </div>
  );
}
