# CE meshless 砦（`fort`）地図生成プロセス

> `vectorCityRequest()` / `dispatchVectorGeneration()` を起点とする、現在の CE meshless `fort`（`settlementGroup === "fort"`）の地形・道路・城郭・軍営生成および 3D 標高評価の流れ。
> 最終確認: 2026-12-17（`editorCity.ts`, `editorInput.ts`, `input.ts`, `syntheticCrossings.ts`, `strongholdBlueprint.ts`, `strongholdRelief.ts`, `rockMass.ts`, `relief.ts`, `reliefRoutes.ts`, `terrain.ts`, `dispatch.ts`, `pipeline.ts`, `castle.ts`, `castleTierPlan.ts`, `fortApproach.ts`, `compound/pipeline.ts`, `compound/fortCompound.ts`, `compound/siting.ts`, `landUse.ts`, `mapCrop.ts`, `renderData.ts`）
>
> 本書は、実例データ（`temp/001.debug/1216/ce-vector-20261217-032059.json`）で発生した地形・道路・城配置の破綻が**どの工程のどの処理によって引き起こされたか**を追跡し、生成方法の再検討を行うための現行仕様整理である。

---

## 1. 全体フロー（通し番号 1〜12）

CE meshless の `fort` 生成は、大きく **(A) 入力・地形・街道の準備**（`vectorCityRequest` / `editorInput.ts`）、**(B) スケルトン・城郭・登城路の生成**（`generateVectorSkeleton`）、**(C) 城外軍営・最終整形**（`generateVectorCompound`）、**(D) 3D 描画時の標高評価**（`vectorRenderData` / `vectorTerrain`）の 4 段階で構成される。

```text
vectorCityRequest(editorInput, choices)                         [editorCity.ts]
  └─ buildVectorEditorInput(editorInput)                        [editorInput.ts]
       ├─ [1]  設定正規化・fort判定・城郭目標面積の算出          [editorInput.ts, castleChoice.ts]
       ├─ [2]  初期敷地・河川・外部街道の合成                    [editorInput.ts, input.ts, syntheticCrossings.ts]
       └─ applyRelief(doc)                                      [editorInput.ts]
            ├─ [3]  要害設計図（StrongholdBlueprint）の決定      [strongholdBlueprint.ts]
            ├─ [4]  二層格子（軟質山塊）＋岩体（rock-mass）生成  [strongholdRelief.ts, relief.ts]
            └─ [5]  site.center移動・初期ドメイン縮小・山麓街道迂回・孤立道路整理
                                                                [editorInput.ts, reliefRoutes.ts]

  ※ [5]〜[12] の各所で地盤高を参照するたびに [6] の評価関数が走る:
       [6]  vectorTerrain(doc) / vectorGroundNow(doc)           [terrain.ts]
              └─ lattice + noise → max(rock-mass) → earthworks → ★riverCorridor（川谷の削り込み）

dispatchVectorGeneration(source, { kind: "city", ... })         [dispatch.ts]
  ├─ generateVectorSkeleton(source, settings)                   [pipeline.ts]
  │    ├─ [7]  城郭敷地の予約・段状の城（CastleTier）の計画      [castle.ts, castleTierPlan.ts]
  │    ├─ [8]  山麓ハブへの道路骨格（auto-road）接続             [pipeline.ts, routes.ts]
  │    └─ [9]  城郭建設・登城路探索・城門アプローチ・路盤土工     [castle.ts, fortApproach.ts]
  │         ├─ buildVectorFeature(castle) ＋ strongholdAscentRoute()
  │         ├─ layVectorCastleWorks()
  │         │    ├─ rampCastleGateTier() / raiseCastlePlatform()
  │         │    ├─ gradeCastleApproach() → road-grade 土工
  │         │    └─ approach-platform / approach-ditch 土工
  │         └─ raiseVectorForest()
  │
  └─ generateVectorCompound(skeleton, urbanSettings)            [compound/pipeline.ts]
       ├─ [10] 城外軍営・支援小屋の配置と site.domain 最終縮小   [fortCompound.ts, siting.ts]
       └─ [11] 土地利用（landUse）生成・マップ範囲切り抜き       [landUse.ts, mapCrop.ts]

vectorRenderData(doc)                                           [renderData.ts]
  └─ [12] 3D 地形メッシュ・道路・建物・城郭アセンブリの標高評価   [renderData.ts, terrain.ts]
```

