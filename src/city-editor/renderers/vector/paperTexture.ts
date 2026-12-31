import { makeRng } from "@/city-editor/generators/prng";

/**
 * Noise pictures laid over the 2D map as stained paper (docs/plan/ce-meshless-map-styles.md §4): dark stains and light
 * wear with their own opacity, as an indexed PNG in a data URL. An exported file carries it, and a zoom only scales it,
 * where an SVG turbulence filter would be computed again on every frame.
 */
export interface PaperTexture {
  size: number;
  /** Lattice cells across the picture in the coarsest octave; the picture repeats without a seam. */
  cells: number;
  octaves: number;
  /** How much of an octave's strength the next one keeps: the higher, the rougher. */
  gain: number;
  /** Spreads the noise around its mean before it is coloured. */
  contrast: number;
  stain: { color: string; opacity: number };
  wear: { color: string; opacity: number };
  /** Darkens a ragged band along the four sides, as a share of the size. */
  edge?: number;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Seamless fractal noise, about 0.5 on average. */
function fractalNoise({ size, cells, octaves, gain }: PaperTexture): Float32Array {
  const random = makeRng("map-paper"),
    out = new Float32Array(size * size);
  let strength = 1,
    total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const n = cells * 2 ** octave;
    if (n > size) break;
    const lattice = Float32Array.from({ length: n * n }, () => random()),
      at = Array.from({ length: size }, (_, i) => {
        const p = (i / size) * n,
          low = Math.floor(p);
        return { low, high: (low + 1) % n, t: smooth(p - low) };
      });
    for (let y = 0; y < size; y++) {
      const row = at[y].low * n,
        next = at[y].high * n,
        ty = at[y].t;
      for (let x = 0; x < size; x++) {
        const { low, high, t } = at[x],
          top = lattice[row + low] + (lattice[row + high] - lattice[row + low]) * t,
          bottom = lattice[next + low] + (lattice[next + high] - lattice[next + low]) * t;
        out[y * size + x] += strength * (top + (bottom - top) * ty);
      }
    }
    total += strength;
    strength *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length + 12),
    view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < data.length + 8; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(data.length + 8, ~crc >>> 0);
  return out;
}
/** A zlib stream of stored blocks: noise hardly compresses, and this needs no canvas and no waiting. */
function stored(raw: Uint8Array): Uint8Array {
  const blocks = Math.ceil(raw.length / 65535),
    out = new Uint8Array(raw.length + blocks * 5 + 6),
    view = new DataView(out.buffer);
  out.set([0x78, 0x01]);
  let to = 2;
  for (let i = 0; i < blocks; i++) {
    const part = raw.subarray(i * 65535, (i + 1) * 65535);
    out[to] = i === blocks - 1 ? 1 : 0;
    view.setUint16(to + 1, part.length, true);
    view.setUint16(to + 3, ~part.length & 0xffff, true);
    out.set(part, to + 5);
    to += part.length + 5;
  }
  let a = 1,
    b = 0;
  for (const v of raw) {
    a = (a + v) % 65521;
    b = (b + a) % 65521;
  }
  view.setUint32(to, ((b << 16) | a) >>> 0);
  return out;
}

const pictures = new WeakMap<PaperTexture, string>();

/** The picture of a texture as a PNG data URL, made once per texture. */
export function paperTextureUrl(texture: PaperTexture): string {
  const made = pictures.get(texture);
  if (made) return made;
  const { size, contrast, stain, wear, edge } = texture,
    noise = fractalNoise(texture),
    // Every row starts with its filter byte (0, none).
    raw = new Uint8Array(size * (size + 1));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const own = noise[y * size + x] - 0.5;
      let value = 0.5 + own * contrast;
      if (edge) {
        const side = Math.min(x, y, size - 1 - x, size - 1 - y) / size;
        value -= 0.42 * smooth(Math.min(1, Math.max(0, 1 - side / (edge * (1 - own * 5)))));
      }
      raw[y * (size + 1) + x + 1] = Math.round(255 * Math.min(1, Math.max(0, value)));
    }
  const colors = new Uint8Array(768),
    opacities = new Uint8Array(256),
    rgb = (color: string) => [1, 3, 5].map(i => Number.parseInt(color.slice(i, i + 2), 16));
  for (let i = 0; i < 256; i++) {
    const from = i / 255 - 0.5,
      side = from < 0 ? stain : wear;
    colors.set(rgb(side.color), i * 3);
    opacities[i] = Math.round(255 * side.opacity * Math.abs(from) * 2);
  }
  const header = new Uint8Array(13),
    view = new DataView(header.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  header.set([8, 3, 0, 0, 0], 8);
  let binary = "\x89PNG\r\n\x1a\n";
  for (const part of [
    chunk("IHDR", header),
    chunk("PLTE", colors),
    chunk("tRNS", opacities),
    chunk("IDAT", stored(raw)),
    chunk("IEND", new Uint8Array())
  ])
    for (let i = 0; i < part.length; i += 8192) binary += String.fromCharCode(...part.subarray(i, i + 8192));
  const url = `data:image/png;base64,${btoa(binary)}`;
  pictures.set(texture, url);
  return url;
}
