import { MarketingFooter, MarketingHeader, MarketingLayout, PlatformAi, PlatformCta, PlatformFeatures, PlatformHero } from "@/features/marketing";

/** The public "The Platform · For agencies" page at /platform. */
export default function MarketingPlatformPage() {
  return (
    <MarketingLayout>
      <MarketingHeader page="platform" />
      <PlatformHero />
      <PlatformFeatures />
      <PlatformAi />
      <PlatformCta />
      <MarketingFooter variant="compact" />
    </MarketingLayout>
  );
}
