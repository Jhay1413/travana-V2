import { lazy, Suspense } from "react";
import { Redirect, useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useBooking, useEnquiry, useQuote } from "@/hooks/queries";
import { legacyDealRedirectUrl, type LegacyDealKind } from "@/lib/legacy-deal-redirect";
import { clientlessDealPath } from "@/lib/deal-links";

// A deal with no client has no client page to live on. Quotes open in the social quote view; enquiries and
// bookings keep the original standalone pages, mounted ONLY from here (never for a deal that has a client).
const EnquiryStandalonePage = lazy(() => import("@/pages/enquiry"));
const BookingStandalonePage = lazy(() => import("@/pages/booking-standalone"));

interface DealRedirectProps {
  kind: LegacyDealKind;
  dealId: string;
  /** Present on the old `/clients/:clientId/...` URLs, which can redirect without a lookup. */
  clientId?: string;
}

function search(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

function Message({ title, detail }: { title: string; detail: string }) {
  const [, navigate] = useLocation();
  return (
    <div className="flex h-[calc(100vh-56px)] items-center justify-center" data-testid="deal-redirect-message">
      <div className="text-center">
        <p className="text-base font-semibold text-foreground">{title}</p>
        <p className="mt-1 text-sm text-muted-foreground">{detail}</p>
        <Button className="mt-4" variant="outline" onClick={() => navigate("/clients")}>
          Go to clients
        </Button>
      </div>
    </div>
  );
}

/** Old URL that already carries the client id: redirect straight away. */
function KnownClientRedirect({ kind, dealId, clientId }: { kind: LegacyDealKind; dealId: string; clientId: string }) {
  const url = legacyDealRedirectUrl(kind, dealId, clientId, search());
  return url ? <Redirect to={url} replace /> : <Message title="Page moved" detail="This link is no longer valid." />;
}

function LookupRedirect({ kind, dealId }: { kind: LegacyDealKind; dealId: string }) {
  const quote = useQuote(kind === "quote" ? dealId : "");
  const booking = useBooking(kind === "booking" ? dealId : "");
  const enquiry = useEnquiry(kind === "enquiry" ? dealId : "");
  const query = kind === "quote" ? quote : kind === "booking" ? booking : enquiry;

  if (query.isLoading) {
    return (
      <div className="flex h-[calc(100vh-56px)] items-center justify-center" data-testid="deal-redirect-loading">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (query.error || !query.data) {
    return <Message title="Not found" detail="We could not find that record, or you do not have access to it." />;
  }
  const url = legacyDealRedirectUrl(kind, dealId, query.data.client_id, search());
  if (url) return <Redirect to={url} replace />;

  if (kind === "quote") return <Redirect to={clientlessDealPath("quote", dealId)} replace />;
  return (
    <Suspense
      fallback={
        <div className="flex h-[calc(100vh-56px)] items-center justify-center" data-testid="deal-redirect-loading">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      }
    >
      {kind === "enquiry" ? <EnquiryStandalonePage /> : <BookingStandalonePage />}
    </Suspense>
  );
}

/** Retired standalone quote / booking / enquiry pages: send everyone to the client page layout. */
export default function DealRedirectPage({ kind, dealId, clientId }: DealRedirectProps) {
  if (clientId) return <KnownClientRedirect kind={kind} dealId={dealId} clientId={clientId} />;
  return <LookupRedirect kind={kind} dealId={dealId} />;
}
