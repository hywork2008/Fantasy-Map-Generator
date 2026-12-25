import { range } from "d3";
import type { NameBase } from "@/types/models";
import { rand } from "@/utils";
import { Names } from "../names-generator";
import { getRandomShield } from "./randomShield";
import type { CultureTemplate } from "./siteScore";

/** Ten English-sounding peoples; every call draws new names. */
export function englishCultures(): CultureTemplate[] {
  const getName = () => Names.getBase(1, 5, 9, "");
  return [
    { name: getName(), base: 1, odd: 1, shield: "heater" },
    { name: getName(), base: 1, odd: 1, shield: "wedged" },
    { name: getName(), base: 1, odd: 1, shield: "swiss" },
    { name: getName(), base: 1, odd: 1, shield: "oldFrench" },
    { name: getName(), base: 1, odd: 1, shield: "swiss" },
    { name: getName(), base: 1, odd: 1, shield: "spanish" },
    { name: getName(), base: 1, odd: 1, shield: "hessen" },
    { name: getName(), base: 1, odd: 1, shield: "fantasy5" },
    { name: getName(), base: 1, odd: 1, shield: "fantasy4" },
    { name: getName(), base: 1, odd: 1, shield: "fantasy1" }
  ];
}

/** `count` peoples, each with a random name base; every call draws new ones. */
export function randomCultures(count: number, nameBases: NameBase[]): CultureTemplate[] {
  return range(count).map(() => {
    const rnd = rand(nameBases.length - 1);
    const name = Names.getBaseShort(rnd);
    return { name, base: rnd, odd: 1, shield: getRandomShield() };
  });
}
