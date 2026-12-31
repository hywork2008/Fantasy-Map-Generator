# CE meshless 砦（`fort`）地図生成プロセス

> **2026-12-23 の注意**: 砦の生成は、[ce-meshless-natural-fort-terrain.md](plan/ce-meshless-natural-fort-terrain.md) の作り方に替わった。今の流れは次の「0. 今の流れ」である。§1 から後は前の作り方の記録で、消した処理（`strongholdBlueprint.ts`・`strongholdRelief.ts`・`planCastleTiers` など）を含む。前の保存データを読む時の参考に残す。

## 0. 今の流れ（2026-12-23 から）

順番は **地形 → 城 → 道 → 軍営** である。

```text
vectorCityRequest(editorInput, choices)                         [editorCity.ts]
  └─ fortGround()       立地の型・比高・川・海を選ぶ → task.ground

dispatchVectorGeneration(source, task)                          [dispatch.ts]
  ├─ generateVectorTerrain(source, ground + castle)             [terrainGeneration.ts]
  │    ├─ [1] 自然の地形（FMG の町は地図の標高）と川・海         [naturalFortGround.ts, landscapeEvolution.ts, heightmapHydrology.ts]
  │    ├─ [2] 城の場所と、そこへ着く道の線                       [naturalFortSite.ts, fortLand.ts]
  │    │        よい場所が無ければ [1] から引き直す（最大 6 回）
  │    ├─ [3] 地面に沿う城壁・建物・城門アプローチ               [naturalFort.ts, castle.ts, castleWorks.ts, castlePlan.ts, castleEarthworks.ts, castleApproach.ts, castleFooting.ts, castleScarp.ts]
  │    ├─ [4] 登城路と街道の高さの列を解き、路盤として保存       [fortRoads.ts, fortLand.ts]
  │    │        城門の前の堀には陸橋を架ける                     [fortGateBridge.ts]
  │    └─ [5] 森                                                 [terrainGeneration.ts, forest.ts]
  └─ generateVectorCompound(skeleton)                           [compound/pipeline.ts]
       └─ [6] 城に入りきらない人の軍営と小屋                     [compound/fortCompound.ts, compound/siting.ts]
```

- 道の高さは `vectorTerrain(doc).roadLevelAt` が返す。地面・2D・3D・監査が同じ値を読む。
- `fortTerrain: "off"`（既定は `auto`）と、地形の型（`terrainField.template`）を選んだ砦は、この流れを通らず、`generateVectorSkeleton` で平地か選んだ地形に建つ。

---

> `vectorCityRequest()` / `dispatchVectorGeneration()` を起点とする、現在の CE meshless `fort`（`settlementGroup === "fort"`）の地形・道路・城郭・出丸・軍営生成および 3D 標高評価の流れ。
> 最終確認: 2026-12-18（`editorCity.ts`, `editorInput.ts`, `wallShape.ts`, `fortCurtain.ts`, `input.ts`, `syntheticCrossings.ts`, `strongholdBlueprint.ts`, `strongholdRelief.ts`, `rockMass.ts`, `relief.ts`, `reliefRoutes.ts`, `terrain.ts`, `dispatch.ts`, `pipeline.ts`, `castle.ts`, `castleTiers.ts`, `castleTierPlan.ts`, `castleOutposts.ts`, `castleOutpostWorks.ts`, `fortApproach.ts`, `compound/pipeline.ts`, `compound/fortCompound.ts`, `compound/siting.ts`, `landUse.ts`, `mapCrop.ts`, `renderData.ts`）
>
> 本書は、現行の CE meshless `fort` 生成フローを整理し、2026-12-17 の実例データ（`temp/001.debug/1216/ce-vector-20261217-032059.json`）で発生した破綻と、その後の改修内容・残存論点を追跡できるようにまとめた仕様整理である。

---

## 1. 全体フロー（通し番号 1〜12）

