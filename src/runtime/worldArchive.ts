import JSZip from "jszip";
import { FRONTIER_INVESTMENTS, type SimulationContext } from "@/context/simulationContext";
import type { WorldContext } from "@/context/worldContext";
import { flushReference } from "@/extensions/characters/reference/model";
import { assertValidDebugState } from "@/simulation/debug/debugState";
import { assertValidLandUseSnapshot } from "@/types/landUse";
import { sha256Hex } from "@/utils/sha256";
import { validUrbanMorphology } from "@/utils/urbanMorphology";
import { validateWorldLanguages } from "@/utils/worldLanguages";
import {
  CORE_ENTITY_KINDS,
  type CoreEntityKind,
  type CoreReference,
  type OpaqueExtensionChunk
} from "./extensionArchiveTypes";
import {
  assertRegisteredExtensionStateSlices,
  collectExtensionSchemaVersions,
  demoteUnregisteredExtensionSlices,
  migrateRegisteredExtensionSlices,
  promoteRegisteredOpaqueChunks
} from "./extensionStateSliceRegistry";
import { assertValidExtensionStateSlices, removeExtensionStateSliceMirrors } from "./extensionStateSlices";
import type { PresentationData } from "./presentationData";
import { removeSimulationBurgStateMirrors } from "./simulationBurgState";
import { removeSimulationCellColumnMirrors } from "./simulationCellColumns";
import { removeSimulationMilitaryStateMirrors } from "./simulationMilitaryState";
import { assertValidSimulationRngState } from "./simulationRng";
import { removeSimulationStateStateMirrors } from "./simulationStateState";
import { migrateArchiveDocument } from "./worldArchiveMigrations";
import { type ArchiveEntry, encodeJsonPieces, zipEntries } from "./worldArchiveWriter";

export const WORLD_ARCHIVE_FORMAT = "fantasy-map-generator";
/**
 * v2 adds the persisted initial settlement pattern. v1 archives are accepted
 * and normalized to the legacy-equivalent "standard" preset during decoding.
 * Raise it when the core document's shape changes, and add the matching section to
 * worldArchiveMigrations.ts (docs/plan/load-migration.md §6).
 */
export const WORLD_ARCHIVE_SCHEMA_VERSION = 2;
const SUPPORTED_WORLD_ARCHIVE_SCHEMA_VERSIONS = new Set([1, WORLD_ARCHIVE_SCHEMA_VERSION]);

export type { CoreEntityKind, CoreReference, OpaqueExtensionChunk };
export { CORE_ENTITY_KINDS };

/** A DOM-free, full-fidelity snapshot of the current compatibility backing stores. */
export interface WorldDocument {
  readonly format: typeof WORLD_ARCHIVE_FORMAT;
  readonly schemaVersion: typeof WORLD_ARCHIVE_SCHEMA_VERSION;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly world: WorldContext;
  readonly simulation: SimulationContext;
  readonly presentation: PresentationData;
  readonly opaqueExtensionChunks: readonly OpaqueExtensionChunk[];
}

export interface RawArchive {
  readonly header: Uint8Array;
  readonly blob: Blob;
}

export interface StagedWorld {
  readonly stage: "decoded";
  readonly document: WorldDocument;
}

export interface MigratedWorld {
  readonly stage: "migrated";
  readonly document: WorldDocument;
}

export interface ValidatedWorld {
  readonly stage: "validated";
  readonly document: WorldDocument;
}

export interface WorldArchiveCodec {
  readonly id: string;
  canDecode(header: Uint8Array): boolean;
  decode(archive: RawArchive): Promise<StagedWorld>;
  encode(document: WorldDocument): Promise<Blob>;
}

export interface WorldMigrationPipeline {
  migrate(staged: StagedWorld): Promise<MigratedWorld>;
  validate(migrated: MigratedWorld): Promise<ValidatedWorld>;
}

interface TypedArrayDescriptor {
  readonly path: string;
  readonly type: TypedArrayType;
  readonly byteLength: number;
  readonly checksum: string;
}

interface OpaqueChunkManifest {
  readonly extensionId: string;
  readonly schemaVersion: number;
  readonly mediaType: string;
  readonly path: string;
  readonly checksum: string;
  readonly coreReferences: readonly CoreReference[] | "unknown";
}

interface ArchiveManifest {
  readonly format: typeof WORLD_ARCHIVE_FORMAT;
  readonly schemaVersion: number;
  readonly appVersion: string;
  readonly endian: "little";
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly identity: { readonly mapId: number; readonly seed: string };
  readonly typedArrays: readonly TypedArrayDescriptor[];
  readonly opaqueExtensionChunks: readonly OpaqueChunkManifest[];
  /**
   * Schema version of each registered inline slice in `simulation.extensions`. Absent in
   * archives saved before slices carried a version; those count as version 1.
   */
  readonly extensionSchemaVersions?: Readonly<Record<string, number>>;
}

type TypedArrayType =
  | "Int8Array"
  | "Uint8Array"
  | "Uint8ClampedArray"
  | "Int16Array"
  | "Uint16Array"
  | "Int32Array"
  | "Uint32Array"
  | "Float32Array"
  | "Float64Array";

type TypedArray =
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array;

const TYPED_ARRAY_TYPES = new Set<TypedArrayType>([
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array"
]);

const textDecoder = new TextDecoder();

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTypedArray(value: unknown): value is TypedArray {
  return (
    ArrayBuffer.isView(value) &&
    !(value instanceof DataView) &&
    TYPED_ARRAY_TYPES.has(value.constructor.name as TypedArrayType)
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * 1-indexed entity tables (`pack.burgs`, historically `pack.features`, etc.).
 * Index 0 may be the sentinel number `0` or null/undefined rather than a record
 * (see Burgs.generate: `burgs = [0 as unknown as Burg]`).
 */
function assertEntityTableArray(value: unknown, name: string): asserts value is unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`Archive ${name} must be an array`);
  }
  for (const [index, item] of value.entries()) {
    if (index === 0 && (item === 0 || item === null || item === undefined)) continue;
    if (!isRecord(item)) {
      throw new Error(`Archive ${name}[${index}] must be a record (index 0 may be a 0/null sentinel)`);
    }
  }
}

function assertOpaqueReferences(value: readonly OpaqueExtensionChunk[]): void {
  for (const chunk of value) {
    if (!chunk.extensionId.trim() || !Number.isInteger(chunk.schemaVersion) || !chunk.mediaType) {
      throw new Error("Archive extension chunk has invalid metadata");
    }
    if (chunk.coreReferences === "unknown") continue;
    for (const reference of chunk.coreReferences) {
      if (
        !CORE_ENTITY_KINDS.includes(reference.kind) ||
        !Number.isInteger(reference.id) ||
        reference.id < 0 ||
        (reference.onDelete !== "restrict" && reference.onDelete !== "orphan")
      ) {
        throw new Error("Archive extension chunk has an invalid core reference");
      }
    }
  }
}

/**
 * Rejects a core deletion when a retained opaque extension payload cannot be
 * updated safely. `unknown` manifests block all deletes and merges; `orphan`
 * references are safe because the core table retains a stable-id tombstone.
 */
export function assertOpaqueCoreDeletesAllowed(
  chunks: readonly OpaqueExtensionChunk[],
  deleted: readonly Pick<CoreReference, "kind" | "id">[]
): void {
  if (!deleted.length) return;
  for (const chunk of chunks) {
    if (chunk.coreReferences === "unknown") {
      throw new Error(`Cannot delete core entities while opaque extension ${chunk.extensionId} has unknown references`);
    }
    for (const target of deleted) {
      const restricted = chunk.coreReferences.find(
        reference => reference.kind === target.kind && reference.id === target.id && reference.onDelete === "restrict"
      );
      if (restricted) {
        throw new Error(
          `Cannot delete ${target.kind} ${target.id}; opaque extension ${chunk.extensionId} restricts that reference`
        );
      }
    }
  }
}

