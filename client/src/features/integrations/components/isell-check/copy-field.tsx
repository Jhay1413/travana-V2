import { Copy } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { BTN_OUTLINE_SMALL } from "../page-classes";

interface CopyFieldProps {
  label: string;
  value: string;
  testId: string;
  /** Long text (the Grok prompt): a scrollable block that keeps its line breaks. */
  multiline?: boolean;
}

/** A read-only value with a Copy button (connector addresses, a new token). The value is selectable text, not an input. */
export function CopyField({ label, value, testId, multiline = false }: CopyFieldProps) {
  const { toast } = useToast();
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast({ title: "Copied" });
    } catch {
      toast({ title: "Could not copy", description: "Select the text and copy it by hand.", variant: "destructive" });
    }
  };
  return (
    <div className="min-w-0">
      <div className="text-[12px] font-semibold uppercase tracking-wide text-[#4B5563]">{label}</div>
      <div className={`mt-1 flex gap-2 ${multiline ? "items-start" : "items-center"}`}>
        {multiline ? (
          <pre className="m-0 max-h-72 min-w-0 flex-1 select-all overflow-auto whitespace-pre-wrap break-words rounded-[10px] border border-[#E3E8EF] bg-[#F8FAFC] p-3 font-mono text-[12px] text-[#1F2937]" data-testid={testId}>
            {value}
          </pre>
        ) : (
          <code className="min-w-0 flex-1 select-all break-all rounded-[10px] border border-[#E3E8EF] bg-[#F8FAFC] px-3 py-2 text-[12px] text-[#1F2937]" data-testid={testId}>
            {value}
          </code>
        )}
        <button type="button" className={`${BTN_OUTLINE_SMALL} inline-flex items-center gap-1.5`} onClick={() => void copy()} aria-label={`Copy ${label}`} data-testid={`${testId}-copy`}>
          <Copy className="h-3.5 w-3.5" /> Copy
        </button>
      </div>
    </div>
  );
}