CE meshless の `fort` 生成は、大きく **(A) 入力・地形・街道の準備**（`vectorCityRequest` / `editorInput.ts`）、**(B) スケルトン・城郭・登城路・出丸の生成**（`generateVectorSkeleton`）、**(C) 城外軍営・最終整形**（`generateVectorCompound`）、**(D) 3D 描画時の標高評価**（`vectorRenderData` / `vectorTerrain`）の 4 段階で構成される。

```text
vectorCityRequest(editorInput, choices)                         [editorCity.ts]
  └─ vectorInputFromEditor(editorInput)                         [editorInput.ts]
       ├─ [1]  設定正規化・fort判定・城郭目標面積の算出          [editorSite/town.ts, editorSite/landNeeds.ts, settlementGroup.ts, wallShape.ts, fortCurtain.ts]
       ├─ [2]  初期敷地・河川・外部街道の合成                    [editorSite/siteMaps.ts, siteInput/, synthSite.ts, syntheticCrossings.ts]
       └─ applyRelief(doc)                                      [editorSite/buildSite.ts]
            ├─ [3]  要害設計図（StrongholdBlueprint）の決定      [strongholdBlueprint.ts]
            ├─ [4]  二層格子（軟質山塊）＋岩体（rock-mass）生成  [strongholdRelief.ts, relief.ts]
            └─ [5]  site.center移動・初期ドメイン縮小・山麓街道迂回・孤立道路整理
                                                                [editorSite/buildSite.ts, reliefRoutes.ts]

  ※ [5]〜[12] の各所で地盤高を参照するたびに [6] の評価関数が走る:
       [6]  vectorTerrain(doc) / vectorGroundNow(doc)           [terrain.ts]
              └─ rockFirstGround（rock-mass あり時）:
                   softParts（lattice + noise 等）→ riverCorridor（1:6 川谷）
                   → max(rock-mass) → gorges（岩体裾野のみ 6 m 峡谷削り）
                   → earthworks → coast → others

dispatchVectorGeneration(source, { kind: "city", ... })         [dispatch.ts]
  ├─ generateVectorSkeleton(source, settings)                   [pipeline.ts]
  │    ├─ [7]  城郭敷地の予約・段状の城（CastleTier）の計画      [castleSite.ts, castleTiers.ts, castleTierPlan.ts]
  │    ├─ [8]  山麓ハブへの道路骨格（auto-road）接続             [skeletonSteps/roads.ts, routes.ts]
  │    └─ [9]  城郭建設・登城路探索・路盤土工・城門アプローチ・出丸配置・森林生成
  │         │                                                   [castle.ts, castleAscent.ts, castleWorks.ts, castleApproachGrading.ts, castleEarthworks.ts, castlePlan.ts, fortApproach.ts, castleOutposts.ts, forest.ts]
  │         ├─ buildForMode() ＋ ascentRoute()
  │         ├─ layVectorCastleWorks()
  │         │    ├─ rampCastleGateTier() / raiseCastlePlatform()
  │         │    ├─ gradeCastleApproach() → road-grade 土工
  │         │    ├─ vectorCastlePlan()（段状の城は facilitiesOnTiers()）
  │         │    └─ raiseMotte() / raiseCastleDitches() → approach-platform / approach-ditch 土工
  │         ├─ layCastleOutposts() → 出丸 platform 土工 ＋ gradeCastleApproach() 再適用
  │         └─ raiseVectorForest()
  │
  └─ generateVectorCompound(skeleton, urbanSettings)            [compound/pipeline.ts]
       ├─ [10] 城外軍営・支援小屋の配置と site.domain 最終縮小   [fortCompound.ts, siting.ts]
       └─ [11] 土地利用（landUse）生成・マップ範囲切り抜き       [landUse.ts, mapCrop.ts]

vectorRenderData(doc)                                           [renderData.ts]
  └─ [12] 3D 地形メッシュ・道路・建物・城郭・出丸アセンブリの標高評価
                                                                [renderData.ts, castleSurfaces.ts, castleGateWorks.ts, terrainMesh.ts, castleKitAssembly.ts, castleOutpostWorks.ts, terrain.ts]
```

