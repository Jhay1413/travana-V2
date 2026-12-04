import type { Transaction } from "@/features/quote/types";
import { NextTaskRow } from "@/components/shared/next-task-row";
import { nextTaskRowProps } from "@/features/pipeline/lib/deal-meta";

/** Next-task row on a card: thin wrapper mapping a transaction onto the shared NextTaskRow. */
export function DealCardTask({ transaction: t, onAddTask, onEditTask }: { transaction: Transaction; onAddTask: () => void; onEditTask?: () => void }) {
  return (
    <NextTaskRow
      {...nextTaskRowProps(t.next_task)}
      priority={t.next_task?.priority}
      onAddTask={onAddTask}
      onEditTask={t.next_task?.id ? onEditTask : undefined}
      testId={`next-task-${t.id}`}
    />
  );
}
