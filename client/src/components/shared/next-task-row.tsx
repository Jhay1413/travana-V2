import { CalendarDays, ExternalLink, Pencil, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatDueDateTime, isDueToday } from "@/lib/task-due-format";
import { AMBER_LINK } from "@/components/shared/link-styles";
import { TaskPriorityPill } from "@/features/tasks/components/shared/task-priority-pill";
import type { TaskPriority } from "@/features/tasks/lib/task-priority";

export interface NextTaskRowProps {
  title: string | null;
  dueDate: string | null;
  size?: "card" | "drawer";
  onAddTask?: () => void;
  /** Shows a small pencil on a task row that opens the task for editing. */
  onEditTask?: () => void;
  /** Shows a right-aligned link on a task row that runs this (e.g. opens the quote / deal). */
  onOpenQuote?: () => void;
  /** Label for the link (default "View quote"). */
  quoteLabel?: string;
  testId?: string;
  /** Task priority; shown as a small pill unless it is medium (the default). */
  priority?: TaskPriority | null;
}

/** "Next task" box: the task with a "Today" pill, or a dashed "No task scheduled" prompt. */
export function NextTaskRow({ title, dueDate, size = "card", onAddTask, onEditTask, onOpenQuote, quoteLabel = "View quote", testId, priority }: NextTaskRowProps) {
  const drawer = size === "drawer";
  const hasTask = title !== null || dueDate !== null;

  if (hasTask) {
    return (
      <div
        className={cn(
          "flex items-center bg-pipeline-task-bg",
          drawer ? "gap-3 rounded-xl px-3 py-2.5" : "gap-[9px] rounded-[10px] px-2.5 py-2",
        )}
        data-testid={testId}
      >
        <CalendarDays className={cn("shrink-0 text-stage-quoted-dot", drawer ? "h-[17px] w-[17px]" : "h-4 w-4")} strokeWidth={2} />
        <div className="min-w-0 flex-1">
          <div className={cn("line-clamp-2 font-semibold leading-[1.3]", drawer ? "text-[13px]" : "text-[12.5px]")}>
            {title || "Untitled task"}
          </div>
          <div className="whitespace-nowrap text-[12px] text-social-muted">{formatDueDateTime(dueDate)}</div>
        </div>
        <TaskPriorityPill priority={priority} testId={testId ? `${testId}-priority` : undefined} />
        {isDueToday(dueDate) && (
          <span className="whitespace-nowrap rounded-full bg-ticket-amber-bg px-2 py-px text-[11px] font-semibold text-ticket-amber-fg">Today</span>
        )}
        {onEditTask && (
          <button
            type="button"
            aria-label="Edit task"
            title="Edit task"
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-social-muted hover:bg-black/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            onClick={(e) => { e.stopPropagation(); onEditTask(); }}
            data-testid={testId ? `${testId}-edit` : undefined}
          >
            <Pencil className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        )}
        {onOpenQuote && (
          <button
            type="button"
            className={cn(AMBER_LINK, "ml-auto inline-flex items-center gap-1")}
            onClick={(e) => { e.stopPropagation(); onOpenQuote(); }}
          >
            {quoteLabel}<ExternalLink className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex items-center gap-2 border-[1.5px] border-dashed border-pipeline-notask-border bg-pipeline-notask-bg text-[12.5px] font-medium text-ticket-amber-fg",
        drawer ? "rounded-xl px-3 py-2.5" : "rounded-[10px] px-2.5 py-[9px]",
      )}
      data-testid={testId}
    >
      <TriangleAlert className="h-[15px] w-[15px] shrink-0" strokeWidth={2} />
      <span className="flex-1 whitespace-nowrap">No task scheduled</span>
      {onAddTask &&
        (drawer ? (
          <button
            type="button"
            className="h-[34px] rounded-[10px] border border-social-border bg-card px-3.5 text-[13px] font-semibold text-foreground hover:bg-muted"
            onClick={(e) => { e.stopPropagation(); onAddTask(); }}
            data-testid={testId ? `${testId}-add` : undefined}
          >
            + Add task
          </button>
        ) : (
          <button
            type="button"
            className={AMBER_LINK}
            onClick={(e) => { e.stopPropagation(); onAddTask(); }}
            data-testid={testId ? `${testId}-add` : undefined}
          >
            + Add task
          </button>
        ))}
    </div>
  );
}
