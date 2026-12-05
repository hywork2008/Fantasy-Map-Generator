import { afterEach, describe, expect, it } from "vitest";
import { SimulatedCurrentClimateConstants } from "../data/constants";
import { computeSimulatedCurrentClimate, type SimulatedCurrentClimateWorld } from "./oceanCurrentGyreClimate";

const SIZE = 20;
const COAST_X = 10; // columns < COAST_X are ocean, the rest land

/** 20×20 square grid, 4-neighbour; latitudes 60°N (top) → 20°N (bottom), ≈222 km per cell. */
function world({
  angle,
  windBearing = 90,
  barrierColumn
}: {
  angle: number;
  windBearing?: number;
  barrierColumn?: number;
}): SimulatedCurrentClimateWorld {
  const n = SIZE * SIZE;
  const points: [number, number][] = [];
  const c: number[][] = [];
  const h = new Uint8Array(n);
  const f = new Uint16Array(n);
  const currentAngle = new Uint16Array(n);
  const currentSpeed = new Uint8Array(n);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      points.push([x + 0.5, y + 0.5]);
      c.push(
        [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1],
          [x, y + 1]
        ]
          .filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE)
          .map(([nx, ny]) => ny * SIZE + nx)
      );
      const ocean = x < COAST_X;
      h[i] = ocean ? 5 : x === barrierColumn ? 70 : 30;
      f[i] = ocean ? 1 : 2;
      if (ocean) {
        currentAngle[i] = angle;
        currentSpeed[i] = 160;
      }
    }
  }
  return {
    options: {
      temperatureEquator: 27,
      temperatureNorthPole: -30,
      temperatureSouthPole: -15,
      winds: Array(6).fill(windBearing)
    },
    mapCoordinates: { latN: 60, latT: 40 },
    graphHeight: SIZE,
    grid: {
      points,
      features: [0, { type: "ocean" }, { type: "island" }],
      cells: { h, f, c, currentAngle, currentSpeed }
    }
  };
}

const at = (x: number, y: number) => y * SIZE + x;

const constants = SimulatedCurrentClimateConstants as unknown as Record<string, number>;
const defaults = { ...constants };
afterEach(() => Object.assign(constants, defaults));

describe("computeSimulatedCurrentClimate", () => {
  it("warms downstream of a poleward current and cools downstream of an equatorward one", () => {
    const poleward = computeSimulatedCurrentClimate(world({ angle: 270 }))!; // screen y points south
    const equatorward = computeSimulatedCurrentClimate(world({ angle: 90 }))!;
    expect(poleward.annual[at(5, 10)]).toBeGreaterThan(1);
    expect(equatorward.annual[at(5, 10)]).toBeLessThan(-1);
    // Warm anomaly softens the seasons; the cold side leaves the amplitude alone.
    expect(poleward.amplitude[at(5, 10)]).toBeLessThan(0);
    expect(equatorward.amplitude[at(5, 10)]).toBe(0);
  });

  it("carries the coastal anomaly farther inland when the wind blows onshore", () => {
    // The shipped gain is 0 (P6-5 fit); the mechanism stays available.
    constants.WIND_REACH_GAIN = 1.5;
    const onshore = computeSimulatedCurrentClimate(world({ angle: 270, windBearing: 90 }))!; // toward the east
    const offshore = computeSimulatedCurrentClimate(world({ angle: 270, windBearing: 270 }))!;
    const coast = onshore.annual[at(COAST_X, 8)];
    expect(coast).toBeGreaterThan(0);
    const inland = at(COAST_X + 5, 8);
    expect(onshore.annual[inland]).toBeGreaterThan(0.1 * coast);
    expect(offshore.annual[inland]).toBeLessThan(0.5 * onshore.annual[inland]);
    expect(onshore.annual[at(COAST_X + 2, 8)]).toBeLessThan(coast);
  });

  it("weakens behind high ground", () => {
    const open = computeSimulatedCurrentClimate(world({ angle: 270 }))!;
    const ridge = computeSimulatedCurrentClimate(world({ angle: 270, barrierColumn: COAST_X + 2 }))!;
    const behind = at(COAST_X + 4, 8);
    expect(ridge.annual[behind]).toBeCloseTo(open.annual[behind] * 0.5, 4);
  });
});
