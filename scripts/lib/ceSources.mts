import { readdirSync } from "node:fs";

const RENDERERS = "src/city-editor/renderers";

/** The files of the mesh editor's 3D view, for checks that record source hashes. */
export function city3dViewSources(): string[] {
  const parts = readdirSync(`${RENDERERS}/city3d`)
    .filter(name => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .sort()
    .map(name => `${RENDERERS}/city3d/${name}`);
  return [`${RENDERERS}/cityView.ts`, ...parts];
}
