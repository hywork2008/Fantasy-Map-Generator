import {
  matchesVectorUrbanFingerprint,
  vectorUrbanFingerprint
} from "@/city-editor/generators/vector/generation/urbanState";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * Notes whether the city's housing is still as generated. Call the result with the changed document: a change of looks
 * only must not turn an untouched city into an edited one, so its fingerprint is taken again.
 */
export function urbanOwnership(doc: VectorCityDocument): (changed: VectorCityDocument) => void {
  const owned = !!doc.urban && matchesVectorUrbanFingerprint(doc, doc.urban.adoptedFingerprint);
  return changed => {
    if (owned && changed.urban) changed.urban.adoptedFingerprint = vectorUrbanFingerprint(changed);
  };
}
