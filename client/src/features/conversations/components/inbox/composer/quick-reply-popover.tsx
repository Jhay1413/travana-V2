import { useMemo, useState } from "react";
import { Loader2, MessageSquareText, Search } from "lucide-react";
import { toDisplay } from "@shared/messages/placeholders";
import type { ReplyChannel, RenderedReply } from "@shared/messages/message-centre.contract";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { useAvailableQuickReplies, useRenderQuickReply } from "../../../api/use-quick-replies";
import { matchesQuickReply } from "../lib/quick-reply";

export interface QuickReplyPopoverProps {
  conversationId: string;
  channel: ReplyChannel;
  disabled?: boolean;
  /** Puts the filled-in text into the reply box. Never sends. */
  onInsert(rendered: RenderedReply): void;
}

/** Ready-made replies for this conversation's channel. Choosing one fills the reply box; the agent presses Send. */
export function QuickReplyPopover({ conversationId, channel, disabled, onInsert }: QuickReplyPopoverProps) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const list = useAvailableQuickReplies(channel, open);
  const render = useRenderQuickReply();

  const replies = useMemo(
    () =>
      (list.data ?? [])
        .map((r) => ({ ...r, shown: toDisplay(r.body) }))
        .filter((r) => matchesQuickReply({ title: r.title, body: r.shown }, query)),
    [list.data, query],
  );

  const choose = (id: string) => {
    if (render.isPending) return;
    render.mutate(
      { id, conversationId },
      {
        onSuccess: (rendered) => {
          onInsert(rendered);
          setOpen(false);
          setQuery("");
        },
        onError: (err) => toast({ title: "Couldn't fill in that reply", description: (err as Error).message, variant: "destructive" }),
      },
    );
  };

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="grid h-9 w-9 place-items-center rounded-[10px] border border-social-border text-black/55 transition hover:bg-black/5 hover:text-black disabled:cursor-not-allowed disabled:opacity-40 dark:text-white/55 dark:hover:bg-white/10 dark:hover:text-white"
          title="Ready-made replies"
          aria-label="Ready-made replies"
          data-testid="conversation-composer-quick-replies"
        >
          <MessageSquareText className="h-4.5 w-4.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-80 p-2" data-testid="quick-reply-popover">
        <label className="mb-2 flex h-9 items-center gap-2 rounded-[10px] border border-social-border px-2.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-black/45 dark:text-white/45" aria-hidden />
          <span className="sr-only">Search ready-made replies</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ready-made replies"
            className="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none"
            data-testid="quick-reply-search"
          />
        </label>
        <div className="max-h-[260px] space-y-1 overflow-y-auto" data-testid="quick-reply-list">
          {list.isLoading ? (
            <div className="flex items-center gap-2 px-2 py-3 text-[12px] text-muted-foreground" role="status" data-testid="quick-reply-loading">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Loading
            </div>
          ) : list.isError ? (
            <div className="px-2 py-3 text-[12px] text-destructive" role="alert" data-testid="quick-reply-error">
              Couldn&rsquo;t load ready-made replies.{" "}
              <button type="button" className="font-semibold underline" onClick={() => void list.refetch()} data-testid="quick-reply-retry">
                Try again
              </button>
            </div>
          ) : (list.data ?? []).length === 0 ? (
            <p className="m-0 px-2 py-3 text-[12px] text-muted-foreground" data-testid="quick-reply-empty">
              No ready-made updates for this channel yet.
            </p>
          ) : replies.length === 0 ? (
            <p className="m-0 px-2 py-3 text-[12px] text-muted-foreground" data-testid="quick-reply-no-results">
              No replies match your search.
            </p>
          ) : (
            replies.map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={render.isPending}
                onClick={() => choose(r.id)}
                className="flex w-full flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-black/5 disabled:opacity-60 dark:hover:bg-white/10"
                data-testid={`quick-reply-item-${r.id}`}
              >
                <span className="text-[13px] font-semibold">{r.title}</span>
                <span className="w-full truncate text-[12px] text-muted-foreground">{r.shown.replace(/\s+/g, " ")}</span>
              </button>
            ))
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
