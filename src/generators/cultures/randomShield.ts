import { rw } from "@/utils";
import { COA } from "../emblem/generator";

export function getRandomShield() {
  const type = rw(COA.shields.types);
  return rw(COA.shields[type]);
}
