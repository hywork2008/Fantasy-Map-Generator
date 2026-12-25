import type { CultureTemplate, SiteScore } from "./siteScore";

/** Real-world peoples of all continents. Generation draws by position and `add()` picks by index: keep the order. */
export function worldCultures({ bd, h, n, sf, t, td }: SiteScore): CultureTemplate[] {
  return [
    {
      name: "Shwazen",
      base: 0,
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 10) / bd(i, [6, 8]),
      shield: "hessen"
    },
    {
      name: "Angshire",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10) / sf(i),
      shield: "heater"
    },
    {
      name: "Luari",
      base: 2,
      odd: 0.6,
      sort: (i: number) => n(i) / td(i, 12) / bd(i, [6, 8]),
      shield: "oldFrench"
    },
    {
      name: "Tallian",
      base: 3,
      odd: 0.6,
      sort: (i: number) => n(i) / td(i, 15),
      shield: "horsehead2"
    },
    {
      name: "Astellian",
      base: 4,
      odd: 0.6,
      sort: (i: number) => n(i) / td(i, 16),
      shield: "spanish"
    },
    {
      name: "Slovan",
      base: 5,
      odd: 0.7,
      sort: (i: number) => (n(i) / td(i, 6)) * t[i],
      shield: "round"
    },
    {
      name: "Norse",
      base: 6,
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 5),
      shield: "heater"
    },
    {
      name: "Elladan",
      base: 7,
      odd: 0.7,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "boeotian"
    },
    {
      name: "Amazones",
      base: 7,
      odd: 0.15,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "boeotian",
      raceKey: "amazones"
    },
    {
      name: "Romian",
      base: 8,
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 15),
      shield: "roman"
    },
    {
      name: "Soumi",
      base: 9,
      odd: 0.3,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [9])) * t[i],
      shield: "pavise"
    },
    {
      name: "Koryo",
      base: 10,
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 12) / t[i],
      shield: "round"
    },
    {
      name: "Hantzu",
      base: 11,
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "banner"
    },
    {
      name: "Yamoto",
      base: 12,
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 15) / t[i],
      shield: "round"
    },
    {
      name: "Portuzian",
      base: 13,
      odd: 0.4,
      sort: (i: number) => n(i) / td(i, 17) / sf(i),
      shield: "spanish"
    },
    {
      name: "Nawatli",
      base: 14,
      odd: 0.1,
      sort: (i: number) => h[i] / td(i, 18) / bd(i, [7]),
      shield: "square"
    },
    {
      name: "Vengrian",
      base: 15,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 11) / bd(i, [4])) * t[i],
      shield: "wedged"
    },
    {
      name: "Turchian",
      base: 16,
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "round"
    },
    {
      name: "Berberan",
      base: 17,
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 19) / bd(i, [1, 2, 3], 7)) * t[i],
      shield: "round"
    },
    {
      name: "Eurabic",
      base: 18,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 26) / bd(i, [1, 2], 7)) * t[i],
      shield: "round"
    },
    {
      name: "Inuk",
      base: 19,
      odd: 0.05,
      sort: (i: number) => td(i, -1) / bd(i, [10, 11]) / sf(i),
      shield: "square"
    },
    {
      name: "Euskati",
      base: 20,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 15)) * h[i],
      shield: "spanish"
    },
    {
      name: "Yoruba",
      base: 21,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 15) / bd(i, [5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Keltan",
      base: 22,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 11) / bd(i, [6, 8])) * t[i],
      shield: "vesicaPiscis"
    },
    {
      name: "Efratic",
      base: 23,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 22)) * t[i],
      shield: "diamond"
    },
    {
      name: "Tehrani",
      base: 24,
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "round"
    },
    {
      name: "Maui",
      base: 25,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 24) / sf(i) / t[i],
      shield: "round"
    },
    {
      name: "Carnatic",
      base: 26,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 26),
      shield: "round"
    },
    {
      name: "Inqan",
      base: 27,
      odd: 0.05,
      sort: (i: number) => h[i] / td(i, 13),
      shield: "square"
    },
    {
      name: "Kiswaili",
      base: 28,
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 29) / bd(i, [1, 3, 5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Vietic",
      base: 29,
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 25) / bd(i, [7], 7) / t[i],
      shield: "banner"
    },
    {
      name: "Guantzu",
      base: 30,
      odd: 0.1,
      sort: (i: number) => n(i) / td(i, 17),
      shield: "banner"
    },
    {
      name: "Ulus",
      base: 31,
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
      shield: "banner"
    },
    {
      name: "Hebrew",
      base: 42,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 18)) * sf(i),
      shield: "oval"
    } // Levantine
  ];
}
