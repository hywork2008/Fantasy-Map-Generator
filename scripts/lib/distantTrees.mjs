/**
 * Trees as they are drawn beyond the last textured tier: an opaque shell round the leaf cards of the near tier, with the
 * light and the normals of the cards it stands for, on the wood that shows below it. Leafless trees keep their largest
 * limbs and a thin blade for every twig card. Colours are not stored, only how much light each corner gets: the app
 * takes them from the atlases, so the two meet without a table of their own (src/buildings/landscape/distantTree.ts).
 */
import path from "node:path";

/** The atlas's lower quarter is bark. */
const BARK_V = 0.75;
/** Triangles spent on the wood under the leaves, on what of it stands on the ground, and on the twigs of a bare tree. */
const WOOD = 44,
  STANDING = 90,
  TWIGS = 56;
/** Share of the leaves in a direction that lie inside the shell, and how unevenly its corners stand out. */
const INSIDE = 0.965,
  RAGGED = 0.13;

const sub = (a, b) => a.map((x, k) => x - b[k]);
const add = (a, b) => a.map((x, k) => x + b[k]);
const times = (a, s) => a.map(x => x * s);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = a => times(a, 1 / Math.max(1e-9, Math.hypot(...a)));
const mean = rows => times(rows.reduce(add), 1 / rows.length);
const quantile = (values, q) => values.sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))];

/** A tier's triangles with positions, normals and light, those of cards apart from those of wood. */
async function readTier(io, file, node, scale) {
  const document = await io.read(file);
  const mesh = document.getRoot().listNodes().find(entry => entry.getName() === node);
  const [primitive] = mesh.getMesh().listPrimitives(),
    matrix = mesh.getWorldMatrix(),
    get = name => primitive.getAttribute(name),
    [position, normal, uv, colour, index] = [get("POSITION"), get("NORMAL"), get("TEXCOORD_0"), get("COLOR_0"), primitive.getIndices()];
  const vertices = Array.from({ length: position.getCount() }, (_, i) => {
    const [x, y, z] = position.getElement(i, []),
      [r, g, b] = colour.getElement(i, []);
    return {
      p: [0, 1, 2].map(k => matrix[k] * x + matrix[4 + k] * y + matrix[8 + k] * z + matrix[12 + k]),
      n: unit(normal.getElement(i, [])),
      uv: uv.getElement(i, []),
      light: [r, g, b].map(c => c / scale)
    };
  });
  const cards = [],
    wood = [];
  for (let t = 0; t < index.getCount(); t += 3) {
    const corners = [0, 1, 2].map(k => vertices[index.getScalar(t + k)]);
    (corners[0].uv[1] < BARK_V ? cards : wood).push(corners);
  }
  return { cards, wood };
}

/** Collects corners and triangles, sharing corners within a part. */
function builder() {
  const out = { position: [], normal: [], light: [], wood: [], index: [] };
  return {
    out,
    corner(p, n, light, wood) {
      // Centimetres and hundredths.
      for (const [list, values] of [[out.position, p], [out.normal, unit(n)], [out.light, light]])
        list.push(...values.map(x => Math.round(x * 100)));
      out.wood.push(wood ? 1 : 0);
      return out.wood.length - 1;
    },
    /** Winds the triangle to face away from `inside` (metres), or the way its corners' normals do. */
    triangle(a, b, c, inside) {
      const at = i => out.position.slice(i * 3, i * 3 + 3),
        to = i => out.normal.slice(i * 3, i * 3 + 3);
      const face = cross(sub(at(b), at(a)), sub(at(c), at(a))),
        away = inside ? sub(at(a), times(inside, 100)) : add(add(to(a), to(b)), to(c));
      out.index.push(...(dot(face, away) < 0 ? [a, c, b] : [a, b, c]));
    }
  };
}

const area = corners => Math.hypot(...cross(sub(corners[1].p, corners[0].p), sub(corners[2].p, corners[0].p))) / 2;

/** Triangles joined at their corners: one limb, one frond or one spray. */
function pieces(triangles) {
  const parent = new Map(),
    find = v => {
      while (parent.get(v) !== v) v = parent.get(v);
      return v;
    };
  for (const corners of triangles) {
    for (const v of corners) if (!parent.has(v)) parent.set(v, v);
    for (const v of corners.slice(1)) parent.set(find(v), find(corners[0]));
  }
  const out = new Map();
  for (const corners of triangles) {
    const root = find(corners[0]);
    if (!out.has(root)) out.set(root, []);
    out.get(root).push(corners);
  }
  return [...out.values()];
}

