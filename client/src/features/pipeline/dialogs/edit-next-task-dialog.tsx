import { useEffect } from "react";
import { EditTaskDialog, useTask } from "@/features/tasks";
import { useToast } from "@/hooks/use-toast";

interface EditNextTaskDialogProps {
  /** The deal's next task (from the pipeline payload). Null keeps the dialog closed. */
  taskId: string | null;
  subtitle?: string;
  onClose: () => void;
  /** Called after the task was saved, so the board can refresh its next-task line. */
  onSaved: () => void;
}

/**
 * Edit a deal's next task from the pipeline. The pipeline payload only carries a slim `next_task`
 * (no description / completed), so the full task is loaded by id first: saving then never wipes
 * the description.
 */
export function EditNextTaskDialog({ taskId, subtitle, onClose, onSaved }: EditNextTaskDialogProps) {
  const { toast } = useToast();
  const { data: task, isError } = useTask(taskId ?? "");

  useEffect(() => {
    if (taskId && isError) {
      toast({ title: "Could not load that task", variant: "destructive" });
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, isError]);

  if (!taskId || !task) return null;
  return (
    <EditTaskDialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      task={task}
      entityType={task.entityType ?? ""}
      entityId={task.entityId ?? ""}
      subtitle={subtitle}
      onSaved={onSaved}
    />
  );
}
