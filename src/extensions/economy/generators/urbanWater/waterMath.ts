import type { Burg } from "@/extensions/hostTypes";
import type { WaterSanitationTier } from "../urbanWaterTypes";

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

export function asTier(value: number): WaterSanitationTier {
  const n = Math.max(0, Math.min(5, Math.floor(value)));
  return n as WaterSanitationTier;
}

export function actualUrbanPeople(burg: Burg, populationRate: number, urbanization: number): number {
  return Math.max(0, burg.population ?? 0) * Math.max(0, populationRate) * Math.max(0, urbanization);
}