function assertDenseColumnLengths(columns: Record<string, unknown>, count: number, name: string): void {
  for (const [field, column] of Object.entries(columns)) {
    if (!isTypedArray(column) || column.length === count) continue;
    throw new Error(`Archive ${name}.${field} has length ${column.length}; expected ${count}`);
  }
}

function assertEntityReferences(column: unknown, entityCount: number, columnName: string): void {
  if (!isTypedArray(column)) return;
  for (const entityId of column) {
    if (entityId < entityCount) continue;
    throw new Error(`Archive ${columnName} references missing entity ${entityId}`);
  }
}

function assertOptionalReference(
  record: Record<string, unknown>,
  field: string,
  entityCount: number,
  recordName: string
): void {
  const reference = record[field];
  if (reference === undefined || reference === null) return;
  if (typeof reference !== "number" || !Number.isInteger(reference) || reference < 0 || reference >= entityCount) {
    throw new Error(`Archive ${recordName}.${field} references missing entity ${String(reference)}`);
  }
}

function assertEntityTableReferences(pack: Record<string, unknown>, cellCount: number): void {
  validateWorldLanguages(pack.languageWorld);
  if (pack.languageWorld) {
    for (const [profiles, table, field] of [
      [pack.languageWorld.cultures, pack.cultures, "cultureId"],
      [pack.languageWorld.states, pack.states, "stateId"]
    ] as const) {
      for (const profile of profiles) {
        const id = (profile as unknown as Record<string, number>)[field];
        if (!Array.isArray(table) || !table.some(entity => isRecord(entity) && entity.i === id))
          throw new Error(`languageWorld: unknown ${field} ${id}`);
      }
    }
  }
  const burgs = pack.burgs as unknown[];
  const states = pack.states as unknown[];
  const cultures = Array.isArray(pack.cultures) ? pack.cultures.length : 0;
  const provinces = Array.isArray(pack.provinces) ? pack.provinces.length : 0;

  for (const [index, state] of states.entries()) {
    if (!isRecord(state)) continue;
    assertOptionalReference(state, "center", cellCount, `pack.states[${index}]`);
    assertOptionalReference(state, "capital", burgs.length, `pack.states[${index}]`);
    if (cultures) assertOptionalReference(state, "culture", cultures, `pack.states[${index}]`);
  }
  for (const [index, burg] of burgs.entries()) {
    if (!isRecord(burg)) continue;
    assertOptionalReference(burg, "cell", cellCount, `pack.burgs[${index}]`);
    assertOptionalReference(burg, "state", states.length, `pack.burgs[${index}]`);
    if (cultures) assertOptionalReference(burg, "culture", cultures, `pack.burgs[${index}]`);
    if (provinces) assertOptionalReference(burg, "province", provinces, `pack.burgs[${index}]`);
  }
  if (!Array.isArray(pack.provinces)) return;
  for (const [index, province] of pack.provinces.entries()) {
    if (!isRecord(province)) continue;
    assertOptionalReference(province, "state", states.length, `pack.provinces[${index}]`);
    assertOptionalReference(province, "burg", burgs.length, `pack.provinces[${index}]`);
  }
}

/**
 * Validates integer id sequences. Entries equal to `allowSentinel` (default none)
 * are skipped — river cell paths use `-1` as a discontinuity marker.
 */
function assertReferenceArray(
  value: unknown,
  entityCount: number,
  fieldName: string,
  options?: { readonly allowSentinel?: number }
): void {
  if (value === undefined || value === null) return;
  if (!Array.isArray(value)) throw new Error(`Archive ${fieldName} must be an array`);
  const allowSentinel = options?.allowSentinel;
  for (const reference of value) {
    if (allowSentinel !== undefined && reference === allowSentinel) continue;
    if (typeof reference !== "number" || !Number.isInteger(reference) || reference < 0 || reference >= entityCount) {
      throw new Error(`Archive ${fieldName} references missing entity ${String(reference)}`);
    }
  }
}

function assertNetworkReferences(pack: Record<string, unknown>, cellCount: number): void {
  const features = Array.isArray(pack.features) ? pack.features : [];
  const vertexCount = isRecord(pack.vertices) && isTypedArray(pack.vertices.i) ? pack.vertices.i.length : 0;

  if (Array.isArray(pack.features)) {
    // features[0] is often null/0 sentinel for 1-indexed ocean/land feature ids.
    assertEntityTableArray(pack.features, "pack.features");
    for (const [index, feature] of features.entries()) {
      if (!isRecord(feature)) continue;
      assertOptionalReference(feature, "firstCell", cellCount, `pack.features[${index}]`);
      assertOptionalReference(feature, "outCell", cellCount, `pack.features[${index}]`);
      if (vertexCount) assertReferenceArray(feature.vertices, vertexCount, `pack.features[${index}].vertices`);
    }
  }
  if (Array.isArray(pack.rivers)) {
    assertEntityTableArray(pack.rivers, "pack.rivers");
    for (const [index, river] of pack.rivers.entries()) {
      if (!isRecord(river)) continue;
      assertOptionalReference(river, "source", cellCount, `pack.rivers[${index}]`);
      assertOptionalReference(river, "mouth", cellCount, `pack.rivers[${index}]`);
      // River cell sequences use -1 as a path discontinuity sentinel.
      assertReferenceArray(river.cells, cellCount, `pack.rivers[${index}].cells`, { allowSentinel: -1 });
    }
  }
  if (Array.isArray(pack.lavaFlows)) {
    assertEntityTableArray(pack.lavaFlows, "pack.lavaFlows");
    for (const [index, flow] of pack.lavaFlows.entries()) {
      if (!isRecord(flow)) continue;
      assertOptionalReference(flow, "source", cellCount, `pack.lavaFlows[${index}]`);
      assertOptionalReference(flow, "mouth", cellCount, `pack.lavaFlows[${index}]`);
      assertReferenceArray(flow.cells, cellCount, `pack.lavaFlows[${index}].cells`);
    }
  }
  if (Array.isArray(pack.routes)) {
    assertEntityTableArray(pack.routes, "pack.routes");
    for (const [index, route] of pack.routes.entries()) {
      if (!isRecord(route)) continue;
      if (features.length) assertOptionalReference(route, "feature", features.length, `pack.routes[${index}]`);
      assertReferenceArray(route.cells, cellCount, `pack.routes[${index}].cells`);
    }
  }
}

const HARBOUR_KINDS = new Set(["sea", "lake", "river", "estuary"]);
const HARBOUR_VESSELS = new Set(["sea", "river"]);

function assertHarbourPoint(value: unknown, name: string): void {
  if (value === null) return;
  if (!Array.isArray(value) || value.length !== 2 || !value.every(isFiniteNumber))
    throw new Error(`Archive ${name} must be null or a finite [x, y]`);
}

