import type { CultureTemplate, SiteScore } from "./siteScore";

/** Fantasy races beside a few human peoples. Generation draws by position and `add()` picks by index: keep the order. */
export function highFantasyCultures({ bd, h, n, s, t, td }: SiteScore): CultureTemplate[] {
  return [
    // Culture name + separate race (raceKey) — no race parentheticals in names
    {
      name: "Quenian",
      base: 33,
      // Person names: Greek mythic/ancient only (places stay Elven Markov)
      personNameBase: 7,
      odd: 1,
      sort: (i: number) => (n(i) / bd(i, [6, 7, 8, 9], 10)) * t[i],
      shield: "gondor",
      raceKey: "elf"
    },
    {
      name: "Eldar",
      base: 33,
      // Distinct homeland sphere — Celtic mythic (not mixed with Quenian Greek)
      personNameBase: 22,
      odd: 1,
      sort: (i: number) => (n(i) / bd(i, [6, 7, 8, 9], 10)) * t[i],
      shield: "noldor",
      raceKey: "elf"
    },
    {
      name: "Trow",
      base: 34,
      personNameBase: 23, // Mesopotamian
      odd: 0.9,
      sort: (i: number) => (n(i) / bd(i, [7, 8, 9, 12], 10)) * t[i],
      shield: "hessen",
      raceKey: "dark_elf"
    },
    {
      name: "Lothian",
      base: 34,
      personNameBase: 42, // Levantine
      odd: 0.3,
      sort: (i: number) => (n(i) / bd(i, [7, 8, 9, 12], 10)) * t[i],
      shield: "wedged",
      raceKey: "dark_elf"
    },
    {
      name: "Dunirr",
      base: 35,
      personNameBase: 6, // Nordic
      odd: 1,
      sort: (i: number) => n(i) + h[i],
      shield: "ironHills",
      raceKey: "dwarf"
    },
    {
      name: "Khazadur",
      base: 35,
      personNameBase: 0, // German heroic
      odd: 1,
      sort: (i: number) => n(i) + h[i],
      shield: "erebor",
      raceKey: "dwarf"
    },
    {
      name: "Kobold",
      base: 36,
      odd: 1,
      sort: (i: number) => t[i] - s[i],
      shield: "moriaOrc",
      raceKey: "goblin"
    },
    {
      name: "Uruk",
      base: 37,
      odd: 1,
      sort: (i: number) => h[i] * t[i],
      shield: "urukHai",
      raceKey: "orc"
    },
    {
      name: "Ugluk",
      base: 37,
      odd: 0.5,
      sort: (i: number) => (h[i] * t[i]) / bd(i, [1, 2, 10, 11]),
      shield: "moriaOrc",
      raceKey: "orc"
    },
    {
      name: "Yotunn",
      base: 38,
      personNameBase: 6, // Nordic giants
      odd: 0.7,
      sort: (i: number) => td(i, -10),
      shield: "pavise",
      raceKey: "giant"
    },
    {
      name: "Rake",
      base: 39,
      personNameBase: 11, // Chinese mythic
      odd: 0.7,
      sort: (i: number) => -s[i],
      shield: "fantasy2",
      raceKey: "draconic"
    },
    {
      name: "Arago",
      base: 40,
      odd: 0.7,
      sort: (i: number) => t[i] - s[i],
      shield: "horsehead2",
      raceKey: "arachnid"
    },
    // Fantasy human cultures
    {
      name: "Anor",
      base: 32,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 10),
      shield: "fantasy5",
      raceKey: "human"
    },
    {
      name: "Dail",
      base: 32,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 13),
      shield: "roman",
      raceKey: "human"
    },
    {
      name: "Rohand",
      base: 16,
      odd: 1,
      sort: (i: number) => n(i) / td(i, 16),
      shield: "round",
      raceKey: "human"
    },
    {
      name: "Dulandir",
      base: 31,
      odd: 1,
      sort: (i: number) => (n(i) / td(i, 5) / bd(i, [2, 4, 10], 7)) * t[i],
      shield: "easterling",
      raceKey: "human"
    },
    {
      name: "Amazones",
      base: 7,
      odd: 0.6,
      sort: (i: number) => (n(i) / td(i, 18)) * h[i],
      shield: "boeotian",
      raceKey: "amazones"
    },
    {
      name: "Veldan",
      base: 44,
      odd: 0.7,
      sort: (i: number) => n(i) / bd(i, [3, 4, 6, 7, 8], 8),
      shield: "fantasy4",
      raceKey: "beastfolk"
    },
    // Undead realm ruled by an immortal Lich: ~5% chance in High Fantasy.
    {
      name: "Morbane",
      base: 41,
      personNameBase: 23,
      odd: 0.05,
      sort: (i: number) => (td(i, -1) * h[i]) / bd(i, [1, 2, 10, 11]),
      shield: "gothic",
      raceKey: "lich"
    },
    // Aristocratic Vampire realm: rare in High Fantasy (~5% chance).
    {
      name: "Sanguinia",
      base: 1,
      personNameBase: 1,
      odd: 0.05,
      sort: (i: number) => (td(i, -1) * h[i]) / bd(i, [1, 2, 10, 11]),
      shield: "gothic",
      raceKey: "vampire"
    }
  ];
}
