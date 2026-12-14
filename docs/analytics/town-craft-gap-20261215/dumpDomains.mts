// Writes guildKnowledgeTypes.ts CRAFT_DOMAIN_BY_GOOD_NAME for analyze.py. Usage (repo root): npx tsx <this> > domains.json
import { CRAFT_DOMAIN_BY_GOOD_NAME } from "../../../src/extensions/economy/generators/guildKnowledgeTypes";

console.log(JSON.stringify(CRAFT_DOMAIN_BY_GOOD_NAME, null, 1));