---

## 2. ステップ別詳細（番号 1〜12）

### [1] 設定正規化・`fort` 判定・城郭規模の算出

- **場所**: `src/city-editor/generators/vector/generation/editorSite/town.ts`, `editorSite/landNeeds.ts`, `settlementGroup.ts`（`resolveVectorSettlementGroup`）, `wallShape.ts`, `fortCurtain.ts`
- **処理内容**:
  - `resolveVectorSettlementGroup` と `vectorWallChoice`（`wall.settlement === "fort"`）で `fort` を確定する。
  - `garrison`（守備兵数）から城郭の目標面積 `fortPrecinctM2`（`fortTargetPrecinctArea`）と `castleRadiusMeters`（旧定数 `STRONGHOLD_CURTAIN_REACH` は削除済み）、`multiWard`（`supportsFortMultiWard`）の有無を算出する。
  - `frame.townExtentMeters`（既定 `1200 m` 等）と広域生成範囲 `rangeExtentMeters`（`generationSpan`）を決める。

### [2] 初期敷地・河川・外部街道の合成

- **場所**: `src/city-editor/generators/vector/generation/editorSite/siteMaps.ts`, `siteInput/`, `syntheticCrossings.ts`, `src/city-editor/generators/site/synthSite.ts`
- **処理内容**:
  - 河川・海岸なし（`native === true`）なら `plainSite`（`syntheticVectorInput`）、河川・海岸ありなら `synthSite` → `vectorInputFromDescriptor` → `bridgeSyntheticCrossings`（または `plainSite` で `input-river` を生成）を実行する。
  - **重要**: この時点ではまだ地形（標高）は存在せず、河川 `input-river` は**地形とは無関係に地図中央付近を通過する流路として先に固定**される。

### [3] 要害設計図（`StrongholdBlueprint`）の決定

- **場所**: `src/city-editor/generators/vector/terrain/strongholdBlueprint.ts`（`buildStrongholdBlueprint`）
- **処理内容**:
  - `reliefClass`（`hill` / `upland` / `mountain`）と `archetype`（`river-bend`, `spur-fort` 等）から目標比高 `summitRise`（`mountain` は `150〜320 m`、上限は `STRONGHOLD_MAX_RISE_METERS = 400 m` および `CART_LEG_MAX_RISE_METERS + FOOT_LEG_MAX_RISE_METERS = 320 m`）と崖高 `cliffMeters` を決定する。
  - **山頂輪郭 `brow`（40 頂点）の設計**:
    - `lowland-moated`・`mesa` 以外の段状要害（`steppedBrow === true`）では、城郭全体ではなく山頂曲輪分（`STEPPED_SUMMIT_AREA_SHARE = 0.22`、最小半径 `15 m`、余白 `4 m`）で小さめの山頂 `brow` を作り、周囲に段状の曲輪が下る自然斜面（20〜38°）を残す。
    - `steppedBrow && archetype !== "pinnacle"` では、`brow` の外側に丸い肩 `crown`（落差 `3〜24 m`、末端勾配 `CROWN_END_DEGREES = 32°`）を付ける。
  - **城の山頂位置 `castlePoint` と登り口の選定**:
    - 原点 `[0, 0]` 起点で探索し、水域・河川中心線からの離隔は `reach + WATER_CLEARANCE_METERS`（`WATER_CLEARANCE_METERS = 6 m`）を見る。
    - 16 方位から登り口方位 `accessBearing` と山麓ハブ `foothillHub`（`blueprint.hub`、`mountain` では城から `280〜500 m`）を選定する。
  - **各辺の崖・斜面指定 `faces`**:
    - 段状要害の崖（`cliff`）には岩の段と棚（`bandMeters`: `hill 14 m / upland 26 m / mountain 38 m`、`ledgeRunMeters`: `6 / 9 / 12 m`）を付ける（地形を特徴づける主崖 `sheer` や `mesa` は一枚崖のまま）。
    - `hill` 以外の `steep` のうち `42°` 以上は崖＋タラスへ変換し、`20〜38°` の自然斜面は滑らかな斜面として残す。
  - **テラス `terraces`**:
    1. `lower-ward`（`multiWard` 時）: `brow` 外縁のすぐ先に置く下段テラス（`summitRise - wardDrop`、`wardDrop` は `5 / 10 / 15 m`、崖 `cliff` 付き）。
    2. ~~`gate-plateau`~~: 2026-12-17 の N2 で廃止（[再設計書](./plan/ce-meshless-fort-site-and-terrain-redesign.md) §9.6）。頂から城門までの落差（`gateDrop`）は最下段の城門位置の見積もりにだけ使う。
