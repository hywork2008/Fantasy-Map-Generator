# CEのFMG連携の改善の下準備（AI向けの手順書）

新しい地図で全都市をCE meshlessで生成し、成否・時間・品質から改善の対象を洗い出すまでの手順。2026-12-05の作業（[ce-meshless-fmg-20261205.md](../analytics/ce-meshless-fmg-20261205.md)）で、調べて分かったことをまとめた。各ツールの詳しい説明は [ce-performance.md](ce-performance.md)、[ce-performance-query.md](ce-performance-query.md)、[ce-performance-jsonl-fields.md](ce-performance-jsonl-fields.md) にある。

## 0. 全体の流れ

| 段階 | 内容 | 時間の目安（Apple M4） |
| --- | --- | --- |
| 1 | 新しい地図を作る（`fmg:small`） | 約20秒 |
| 2 | 全都市を計測する（`ce:perf`） | 578都市で約2分半 |
| 3 | 集計する（`ce:perf:query`） | 数秒 |
| 4 | 失敗した都市・遅い都市を再現し、原因を特定する（デバッグ用ランナー、CPUプロファイル） | 1都市あたり数秒〜十数秒 |
| 5 | 直した後、対象の都市だけ計測し直して比べる | 数十秒 |
| 6 | 記録を書く | — |

出力はすべてGit管理外の `docs/analytics/raw/ce-meshless-YYYYMMDD/` に置く（AGENTS.md「観測データの保存」）。コミットするのは記録のmdと固定入力だけである。

## 1. 地図を作る

```sh
D=docs/analytics/raw/ce-meshless-YYYYMMDD
mkdir -p $D
echo '{"initialSettlementPattern":"standard","culturesSet":"european"}' > $D/settings.json
npm run fmg:small -- $D --scope world --start-seed YYYYMMDD --tries 5 \
  --require burg,river-burg,river-port,road,sea-port --local-storage $D/settings.json
```

- `fmg:small` は開発サーバーを自分で立てるので、事前の `npm run dev` は要らない。出力は `$D/world-<seed>.fmg`。
- Settlement pattern を Standard にする（AGENTS.md「FMGでの動作確認時の設定」）。Fantasy系の Cultures set だと都市が少なくなる。
- seed は日付にすると、記録と対応が取りやすい。前回の地図と比べたい時は同じ seed で作り直す。ただし、FMG側の変更で都市の位置が変わると、**burg の番号は地図の間で対応しない**。
- CEの計測だけなら経済の拡張は要らない。同じ地図で `npm run sim` も使う時は、`--local-storage` の JSON に `"fmg-extensions":"{\"state\":{\"enabledExtensions\":{\"characters\":true,\"economy\":true,\"nobility\":true,\"shipbuilding\":true}},\"version\":0}"` を足す（無いと経済の無い地図になる）。

## 2. 全都市を計測する

```sh
npm run ce:perf -- $D/world-<seed>.fmg $D/r0.jsonl --warm --warmup 1 --jobs 6 2>&1 | grep -v " generated generation"
```

- 既定のエンジンは meshless（FMGからCEへ渡すのと同じ経路）。
- 出力先が既にあると失敗するので、計測ごとに名前を変える（r0, r1, ...）。
- 出力: `r0.jsonl`（1都市1行）、`r0.jsonl.inputs.csv`（都市ごとの `share_json`。再計測とデバッグの入力）、`r0.jsonl.summary.json`、`r0.jsonl.meta.json`。
- `grep -v` で成功行を省くと、失敗行だけが見える（`error=<段階>:<エラー>`）。

## 3. 集計する（JSONLを直接読まない）

JSONLは数MBあり、コンテキストに入れない。まず次の3つを使う。

```sh
R=$D/r0.jsonl
npm run -s ce:perf:query -- $R failures   # 失敗の原因別の件数・burg・再計測コマンド、種別ごとの成功数・住宅不足
npm run -s ce:perf:query -- $R meshless   # 入力・骨格・市街化・検証の時間と、工程（stages）ごとの合計
npm run -s ce:perf:query -- $R harbors    # 港の都市に港が置けたか
npm run -s ce:perf:query -- $R warnings   # 警告ごとの都市数・burg種別・理由（城と市場は理由を記録する）
```

`ce:perf:query` に無い集計（遅い都市の工程の内訳など）は、次のPythonで足りる。

