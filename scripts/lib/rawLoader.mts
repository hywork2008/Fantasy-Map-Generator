import fs from "node:fs";
import module from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Lightweight Node/tsx loader hook enabling Vite-specific imports used by CE modules:
 * 1. `import text from "...?raw"`
 * 2. `import.meta.glob("./dir/*.json", { eager: true, import: "default" })`
 */
module.registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith("?raw") && url.startsWith("file:")) {
      const filePath = fileURLToPath(url.slice(0, -4));
      const text = fs.readFileSync(filePath, "utf8");
      return {
        format: "module",
        shortCircuit: true,
        source: `export default ${JSON.stringify(text)};`
      };
    }

    const res = nextLoad(url, context);
    if (
      url.startsWith("file:") &&
      res.source &&
      (typeof res.source === "string" || res.source instanceof Uint8Array)
    ) {
      const text = typeof res.source === "string" ? res.source : Buffer.from(res.source).toString("utf8");
      if (text.includes("import.meta.glob(")) {
        const dir = path.dirname(fileURLToPath(url));
        const transformed = text.replace(
          /import\.meta\.glob\s*\(\s*["']([^"']+\/\*\.json)["']\s*,\s*\{[^}]*\}\s*\)/g,
          (_match, pattern: string) => {
            const relDir = pattern.slice(0, pattern.lastIndexOf("/"));
            const absDir = path.resolve(dir, relDir);
            const out: Record<string, unknown> = {};
            if (fs.existsSync(absDir)) {
              for (const name of fs.readdirSync(absDir).sort()) {
                if (!name.endsWith(".json")) continue;
                out[`${relDir}/${name}`] = JSON.parse(fs.readFileSync(path.join(absDir, name), "utf8"));
              }
            }
            return JSON.stringify(out);
          }
        );
        return { ...res, source: transformed };
      }
    }
    return res;
  }
});
