#!/usr/bin/env tsx
/**
 * Ranks the MV (Model Viewer) models that CE meshless cities draw in 3D, to order the Blender rebuild of models.
 *
 * Generates headless meshless cities as `cs:loop` does (scripts/lib/ceVectorGenerator.ts), builds each city's 3D
 * scene with the meshless view's own `createVectorScene`, forces every camera-LOD layer to full detail, and counts
 * the instances of each adopted MV variant (`userData.modelVariants`). Near and distant LOD copies of one placement
 * are counted once (instances are keyed by variant and world position).
 *
 * Examples:
 *   npm run mv:rank
 *   npm run mv:rank -- --seeds 10 --periods highMedieval,lateMedieval --group mixed
 */
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import type { ModelQuality } from "@/buildings/modelQuality";
import { MODEL_VARIANTS } from "@/buildings/variants";
import { vectorRenderData } from "@/city-editor/renderers/vector/renderData";
import { createVectorScene } from "@/city-editor/renderers/vector/scene3d";
import type { HistoricalPeriod } from "@/city-editor/types/primitives";
import { type GroupOption, generateCeMeshlessCity, type ResolvedCeMeshlessParams } from "./lib/ceVectorGenerator";

const args = process.argv.slice(2);
function flag(name: string): string | undefined {
  const idx = args.indexOf(`--${name}`);
  if (idx < 0 || idx + 1 >= args.length) return undefined;
  const val = args[idx + 1];
  return val.startsWith("--") ? undefined : val;
}

if (args.includes("--help") || args.includes("-h")) {
  console.log(`Usage:
  npm run mv:rank -- [options]

  --periods <list>      Comma-separated periods (default: classicalAntiquity,lateAntiquity,earlyMedieval,
                        highMedieval,lateMedieval,ageOfExploration)
  --seeds <n>           Cities per period (default: 5)
  --seed-prefix <s>     Seed prefix; seeds are <prefix>-<period>-<i> (default: mvrank)
  --group <name|mixed>  FMG settlement group, as cs:loop (default: none, the town engine)
  --quality <q>         Model quality for the scene: low | standard | high (default: high, the CE default)
  --no-forest-lod       Do not force forest / open-space trees to full detail (faster)
  --out-dir <dir>       JSON output directory (default: temp/mv-ranking)
  --out-md <file>       Markdown report (default: docs/analytics/mv-model-ranking.md)
  --top <n>             Rows in the main ranking table (default: 60)`);
  process.exit(0);
}

const DEFAULT_PERIODS: HistoricalPeriod[] = [
  "classicalAntiquity",
  "lateAntiquity",
  "earlyMedieval",
  "highMedieval",
  "lateMedieval",
  "ageOfExploration"
];
const periods = (flag("periods")?.split(",").map(s => s.trim()).filter(Boolean) ??
  DEFAULT_PERIODS) as HistoricalPeriod[];
const seedsPerPeriod = Math.max(1, Number.parseInt(flag("seeds") ?? "5", 10) || 5);
const seedPrefix = flag("seed-prefix") ?? "mvrank";
const group = flag("group") as GroupOption | undefined;
const quality = (flag("quality") ?? "high") as ModelQuality;
const forestLod = !args.includes("--no-forest-lod");
const outDir = path.resolve(flag("out-dir") ?? "temp/mv-ranking");
const outMd = path.resolve(flag("out-md") ?? "docs/analytics/mv-model-ranking.md");
const top = Math.max(1, Number.parseInt(flag("top") ?? "60", 10) || 60);
/** Generation fails for some seeds; a failed seed is retried with a suffix this many times. */
const ATTEMPTS = 3;

