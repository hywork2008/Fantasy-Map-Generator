import { describe, expect, it } from "vitest";
import { CART_GRADE, gradedRoute } from "./reliefRoutes";

describe("approach roads wind up relief too steep for carts (natural relief §6.3)", () => {
  it("climbs a 40% cone in bends, every straight stretch within the cart grade", () => {
    const heightAt = (p: [number, number]) => Math.max(0, 100 - 0.4 * Math.hypot(p[0], p[1])),
      route = gradedRoute(
        [-400, 0],
        [-30, 0],
        heightAt as never,
        () => false,
        () => false,
        500
      )!;
    expect(route).toBeDefined();
    expect(route[0]).toEqual([-400, 0]);
    expect(route.at(-1)).toEqual([-30, 0]);
    // Far longer than the 370 m straight line: it winds.
    const length = route.slice(1).reduce((n, b, k) => n + Math.hypot(b[0] - route[k][0], b[1] - route[k][1]), 0);
    expect(length).toBeGreaterThan((370 / (CART_GRADE / 0.4)) * 0.7);
    // Most of the way keeps to the cart grade; only the hairpins' own steps cross the fall line.
    let within = 0,
      all = 0;
    for (let k = 1; k < route.length; k++) {
      const run = Math.hypot(route[k][0] - route[k - 1][0], route[k][1] - route[k - 1][1]);
      all += run;
      if (Math.abs(heightAt(route[k] as never) - heightAt(route[k - 1] as never)) / run <= CART_GRADE + 1e-6)
        within += run;
    }
    expect(within / all).toBeGreaterThan(0.8);
  });

  it("keeps away from blocked ground and finds no way where none exists", () => {
    const route = gradedRoute(
      [-200, 0],
      [200, 0],
      () => 0,
      p => Math.abs(p[0]) < 40 && p[1] < 100,
      () => false,
      300
    )!;
    expect(route.every(p => !(Math.abs(p[0]) < 40 && p[1] < 100))).toBe(true);
    expect(
      gradedRoute(
        [-200, 0],
        [200, 0],
        () => 0,
        p => Math.abs(p[0]) < 10,
        () => false,
        300
      )
    ).toBeUndefined();
  });

  it("leaves from a nearby start where the way is easier: down the valley, not across its side", () => {
    // A valley along y = 120 with 80% sides: the drawn start stands 96 m up its side, the other on its floor.
    const heightAt = (p: [number, number]) => 0.8 * Math.abs(p[1] - 120),
      route = gradedRoute(
        [-300, 0],
        [300, 120],
        heightAt as never,
        () => false,
        () => false,
        400,
        CART_GRADE,
        8,
        [{ point: [-300, 120], cost: 60 }]
      )!;
    expect(route[0]).toEqual([-300, 120]);
    expect(route.at(-1)).toEqual([300, 120]);
  });

  it("evaluates terrain lazily only within a local window rather than scanning the whole map", () => {
    let heightCalls = 0;
    let blockedCalls = 0;
    const route = gradedRoute(
      [0, 0],
      [80, 0],
      () => {
        heightCalls++;
        return 0;
      },
      () => {
        blockedCalls++;
        return false;
      },
      () => false,
      1200
    );
    expect(route).toBeDefined();
    // Full 2400 m x 2400 m map at 8 m step would be 90,601 cells; local lazy search touches only a tiny fraction.
    expect(heightCalls).toBeLessThan(2500);
    expect(blockedCalls).toBeLessThan(2500);
  });

  it("aborts unroutable cliff searches within maxExpansions without exploring the full map", () => {
    let heightCalls = 0;
    const route = gradedRoute(
      [0, 0],
      [120, 0],
      ([x]) => {
        heightCalls++;
        return x >= 60 ? 80 : 0;
      },
      () => false,
      () => false,
      1200,
      CART_GRADE,
      8,
      [],
      { maxExpansions: 500 }
    );
    expect(route).toBeUndefined();
    expect(heightCalls).toBeLessThan(2000);
  });
});
