/**
 * Writes the physical measure of one market unit of each good (GOOD_MEASURES) for compare.py.
 *   npx tsx docs/analytics/prices-1300-20261119/measures.mts > docs/analytics/prices-1300-20261119/measures.json
 */
import { GOOD_MEASURES } from "../../../src/extensions/economy/generators/goodMeasureCatalog";

console.log(JSON.stringify(GOOD_MEASURES, null, 1));
