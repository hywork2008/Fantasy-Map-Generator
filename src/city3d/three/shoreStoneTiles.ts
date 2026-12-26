import * as THREE from "three";

/**
 * Pictures of stones that repeat, made when first asked for: pebbles of mixed sizes, and stones fitted together in a
 * pitched bank. Red the stone's own tone, green its light and the shade between stones, blue its warmth, alpha its height.
 */
export type StoneTile = "pebbles" | "pitching";

const SIZE = 512;

function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Rounded stones thrown on a bed of gravel, large ones first and small ones between them. */
export function pebbleData(): Uint8Array<ArrayBuffer> {
  const r = random(0x51f15e),
    data = new Uint8Array(SIZE * SIZE * 4),
    height = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < height.length; i++) data.set([105 + r() * 40, 70 + r() * 45, 128, 0], i * 4);
  for (const [count, low, high] of [
    [5200, 3, 6],
    [1100, 6, 11],
    [210, 11, 19],
    [34, 19, 30]
  ])
    for (let n = 0; n < count; n++) {
      const cx = r() * SIZE,
        cy = r() * SIZE,
        a = low + (high - low) * r() ** 1.6,
        b = a * (0.55 + r() * 0.4),
        turn = r() * Math.PI,
        [cos, sin] = [Math.cos(turn), Math.sin(turn)],
        tone = 70 + r() * 150,
        warmth = 90 + r() * 80,
        reach = Math.ceil(a);
      for (let y = -reach; y <= reach; y++)
        for (let x = -reach; x <= reach; x++) {
          const u = (x * cos + y * sin) / a,
            v = (y * cos - x * sin) / b,
            q = u * u + v * v;
          if (q >= 1) continue;
          const i = ((Math.floor(cy + y) + SIZE) % SIZE) * SIZE + ((Math.floor(cx + x) + SIZE) % SIZE),
            top = Math.sqrt(1 - q) * b;
          // A smaller stone lies between the larger ones, not on them.
          if (top <= height[i] * 0.8) continue;
          height[i] = top;
          // Dark at its foot, lit a little from the north-west.
          const light = 0.42 + 0.58 * Math.min(1, (1 - q) * 2.6) + (-x + y) * 0.1 * (q / a);
          data.set([tone, Math.max(0, Math.min(255, light * 215)), warmth, 60 + (195 * top) / 30], i * 4);
        }
    }
  return data;
}

/** Rough stones laid close, each filling the place nearest to it. */
export function pitchingData(): Uint8Array<ArrayBuffer> {
  const r = random(0x9a17c3),
    side = 14,
    step = SIZE / side,
    seeds = Array.from({ length: side * side }, (_, i) => ({
      x: ((i % side) + 0.18 + r() * 0.64) * step,
      y: (Math.floor(i / side) + 0.18 + r() * 0.64) * step,
      tone: 95 + r() * 110,
      warmth: 100 + r() * 60
    })),
    data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      const gx = Math.floor(x / step),
        gy = Math.floor(y / step);
      let first = Infinity,
        second = Infinity,
        stone = seeds[0];
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++) {
          const s = seeds[((gy + j + side) % side) * side + ((gx + i + side) % side)],
            dx = x - s.x - (gx + i < 0 ? -SIZE : gx + i >= side ? SIZE : 0),
            dy = y - s.y - (gy + j < 0 ? -SIZE : gy + j >= side ? SIZE : 0),
            d = Math.hypot(dx, dy);
          if (d < first) {
            second = first;
            first = d;
            stone = s;
          } else if (d < second) second = d;
        }
      const face = Math.min(1, (second - first) / 7),
        rough = 0.93 + r() * 0.1;
      data.set(
        [stone.tone, Math.min(255, (0.3 + 0.7 * face) * 215 * rough), stone.warmth, 60 + 160 * face],
        (y * SIZE + x) * 4
      );
    }
  return data;
}

const made = new Map<StoneTile, THREE.DataTexture>();

/** Shared by every scene; small enough to be kept. */
export function stoneTile(kind: StoneTile): THREE.DataTexture {
  let tile = made.get(kind);
  if (!tile) {
    tile = new THREE.DataTexture(kind === "pebbles" ? pebbleData() : pitchingData(), SIZE, SIZE, THREE.RGBAFormat);
    tile.name = `ce-stones-${kind}`;
    tile.wrapS = tile.wrapT = THREE.RepeatWrapping;
    tile.magFilter = THREE.LinearFilter;
    tile.minFilter = THREE.LinearMipmapLinearFilter;
    tile.generateMipmaps = true;
    tile.anisotropy = 4;
    tile.needsUpdate = true;
    made.set(kind, tile);
  }
  return tile;
}