```sh
python3 - <<'EOF'
import json, collections
R = [json.loads(l) for l in open('docs/analytics/raw/ce-meshless-YYYYMMDD/r0.jsonl')]
g = [r for r in R if r['status'] == 'generated']
# 都市ごとに数えた診断（警告）
dc = collections.Counter(k for r in g for k in r['quality']['diagnostics'])
print(dc.most_common(20))
# 遅い都市と、その都市で時間の長い工程
for r in sorted(g, key=lambda r: -r['timings']['generationMs'])[:10]:
    top = sorted(r['stages'], key=lambda s: -s['ms'])[:3]
    print(r['burgId'], r['name'], r.get('group'), round(r['timings']['generationMs']),
          [(s['group'] + ':' + s['phase'], round(s['ms'])) for s in top])
# 失敗のスタック（どこで throw したか）
for r in R:
    if r['status'] != 'generated':
        print(r['burgId'], r['name'], r.get('failedStage'), r['error'][:100]); print(r.get('stack'))
EOF
```

よく使う項目: `status`、`failedStage`、`error`、`stack`（先頭8行）、`timings.generationMs`（skeletonMs + urbanMs）、`stages[]`（`group`・`phase`・`ms`）、`quality.unplacedPopulation` / `targetPopulation`、`quality.diagnostics`（`warning:<code>` → 件数）、`fingerprint`（文書のハッシュ。前後比較に使う）、`walls`・`port`・`riverPort`・`group`・`population`。

## 4. 失敗した都市・遅い都市を再現する

### 4.1 デバッグ用ランナー（tsx では動かない）

CEの生成コードは `tsx` 直では読めない（トップレベルの await が CJS 変換で失敗し、`.csv` の import が `ERR_UNKNOWN_FILE_EXTENSION` になる）。`ce:perf` のワーカー（`scripts/cityGenerationPerformanceWorker.mjs`）と同じく、Vite のモジュールランナーで読む。

- ランナーはプロジェクトの中に置く（`jsdom`・`vite` をプロジェクトの `node_modules` から解決するため）。Git管理外の `temp/dbg/` を使う。scratchpad に置くと `Cannot find package 'jsdom'` になる。
- `environment.init()` を忘れると `pluginContainer called before initialized` になる。

`temp/dbg/run.mjs`:

```js
import { JSDOM } from "jsdom";
import { createRunnableDevEnvironment, resolveConfig } from "vite";
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/" });
for (const name of ["window", "document", "Node", "Element", "HTMLElement", "SVGElement", "DOMParser", "XMLSerializer", "MutationObserver", "localStorage", "navigator", "getComputedStyle"])
  Object.defineProperty(globalThis, name, { value: dom.window[name], writable: true, configurable: true });
const environment = createRunnableDevEnvironment("inline", await resolveConfig({
  root: process.cwd(), configFile: false, envDir: false, cacheDir: process.cwd(),
  environments: { inline: { consumer: "server", dev: { moduleRunnerTransform: true },
    resolve: { external: true, mainFields: [], conditions: ["node", "module-sync"] } } }
}, "serve"), { runnerOptions: { hmr: { logger: false } }, hot: false });
await environment.init();
const mod = await environment.runner.import(process.argv[2]);
await mod.main(process.argv.slice(3));
process.exit(0);
```

`temp/dbg/dbg.ts`（1都市を生成してSVGに書く。`wall` に `none` を渡すと壁なしで地形を見られる。`-` は設定のまま）:

```ts
import "/<repo>/src/test-setup";
import { readCsv } from "/<repo>/src/city-editor/services/analysis/batchCsv";
import { meshlessHandoffRequest } from "/<repo>/src/city-editor/services/analysis/meshlessCityPerformance";
import { generateVectorSkeleton } from "/<repo>/src/city-editor/generators/vector/generation/pipeline";
import { generateVectorUrban } from "/<repo>/src/city-editor/generators/vector/generation/urban";
import { serializeVectorSvg } from "/<repo>/src/city-editor/services/io/vector/exports";
import * as fs from "node:fs";
export async function main([csvPath, id, wall, out]: string[]) {
  const row = readCsv(fs.readFileSync(csvPath, "utf8")).find(r => r.burg_id === id)!;
  const { source, task } = meshlessHandoffRequest(row.share_json);
  const s = task.settings as any;
  console.log("settings", JSON.stringify({ wall: s.wall, moat: s.townMoat, inner: s.innerWall, castle: s.castle, material: s.wallMaterial, share: s.wallShare }));
  if (wall && wall !== "-") s.wall = wall;
  const sk = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true });
  const doc = generateVectorUrban(sk.document, task.urban);
  console.log("bridges", Object.keys(doc.connections.bridges), "diag", JSON.stringify(doc.generation?.diagnostics));
  fs.writeFileSync(out, serializeVectorSvg(doc));
}
```

