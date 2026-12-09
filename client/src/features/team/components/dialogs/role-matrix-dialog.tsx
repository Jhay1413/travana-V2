import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PRIMARY_ACTION } from "@/features/pipeline/shared/button-styles";
import { PermissionsMatrix } from "../page/permissions-matrix";

/** Read-only table of what each role can do. Access follows the role. */
export function RoleMatrixDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="flex max-h-[calc(100vh-3rem)] w-[calc(100vw-2rem)] max-w-[880px] flex-col gap-3 rounded-2xl border-social-border p-6 sm:rounded-2xl"
        data-testid="role-matrix"
      >
        <div className="pr-8">
          <DialogTitle className="text-[20px] font-semibold">What each role can do</DialogTitle>
          <DialogDescription className="mt-1 text-[13px] text-social-muted">
            What each role can do. Access follows the role and cannot be changed per person yet.
          </DialogDescription>
        </div>
        <div className="min-h-0 overflow-auto">
          <PermissionsMatrix />
        </div>
        <div className="flex justify-end">
          <Button type="button" className={PRIMARY_ACTION} onClick={onClose}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