---

## 2. ステップ別詳細（番号 1〜12）

### [1] 設定正規化・`fort` 判定・城郭規模の算出

- **場所**: `src/city-editor/generators/vector/generation/editorInput.ts`, `castleChoice.ts`
- **処理内容**:
  - `vectorWallChoice`・`vectorFortChoice` で `settlementGroup === "fort"` を確定する。
  - `garrison`（守備兵数）から城郭の目標面積 `fortPrecinctM2`（`fortTargetPrecinctArea`）と `castleRadiusMeters`、`multiWard` の有無を算出する。
  - `frame.townExtentMeters`（既定 `1200 m` 等）と広域生成範囲 `rangeExtentMeters`（`generationSpan`）を決める。

### [2] 初期敷地・河川・外部街道の合成

- **場所**: `src/city-editor/generators/vector/generation/editorInput.ts`, `input.ts`, `syntheticCrossings.ts`
- **処理内容**:
  - 河川・海岸なし（`native === true`）なら `syntheticVectorInput`、河川・海岸ありなら `synthSite` → `vectorInputFromDescriptor` → `bridgeSyntheticCrossings`（または `plainSite` で `input-river` を生成）を実行する。
  - **重要**: この時点ではまだ地形（標高）は存在せず、河川 `input-river` は**地形とは無関係に地図中央付近を通過する流路として先に固定**される。

### [3] 要害設計図（`StrongholdBlueprint`）の決定

- **場所**: `src/city-editor/generators/vector/terrain/strongholdBlueprint.ts`（`buildStrongholdBlueprint`）
- **処理内容**:
  - `reliefClass`（`hill` / `upland` / `mountain`）と `archetype`（`river-bend`, `spur-fort` 等）から目標比高 `summitRise`（`mountain` は `150〜320 m`）と崖高 `cliffMeters` を決定する。
  - 城の山頂位置 `castlePoint` を原点 `[0, 0]` 起点で探索する。水域・河川中心線からの離隔は `reach + WATER_CLEARANCE_METERS`（`reach` ≈ `50〜60 m`、`WATER_CLEARANCE_METERS = 6 m`）のみを見る。
  - 16 方位から登り口方位 `accessBearing` と山麓ハブ `foothillHub`（`blueprint.hub`、城から `280〜500 m`）を選定する。
  - 岩体の頂部輪郭 `brow`（40 頂点）、各辺の崖・斜面指定 `faces`、および以下の 2 つのテラス `terraces` を設計する:
    1. `lower-ward`（`multiWard` 時）: `brow` 外縁のすぐ先に置く下段テラス（`summitRise - 15 m`、崖 `cliff` 付き）。
    2. ~~`gate-plateau`~~: 2026-12-17 の N2 で廃止（[再設計書](./plan/ce-meshless-fort-site-and-terrain-redesign.md) §9.6）。以前は `accessBearing` 方向の `foothillHub` の約 55 m 手前に 44 m × 38 m の長方形テラスを置いていた。頂から城門までの落差（`gateDrop`）は最下段の城門の位置の見積もりにだけ使う。
- **注意点**:
  - 河川との離隔チェックは **`brow` の半径（約 60 m）** しか見ておらず、**岩山の裾野（崖＋タラス `115〜250 m`＋軟質山塊 `300 m` 以上）が河川の上に被さることは考慮していない**。
  - N2 の前に保存した地図では、`gate-plateau` が `rock-mass` の独立した水平長方形テラスとして `foothillHub` 付近の平地に残っている。

