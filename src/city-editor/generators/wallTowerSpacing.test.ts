import { describe, expect, it } from "vitest";
import type { Point } from "@/city-editor/types/primitives";
import { curtainTowerStations, wallTowerSpacingMeters } from "./wallTowerSpacing";

const gaps = (alongs: number[]) => alongs.slice(1).map((along, i) => along - alongs[i]);

describe("curtain tower stations", () => {
  it("defaults to 50 m and clamps the setting", () => {
    expect(wallTowerSpacingMeters(undefined)).toBe(50);
    expect(wallTowerSpacingMeters(Number.NaN)).toBe(50);
    expect(wallTowerSpacingMeters(5)).toBe(20);
    expect(wallTowerSpacingMeters(240)).toBe(100);
  });

  it("divides a wall into equal steps of at most the spacing", () => {
    const line: Point[] = [
      [0, 0],
      [300, 0],
      [300, 130]
    ];
    const stations = curtainTowerStations(line, 50, () => false);
    expect(stations).toHaveLength(9);
    for (const gap of gaps(stations.map(s => s.along))) expect(gap).toBeCloseTo(430 / 9, 6);
    expect(stations[0].along).toBeCloseTo(430 / 18, 6);
    expect(stations.at(-1)!.point[0]).toBeCloseTo(300, 6);
  });

  it("moves a displaced tower so that no gap exceeds 1.4 times the spacing", () => {
    const line: Point[] = [
      [0, 0],
      [500, 0]
    ];
    // A gate at 175 m and a 20 m river from 320 to 340 m.
    const blocked = ([x]: Point) => Math.abs(x - 175) < 25 || (x > 320 && x < 340);
    const alongs = curtainTowerStations(line, 50, blocked).map(s => s.along);
    expect(alongs.every(a => !blocked([a, 0]))).toBe(true);
    for (const gap of gaps(alongs)) expect(gap).toBeLessThanOrEqual(70 + 1e-6);
  });

  it("leaves a stretch no tower may cross without towers and resumes beyond it", () => {
    const line: Point[] = [
      [0, 0],
      [500, 0]
    ];
    const blocked = ([x]: Point) => x > 150 && x < 300;
    const alongs = curtainTowerStations(line, 50, blocked).map(s => s.along);
    expect(alongs.some(a => a > 300)).toBe(true);
    expect(alongs.every(a => a <= 150 || a >= 300)).toBe(true);
    for (const gap of gaps(alongs.filter(a => a <= 150))) expect(gap).toBeLessThanOrEqual(70);
    for (const gap of gaps(alongs.filter(a => a >= 300))) expect(gap).toBeLessThanOrEqual(70);
  });
});
