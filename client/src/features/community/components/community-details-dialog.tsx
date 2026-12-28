import { useState } from "react";
import { ExternalLink } from "lucide-react";
import { Link } from "wouter";
import { PhotoViewer } from "@/components/shared/photo-viewer";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Spinner } from "@/components/ui/spinner";
import { FIELD_ICONS, TripStopRow } from "@/features/client";
import { cn } from "@/lib/utils";
import { useCommunityPostDetails } from "../api/use-community-queries";
import { addDisabledReason, addedOpenLink } from "../lib/add-result";
import { safeDealUrl } from "../lib/community-card";
import { buildDetailsView, type DetailFact } from "../lib/community-details-view";
import { cardTitle, postedAgo, posterLabel } from "../lib/community-feed-view";
import type { FeedCardPost } from "./community-post-card";

const CARD = "rounded-2xl border border-social-border bg-card p-5 max-[620px]:p-4";
const BTN = "inline-flex min-h-10 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border px-4 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50";

export interface CommunityDetailsDialogProps {
  /** The post to show; null keeps the popup closed. Pass the live list row so "Added" flips after an add. */
  post: FeedCardPost | null;
  /** This deal's add is running (other deals can be added at the same time). */
  isAdding: boolean;
  onAdd: (post: FeedCardPost) => void;
  onClose: () => void;
}