- **注意点**:
  - 河川との離隔チェックは今も **`brow` の半径（`reach + 6 m`）** 基準だが、[6] で `rockFirstGround` が導入されたため、岩山の裾野が河川に掛かっても山頂ごと 1:6 すり鉢で削られることはなくなった（川沿いの `6 m` 峡谷のみが岩体裾野を切り落とす）。
  - N2 の前に保存した古い地図では、`gate-plateau` が `rock-mass` の独立した水平長方形テラスとして `foothillHub` 付近の平地に残っている場合がある。

### [4] 二層格子（軟質山塊）と岩体（`rock-mass`）の地形構築

- **場所**: `src/city-editor/generators/vector/terrain/strongholdRelief.ts`（`buildStrongholdRelief`）, `relief.ts`
- **処理内容**:
  - `massifOps` で `castlePoint` 中心の軟質山塊（`hill`）、`accessBearing` 方向の尾根（`range`）、背面・対岸の山脈（`range`）、河川の谷（`trough`、`depthMeters = 12 m`, `widthMeters = 80 m`）を合成し、水食・熱侵食を掛けて 2 枚の格子（広域 `33×33`・細密 `65×65`）を焼く。軟質山塊が `brow` 下で崖足元を `MASSIF_TOLERANCE_METERS`（`3 m`）超上回った場合は `mount` を下げて 1 回再構築する。
  - `hubMeters = ground(blueprint.hub)` を基準に `summitMeters = hubMeters + blueprint.summitRise` を決め、設計図の `brow`・`crown`・`terraces`・`faces`・`accessBearing` を `VectorReliefRockMassPart`（`kind: "rock-mass"`）として `relief.parts` の末尾に追加する。

### [5] `site.center` 移動・初期ドメイン縮小・山麓街道の迂回再配線

- **場所**: `src/city-editor/generators/vector/generation/editorSite/buildSite.ts`, `reliefRoutes.ts`（`rerouteApproachesOnRelief`）
- **処理内容**:
  - `doc.site.center` を `foothillHub` へ移し、`doc.site.domain` を「城郭領域＋登城回廊＋山麓ハブ」の最小連結ポリゴンへ置き換える。
  - `rerouteApproachesOnRelief` で外部街道（`input-road` / `fmg-road`）を `castlePoint` 周囲の `avoidZone` を避けて `foothillHub` へ迂回接続し、接続不能な対岸・スタブ道路を除去する。

### [6] `vectorTerrain`（`buildTerrain`）による最終地盤高の評価（★重要）

