import fs from "node:fs";
import path from "node:path";
// TypeScript 7's `typescript` package ships the compiler only. Parsing still uses the 6.x API.
import ts from "@typescript/typescript6";

/**
 * Layer direction check (docs/plan/upstream-architecture-adoption.md §4 U1), run by lint:architecture.
 *
 * Imports must point down the layer table: app → ui → render → model → foundation. Type-only
 * imports may cross layers. Folders outside the table (extensions, the editors, …) are not checked
 * here. Existing violations live in scripts/layer-allowlist.json and may only shrink:
 *
 *   npm run lint:architecture                              # fail on any new violation or stale entry
 *   npm run lint:architecture -- --update                  # rewrite the allowlist after removing violations
 *   npm run lint:architecture -- --update --accept-new     # also record new ones (needs a reason in review)
 *   npm run lint:architecture -- --summary                 # list the current violations by layer pair
 */

const ROOT = path.join(import.meta.dirname, "../..");
const ALLOWLIST_PATH = path.join(ROOT, "scripts/layer-allowlist.json");

const LAYERS = ["foundation", "model", "render", "ui", "app"] as const;
type Layer = (typeof LAYERS)[number];

/** Single files whose layer differs from their folder's. Checked before the folder table. */
const FILE_LAYERS: Record<string, Layer> = {
  "src/app.ts": "app",
  "src/main.ts": "app",
  "src/initViewLayers.ts": "app",
  // Dependency-free primitives the simulation core and utils share (deterministic math, host ports).
  "src/simulation/deterministicMath.ts": "foundation",
  "src/simulation/ports.ts": "foundation",
  "src/simulation/events.ts": "foundation",
  // SVG layer selections: drawing state, read by renderers.
  "src/services/viewLayerService.ts": "render",
  // Services that drive the view or the UI (plan §8 decision 1).
  "src/services/mapViewport.ts": "ui",
  "src/services/mapInteraction.ts": "ui",
  "src/services/ui-tour.ts": "ui",
  "src/services/svgSnapshot.ts": "ui",
  "src/services/tooltipService.ts": "ui",
  "src/services/tooltipExtensions.ts": "ui",
  "src/services/extensionMapPickHandlers.ts": "ui",
  "src/services/svgHitPriority.ts": "ui",
  "src/services/svgPaintRegistry.ts": "ui",
  "src/services/fonts.ts": "ui",
  "src/services/speechService.ts": "ui",
  "src/services/diplomacyEditorService.ts": "ui",
  "src/services/cellInfoService.ts": "ui"
};

const FOLDER_LAYERS: Record<string, Layer> = {
  utils: "foundation",
  types: "foundation",
  data: "foundation",
  i18n: "foundation",
  context: "model",
  state: "model",
  generators: "model",
  simulation: "model",
  runtime: "model",
  services: "model",
  io: "model",
  renderers: "render",
  canvas: "render",
  ui: "ui",
  store: "ui",
  controllers: "ui",
  dom: "ui"
};

export const TEST_FILE = /\.(?:test|spec)\.tsx?$|\.d\.ts$/;