interface CityTally {
  seed: string;
  period: HistoricalPeriod;
  params: ResolvedCeMeshlessParams;
  generationMs: number;
  sceneMs: number;
  /** Instances per MV variant id. */
  variants: Record<string, number>;
  /** Distinct prototypes (CE definitions) per MV variant: many means the model is fitted to each plot. */
  shapes: Record<string, string[]>;
  /** Instanced meshes that name no MV variant, by mesh name stem. */
  untagged: Record<string, number>;
  /** Houses drawn as massing (no MV model) and as detailed regional MV houses. */
  houses: { lots: number; detailed: number };
  error?: string;
}

const meshStem = (name: string) => name.replace(/-instances$/, "").split(":")[0];

/** Full detail: an overhead camera that sees the whole frame, updated until no layer is still building. */
function forceFullDetail(scene: ReturnType<typeof createVectorScene>, extent: number) {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.5, 1e7);
  const p = scene.group.position;
  camera.position.set(p.x, p.y + extent * 1.5, p.z);
  camera.up.set(0, 0, -1);
  camera.lookAt(p.x, p.y, p.z);
  camera.updateMatrixWorld(true);
  let detailedHouses = 0;
  for (let i = 0; i < 5000; i++) {
    // Nudge the camera key so each pass re-runs the LOD selection while builds are pending.
    camera.position.x = p.x + (i % 2) * 1e-4;
    camera.updateMatrixWorld(true);
    const r = scene.updateCamera(camera, 4000);
    detailedHouses = r.detailedHouses;
    if (!r.pending) break;
  }
  return detailedHouses;
}

function tallyScene(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const seen = new Map<string, Set<string>>();
  const variants: Record<string, number> = {};
  const untagged: Record<string, number> = {};
  const houseIds = new Set<string>();
  const shapes = new Map<string, Set<string>>();
  const m = new THREE.Matrix4(),
    v = new THREE.Vector3();
  root.traverse(object => {
    const ids = (object.userData.modelVariants as string[] | undefined) ?? [];
    const fabric = object.userData.fabricHouses as { ids?: string[] } | undefined;
    if (fabric?.ids) for (const id of fabric.ids) houseIds.add(id);
    const mesh = object as THREE.InstancedMesh;
    if (mesh.isInstancedMesh) {
      if (!mesh.count) return;
      if (!ids.length) {
        const stem = meshStem(mesh.name || "(unnamed)");
        untagged[stem] = (untagged[stem] ?? 0) + mesh.count;
        return;
      }
      for (const id of ids) {
        let set = shapes.get(id);
        if (!set) shapes.set(id, (set = new Set()));
        set.add(mesh.name.replace(/-instances$/, ""));
      }
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        m.premultiply(mesh.matrixWorld);
        v.setFromMatrixPosition(m);
        const key = `${Math.round(v.x * 2)}:${Math.round(v.y * 2)}:${Math.round(v.z * 2)}`;
        for (const id of ids) {
          let set = seen.get(id);
          if (!set) seen.set(id, (set = new Set()));
          set.add(key);
        }
      }
    } else if (ids.length) {
      // A merged group (walls, bridges, ships, monasteries) counts once per variant it draws.
      for (const id of ids) variants[id] = (variants[id] ?? 0) + 1;
    }
  });
  for (const [id, set] of seen) variants[id] = (variants[id] ?? 0) + set.size;
  return {
    variants,
    untagged,
    houseLots: houseIds.size,
    shapes: Object.fromEntries([...shapes].map(([id, set]) => [id, [...set]]))
  };
}

