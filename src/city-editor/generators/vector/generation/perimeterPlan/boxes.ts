import type { Point } from "@/city-editor/types/document";

/** The bounding box of `points`, `pad` wider all round. */
export const boxOf = (points: Point[], pad = 0) => ({
  minX: Math.min(...points.map(p => p[0])) - pad,
  minY: Math.min(...points.map(p => p[1])) - pad,
  maxX: Math.max(...points.map(p => p[0])) + pad,
  maxY: Math.max(...points.map(p => p[1])) + pad
});
export type Box = ReturnType<typeof boxOf>;
export const boxesMeet = (a: Box, b: Box) =>
  a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
