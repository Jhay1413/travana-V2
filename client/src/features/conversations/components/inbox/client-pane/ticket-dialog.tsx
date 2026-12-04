import { useState } from "react";
import type { ReactNode } from "react";
import { CreateTicketDialog } from "@/features/tickets";

export interface ClientTicketDialog {
  open(): void;
  dialog: ReactNode;
}

/**
 * Create-ticket wiring for the inbox client pane: opens the new ticket form
 * pre-filled with the conversation's client. Renders nothing until a client id
 * is provided.
 */
export function useClientTicketDialog(clientId: string | null | undefined): ClientTicketDialog {
  const [isOpen, setIsOpen] = useState(false);

  const dialog = clientId ? <CreateTicketDialog open={isOpen} onOpenChange={setIsOpen} initialClientId={clientId} /> : null;

  return { open: () => setIsOpen(true), dialog };
}
