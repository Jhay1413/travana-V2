import { useEffect, useState } from "react";
import type { TripOptionsResponse } from "@shared/trip-explorer/trip-explorer.contract";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { AMBER_BUTTON, FOCUS, OUTLINE_BUTTON } from "../styles";

interface ReassignDialogProps {
  open: boolean;
  agents: TripOptionsResponse["agents"];
  /** Distinct deals behind the ticked rows. */
  dealCount: number;
  pending: boolean;
  error: string | null;
  onConfirm: (agentId: string) => void;
  onClose: () => void;
}

/** Small dialog: pick the agent the ticked deals move to. */
export function ReassignDialog({ open, agents, dealCount, pending, error, onConfirm, onClose }: ReassignDialogProps) {
  const [agentId, setAgentId] = useState("");
  useEffect(() => {
    if (open) setAgentId("");
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="max-w-sm" data-testid="dialog-trip-reassign">
        <DialogHeader>
          <DialogTitle>Reassign agent</DialogTitle>
          <DialogDescription>
            {dealCount === 1 ? "Move 1 deal to another agent." : `Move ${dealCount} deals to another agent.`}
          </DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-1.5 text-xs font-semibold text-[#374151]">
          New agent
          <select
            value={agentId}
            onChange={(e) => setAgentId(e.target.value)}
            className={cn("h-11 rounded-xl border border-[#CBD5E1] bg-white px-3 text-sm font-normal text-[#111827]", FOCUS)}
            data-testid="select-trip-reassign-agent"
          >
            <option value="">Choose an agent</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        {error && (
          <p role="alert" className="m-0 text-sm font-semibold text-[#B91C1C]" data-testid="text-trip-reassign-error">
            {error}
          </p>
        )}
        <DialogFooter className="gap-2">
          <button type="button" onClick={onClose} className={cn(OUTLINE_BUTTON, "h-11 rounded-xl px-4")}>
            Cancel
          </button>
          <button
            type="button"
            disabled={!agentId || pending}
            onClick={() => onConfirm(agentId)}
            className={cn(AMBER_BUTTON, "h-11 rounded-xl px-4")}
            data-testid="button-trip-reassign-confirm"
          >
            {pending ? "Moving…" : "Move deals"}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
