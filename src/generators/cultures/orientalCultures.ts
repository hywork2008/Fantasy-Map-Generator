import type { CultureTemplate, SiteScore } from "./siteScore";

/** Real-world peoples of Asia, North Africa and Oceania. Generation draws by position and `add()` picks by index: keep the order. */
export function orientalCultures({ bd, h, n, sf, t, td }: SiteScore): CultureTemplate[] {
  return [
    {
      name: "Koryo",
      base: 10,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 12) / t[i],
      shield: "round"
    },
    {
      name: "Hantzu",
      base: 11,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "banner"
    },
    {
      name: "Yamoto",
      base: 12,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 15) / t[i],
      shield: "round"
    },
    {
      name: "Turchian",
      base: 16,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 12),
      shield: "round"
    },
    {
      name: "Berberan",
      base: 17,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 19) / bd(i, [1, 2, 3], 7)) * t[i],
      shield: "oval"
    },
    {
      name: "Eurabic",
      base: 18,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 26) / bd(i, [1, 2], 7)) * t[i],
      shield: "oval"
    },
    {
      name: "Efratic",
      base: 23,
      odd: 0.1,
      sort: (i: number) => (n(i) / td(i, 22)) * t[i],
      shield: "round"
    },
    {
      name: "Tehrani",
      base: 24,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "round"
    },
    {
      name: "Maui",
      base: 25,
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 24) / sf(i) / t[i],
      shield: "vesicaPiscis"
    },
    {
      name: "Carnatic",
      base: 26,
      odd: 0.5,
      sort: (i: number) => n(i) / td(i, 26),
      shield: "round"
    },
    {
      name: "Vietic",
      base: 29,
      odd: 0.8,
      sort: (i: number) => n(i) / td(i, 25) / bd(i, [7], 7) / t[i],
      shield: "banner"
    },
    {
      name: "Guantzu",
      base: 30,
      odd: 0.5,
      sort: (i: number) => n(i) / td(i, 17),
      shield: "banner"
    },
    {
      name: "Ulus",
      base: 31,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
      shield: "banner"
    }
  ];
}
