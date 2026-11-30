import {
  HomeAudienceCards,
  HomeHero,
  HomeHubPreview,
  HomeJourney,
  HomeOperatorsBand,
  HomePlatformPreview,
  HomePricingTeaser,
  HomeProof,
  HomeStory,
  MarketingFooter,
  MarketingHeader,
  MarketingLayout,
} from "@/features/marketing";

/** The public home page, shown at "/" to signed-out visitors. */
export default function MarketingHomePage() {
  return (
    <MarketingLayout>
      <MarketingHeader page="home" />
      <HomeHero />
      <HomeAudienceCards />
      <HomeProof />
      <HomeHubPreview />
      <HomeJourney />
      <HomePlatformPreview />
      <HomePricingTeaser />
      <HomeOperatorsBand />
      <HomeStory />
      <MarketingFooter variant="full" />
    </MarketingLayout>
  );
}
