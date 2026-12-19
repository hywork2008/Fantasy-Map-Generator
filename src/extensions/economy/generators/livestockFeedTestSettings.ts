import type { MarketSettings } from "@/simulation/marketSettings";

/**
 * Test fixture: whole-number yearly feeds (sheep 500, goat 600, cattle 3,000, horse 3,500, camel 6,000 kg of
 * dry matter), which the husbandry, feed and winter-slaughter cases write their arithmetic in. The defaults are
 * the c.1300 weights (livestockFeedPolicy.ts getAnnualFeedDmKgPerHead). The cases count 1.3 sheep a rural person,
 * the default before labor-per-good.md §10.7.
 */
export const ROUND_FEED_TEST_SETTINGS: Partial<MarketSettings> = {
  livestockEraScaling: "fixed",
  grazingDryMatterIntakeShare: 10 / 365,
  sheepLiveWeightKg: 50,
  goatLiveWeightKg: 60,
  cattleLiveWeightKg: 300,
  horseLiveWeightKg: 350,
  horsePastureFeedShare: 1,
  camelLiveWeightKg: 600,
  sheepPerRuralPerson: 1.3
};
