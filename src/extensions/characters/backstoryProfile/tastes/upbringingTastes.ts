/** Tastes from the place where a person was raised. */

import { P, rand } from "@/extensions/hostUtils";
import type { TasteDraft } from "./tasteDraft";

/** RaisedIn flavour (spec §5.3). */
export function addUpbringingTastes(draft: TasteDraft): void {
  const { raisedIn, like, dislike } = draft;

  if (raisedIn === "frontier_burg" || raisedIn === "military_camp") {
    if (P(0.35)) like("hunting", rand(45, 85));
    if (P(0.25)) like("soldiers", rand(45, 85));
    if (P(0.2)) dislike("courtiers", rand(40, 75));
  }
  if (raisedIn === "capital_court") {
    if (P(0.3)) like("flattery", rand(45, 85));
    if (P(0.25)) like("luxury", rand(45, 85));
    if (P(0.2)) like("art", rand(40, 80));
  }
}