`<repo>` はリポジトリの絶対パスに置き換える。この2段（`meshlessHandoffRequest` → `generateVectorSkeleton` → `generateVectorUrban`）は `meshlessCityPerformance.ts` の `measureMeshlessCityPerformance` と同じ経路である。

```sh
node temp/dbg/run.mjs $PWD/temp/dbg/dbg.ts $D/r0.jsonl.inputs.csv <burgId> none <scratchpad>/x.svg
```

### 4.2 SVGを画像で見る

`rsvg-convert`・ImageMagick は入っていない。Playwright で PNG にし、Read ツールで見る。

`temp/dbg/png.mjs`:

```js
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const [svg, png] = process.argv.slice(2);
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1000, height: 1000 } });
await p.setContent(`<html><body style="margin:0">${readFileSync(svg, "utf8").replace(/<svg /, '<svg width="1000" height="1000" ')}</body></html>`);
await p.screenshot({ path: png }); await b.close();
```

### 4.3 descriptor を読む

入力は `inputs.csv` の `share_json`（`descriptor` に `burg`・`frame`・`rivers`・`roads`・`fixedCrossings` など）。座標は町の中心が原点のメートル。`frame.extentMeters` の半分が描画枠の端。

```sh
python3 - <<'EOF'
import csv, json
csv.field_size_limit(10**9)
for row in csv.DictReader(open('docs/analytics/raw/ce-meshless-YYYYMMDD/r0.jsonl.inputs.csv')):
    if row['burg_id'] == '<burgId>':
        d = json.loads(row['share_json']); d = d.get('descriptor', d)
        print(d['frame']); print(d['burg'].get('riverPlacement'))
        for r in d['rivers']: print(r['riverId'], r['type'], r['widthMeters'], r['cityBank'], r['crossesSite'], r['segments'])
        for x in d['roads']: print(x.get('approachId'), x.get('path'), [b['path'][-3:] for b in x.get('sharedBranches', [])])
EOF
```

### 4.4 一時的な計装

例外の中身（どの道・どの頂点数か）を知るには、ソースに一時的に `console.error` を入れて4.1のランナーで動かす。必ず元に戻す。

```sh
F=src/city-editor/generators/vector/generation/landUse.ts
cp $F <scratchpad>/landUse.bak
# perl -0pi -e 's/.../.../' $F で計装を入れる
node temp/dbg/run.mjs $PWD/temp/dbg/dbg.ts $D/r0.jsonl.inputs.csv <burgId> - <scratchpad>/x.svg 2>&1 | grep <目印>
cp <scratchpad>/landUse.bak $F; git status --short
```

エラーの出どころは `grep -rn 'new Error("<code>")' src/city-editor` で探す。

### 4.5 遅い工程のCPUプロファイル

工程の時間（`stages`）だけでは、工程の中のどこが遅いか分からない。骨格だけを作るスクリプトを `node --cpu-prof` で動かし、関数ごとの時間（子を含む・自分だけ）に集計する。

`temp/dbg/skel.ts`（第2引数にburgをカンマ区切り、第3引数に繰り返し回数）:

```ts
import "/<repo>/src/test-setup";
import { readCsv } from "/<repo>/src/city-editor/services/analysis/batchCsv";
import { meshlessHandoffRequest } from "/<repo>/src/city-editor/services/analysis/meshlessCityPerformance";
import { generateVectorSkeleton } from "/<repo>/src/city-editor/generators/vector/generation/pipeline";
import * as fs from "node:fs";
export async function main([csvPath, ids, reps = "1"]: string[]) {
  const rows = readCsv(fs.readFileSync(csvPath, "utf8")).filter(r => ids.split(",").includes(r.burg_id));
  for (let k = 0; k < +reps; k++)
    for (const row of rows) {
      const { source, task } = meshlessHandoffRequest(row.share_json);
      const stages: [string, number][] = [];
      const t = performance.now();
      const sk = generateVectorSkeleton(source, task.settings, (p: string, ms: number) => stages.push([p, Math.round(ms)]), undefined, { urbanFollows: true });
      console.log(row.burg_id, Math.round(performance.now() - t), JSON.stringify(stages.filter(s => s[1] > 30)), JSON.stringify(sk.document.generation?.diagnostics?.map((d: any) => d.code)));
    }
}
```

