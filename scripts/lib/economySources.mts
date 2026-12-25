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

/** The files simulation.ts registers the economy's commands, events and tick steps from. */
export function economyRegistrationSources(): string[] {
  const folder = "src/extensions/economy/registration";
  return readdirSync(folder)
    .filter(name => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .sort()
    .map(name => `${folder}/${name}`);
}
