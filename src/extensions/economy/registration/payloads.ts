export function isMountedCapacityRequest(
  value: unknown
): value is { stateId: number; capacity?: number; handled: boolean } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return typeof record.stateId === "number" && typeof record.handled === "boolean";
}

export function isMerchantOperatorSnapshotRequest(value: unknown): value is {
  hulls: { id: number; burgId: number }[];
  result?: Record<number, { ownerLabel: string; organizationName?: string; merchantNames: string[] }>;
} {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    Array.isArray(record.hulls) &&
    record.hulls.every(
      hull =>
        typeof hull === "object" &&
        hull !== null &&
        typeof (hull as Record<string, unknown>).id === "number" &&
        typeof (hull as Record<string, unknown>).burgId === "number"
    )
  );
}

export function isShipCompletedEvent(
  value: unknown
): value is { hullId: number; burgId: number; owner: "state" | "market" } {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.hullId === "number" &&
    typeof record.burgId === "number" &&
    (record.owner === "state" || record.owner === "market")
  );
}

interface AssignGoodToCellRequest {
  readonly cellId: number;
  readonly goodId: number;
}

interface GoodSettings {
  readonly name: string;
  readonly tags: readonly string[];
  readonly value: number;
  readonly unit: string;
  readonly icon: string;
  readonly color: string;
  readonly chance?: number;
  readonly distribution?: string;
}

export interface GoodSettingsRequest extends GoodSettings {
  readonly goodId: number;
}

interface MarketCellAssignment {
  readonly cellId: number;
  readonly marketId: number;
}

interface AssignMarketCellsRequest {
  readonly assignments: readonly MarketCellAssignment[];
}

export type EconomyRegenerationTarget = "economy" | "currency" | "goods" | "markets" | "minerals" | "production";

export function isAssignGoodToCellRequest(value: unknown): value is AssignGoodToCellRequest {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return Number.isInteger(candidate.cellId) && Number.isInteger(candidate.goodId);
}

export function isGoodSettings(value: unknown): value is GoodSettings {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.name === "string" &&
    Array.isArray(candidate.tags) &&
    candidate.tags.every(tag => typeof tag === "string") &&
    typeof candidate.value === "number" &&
    typeof candidate.unit === "string" &&
    typeof candidate.icon === "string" &&
    typeof candidate.color === "string" &&
    (candidate.chance === undefined || typeof candidate.chance === "number") &&
    (candidate.distribution === undefined || typeof candidate.distribution === "string")
  );
}

export function isGoodSettingsRequest(value: unknown): value is GoodSettingsRequest {
  return isGoodSettings(value) && Number.isInteger((value as { goodId?: unknown }).goodId);
}

export function isGoodIdRequest(value: unknown): value is { readonly goodId: number } {
  return !!value && typeof value === "object" && Number.isInteger((value as { goodId?: unknown }).goodId);
}

export function isAssignMarketCellsRequest(value: unknown): value is AssignMarketCellsRequest {
  if (!value || typeof value !== "object") return false;
  const assignments = (value as { assignments?: unknown }).assignments;
  return (
    Array.isArray(assignments) &&
    assignments.every(
      assignment =>
        !!assignment &&
        typeof assignment === "object" &&
        Number.isInteger((assignment as { cellId?: unknown }).cellId) &&
        Number.isInteger((assignment as { marketId?: unknown }).marketId)
    )
  );
}

export function isMarketColorRequest(value: unknown): value is { readonly marketId: number; readonly color: string } {
  if (!value || typeof value !== "object") return false;
  const candidate = value as { marketId?: unknown; color?: unknown };
  return Number.isInteger(candidate.marketId) && typeof candidate.color === "string";
}

export function isBurgIdRequest(value: unknown): value is { readonly burgId: number } {
  return !!value && typeof value === "object" && Number.isInteger((value as { burgId?: unknown }).burgId);
}

export function isMarketIdRequest(value: unknown): value is { readonly marketId: number } {
  return !!value && typeof value === "object" && Number.isInteger((value as { marketId?: unknown }).marketId);
}

export function isOutfitterBuyRequest(value: unknown): value is {
  readonly characterId: number;
  readonly pieceId: string;
  readonly count: number;
} {
  if (!value || typeof value !== "object") return false;
  const request = value as { characterId?: unknown; pieceId?: unknown; count?: unknown };
  return (
    Number.isInteger(request.characterId) && typeof request.pieceId === "string" && typeof request.count === "number"
  );
}

export function isPlayerMarketTradeRequest(value: unknown): value is {
  readonly characterId: number;
  readonly goodId: number;
  readonly units: number;
  readonly direction: "buy" | "sell";
} {
  if (!value || typeof value !== "object") return false;
  const request = value as { characterId?: unknown; goodId?: unknown; units?: unknown; direction?: unknown };
  return (
    Number.isInteger(request.characterId) &&
    Number.isInteger(request.goodId) &&
    typeof request.units === "number" &&
    Number.isFinite(request.units) &&
    request.units > 0 &&
    (request.direction === "buy" || request.direction === "sell")
  );
}

export function isEconomyRegenerationRequest(value: unknown): value is { readonly target: EconomyRegenerationTarget } {
  if (!value || typeof value !== "object") return false;
  const target = (value as { target?: unknown }).target;
  return (
    target === "economy" ||
    target === "currency" ||
    target === "goods" ||
    target === "markets" ||
    target === "minerals" ||
    target === "production"
  );
}

export function isSettlementPromotionEvent(
  event: Event
): event is CustomEvent<{ cellId: number; burgId: number; stateId: number }> {
  const detail = (event as CustomEvent<unknown>).detail;
  if (!detail || typeof detail !== "object") return false;
  const value = detail as { cellId?: unknown; burgId?: unknown; stateId?: unknown };
  return Number.isInteger(value.cellId) && Number.isInteger(value.burgId) && Number.isInteger(value.stateId);
}