/** Optional `pack.harbours` (docs/plan/fmg-harbour-model.md §4); absent on maps before stage H3. */
function assertHarbourReferences(pack: Record<string, unknown>, cellCount: number): void {
  if (pack.harbours === undefined) return;
  assertEntityTableArray(pack.harbours, "pack.harbours");
  const burgs = Array.isArray(pack.burgs) ? pack.burgs.length : 0;
  const features = Array.isArray(pack.features) ? pack.features.length : 0;
  const rivers = new Set(
    (Array.isArray(pack.rivers) ? pack.rivers : []).flatMap(river => (isRecord(river) ? [river.i] : []))
  );
  for (const [index, harbour] of pack.harbours.entries()) {
    const name = `pack.harbours[${index}]`;
    if (!isRecord(harbour)) throw new Error(`Archive ${name} must be an object`);
    if (harbour.i !== index) throw new Error(`Archive ${name}.i must equal its index`);
    if (!HARBOUR_KINDS.has(harbour.kind as string)) throw new Error(`Archive ${name}.kind is invalid`);
    if (typeof harbour.burg !== "number" || typeof harbour.cell !== "number")
      throw new Error(`Archive ${name} must name its burg and cell`);
    assertOptionalReference(harbour, "burg", burgs, name);
    assertOptionalReference(harbour, "cell", cellCount, name);
    if (harbour.waterFeature !== null) assertOptionalReference(harbour, "waterFeature", features, name);
    if (harbour.riverId !== undefined && !rivers.has(harbour.riverId))
      throw new Error(`Archive ${name}.riverId references missing river ${String(harbour.riverId)}`);
    assertHarbourPoint(harbour.quay, `${name}.quay`);
    assertHarbourPoint(harbour.normal, `${name}.normal`);
    if (!Array.isArray(harbour.vessels) || !harbour.vessels.every(v => HARBOUR_VESSELS.has(v as string)))
      throw new Error(`Archive ${name}.vessels is invalid`);
    if (harbour.status !== "valid" && harbour.status !== "invalid")
      throw new Error(`Archive ${name}.status is invalid`);
  }
}

function typedArrayType(value: TypedArray): TypedArrayType {
  const type = value.constructor.name as TypedArrayType;
  if (!TYPED_ARRAY_TYPES.has(type)) throw new Error(`Unsupported typed array ${value.constructor.name}`);
  return type;
}

function typedArrayFromBytes(type: TypedArrayType, bytes: Uint8Array): TypedArray {
  const buffer = bytes.slice().buffer;
  switch (type) {
    case "Int8Array":
      return new Int8Array(buffer);
    case "Uint8Array":
      return new Uint8Array(buffer);
    case "Uint8ClampedArray":
      return new Uint8ClampedArray(buffer);
    case "Int16Array":
      return new Int16Array(buffer);
    case "Uint16Array":
      return new Uint16Array(buffer);
    case "Int32Array":
      return new Int32Array(buffer);
    case "Uint32Array":
      return new Uint32Array(buffer);
    case "Float32Array":
      return new Float32Array(buffer);
    case "Float64Array":
      return new Float64Array(buffer);
  }
}

async function checksum(bytes: Uint8Array): Promise<string> {
  return sha256Hex(bytes);
}

function assertChecksum(path: string, expected: string, actual: string): void {
  if (expected !== actual) throw new Error(`Archive checksum mismatch for ${path}`);
}

function parseManifest(value: unknown): ArchiveManifest {
  if (!isRecord(value)) throw new Error("Archive manifest is not an object");
  if (value.format !== WORLD_ARCHIVE_FORMAT) throw new Error("Unsupported archive format");
  if (typeof value.schemaVersion !== "number" || !SUPPORTED_WORLD_ARCHIVE_SCHEMA_VERSIONS.has(value.schemaVersion)) {
    throw new Error(`Unsupported archive schema ${String(value.schemaVersion)}`);
  }
  if (!Array.isArray(value.typedArrays) || !Array.isArray(value.opaqueExtensionChunks) || !isRecord(value.identity)) {
    throw new Error("Archive manifest is incomplete");
  }
  if (value.extensionSchemaVersions !== undefined) {
    if (!isRecord(value.extensionSchemaVersions)) throw new Error("Archive extensionSchemaVersions must be a record");
    for (const [extensionId, version] of Object.entries(value.extensionSchemaVersions)) {
      if (!Number.isInteger(version) || (version as number) < 1) {
        throw new Error(`Archive extensionSchemaVersions.${extensionId} must be a positive integer`);
      }
    }
  }
  return value as unknown as ArchiveManifest;
}

function parseTypedArrayDescriptor(value: unknown): TypedArrayDescriptor {
  if (!isRecord(value) || typeof value.path !== "string" || typeof value.type !== "string") {
    throw new Error("Invalid typed-array descriptor");
  }
  if (!TYPED_ARRAY_TYPES.has(value.type as TypedArrayType) || typeof value.byteLength !== "number") {
    throw new Error("Invalid typed-array descriptor type");
  }
  if (typeof value.checksum !== "string") throw new Error("Typed-array descriptor has no checksum");
  return value as unknown as TypedArrayDescriptor;
}

function safeProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { configurable: true, enumerable: true, value, writable: true });
}

interface EncodingContext {
  /** Copies of the typed arrays met so far, in path order. */
  readonly typedArrays: { readonly path: string; readonly type: TypedArrayType; readonly bytes: Uint8Array }[];
}

/** What the archive's JSON holds in place of `value`; plain values, records and arrays stay as they are. */
function encodeArchiveValue(value: unknown, context: EncodingContext): unknown {
  if (value === undefined) return { $undefined: true };
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
    throw new Error(`Archive cannot serialize ${typeof value}`);
  }
  if (!isTypedArray(value)) return value;
  const path = `typed-arrays/${context.typedArrays.length}.bin`;
  const bytes = new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength));
  context.typedArrays.push({ path, type: typedArrayType(value), bytes });
  return { $typedArray: path };
}

function decodeValue(
  value: unknown,
  descriptors: ReadonlyMap<string, TypedArrayDescriptor>,
  bytes: ReadonlyMap<string, Uint8Array>
): unknown {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return value;
  if (Array.isArray(value)) return value.map(item => decodeValue(item, descriptors, bytes));
  if (!isRecord(value)) throw new Error("Archive JSON value is invalid");
  if (value.$undefined === true && Object.keys(value).length === 1) return undefined;
  if (typeof value.$typedArray === "string" && Object.keys(value).length === 1) {
    const descriptor = descriptors.get(value.$typedArray);
    const payload = bytes.get(value.$typedArray);
    if (!descriptor || !payload) throw new Error(`Typed-array chunk ${value.$typedArray} is missing`);
    if (payload.byteLength !== descriptor.byteLength)
      throw new Error(`Typed-array chunk ${descriptor.path} has invalid length`);
    return typedArrayFromBytes(descriptor.type, payload);
  }
  const decoded: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) safeProperty(decoded, key, decodeValue(entry, descriptors, bytes));
  return decoded;
}

function assertFiniteNonNegativeNumberRecord(value: unknown, name: string): asserts value is Record<string, number> {
  if (!isRecord(value)) throw new Error(`Archive ${name} must be a record`);
  for (const [rawId, entry] of Object.entries(value)) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 0 || String(id) !== rawId) {
      throw new Error(`Archive ${name} has invalid key ${rawId}`);
    }
    if (!isFiniteNumber(entry) || entry < 0) {
      throw new Error(`Archive ${name}.${rawId} must be a non-negative finite number`);
    }
  }
}

