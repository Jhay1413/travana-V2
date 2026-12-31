import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { AutoMessageItem } from "../../types";
import { AutomaticEditor } from "./automatic-editor";

interface AutomaticEditorDialogProps {
  item: AutoMessageItem;
  channel: "whatsapp" | "sms";
  /** X, Escape, a click outside or Cancel. The caller asks before unsaved changes are lost. */
  onClose: () => void;
  /** Puts focus back where it was (the row's Edit button). */
  onReturnFocus: () => void;
}

/** The centred pop-up holding the editor for one message. Mounted only while a message is being edited. */
export function AutomaticEditorDialog({ item, channel, onClose, onReturnFocus }: AutomaticEditorDialogProps) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="block max-h-[90vh] w-[calc(100%-2rem)] max-w-[880px] overflow-y-auto rounded-2xl p-[22px] text-[14px] text-[#1F2937] sm:rounded-2xl"
        aria-describedby={undefined}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onReturnFocus();
        }}
        data-testid="auto-editor-dialog"
      >
        <DialogHeader className="mb-4 pr-8">
          <DialogTitle className="text-[17px] font-semibold leading-snug" data-testid="auto-editor-title">
            {item.name}
          </DialogTitle>
        </DialogHeader>
        <AutomaticEditor item={item} channel={channel} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}