`temp/dbg/prof.py`（第1引数にプロファイルのディレクトリ、第2引数に関数名・ファイル名の絞り込み）:

```python
import json, sys, collections, glob
f = sorted(glob.glob(sys.argv[1] + '/*.cpuprofile'))[-1]; P = json.load(open(f))
nodes = {n['id']: n for n in P['nodes']}; parent = {}
for n in P['nodes']:
    for c in n.get('children', []): parent[c] = n['id']
dt = collections.Counter()
for s, d in zip(P['samples'], P['timeDeltas']): dt[s] += d
name = lambda n: f"{n['callFrame']['functionName'] or '(anon)'} {n['callFrame']['url'].split('/')[-1]}:{n['callFrame']['lineNumber'] + 1}"
self_ = collections.Counter(); incl = collections.Counter()
for nid, t in dt.items():
    self_[name(nodes[nid])] += t
    seen = set(); x = nid
    while x is not None:
        k = name(nodes[x])
        if k not in seen: incl[k] += t; seen.add(k)
        x = parent.get(x)
flt = sys.argv[2] if len(sys.argv) > 2 else ''
print('--- inclusive (ms)')
for k, v in incl.most_common(400):
    if flt in k and 'node:' not in k: print(round(v / 1000), k)
print('--- self (ms)')
for k, v in self_.most_common(15): print(round(v / 1000), k)
```

```sh
rm -rf temp/dbg/prof
node --cpu-prof --cpu-prof-dir=temp/dbg/prof temp/dbg/run.mjs $PWD/temp/dbg/skel.ts $D/r0.jsonl.inputs.csv <ids> 2
python3 temp/dbg/prof.py temp/dbg/prof | head -60
```

市街化（`urban/*` の工程）を測る時は、骨格を作った後に `generateVectorUrban(sk.document, task.urban, undefined, { timings })` を呼ぶスクリプト（`temp/dbg/urb.ts`）にする。`timings` は `(phase, ms) => void` で工程の時間を受ける。出力の `JSON.stringify` のSHA-256を一緒に出すと、速度の修正で出力が変わらないことをその場で確かめられる。

関数の内訳と呼び出し元は、プロファイルの木を辿る次の2つで見る（第2引数は関数名の一部。`heightAt :3` のように行番号の頭まで書くと、同じ名前の別の関数と分けられる）:

- `temp/dbg/children.py <dir> <関数>`: その関数の時間を、直接呼んだ子ごとに分ける（一番外側の呼び出しで数える）。
- `temp/dbg/callers.py <dir> <関数> <深さ>`: その関数の自分の時間を、呼び出し元の連なりごとに分ける。

```python
# children.py
import json, sys, collections, glob
f = sorted(glob.glob(sys.argv[1] + '/*.cpuprofile'))[-1]; P = json.load(open(f))
nodes = {n['id']: n for n in P['nodes']}; parent = {}
for n in P['nodes']:
    for c in n.get('children', []): parent[c] = n['id']
dt = collections.Counter()
for s, d in zip(P['samples'], P['timeDeltas']): dt[s] += d
name = lambda n: f"{n['callFrame']['functionName'] or '(anon)'} {n['callFrame']['url'].split('/')[-1]}:{n['callFrame']['lineNumber'] + 1}"
target = sys.argv[2]; c = collections.Counter(); total = 0
for nid, t in dt.items():
    chain = []; x = nid
    while x is not None: chain.append(x); x = parent.get(x)
    idx = [i for i, y in enumerate(chain) if target in name(nodes[y])]
    if not idx: continue
    i = idx[-1]; total += t
    c[name(nodes[chain[i - 1]]) if i > 0 else '(self)'] += t
print('total', round(total / 1000))
for k, v in c.most_common(15): print(round(v / 1000), k)
```

`callers.py` は同じ読み込みの後、`target` を含む標本ごとに親を `深さ` 段だけ辿り、`' <- '.join(...)` を数える。