- **場所**: `src/city-editor/generators/vector/terrain.ts`（`buildTerrain`）, `relief.ts`（`reliefHeightFunction`）, `terrainModel.ts`
- **処理内容**:
  - 生成中（[5]・[7]・[9]・[10]）および 3D 描画時（[12]）に地盤高 `heightAt(p)` を参照するたび、標高が動的に計算される。
  - **`rock-mass` を持つ要害（`rockParts.length > 0`）では `rockFirstGround`（`terrain.ts` の `buildTerrain` 内）が使われ、以下の順序で評価される**:
    1. **軟質山塊＋川谷（`valley`）**: `rock-mass` を除いた軟質パーツ（`softParts` = `lattice` + `noise` 等）と海岸（`coast`）に対して `riverCorridor` を適用する。河床 `bed = descend(natural)` は `softRelief` から算出され、谷の法面幅は `bank.runMeters = Math.min(rangeExtent / 2, Math.max(3, deepest * 6))`（1:6 の緩斜面）となる。
    2. **岩体（`rock-mass`）の合成**: `valley` の上に `rock-mass`（`brow`・`crown`・`terraces`・`faces`）を `max` で載せる。
    3. **岩体裾野の峡谷削り（`gorges`）**: 岩体が `valley` より高い場所（`h > valley`）に限り、河川流路に沿った狭い峡谷（`ROCK_GORGE_RUN_METERS = 6 m`）で岩体の裾野だけを川の水面へ切り落とす（`Math.max(valley, Math.min(h, cut))`）。
    4. **土工（`earthworks`）の適用**: `platform`（段・出丸・門前平場）→ `mound` → `road-grade` → `ditch` を適用する。
    5. **海岸整形（`coast`）・その他フィーチャ（`others`）** を適用する。
  - **2026-12-17 からの変更点**:
    - 以前は `rock-mass` と `earthworks` を含めた全体に `riverCorridor`（1:6 の広い谷）を後から削り込んでいたため、岩山裾野が川に掛かると山頂ごと巨大なすり鉢で削り落とされる構造的破綻が起きていた。現行の `rockFirstGround` により、川谷の 1:6 削り込みは軟質山塊のみに限定され、岩体と土工の標高は維持される。
    - （注: `rock-mass` を持たない通常の地形では、従来通り `reliefAt(p)` → `coast` → `riverCorridor` の順で評価される。）

### [7] 城郭敷地の予約と段状の城（`CastleTier`）の計画

- **場所**: `src/city-editor/generators/vector/generation/skeletonSteps/castle.ts`, `castleSite.ts`（`reserveVectorCastle`）, `castleTiers.ts`, `castleTierPlan.ts`
- **処理内容**:
  - `rock.brow` の中心 `castlePoint` を最優先候補として城郭敷地 `CASTLE_SITE_ID` を予約する。
  - 旧 `steppedFortSites`（削除済み）が `court.heightAt`（=[6] の評価値）を用いて段状の城（`CastleTier`）の生成を試みる。最大 9 段（主軸 `main`＋側翼 `flank-1` / `flank-2`）、隣接段差 `2.5〜12 m`、城壁回廊（walled corridor）接続の比高差上限 `40 m`、城内総比高上限 `hill: 15 m / upland: 60 m / mountain: 120 m` の制約で各段を `platform` 土工（`feature:castle:tier:<n>:<role>`）として計画する。
  - [6] の `rockFirstGround` により山頂標高が川谷で削られなくなったため、山頂 `brow` 上の本来の標高を基準に段状の城が計画される。

### [8] 山麓ハブへの道路骨格（`auto-road`）接続

- **場所**: `src/city-editor/generators/vector/generation/skeletonSteps/roads.ts`（`skeletonRoutes`）, `routes.ts`
- **処理内容**:
  - `doc.site.center`（`foothillHub`）と、[5] で `foothillHub` 手前まで来た外部街道の端点を短い `auto-road` で接続し、道路グラフを再構築する。

### [9] 城郭建設・登城路探索・路盤土工・城門アプローチ・出丸配置・森林生成