function assertPopulationLoss(simulation: Record<string, unknown>): void {
  if (!isRecord(simulation.populationLoss)) {
    throw new Error("Archive simulation.populationLoss must be a record");
  }
  const populationLoss = simulation.populationLoss;
  if (!isFiniteNumber(populationLoss.simDay) || populationLoss.simDay < 0) {
    throw new Error("Archive simulation.populationLoss.simDay must be a non-negative finite number");
  }
  if (!Array.isArray(populationLoss.history)) {
    throw new Error("Archive simulation.populationLoss.history must be an array");
  }
  for (const [index, bucket] of populationLoss.history.entries()) {
    if (!isRecord(bucket)) {
      throw new Error(`Archive simulation.populationLoss.history[${index}] must be a record`);
    }
    if (!isFiniteNumber(bucket.day)) {
      throw new Error(`Archive simulation.populationLoss.history[${index}].day must be a finite number`);
    }
    if (!isRecord(bucket.byState)) {
      throw new Error(`Archive simulation.populationLoss.history[${index}].byState must be a record`);
    }
    if (!isRecord(bucket.combatByCell)) {
      throw new Error(`Archive simulation.populationLoss.history[${index}].combatByCell must be a record`);
    }
    for (const [stateId, totals] of Object.entries(bucket.byState)) {
      if (!Number.isInteger(Number(stateId)) || String(Number(stateId)) !== stateId) {
        throw new Error(`Archive simulation.populationLoss.history[${index}].byState has invalid key ${stateId}`);
      }
      if (!isRecord(totals)) {
        throw new Error(`Archive simulation.populationLoss.history[${index}].byState.${stateId} must be a record`);
      }
      for (const cause of ["combat", "famine", "natural", "other", "total"] as const) {
        if (!isFiniteNumber(totals[cause]) || (totals[cause] as number) < 0) {
          throw new Error(
            `Archive simulation.populationLoss.history[${index}].byState.${stateId}.${cause} must be non-negative`
          );
        }
      }
    }
    for (const [cellId, people] of Object.entries(bucket.combatByCell)) {
      if (!Number.isInteger(Number(cellId)) || String(Number(cellId)) !== cellId) {
        throw new Error(`Archive simulation.populationLoss.history[${index}].combatByCell has invalid key ${cellId}`);
      }
      if (!isFiniteNumber(people) || people < 0) {
        throw new Error(
          `Archive simulation.populationLoss.history[${index}].combatByCell.${cellId} must be non-negative`
        );
      }
    }
  }
}

function assertFuneral(simulation: Record<string, unknown>): void {
  if (!isRecord(simulation.funeral)) {
    throw new Error("Archive simulation.funeral must be a record");
  }
  const funeral = simulation.funeral;
  if (typeof funeral.seeded !== "boolean") {
    throw new Error("Archive simulation.funeral.seeded must be a boolean");
  }
  assertFiniteNonNegativeNumberRecord(funeral.remainsByCell, "simulation.funeral.remainsByCell");
  if (!isRecord(funeral.pendingMaterialsByCell)) {
    throw new Error("Archive simulation.funeral.pendingMaterialsByCell must be a record");
  }
  for (const [rawId, entry] of Object.entries(funeral.pendingMaterialsByCell)) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 0 || String(id) !== rawId) {
      throw new Error(`Archive simulation.funeral.pendingMaterialsByCell has invalid key ${rawId}`);
    }
    if (!isRecord(entry)) {
      throw new Error(`Archive simulation.funeral.pendingMaterialsByCell.${rawId} must be a record`);
    }
    for (const key of ["wood", "stone", "linen"] as const) {
      if (!isFiniteNumber(entry[key]) || (entry[key] as number) < 0) {
        throw new Error(
          `Archive simulation.funeral.pendingMaterialsByCell.${rawId}.${key} must be a non-negative finite number`
        );
      }
    }
  }
  if (!isRecord(funeral.raisedByCell)) {
    throw new Error("Archive simulation.funeral.raisedByCell must be a record");
  }
  for (const [rawId, entry] of Object.entries(funeral.raisedByCell)) {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id < 0 || String(id) !== rawId) {
      throw new Error(`Archive simulation.funeral.raisedByCell has invalid key ${rawId}`);
    }
    if (!isRecord(entry)) {
      throw new Error(`Archive simulation.funeral.raisedByCell.${rawId} must be a record`);
    }
    if (!isFiniteNumber(entry.stateId) || !Number.isInteger(entry.stateId) || (entry.stateId as number) < 0) {
      throw new Error(`Archive simulation.funeral.raisedByCell.${rawId}.stateId must be a non-negative integer`);
    }
    if (!isFiniteNumber(entry.skeletons) || (entry.skeletons as number) < 0) {
      throw new Error(`Archive simulation.funeral.raisedByCell.${rawId}.skeletons must be non-negative`);
    }
    if (!isFiniteNumber(entry.zombies) || (entry.zombies as number) < 0) {
      throw new Error(`Archive simulation.funeral.raisedByCell.${rawId}.zombies must be non-negative`);
    }
  }
}

function assertNavalTechBonus(simulation: Record<string, unknown>): void {
  assertFiniteNonNegativeNumberRecord(simulation.navalTechBonus, "simulation.navalTechBonus");
}

function assertWorldSettings(simulation: Record<string, unknown>): void {
  // Optional: archives saved before world-scoped settings omit it (materialized on load).
  if (simulation.worldSettings === undefined) return;
  if (!isRecord(simulation.worldSettings)) throw new Error("Archive simulation.worldSettings must be a record");
  for (const [key, value] of Object.entries(simulation.worldSettings)) {
    if (typeof value !== "string") throw new Error(`Archive simulation.worldSettings.${key} must be a string`);
  }
}

function assertScheduledChronicle(simulation: Record<string, unknown>, stateCount: number, burgCount: number): void {
  // Optional: absent when no imported event waits, and in archives saved before they existed.
  const wars = simulation.scheduledChronicle;
  if (wars === undefined) return;
  const label = "simulation.scheduledChronicle";
  if (!Array.isArray(wars)) throw new Error(`Archive ${label} must be an array`);
  for (const [index, war] of wars.entries()) {
    const at = `${label}[${index}]`;
    if (!isRecord(war) || typeof war.key !== "string" || typeof war.name !== "string" || !Array.isArray(war.events))
      throw new Error(`Archive ${at} is invalid`);
    if (!isFiniteNonNegativeInteger(war.startYear)) throw new Error(`Archive ${at}.startYear is invalid`);
    assertOptionalReference(war, "attacker", stateCount, at);
    assertOptionalReference(war, "defender", stateCount, at);
    for (const [eventIndex, event] of war.events.entries()) {
      const eventAt = `${at}.events[${eventIndex}]`;
      if (
        !isRecord(event) ||
        [event.id, event.action, event.rawText].some(text => typeof text !== "string") ||
        [event.year, event.month, event.day, event.from, event.to].some(value => !isFiniteNonNegativeInteger(value))
      )
        throw new Error(`Archive ${eventAt} is invalid`);
      assertOptionalReference(event, "from", stateCount, eventAt);
      assertOptionalReference(event, "to", stateCount, eventAt);
      assertOptionalReference(event, "toBurg", burgCount, eventAt);
    }
  }
}

function assertManpowerAccumulator(simulation: Record<string, unknown>): void {
  // Optional: archives saved before the manpower gate phase was persisted omit it (treated as 0).
  const value = simulation.manpowerDaysAccumulated;
  if (value === undefined) return;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error("Archive simulation.manpowerDaysAccumulated must be a non-negative finite number");
  }
}

const TECHNOLOGY_STAGES = new Set(["locked", "known", "demonstrated", "adopted", "diffused"]);
const TECHNOLOGY_SCOPES = new Set(["burg", "state", "network"]);