- 呼び出し回数は、一時的な計装（4.4）で `console.error` を入れ、`sort | uniq -c` で数える。
- 速度だけの修正は、全都市の `fingerprint` が修正前と一致することで確かめる（6.1）。一致すればテストは足さない。
- 図形演算（`regionBoolean`）が遅い時は、まず相手の多角形の頂点数と呼び出し回数を見る。大きな水域を相手にする時は、外接矩形で先に切る（`convexIntersection`）、索引つきの判定（`regionContains`）を使う、などがある（[記録](../analytics/ce-meshless-fmg-20261205.md) の C）。
- 同じ多角形に何度も点の内外判定をする所（`containsRegion` をループで呼ぶ所）は、答えが同一の `regionContains` に替えるだけで大きく縮むことが多い（同 D）。
- 起伏のある町では、地面の高さ（`vectorTerrain` の `heightAt`）が家1軒あたり数十点で引かれる（`buildable` → `floorAt` → `groundRange`）。高さの下の海岸（`coast.ts`）・川（`corridor.ts`）の判定が繰り返しの元になる（同 G）。

### 4.6 既知の失敗の原因（2026-12-05時点）

| エラー | 出どころ | 分かっている原因 |
| --- | --- | --- |
| `bridge-wall`（skeleton、`Invalid vector document`） | `geometry/network.ts` の橋の検査。`townWallPlacement.ts` の壁の試行がすべて失敗した時 | 閉じた市壁がFMGの橋の床と重なる。合流点の町はR6で直した（[ce-meshless-river-bank-walls.md](../plan/ce-meshless-river-bank-walls.md)） |
| `region-budget`（urban） | `geometry/regions.ts` の `regionBoolean`（頂点30,000超）。`landUse.ts` の `reach` から | 川の線が描画枠の外まで続き、円を並べすぎる（2026-12-05に直した。再発したら別の原因） |
| `width-fold`（input） | `geometry/surfaces.ts` の `buildPathSurface`。`siteInput/fmgRoads.ts` の `endRoadsAtShores` から | 枠の端で短く折れて終わる道（2026-12-05に `importedRoad` の `withoutShortEnds` で直した。再発したら別の原因） |
| `fixed-route-disconnected`（input） | `siteInput/fmgBridges.ts` の固定の渡河の接続 | 道・枝道が、橋の取り付け点（`approachA`/`approachB`）を頂点として通らない。道の頂点を落とす修正をした時に起きやすい |
| `bridge-skew` | `bridgeSkewPolicy.ts` | 斜角の上限（AGENTS.md「河川と橋の角度」） |
| `input: short-path`、`site-center-water` | descriptor の検査 | FMG側の入力（[ce-meshless-fmg-20261204.md](../analytics/ce-meshless-fmg-20261204.md)） |

川をまたぐ都市の失敗は、[ce-meshless-river-bank-walls.md](../plan/ce-meshless-river-bank-walls.md) の対象である（利用者の指示、2026-12-05）。

## 5. 市壁のある川沿いの都市の調査（必要な時）

閉じた壁が川を横切っていないか、壁の長さのうち水上の割合を測る。`temp/dbg/survey.ts`（4.1のランナーで動かす。第3引数にburgをカンマ区切りで渡すと、その都市だけ）:

```ts
import "/<repo>/src/test-setup";
import { readCsv } from "/<repo>/src/city-editor/services/analysis/batchCsv";
import { meshlessHandoffRequest } from "/<repo>/src/city-editor/services/analysis/meshlessCityPerformance";
import { generateVectorSkeleton } from "/<repo>/src/city-editor/generators/vector/generation/pipeline";
import { pathIsClosed } from "/<repo>/src/city-editor/generators/vector/geometry/curves";
import { samplePath } from "/<repo>/src/city-editor/generators/vector/geometry/sampling";
import { containsRegion } from "/<repo>/src/city-editor/generators/vector/geometry/regions";
import * as fs from "node:fs";
export async function main([csvPath, out, only]: string[]) {
  const lines: string[] = [];
  for (const row of readCsv(fs.readFileSync(csvPath, "utf8"))) {
    if (only && !only.split(",").includes(row.burg_id)) continue;
    const d = JSON.parse(row.share_json), desc = d.descriptor ?? d;
    if (!desc?.burg?.walls || !(desc.rivers ?? []).length) continue;
    const rec: any = { id: +row.burg_id, name: row.name, group: desc.burg.group, pop: Math.round(desc.burg.population),
      rivers: desc.rivers.map((r: any) => [r.riverId, Math.round(r.widthMeters), r.crossesSite, r.type]) };
    try {
      const { source, task } = meshlessHandoffRequest(row.share_json);
      rec.wall = (task.settings as any).wall;
      const doc = generateVectorSkeleton(source, task.settings, undefined, undefined, { urbanFollows: true }).document;
      const water = (doc.site?.water ?? []).flatMap((w: any) => w.polygons);
      rec.walls = Object.values(doc.paths).filter((p: any) => p.role === "wall").map((p: any) => {
        const pts = samplePath(p).map((q: any) => q.point);
        let len = 0, wet = 0;
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
          len += l; if (containsRegion(water, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) wet += l;
        }
        return { id: p.id, closed: pathIsClosed(p), len: Math.round(len), wet: +(wet / len).toFixed(3) };
      });
    } catch (e: any) { rec.error = e.message; }
    lines.push(JSON.stringify(rec));
  }
  fs.writeFileSync(out, lines.join("\n") + "\n");
}
```