### [4] 二層格子（軟質山塊）と岩体（`rock-mass`）の地形構築

- **場所**: `src/city-editor/generators/vector/terrain/strongholdRelief.ts`（`buildStrongholdRelief`）, `relief.ts`
- **処理内容**:
  - `massifOps` で `castlePoint` 中心の軟質山塊（`hill`）、`accessBearing` 方向の尾根（`range`）、背面・対岸の山脈（`range`）、河川の谷（`trough`、`depthMeters = 12 m`, `widthMeters = 80 m`）を合成し、水食・熱侵食を掛けて 2 枚の格子（広域 `33×33`・細密 `65×65`）を焼く。
  - `hubMeters = ground(blueprint.hub)` を基準に `summitMeters = hubMeters + blueprint.summitRise` を決め、設計図の `brow`・`terraces`・`faces`・`accessBearing` を `VectorReliefRockMassPart`（`kind: "rock-mass"`）として `relief.parts` の末尾に追加する。
  - **注意点**: `rock-mass` は軟質山塊（格子）の上に **`max()`** で合成されるため、`massifOps` で川に沿って掘った `12 m` の `trough` の上からでも、`rock-mass` の崖とタラスが覆い被さる。

### [5] `site.center` 移動・初期ドメイン縮小・山麓街道の迂回再配線

- **場所**: `src/city-editor/generators/vector/generation/editorInput.ts`, `reliefRoutes.ts`（`rerouteApproachesOnRelief`）
- **処理内容**:
  - `doc.site.center` を `foothillHub` へ移し、`doc.site.domain` を「城郭領域＋登城回廊＋山麓ハブ」の最小連結ポリゴンへ置き換える。
  - `rerouteApproachesOnRelief` で外部街道（`input-road` / `fmg-road`）を `castlePoint` 周囲の `avoidZone` を避けて `foothillHub` へ迂回接続し、接続不能な対岸・スタブ道路を除去する。

### [6] `vectorTerrain`（`buildTerrain`）による最終地盤高の評価（★重要）

- **場所**: `src/city-editor/generators/vector/terrain.ts`（`buildTerrain`）, `relief.ts`（`reliefHeightFunction`）, `terrainModel.ts`
- **処理内容**:
  - 生成中（[5]・[7]・[9]・[10]）および 3D 描画時（[12]）に地盤高 `heightAt(p)` を参照するたび、以下の順序で標高が計算される:
    1. `reliefAt(p)`（`relief.ts`）:
       - `lattice` + `noise` を加算
       - `rock-mass`（`brow`・`terraces`・`faces`）を `max` で合成
       - `earthworks`（`platform` → `mound` → `road-grade` → `ditch`）を適用
    2. `standingWater`（海・湖がある場合）: 海岸整形
    3. **`rivers`（`riverCorridor`、`terrain.ts` L226-280）**:
       - `doc.paths` の全河川パスに沿って `natural[i] = baseAt(sample.point) - 2` をサンプリングする。
       - 河川が上流から下流へ必ず単調降下するように `bed = descend(natural)` を計算する。
       - 最大の切り込み深さ `deepest = max(natural[i] - bed[i])` を算出し、谷の法面幅を **`bank.runMeters = Math.min(rangeExtent / 2, Math.max(3, deepest * 6))`**（1:6 の緩斜面）として `TerrainRiverCorridor` を生成する。
       - `evaluateTerrainFeatures` が `reliefAt(p)` の結果に対して、この `riverCorridor` の **1:6 谷斜面を上から適用（削り込み）** する。
- **構造的な落とし穴**:
  - [4] の `rock-mass` の裾野が河川流路に少しでも掛かると、川の上で `baseAt` が 100〜200 m 跳ね上がり、`descend` によって `deepest` が 100 m 超になる。
  - すると `bank.runMeters = deepest * 6` が **600〜900 m 以上** になり、**川の両岸 600〜900 m の範囲にある `rock-mass`（城の山頂 305 m）や `earthworks` ごと巨大な 1:6 すり鉢で削り落としてしまう**。

