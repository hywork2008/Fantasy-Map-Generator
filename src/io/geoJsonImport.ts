/**
 * Reads GeoJSON files into states, provinces, towns, markers and relations (docs/plan/geojson-importer.md §4).
 * The files are the user's: a feature that cannot be used is left out and reported, and nothing unchecked
 * passes on. Cliopatria's files are understood as they are.
 */
import {
  GEO_JSON_LAYERS,
  type GeoJsonField,
  type GeoJsonImportFile,
  type GeoJsonImportMapping,
  type GeoJsonIssue,
  type GeoJsonIssueCode,
  type GeoJsonLayer,
  type GeoJsonParseError,
  type GeoJsonParseResult,
  type GeoPosition,
  type ParsedMarker,
  type ParsedProvince,
  type ParsedRelation,
  type ParsedState,
  type ParsedTown,
  type PolygonRings,
  TOWN_FACILITIES
} from "@/types/geoJsonImport";
import { isHistoricalPeriod } from "@/types/historicalPeriod";
import { CULTURE_TYPES } from "@/types/models";
import { relations as RELATIONS } from "@/utils/diplomacyRelations";
import { readStateForm, splitTitledName } from "./geoJsonFeatureNames";

type JsonRecord = Record<string, unknown>;

const FIELD_NAMES: Readonly<Record<GeoJsonField, readonly string[]>> = {
  name: ["name", "Name", "NAME", "label"],
  fromYear: ["fromYear", "FromYear", "from_year", "start_year"],
  toYear: ["toYear", "ToYear", "to_year", "end_year"],
  population: ["population", "pop", "POP_MAX", "pop_max"],
  stateKey: ["stateKey", "state"]
};

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Names are written into the map's labels and tables as HTML: what could open a tag or end an attribute goes. */
const toPlainName = (text: string) => text.replace(/[<>]/g, "").replaceAll('"', "'").trim();

/** A text, or a number written as one; blank is absent. */
function readText(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" ? toPlainName(value) || undefined : undefined;
}

/** A note is kept as HTML, so the file's text is escaped rather than trusted. */
const readNote = (value: unknown): string | undefined =>
  typeof value === "string" && value.trim()
    ? value.trim().replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    : undefined;

function readNumber(value: unknown): number | undefined {
  const number = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) ? number : undefined;
}

const readBoolean = (value: unknown): boolean | undefined =>
  value === true || value === 1 ? true : value === false || value === 0 ? false : undefined;

function readPosition(value: unknown): GeoPosition | null {
  if (!Array.isArray(value)) return null;
  const [lon, lat] = value;
  const isValid = Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
  return isValid ? [lon, lat] : null;
}

/** A polygon's rings, or null if any position is no degree or a ring has under three corners. */
function readPolygon(value: unknown): PolygonRings | null {
  if (!Array.isArray(value) || !value.length) return null;
  const rings: GeoPosition[][] = [];
  for (const ring of value) {
    if (!Array.isArray(ring) || ring.length < 3) return null;
    const positions: GeoPosition[] = [];
    for (const raw of ring) {
      const position = readPosition(raw);
      if (!position) return null;
      positions.push(position);
    }
    rings.push(positions);
  }
  return rings;
}

type Geometry =
  | { readonly kind: "area"; readonly polygons: PolygonRings[] }
  | { readonly kind: "points"; readonly points: GeoPosition[] };

function readGeometry(value: unknown): Geometry | "invalid-geometry" | "unsupported-geometry" {
  if (!isRecord(value)) return "invalid-geometry";
  const { type, coordinates } = value;
  if (type === "Polygon" || type === "MultiPolygon") {
    const list = type === "Polygon" ? [coordinates] : coordinates;
    if (!Array.isArray(list) || !list.length) return "invalid-geometry";
    const polygons = list.map(readPolygon);
    return polygons.includes(null) ? "invalid-geometry" : { kind: "area", polygons: polygons as PolygonRings[] };
  }
  if (type === "Point" || type === "MultiPoint") {
    const list = type === "Point" ? [coordinates] : coordinates;
    if (!Array.isArray(list) || !list.length) return "invalid-geometry";
    const points = list.map(readPosition);
    return points.includes(null) ? "invalid-geometry" : { kind: "points", points: points as GeoPosition[] };
  }
  return "unsupported-geometry";
}

