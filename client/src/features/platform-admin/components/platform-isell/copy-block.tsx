import { Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

/** A read-only value (an address, a new token, the Grok prompt) with a Copy button. The value is selectable text, not an input. */
export function CopyBlock({ label, value, testId, multiline = false }: { label: string; value: string; testId: string; multiline?: boolean }) {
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
      <div className="text-xs font-semibold uppercase tracking-wide text-black/60">{label}</div>
      <div className="mt-1 flex items-start gap-2">
        {multiline ? (
          <pre className="m-0 max-h-96 min-w-0 flex-1 select-all overflow-auto whitespace-pre-wrap break-words rounded-lg border border-black/10 bg-black/[0.03] p-3 text-xs" data-testid={testId}>
            {value}
          </pre>
        ) : (
          <code className="min-w-0 flex-1 select-all break-all rounded-lg border border-black/10 bg-black/[0.03] px-3 py-2 text-xs" data-testid={testId}>
            {value}
          </code>
        )}
        <Button type="button" variant="outline" size="sm" onClick={() => void copy()} aria-label={`Copy ${label}`} data-testid={`${testId}-copy`}>
          <Copy className="mr-1 h-3.5 w-3.5" /> Copy
        </Button>
      </div>
    </div>
  );
}