### [7] 城郭敷地の予約と段状の城（`CastleTier`）の計画

- **場所**: `src/city-editor/generators/vector/generation/pipeline.ts`, `castle.ts`（`reserveVectorCastle`, `steppedFortSites`）, `castleTierPlan.ts`
- **処理内容**:
  - `rock.brow` の中心 `castlePoint` を最優先候補として城郭敷地 `CASTLE_SITE_ID` を予約する。
  - `steppedFortSites` が `court.heightAt`（=[6] の評価値！）を用いて段状の城（`CastleTier`）の生成を試みる。
  - もし [6] の川谷削り込みで山頂が本来の `305 m` から `50 m` の平坦／逆勾配すり鉢に変わっていると、段状の城の計画に失敗または単段（平城）へフォールバックし、城は **XY 座標は `brow` の上にあるのに標高は川谷の底（約 50 m）** に予約される。

### [8] 山麓ハブへの道路骨格（`auto-road`）接続

- **場所**: `src/city-editor/generators/vector/generation/pipeline.ts`（`skeletonRoutes`）, `routes.ts`
- **処理内容**:
  - `doc.site.center`（`foothillHub`）と、[5] で `foothillHub` 手前まで来た外部街道の端点を短い `auto-road` で接続し、道路グラフを再構築する。

### [9] 城郭建設・登城路探索・城門アプローチ・路盤土工

- **場所**: `src/city-editor/generators/vector/generation/castle.ts`（`raiseVectorCastle`, `strongholdAscentRoute`, `layVectorCastleWorks`, `gradeCastleApproach`）, `fortApproach.ts`
- **処理内容**:
  1. `strongholdAscentRoute`: 城門から直進 `leg`（`desiredStraight`）だけ出た点 `out` を起点に、`vectorGroundNow(doc)`（=[6] の川谷適用後地盤！）の上で `gradedRoute`（勾配上限 `10% → 18% → 35% → 55%`）により山麓街道へ繋ぐ登城路 `feature:castle:approach` を探索する。
  2. `layVectorCastleWorks`:
     - 段状の城でない場合、`raiseCastlePlatform`（必要時）または `rampCastleGateTier` を実行する。
     - `gradeCastleApproach`: 確定した `feature:castle:approach` に沿って `road-grade` 土工を付与する。
     - `fortApproach`: 城門アプローチ方式（`crag-viaduct` 等）を評価し、城門前の平場 `feature:castle:approach-platform`（`levelMeters`: 城門標高、`edge: "slope"`, `runMeters: 14 m`）等を `relief.earthworks` に追加する。アプローチ構造物（橋・堀等）が条件を満たさない場合はフォールバック（`castle-approach-fallback`, `resolvedApproach: "none"`）となるが、城門前の `approach-platform` は残る。

### [10] 城外軍営・支援小屋の配置と `site.domain` 最終縮小

- **場所**: `src/city-editor/generators/vector/compound/pipeline.ts`, `fortCompound.ts`, `siting.ts`
- **処理内容**:
  - 城内収容人数を超えた守備兵がいる場合、城門や街道沿いに兵舎・テント（`urban:compound:camp:*`）を配置する。
  - 配置完了後、`fortCompactDomain` で `site.domain` と `urban.domain` を「城郭＋配置済み軍営＋山麓ハブ最小平場」に縮小し、`generation.blocks = []` とする。

### [11] 土地利用・森林生成とマップ切り抜き

- **場所**: `src/city-editor/generators/vector/generation/landUse.ts`, `forest.ts`, `mapCrop.ts`
- **処理内容**:
  - `fort` 用の土地利用（農地・牧草地抑止）と森林を配置し、`cropVectorCityToMap` で生成範囲 `rangeExtentMeters` から表示マップ範囲 `mapExtentMeters` へ切り抜く。

### [12] 3D 描画用メッシュ・道路・建物の標高評価