- **場所**: `src/city-editor/generators/vector/generation/castle.ts`（`raiseVectorCastle`）, `castleAscent.ts`（`ascentRoute`）, `castleWorks.ts`（`layVectorCastleWorks`, `layCastleOutposts`）, `castleApproachGrading.ts`（`rampCastleGateTier`, `gradeCastleApproach`）, `castleEarthworks.ts`（`raiseCastlePlatform`, `raiseMotte`, `raiseCastleDitches`）, `castlePlan.ts`（`vectorCastlePlan`, `facilitiesOnTiers`）, `fortApproach.ts`, `castleOutposts.ts`, `forest.ts`
- **処理内容**:
  1. `ascentRoute`（旧 `strongholdAscentRoute`）: 城門から外向き法線へ出た点 `out` を起点に、`vectorGroundNow(doc)`（=[6] の評価値）の上で `gradedRoute`（勾配上限 `10% → 18% → 35% → 55%`）により山麓街道へ繋ぐ登城路 `feature:castle:approach` を探索する。自然斜面（`way.natural`）上で直進区間 `full` が急降下（`ASCENT_STRAIGHT_MAX_FALL` 超）になる場合は、城壁直外の短い距離 `clear`（`ASCENT_GATE_CLEAR_METERS`）へ短縮してから斜面沿いの探索へ移る。
  2. `layVectorCastleWorks`:
     - 段状の城では `rampCastleGateTier`（城門直前最大 `20 m` の短い擦り付け）、単段では `raiseCastlePlatform` を実行する。
     - `gradeCastleApproach`: 確定した `feature:castle:approach` に沿って `road-grade` 土工を付与する。城門直下 `60 m` 区間は `2 m` 刻みで細かくサンプリングし、城門からの降下勾配 `0.30`・最大盛土 `10 m` の範囲で路盤を整形する。
     - `vectorCastlePlan`: 城郭内部の施設を配置する。段状の城では `facilitiesOnTiers` が各段の床高に施設を配置し、入りきらない守備兵分は城外軍営へ回す。
     - `raiseMotte` / `raiseCastleDitches`: `fortApproach` の城門アプローチ方式（`crag-viaduct` 等）を評価し、必要に応じて城門前の平場 `feature:castle:approach-platform` や空堀 `feature:castle:approach-ditch` を `relief.earthworks` に追加する。アプローチ構造物が条件を満たさない場合はフォールバック（`castle-approach-fallback`, `resolvedApproach: "none"`）となる。
  3. `layCastleOutposts`（`raiseVectorCastle` 末尾）:
     - `upland` / `mountain` の段状の城（`rock.access` なし）を対象に、登城路沿い（城門構造物の先 `20 m` から比高下端 `35%`・最大 `450 m` の区間）へ最大 6 基の出丸（`gate` / `ward` / `tower`、`feature:castle:outpost:<k>:<kind>`）を計画・配置する。
     - 出丸の `platform` 土工を追加し、`tower` 以外の出丸床高をピン留めして `gradeCastleApproach` を再適用する（最大 3 パスで床の水平性 `castleOutpostFloorHolds` を検証し、満たさない出丸は除外）。
  4. `raiseVectorForest`（`generateVectorSkeleton` 末尾）: 城郭・出丸の予約領域（`castleOutpostReserve`）や道路を避けて森林を配置する。

### [10] 城外軍営・支援小屋の配置と `site.domain` 最終縮小

- **場所**: `src/city-editor/generators/vector/compound/pipeline.ts`, `fortCompound.ts`, `siting.ts`
- **処理内容**:
  - 城内収容人数を超えた守備兵がいる場合、城門や街道沿いに兵舎・テント（`compound:camp:barracks:*`, `compound:camp:tent:*`）を配置する（支援小屋 `supportHuts` は `fort` 既定 `0`）。
  - 配置完了後、`fortCompactDomain` で `site.domain` と `urban.domain` を「城郭＋配置済み軍営＋山麓ハブ最小平場（半径 `18 m`）」に縮小し、`generation.blocks = []` とする。

### [11] 土地利用生成とマップ切り抜き

- **場所**: `src/city-editor/generators/vector/generation/landUse.ts`, `mapCrop.ts`
- **処理内容**:
  - `fort` 用の土地利用（`raiseVectorLandUse`、農地・牧草地抑止）を生成し、`cropVectorCityToMap` で生成範囲 `rangeExtentMeters` から表示マップ範囲 `mapExtentMeters` へ切り抜く。

### [12] 3D 描画用メッシュ・道路・建物・城郭・出丸の標高評価

