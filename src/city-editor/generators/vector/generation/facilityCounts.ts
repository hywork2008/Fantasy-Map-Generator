import { HALL_DOMAINS, YARD_DOMAINS } from "@/city-editor/generators/facilitySettings";
import type { FacilityKind } from "@/city-editor/types/facilities";
import type { VectorCityDocument } from "@/city-editor/types/vector/document";

/**
 * The facilities whose count the meshless city settings set (P9i-2), as the mesh editor's facility panel does: the
 * religious houses, the guild halls and yards, the wayside lodgings, the gallows and the leper hospital. The tannery and the storage yards
 * of the mesh editor's aerial plan are not generated meshless (its tanneries are the tanners' row of the facility
 * programme), so their counts are not offered.
 */
export const VECTOR_FACILITY_KINDS: readonly FacilityKind[] = [
  "abbey",
  "friary",
  "orthodoxMonastery",
  "gallows",
  "leperHospital",
  ...(HALL_DOMAINS as FacilityKind[]),
  ...(Object.keys(YARD_DOMAINS) as (keyof typeof YARD_DOMAINS)[]),
  "inn",
  "caravanserai"
];

/** How many of a kind the city has, as the mesh editor's facility panel reports it. */
export function vectorPlacedFacilityCount(doc: VectorCityDocument, kind: FacilityKind): number {
  const env = doc.environment;
  if (!env) return 0;
  if (kind === "gallows") return env.landmarks?.gallows.length ?? 0;
  if (kind === "leperHospital") return env.landmarks?.leperHospitals?.length ?? 0;
  return (
    Object.values(env.monasteries ?? {}).filter(m => m.kind === kind).length +
    (env.guilds?.halls ?? []).filter(h => h.domain === kind).length +
    (env.guilds?.yards ?? []).filter(y => y.kind === kind).length +
    (env.inns ?? []).filter(i => i.kind === kind).length
  );
}
