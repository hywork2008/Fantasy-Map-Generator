import type { PackedGraph } from "@/types/PackedGraph";

/** Side of a cell, in pixels. */
export const DRAWN_CELL_SIZE = 10;

/** A map drawn with characters, a cell of 10 × 10 px (1 px = 1 km) each: `~` sea, `o` lake, the rest land. */
export function createDrawnPack(rows: string[]): PackedGraph {
  const width = rows[0].length;
  const chars = rows.join("");
  const at = (x: number, y: number) => (x >= 0 && x < width && y >= 0 && y < rows.length ? y * width + x : -1);
  const c = [...chars].map((_, i) => {
    const [x, y] = [i % width, Math.floor(i / width)];
    return [at(x - 1, y), at(x + 1, y), at(x, y - 1), at(x, y + 1)].filter(cell => cell >= 0);
  });
  const kind = (i: number) => (chars[i] === "~" || chars[i] === "o" ? chars[i] : "#");
  const f = new Uint16Array(chars.length);
  const features: unknown[] = [0];
  for (let start = 0; start < chars.length; start++) {
    if (f[start]) continue;
    const id = features.length;
    const stack = [start];
    f[start] = id;
    let cells = 0;
    for (let cell = stack.pop(); cell !== undefined; cell = stack.pop()) {
      cells++;
      for (const next of c[cell]) {
        if (f[next] || kind(next) !== kind(start)) continue;
        f[next] = id;
        stack.push(next);
      }
    }
    features.push({ i: id, type: { "~": "ocean", o: "lake", "#": "island" }[kind(start)], cells });
  }
  return {
    cells: {
      i: Uint32Array.from(chars, (_, i) => i),
      c,
      p: [...chars].map((_, i) => [(i % width) * DRAWN_CELL_SIZE + 5, Math.floor(i / width) * DRAWN_CELL_SIZE + 5]),
      h: Uint8Array.from(chars, (_, i) => (kind(i) === "#" ? 30 : 10)),
      f,
      haven: Uint32Array.from(chars, (_, i) => (kind(i) === "#" ? (c[i].find(n => kind(n) !== "#") ?? 0) : 0))
    },
    features
  } as unknown as PackedGraph;
}
