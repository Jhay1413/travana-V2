import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { PRIMARY_ACTION } from "@/features/pipeline/shared/button-styles";
import { cn } from "@/lib/utils";
import { CARD, CARD_PRIMARY } from "./classes";

/** Points managers at the Messages page, which now owns WhatsApp templates and automatic messages. */
export function MessagesMovedCard() {
  return (
    <section className={cn(CARD, "sm:flex-row sm:items-center sm:justify-between")} data-testid="integrations-messages-moved">
      <div className="min-w-0">
        <h2 className="text-[14px] font-semibold xl:text-[15px]">WhatsApp templates and automatic messages have moved</h2>
        <p className="mt-0.5 text-[13px] text-social-muted xl:text-[14px]">Manage them on the Messages page.</p>
      </div>
      <Button asChild className={cn(PRIMARY_ACTION, CARD_PRIMARY, "shrink-0")}>
        <Link href="/agency/messages" data-testid="link-open-messages">
          Open Messages
        </Link>
      </Button>
    </section>
  );
}