function runCity(period: HistoricalPeriod, index: number): CityTally {
  const base = `${seedPrefix}-${period}-${index + 1}`;
  let lastError = "";
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const seed = attempt ? `${base}r${attempt}` : base;
    let generated: ReturnType<typeof generateCeMeshlessCity>;
    try {
      generated = generateCeMeshlessCity({ seed, historicalPeriod: period, group });
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      continue;
    }
    const start = Date.now();
    const scene = createVectorScene(vectorRenderData(generated.document), {
      quality,
      simplification: { urban: "off", outskirts: forestLod ? "off" : "auto" }
    });
    try {
      const detailed = forceFullDetail(scene, generated.document.frame.extentMeters);
      const t = tallyScene(scene.group);
      return {
        seed,
        period,
        params: generated.resolvedParams,
        generationMs: generated.generationMs,
        sceneMs: Date.now() - start,
        variants: t.variants,
        untagged: t.untagged,
        shapes: t.shapes,
        houses: { lots: t.houseLots, detailed }
      };
    } finally {
      scene.dispose();
    }
  }
  return {
    seed: base,
    period,
    params: undefined as unknown as ResolvedCeMeshlessParams,
    generationMs: 0,
    sceneMs: 0,
    variants: {},
    untagged: {},
    shapes: {},
    houses: { lots: 0, detailed: 0 },
    error: lastError
  };
}

// ---- run ----
const cities: CityTally[] = [];
const total = periods.length * seedsPerPeriod;
for (const period of periods)
  for (let i = 0; i < seedsPerPeriod; i++) {
    const c = runCity(period, i);
    cities.push(c);
    const n = Object.values(c.variants).reduce((a, b) => a + b, 0);
    console.log(
      `[${cities.length}/${total}] ${c.error ? "ERROR" : "OK"} ${c.seed}` +
        (c.error
          ? ` ${c.error.slice(0, 160)}`
          : ` pop=${c.params.population} wall=${c.params.wall} models=${Object.keys(c.variants).length} instances=${n} houses=${c.houses.detailed}/${c.houses.lots} (${c.generationMs}+${c.sceneMs}ms)`)
    );
  }

// ---- aggregate by family ----
const info = new Map(MODEL_VARIANTS.map(v => [v.id, v]));
function parseVariant(id: string) {
  const known = info.get(id);
  if (known) return { family: known.family, level: known.level, author: known.author as string };
  const [family, rest = ""] = id.split("@");
  const [level, author = ""] = rest.split("#");
  return { family, level, author };
}

interface FamilyRow {
  family: string;
  instances: number;
  cities: number;
  byPeriod: Record<string, number>;
  citiesByPeriod: Record<string, number>;
  variants: Record<string, number>;
  /** Distinct prototypes over all cities. */
  shapes: number;
}
const shapeSets = new Map<string, Set<string>>();
const ok = cities.filter(c => !c.error);
const families = new Map<string, FamilyRow>();
for (const c of ok) {
  const inCity = new Set<string>();
  for (const [id, n] of Object.entries(c.variants)) {
    const { family } = parseVariant(id);
    let row = families.get(family);
    if (!row) {
      row = { family, instances: 0, cities: 0, byPeriod: {}, citiesByPeriod: {}, variants: {}, shapes: 0 };
      families.set(family, row);
    }
    row.instances += n;
    row.byPeriod[c.period] = (row.byPeriod[c.period] ?? 0) + n;
    row.variants[id] = (row.variants[id] ?? 0) + n;
    let set = shapeSets.get(family);
    if (!set) shapeSets.set(family, (set = new Set()));
    for (const name of c.shapes[id] ?? [`${id}:merged`]) set.add(name);
    row.shapes = set.size;
    if (!inCity.has(family)) {
      inCity.add(family);
      row.cities++;
      row.citiesByPeriod[c.period] = (row.citiesByPeriod[c.period] ?? 0) + 1;
    }
  }
}
const isTree = (f: string) => f.startsWith("tree.");
const isWall = (f: string) => f.startsWith("town-wall") || f.startsWith("drum-tower") || f.includes("fortification");
const rows = [...families.values()];
const buildingRows = rows.filter(r => !isTree(r.family)).sort((a, b) => b.instances - a.instances || b.cities - a.cities);
const treeRows = rows.filter(r => isTree(r.family)).sort((a, b) => b.instances - a.instances);
const buildingTotal = buildingRows.reduce((n, r) => n + r.instances, 0);
const treeTotal = treeRows.reduce((n, r) => n + r.instances, 0);
const okByPeriod = Object.fromEntries(periods.map(p => [p, ok.filter(c => c.period === p).length]));
const untagged: Record<string, number> = {};
for (const c of ok) for (const [k, n] of Object.entries(c.untagged)) untagged[k] = (untagged[k] ?? 0) + n;
const houseLots = ok.reduce((n, c) => n + c.houses.lots, 0);
const housesDetailed = ok.reduce((n, c) => n + c.houses.detailed, 0);