- **場所**: `src/city-editor/renderers/vector/renderData.ts`（`vectorRenderData`）, `castleSurfaces.ts`（`placeCastleWorks`）, `castleGateWorks.ts`（`castleOutpostSurfaces`）, `terrainMesh.ts`（`vectorTerrainMesh`）, `src/city-editor/generators/vector/generation/castleKitAssembly.ts`（`vectorCastleAssembly`）, `castleOutpostWorks.ts`（`vectorCastleOutposts`）, `src/city-editor/generators/vector/terrain.ts`
- **処理内容**:
  - 地形メッシュ各頂点、道路リボン、建物、城郭アセンブリ（`vectorCastleAssembly`）、および登城路沿いの出丸アセンブリ（`castleOutpostSurfaces` / `vectorCastleOutposts`）の標高を [6] の `vectorTerrain(doc).heightAt` で評価して 3D シーンを構築する。

---

## 3. 標高評価の重ね合わせ順（`vectorTerrain` の構造）

`rock-mass` を持つ `fort` 要害では、[6] の `rockFirstGround`（`src/city-editor/generators/vector/terrain.ts`）により、**軟質山塊に対する川谷削り込みを先に行い、その上に岩体と土工を載せる**構造になっている。

```text
最終標高 heightAt(p) の評価順（rock-mass あり時 / src/city-editor/generators/vector/terrain.ts）:

  Layer 1: 軟質山塊（softParts: lattice 33x33 + lattice 65x65 + noise）  ← [4] で生成
     │
     ▼ 1:6 の広い谷を削る
  Layer 2: 河川渓谷（riverCorridor: bank.runMeters = deepest × 6）       ← [2] の河川に対し [6] で軟質地盤のみ削り込み
     │
     ▼ max()
  Layer 3: 岩体（rock-mass: brow + crown + lower-ward + faces）          ← [4] で生成（gate-plateau は N2 で廃止）
     │
     ▼ h > valley の箇所のみ狭い峡谷で切る
  Layer 4: 岩体峡谷（gorges: ROCK_GORGE_RUN_METERS = 6 m）               ← 岩体裾野が川に掛かる箇所だけ川面へ切り落とし
     │
     ▼ 上書き・加減算
  Layer 5: 土工（earthworks: platform（段・出丸・門前）/ mound / road-grade / ditch） ← [7][9] で生成
     │
     ▼ 海岸整形・その他
  Layer 6: 海岸（coast）・その他フィーチャ（others）
```

> [!NOTE]
> `rock-mass` を持たない通常地形では、`reliefAt(p)`（軟質山塊＋土工）→ `coast` → `riverCorridor`（1:6 谷）の順で評価される。

---

## 4. 過去の実例解析：`ce-vector-20261217-032059.json` の異常と対応状況

> [!NOTE]
> 以下は **2026-12-17 改修前** の実例データ（`temp/001.debug/1216/ce-vector-20261217-032059.json`）で観測された異常の記録と、現行コード（2026-12-18）での対応状況である。

- 条件: `settlementGroup: "fort"`, `archetype: "river-bend"`, `reliefClass: "mountain"`, `castleRiseMeters: 278.9 m`, `targetPopulation: 350`, 河川 `input-river` あり
- 診断: `castle-approach-fallback` (`crag-viaduct/none/B6.H5`), `land-without-frontage`

