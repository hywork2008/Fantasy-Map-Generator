import { pow } from "@/simulation/deterministicMath";
import type { CultureTemplate, SiteScore } from "./siteScore";

/** Peoples of the ancient Mediterranean world and its neighbours. Generation draws by position and `add()` picks by index: keep the order. */
export function antiqueCultures({ bd, h, n, sf, t, td }: SiteScore): CultureTemplate[] {
  return [
    {
      name: "Roman",
      base: 8,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 14) / t[i],
      shield: "roman"
    }, // Roman
    {
      name: "Roman",
      base: 8,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 15) / sf(i),
      shield: "roman"
    }, // Roman
    {
      name: "Roman",
      base: 8,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 16) / sf(i),
      shield: "roman"
    }, // Roman
    {
      name: "Roman",
      base: 8,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 17) / t[i],
      shield: "roman"
    }, // Roman
    {
      name: "Hellenic",
      base: 7,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 18) / sf(i)) * h[i],
      shield: "boeotian"
    }, // Greek
    {
      name: "Hellenic",
      base: 7,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 19) / sf(i)) * h[i],
      shield: "boeotian"
    }, // Greek
    {
      name: "Macedonian",
      base: 7,
      odd: 0.5,
      sort: (i: number) => (n(i) / td(i, 12)) * h[i],
      shield: "round"
    }, // Greek
    {
      name: "Celtic",
      base: 22,
      odd: 1,
      sort: (i: number) => n(i) / pow(td(i, 11), 0.5) / bd(i, [6, 8]),
      shield: "round"
    },
    {
      name: "Germanic",
      base: 0,
      odd: 1,
      sort: (i: number) => n(i) / pow(td(i, 10), 0.5) / bd(i, [6, 8]),
      shield: "round"
    },
    {
      name: "Persian",
      base: 24,
      odd: 0.8,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "oval"
    }, // Iranian
    {
      name: "Scythian",
      base: 24,
      odd: 0.5,
      sort: (i: number) => n(i) / pow(td(i, 11), 0.5) / bd(i, [4]),
      shield: "round"
    }, // Iranian
    {
      name: "Cantabrian",
      base: 20,
      odd: 0.5,
      sort: (i: number) => (n(i) / td(i, 16)) * h[i],
      shield: "oval"
    }, // Basque
    {
      name: "Estian",
      base: 9,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 5)) * t[i],
      shield: "pavise"
    }, // Finnic
    {
      name: "Carthaginian",
      base: 42,
      odd: 0.3,
      sort: (i: number) => n(i) / td(i, 20) / sf(i),
      shield: "oval"
    }, // Levantine
    {
      name: "Hebrew",
      base: 42,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 19)) * sf(i),
      shield: "oval"
    }, // Levantine
    {
      name: "Mesopotamian",
      base: 23,
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 22) / bd(i, [1, 2, 3]),
      shield: "oval"
    }, // Mesopotamian
    {
      // Classical Amazons culture with Amazones race
      name: "Amazones",
      base: 7,
      odd: 0.35,
      sort: (i: number) => (n(i) / td(i, 18) / sf(i)) * h[i],
      shield: "boeotian",
      raceKey: "amazones"
    }
  ];
}