/** Only degrees on WGS84 are GeoJSON; older files may say so, or say something else. */
function hasUsableCrs(root: JsonRecord): boolean {
  const { crs } = root;
  if (crs === undefined || crs === null) return true;
  const name = isRecord(crs) && isRecord(crs.properties) ? crs.properties.name : undefined;
  return typeof name === "string" && /(CRS84|EPSG:{1,2}4326)$/i.test(name);
}

interface RawFeature {
  readonly file: string;
  readonly index: number;
  readonly layer?: GeoJsonLayer;
  readonly id?: string;
  readonly properties: JsonRecord;
  readonly geometry: unknown;
}

function readFile(file: GeoJsonImportFile): { root: JsonRecord; features: RawFeature[] } | GeoJsonParseError {
  let root: unknown;
  try {
    root = JSON.parse(file.text);
  } catch {
    return "invalid-json";
  }
  if (!isRecord(root)) return "not-geojson";
  const list = root.type === "FeatureCollection" ? root.features : root.type === "Feature" ? [root] : undefined;
  if (!Array.isArray(list)) return "not-geojson";
  if (!hasUsableCrs(root)) return "unsupported-crs";
  return {
    root,
    features: list.map((value, index) => {
      const feature = isRecord(value) ? value : {};
      return {
        file: file.name,
        index,
        layer: file.layer,
        id: readText(feature.id),
        properties: isRecord(feature.properties) ? feature.properties : {},
        geometry: feature.geometry
      };
    })
  };
}

/** Finds an entry by its key, its feature id or its name, in that order of trust. */
class Lookup {
  private readonly tables = [new Map<string, number>(), new Map<string, number>(), new Map<string, number>()];

  add(index: number, ...names: (string | undefined)[]): void {
    names.forEach((name, rank) => {
      if (name !== undefined && !this.tables[rank].has(name)) this.tables[rank].set(name, index);
    });
  }

  find(name: string | undefined): number | undefined {
    if (name === undefined) return undefined;
    return this.tables.map(table => table.get(name)).find(index => index !== undefined);
  }
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type AreaDraft<T> = { value: Mutable<T>; raw: RawFeature };

class DocumentReader {
  readonly issues: GeoJsonIssue[] = [];
  readonly filtered = { year: 0, type: 0, composite: 0 };
  readonly states: AreaDraft<ParsedState>[] = [];
  readonly provinces: AreaDraft<ParsedProvince>[] = [];
  readonly towns: { value: Mutable<ParsedTown>; raw: RawFeature }[] = [];
  readonly markers: ParsedMarker[] = [];
  private readonly stateLookup = new Lookup();
  private readonly provinceLookup = new Lookup();
  private readonly townLookup = new Lookup();
  private readonly yearSpans = new Set<string>();

  constructor(
    private readonly mapping: GeoJsonImportMapping,
    private readonly year: number | undefined
  ) {}

  report(code: GeoJsonIssueCode, raw: Pick<RawFeature, "file"> & Partial<RawFeature>, detail?: string): void {
    const feature = raw.index === undefined ? {} : { feature: raw.index };
    this.issues.push({ code, file: raw.file, ...feature, ...(detail === undefined ? {} : { detail }) });
  }

  private field({ properties }: RawFeature, field: GeoJsonField): unknown {
    for (const name of [...(this.mapping.aliases?.[field] ?? []), ...FIELD_NAMES[field]])
      if (properties[name] !== undefined && properties[name] !== null && properties[name] !== "")
        return properties[name];
    return undefined;
  }

  /** An optional property: absent is fine, unusable is reported. */
  private read<T>(raw: RawFeature, name: string, read: (value: unknown) => T | undefined): T | undefined {
    const value = raw.properties[name];
    if (value === undefined || value === null || value === "") return undefined;
    const result = read(value);
    if (result === undefined) this.report("invalid-property", raw, name);
    return result;
  }