function layerOf(file: string): Layer | null {
  if (file in FILE_LAYERS) return FILE_LAYERS[file];
  const match = file.match(/^src\/([^/]+)\//);
  return match ? (FOLDER_LAYERS[match[1]] ?? null) : null;
}

export function listSourceFiles(directory: string): string[] {
  const absolute = path.join(ROOT, directory);
  if (!fs.existsSync(absolute)) return [];
  return fs.readdirSync(absolute, { withFileTypes: true }).flatMap(entry => {
    const relative = path.posix.join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : listSourceFiles(relative);
    if (!/\.tsx?$/.test(entry.name) || TEST_FILE.test(entry.name)) return [];
    return [relative];
  });
}

function resolveSpecifier(from: string, specifier: string): string | null {
  let base: string;
  if (specifier.startsWith("@/")) base = `src/${specifier.slice(2)}`;
  else if (specifier.startsWith(".")) base = path.posix.normalize(path.posix.join(path.posix.dirname(from), specifier));
  else return null;
  const candidates = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`];
  return candidates.find(file => /\.tsx?$/.test(file) && fs.existsSync(path.join(ROOT, file))) ?? base;
}

interface Edge {
  target: string;
  line: number;
  dynamic: boolean;
}

/** Executable edges only: type-only imports and `import("…")` types may cross layers. */
export function collectEdges(file: string): Edge[] {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const edges: Edge[] = [];
  const line = (node: ts.Node) => ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1;
  const add = (node: ts.Node, specifier: string, dynamic: boolean) => {
    const target = resolveSpecifier(file, specifier);
    if (target) edges.push({ target, line: line(node), dynamic });
  };
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.importClause;
      const named = clause?.namedBindings;
      const onlyTypes =
        clause?.isTypeOnly ||
        (clause &&
          !clause.name &&
          named &&
          ts.isNamedImports(named) &&
          named.elements.length > 0 &&
          named.elements.every(element => element.isTypeOnly));
      if (!onlyTypes) add(node, node.moduleSpecifier.text, false);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const clause = node.exportClause;
      const onlyTypes =
        node.isTypeOnly ||
        (clause &&
          ts.isNamedExports(clause) &&
          clause.elements.length > 0 &&
          clause.elements.every(element => element.isTypeOnly));
      if (!onlyTypes) add(node, node.moduleSpecifier.text, false);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      add(node, node.arguments[0].text, true);
    }
    ts.forEachChild(node, visit);
  };
  visit(ast);
  return edges;
}

/** Allowlist: importer → upward targets. Line numbers are left out so edits do not churn it. */
type Allowlist = Record<string, string[]>;

export interface LayerLintOptions {
  /** Rewrite the allowlist to the current violations (shrinking only, unless acceptNew). */
  update?: boolean;
  acceptNew?: boolean;
  /** Print every current violation and the counts by layer pair instead of checking. */
  summary?: boolean;
}

/** Returns error lines (empty when clean) and prints the outcome. */
export function checkLayers(options: LayerLintOptions = {}): string[] {
  const files = [...listSourceFiles("src"), ...Object.keys(FILE_LAYERS)].filter(
    (file, index, all) => all.indexOf(file) === index && layerOf(file) !== null && fs.existsSync(path.join(ROOT, file))
  );

  const current: Allowlist = {};
  const details = new Map<string, string>();
  const pairs = new Map<string, number>();
  for (const file of files) {
    const from = layerOf(file) as Layer;
    for (const edge of collectEdges(file)) {
      if (TEST_FILE.test(edge.target)) continue;
      const to = layerOf(edge.target);
      if (!to || LAYERS.indexOf(to) <= LAYERS.indexOf(from)) continue;
      const targets = (current[file] ??= []);
      if (!targets.includes(edge.target)) targets.push(edge.target);
      const key = `${file} -> ${edge.target}`;
      if (!details.has(key))
        details.set(key, `${file}:${edge.line}: ${from} must not import ${to} "${edge.target}"${edge.dynamic ? " (dynamic)" : ""}`);
      const pair = `${from} -> ${to}`;
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
  }
  for (const targets of Object.values(current)) targets.sort();

  const violationCount = Object.values(current).reduce((sum, targets) => sum + targets.length, 0);
  const summary = `${files.length} modules; ${violationCount} allowlisted upward imports in ${Object.keys(current).length} files`;

  if (options.summary) {
    console.log(`Layers (${LAYERS.join(" < ")}): ${summary}`);
    for (const [pair, count] of [...pairs].sort()) console.log(`  ${pair}: ${count}`);
    for (const line of [...details.values()].sort()) console.log(`  ${line}`);
    return [];
  }

  const allowlist: Allowlist = fs.existsSync(ALLOWLIST_PATH) ? JSON.parse(fs.readFileSync(ALLOWLIST_PATH, "utf8")) : {};
  const added: string[] = [];
  const stale: string[] = [];
  for (const [file, targets] of Object.entries(current))
    for (const target of targets)
      if (!allowlist[file]?.includes(target)) added.push(details.get(`${file} -> ${target}`) as string);
  for (const [file, targets] of Object.entries(allowlist))
    for (const target of targets) if (!current[file]?.includes(target)) stale.push(`${file} -> ${target}`);

  if (options.update) {
    if (added.length && !options.acceptNew)
      return [`Refusing to grow the layer allowlist (pass --accept-new to record these):`, ...added];
    const next = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(ALLOWLIST_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`  Layer allowlist updated (${added.length} added, ${stale.length} removed). ${summary}`);
    return [];
  }

  const errors = [
    ...added.map(line => `${line} (layers: ${LAYERS.join(" < ")}; docs/this-project.md "依存の向き")`),
    ...stale.map(line => `layer allowlist entry no longer needed (run lint:architecture -- --update): ${line}`)
  ];
  if (!errors.length) console.log(`  Layers: clean (${summary}).`);
  return errors;
}