- **場所**: `src/city-editor/renderers/vector/renderData.ts`, `terrain.ts`
- **処理内容**:
  - 地形メッシュ各頂点、道路リボン、建物、城郭アセンブリ（`vectorCastleAssembly`）の標高を [6] の `vectorTerrain(doc).heightAt` で評価して 3D シーンを構築する。

---

## 3. 標高評価の重ね合わせ順（`vectorTerrain` の構造）

`docs` 上で最も誤解しやすい点は、**地形パーツの生成順（[2]→[4]→[9]）と、最終標高の評価順（[6]）が逆転している**ことである。

```text
最終標高 heightAt(p) の評価順（src/city-editor/generators/vector/terrain.ts）:

  Layer 1: 軟質山塊（lattice 33x33 + lattice 65x65 + noise）          ← [4] で生成
     │
     ▼ max()
  Layer 2: 岩体（rock-mass: brow + lower-ward + faces） ← [4] で生成（gate-plateau は N2 で廃止）
     │
     ▼ 上書き・加減算
  Layer 3: 土工（earthworks: platform / mound / road-grade / ditch）   ← [7][9] で生成
     │
     ▼ ★後から全体を削る！
  Layer 4: 河川渓谷（riverCorridor: bank.runMeters = deepest × 6）     ← [2] の河川に対し [6] で毎回動的評価
```

Layer 1〜3 でどれだけ高い岩山や城のプラットフォームを作っても、Layer 4 の `riverCorridor` が **最後に全体を 1:6 の巨大なすり鉢で削り落とす** 構造になっている。

---

## 4. 実例解析：`ce-vector-20261217-032059.json` の異常と発生ステップの対応

対象データ: `temp/001.debug/1216/ce-vector-20261217-032059.json`

- 条件: `settlementGroup: "fort"`, `archetype: "river-bend"`, `reliefClass: "mountain"`, `castleRiseMeters: 278.9 m`, `targetPopulation: 350`, 河川 `input-river` あり
- 診断: `castle-approach-fallback` (`crag-viaduct/none/B6.H5`), `land-without-frontage`

| # | スクリーンショット上の異常 | 発生ステップ | そのステップで何をしようとしたか | 実データ上の正体と破綻の仕組み |
| --- | --- | --- | --- | --- |
| **1** | **城が高い所に建たず、低いすり鉢の底に建っている** | **[3]→[4]→[6]→[7]** | [3][4] で山頂 `summitMeters = 305.0 m` の岩山 `brow`（`[-22.2, 26.9]`）を建て、[7] でその頂上に城（`[-18.5, 32.6]`）を置こうとした | [2] の河川 `input-river` が `[-74.7, -33.9]` で `brow`（`minX: -81.6, minY: -33.4`）の角をかすめた。その結果、[4] の岩山・タラスが川の上に被さり、[6] の `riverCorridor` が `deepest × 6 ≈ 900 m` の巨大な 1:6 すり鉢を後から削り込み、**山頂の標高 `305 m` を `50 m` まで 255 m も削り落とした**。城は XY 的には `brow` 上にあるが、高さ的には川谷の底に建つ結果になった |
| **2** | **中央（奥）に「謎の四角い山」がポツンと建っている** | **[3]→[4]→[6]** | [3] で `upland` / `mountain` の登り口途中に門前台地 `gate-plateau`（44 m × 38 m の長方形テラス）を設けようとした | `rock-mass.terraces[1]`（`center: [304.5, 295.7]`, `levelMeters: 186.0 m`, `face: slope runMeters 43`）が、`foothillHub`（`[364.0, 344.6]`, 標高 `21.5 m`）のすぐ手前に置かれた。主峰側は [6] の川谷で削られたのに対し、川から遠い `gate-plateau` だけが削られずに残り、周囲 `21.5 m` の平地に **高さ 165 m・法面幅 43 m（約 75° の壁）の四角い豆腐山** として突き立った |
| **3** | **つづら折りの両側に削られた崖ができ、山の反対側にも複数の段・黒い筋ができている** | **[4]→[6]→[9]** | [4] で `brow` 周囲に角度の異なる面（`steep(35°)` と `cliff(50° / 83°)`）を貼り、[9] で登城路を `gradedRoute` で探索しようとした | [6] の `riverCorridor`（幅約 900 m の扇形すり鉢）が、[4] の `rock-mass` の放射状の面境界（`faces[0..3]` の切り替え位置）と格子（`33×33` / `65×65`）を斜めに削り切った結果、扇形の同心円状の段差と放射状の黒い崖筋が山肌全体に現れた（つづら折り自体が山全体を削ったわけではなく、川谷が岩山を削った跡の斜面上を [9] のつづら折りが登っている） |
| **4** | **城へ続く道が城の手前でジェットコースターのように坂を登り、城門前の窪みへ急角度で突入している** | **[3]→[6]→[9]** | [9] で城門から直線を出して登城路を繋ぎ、城門前に平場 `approach-platform` を設けて門前を均そうとした | ① 城門 `[-4.1, 59.6]` のすぐ外に [9] が **`approach-platform`（`level: 49.9 m`, `center: [-2.2, 63.1]`, `run: 14 m`）** を置いたため、城門直前だけ `49.9 m` の丸い窪みになった。<br>② そのすぐ先（`y = 72〜153`）は [9] の `seg1`（長さ `80.7 m` の単一直線セグメント）が、**[3] の `terraces[0]`（`lower-ward`, `level: 290 m`, `center: [31.4, 71.1]`, `cliff 83°`）の削り残りの尾根コブ**を正面突破してしまい、道がコブの上をジェットコースターのように急上昇した直後に `49.9 m` の窪みへ急降下した。<br>③ さらに [10] がそのコブの下の斜面（`[-5, 91]`, `[-5, 101]`）にテント `tent:5, 6` を置いたため、コネクタが空中へ伸びる破綻まで重なった |