  private isWanted(raw: RawFeature): boolean {
    const { typeFilter, skipComposites = true } = this.mapping;
    const { properties } = raw;
    const from = readNumber(this.field(raw, "fromYear"));
    const to = readNumber(this.field(raw, "toYear"));
    if (from !== undefined || to !== undefined) {
      if (this.year === undefined) this.yearSpans.add(`${from}:${to}`);
      else if (this.year < (from ?? -Infinity) || this.year > (to ?? Infinity)) {
        this.filtered.year++;
        return false;
      }
    }
    const isType = typeFilter
      ? typeFilter.values.includes(readText(properties[typeFilter.field]) ?? "")
      : properties.Type !== "RELATION";
    if (!isType) {
      this.filtered.type++;
      return false;
    }
    if (skipComposites && readText(properties.Components)) {
      this.filtered.composite++;
      return false;
    }
    return true;
  }

  add(raw: RawFeature): void {
    if (!this.isWanted(raw)) return;
    const name = readText(this.field(raw, "name"));
    const geometry = readGeometry(raw.geometry);
    if (typeof geometry === "string") {
      this.report(geometry, raw, name);
      return;
    }
    const named = raw.properties.fmgLayer;
    if (named !== undefined && !GEO_JSON_LAYERS.includes(named as GeoJsonLayer)) {
      this.report("unsupported-layer", raw, String(named));
      return;
    }
    const layer = (named as GeoJsonLayer) ?? raw.layer ?? (geometry.kind === "area" ? "state" : "burg");
    // Culture and religion areas are a later step (§9.1).
    if (layer === "culture" || layer === "religion") {
      this.report("unsupported-layer", raw, layer);
      return;
    }
    if ((layer === "state" || layer === "province") !== (geometry.kind === "area")) {
      this.report("unsupported-geometry", raw, name);
      return;
    }

    const key = readText(raw.properties.key);
    if (geometry.kind === "area") {
      this.addArea(raw, layer as "state" | "province", key, name, geometry.polygons);
      return;
    }
    geometry.points.forEach((position, index) => {
      const own = index ? `${key ?? raw.id ?? name ?? "point"}-${index + 1}` : key;
      if (layer === "marker") this.addMarker(raw, own, name, position);
      else this.addTown(raw, own, name, position);
    });
  }