const size = limb => limb.reduce((sum, corners) => sum + area(corners), 0);
const stands = limb => limb.some(corners => corners.some(({ p }) => p[1] < 0.05));

/** The trunk and whatever else stands on the ground, then the largest limbs, whole, as far as the triangles go. */
function addWood(build, wood, shown) {
  const [trunk, ...others] = pieces(wood)
    .map(limb => limb.filter(shown))
    .filter(limb => limb.length)
    .sort((a, b) => size(b) - size(a));
  const limbs = [trunk, ...others.sort((a, b) => stands(b) - stands(a))];
  let used = 0;
  for (const limb of limbs) {
    if (used && used + limb.length > (stands(limb) ? STANDING : WOOD)) continue;
    used += limb.length;
    const corners = new Map();
    for (const triangle of limb)
      build.triangle(
        ...triangle.map(v => {
          if (!corners.has(v)) corners.set(v, build.corner(v.p, v.n, v.light, true));
          return corners.get(v);
        })
      );
  }
}

/** Every limb of a bare tree as two crossed blades along it, but for those that stand on the ground. */
function addLimbs(build, wood) {
  for (const limb of pieces(wood).filter(limb => !stands(limb))) {
    const corners = [...new Set(limb.flat())],
      along = corners.map(({ uv }) => uv[0]),
      [from, to] = [Math.min(...along), Math.max(...along)];
    const row = share => {
      const near = corners.filter(({ uv }) => Math.abs(uv[0] - from - (to - from) * share) < (to - from) * 0.26);
      if (!near.length) return undefined;
      const centre = mean(near.map(({ p }) => p));
      return { centre, reach: mean(near.map(({ p }) => [Math.hypot(...sub(p, centre))]))[0] };
    };
    const [start, end] = [row(0), row(1)],
      // Short limbs have a ring at either end only.
      middle = row(0.5) ?? { centre: times(add(start.centre, end.centre), 0.5), reach: (start.reach + end.reach) / 2 },
      way = unit(sub(end.centre, start.centre)),
      level = unit(cross(way, [0, 1, 0])),
      light = mean(corners.map(corner => corner.light));
    for (const side of [level, cross(level, way)]) {
      const normal = unit(add(cross(side, way), [0, 0.6, 0])),
        corner = (at, reach) => build.corner(add(at.centre, times(side, reach)), normal, light, true);
      const [a, b] = [corner(start, start.reach), corner(start, -start.reach)],
        [c, d] = [corner(middle, middle.reach), corner(middle, -middle.reach)];
      build.triangle(a, b, c);
      build.triangle(b, c, d);
      build.triangle(c, d, corner(end, 0));
    }
  }
}