function assertTechnology(simulation: Record<string, unknown>): void {
  if (!isRecord(simulation.technology)) {
    throw new Error("Archive simulation.technology must be a record");
  }
  const technology = simulation.technology;
  if (technology.lastEvaluatedYear !== null && !isFiniteNonNegativeInteger(technology.lastEvaluatedYear)) {
    throw new Error("Archive simulation.technology.lastEvaluatedYear must be null or a non-negative integer");
  }
  if (!Array.isArray(technology.progress)) {
    throw new Error("Archive simulation.technology.progress must be an array");
  }
  for (const [index, entry] of technology.progress.entries()) {
    if (!isRecord(entry)) {
      throw new Error(`Archive simulation.technology.progress[${index}] must be a record`);
    }
    if (typeof entry.technologyId !== "string" || entry.technologyId.length === 0) {
      throw new Error(`Archive simulation.technology.progress[${index}].technologyId must be a non-empty string`);
    }
    if (!TECHNOLOGY_SCOPES.has(entry.scope as string)) {
      throw new Error(`Archive simulation.technology.progress[${index}].scope is invalid`);
    }
    if (!Number.isInteger(entry.ownerId) || (entry.ownerId as number) < 0) {
      throw new Error(`Archive simulation.technology.progress[${index}].ownerId must be a non-negative integer`);
    }
    if (!TECHNOLOGY_STAGES.has(entry.stage as string)) {
      throw new Error(`Archive simulation.technology.progress[${index}].stage is invalid`);
    }
    if (typeof entry.diffusion !== "number" || !Number.isFinite(entry.diffusion) || entry.diffusion < 0) {
      throw new Error(`Archive simulation.technology.progress[${index}].diffusion must be a non-negative number`);
    }
  }
}

function assertFrontier(simulation: Record<string, unknown>, cellCount: number): void {
  if (!isRecord(simulation.frontier)) throw new Error("Archive simulation.frontier must be a record");
  const frontier = simulation.frontier;
  if (!isUint8Array(frontier.cellStages) || frontier.cellStages.length !== cellCount) {
    throw new Error(`Archive simulation.frontier.cellStages must be a Uint8Array of length ${cellCount}`);
  }
  for (const stage of frontier.cellStages) {
    if (!Number.isInteger(stage) || stage < 0 || stage > 3) {
      throw new Error("Archive simulation.frontier.cellStages contains an invalid stage");
    }
  }
  if (!isRecord(frontier.projects)) throw new Error("Archive simulation.frontier.projects must be a record");
  for (const [rawCellId, project] of Object.entries(frontier.projects)) {
    const cellId = Number(rawCellId);
    if (!Number.isInteger(cellId) || cellId < 0 || cellId >= cellCount || String(cellId) !== rawCellId) {
      throw new Error(`Archive simulation.frontier.projects has invalid cell key ${rawCellId}`);
    }
    if (!isRecord(project)) throw new Error(`Archive simulation.frontier.projects.${rawCellId} must be a record`);
    if (
      project.cellId !== cellId ||
      !isPositiveInteger(project.stateId) ||
      (project.stage !== 1 && project.stage !== 2) ||
      !isFiniteNonNegativeInteger(project.establishedYear) ||
      !isFiniteNonNegativeInteger(project.supportYears) ||
      !isFiniteNonNegativeInteger(project.failedSupportYears)
    ) {
      throw new Error(`Archive simulation.frontier.projects.${rawCellId} is invalid`);
    }
    if (frontier.cellStages[cellId] !== project.stage) {
      throw new Error(`Archive simulation.frontier.projects.${rawCellId} does not match cell stage`);
    }
    if (project.lastStatus !== undefined) {
      if (
        !isRecord(project.lastStatus) ||
        !isFiniteNonNegativeInteger(project.lastStatus.year) ||
        !["maintained", "paused", "settled", "abandoned"].includes(String(project.lastStatus.outcome)) ||
        !Array.isArray(project.lastStatus.failureReasons) ||
        !project.lastStatus.failureReasons.every(reason => typeof reason === "string") ||
        !isFiniteNumber(project.lastStatus.recoveryCost) ||
        project.lastStatus.recoveryCost < 0 ||
        (project.lastStatus.disaster !== undefined &&
          !["drought", "flood", "epidemic", "bandits"].includes(String(project.lastStatus.disaster)))
      ) {
        throw new Error(`Archive simulation.frontier.projects.${rawCellId}.lastStatus is invalid`);
      }
    }
  }
  if (frontier.lastEvaluatedYear !== null && !isFiniteNonNegativeInteger(frontier.lastEvaluatedYear)) {
    throw new Error("Archive simulation.frontier.lastEvaluatedYear must be null or a non-negative integer");
  }
  assertFiniteNonNegativeNumberRecord(frontier.budgetByState, "simulation.frontier.budgetByState");
  assertFiniteNonNegativeNumberRecord(frontier.stateCooldownUntilYear, "simulation.frontier.stateCooldownUntilYear");
  if (!isRecord(frontier.governanceByState))
    throw new Error("Archive simulation.frontier.governanceByState must be a record");
  for (const [stateId, governance] of Object.entries(frontier.governanceByState)) {
    if (!isPositiveInteger(Number(stateId)) || String(Number(stateId)) !== stateId || !isRecord(governance)) {
      throw new Error(`Archive simulation.frontier.governanceByState.${stateId} is invalid`);
    }
    if (
      !["balanced", "expansion", "defense", "recovery"].includes(String(governance.policy)) ||
      (governance.lastEvaluatedYear !== null && !isFiniteNonNegativeInteger(governance.lastEvaluatedYear)) ||
      !isFiniteNumber(governance.reliefSpent) ||
      governance.reliefSpent < 0 ||
      !isRecord(governance.investments)
    ) {
      throw new Error(`Archive simulation.frontier.governanceByState.${stateId} is invalid`);
    }
    for (const investment of FRONTIER_INVESTMENTS) {
      if (!isFiniteNonNegativeInteger(governance.investments[investment])) {
        throw new Error(`Archive simulation.frontier.governanceByState.${stateId}.${investment} is invalid`);
      }
    }
  }
  if (!isRecord(frontier.seaborneBeachheadsByState)) {
    throw new Error("Archive simulation.frontier.seaborneBeachheadsByState must be a record");
  }
  for (const [stateId, beachheads] of Object.entries(frontier.seaborneBeachheadsByState)) {
    if (
      !isPositiveInteger(Number(stateId)) ||
      String(Number(stateId)) !== stateId ||
      !Array.isArray(beachheads) ||
      !beachheads.every(isFiniteNonNegativeInteger)
    ) {
      throw new Error(`Archive simulation.frontier.seaborneBeachheadsByState.${stateId} is invalid`);
    }
  }
  if (!isRecord(frontier.resourceClaimsByCell)) {
    throw new Error("Archive simulation.frontier.resourceClaimsByCell must be a record");
  }
  for (const [cellId, claim] of Object.entries(frontier.resourceClaimsByCell)) {
    if (
      !isFiniteNonNegativeInteger(Number(cellId)) ||
      String(Number(cellId)) !== cellId ||
      !isRecord(claim) ||
      !isPositiveInteger(claim.stateId) ||
      typeof claim.commodity !== "string" ||
      !claim.commodity ||
      !isFiniteNonNegativeInteger(claim.discoveredYear) ||
      !["discovered", "guardMarching", "guarding", "settling", "secured"].includes(String(claim.status)) ||
      (claim.guardRegimentId !== undefined && !isFiniteNonNegativeInteger(claim.guardRegimentId))
    ) {
      throw new Error(`Archive simulation.frontier.resourceClaimsByCell.${cellId} is invalid`);
    }
  }
  if (!isRecord(frontier.applicantPoolByState))
    throw new Error("Archive simulation.frontier.applicantPoolByState must be a record");
  for (const [stateId, pool] of Object.entries(frontier.applicantPoolByState)) {
    if (
      !isPositiveInteger(Number(stateId)) ||
      String(Number(stateId)) !== stateId ||
      !isRecord(pool) ||
      !isFiniteNumber(pool.maleAdults) ||
      pool.maleAdults < 0 ||
      !isFiniteNumber(pool.femaleAdults) ||
      pool.femaleAdults < 0
    ) {
      throw new Error(`Archive simulation.frontier.applicantPoolByState.${stateId} is invalid`);
    }
  }
  if (!isRecord(frontier.incorporatedYearByCell))
    throw new Error("Archive simulation.frontier.incorporatedYearByCell must be a record");
  for (const [cellId, year] of Object.entries(frontier.incorporatedYearByCell)) {
    if (
      !isFiniteNonNegativeInteger(Number(cellId)) ||
      String(Number(cellId)) !== cellId ||
      Number(cellId) >= cellCount ||
      !isFiniteNonNegativeInteger(year)
    ) {
      throw new Error(`Archive simulation.frontier.incorporatedYearByCell.${cellId} is invalid`);
    }
  }
}

