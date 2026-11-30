import {
  MarketingFooter,
  MarketingHeader,
  MarketingLayout,
  PricingCompare,
  PricingCta,
  PricingFaq,
  PricingFreeHubBand,
  PricingPlans,
} from "@/features/marketing";

/** The public "Platform pricing" page at /pricing. */
export default function MarketingPricingPage() {
  return (
    <MarketingLayout>
      <MarketingHeader page="pricing" />
      <PricingPlans />
      <PricingFreeHubBand />
      <PricingCompare />
      <PricingFaq />
      <PricingCta />
      <MarketingFooter variant="compact" />
    </MarketingLayout>
  );
}
