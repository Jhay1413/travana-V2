import { Link } from "wouter";
import { NOTE_COLOR } from "@/features/message-centre";
import { useAutoMessages } from "@/features/message-centre";
import { whatItDoes } from "../../lib/what-it-does";
import { LINK_AMBER } from "../page-classes";

/**
 * "What it does": a plain list. On WhatsApp each automatic message shows its real state (read from the Messages page's
 * own data) and the section ends with a link to change them there.
 */
export function WhatItDoes({ type }: { type: string }) {
  const whatsapp = type === "whatsapp";
  // Only WhatsApp reads the messages; the query is created for it alone.
  return whatsapp ? <WhatsappDoes /> : <PlainDoes type={type} />;
}

function Rows({ rows }: { rows: ReturnType<typeof whatItDoes> }) {
  return (
    <>
      {rows.map((r) => (
        <div key={r.key} className="flex items-center justify-between gap-3 border-t border-[#F1F4F8] py-2" data-testid={`does-row-${r.key}`}>
          <span className="text-[13px]">{r.label}</span>
          {r.note && (
            <span className="text-[12px] font-semibold" style={{ color: NOTE_COLOR[r.note.tone] }} data-testid={`does-note-${r.key}`} data-tone={r.note.tone}>
              {r.note.text}
            </span>
          )}
        </div>
      ))}
    </>
  );
}

function PlainDoes({ type }: { type: string }) {
  return (
    <div data-testid="integrations-what-it-does">
      <div className="mb-1 text-[13px] font-semibold">What it does</div>
      <Rows rows={whatItDoes(type, undefined)} />
    </div>
  );
}

function WhatsappDoes() {
  const view = useAutoMessages();
  return (
    <div data-testid="integrations-what-it-does">
      <div className="mb-1 text-[13px] font-semibold">What it does</div>
      <Rows rows={whatItDoes("whatsapp", view.data)} />
      <div className="border-t border-[#F1F4F8] pt-2.5">
        <Link href="/agency/messages" className={LINK_AMBER} data-testid="link-open-messages">
          Change these on the Messages page
        </Link>
      </div>
    </div>
  );
}