function assertAndNormalizeWilderness(simulation: Record<string, unknown>): void {
  if (!isRecord(simulation.wilderness)) throw new Error("Archive simulation.wilderness must be a record");
  const wilderness = simulation.wilderness;
  if (wilderness.lastEvaluatedYear !== null && !isFiniteNonNegativeInteger(wilderness.lastEvaluatedYear)) {
    throw new Error("Archive simulation.wilderness.lastEvaluatedYear must be null or a non-negative integer");
  }
  if (!isRecord(wilderness.cullProjects)) {
    throw new Error("Archive simulation.wilderness.cullProjects must be a record");
  }
  for (const [rawCellId, project] of Object.entries(wilderness.cullProjects)) {
    const cellId = Number(rawCellId);
    if (!Number.isInteger(cellId) || cellId < 0 || String(cellId) !== rawCellId) {
      throw new Error(`Archive simulation.wilderness.cullProjects has invalid cell key ${rawCellId}`);
    }
    if (!isRecord(project)) throw new Error(`Archive simulation.wilderness.cullProjects.${rawCellId} must be a record`);
    if (
      !isFiniteNonNegativeInteger(project.cellId) ||
      project.cellId !== cellId ||
      !isPositiveInteger(project.stateId) ||
      !isFiniteNonNegativeInteger(project.establishedYear) ||
      !isFiniteNonNegativeInteger(project.progressYears) ||
      typeof project.dangerReduced !== "number" ||
      !Number.isFinite(project.dangerReduced) ||
      project.dangerReduced < 0
    ) {
      throw new Error(`Archive simulation.wilderness.cullProjects.${rawCellId} is invalid`);
    }
    if (project.monsterId !== null && !isFiniteNonNegativeInteger(project.monsterId)) {
      throw new Error(`Archive simulation.wilderness.cullProjects.${rawCellId}.monsterId is invalid`);
    }
    if (
      project.lastOutcome !== undefined &&
      project.lastOutcome !== "progress" &&
      project.lastOutcome !== "cleared" &&
      project.lastOutcome !== "abandoned"
    ) {
      throw new Error(`Archive simulation.wilderness.cullProjects.${rawCellId}.lastOutcome is invalid`);
    }
  }
  // pestSuppressionByCell: sparse 0..1 map (player-threat-cull-jobs PR-1).
  if (!isRecord(wilderness.pestSuppressionByCell)) {
    throw new Error("Archive simulation.wilderness.pestSuppressionByCell must be a record");
  } else {
    const cleaned: Record<number, number> = {};
    for (const [rawCellId, rawValue] of Object.entries(wilderness.pestSuppressionByCell)) {
      const cellId = Number(rawCellId);
      if (!Number.isInteger(cellId) || cellId < 0 || String(cellId) !== rawCellId) {
        throw new Error(`Archive simulation.wilderness.pestSuppressionByCell has invalid cell key ${rawCellId}`);
      }
      if (typeof rawValue !== "number" || !Number.isFinite(rawValue)) {
        throw new Error(`Archive simulation.wilderness.pestSuppressionByCell.${rawCellId} is invalid`);
      }
      const clamped = Math.max(0, Math.min(1, rawValue));
      if (clamped > 0) cleaned[cellId] = clamped;
    }
    wilderness.pestSuppressionByCell = cleaned;
  }
}

