import { afterEach, expect, it } from "vitest";
import { type WorldContext, worldContext } from "@/context/worldContext";
import { elevationAllowsFormalHarbor } from "./portCandidates";

const shared = { ...worldContext };
afterEach(() => {
  Object.assign(worldContext, shared);
});

const makeWorld = (heightExponent: number) =>
  ({ options: { heightExponent }, pack: { cells: { h: [30] } } }) as unknown as WorldContext;

it("judges a harbour's height by the exponent of the world it is given, not of the live one", () => {
  const [flat, steep] = [makeWorld(1.5), makeWorld(2.2)];

  Object.assign(worldContext, steep);
  expect(elevationAllowsFormalHarbor(flat, 0)).toBe(true);
  Object.assign(worldContext, flat);
  expect(elevationAllowsFormalHarbor(steep, 0)).toBe(false);
});
