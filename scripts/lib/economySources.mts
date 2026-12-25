import { readdirSync } from "node:fs";

const GENERATORS = "src/extensions/economy/generators";

/** The files markets-generator.ts and production-generator.ts are split into, for audits that record source hashes. */
export function splitGeneratorSources(...folders: ("markets" | "production")[]): string[] {
  return folders.flatMap(folder =>
    readdirSync(`${GENERATORS}/${folder}`)
      .filter(name => name.endsWith(".ts") && !name.endsWith(".test.ts"))
      .sort()
      .map(name => `${GENERATORS}/${folder}/${name}`)
  );
}