function isUint8Array(value: unknown): value is Uint8Array {
  return isTypedArray(value) && value.constructor.name === "Uint8Array";
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isFiniteNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

/**
 * Validates the minimum runtime shape before a document is allowed to replace
 * the live compatibility backing stores. This deliberately checks the fields
 * required by the post-replace adapters as well as the archive envelope.
 */
export function assertValidWorldDocument(value: unknown): asserts value is WorldDocument {
  if (
    !isRecord(value) ||
    value.format !== WORLD_ARCHIVE_FORMAT ||
    value.schemaVersion !== WORLD_ARCHIVE_SCHEMA_VERSION
  ) {
    throw new Error("Archive document has an invalid format marker");
  }
  if (!isRecord(value.world) || !isRecord(value.simulation) || !isRecord(value.presentation)) {
    throw new Error("Archive document is missing world state");
  }
  if (!Array.isArray(value.opaqueExtensionChunks)) throw new Error("Archive document has invalid extension chunks");
  const world = value.world as Partial<WorldContext>;
  const simulation = value.simulation as Record<string, unknown>;
  const presentation = value.presentation as Record<string, unknown>;
  const pack = world.pack as Record<string, unknown> | undefined;
  if (
    typeof world.mapId !== "number" ||
    typeof world.seed !== "string" ||
    !isRecord(pack) ||
    !isRecord(world.grid) ||
    !isRecord(pack.cells) ||
    !Array.isArray(pack.burgs) ||
    !Array.isArray(pack.states) ||
    !isRecord(simulation) ||
    !isRecord(presentation.styles) ||
    !isRecord(presentation.activeLayers) ||
    !isRecord(presentation.labels)
  ) {
    const missing = [
      typeof world.mapId !== "number" ? "world.mapId" : null,
      typeof world.seed !== "string" ? "world.seed" : null,
      !isRecord(pack) ? "world.pack" : null,
      !isRecord(world.grid) ? "world.grid" : null,
      !isRecord(pack?.cells) ? "pack.cells" : null,
      !Array.isArray(pack?.burgs) ? "pack.burgs" : null,
      !Array.isArray(pack?.states) ? "pack.states" : null,
      !isRecord(simulation) ? "simulation" : null,
      !isRecord(presentation.styles) ? "presentation.styles" : null,
      !isRecord(presentation.activeLayers) ? "presentation.activeLayers" : null,
      !isRecord(presentation.labels) ? "presentation.labels" : null
    ].filter((field): field is string => field !== null);
    throw new Error(`Archive world state is incomplete: ${missing.join(", ")}`);
  }

  // Older archives without layerOrder / overlays are filled by worldArchiveMigrations.ts.
  if (!Array.isArray(presentation.layerOrder) || !presentation.layerOrder.every(entry => typeof entry === "string")) {
    throw new Error("Archive presentation.layerOrder must be a string array");
  }
  if (!isRecord(presentation.overlays)) {
    throw new Error("Archive presentation.overlays must be a record");
  }
  // Loading fills a missing preset and replaces a broken one (simulation/loadedSettings.ts).
  if (presentation.stylePreset !== undefined && typeof presentation.stylePreset !== "string") {
    throw new Error("Archive presentation.stylePreset must be a string");
  }

  // These values are consumed by the post-replacement simulation adapters.
  // Validate them here, before any context object is changed in-place.
  if (
    !isFiniteNumber(simulation.currentYear) ||
    !isFiniteNumber(simulation.currentMonth) ||
    !isFiniteNumber(simulation.currentDay) ||
    !isFiniteNumber(simulation.tickCount)
  ) {
    throw new Error("Archive simulation clock is incomplete");
  }
  // Older archives without the RNG state or the tick tallies promoted into SimulationContext
  // (P2-8) are filled by worldArchiveMigrations.ts before this check; live documents always
  // carry them (load-migration.md M7).
  assertValidSimulationRngState(simulation.rng);
  assertPopulationLoss(simulation);
  assertFuneral(simulation);
  assertNavalTechBonus(simulation);
  assertWorldSettings(simulation);
  assertScheduledChronicle(simulation, pack.states.length, pack.burgs.length);
  assertManpowerAccumulator(simulation);
  assertTechnology(simulation);
  assertAndNormalizeWilderness(simulation);
  assertValidDebugState(simulation.debug);
  const cells = pack.cells as Record<string, unknown>;
  if (cells.i !== undefined && !isTypedArray(cells.i)) {
    throw new Error("Archive pack.cells.i must be a typed array");
  }
  for (const [id, state] of Object.entries(simulation.burgs ?? {})) {
    if (isRecord(state) && state.urbanPopulationHistory !== undefined) {
      const history = state.urbanPopulationHistory;
      if (
        !Array.isArray(history) ||
        history.some(
          (k, i) =>
            !isRecord(k) ||
            !isFiniteNumber(k.year) ||
            !isFiniteNumber(k.people) ||
            k.people < 0 ||
            k.source !== "observed" ||
            (i > 0 && k.year <= history[i - 1].year)
        )
      )
        throw new Error(`Archive simulation.burgs.${id}.urbanPopulationHistory is invalid`);
    }
    if (isRecord(state) && state.urbanMorphology !== undefined && !validUrbanMorphology(state.urbanMorphology))
      throw new Error(`Archive simulation.burgs.${id}.urbanMorphology is invalid`);
  }
  // burgs[0] is the numeric sentinel `0` in live/generated maps (1-indexed table).
  assertEntityTableArray(pack.burgs, "pack.burgs");
  assertEntityTableArray(pack.states, "pack.states");
  if (isTypedArray(cells.i)) {
    const cellCount = cells.i.length;
    assertFrontier(simulation, cellCount);
    assertValidLandUseSnapshot(simulation.landUse, cellCount);
    assertDenseColumnLengths(cells, cellCount, "pack.cells");
    assertEntityReferences(cells.state, pack.states.length, "pack.cells.state");
    assertEntityReferences(cells.burg, pack.burgs.length, "pack.cells.burg");
    if (Array.isArray(pack.cultures)) assertEntityReferences(cells.culture, pack.cultures.length, "pack.cells.culture");
    if (Array.isArray(pack.religions))
      assertEntityReferences(cells.religion, pack.religions.length, "pack.cells.religion");
    if (Array.isArray(pack.provinces))
      assertEntityReferences(cells.province, pack.provinces.length, "pack.cells.province");
    assertEntityTableReferences(pack, cellCount);
    assertNetworkReferences(pack, cellCount);
    assertHarbourReferences(pack, cellCount);
  }
  assertValidExtensionStateSlices(world as WorldContext, simulation as unknown as SimulationContext);
  // Registered dynamic / built-in validators run after the host-known field checks.
  assertRegisteredExtensionStateSlices(world as WorldContext, simulation as unknown as SimulationContext);
  assertOpaqueReferences(value.opaqueExtensionChunks);
}

/** ZIP codec. Typed arrays are stored as binary chunks, never decimal JSON strings. */
export class ChunkedWorldCodecAdapter implements WorldArchiveCodec {
  readonly id = "chunked-world";

  constructor(private readonly appVersion = "runtime") {}

  canDecode(header: Uint8Array): boolean {
    return header.length >= 4 && header[0] === 0x50 && header[1] === 0x4b && header[2] === 0x03 && header[3] === 0x04;
  }

  /**
   * Reads the whole document before the first await, so a document that shares the live world's values
   * (`createWorldDocumentView`) is saved as it stood at the call.
   */
  async encode(document: WorldDocument): Promise<Blob> {
    assertValidWorldDocument(document);
    const context: EncodingContext = { typedArrays: [] };
    const replace = (value: unknown) => encodeArchiveValue(value, context);
    const jsonEntries: ArchiveEntry[] = [
      { path: "map/world.json", pieces: encodeJsonPieces(document.world, replace) },
      { path: "simulation/core.json", pieces: encodeJsonPieces(document.simulation, replace) },
      { path: "presentation.json", pieces: encodeJsonPieces(document.presentation, replace) }
    ];
    const identity = { mapId: document.world.mapId, seed: document.world.seed };
    const extensionSchemaVersions = collectExtensionSchemaVersions(document.simulation.extensions);

    const binaryEntries: ArchiveEntry[] = [];
    const typedArrays: TypedArrayDescriptor[] = [];
    for (const { path, type, bytes } of context.typedArrays) {
      typedArrays.push({ path, type, byteLength: bytes.byteLength, checksum: await checksum(bytes) });
      binaryEntries.push({ path, pieces: [bytes] });
    }
    const opaqueExtensionChunks: OpaqueChunkManifest[] = [];
    for (const [index, chunk] of document.opaqueExtensionChunks.entries()) {
      const path = `extensions/${encodeURIComponent(chunk.extensionId)}/${index}.bin`;
      const bytes = chunk.bytes.slice();
      const actualChecksum = await checksum(bytes);
      assertChecksum(path, chunk.checksum, actualChecksum);
      opaqueExtensionChunks.push({
        extensionId: chunk.extensionId,
        schemaVersion: chunk.schemaVersion,
        mediaType: chunk.mediaType,
        path,
        checksum: actualChecksum,
        coreReferences: chunk.coreReferences
      });
      binaryEntries.push({ path, pieces: [bytes] });
    }

    const manifest: ArchiveManifest = {
      format: WORLD_ARCHIVE_FORMAT,
      schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
      appVersion: this.appVersion,
      endian: "little",
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      identity,
      typedArrays,
      opaqueExtensionChunks,
      extensionSchemaVersions
    };
    const manifestEntry = { path: "manifest.json", pieces: encodeJsonPieces(manifest, value => value) };
    return zipEntries([manifestEntry, ...jsonEntries, ...binaryEntries]);
  }

  async decode(archive: RawArchive): Promise<StagedWorld> {
    if (!this.canDecode(archive.header)) throw new Error("Not a .fmg ZIP archive");
    const zip = await JSZip.loadAsync(await archive.blob.arrayBuffer());
    const manifestFile = zip.file("manifest.json");
    const worldFile = zip.file("map/world.json");
    const simulationFile = zip.file("simulation/core.json");
    const presentationFile = zip.file("presentation.json");
    if (!manifestFile || !worldFile || !simulationFile || !presentationFile)
      throw new Error("Archive is missing a required chunk");
    const manifest = parseManifest(JSON.parse(await manifestFile.async("text")));
    const descriptors = new Map<string, TypedArrayDescriptor>();
    const bytes = new Map<string, Uint8Array>();
    for (const rawDescriptor of manifest.typedArrays) {
      const descriptor = parseTypedArrayDescriptor(rawDescriptor);
      if (descriptors.has(descriptor.path)) throw new Error(`Duplicate archive chunk ${descriptor.path}`);
      const file = zip.file(descriptor.path);
      if (!file) throw new Error(`Archive is missing ${descriptor.path}`);
      const payload = await file.async("uint8array");
      assertChecksum(descriptor.path, descriptor.checksum, await checksum(payload));
      descriptors.set(descriptor.path, descriptor);
      bytes.set(descriptor.path, payload);
    }
    const opaqueExtensionChunks: OpaqueExtensionChunk[] = [];
    for (const rawOpaque of manifest.opaqueExtensionChunks) {
      if (!isRecord(rawOpaque) || typeof rawOpaque.path !== "string" || typeof rawOpaque.extensionId !== "string") {
        throw new Error("Invalid extension chunk manifest");
      }
      const file = zip.file(rawOpaque.path);
      if (!file || typeof rawOpaque.checksum !== "string") throw new Error(`Archive is missing ${rawOpaque.path}`);
      const payload = await file.async("uint8array");
      assertChecksum(rawOpaque.path, rawOpaque.checksum, await checksum(payload));
      if (typeof rawOpaque.schemaVersion !== "number" || typeof rawOpaque.mediaType !== "string") {
        throw new Error("Invalid extension chunk manifest");
      }
      opaqueExtensionChunks.push({
        extensionId: rawOpaque.extensionId,
        schemaVersion: rawOpaque.schemaVersion,
        mediaType: rawOpaque.mediaType,
        bytes: payload,
        checksum: rawOpaque.checksum,
        coreReferences: Array.isArray(rawOpaque.coreReferences)
          ? (rawOpaque.coreReferences as CoreReference[])
          : "unknown"
      });
    }
    const document: unknown = {
      format: WORLD_ARCHIVE_FORMAT,
      schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
      createdAt: manifest.createdAt,
      updatedAt: manifest.updatedAt,
      world: decodeValue(JSON.parse(await worldFile.async("text")), descriptors, bytes),
      simulation: decodeValue(JSON.parse(await simulationFile.async("text")), descriptors, bytes),
      presentation: decodeValue(JSON.parse(await presentationFile.async("text")), descriptors, bytes),
      opaqueExtensionChunks
    };
    migrateArchiveDocument(document as Record<string, unknown>, manifest.schemaVersion);
    migrateRegisteredExtensionSlices(
      (document as { simulation: Record<string, unknown> }).simulation.extensions,
      manifest.extensionSchemaVersions
    );
    assertValidWorldDocument(document);
    return { stage: "decoded", document };
  }
}

/** The old positional `.map` representation remains a compatibility adapter. */
export class LegacyMapCodecAdapter {
  readonly id = "legacy-map";

  canDecode(header: Uint8Array): boolean {
    return !new ChunkedWorldCodecAdapter().canDecode(header);
  }

  /**
   * Stages the legacy positional payload without touching the DOM or contexts.
   * Its established migration/apply path remains in io/load.ts until each
   * positional slot has a schema-owned replacement in WorldDocument.
   */
  async decode(archive: RawArchive): Promise<{ readonly stage: "decoded"; readonly mapData: readonly string[] }> {
    let content: string;
    try {
      content = decodeLegacyText(new Uint8Array(await archive.blob.arrayBuffer()));
    } catch {
      const stream = archive.blob.stream().pipeThrough(new DecompressionStream("gzip"));
      const chunks: Uint8Array[] = [];
      for await (const chunk of stream) chunks.push(chunk as Uint8Array);
      const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
      }
      content = decodeLegacyText(bytes);
    }
    const svgMatch = content.match(/<svg[^>]*id="map"[\s\S]*?<\/svg>/);
    if (svgMatch?.[0].includes("\r\n")) content = content.replace(svgMatch[0], svgMatch[0].replace(/\r\n/g, "\n"));
    return { stage: "decoded", mapData: content.split("\r\n") };
  }
}