function FactGrid({ facts }: { facts: DetailFact[] }) {
  return (
    <div className="grid grid-cols-3 gap-x-4 gap-y-3 max-[860px]:grid-cols-2 max-[560px]:grid-cols-1">
      {facts.map((fact) => {
        const Icon = FIELD_ICONS[fact.icon];
        return (
          <div key={fact.key} className="flex min-w-0 items-start gap-3">
            <span className="grid size-[30px] shrink-0 place-items-center rounded-[10px] bg-qp-chip-bg text-qp-chip-fg" aria-hidden>
              <Icon className="size-[15px]" />
            </span>
            <div className="min-w-0">
              <span className="block text-xs text-qp-muted">{fact.label}</span>
              <b className="block break-words text-[13.5px] font-semibold leading-snug" data-testid={`text-details-${fact.key}`}>
                {fact.value}
              </b>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Section({ title, testId, children }: { title: string; testId: string; children: React.ReactNode }) {
  return (
    <section className={CARD} data-testid={testId}>
      <h2 className="mb-3 text-base font-semibold leading-snug">{title}</h2>
      {children}
    </section>
  );
}

/** The footer's one action: Add to Social Posts, then "Added ✓" (opens that shop's quote). The popup stays open after an add. */
function AddAction({ post, isAdding, onAdd }: Pick<CommunityDetailsDialogProps, "isAdding" | "onAdd"> & { post: FeedCardPost }) {
  const openLink = addedOpenLink(post);
  if (openLink) {
    return (
      <Link
        href={openLink}
        className={cn(BTN, "border-[#A7F3D0] bg-[#ECFDF5] text-[#047857] hover:bg-[#D1FAE5]")}
        data-testid={`link-details-open-added-${post.id}`}
      >
        Added ✓ · Open
      </Link>
    );
  }
  const noAddReason = addDisabledReason(post);
  return (
    <button
      type="button"
      disabled={isAdding || !!noAddReason}
      aria-busy={isAdding || undefined}
      title={noAddReason ?? undefined}
      onClick={() => onAdd(post)}
      className={cn(BTN, noAddReason ? "border-[#E3E8EF] bg-[#F1F4F8] text-[#6B7280]" : "border-social-orange bg-social-orange text-slate-900 hover:bg-social-orange/90")}
      data-testid={`button-details-add-${post.id}`}
    >
      {isAdding && <Spinner className="h-3 w-3" />}
      {noAddReason ?? (isAdding ? "Adding…" : "Add to Social Posts")}
    </button>
  );
}

function DetailsBody({ post }: { post: FeedCardPost }) {
  const { data, isLoading, isError } = useCommunityPostDetails(post.id);
  if (isLoading) {
    return (
      <div className="grid place-items-center py-10" data-testid="loading-details">
        <Spinner className="h-7 w-7" />
      </div>
    );
  }
  if (isError || !data) {
    return (
      <p className="py-8 text-center text-[13px] text-qp-muted" data-testid="error-details">
        Could not load the details of this deal. Close this and try again.
      </p>
    );
  }
  const view = buildDetailsView(post, data);
  return (
    <>
      {view.facts.length > 0 && (
        <Section title="Holiday details" testId="section-details-facts">
          <FactGrid facts={view.facts} />
        </Section>
      )}
      {view.flights && (
        <Section title="Flights" testId="section-details-flights">
          <ol className="flex flex-col gap-3">
            {[...view.flights.outbound, ...view.flights.inbound].map((stop, i, all) => (
              <TripStopRow key={stop.id} stop={stop} isLast={i === all.length - 1} />
            ))}
          </ol>
        </Section>
      )}
      {view.cruise && (
        <Section title="Cruise" testId="section-details-cruise">
          {view.cruise.facts.length > 0 && <FactGrid facts={view.cruise.facts} />}
          {view.cruise.itinerary.length > 0 && (
            <ul className={cn("grid gap-1.5", view.cruise.facts.length > 0 && "mt-4")} data-testid="list-details-itinerary">
              {view.cruise.itinerary.map((day, i) => (
                <li key={`${day.day}-${i}`} className="flex gap-3 rounded-[10px] bg-muted px-3 py-2 text-[13px]">
                  <b className="shrink-0 text-qp-muted">Day {day.day}</b>
                  <span className="min-w-0 break-words font-semibold">{day.text}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>
      )}
      {view.lodge && (
        <Section title="Lodge" testId="section-details-lodge">
          <FactGrid facts={view.lodge.facts} />
        </Section>
      )}
      {view.price && (
        <Section title="Price" testId="section-details-price">
          <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
            {view.price.perPerson && (
              <div>
                <span className="block text-xs text-qp-muted">Per person</span>
                <b className="text-xl font-bold" data-testid="text-details-price">{view.price.perPerson}</b>
              </div>
            )}
            {view.price.total && (
              <div>
                <span className="block text-xs text-qp-muted">Total</span>
                <b className="text-xl font-bold" data-testid="text-details-price-total">{view.price.total}</b>
              </div>
            )}
          </div>
        </Section>
      )}
    </>
  );
}

/** "View details" popup of a Community post, laid out like the quote details page (holiday details, flights, cruise / lodge, price). */
export function CommunityDetailsDialog({ post, isAdding, onAdd, onClose }: CommunityDetailsDialogProps) {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const images = post?.images.filter((image) => !!image.url) ?? [];
  const source = post ? safeDealUrl(post.dealUrl) : null;

  return (
    <>
      <Dialog open={post !== null} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="flex max-h-[90vh] max-w-3xl flex-col gap-0 overflow-hidden p-0" data-testid="dialog-community-post-details">
          {post && (
            <>
              <div className="border-b border-social-border px-6 pb-4 pt-5 pr-12">
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-qp-muted">
                  <span className="rounded-full bg-muted px-2.5 py-[3px] font-semibold text-foreground">{post.regionLabel}</span>
                  <span>{posterLabel(post)} · {postedAgo(post.createdAt)}</span>
                </div>
                <DialogTitle className="text-lg font-semibold leading-snug" data-testid="text-details-title">{cardTitle(post)}</DialogTitle>
                <DialogDescription className={cn("mt-1 text-[13px]", !post.caption?.trim() && "sr-only")}>
                  {post.caption?.trim() || "Details of this community deal"}
                </DialogDescription>
              </div>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-muted/40 px-6 py-5">
                {images.length > 0 && (
                  <div className="flex shrink-0 gap-2 overflow-x-auto pb-1" data-testid="strip-details-photos">
                    {images.map((image, i) => (
                      <button
                        key={`${i}-${image.url}`}
                        type="button"
                        onClick={() => setViewerIndex(i)}
                        className="h-[84px] w-[120px] shrink-0 overflow-hidden rounded-[10px] border border-social-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                        aria-label={`Open photo ${i + 1}`}
                      >
                        <img src={image.url} alt="" className="h-full w-full object-cover" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
                <DetailsBody post={post} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-social-border bg-card px-6 py-3">
                {source ? (
                  <a
                    href={source}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-status-posted-fg hover:underline"
                    data-testid="link-details-source"
                  >
                    View deal at source
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                ) : (
                  <span />
                )}
                <AddAction post={post} isAdding={isAdding} onAdd={onAdd} />
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {post && (
        <PhotoViewer
          images={images}
          open={viewerIndex !== null}
          index={viewerIndex ?? 0}
          title={post.hotelName || post.title}
          onIndexChange={setViewerIndex}
          onOpenChange={(open) => !open && setViewerIndex(null)}
        />
      )}
    </>
  );
}
