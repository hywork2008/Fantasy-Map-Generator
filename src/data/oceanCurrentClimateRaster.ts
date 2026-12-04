/**
 * Binary format of the baked ocean-current climate anomaly raster
 * (public/climate/ocean-current-anomaly.bin, docs/plan/ocean-current-temperature-correction.md §4).
 *
 * Layout (little endian): magic u32, version u16, width u16, height u16, reserved u16,
 * west f32, north f32, degrees per cell f32, table hash (32 raw bytes),
 * then annualC Int16[width·height] and amplitudeC Int16[width·height], row-major from the north-west,
 * in hundredths of a °C. Cell (x, y) is centred at (west + (x + 0.5)·deg, north − (y + 0.5)·deg).
 */

export const OCEAN_CURRENT_RASTER_PATH = "./climate/ocean-current-anomaly.bin";
const MAGIC = 0x4143434f; // "OCCA"
const VERSION = 1;
const HEADER_BYTES = 56;
const SCALE = 100;

export interface OceanCurrentClimateRaster {
  readonly width: number;
  readonly height: number;
  readonly west: number;
  readonly north: number;
  readonly deg: number;
  /** Hex SHA-256 of the effect table the raster was baked from. */
  readonly tableHash: string;
  /** Hundredths of a °C. */
  readonly annual: Int16Array;
  /** Hundredths of a °C. */
  readonly amplitude: Int16Array;
}

export function encodeOceanCurrentClimateRaster(raster: OceanCurrentClimateRaster): Uint8Array {
  const cells = raster.width * raster.height;
  if (raster.annual.length !== cells || raster.amplitude.length !== cells) throw new Error("Raster size mismatch");
  if (!/^[0-9a-f]{64}$/.test(raster.tableHash)) throw new Error("Table hash must be 64 hex digits");
  const out = new Uint8Array(HEADER_BYTES + cells * 4);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, raster.width, true);
  view.setUint16(8, raster.height, true);
  view.setFloat32(12, raster.west, true);
  view.setFloat32(16, raster.north, true);
  view.setFloat32(20, raster.deg, true);
  for (let i = 0; i < 32; i++) out[24 + i] = Number.parseInt(raster.tableHash.slice(i * 2, i * 2 + 2), 16);
  for (let i = 0; i < cells; i++) {
    view.setInt16(HEADER_BYTES + i * 2, raster.annual[i], true);
    view.setInt16(HEADER_BYTES + (cells + i) * 2, raster.amplitude[i], true);
  }
  return out;
}

export function decodeOceanCurrentClimateRaster(bytes: Uint8Array): OceanCurrentClimateRaster {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < HEADER_BYTES || view.getUint32(0, true) !== MAGIC)
    throw new Error("Not an ocean-current raster");
  if (view.getUint16(4, true) !== VERSION)
    throw new Error(`Unsupported ocean-current raster version ${view.getUint16(4, true)}`);
  const width = view.getUint16(6, true);
  const height = view.getUint16(8, true);
  const cells = width * height;
  if (bytes.byteLength !== HEADER_BYTES + cells * 4) throw new Error("Truncated ocean-current raster");
  const tableHash = Array.from(bytes.subarray(24, 56), byte => byte.toString(16).padStart(2, "0")).join("");
  const annual = new Int16Array(cells);
  const amplitude = new Int16Array(cells);
  for (let i = 0; i < cells; i++) {
    annual[i] = view.getInt16(HEADER_BYTES + i * 2, true);
    amplitude[i] = view.getInt16(HEADER_BYTES + (cells + i) * 2, true);
  }
  return {
    width,
    height,
    west: view.getFloat32(12, true),
    north: view.getFloat32(16, true),
    deg: view.getFloat32(20, true),
    tableHash,
    annual,
    amplitude
  };
}

/** Bilinear sample in °C; longitude wraps, latitude clamps to the outermost rows. */
export function sampleOceanCurrentClimateRaster(
  raster: OceanCurrentClimateRaster,
  field: "annual" | "amplitude",
  lon: number,
  lat: number
): number {
  const values = raster[field];
  const fx = (lon - raster.west) / raster.deg - 0.5;
  const fy = Math.min(Math.max((raster.north - lat) / raster.deg - 0.5, 0), raster.height - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const y1 = Math.min(y0 + 1, raster.height - 1);
  const wrap = (x: number) => ((x % raster.width) + raster.width) % raster.width;
  const xa = wrap(x0);
  const xb = wrap(x0 + 1);
  const top = values[y0 * raster.width + xa] * (1 - tx) + values[y0 * raster.width + xb] * tx;
  const bottom = values[y1 * raster.width + xa] * (1 - tx) + values[y1 * raster.width + xb] * tx;
  return (top * (1 - ty) + bottom * ty) / SCALE;
}
