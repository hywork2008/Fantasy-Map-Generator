import { collectEdges, listSourceFiles, TEST_FILE } from "./layers";

/**
 * Import cycle check over all of src, run by lint:architecture.
 *
 * Only static value imports count: they fix the module evaluation order, so a cycle of them can
 * read a constant before it is initialised. Type-only imports are erased and `import()` runs later.
 * There is no allowlist: move the shared declaration to a module below both.
 */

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

/** The shortest way from a file back to itself, staying inside `members`. */
function shortestCycle(graph: Graph, start: string, members: ReadonlySet<string>): string[] {
  const previous = new Map<string, string>();
  const queue = [start];
  for (const file of queue) {
    for (const target of graph.get(file) ?? []) {
      if (target === start) {
        const cycle = [start];
        for (let at = file; at !== start; at = previous.get(at) as string) cycle.unshift(at);
        return [start, ...cycle];
      }
      if (!members.has(target) || previous.has(target)) continue;
      previous.set(target, file);
      queue.push(target);
    }
  }
  return [];
}

/** Returns one error per group of files that import each other (empty when clean) and prints the outcome. */
export function checkCycles(): string[] {
  const files = listSourceFiles("src");
  const graph: Graph = new Map(files.map(file => [file, new Set<string>()]));
  for (const file of files)
    for (const edge of collectEdges(file))
      if (!edge.dynamic && !TEST_FILE.test(edge.target) && graph.has(edge.target)) graph.get(file)?.add(edge.target);

  const groups = new Map<number, Set<string>>();
  for (const [file, id] of componentIds(graph)) groups.set(id, (groups.get(id) ?? new Set<string>()).add(file));

  const errors: string[] = [];
  for (const members of groups.values()) {
    const [first] = members;
    if (members.size === 1 && !graph.get(first)?.has(first)) continue;
    const shortest = [...members]
      .map(file => shortestCycle(graph, file, members))
      .reduce((best, cycle) => (cycle.length < best.length ? cycle : best));
    errors.push(`import cycle (${members.size} files involved): ${shortest.join(" -> ")}`);
  }
  if (!errors.length) console.log(`  Import cycles: none (${files.length} modules).`);
  return errors;
}