---

## 5. 次の生成方法検討に向けた構造的論点

本調査から、場当たり的なパラメータ調整ではなく、以下の生成順序・データ構造そのものを見直す必要があることが明確になった。

1. **河川と地形の生成順序の逆転（[2]・[4]・[6] の矛盾）**:
   - 現行では [2] で地形無しに河川を先に引き、[4] で河川をまたぐ岩山を作り、[6] で河川が岩山を後から 1:6 で丸ごと削り潰している。
   - **検討論点**:
     - `fort` の岩山（`rock-mass`）と河川（`riverCorridor`）が干渉しない配置制約（岩山の**裾野全体**が河川に掛からない離隔、または `rock-mass` がある `fort` で川谷の `runMeters` を岩山側へ 6 倍も広げない・渓谷は自然な急崖 V 字谷に留める）をどう設計するか。
     - そもそも `fort` の地形生成において「地形を先に作り、谷筋に川を通す」のか、「川を避けて山塊と城を配置する」のかの順序を明確にする必要がある。
2. **`rock-mass.terraces`（`gate-plateau`・`lower-ward`）の廃止・見直し（[3]・[4]）**:
   - `gate-plateau` は旧設計の事前つづら折りランプ（`rock-mass.access`）の中継台地として導入された遺物であり、`access` を廃止した現在、平地に孤立した「四角い豆腐山」を作るだけの有害な構造になっている。
   - `lower-ward` も、段状の城（`CastleTier`）が自前の `platform` で段を作る仕組みと二重化しており、城が単段になったときに城門前に巨大な崖コブを残す原因になっている。
3. **城郭・登城路・アプローチ平場の基準標高の一貫性（[7]・[9]）**:
   - 城門前の `approach-platform` と `strongholdAscentRoute` の初期直進区間 `seg1` が、途中の地形突起を無視して直線で引かれるため、ジェットコースター状の段差が起きている。
   - 城が本当に山頂（`summitMeters`）に建つ前提が崩れた（川谷に削られた）状態で無理に生成を続行していること自体が、下流の [7]〜[10] を連鎖破綻させている。
