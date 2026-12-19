// Writes the urban table's crafts (occupationalCalibration.ts) for analyze.py: pool → domain, goods, per thousand.
// Usage (repo root): npx tsx <this> > pools.json
import { OCCUPATIONAL_CALIBRATION } from "../../../src/extensions/economy/generators/occupationalCalibration";

const rows = OCCUPATIONAL_CALIBRATION.filter(row => row.guildDomain).map(row => ({
  pool: row.pool,
  domain: row.guildDomain,
  perThousand: row.peoplePerThousandUrban.inlandTypicalPerThousand,
  goods: row.goodNames
}));
console.log(JSON.stringify(rows, null, 1));