```sh
node temp/dbg/run.mjs $PWD/temp/dbg/survey.ts $D/r0.jsonl.inputs.csv $D/wall-survey-r0.jsonl
```

578都市の地図で45都市、約25秒。`feature:castle:curtain` は城の幕壁なので町の壁から除いて見る。

## 6. 直した後の確認

### 6.1 対象の都市だけ計測し直す

`inputs.csv` を入力にすると、地図の読み込み（descriptor の作成）を省ける。

```sh
npm run ce:perf -- $D/r0.jsonl.inputs.csv $D/r1.jsonl --burg <id,id,...> --warm --warmup 1 --jobs 6
```

出力が変わった都市を、`fingerprint` で比べる。

```sh
python3 - <<'EOF'
import json
D = 'docs/analytics/raw/ce-meshless-YYYYMMDD'
a = {json.loads(l)['burgId']: json.loads(l) for l in open(f'{D}/r0.jsonl')}
for l in open(f'{D}/r1.jsonl'):
    r = json.loads(l); o = a[r['burgId']]
    if r.get('fingerprint') != o.get('fingerprint'):
        q = r.get('quality') or {}
        print(r['burgId'], r['name'], o['status'], '->', r['status'], q.get('unplacedPopulation'), q.get('targetPopulation'), q.get('diagnostics'))
EOF
```

変更の影響が及ぶ都市の集合（例: 市壁のある川沿いの都市すべて）で測り、意図した都市以外の出力が変わらないことを確かめる。全都市の計測し直しは、影響が広いと説明できる時だけにする（AGENTS.md「テストの実行方針」）。

### 6.2 回帰テスト（固定入力）

直した都市の `share_json` を固定入力にし、[fmgRiverSites.test.ts](../../src/city-editor/generators/vector/generation/fmgRiverSites.test.ts) に足す（川・港・市壁の都市）。

```sh
python3 - <<'EOF'
import csv, json
csv.field_size_limit(10**9)
for row in csv.DictReader(open('docs/analytics/raw/ce-meshless-YYYYMMDD/r0.jsonl.inputs.csv')):
    if row['burg_id'] == '<burgId>':
        json.dump(json.loads(row['share_json']), open('src/city-editor/data/fixtures/<name>-<what>-YYYYMMDD.json', 'w'), separators=(',', ':'))
EOF
```

- 固定入力の名前は `<都市名の小文字>-<何の例か>-<日付>.json`。大きさは30〜40 KB程度。
- テストが修正前のコードで失敗することを確かめる: 直したファイルを退避し、`git show HEAD:<file> > <file>` で戻してテストを動かし、退避した版を戻す。
- 実行するテスト: 直したファイルの単体テスト、`fmgRiverSites.test.ts`、壁や川なら `curvedRivers`・`wallShape`・`riverQuays`。`npx biome check <files>` と `npx tsc --noEmit -p tsconfig.json`（約20秒）。

## 7. 記録を書く

`docs/analytics/ce-meshless-fmg-YYYYMMDD.md` に、[ce-meshless-fmg-20261205.md](../analytics/ce-meshless-fmg-20261205.md) と同じ構成で書く。

1. 入力（地図の作り方のコマンド、都市数）と計測のコマンド
2. 結果（成功率、未収容人口、生成時間の中央値・p95・最大）
3. 失敗の表（件数・段階とエラー・都市・原因・扱い）
4. 生成時間（種別ごと、工程の上位）と警告の多い診断
5. 直したことと、前後の計測
6. 改善の対象（記号を付けた表）
7. 全量出力の SHA-256（`shasum -a 256 $D/*`）
8. 次の作業

設計書を直した時は、その設計書の状態欄・計測・次の作業も合わせて直す。新しい設計書を作った時は `docs/plan/CHANGELOG.md` にも書く。