function decodeLegacyText(bytes: Uint8Array): string {
  const decoded = textDecoder.decode(bytes);
  return decoded.substring(0, 10).includes("|") ? decoded : decodeURIComponent(atob(decoded));
}

/**
 * Extension lifecycle work happens here: demote slices the host cannot validate, then promote
 * opaque chunks for registered extensions that successfully migrate + validate. The core
 * document was already brought to the current shape in `decode` (worldArchiveMigrations.ts).
 */
export const worldMigrationPipeline: WorldMigrationPipeline = {
  async migrate(staged) {
    // The core document's shape migrations already ran in `decode` (worldArchiveMigrations.ts).
    const demoted = await demoteUnregisteredExtensionSlices(staged.document);
    const promoted = promoteRegisteredOpaqueChunks(demoted);
    return { stage: "migrated", document: promoted };
  },
  async validate(migrated) {
    assertValidWorldDocument(migrated.document);
    return { stage: "validated", document: migrated.document };
  }
};

/**
 * Decode, the archive's version sections and the extension slices' migration: everything a load does
 * that does not depend on the host (docs/plan/options-three-sections.md §3.3 1.). The codec has already
 * rejected a document without the core sections. A load into a host then brings the settings in
 * (`decodeLoadedWorldArchive` in simulation/loadedSettings.ts) before `worldMigrationPipeline.validate`.
 */
export async function decodeWorldArchive(archive: RawArchive): Promise<MigratedWorld> {
  return worldMigrationPipeline.migrate(await new ChunkedWorldCodecAdapter().decode(archive));
}

/**
 * Decodes and validates without the settings intake, for tools and tests that read an archive as saved.
 * Loading a map into a host goes through `decodeLoadedWorldArchive` instead.
 */
export async function decodeAndValidateWorldArchive(archive: RawArchive): Promise<ValidatedWorld> {
  return worldMigrationPipeline.validate(await decodeWorldArchive(archive));
}

export function createWorldDocument(
  world: WorldContext,
  simulation: SimulationContext,
  presentation: PresentationData,
  opaqueExtensionChunks: readonly OpaqueExtensionChunk[]
): WorldDocument {
  flushReference(simulation);
  const now = new Date().toISOString();
  const document = structuredClone({
    format: WORLD_ARCHIVE_FORMAT,
    schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    world,
    simulation,
    presentation,
    opaqueExtensionChunks
  }) as WorldDocument;
  removeSimulationMirrors(document);
  return document;
}

/**
 * The document of `createWorldDocument` without its copy of the world, for a save that reads it at once: only the
 * objects whose fields are dropped or normalized on the way are copied, the rest is the live world's own.
 */
export function createWorldDocumentView(
  world: WorldContext,
  simulation: SimulationContext,
  presentation: PresentationData,
  opaqueExtensionChunks: readonly OpaqueExtensionChunk[]
): WorldDocument {
  flushReference(simulation);
  const now = new Date().toISOString();
  const { pack } = world;
  const copyEntities = <T>(entities: T[]): T[] =>
    Array.isArray(entities) ? entities.map(entity => (isRecord(entity) ? { ...entity } : entity)) : entities;
  const document: WorldDocument = {
    format: WORLD_ARCHIVE_FORMAT,
    schemaVersion: WORLD_ARCHIVE_SCHEMA_VERSION,
    createdAt: now,
    updatedAt: now,
    world: {
      ...world,
      pack: { ...pack, cells: { ...pack.cells }, burgs: copyEntities(pack.burgs), states: copyEntities(pack.states) }
    },
    // assertValidWorldDocument() replaces a field of `wilderness`.
    simulation: { ...simulation, wilderness: { ...simulation.wilderness } },
    presentation,
    opaqueExtensionChunks
  };
  removeSimulationMirrors(document);
  return document;
}

/**
 * `pack.cells` exposes dynamic columns only as a source-compatible adapter.
 * A snapshot stores their single canonical copy under simulation.cells.
 */
function removeSimulationMirrors({ world, simulation }: WorldDocument): void {
  removeSimulationCellColumnMirrors(world, simulation);
  removeSimulationBurgStateMirrors(world, simulation);
  removeSimulationStateStateMirrors(world, simulation);
  removeSimulationMilitaryStateMirrors(world, simulation);
  removeExtensionStateSliceMirrors(world, simulation);
}
