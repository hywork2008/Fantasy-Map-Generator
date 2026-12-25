import fs from "node:fs";
import path from "node:path";
import { collectEdges, type LayerLintOptions, listSourceFiles, TEST_FILE } from "./layers";

/**
 * Import cycle check over all of src, run by lint:architecture.
 *
 * Only static value imports count: they fix the module evaluation order, so a cycle of them can
 * read a constant before it is initialised. Type-only imports are erased and `import()` runs later.
 * Existing cyclic imports live in scripts/cycle-allowlist.json and may only shrink; the --update,
 * --accept-new and --summary flags work as they do for the layer check (layers.ts).
 */

const ROOT = path.join(import.meta.dirname, "../..");
const ALLOWLIST_PATH = path.join(ROOT, "scripts/cycle-allowlist.json");

/** Importer → imported files. */
type Graph = Map<string, Set<string>>;

/** Strongly connected component number of every node (Kosaraju, iterative: the graph is deep). */
function componentIds(graph: Graph): Map<string, number> {
  const reversed: Graph = new Map([...graph.keys()].map(file => [file, new Set<string>()]));
  for (const [file, targets] of graph) for (const target of targets) reversed.get(target)?.add(file);

  const finished: string[] = [];
  const visited = new Set<string>();
  for (const root of graph.keys()) {
    if (visited.has(root)) continue;
    visited.add(root);
    const stack = [{ file: root, targets: [...(graph.get(root) ?? [])] }];
    while (stack.length) {
      const top = stack[stack.length - 1];
      const next = top.targets.pop();
      if (next === undefined) {
        finished.push(top.file);
        stack.pop();
      } else if (!visited.has(next)) {
        visited.add(next);
        stack.push({ file: next, targets: [...(graph.get(next) ?? [])] });
      }
    }
  }

  const ids = new Map<string, number>();
  let id = 0;
  for (const root of finished.reverse()) {
    if (ids.has(root)) continue;
    ids.set(root, id);
    const queue = [root];
    while (queue.length) {
      for (const importer of reversed.get(queue.pop() as string) ?? []) {
        if (ids.has(importer)) continue;
        ids.set(importer, id);
        queue.push(importer);
      }
    }
    id++;
  }
  return ids;
}

/** Returns error lines (empty when clean) and prints the outcome. */
export function checkCycles(options: LayerLintOptions = {}): string[] {
  const files = listSourceFiles("src");
  const graph: Graph = new Map(files.map(file => [file, new Set<string>()]));
  const lines = new Map<string, number>();
  for (const file of files) {
    for (const edge of collectEdges(file)) {
      if (edge.dynamic || TEST_FILE.test(edge.target) || !graph.has(edge.target)) continue;
      graph.get(file)?.add(edge.target);
      const key = `${file} -> ${edge.target}`;
      if (!lines.has(key)) lines.set(key, edge.line);
    }
  }

  const ids = componentIds(graph);
  const current: Record<string, string[]> = {};
  const groups = new Map<number, Set<string>>();
  for (const [file, targets] of graph) {
    const id = ids.get(file) as number;
    const cyclic = [...targets].filter(target => ids.get(target) === id).sort();
    if (!cyclic.length) continue;
    current[file] = cyclic;
    const group = groups.get(id) ?? new Set<string>();
    groups.set(id, group.add(file));
  }

  const importCount = Object.values(current).reduce((sum, targets) => sum + targets.length, 0);
  const summary = `${files.length} modules; ${importCount} allowlisted cyclic imports in ${groups.size} group(s) of ${[...groups.values()].map(group => group.size).join(", ") || 0} files`;

  if (options.summary) {
    console.log(`Import cycles: ${summary}`);
    for (const [file, targets] of Object.entries(current))
      for (const target of targets) console.log(`  ${file}:${lines.get(`${file} -> ${target}`)} -> ${target}`);
    return [];
  }

  const allowlist: Record<string, string[]> = fs.existsSync(ALLOWLIST_PATH)
    ? JSON.parse(fs.readFileSync(ALLOWLIST_PATH, "utf8"))
    : {};
  const missingFrom = (a: Record<string, string[]>, b: Record<string, string[]>) =>
    Object.entries(a).flatMap(([file, targets]) =>
      targets.filter(target => !b[file]?.includes(target)).map(target => `${file} -> ${target}`)
    );
  const added = missingFrom(current, allowlist).map(key => {
    const [file, target] = key.split(" -> ");
    return `${file}:${lines.get(key)}: import of "${target}" is part of an import cycle`;
  });
  const stale = missingFrom(allowlist, current);

  if (options.update) {
    if (added.length && !options.acceptNew)
      return ["Refusing to grow the cycle allowlist (pass --accept-new to record these):", ...added];
    const next = Object.fromEntries(Object.entries(current).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(ALLOWLIST_PATH, `${JSON.stringify(next, null, 2)}\n`);
    console.log(`  Cycle allowlist updated (${added.length} added, ${stale.length} removed). ${summary}`);
    return [];
  }

  const errors = [
    ...added,
    ...stale.map(line => `cycle allowlist entry no longer needed (run lint:architecture -- --update): ${line}`)
  ];
  if (!errors.length) console.log(`  Import cycles: no new ones (${summary}).`);
  return errors;
}