/** Rings of corners round the crown, each at the reach of the leaves in its direction. */
function addShell(build, cards) {
  // Card corners are transparent: points inside the cards stand for the leaves.
  const leaves = cards.flatMap(corners =>
    [[0.6, 0.2, 0.2], [0.2, 0.6, 0.2], [0.2, 0.2, 0.6], [0.34, 0.33, 0.33]].map(weights => {
      const blend = key => weights.map((w, k) => times(corners[k][key], w)).reduce(add);
      return { p: blend("p"), n: blend("n"), light: blend("light") };
    })
  );
  const ys = leaves.map(leaf => leaf.p[1]),
    low = quantile([...ys], 0.004),
    high = quantile([...ys], 0.9995),
    tall = high - low,
    wide = 2 * quantile(leaves.map(({ p }) => Math.hypot(p[0], p[2])), 0.9);
  const rings = Math.max(3, Math.min(6, Math.round(2.4 + 1.7 * (tall / wide)))),
    sides = tall / wide > 4 ? 5 : 8,
    step = tall / (rings + 0.35);
  const near = (y, reach) => leaves.filter(({ p }) => Math.abs(p[1] - y) < reach);
  const rows = Array.from({ length: rings }, (_, r) => {
    const y = low + step * (r + 0.55),
      band = near(y, step * 0.62),
      [cx, , cz] = mean(band.map(leaf => leaf.p));
    return Array.from({ length: sides }, (_, s) => {
      const angle = ((s + (r % 2) / 2) * 2 * Math.PI) / sides,
        way = [Math.cos(angle), Math.sin(angle)];
      const sector = band.filter(({ p }) => {
        const [x, z] = [p[0] - cx, p[2] - cz];
        return x * way[0] + z * way[1] > Math.hypot(x, z) * Math.cos((1.1 * Math.PI) / sides);
      });
      const far = ({ p }) => (p[0] - cx) * way[0] + (p[2] - cz) * way[1];
      const reach = sector.length > 5 ? quantile(sector.map(far), INSIDE) : 0.1 * wide,
        rim = sector.filter(leaf => far(leaf) > reach * 0.72),
        shown = rim.length ? rim : band;
      // A fixed unevenness: a smooth outline would tell the shells from the sprays before them.
      // The sides of a polygon cut in between its corners, which stand out by as much.
      const out = reach * (2 / (1 + Math.cos(Math.PI / sides)) + RAGGED * Math.sin(r * 12.9898 + s * 78.233 + r * s));
      return build.corner(
        [cx + way[0] * out, y + step * 0.2 * Math.sin(r * 37.7 + s * 4.1), cz + way[1] * out],
        mean(shown.map(leaf => leaf.n)),
        mean(shown.map(leaf => leaf.light)),
        false
      );
    });
  });
  const heart = [...mean(rows.flat().map(i => build.out.position.slice(i * 3, i * 3 + 3)))].map(x => x / 100);
  for (let r = 0; r + 1 < rings; r++)
    for (let s = 0; s < sides; s++) {
      const [a, b] = [rows[r], rows[r + 1]],
        t = (s + 1) % sides;
      // Every second ring is turned by half a side.
      if (r % 2) {
        build.triangle(a[s], b[t], b[s], heart);
        build.triangle(a[s], a[t], b[t], heart);
      } else {
        build.triangle(a[s], a[t], b[s], heart);
        build.triangle(a[t], b[t], b[s], heart);
      }
    }
  for (const [row, y, up] of [[rows[0], low, -1], [rows.at(-1), high, 1]]) {
    const cap = near(y, step * 0.5),
      [x, , z] = mean(cap.map(leaf => leaf.p));
    const tip = build.corner([x, y, z], [0, up, 0], mean(cap.map(leaf => leaf.light)), false);
    for (let s = 0; s < sides; s++) build.triangle(row[s], row[(s + 1) % sides], tip, heart);
  }
  return low;
}

/** The corners of each frond or spray. */
const strips = cards => pieces(cards).map(piece => [...new Set(piece.flat())]);

/** One blade for a strip of cards, from its foot to its tip, `share` as wide as the cards. */
function addBlade(build, strip, share, bend) {
  const vs = strip.map(v => v.uv[1]),
    [foot, tip] = [Math.max(...vs), Math.min(...vs)],
    row = v => strip.filter(corner => Math.abs(corner.uv[1] - v) < (foot - tip) * 0.2);
  const [start, end] = [row(foot), row(tip)],
    middle = bend ? row((foot + tip) / 2) : [],
    centre = corners => mean(corners.map(({ p }) => p));
  const light = mean(strip.map(v => v.light)),
    normal = mean(strip.map(v => v.n)),
    side = times(sub(start[0].p, centre(start)), share);
  const at = middle.length ? centre(middle) : times(add(centre(start), centre(end)), 0.5);
  const corner = p => build.corner(p, normal, light, false);
  const [a, b] = [corner(add(at, side)), corner(sub(at, side))];
  build.triangle(corner(centre(start)), a, b);
  build.triangle(a, b, corner(centre(end)));
}

export async function distantTrees(io, trees, folder) {
  const out = {};
  for (const [id, { looks, colourScale }] of Object.entries(trees)) {
    const read = (look, tier) => readTier(io, path.join(folder, looks[look].file), looks[look].tiers[tier].node, colourScale);
    const shells = (out[id] = {});
    {
      const build = builder(),
        near = await read("leafy", "near"),
        far = await read("leafy", "far");
      // Fronds stand apart, so a palm has no shell.
      const fronds = strips(far.cards).filter(strip => strip.length > 4);
      let base;
      if (fronds.length > far.cards.length / 8) {
        for (const frond of fronds) addBlade(build, frond, 0.42, true);
        base = Infinity;
      } else base = addShell(build, near.cards) + 0.1 * looks.leafy.extent.height;
      addWood(build, far.wood, corners => mean(corners.map(({ p }) => p))[1] < base);
      shells.leafy = build.out;
    }
    if (looks.bare) {
      const build = builder(),
        far = await read("bare", "far");
      const twigs = strips(far.cards),
        every = Math.max(1, twigs.length / (TWIGS / 2));
      addWood(build, pieces(far.wood).filter(stands).flat(), () => true);
      addLimbs(build, far.wood);
      for (let i = 0; i < twigs.length; i += every) addBlade(build, twigs[Math.floor(i)], 0.17, false);
      shells.bare = build.out;
    }
  }
  return out;
}
