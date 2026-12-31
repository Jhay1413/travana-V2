// Public surface of the customer-portal feature: import it from here, not from deep paths.
export { PortalThemeProvider, PortalThemeScope, usePortalTheme, usePortalBrandingValue, usePortalOverlayContainer } from "./theme/PortalThemeProvider";
export { loadHeadingFont, loadPortalFonts } from "./theme/portal-fonts";
export { whatsappHref } from "./lib/whatsapp";

export { PORTAL_ENDPOINTS } from "./api/portal-endpoints";
export { NEUTRAL_BRANDING, displayName, parseBranding, resolvePortalSlug } from "./api/portal-branding";
export type { PortalBranding } from "./api/portal-branding";
export { usePortalBranding } from "./api/use-portal-branding";
export { usePortalPinReset, PIN_RESET_CONFIRMATION } from "./api/use-portal-pin-reset";
export { usePortalPush, pushSupported } from "./api/use-portal-push";
export type { PortalPushState } from "./api/use-portal-push";
export { usePortalFaceId, findThisDevice, FACE_ID_REAUTH_MESSAGE } from "./api/use-portal-face-id";
export { signOutPortal } from "./api/portal-session";

export { PORTAL_TABS, portalTabs, activeTabForPath, menuKeyForPath, portalRedirectTarget, portalNextTarget, portalLoginTarget, withoutParams, interestsRedirectTarget } from "./portal-nav";
export { shouldForceInterests } from "./lib/interests";
export { useOfferInterests } from "./api/use-offer-interests";
export type { PortalTab, PortalTabKey } from "./portal-nav";

export { AgencyMark, ShareIcon, Eyebrow, FactList, PortalButton, PortalHero, PortalSection, SplitHeading, portalButtonClass } from "./components/brand";
export { PinField, sanitisePin } from "./components/PinField";
export { PortalDialog } from "./components/PortalDialog";
export { PortalFooter } from "./components/PortalFooter";
export { PortalHeader } from "./components/PortalHeader";
export { PortalMenu, menuCount } from "./components/PortalMenu";
export type { PortalMenuItem } from "./components/PortalMenu";
export { PortalHeroContext, useRegisterPortalHero } from "./components/hero-context";
export { agentFirstName } from "./lib/quote-format";
export { PortalTabBar } from "./components/PortalTabBar";
export { PortalField } from "./components/PortalField";

export { prefillFromSearch, aboutParam } from "./lib/message-prefill";
export { QuotesView } from "./components/quotes/QuotesView";
export { QuoteDetailView } from "./components/quotes/QuoteDetailView";
export { usePortalQuoteList, usePortalQuote, usePortalQuoteAction, portalQuoteKeys } from "./api/use-portal-quotes";
export { BookingsView } from "./components/bookings/BookingsView";
export { BookingDetailView } from "./components/bookings/BookingDetailView";
export { usePortalBookingList, usePortalBooking, portalBookingKeys } from "./api/use-portal-bookings";
export { HomeView } from "./components/home/HomeView";
export { usePortalSummary, usePortalDealInterest, portalSummaryKey } from "./api/use-portal-summary";
export { DealsView } from "./components/deals/DealsView";
export { MessagesView } from "./components/messages/MessagesView";
export { RewardsView } from "./components/rewards/RewardsView";
export { InterestsView } from "./components/interests/InterestsView";
export { SetupWizard } from "./components/setup/SetupWizard";
export { OPEN_SETUP_WIZARD_EVENT } from "./lib/setup-wizard";
export { PortalMessageSheetProvider, usePortalMessageSheet } from "./components/messages/MessageSheet";
export type { PortalMessageSheetApi } from "./components/messages/MessageSheet";
export type { MessageAbout } from "./lib/message-sheet";
export { HomePassportCard } from "./components/passports/HomePassportCard";