// ---- write ----
fs.mkdirSync(outDir, { recursive: true });
const jsonPath = path.join(outDir, "mv-model-ranking.json");
fs.writeFileSync(
  jsonPath,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      options: { periods, seedsPerPeriod, seedPrefix, group: group ?? null, quality, forestLod },
      families: [...buildingRows, ...treeRows],
      untagged,
      houses: { lots: houseLots, detailed: housesDetailed },
      cities
    },
    null,
    1
  ),
  "utf8"
);

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "-");
const periodCell = (r: FamilyRow) =>
  periods
    .filter(p => r.byPeriod[p])
    .map(p => `${p} ${r.byPeriod[p]}`)
    .join(", ");
const variantCell = (r: FamilyRow) =>
  Object.entries(r.variants)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => {
      const { level, author } = parseVariant(id);
      return `${level}/${author}${Object.keys(r.variants).length > 1 ? ` ${n}` : ""}`;
    })
    .join("; ");
/** Fitted to each plot: most instances have a prototype of their own. */
const fitted = (r: FamilyRow) => r.instances >= 4 && r.shapes >= r.instances * 0.3;
let cum = 0;
const md: string[] = [
  "# MV モデル使用頻度ランキング（CE meshless 3D）",
  "",
  `生成: ${new Date().toISOString()} ・ コマンド: \`npm run mv:rank -- ${args.join(" ")}\`（スクリプト: scripts/ce-mv-model-ranking.ts）`,
  "",
  `- 都市: ${ok.length}/${cities.length} 件成功（時代ごと ${seedsPerPeriod} 件、seed 接頭辞 \`${seedPrefix}\`、settlement group: ${group ?? "なし（町エンジン）"}、品質 \`${quality}\`）`,
  `- 時代別成功数: ${periods.map(p => `${p} ${okByPeriod[p]}`).join(", ")}`,
  `- 数え方: meshless の 3D 表示（\`createVectorScene\`）を全 LOD 最大詳細で組み、採用された MV バリアント（\`userData.modelVariants\`）のインスタンスを数える。同じ位置の近景・遠景 LOD は 1 回。城壁・橋・船・修道院などの結合モデルは 1 都市 1 回。`,
  `- 住宅: 区画 ${houseLots} 件のうち MV の詳細住宅（regional house）で描かれたのは ${housesDetailed} 件（${pct(housesDetailed, houseLots)}）。残りは MV モデルの無い量塊（massing）。`,
  "",
  "## 建物・構造物・小物（樹木を除く）",
  "",
  `合計 ${buildingTotal} インスタンス。「累積」は上位からの累積シェア。🧱 は城壁系（別スレッドで Blender 化中）。「形」は CE が焼いた別形状のプロトタイプ数で、数に近いほど区画に合わせて形が変わる（📐 = 可変形状: 固定メッシュの差し替えでは済まず、Blender ではキット部品や寸法パラメータ化が要る）。`,
  "",
  "| 順位 | MV ファミリー | 数 | シェア | 累積 | 出現都市 | 形 | 時代別の数 | 採用バリアント (level/author) |",
  "| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |"
];
buildingRows.slice(0, top).forEach((r, i) => {
  cum += r.instances;
  md.push(
    `| ${i + 1} | ${isWall(r.family) ? "🧱 " : ""}\`${r.family}\` | ${r.instances} | ${pct(r.instances, buildingTotal)} | ${pct(cum, buildingTotal)} | ${r.cities}/${ok.length} | ${fitted(r) ? "📐 " : ""}${r.shapes} | ${periodCell(r)} | ${variantCell(r)} |`
  );
});
if (buildingRows.length > top) md.push("", `ほか ${buildingRows.length - top} ファミリーは JSON（${path.relative(process.cwd(), jsonPath)}）を参照。`);
/** Families that share one kit: the first two dotted segments, e.g. `medieval.trade-workhome`. */
const kitOf = (family: string) => family.split(".").slice(0, 2).join(".");
const kits = new Map<string, { instances: number; families: string[] }>();
for (const r of buildingRows) {
  const kit = kits.get(kitOf(r.family)) ?? { instances: 0, families: [] };
  kit.instances += r.instances;
  kit.families.push(r.family);
  kits.set(kitOf(r.family), kit);
}
md.push(
  "",
  "## 系統別（ファミリー名の先頭 2 段でまとめた合計）",
  "",
  "同じ部品キットを共有する系統（職住併用の町家 `medieval.trade-workhome` など）を Blender でまとめて作る時の目安。",
  "",
  "| 順位 | 系統 | 数 | シェア | ファミリー数 |",
  "| ---: | --- | ---: | ---: | ---: |"
);
[...kits]
  .sort((x, y) => y[1].instances - x[1].instances)
  .slice(0, 25)
  .forEach(([kit, k], i) =>
    md.push(`| ${i + 1} | \`${kit}\` | ${k.instances} | ${pct(k.instances, buildingTotal)} | ${k.families.length} |`)
  );
