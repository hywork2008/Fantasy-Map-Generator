/** Reads a state's name and government from names such as "Kingdom of England" or "Teutonic Order". */
import type { StateForm } from "@/types/geoJsonImport";

/** Words that tell the government, tried in this order: an "Empire Minor States" is a union, not an empire. */
const FORM_WORDS: readonly (readonly [StateForm, RegExp])[] = [
  ["Union", /\b(union|confederation|confederacy|conference|league|federation|commonwealth|minor states)\b/i],
  ["Theocracy", /\b(papal|patriarchate|(arch)?bishopric|diocese|theocracy|order|see)\b/i],
  ["Republic", /\b(republic|commune|free city|city-state|company)\b/i],
  ["Anarchy", /\b(anarchy|tribes?|free territory)\b/i]
];

/** What may stand before "of": "Free County of Burgundy" is Burgundy, a free county. */
const TITLED_NAME =
  /^((?:[\w'-]+ )*(?:kingdom|empire|crown|(?:arch)?duchy|county|earldom|principality|lordship|margraviate|landgraviate|electorate|palatinate|dauphinate|house|sultanate|emirate|khanate|caliphate|beylik|despotate|banate|giudicato|republic|patriarchate|(?:arch)?bishopric|union)) of (?:the )?(.+)$/i;

/** One of the map's five governments, from a given value or else from any name that hints at it. */
export function readStateForm(value: string | undefined, ...names: (string | undefined)[]): StateForm {
  for (const text of [value, ...names]) {
    if (!text) continue;
    if (/^monarchy$/i.test(text)) return "Monarchy";
    const found = FORM_WORDS.find(([, words]) => words.test(text));
    if (found) return found[0];
  }
  return "Monarchy";
}

/** Splits "Kingdom of England" into its name and title; another name is kept whole. */
export function splitTitledName(name: string): { name: string; formName?: string; fullName?: string } {
  const match = name.match(TITLED_NAME);
  return match ? { name: match[2], formName: match[1], fullName: name } : { name };
}
