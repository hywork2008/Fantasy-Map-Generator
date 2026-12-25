import { pow } from "@/simulation/deterministicMath";
import type { CultureTemplate, SiteScore } from "./siteScore";

/** Real-world peoples, most of them rare, beside fantasy races and undead realms. Generation draws by position and `add()` picks by index: keep the order. */
export function darkFantasyCultures({ bd, h, n, s, sf, t, td }: SiteScore): CultureTemplate[] {
  return [
    // common real-world English
    {
      name: "Angshire",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10) / sf(i),
      shield: "heater"
    },
    {
      name: "Enlandic",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 12),
      shield: "heater"
    },
    {
      name: "Westen",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10),
      shield: "heater"
    },
    {
      name: "Nortumbic",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 7),
      shield: "heater"
    },
    {
      name: "Mercian",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 9),
      shield: "heater"
    },
    {
      name: "Kentian",
      base: 1,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 12),
      shield: "heater"
    },
    // rare real-world western
    {
      name: "Norse",
      base: 6,
      odd: 0.7,
      sort: (i: number) => n(i) / td(i, 5) / sf(i),
      shield: "oldFrench"
    },
    {
      name: "Schwarzen",
      base: 0,
      odd: 0.3,
      sort: (i: number) => n(i) / td(i, 10) / bd(i, [6, 8]),
      shield: "gonfalon"
    },
    {
      name: "Luarian",
      base: 2,
      odd: 0.3,
      sort: (i: number) => n(i) / td(i, 12) / bd(i, [6, 8]),
      shield: "oldFrench"
    },
    {
      name: "Hetallian",
      base: 3,
      odd: 0.3,
      sort: (i: number) => n(i) / td(i, 15),
      shield: "oval"
    },
    {
      name: "Astellian",
      base: 4,
      odd: 0.3,
      sort: (i: number) => n(i) / td(i, 16),
      shield: "spanish"
    },
    // rare real-world exotic
    {
      name: "Kiswaili",
      base: 28,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 29) / bd(i, [1, 3, 5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Yoruba",
      base: 21,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 15) / bd(i, [5, 7]),
      shield: "vesicaPiscis"
    },
    {
      name: "Koryo",
      base: 10,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 12) / t[i],
      shield: "round"
    },
    {
      name: "Hantzu",
      base: 11,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "banner"
    },
    {
      name: "Yamoto",
      base: 12,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 15) / t[i],
      shield: "round"
    },
    {
      name: "Guantzu",
      base: 30,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 17),
      shield: "banner"
    },
    {
      name: "Ulus",
      base: 31,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
      shield: "banner"
    },
    {
      name: "Turan",
      base: 16,
      odd: 0.05,
      sort: (i: number) => n(i) / td(i, 12),
      shield: "round"
    },
    {
      name: "Berberan",
      base: 17,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 19) / bd(i, [1, 2, 3], 7)) * t[i],
      shield: "round"
    },
    {
      name: "Eurabic",
      base: 18,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 26) / bd(i, [1, 2], 7)) * t[i],
      shield: "round"
    },
    {
      name: "Slovan",
      base: 5,
      odd: 0.05,
      sort: (i: number) => (n(i) / td(i, 6)) * t[i],
      shield: "round"
    },
    {
      name: "Keltan",
      base: 22,
      odd: 0.1,
      sort: (i: number) => n(i) / pow(td(i, 11), 0.5) / bd(i, [6, 8]),
      shield: "vesicaPiscis"
    },
    {
      name: "Elladan",
      base: 7,
      odd: 0.2,
      sort: (i: number) => (n(i) / td(i, 18) / sf(i)) * h[i],
      shield: "boeotian"
    },
    {
      name: "Amazones",
      base: 7,
      odd: 0.25,
      sort: (i: number) => (n(i) / td(i, 18) / sf(i)) * h[i],
      shield: "boeotian",
      raceKey: "amazones"
    },
    {
      name: "Romian",
      base: 8,
      odd: 0.2,
      sort: (i: number) => n(i) / td(i, 14) / t[i],
      shield: "roman"
    },
    // Fantasy cultures with separate race
    {
      name: "Eldar",
      base: 33,
      personNameBase: 22, // Celtic mythic
      odd: 0.5,
      sort: (i: number) => (n(i) / bd(i, [6, 7, 8, 9], 10)) * t[i],
      shield: "fantasy5",
      raceKey: "elf"
    },
    {
      name: "Trow",
      base: 34,
      personNameBase: 23, // Mesopotamian
      odd: 0.8,
      sort: (i: number) => (n(i) / bd(i, [7, 8, 9, 12], 10)) * t[i],
      shield: "hessen",
      raceKey: "dark_elf"
    },
    {
      name: "Durinn",
      base: 35,
      personNameBase: 6, // Nordic
      odd: 0.8,
      sort: (i: number) => n(i) + h[i],
      shield: "erebor",
      raceKey: "dwarf"
    },
    {
      name: "Kobblin",
      base: 36,
      odd: 0.8,
      sort: (i: number) => t[i] - s[i],
      shield: "moriaOrc",
      raceKey: "goblin"
    },
    {
      name: "Uruk",
      base: 37,
      odd: 0.8,
      sort: (i: number) => (h[i] * t[i]) / bd(i, [1, 2, 10, 11]),
      shield: "urukHai",
      raceKey: "orc"
    },
    {
      name: "Yotunn",
      base: 38,
      personNameBase: 6,
      odd: 0.8,
      sort: (i: number) => td(i, -10),
      shield: "pavise",
      raceKey: "giant"
    },
    {
      name: "Drake",
      base: 39,
      personNameBase: 11, // Chinese
      odd: 0.9,
      sort: (i: number) => -s[i],
      shield: "fantasy2",
      raceKey: "draconic"
    },
    {
      name: "Rakhnid",
      base: 40,
      odd: 0.9,
      sort: (i: number) => t[i] - s[i],
      shield: "horsehead2",
      raceKey: "arachnid"
    },
    {
      name: "Veldan",
      base: 44,
      odd: 0.8,
      sort: (i: number) => n(i) / bd(i, [3, 4, 6, 7, 8], 8),
      shield: "fantasy4",
      raceKey: "beastfolk"
    },
    // Dark Fantasy alone permits an open Demon realm. High Fantasy Demons
    // remain stateless infiltrators (or unaffiliated wanderers).
    {
      name: "Nethrakan",
      base: 41,
      personNameBase: 23, // Mesopotamian / infernal naming sphere
      odd: 0.45,
      sort: (i: number) => (t[i] - s[i]) / bd(i, [1, 2, 10, 11]),
      shield: "fantasy3",
      raceKey: "demon"
    },
    // Undead realm ruled by an immortal Lich: 1 is typical (guaranteed at least 1 in Dark Fantasy), 2 is extremely rare.
    {
      name: "Morbane",
      base: 41,
      personNameBase: 23,
      odd: 1,
      sort: (i: number) => (td(i, -1) * h[i]) / bd(i, [1, 2, 10, 11]),
      shield: "gothic",
      raceKey: "lich"
    },
    {
      name: "Ossuaria",
      base: 41,
      personNameBase: 23,
      odd: 0.05,
      sort: (i: number) => (td(i, -1) * h[i]) / bd(i, [1, 2, 10, 11]),
      shield: "gothic",
      raceKey: "lich"
    },
    // Aristocratic Vampire realm: hidden lords ruling over living subjects and thralls
    {
      name: "Sanguinia",
      base: 1,
      personNameBase: 1,
      odd: 0.5,
      sort: (i: number) => (td(i, -1) * h[i]) / bd(i, [1, 2, 10, 11]),
      shield: "gothic",
      raceKey: "vampire"
    }
  ];
}
