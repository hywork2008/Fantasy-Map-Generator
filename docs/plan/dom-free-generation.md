# DOM の無い環境での生成（U2 6. の詳しい設計）

## 状態

- 2026-12-06 立案。[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U2 6.（「生成の到達集合の違反の数を数えてから見積もる」）を行い、数えた結果と段の案を書いた。同日 §7 の5つを推奨のとおりに決め（§8）、G1〜G6 を終えた（§9）。**U2 6. 完了**。
- 数字は 2026-12-06 の `feature/options-three-sections`（`7462d24fe`）で数えた。テストのファイルと、廃止予定の `src/city-generator` を除く。

## 1. 目的

U2 6. の完了条件は、Node で「種 → 生成 → `.fmg` に保存 → 時間を進める」が通り、ブラウザで生成した地図とハッシュ（`goldenHash` の区画）が一致することである。今の Node の入口（`npm run sim`、[sim.mts](../../scripts/sim.mts)）は `.fmg` を読んで進めるだけで、地図を作れない。地図を作るのはブラウザ（Playwright を含む）だけである。

本書は、生成の流れのうちブラウザにしか無い部分を数え、それを DOM の無い所へ移す段と、決めることを書く。

## 2. 今の生成の流れ

ブラウザの生成（`generate()`・`regenerateMap()`、[main.ts](../../src/main.ts)）は次の順に進む。

| # | 処理 | 置き場 | DOM・UI |
| --- | --- | --- | --- |
| F1 | 世界の初期値（`options` の既定、`style`、`biomesData`、`nameBases`、`mapHistory`） | `main.ts` のモジュールの読み込み時 | 無し（ただし `main.ts` は UI の層） |
| F2 | 準備: 種（`setSeed`）、キャンバスの大きさ（`applyGraphSize`）、設定の無作為化（`randomizeOptions`・`generateEra`）、範囲（`applyMapScope`）、要望から地図の値を写す約 30 項目、格子（`generateGrid`）、`pack` と時間進行の区画の消去 | `main.ts` の `prepareGenerationStage()`・`writeStoredWorldRequests()`・`setSeed()`、[controllers/options.ts](../../src/controllers/options.ts) | 有り（下の §3.2） |
| F3 | 段の一覧（`GENERATION_STEPS`、64 段） | [generationSteps.ts](../../src/generators/generationSteps.ts) | 無し（§3.1） |
| F4 | 段の確認（止めて見る・戻る） | `main.ts` の `runGeneratePipeline()` | 有り（ブラウザにだけ要る） |
| F5 | 検査とコミット（`world.generate`） | [worldRuntime.ts](../../src/runtime/worldRuntime.ts) | 無し |
| F6 | 描画（`drawLayers` など）、`showStatistics()`（`mapId`・`mapHistory`） | `main.ts` | 有り |
| F7 | `fmg:generate-post-core` を `document` に出し、地図ができた後の処理（`economy.initialization` など）を順に回す | [mapReadyTaskCoordinator.ts](../../src/runtime/mapReadyTaskCoordinator.ts) | 有り（進み具合の表示、`nextPaint`） |
| F8 | `fmg:map-ready-tasks-completed` の受け手: 入植地の土地利用（`initializeSettlementLandUse`）、自給の容量（`refreshEstimatedSubsistenceCapacity`）、経済の決済の期の始め直し（`restartSettlementPeriod`） | `main.ts`、[economy/index.tsx](../../src/extensions/economy/index.tsx) | 受け手が UI の層にある |

Node の入口（[SimulationHost](../../src/simulation/host.ts)）には、F7 に当たる `prepare({ all: true })`（「地図を生成した後と同じ」）が既にある。ただし `fmg:generate-post-core` を出さず、F8 の受け手は `document` にしか付いていないので Node では動かない。

## 3. 数えた結果

### 3.1 静的な到達集合（`lint:sim-boundary`）

`lint:sim-boundary` の入口に `src/generators/generationSteps.ts` を足して数えた（一時的な写しで実行し、許可リストは変えていない）。

- 到達するモジュールは 948 → 986（+38）。
- 禁じたモジュール: `src/context/viewContext.ts` の 1 件。今の時間進行も `military-generator.ts` から届いており、許可リストに載っている。生成器は `viewContext` を引数で受け取って `Names.getCultureShort()` などへ渡すだけで、中身を読まない（`this.viewContext` を使う 10 か所は全部渡すだけ）。
- 禁じたパッケージ: 0。
- ブラウザの大域の名前: `**`（`powOperator`）が 8 ファイル・31 か所（`heightmap-generator.ts` 17、`cultures-generator.ts` 4、`pack-generator.ts` 3、`isletHeightmap.ts` 2、`settlementFoundation.ts` 2、`precipitation-generator.ts`・`precipitationModel.ts`・`temperature-generator.ts` 各 1）。`window` 1 か所（`coastalHabitatAssignment.ts` の、`window` という名前のローカル変数で、誤検出）。`document`・`localStorage`・`navigator` は、時間進行で許可済みの `utils` の 3 ファイルだけ。

U8 と U2 1.〜5. で生成器から DOM と描画を外したので、段の一覧そのものはほぼ境界の内側にある。

### 3.2 準備（F2）の DOM・UI への依存

| 処理 | 依存 | 扱い |
| --- | --- | --- |
| `setSeed()` | URL の `?seed`・`from=MFCG`、`#optionsSeed` の入力欄 | URL と入力欄はブラウザの側。種を決めて `Math.random` と `initRng` を入れる所は共通にする |
| `applyGraphSize()` | 要望に大きさが無い時の `window.innerWidth`・`innerHeight`、`resizeGraphRects()`（SVG の矩形） | 大きさを引数で受け取る。矩形の更新はブラウザの側 |
| `randomizeOptions()`・`generateEra()`・`changeCultureSet()` | URL の `?options=default`、鍵（`locked`）と保存した値（`stored`）。鍵と保存した値は設定の入口（`simulationSettings`）を通るので Node にもある | URL の判定を引数にして、共通の所へ移す。乱数の消費の順は変えない |
| `applyMapScope()` | `resizeGraphRects()` | `applyGraphSize()` と同じ |
| 要望から地図の値を写す約 30 項目、`writeStoredWorldRequests()` | 無し（要望の入れ物と設定の入口） | そのまま共通の所へ移す |
| `generateGrid()`、`pack` と時間進行の区画の消去、`beginInitialLandUse()` | 無し | 同上 |
| `invokeActiveZooming()`・`undraw()`・`resetRulers()`・デバッグのスナップショットの消去 | 描画と UI | ブラウザの側に残す。ただし `undraw()` の中の `worldContext.notes = []` は地図のデータなので共通の所へ移す |

### 3.3 Node で実際に回した結果

一時的なスクリプト（`temp/probeNodeGeneration.mts`、Git 管理外）で、F1・F2 を手で書き（種 42、1920×1080、10K 点、`continents`、`european`、Standard）、F3 の 64 段を `world.generate` の中で回し、`fmg:generate-post-core` を `simEvents` に出してから `host.prepare({ all: true })`、`.fmg` に保存、30 日進めた。拡張は組み込みの 4 つ（`BUILTIN_SIMULATION_EXTENSION_IDS`）。

- **最後まで通った。** DOM が無いことによる失敗は 1 つも無かった。段の一覧 約 5 秒、地図ができた後の処理 36〜40 秒、30 日 約 10 秒。
- 同じ条件で 2 回回すと、`goldenHash` の 65 区画のうち違ったのは `world.mapId`（時刻）と `simulation.extensions.characters`（入力の文書の SHA-256 に `mapId` を含む。U2 1.〜5. の結果と同じ）だけだった。Node の中では同じ種から同じ地図になる。
- 港の水辺の検査が「84 の港で失敗」と出た。ブラウザでも出るかは比べていない（§6 G6 で比べる）。
- ブラウザで同じ地図を作って比べることは、まだしていない。

### 3.4 ブラウザと Node が違う結果になりうる所

1. **`**` の結果がエンジンで違いうる。** ブラウザの起動時に `installDeterministicMath()` が `Math.pow` などを決まった実装（`@stdlib`）に替えるが、`**` は替えられない。乱数の入力で `a ** b` と `pow(a, b)` を 100 万回比べると、約 9.6% で最後の桁が違った。Node と Chromium はどちらも V8 なので今は同じ値になるはずだが、V8 の版や別のブラウザでは保証が無い。時間進行の側は既に `**` を禁じている（[simulation-core-separation.md](simulation-core-separation.md) §21）。
2. **描画が生成の乱数を使う。** 起伏のアイコン（[draw-relief-icons.ts](../../src/renderers/draw-relief-icons.ts)）は `Math.random` と `rand()` を使う。ブラウザでは F5 のコミットの後、F7 の前に描くので、地図ができた後の処理（経済・人物・貴族など。拡張の中で `Math.random` を使う所は 70）が受け取る乱数の列が、描いたかどうかで変わりうる。Node は描かない。海面の層は U2 3. で同じ理由から別の乱数（`Alea(seed + ":oceanLayers")`）に替えた。経済の市場と商品の生成は自分で `Math.random = Alea(seed)` を入れ直すので、影響を受けない部分もある。
3. **F8 の受け手が UI の層にある。** 土地利用・自給の容量・経済の決済の期の始め直しは保存される値を変えるが、`document` の受け手なので Node では走らない。
4. **`fmg:generate-post-core` を Node が出さない。** 人物の種族の一覧（`materializeLiveAllowedRaceKeys`）と海軍の技術の補正（`navalTechBonus.ts`）が `simEvents` で受けている。
5. **`mapId`・`mapHistory` を `showStatistics()` が書く。** どちらも時刻から来るので、比べる時に除く（U10 の結果と同じ）。
6. **PNG の高さの地図。** U8 のとおり、画像の読み取りを入れていない Node では失敗する。

## 4. 案

### 4.1 置き場

- **準備**: F2 のうち DOM・UI に頼らない物を `src/generators/generationPrepare.ts`（新設）の `prepareGeneration(request, environment)` に移す。`environment` はブラウザにしか無い入力（キャンバスの大きさの既定、URL の `?seed`・`?options=default`）を値で渡す。`main.ts` の `prepareGenerationStage()` は、ブラウザの入力を読んで `prepareGeneration()` を呼び、前後で描画と UI の後始末をするだけにする。乱数の消費の順（`setSeed` → `randomizeOptions` → `generateGrid` の中の `Alea(seed)`）は変えない。
- **世界の初期値**: F1 を `createInitialWorldValues()`（同じファイル）にし、`main.ts` と Node が同じ物を使う。
- **生成の実行**: `SimulationHost` に `generate(request)` を足す。中身は `world.generate`（ハンドラは準備と段の一覧を回す共通の関数）→ `fmg:generate-post-core` → 地図ができた後の処理 → `fmg:map-ready-tasks-completed`。ブラウザは今のハンドラ（段の確認つき）と進み具合を表示する調整役（`mapReadyTaskCoordinator`）を使い続け、同じ順で同じ物を呼ぶ。
- **F8 の受け手**: 土地利用・自給の容量は時間進行の側の `simEvents` の受け手（または地図ができた後の処理の最後の段）へ移す。経済の `restartSettlementPeriod()` は経済の時間進行の入口（`simulation.ts`）へ移す。`main.ts` と `economy/index.tsx` には描画と画面の更新だけを残す。
- **`mapId`・`mapHistory`**: 書く所を準備と生成の実行の側へ移し、`showStatistics()` は記録の表示とイベントだけにする。

### 4.2 境界の検査

`lint:sim-boundary` の入口に `generationSteps.ts` と `generationPrepare.ts` を足す。今の違反（§3.1）は、§7 の 1. の決め方に従って直すか許可リストに載せる。`coastalHabitatAssignment.ts` の変数名は直す。

### 4.3 Node の入口

`npm run sim` に `--generate` を足す。

```sh
npm run sim -- --generate --seed 42 --settings settings.json [--days N] --out world.fmg [--hash]
```

`--settings` は今と同じ形（設定の名前 → 値）で、生成の要望（`template`・`points`・`culturesSet`・`mapWidth`・`mapHeight` など）と鍵を渡す。鍵の無い設定は、ブラウザと同じく無作為に決まる。

## 5. シミュレーションへの影響

- 段の一覧と乱数の消費の順は変えない。§4.1 の移動だけなら、ブラウザで同じ種から作る地図は変わらない（U2 1.〜5. と同じ確かめ方で確かめる）。
- 変わるのは §7 の 1.（`**`）と 2.（描画の乱数）を変えると決めた時だけで、その時は新しく作る地図だけが変わる。保存した地図の読み込みと時間進行は変わらない（golden のハッシュで確かめる）。
- F8 の受け手を移すと、ブラウザで走る順番（描画の後・経済の画面の受け手の前後）が変わりうる。保存される値が変わらないことを、生成した `.fmg` の比較で確かめる。

## 6. 段

| 段 | 内容 | 確かめ方 |
| --- | --- | --- |
| G1 | `lint:sim-boundary` の入口に段の一覧を足す。`coastalHabitatAssignment.ts` の変数名を直す。`**` は §7 の 1. に従う | `npm run lint` |
| G2 | 世界の初期値と準備を `generationPrepare.ts` へ移し、入口に足す | ブラウザで、移す前後の同じ種の地図の `goldenHash` の区画（時刻から来る物を除く）が一致 |
| G3 | F8 の受け手、`mapId`・`mapHistory`、`notes` の消去を共通の所へ移す。`SimulationHost.generate()` を足す | 同上。拡張の区画を含めて比べる |
| G4 | 描画が生成の乱数を使わないようにする（§7 の 2.） | 同上（変えると決めた時は、変わる区画を記録する） |
| G5 | `npm run sim -- --generate` | Node で生成 → 保存 → 365 日進める |
| G6 | ブラウザと Node の比較。§7 の 5. の場合ごとに、同じ種・同じ設定・同じキャンバスの大きさで作った `.fmg` の区画を比べ、違いを直す | 完了条件 |

規模の見積もり: G1・G5 は小、G2・G3 は中、G4 は小（決め方による）、G6 は違いの数による。§3.3 のとおり Node で DOM に当たる所が無かったので、U2 6. の見積もり「大」は「中」に下げてよい。

## 7. 決めること

2026-12-06 に5つとも推奨のとおりに決めた（§8）。

1. **生成器の `**`（31 か所）。**
   - 案 A（推奨）: 決まった実装の `pow()` に替える。どのエンジンでも同じ地図になる。代わりに、同じ種から作る地図が今のコードと変わる（§3.4 の 1. のとおり約 1 割の計算で最後の桁が違い、それが積み重なる）。保存した地図には影響しない。
   - 案 B: 許可リストに載せる。今の地図は変わらない。Node と Chromium の一致は V8 の版が揃っている間だけ保証される。
2. **描画が使う生成の乱数（起伏のアイコン）。**
   - 案 A（推奨）: 海面の層と同じく、地図の種から作る別の乱数にする。ブラウザで描いたかどうかで地図ができた後の処理の結果が変わらなくなる。新しく作る地図の起伏のアイコンの並びと、拡張の初期の値の一部が今と変わりうる。同じ地図を描き直した時のアイコンは毎回同じになる。
   - 案 B: 地図ができた後の処理の前に、ブラウザと Node の両方で `Math.random` を地図の種から入れ直す。描画は今のまま毎回変わる。
3. **Node のキャンバスの大きさの既定。** ブラウザは要望に大きさが無い時に画面の大きさを使う。
   - 案 A（推奨）: Node では `mapWidth`・`mapHeight` が無い時に 1920×1080 を使い、使った値を表示する。
   - 案 B: Node では必須にし、無ければ失敗する。
4. **Node での PNG の高さの地図。**
   - 案 A（推奨）: 範囲の外とし、Node では分かりやすい誤りで止める（今のとおり）。テンプレート・地球の地域・小島は使える。
   - 案 B: PNG を読むパッケージを足して Node でも読む。
5. **完了条件の比べ方。**
   - 案（推奨）: 場合は U2 1.〜5. の 4 つのうち PNG を除く 3 つ（州のスコープの種 42、世界の種 7、Frontier の入植の種 5）。拡張は組み込みの 4 つを有効。比べる区画から、時刻から来る `world.mapId`・`world.mapHistory`・`world.pack.bankRoutes` の処理時間・人物の `inputHash` を除く。0 日のほか、30 日・365 日進めた後も比べる。

## 8. 決めたこと（2026-12-06）

§7 の5つを、全部推奨のとおりに決めた。

1. 生成器の `**` は、決まった実装の `pow()`（`@/simulation/deterministicMath`）に替える。2 乗は `x * x` にする。
2. 起伏のアイコンは、地図の種から作る別の乱数（`Alea(seed + ":reliefIcons")`）で描く。
3. Node では、`mapWidth`・`mapHeight` が無い時に 1920×1080 を使い、使った値を表示する。
4. Node での PNG の高さの地図は範囲の外とする。
5. 完了条件は §7 の 5. の案のとおりに比べる。

## 9. 段の結果（2026-12-06）

### G1 境界の検査と `**`

- [lint-sim-boundary.ts](../../scripts/lint-sim-boundary.ts) の入口に `generationPrepare.ts` と `generationSteps.ts` を足した（`GENERATION_ENTRIES`）。到達するモジュールは 989。許可リストは変えていない。
- 8 ファイルの `**` を `pow()` か `x * x` に替えた。`coastalHabitatAssignment.ts` のローカル変数 `window` は `localWindow` に改名した。
- 3 つの場合をブラウザで替える前後に作って比べると、地図は変わらなかった（時刻から来る区画を除く）。この乱数の入力の範囲では、`**` と `pow()` の答えが同じだった。

### G2 準備と世界の初期値

- [generationPrepare.ts](../../src/generators/generationPrepare.ts)（新設）に次を移した。
  - `createInitialWorldValues()`: F1。
  - `prepareGeneration(request, environment)`: F2 のうち DOM・UI に頼らない物。種、キャンバスの大きさ（`applyCanvasSize`）、設定の無作為化（`randomizeGenerationRequest`）、範囲（`applyGenerationMapScope`）、要望から地図の値を写すこと、格子、`pack` と時間進行の区画の消去、`notes` の消去。
  - `applyCultureSetDefaults()`: 前の `changeCultureSet()` の中身。
  - `writeStoredWorldRequests()`。
  - `runWorldGeneration(request, environment)`: Node の `world.generate` のハンドラが回す、準備と段の一覧の全部。
- `environment` は、ブラウザにしか無い入力を値で受け取る。
  - `defaultCanvasSize`: ブラウザは画面の大きさ、Node は `HEADLESS_CANVAS_SIZE`（1920×1080）。
  - `randomizeLocked`: URL の `?options=default`。
- URL の `?seed` と `from=MFCG` の読み取り（`browserSeed()`）、`#optionsSeed` の入力欄、`resizeGraphRects()`、`undraw()`、`resetRulers()` は `main.ts` に残した。
- 保存した設定から始めの値を導く所（設定の型の正規化、入植の型の推奨の人口の飽和と入植地の割合）を `deriveRestoredOptionValues()`（[restoredOptionValues.ts](../../src/state/restoredOptionValues.ts)、新設）にした。ブラウザの `applyStoredOptions()` と Node の `seedOptionsFromSettings()` が同じ物を使う。前は Node が入植の型の推奨の値を導かず、Frontier の場合で人口の飽和がブラウザ 30・Node 60 と違っていた。

### G3 生成の後のデータの仕事と `SimulationHost.generate()`

- `fmg:map-ready-tasks-completed` の受け手のうち、地図のデータを変える物を時間進行の側へ移した。
  - 土地利用と自給の容量: [generatedWorld.ts](../../src/simulation/generatedWorld.ts)（新設）が `simEvents` で受ける。
  - 経済の決済の期の始め直し（`restartSettlementPeriod()`）: 経済の `simulation.ts` の `register` の中で受ける。
  - `main.ts` の受け手は描画（`drawLayers`）だけになった。
- `mapId`・`mapHistory` は `recordGeneratedMap()`（`generatedWorld.ts`）が書く。ブラウザは `showStatistics()` から、Node は `SimulationHost.generate()` から呼ぶ。
- `SimulationHost.generate(request)` を足した。次の順に進む。
  1. `world.generate`
  2. `recordGeneratedMap()`
  3. `simEvents` に `fmg:generate-post-core` を出す
  4. `prepare({ all: true })`
- Node の `world.generate` のハンドラは `installNodeGeneration()`（[node.ts](../../src/simulation/adapters/node.ts)）が1プロセスに1度だけ登録する。

### G4 起伏のアイコンの乱数

[draw-relief-icons.ts](../../src/renderers/draw-relief-icons.ts) は、描く間だけ `Math.random` を `Alea(seed + ":reliefIcons")` に替え、終わったら元に戻す。地図ができた後の処理が受け取る乱数の列は、描いたかどうかで変わらなくなった。同じ地図を描き直すと、アイコンは毎回同じになる。

### G5 Node の入口

```sh
npm run sim -- --generate [--seed S] [--settings settings.json] [--days N] [--out world.fmg] [--hash]
```

- 種を省くと新しい種を作り、ログに出す（`generated seed …`）。
- `--settings` に `mapWidth`・`mapHeight` が無い時は、使ったキャンバスの大きさをログに出す。
- `--generate` の時は地図ができた後の処理を生成の中で回すので、読み込みの時の `host.prepare()` は呼ばない。

### G6 ブラウザと Node の比較

ブラウザは `npm run fmg:small`、Node は `npm run sim -- --generate` で作った。設定は同じにした（組み込みの拡張 4 つ、`temp/` の設定の JSON、Git 管理外）。

**0 日。** 3 つの場合とも、`goldenHash` の 68 区画のうち違ったのは次の 4 つだけだった。

- `world.mapId`・`world.mapHistory`: 時刻から来る。
- `world.pack.bankRoutes`: 処理時間（ms）を含む。
- `simulation.extensions.characters`: 中で違ったのは `referenceGeneration.inputHash` と `roster.referenceProfile.inputHash` の 2 つだけ。

同じブラウザで 2 回作った時に違う区画と同じだった。

**30 日・365 日。** ブラウザで作った `.fmg` と Node で作った `.fmg` を、それぞれ `npm run sim -- <map> --days 30` で進めて保存した。そこから `--days 335` でさらに進めた。進めた後の区画を比べた。

3 つの場合とも、30 日・365 日の両方で、違ったのは 0 日と同じ 4 区画だけだった。人物の区画の中も `inputHash` の 2 つだけだった。

一致させるまでに見つけて直した違いは、次の 4 つ。

1. **入植の型の推奨の値。** G2 の `deriveRestoredOptionValues()` のとおり。`Burgs.shiftAsync` からの違いは、これが原因だった。
2. **画面の読み取りが状態を変えていた。** ブラウザの次の 2 つが、地図ができた後の処理より先に状態を変えていた。
   - 経済の報告（`settlementReport.ts` の `readOpening`）が、お金の残高の読み取り（`readMoneyBalances()`）を通して人物を同期させていた（`operationalCharacters`）。
   - 人物のダイアログ（React）が、経済の準備より先に空の個人の現金の台帳を作っていた。

   直し方は次のとおり。
   - 見るだけの読み取りは同期させない。`readMoneyBalances({ observe: true })` と `peekSimulationCharacters()` を使う。
   - 人物がまだいない時は、`synchronizePersonalCash()` が何もしない。
3. **乱数で答える比較関数の `sort`。** [exportStaging.ts](../../src/extensions/economy/generators/exportStaging.ts) の `seedInheritedExportWarehouseIfNeeded()` は、行き先と商品を `sort(() => Math.random() - 0.5)` で混ぜていた。
   - 並びの結果が、エンジンの `sort` の実装で変わる。Chromium と Node の参照の人物の生成（worker）で、ここから乱数の列がずれた。
   - Fisher-Yates の混ぜ方（d3 の `shuffler`）に替えた。どこでも同じ数を引く。
   - 他に同じ書き方は無かった（`src` の grep）。
4. **ブラウザの起動の順。** ブラウザは `installDeterministicMath()` より先に生成が始まりうる（`initMain` を待たずに `createSimulationHost`）。今の 3 つの場合では結果に表れなかったので、記録だけにした。

### シミュレーションへの影響

保存した地図の読み込みと時間進行は、次の 1 つを除いて変わらない。

- 3. の `sort` の置き換えで、新しく作る地図の商人の倉庫の初期の在庫が変わる。それに続く経済と人物の初期の値も変わる。

ブラウザで同じ種から作る地図は、それ以外は変わらない（G1〜G3 は比較で確かめた）。G4 では、起伏のアイコンの並びと、描いた後の処理が受け取る乱数が変わる。

`npm run test:sim-golden` は day-0・day-30・day-365 とも golden と一致した。読み込む地図は倉庫の初期の在庫を作り終えているので、3. の影響を受けない。

Node の生成で「84 の港で水辺の検査が失敗」と出る件は、ブラウザでも同じ地図なので同じく出る（0 日の区画が一致）。この件は本書の範囲の外とする。