  private addArea(
    raw: RawFeature,
    layer: "state" | "province",
    ownKey: string | undefined,
    givenName: string | undefined,
    polygons: PolygonRings[]
  ): void {
    const label = givenName ?? ownKey;
    if (!label) {
      this.report("missing-name", raw);
      return;
    }
    const merge = this.mapping.mergeByName ?? true;
    const list: AreaDraft<ParsedState | ParsedProvince>[] = layer === "state" ? this.states : this.provinces;
    const lookup = layer === "state" ? this.stateLookup : this.provinceLookup;
    let key = ownKey ?? (merge ? label : (raw.id ?? label));
    const same = list.find(({ value }) => value.key === key);
    if (same && (ownKey || merge)) {
      same.value.polygons = [...same.value.polygons, ...polygons];
      return;
    }
    for (let n = 2; list.some(({ value }) => value.key === key); n++) key = `${label}-${n}`;

    const title = splitTitledName(label);
    const formName = this.read(raw, "formName", readText) ?? title.formName;
    const common = {
      key,
      name: title.name,
      polygons,
      priority: this.read(raw, "priority", readNumber),
      formName,
      fullName: this.read(raw, "fullName", readText) ?? title.fullName,
      color: this.read(raw, "color", value => (/^#[\da-f]{6}$/i.test(String(value)) ? String(value) : undefined))
    };
    lookup.add(list.length, key, raw.id, label);
    if (layer === "province") {
      this.provinces.push({ raw, value: common });
      return;
    }
    const expansionism = this.read(raw, "expansionism", readNumber);
    this.states.push({
      raw,
      value: {
        ...common,
        form: readStateForm(this.read(raw, "form", readText), formName, label),
        type: this.read(raw, "type", readCultureType),
        cultureKey: this.read(raw, "cultureKey", readText),
        religionKey: this.read(raw, "religionKey", readText),
        expansionism: expansionism === undefined ? undefined : Math.max(0, expansionism),
        lock: this.read(raw, "lock", readBoolean)
      }
    });
  }

  private addTown(raw: RawFeature, ownKey: string | undefined, name: string | undefined, position: GeoPosition): void {
    if (!name) {
      this.report("missing-name", raw);
      return;
    }
    let key = ownKey ?? raw.id ?? name;
    if (this.towns.some(({ value }) => value.key === key)) {
      // Two towns may share a name, but a key that was given should be one town's.
      if (ownKey) this.report("duplicate-key", raw, key);
      const base = key;
      for (let n = 2; this.towns.some(({ value }) => value.key === key); n++) key = `${base}-${n}`;
    }
    const people = (value: unknown) => {
      const number = readNumber(value);
      return number !== undefined && number >= 0 ? number : undefined;
    };
    const population = this.field(raw, "population");
    if (population !== undefined && people(population) === undefined)
      this.report("invalid-property", raw, "population");
    this.townLookup.add(this.towns.length, key, raw.id, name);
    this.towns.push({
      raw,
      value: {
        key,
        name,
        position,
        priority: this.read(raw, "priority", readNumber),
        capital: this.read(raw, "capital", readBoolean),
        port: this.read(raw, "port", readBoolean),
        population: people(population),
        fmgPopulation: this.read(raw, "fmgPopulation", people),
        cultureKey: this.read(raw, "cultureKey", readText),
        type: this.read(raw, "type", readCultureType),
        group: this.read(raw, "group", readText),
        facilities: Object.fromEntries(
          TOWN_FACILITIES.map(facility => [facility, this.read(raw, facility, readBoolean)]).filter(
            ([, value]) => value !== undefined
          )
        )
      }
    });
  }

  private addMarker(
    raw: RawFeature,
    ownKey: string | undefined,
    name: string | undefined,
    position: GeoPosition
  ): void {
    if (!name) {
      this.report("missing-name", raw);
      return;
    }
    this.markers.push({
      key: ownKey ?? raw.id ?? name,
      name,
      position,
      priority: this.read(raw, "priority", readNumber),
      type: this.read(raw, "type", readText),
      icon: this.read(raw, "icon", readText),
      legend: this.read(raw, "legend", readNote) ?? this.read(raw, "notes", readNote)
    });
  }

  /** Joins towns, provinces and states once all files are read, whatever their order. */
  link(): void {
    if (this.yearSpans.size > 1)
      this.report("year-needed", { file: [...this.states, ...this.towns][0]?.raw.file ?? "" });
    const resolve = (raw: RawFeature, lookup: Lookup, name: unknown, code: GeoJsonIssueCode) => {
      const text = readText(name);
      const found = lookup.find(text);
      if (text !== undefined && found === undefined) this.report(code, raw, text);
      return found;
    };
    for (const { value, raw } of this.provinces)
      value.state = resolve(raw, this.stateLookup, this.field(raw, "stateKey"), "unknown-state");
    for (const { value, raw } of this.towns) {
      value.state = resolve(raw, this.stateLookup, this.field(raw, "stateKey"), "unknown-state");
      value.province = resolve(raw, this.provinceLookup, raw.properties.provinceKey, "unknown-province");
      if (value.capital && value.state !== undefined)
        this.states[value.state].value.capital ??= this.towns.findIndex(t => t.value === value);
    }
    for (const { value, raw } of [...this.states, ...this.provinces]) {
      const { capitalKey, capitalName } = raw.properties;
      const capital = resolve(raw, this.townLookup, capitalKey ?? capitalName, "unknown-capital");
      if (capital !== undefined) value.capital = capital;
    }
    // A capital named by its state belongs to it and is its capital, whatever the town itself says.
    this.states.forEach(({ value }, index) => {
      if (value.capital === undefined) return;
      const town = this.towns[value.capital].value;
      town.state ??= index;
      if (town.state === index) town.capital = true;
    });
  }

  readRelations(entries: readonly { readonly file: string; readonly value: unknown }[]): ParsedRelation[] {
    const found = new Map<string, ParsedRelation>();
    const pair = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    entries.forEach(({ file, value }, index) => {
      const path = `diplomacy[${index}]`;
      if (!isRecord(value) || typeof value.relation !== "string" || !Object.hasOwn(RELATIONS, value.relation)) {
        this.report("invalid-scenario", { file }, path);
        return;
      }
      const [a, b] = [this.stateLookup.find(readText(value.a)), this.stateLookup.find(readText(value.b))];
      if (a === undefined || b === undefined) this.report("unknown-state", { file }, `${value.a} - ${value.b}`);
      else if (a !== b) found.set(pair(a, b), { a, b, relation: value.relation });
    });
    if (this.mapping.memberOfAsVassal ?? true) {
      this.states.forEach(({ raw }, a) => {
        // "(Kingdom of France)" is the realm; its head is the state "Kingdom of France".
        const realms = readText(raw.properties.MemberOf)?.split(";") ?? [];
        for (const realm of realms) {
          const b = this.stateLookup.find(realm.trim().replace(/^\((.*)\)$/, "$1"));
          if (b === undefined || a === b || found.has(pair(a, b))) continue;
          found.set(pair(a, b), { a, b, relation: "Vassal" });
          break;
        }
      });
    }
    return [...found.values()];
  }
}

const readCultureType = (value: unknown) => CULTURE_TYPES.find(type => type === value);

/** Reads the files together: one may hold the states and another the towns. */
export function parseGeoJsonImport(
  files: readonly GeoJsonImportFile[],
  mapping: GeoJsonImportMapping = {}
): GeoJsonParseResult {
  const features: RawFeature[] = [];
  const scenarios: { file: string; value: JsonRecord }[] = [];
  for (const file of files) {
    const read = readFile(file);
    if (typeof read === "string") return { ok: false, error: read, file: file.name };
    for (const feature of read.features) features.push(feature);
    if (isRecord(read.root.fmgScenario)) scenarios.push({ file: file.name, value: read.root.fmgScenario });
  }

  const badFields: { file: string; field: string }[] = [];
  /** The first usable value among the files. */
  const scenarioField = <T>(field: string, read: (value: unknown) => T | undefined): T | undefined => {
    for (const { file, value } of scenarios) {
      if (value[field] === undefined) continue;
      const result = read(value[field]);
      if (result !== undefined) return result;
      badFields.push({ file, field });
    }
    return undefined;
  };
  const year = scenarioField("year", value => (Number.isInteger(value) ? (value as number) : undefined));
  const historicalPeriod = scenarioField("historicalPeriod", value => (isHistoricalPeriod(value) ? value : undefined));
  const targetRegionId = scenarioField("targetRegionId", readText);
  const attribution = scenarioField("attribution", readText);

  const reader = new DocumentReader(mapping, mapping.targetYear ?? year);
  for (const { file, field } of badFields) reader.report("invalid-scenario", { file }, field);
  for (const feature of features) reader.add(feature);
  reader.link();
  const diplomacy = scenarios.flatMap(({ file, value }) => {
    if (value.diplomacy === undefined) return [];
    if (Array.isArray(value.diplomacy)) return value.diplomacy.map(entry => ({ file, value: entry as unknown }));
    reader.report("invalid-scenario", { file }, "diplomacy");
    return [];
  });
  const relations = reader.readRelations(diplomacy);
  return {
    ok: true,
    document: {
      year,
      historicalPeriod,
      targetRegionId,
      attribution,
      states: reader.states.map(({ value }) => value),
      provinces: reader.provinces.map(({ value }) => value),
      towns: reader.towns.map(({ value }) => value),
      markers: reader.markers,
      relations,
      filtered: reader.filtered,
      issues: reader.issues
    }
  };
}
