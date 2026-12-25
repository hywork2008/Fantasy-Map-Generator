import type { CultureTemplate, SiteScore } from "./siteScore";

/** Real-world European peoples. Generation draws by position and `add()` picks by index: keep the order. */
export function europeanCultures({ bd, h, n, sf, t, td }: SiteScore): CultureTemplate[] {
  return [
    {
      name: "Shwazen",
      base: 0,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10) / bd(i, [6, 8]),
      shield: "swiss"
    },
    {
      name: "Angshire",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10) / sf(i),
      shield: "wedged"
    },
    {
      name: "Luari",
      base: 2,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 12) / bd(i, [6, 8]),
      shield: "french"
    },
    {
      name: "Tallian",
      base: 3,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 15),
      shield: "horsehead"
    },
    {
      name: "Astellian",
      base: 4,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 16),
      shield: "spanish"
    },
    {
      name: "Slovan",
      base: 5,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 6)) * t[i],
      shield: "polish"
    },
    {
      name: "Norse",
      base: 6,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 5),
      shield: "heater"
    },
    {
      name: "Elladan",
      base: 7,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "boeotian"
    },
    {
      name: "Romian",
      base: 8,
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 15) / t[i],
      shield: "roman"
    },
    {
      name: "Soumi",
      base: 9,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [9])) * t[i],
      shield: "pavise"
    },
    {
      name: "Portuzian",
      base: 13,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 17) / sf(i),
      shield: "renaissance"
    },
    {
      name: "Vengrian",
      base: 15,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 11) / bd(i, [4])) * t[i],
      shield: "horsehead2"
    },
    {
      name: "Turchian",
      base: 16,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 14),
      shield: "round"
    },
    {
      name: "Euskati",
      base: 20,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 15)) * h[i],
      shield: "oldFrench"
    },
    {
      name: "Keltan",
      base: 22,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 11) / bd(i, [6, 8])) * t[i],
      shield: "oval"
    },
    {
      // Amazones race (female_only); culture keeps Greek naming base
      name: "Amazones",
      base: 7,
      odd: 0.08,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "boeotian",
      raceKey: "amazones"
    }
  ];
}