| # | スクリーンショット上の異常（改修前） | 発生ステップ | 実データ上の正体と破綻の仕組み | 現行コード（2026-12-18）の対応状況 |
| --- | --- | --- | --- | --- |
| **1** | **城が高い所に建たず、低いすり鉢の底に建っている** | **[3]→[4]→[6]→[7]** | [2] の河川 `input-river` が `brow` の角をかすめ、[4] の岩山・タラスが川の上に被さった結果、旧 [6] の `riverCorridor` が `deepest × 6 ≈ 900 m` の巨大な 1:6 すり鉢で**山頂の標高 `305 m` を `50 m` まで 255 m も削り落とした** | **解消**: [6] に `rockFirstGround` を導入。1:6 の川谷は軟質山塊のみに適用し、岩体はその上に `max` で載せて川沿い `6 m` の峡谷（`gorges`）のみ切り落とす構造に変更 |
| **2** | **中央（奥）に「謎の四角い山」がポツンと建っている** | **[3]→[4]→[6]** | `rock-mass.terraces[1]`（`gate-plateau`）が `foothillHub` のすぐ手前に置かれ、川から遠い同テラスだけが削られずに平地に**高さ 165 m・法面幅 43 m の四角い豆腐山**として残った | **解消**: N2 にて `gate-plateau` を廃止（[3]） |
| **3** | **つづら折りの両側に削られた崖ができ、山の反対側にも複数の段・黒い筋ができている** | **[4]→[6]→[9]** | 旧 [6] の幅約 900 m の扇形すり鉢が、[4] の `rock-mass` の放射状の面境界（`faces` 切り替え位置）と格子を斜めに削り切った結果、扇形の段差と放射状の黒い崖筋が山肌全体に現れた | **解消**: [6] の `rockFirstGround` により岩山が川谷すり鉢で斜めに削られなくなった。加えて [3] で `crown`・崖の岩段（`bandMeters` / `ledgeRunMeters`）・緩斜面（20〜38°）を導入 |
| **4** | **城へ続く道が城の手前でジェットコースターのように坂を登り、城門前の窪みへ急角度で突入している** | **[3]→[6]→[9]** | ① 城門直外に低い `approach-platform` が置かれた。<br>② [9] の初期直進区間 `seg1` が [3] の `lower-ward` テラスの削り残りコブを正面突破した。<br>③ その斜面に軍営テントが置かれた | **緩和・改修**: [6] 修正で城門標高の崩落を解消し、[9] で `strongholdAscentRoute` の急降下直進短縮と `gradeCastleApproach` の城門直下 2 m 細密整形（降下勾配 `0.30`・最大盛土 `10 m`）を導入。`lower-ward` テラスの扱いは継続検討（§5 参照） |

---

## 5. 構造的論点と対応状況

1. **河川と地形の生成順序・評価順序（[2]・[4]・[6]）**:
   - **対応済み**: [6] の `rockFirstGround` により、川谷（1:6）を軟質山塊のみに適用し、岩体裾野は `6 m` の峡谷（`gorges`）で切る構造へ改めたため、岩山と城が川谷に削り潰される破綻は解消した。
   - **残存論点**: [2] で地形無しに河川を先に引き、[3] の水域離隔チェックが `brow` の半径（`reach + 6 m`）のみを見る構造自体は残っている。河川と岩山裾野が重なった場合に峡谷（`6 m` 急崖）が自然に見えるか、あるいは配置時点でより広く離隔すべきかは引き続き観察対象である。
2. **`rock-mass.terraces`（`gate-plateau`・`lower-ward`）の扱い（[3]・[4]）**:
   - **対応済み**: `gate-plateau` は N2 で廃止した。
   - **残存論点**: `lower-ward` テラスは `multiWard` 時に引き続き生成される。段状の城（`CastleTier`）が自前の `platform` で段を作る仕組みと二重化しており、城が単段になったり城門方向とずれたりした際に城門前にコブを残すリスクは残っている。
3. **城郭・登城路・出丸・アプローチ平場の整合性（[7]・[9]）**:
   - **対応済み**: 山頂標高の維持（[6]）、`strongholdAscentRoute` の急降下直進区間短縮、`gradeCastleApproach` の城門直下細密整形、および `layCastleOutposts` による登城路沿いの出丸配置と床高ピン留め再整形が導入された。
   - **残存論点**: 急峻な `mountain` 要害において、城門直下の `rampCastleGateTier`・`approach-platform`・`road-grade`・出丸 `platform` の接続部で局所的な段差や不自然な盛土が出ないかの継続検証が必要である。
