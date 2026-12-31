import { useEffect, useState } from "react";
import { Link, useSearch } from "wouter";
import { Eye, Globe, Star, type LucideIcon } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { postArtStyle } from "@/components/shared/post-board/art";
import { ArtPrice, CardArt, CardFooter, CardShell, FactChips } from "@/components/shared/post-board/card";
import { CARD_BUTTON, CARD_BUTTON_SECONDARY, FOCUS } from "@/components/shared/post-board/classes";
import type { EnrichedQuote } from "@/features/quote/types";
import { communitySourceWarningText } from "@/features/social/lib/general-post";
import { derivePostStatus } from "@/features/social/lib/post-status";
import { getFirstImage } from "@/features/social/lib/quote-card-fields";
import { cn } from "@/lib/utils";
import { useSocialChannel } from "@/features/social/api/use-social-settings-queries";
import { cardColours, cardFacts, cardPlace, cardPrice } from "./board-view";
import { ART_CHIP, ArtPhoto, SourceWarning, StatusBadge } from "./card-art-parts";
import { getCardFields, postPlatforms } from "./card-fields";
import { PostCardMenu } from "./post-card-menu";
import { PostCardStatusBar } from "./post-card-status-bar";
import { PrimaryCardButton } from "./primary-card-button";

export interface SocialPostCardProps {
  quote: EnrichedQuote;
  isGenerating: boolean;
  busy: boolean;
  onEdit: (quote: EnrichedQuote) => void;
  onGenerate: (quote: EnrichedQuote) => void;
  onSchedule: (quote: EnrichedQuote) => void;
  onTogglePortal: (quoteId: string, value: boolean) => Promise<boolean>;
  onToggleFeatured: (quoteId: string, value: boolean) => Promise<boolean>;
  onMoveToDrafts: (quote: EnrichedQuote) => void;
  onDelete: (quote: EnrichedQuote) => void;
}

interface FlagProps {
  label: string;
  icon: LucideIcon;
  iconClass: string;
  checked: boolean;
  onChange: (value: boolean) => void;
  testId: string;
}

function Flag({ label, icon: Icon, iconClass, checked, onChange, testId }: FlagProps) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-[12px] text-[#374151]" data-testid={testId}>
      <Checkbox checked={checked} onCheckedChange={(value) => onChange(value === true)} className="h-4 w-4" />
      <Icon className={cn("h-3.5 w-3.5", iconClass)} />
      {label}
    </label>
  );
}

export function SocialPostCard(props: SocialPostCardProps) {
  const { quote, isGenerating, busy } = props;
  const boardSearch = useSearch();
  const viewQuoteHref = `/social-posts/quotes/${quote.id}${boardSearch ? `?from=${encodeURIComponent(boardSearch)}` : ""}`;
  const status = derivePostStatus(quote);
  const penLabel = status === "posted" ? "Post again" : status === "not_generated" ? "Generate post" : "Edit post";
  const { data: channel } = useSocialChannel();
  const operator = quote.main_tour_operator_name;
  const sourceWarning = communitySourceWarningText(quote.communitySourceWarning);
  const cover = getFirstImage(quote);
  const { place, hotel } = cardPlace(quote);
  const price = cardPrice(quote);

  // Optimistic: flip locally, roll back if the request fails.
  const [portal, setPortal] = useState(!!quote.show_on_portal);
  const [featured, setFeatured] = useState(!!quote.is_featured);
  useEffect(() => setPortal(!!quote.show_on_portal), [quote.show_on_portal]);
  useEffect(() => setFeatured(!!quote.is_featured), [quote.is_featured]);

  const toggle = (set: (v: boolean) => void, request: (id: string, v: boolean) => Promise<boolean>) => async (value: boolean) => {
    set(value);
    if (!(await request(quote.id, value))) set(!value);
  };

  return (
    <CardShell testId={`card-social-post-${quote.id}`}>
      <CardArt style={postArtStyle(null, cardColours(quote))}>
        {cover && <ArtPhoto src={cover} alt={quote.title || "Deal image"} />}
        <div className="relative flex items-start justify-between gap-1.5">
          {operator ? <span className={ART_CHIP}>{operator}</span> : <span />}
          <StatusBadge status={status} />
        </div>
        <div className={cn("relative min-w-0", price && "pr-[110px]")}>
          {place && <div className="truncate text-[24px] font-bold leading-[1.1] [text-shadow:0_1px_8px_rgba(0,0,0,.25)]">{place}</div>}
          {hotel && <div className="truncate text-[12px] opacity-[.92]">{hotel}</div>}
        </div>
        {price && <ArtPrice amount={price.amount} perPerson={price.perPerson} testId={`badge-price-${quote.id}`} />}
      </CardArt>

      <div className="flex flex-1 flex-col gap-2 px-3.5 pb-3.5 pt-3">
        <h3 className="m-0 text-[15px] font-semibold leading-[1.3]" data-testid={`text-title-${quote.id}`}>{quote.title || "Untitled"}</h3>
        <FactChips facts={cardFacts(getCardFields(quote))} />
        {sourceWarning && <SourceWarning text={sourceWarning} testId={`warning-community-source-${quote.id}`} />}

        <div className="flex flex-wrap gap-4">
          <Flag label="Add to Portal" icon={Globe} iconClass="text-emerald-500" checked={portal} onChange={toggle(setPortal, props.onTogglePortal)} testId={`checkbox-portal-${quote.id}`} />
          <Flag label="Featured deal" icon={Star} iconClass="text-yellow-500" checked={featured} onChange={toggle(setFeatured, props.onToggleFeatured)} testId={`checkbox-featured-${quote.id}`} />
        </div>

        <div className="mt-auto flex flex-col gap-2">
          <PostCardStatusBar
            status={status}
            postSchedule={quote.postSchedule}
            onSchedule={() => props.onSchedule(quote)}
            platforms={postPlatforms(quote, channel)}
            onOpen={() => props.onEdit(quote)}
          />
          <CardFooter>
            <Link href={viewQuoteHref} className={cn(CARD_BUTTON, CARD_BUTTON_SECONDARY, FOCUS, "hover:bg-[#F1F4F8]")} data-testid={`button-view-quote-${quote.id}`}>
              <Eye className="h-4 w-4" />
              View quote
            </Link>
            <PrimaryCardButton
              label={penLabel}
              busy={isGenerating}
              onClick={() => (status === "not_generated" ? props.onGenerate(quote) : props.onEdit(quote))}
              testId={`button-edit-post-${quote.id}`}
            />
            <PostCardMenu
              quoteId={quote.id}
              status={status}
              postSchedule={quote.postSchedule}
              busy={busy}
              onEdit={() => props.onEdit(quote)}
              onSchedule={() => props.onSchedule(quote)}
              onMoveToDrafts={() => props.onMoveToDrafts(quote)}
              onDelete={() => props.onDelete(quote)}
            />
          </CardFooter>
        </div>
      </div>
    </CardShell>
  );
}