md.push(
  "",
  "## 出現都市数の多い順（1 都市に 1 棟でも目立つ建物の拾い上げ）",
  "",
  "| 順位 | MV ファミリー | 出現都市 | 数 | 時代別の出現都市 |",
  "| ---: | --- | ---: | ---: | --- |"
);
[...buildingRows]
  .sort((a, b) => b.cities - a.cities || b.instances - a.instances)
  .slice(0, 30)
  .forEach((r, i) =>
    md.push(
      `| ${i + 1} | \`${r.family}\` | ${r.cities}/${ok.length} | ${r.instances} | ${periods
        .filter(p => r.citiesByPeriod[p])
        .map(p => `${p} ${r.citiesByPeriod[p]}/${okByPeriod[p]}`)
        .join(", ")} |`
    )
  );
md.push(
  "",
  "## 樹木",
  "",
  `合計 ${treeTotal} インスタンス${forestLod ? "" : "（--no-forest-lod: 森林の詳細 LOD は数えていない）"}。`,
  "",
  "| 順位 | MV ファミリー | 数 | シェア | 出現都市 |",
  "| ---: | --- | ---: | ---: | ---: |"
);
treeRows.slice(0, 30).forEach((r, i) =>
  md.push(`| ${i + 1} | \`${r.family}\` | ${r.instances} | ${pct(r.instances, treeTotal)} | ${r.cities}/${ok.length} |`)
);
md.push(
  "",
  "## MV バリアント名の無いインスタンス",
  "",
  "MV の採用表を通らずに描かれた部品（橋の繰り返し部材など）。",
  "",
  ...Object.entries(untagged)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `- \`${k}\`: ${n}`),
  ""
);
const errors = cities.filter(c => c.error);
if (errors.length) {
  md.push("## 生成に失敗した seed", "", ...errors.map(c => `- ${c.seed}: ${c.error!.slice(0, 200)}`), "");
}
fs.mkdirSync(path.dirname(outMd), { recursive: true });
fs.writeFileSync(outMd, md.join("\n"), "utf8");
console.log(`=== ${ok.length}/${cities.length} cities, ${buildingRows.length} building families, ${treeRows.length} tree families ===`);
console.log(`report: ${path.relative(process.cwd(), outMd)}\njson:   ${path.relative(process.cwd(), jsonPath)}`);
