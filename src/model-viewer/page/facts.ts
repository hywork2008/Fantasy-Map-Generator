import type { Author } from "@/buildings/authors";
import { familyVariants } from "@/buildings/variants";
import { adoptedVariant } from "@/city3d/adoption";
import { wikipediaLink } from "../wikipedia";

/** Label, value and optionally the Wikipedia article to link. */
export type FactLine = readonly [label: string, value: string, wikipediaArticle?: string];

export function fact(label: string, value: string, wikipediaArticle?: string): HTMLParagraphElement {
  const row = document.createElement("p");
  const name = document.createElement("strong");
  name.textContent = `${label}: `;
  row.append(name, document.createTextNode(value));
  if (wikipediaArticle) row.append(document.createElement("br"), wikipediaLink(wikipediaArticle));
  return row;
}

/** CE's choice for a registered family, from the shown author's side; empty for unregistered families. */
export function adoptionFacts(family: string, level: string, author: Author): HTMLParagraphElement[] {
  if (!familyVariants(family).some(variant => variant.level === level)) return [];
  const adopted = adoptedVariant(family, level);
  return [fact("CE adoption", adopted.author === author ? "Adopted" : `Not adopted; CE uses ${adopted.author}`)];
}

export function externalLink(title: string, url: string, rel = "noreferrer"): HTMLAnchorElement {
  const link = document.createElement("a");
  link.href = url;
  link.textContent = title;
  link.target = "_blank";
  link.rel = rel;
  return link;
}

export function sourceRow(source: { title: string; url: string }): HTMLParagraphElement {
  const row = document.createElement("p");
  row.append(externalLink(source.title, source.url));
  return row;
}

/** `flat-roof` as `Flat Roof`. */
export function label(value: string): string {
  return value
    .split("-")
    .map(part => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}
