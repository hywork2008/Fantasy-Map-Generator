# CE meshless 手動起伏調整・地形スカルプト（第 2 段階）設計書

- 作成日: 2026-12-18
- 状態: 設計確定（2026-12-18 判断 1〜4 確定・Phase S0〜S4 全工程完了）
- 対象:
  - 型・バリデーション: `src/city-editor/types/vector/relief.ts`、`src/city-editor/generators/vector/validation/environment.ts`
  - スカルプト・水系再計算コア: 新設 `src/city-editor/generators/vector/editing/terrainSculpt.ts`、新設 `src/city-editor/generators/vector/editing/terrainHydrology.ts`、`src/city-editor/generators/vector/generation/terrainGeneration.ts`、`src/city-editor/generators/vector/terrain/terrainArchetypes.ts`
  - 3D プレビュー・操作: 新設 `src/city-editor/renderers/vector/sculptPreview.ts`、`src/city-editor/renderers/vector/view3d.ts`、`src/city-editor/renderers/vector/scene3d.ts`
  - UI・i18n: 新設 `src/city-editor/components/vector/VectorTerrainSculptPanel.ts`、`src/city-editor/components/vector/VectorPresentationPanel.ts`、`src/city-editor/components/vector/VectorEditorPage.ts`、`src/i18n/locales/editors.en.json`、`src/i18n/locales/editors.ja.json`
- 関連設計書:
  - [CE meshless 地形生成モード（`Generation mode: Terrain`）設計書](ce-meshless-terrain-mode.md)
  - [CE meshless UI パネル再構成設計書](ce-meshless-ui-panel-reorganization.md)

---

## 1. 背景と目的

### 1.1 第 1 段階からの接続と 3D 専用スカルプト方針

[ce-meshless-terrain-mode.md](ce-meshless-terrain-mode.md)（Phase T0〜T5 完了）により、CE meshless へ純粋な自然地形生成モード（`Generation mode: Terrain`、`GenerationSettings.mode === "terrain"`）が追加され、12 種の地形アーキタイプ（`TerrainArchetype`）および FMG 連携の `129×129` heightmap（`VectorReliefLatticePart`）と、その溝・窪みに噛み合う水系導出（`heightmapHydrology.ts`）・森林生成（`applyTerrainWoodland`）・3D 崖細分（`NATURAL_CLIFF_CELL_GRADE`）・2D 等高線／崖ケバ描画が揃った。

本設計は同設計書 §9「将来の拡張ロードマップ」の**第 2 段階**として、以下を実現する。

1. **3D ビュー直接スカルプト（全 meshless 文書共通）**:
   - 2D の SVG 描画で局所的な地形編集を行おうとすると、SVG 全体の再構築コスト増大や既存 SVG 基盤を Canvas へ二重化する無理が生じるうえ、崖の迫力や尾根・谷の実見栄えも 2D では把握しづらい。
   - そのため本設計では、**スカルプト操作・水源配置・水位調整は WebGPU 3D ビュー専用**とし（2D 表示中に開始時は自動で 3D ビューへ切替、平面位置合わせ用に「真上視点（Top-down）」ボタンを提供）、2D ビューは既存 SVG 描画のまま確定後の表示・図面用途に専念させる。
   - Terrain モード文書だけでなく、Settlement・`fort`・平坦文書を含む **meshless 生成物すべて共通** で地形を編集できるようにする（`rock-mass` は既定保護＋明示ベイク）。
2. **水源配置と水量に応じた川・湖の物理的形成、および指定標高水没**:
   - ユーザーが凹みや盆地を掘り、任意の地点へ **水源（`VectorWaterSource`）** を配置すると、設定した水量（`discharge`）と地形の凹凸に応じた **Fill-Spill（貯水・蒸発平衡・溢水）水収支モデル** により、少水量なら小さな閉鎖湖、大水量なら窪地を満たして溢水点（`sill`）から川が流れ出し、下流の別の凹みがあれば再び湖を湛えて流れ下る自然な水系を形成する。
   - あわせて、指定標高以下の土地を一括で水面下に沈める **指定標高水没オプション（`floodLevelMeters`）** を提供し、3D 上で半透明の水位プレビューを見ながら海面・湖面高を自在に設定できるようにする。
3. **第 1 段階残課題の解消**:
   - 第 1 段階 §16.4 で記録した `coastal-pass`（テルモピュライ型海岸隘路）の `postOps` クランプ境界の直線的段差を `smoothstep` ブレンドへ改善し、さらに `Smooth` / `Erode` ブラシで任意の箇所を自然化できるようにする。

### 1.2 mesh-first の標高ブラシとの違い

mesh-first（`src/city-editor/controllers/tools/brushes.ts` の `stampElevation`）にはセル単位の `raise` / `lower` / `smooth` ブラシが存在するが、meshless には以下の要件差がある。

| 観点 | mesh-first（`stampElevation`） | meshless 第 2 段階（本設計） |
| --- | --- | --- |
| 地形表現 | 多角形セル `face.properties.elevation` | 連続格子 `129×129` `VectorReliefLatticePart`（Catmull–Rom 補間） |
| 操作画面 | 2D マップ上 | **3D ビュー直接操作**（真上視点あり、2D SVG は確定後に自動反映） |
| ブラシ種別 | `raise` / `lower` / `smooth` の 3 種 | `raise` / `lower` / `smooth` / `flatten` / `steep` / `erode` / `ramp` の 7 種 |
| 水系・崖連携 | 水セルは編集禁止・河川追従なし | 水源配置＋水量連動 Fill-Spill 川/湖形成、指定標高水没、既存河川の谷底再吸着、3D 1 m 急崖細分・森林自動追従 |
| 第 3 段階との連携 | セル標高の直接変更 | 平場・崖・スロープの造形後に手動建物・城郭（局所土工）を載せる土台 |

---

## 2. データモデル・既存ドキュメント互換性と格子正規化方針

### 2.1 `VectorRelief` 拡張とバリデーション互換性（`relief.ts`, `validation/environment.ts`）

既存の `VectorRelief`（`src/city-editor/types/vector/relief.ts`）および `validVectorRelief`（`src/city-editor/generators/vector/validation/environment.ts`）は、`VectorReliefLatticePart` に対して格子点数 `columns * rows <= 65536`、パーツ JSON 文字数 `<= 200,000` 文字を上限としている。標準格子 **`129×129`（`16,641` 点、0.1 m 丸め JSON 約 `80〜95 KB`）** をそのまま使うため、格子の上限値は変更しない。

水源配置と指定標高水没をドキュメントへ保存・読込できるよう、`VectorRelief` にオプショナルフィールド 2 点のみを追加し、既存保存データとの完全後方互換を維持する。

```ts
export interface VectorWaterSource {
  id: string;
  /** 世界座標（m） */
  position: Point;
  /** 水源流量（0.5〜50.0 の無次元水収支単位、既定 5.0） */
  discharge: number;
  /** 種別（湧水 / 上流流入点）。既定 "spring" */
  kind?: "spring" | "inflow";
}
```

- `VectorRelief` への追記（すべてオプショナル）：
  - `waterSources?: VectorWaterSource[]`（最大 16 個。`position` は有限点、`discharge` は `0.1 <= discharge <= 200`）
  - `floodLevelMeters?: number`（指定標高以下を水没させる基準水位。`-80 <= floodLevelMeters <= 450`、未指定時は無効）
- `validVectorRelief`（`src/city-editor/generators/vector/validation/environment.ts`）:
  - 許可キー一覧へ `"waterSources"` と `"floodLevelMeters"` を追加し、上記の型・有限値・個数・値域を検証する（未指定時は従来通り通過）。

### 2.2 文書状態別の格子確保ルール（`ensureSculptableLattice`）

meshless で生成した文書すべてで共通にスカルプトできるよう、ドキュメントの `environment.relief` 構成に応じて以下のルールで編集対象の単一 `129×129` `VectorReliefLatticePart` を確保する（閲覧・待機中だけではドキュメントを変更せず、**最初のストロークまたは操作確定時にのみ**適用・履歴記録する）。

1. **Terrain モード文書（`parts` が単一の `129×129` `VectorReliefLatticePart` の場合）**:
   - そのまま対象の `VectorReliefLatticePart` を直接編集する。
   - `relief.ts` の `reliefHeightFunction` にある単一格子高速評価パス（`parts.length === 1 && parts[0].kind === "lattice" && !earthworks.length`）が維持され、描画性能を損なわない。
2. **平坦文書（`environment.relief` 未設定、または `parts` が空の場合）**:
   - `TERRAIN_STANDARD_GRID_SIZE = 129`、`extentMeters = doc.frame.extentMeters`、全点 `0 m` の `VectorReliefLatticePart` を生成し、`VectorRelief`（`version: 1`, `source: "settings"`, `seed: 1`, `earthworks: []`）を新設する。
3. **複合パーツ文書（`preset`・`PointTerrainPart`・`castle-landform`・FMG `17×17` 粗格子・`fort` の `33×33 + 65×65` 等を含む場合）**:
   - `rock-mass` 以外の軟質地形パーツ群を `naturalReliefHeight` で評価して `129×129` 単一格子へリサンプリング統合（ベイク）し、元の軟質パーツ群をその単一格子へ置換する。
   - **岩体（`rock-mass`）の保護**: `VectorReliefRockMassPart` は 1 m 急崖精度を保持するため既定では自動統合せずそのまま残す。ただし `naturalReliefHeight` では `rock-mass` が `max` 合成されるため、岩体の頂部直下では格子を下げても岩体が上に残る。パネル上の情報ステータスに「岩体（`rock-mass`）は保護されています」と表示し、必要な場合のみ折りたたみ内の明示ボタン **「岩体を格子へ統合（Bake rock masses）」** で `rock-mass` も `129×129` 格子へ焼き込んでから削除できるようにする。

### 2.3 標高値域・丸め規約・要約更新・履歴

- **値域クランプ**: スカルプト演算後、確定前に全格子点を `MIN_SCULPT_ELEVATION_METERS = -80` m 〜 `MAX_SCULPT_ELEVATION_METERS = 450` m へクランプする。
- **精度丸め**: 保存サイズ抑制と JSON 安定化のため `Math.round(h * 10) / 10 || 0`（`0.1 m` 刻み、`-0` 正規化）で `elevationsMeters` へ格納する。
- **`terrainSummary` 同期**: `doc.context.terrainSummary` が存在する場合、確定時に `classifyReliefRange`（`minElevationMeters`, `maxElevationMeters`, `reliefClass`）を再計算して更新する（`archetype` は元の生成由来として保持する）。
- **履歴管理（`VectorDocumentHistory`）**: ドラッグ中は作業用の `Float32Array` のみを更新して履歴を汚さず、`pointerup` 確定時に変更があった場合のみ 1 ストローク = 1 `commit(nextDoc, label)` として積む。確定前に `assertVectorDocument(nextDoc)` を必ず通す。

---

## 3. 地形スカルプトブラシ体系（7 種）と演算仕様

### 3.1 型定義（`src/city-editor/generators/vector/editing/terrainSculpt.ts`）

```ts
export const TERRAIN_BRUSH_KINDS = [
  "raise",
  "lower",
  "smooth",
  "flatten",
  "steep",
  "erode",
  "ramp"
] as const;

export type TerrainBrushKind = (typeof TERRAIN_BRUSH_KINDS)[number];
export type TerrainBrushFalloff = "smooth" | "sharp" | "plateau";
export type TerrainFlattenMode = "both" | "raise-only" | "lower-only";

export interface TerrainBrushSettings {
  /** ブラシ種別。既定 "raise" */
  kind: TerrainBrushKind;
  /** 影響半径（m）。範囲 15〜250、既定 60 */
  radiusMeters: number;
  /** 強度（0.1〜1.0）。既定 0.45 */
  strength: number;
  /** 減衰カーブ。既定 "smooth" */
  falloff: TerrainBrushFalloff;
  /** 平坦化目標高の決定方法。既定 "auto"（pointerdown 地点の標高） */
  flattenTargetMode: "auto" | "fixed";
  /** 固定標高モード時の目標標高（m）。既定 20 */
  flattenTargetMeters: number;
  /** 平坦化の適用方向。既定 "both" */
  flattenMode: TerrainFlattenMode;
  /** 既存静水域（waterLevels 以下）のセルを保護するか。既定 false */
  preserveWater: boolean;
}
```

### 3.2 減衰カーブ（`falloffWeight(t, falloff)`）

ブラシ中心からの正規化距離 `t = clamp(dist / radiusMeters, 0, 1)` に対し、重み `w`（`[0, 1]`）を以下で求める。

| `falloff` | 式 | 用途・特徴 |
| --- | --- | --- |
| `"smooth"`（既定） | `1 - smoothstep(t)`（`3t² - 2t³` の反転） | 稜線や丘を滑らかに盛り上げ・削り込む標準カーブ |
| `"sharp"` | `(1 - t)²` | 頂峰の尖らせや狭い溝・湖盆の芯出し |
| `"plateau"` | `t <= 0.6 ? 1 : 1 - smoothstep((t - 0.6) / 0.4)` | 中心 `60%` を均一最大強度に保ち、城郭用の平場・湖底・道幅を確保 |

### 3.3 各ブラシの演算仕様

1 ダブ（`applyBrushDab`）は格子上の影響 BBox 内のセルのみを走査する（`129×129` 上で 1 ダブあたり約 `20〜900` セル、`<= 0.3 ms`）。`stepFactor` はストローク補間間隔に対する重み係数（連続ドラッグの二重加算抑制、単発クリック時は `1.0`）。

| `kind` | 日本語名 | 演算・アルゴリズム要点 | 主な用途 |
| --- | --- | --- | --- |
| `raise` | 隆起 | `h' = h + MAX_DELTA_METERS * strength * w * stepFactor`（`MAX_DELTA_METERS = 12 m`）。`Shift` 押下時は一時的に `lower` へ反転 | 尾根・堤防の嵩上げ、曲輪の土塁・独立丘の造形 |
| `lower` | 掘削 | `h' = h - MAX_DELTA_METERS * strength * w * stepFactor`。`Shift` 押下時は一時的に `raise` へ反転 | **湖用の凹み・堀切・谷底の掘り下げ**、海岸湾入の切り込み |
| `smooth` | 平滑 | 影響範囲内の各セルに対し、近傍 `3×3` ガウシアン重み（中心 `4`、上下左右 `2`、斜め `1`、合計 `16`）による平均 `avg` を計算し、`h' = mix(h, avg, clamp(strength * 0.75 * w * stepFactor, 0, 0.85))` | 不自然な段差（`coastal-pass` 境界等）や鋭角ノイズの緩和 |
| `flatten` | 平坦化 | 目標標高 `target`（`auto` 時はストローク開始点 `pointerdown` の連続補間標高、`fixed` 時は `flattenTargetMeters`）に対し、`alpha = clamp(strength * 0.85 * w * stepFactor, 0, 0.95)` で `mix(h, target, alpha)`。`flattenMode === "raise-only"` は `h < target` のみ、`"lower-only"` は `h > target` のみ適用 | 山城の主郭・二の郭の平場造成、湖底や河岸段丘の作成 |
| `steep` | 崖立て | ブラシ円内の重み付き平均標高 `mean` を求め、各セルの偏差 `d = h - mean` を `d' = d * (1 + gain * w)`（`gain = strength * 0.6 * stepFactor`）で押し広げるコントラスト強調を適用し、同時に局所勾配が `MAX_SCULPT_SLOPE = 3.5`（約 `74°`）を超えないよう近傍クランプでスパイク発振を防ぐ | 斜面を急峻化し、`NATURAL_CLIFF_CELL_GRADE >= 1.0` 超の岩肌崖を出現させる |
| `erode` | 局所侵食 | ブラシ影響 BBox＋余白 `2` セルの局所領域で軽量熱侵食（安息角 `talusSlope = 0.95` を超える土砂を急斜面から下流セルへ移動、2 反復）＋微小 fBm 揺らぎ（`fbm2d` 振幅 `1.2 m * strength`）を `w` でブレンド適用 | 人工的に平坦化・隆起した面を自然な岩崖・崖錐（タラス）へ馴染ませる |
| `ramp` | スロープ造成 | ストローク始点 `A`（標高 `hA`）から現在終点 `B`（標高 `hB`）への線分上で、最近接パラメータ `t ∈ [0, 1]` と直角距離 `d` を算出。目標標高 `target(t) = mix(hA, hB, t)` へ幅 `radiusMeters`（減衰 `falloff`）で補間。ドラッグ中は**元格子スナップショット**に対して適用し、始終点変更による多重上書きを防ぐ | 登城路の連続スロープ、峠道、**上流→下流へ単調降下する河川谷筋や溢水路の掘り直し** |

### 3.4 ストローク補間・水域保護・一括補助操作

- **連続補間（`applyBrushStrokeSegment`）**: `raise` / `lower` / `smooth` / `flatten` / `steep` / `erode` は、前回ダブ座標 `prev` から現在座標 `curr` までの距離 `dist` を `step = Math.max(grid.spacingMeters * 0.35, settings.radiusMeters * 0.15)` で分割し、各中間点へ `stepFactor = clamp(step / (settings.radiusMeters * 0.5), 0.25, 1.0)` でダブを連続適用する。
- **`ramp` のドラッグ処理**: 開始時の作業格子（`strokeBaseElevations`）を保持し、`pointermove` のたびに `strokeBaseElevations` をコピーして `A → B` 全体へ 1 回スロープ整形を掛ける。
- **水域保護（`preserveWater`）**: 有効時は開始時に既存静水域セル（`waterLevels` 以下の水域ポリゴン内）を `waterMask` として構築し、該当セルの変更をスキップする。
- **一括補助操作（折りたたみ内）**:
  - `applyGlobalTerrainSmooth(doc, strength)`: 全体 1 パスの穏やかな平滑化。
  - `applyGlobalTerrainErode(doc, strength)`: `applyHeightmapErosion`（水理 2 回＋熱 2 回、MFD あり）を軽量適用。

---

## 4. 水源配置・指定標高水没・水系再計算（`terrainHydrology.ts`）と森林追従設計

スカルプトで凹みや谷を作り変えた後、**水源の配置・水量調整**、**指定標高以下の水没**、および **水系再計算** によって河川・湖・海・森林を新しい起伏へ追従させる。

### 4.1 指定標高以下の水没オプション（`floodLevelMeters`）

- `floodLevelMeters !== undefined` のとき、高さが `h <= floodLevelMeters` であるすべての格子セルを水域候補として抽出する。
- 第 1 段階の `extractStandingWaterBodies` を用い、外周境界へ接する成分は **海（`sea`）**、内陸の閉鎖凹地成分は **湖（`lake`）** として Marching Squares でポリゴン化（中島 hole 含む）し、`doc.site.water` と `relief.waterLevels[id] = floodLevelMeters` へ格納する。
- 3D ビューで水没標高スライダーをドラッグしている間は、リアルタイムで半透明の基準水面プレーン（`y = floodLevelMeters`）を表示し、どの盆地や低地が水没するかを視覚確認してから適用できる。

### 4.2 水源配置（`VectorWaterSource`）と水量連動 Fill-Spill 川・湖シミュレーション

ユーザーが凹みを用意して水源を配置したとき、「地形の起伏」と「水源から流入する水量（`discharge`）」によって物理的・直感的に川や湖が形成されるアルゴリズム（`simulateWaterSourcesHydrology`）を `terrainHydrology.ts` に実装する。

#### (1) 流下・貯水・蒸発平衡・溢水（Fill-Spill）アルゴリズム

1. **基準静水域の確定**: まず `floodLevelMeters`（指定時のみ）による水没セル群 `baseWaterMask` を初期水位 `baseWaterLevels` とともに確定する。
2. **各水源からの流下トレース**:
   - 各 `VectorWaterSource` の格子セルから D8 最急降下方向へ 1 セルずつ流下し、流路セルごとに流量 `Q` を加算する。
   - **海・外周・既存水没水域への到達**: そのまま到達点で終端となり、辿った経路が **河川** となる（複数水源が途中で合流した場合は合流後の下流区間で `Q` が合算される）。
   - **局所凹み（窪地底）での停滞**: 下り先がない極小点（`sink`）に達した場合、そのセルを起点として凹みへ水が溜まり始める。
3. **凹みの貯水・水収支判定（最小ヒープによる Fill-Spill）**:
   - 窪地底から最小ヒープ（Priority-Queue）で周囲の低いセルを標高昇順に水面下へ取り込んでいき、各水位 `w` における湛水セル数 `N(w)`（湛水面積 `A(w) = N(w) * spacingMeters²`）と、現在の窪地の縁の最低点（溢水点 `sill`、`h_sill`）を逐次追跡する。
   - 凹みへの総流入量 `Q_in` に対し、湖面面積に比例する蒸発・浸透損失を `Q_evap(w) = A(w) * EVAP_RATE_PER_M2`（例: `spacingMeters = 9.375 m` 基準で、流量 `1.0` が約 `3,500 m²`＝約 40 セル［直径 ~67 m］の閉鎖湖、流量 `10.0` が約 `35,000 m²`＝約 400 セル［直径 ~210 m］の湖で平衡する定数設計）と定義する。
   - **分岐 A — 蒸発平衡（閉鎖湖 / Endorheic Lake）**:
     - `h_sill` へ達する前に `Q_evap(w) >= Q_in` となった場合、その平衡水位 `w_eq` で湛水が止まる。**流出河川は生じず、流入量に応じた大きさの閉鎖湖のみが形成される**。
     - 同じ凹みのままユーザーが水源の `discharge` を増やすと `w_eq` が上がって湖が広がり、減らすと湖が縮む。
   - **分岐 B — 溢水（通過湖 / Exorheic Lake）**:
     - `h_sill` まで溜めてもなお `Q_in > Q_evap(h_sill)` である場合、湖は窪地の縁まで満杯（水位 `h_sill`）になって溢れ出し、残余流量 `Q_out = max(0.5, Q_in - Q_evap(h_sill))` が `sill` セルから下流の D8 最急降下経路へ **流出河川** として流れ出す。
     - 下流の途中に別の凹みがあれば、再び同じ Fill-Spill 判定で第 2 の湖を作り、さらに溢れれば第 2 の流出河川が続く。
4. **複数水源の合流・反復収束**:
   - 複数の水源が同じ窪地（または先行形成された湖）へ注ぐ場合、単発順に処理すると先の湖が後続水源の流入量を知れないため、**最大 3 パスの収束ループ**（前パスで確定した湖への全流入量を合算して再充填）を回す。`129×129` 格子上での全 3 パス合計時間は `5〜15 ms` 程度に収まり、完全に決定論的な結果が得られる。
5. **ポリゴン化と流量比例川幅**:
   - 確定した各湖成分（`minLakeAreaMeters2 >= 400 m²` 程度の小池も許容して小水量水源の反応を見やすくする）を Marching Squares でポリゴン化し、`doc.site.water`＋`relief.waterLevels` へ出力する。
   - 確定した各流路（同じ合流先へ至る重複区間はトポロジ統合）を `heightmapHydrology.ts` のサブセル谷底吸着＋3 次ベジェ化へ通し、**川幅（半幅 `halfWidthMeters`）を流量 `Q` の平方根に比例**させて算出する：
     - `halfWidth = clamp(1.2 + Math.sqrt(Q) * 1.45 * riverWidthScale, 1.5, 22.0)`（上流→下流の合流で段階的に拡幅）。
   - 湖面と河川の交点・流入端・流出端は、湖ポリゴン境界上へ接続し、湖面内部を無意味に横切る河川線は分割・終端処理する。

### 4.3 再計算オプション型定義と 4 つの河川モード（判断 3・4 確定）

```ts
export type TerrainHydrologyRiverMode =
  | "from-sources"
  | "retrace-existing"
  | "drainage"
  | "keep-rivers";

export interface TerrainHydrologyRecalcOptions {
  /** 指定標高水没（undefined 時は解除、数値時は h <= floodLevelMeters を水没） */
  floodLevelMeters?: number;
  /** 海・湖ポリゴンを heightmap から再抽出するか。既定 true */
  updateStandingWater: boolean;
  /** 高地窪地を湖として抽出する最小深さ（m）。未指定時は既存湖あり時 2.5、なし時 undefined */
  minDepressionDepthMeters?: number;
  /** 河川の更新方針 */
  riverMode: TerrainHydrologyRiverMode;
  /** riverMode === "drainage" 時の目標河川本数（0〜2）。既定 1 */
  riverCount: 0 | 1 | 2;
  /** 川幅倍率（0.5〜2.0）。既定 1.0 */
  riverWidthScale: number;
  /** riverMode === "retrace-existing" 時の探索帯半幅（m）。既定 64 */
  guideSearchHalfWidthMeters?: number;
  /** 森林を新地形・新水系に合わせて再生成するか。既定 true */
  updateWoodland: boolean;
}
```

- **モード選択の既定値ロジック**:
  1. `relief.waterSources?.length` が 1 以上 → 既定 `"from-sources"`（水源 Fill-Spill シミュレーション＋`floodLevelMeters` 水没）。
  2. 水源がなく、既存の自動河川（`role === "river" && origin === "automatic" && editPolicy !== "fixed"`）がある → 既定 **`"retrace-existing"`**（既存流路をガイドに新谷底へ再吸着、判断 3 確定）。
  3. 水源も既存自動河川もない → 既定 **`"drainage"`**（Priority-Flood 自然集水、または `floodLevelMeters` のみ）。
  4. ユーザーが既存河川を変えたくない場合 → **`"keep-rivers"`**（静水域のみ更新）。
- **保護契約と都市文書での扱い（判断 4 確定）**:
  - `origin === "manual"` または `editPolicy === "fixed"` の手動／固定河川は、すべてのモードで**絶対に削除・上書きしない**（自動河川のみ差し替え）。
  - 水系再計算時は `relief.channelMode = "follow-heightmap"`、静水域あり時は `relief.shoreMode = "heightmap-level"`・`relief.waterLevels` を同期し、スカルプトした崖や河岸が `1:6` の強制緩斜面で削られないようにする。
  - `doc.urban`・市壁・橋梁（`connections.bridges`）を持つ都市文書では、水系再計算の実行を既定で無効化（または警告・明示確認付き制限）し、水没や水辺の城壁違反（`wallWaterViolations`）を防ぐ。また `assertVectorDocument` 失敗時はロールバックしてステータス通知する。
- **自動水系追従トグル**:
  - `autoUpdateHydrology`（既定 `false`）を ON にすると、3D スカルプトの `pointerup` 確定直後に上記の水系・森林再計算を自動実行する（凹みを掘る・土手を切るたびに川と湖が即座に追従）。

### 4.4 森林追従と `coastal-pass` クランプ境界の自然化

- `src/city-editor/generators/vector/generation/terrainGeneration.ts` の `applyTerrainWoodland` と `classifyReliefRange` を `export` し、`terrainHydrology.ts` / `terrainSculpt.ts` から再利用する。
- `doc.environment.forest` の設定（`mode`, `density`）を引き継ぎ、急崖（勾配 `>= 0.7`）や新水域を避けて森林を自動再生成する（`mode === "off"` 時は変更しない）。単独の「森林のみ再計算」ボタンも提供する。
- **第 1 段階 §16.4 所見の付随修正**: `src/city-editor/generators/vector/terrain/terrainArchetypes.ts` の `coastal-pass` `postOps` におけるハードクランプ境界を `smoothstep` ブレンドへ改め、直線的段差線を解消する。

---

## 5. 3D ビュー直接スカルプトとリアルタイムプレビュー設計

### 5.1 2 段階レンダリング方針（3D 専用・2D Canvas 化なし）

2D SVG でのライブ編集や Canvas 化は行わず、3D ビュー（WebGPU `view3d.ts`＋`scene3d.ts`）上で直接スカルプトする。ドラッグ中のフル `vectorRenderData`（`37〜285 ms`）実行を避けるため、以下の 2 段階で描画する。

```text
[pointerdown (3D ビュー左ボタン)]
  └─ Raycaster で model.ground 上のヒット座標を取得
  └─ doc の格子から作業用 Float32Array (129×129) を複製（1回のみ）
  └─ waterMask / strokeBaseElevations / flattenTarget を準備
      │
[pointermove]（rAF スロットル、目標 <= 8 ms / frame）
  ├─ 1. 作業用 Float32Array へブラシ適用（< 0.3 ms）
  ├─ 2. sculptPreview.ts が影響 BBox 内の ground.geometry 頂点 Y・法線・勾配色だけを直接パッチ
  └─ 3. 3D ブラシリング（Terrain 表面追従）とカーソル標高/勾配を更新
      │
[pointerup]
  └─ 変更ありなら 0.1 m 丸め＆クランプ → commitSculptedGridToDocument → session.history.commit()
  └─ autoUpdateHydrology が ON なら続けて水系＋森林再計算を実行
  └─ scene.update(vectorRenderData) で 1 m 急崖細分・森林樹木高さ・影 (relight) を完全反映
      （2D へ戻せば通常通り SVG に確定結果が描画される）
```

### 5.2 3D ライブ頂点パッチとオーバーレイ（`sculptPreview.ts`, `view3d.ts`, `scene3d.ts`）

1. **真上視点（Top-down）カメラボタン（`VectorPresentationPanel.ts` / `VectorTerrainSculptPanel.ts`）**:
   - 3D ビューでも 2D 地図のような平面的な位置合わせや水源配置がしやすいよう、ワンクリックで現在の注視点の真上（極角ほぼ `0°`）から見下ろす `frameTopDown()` を `view3d.ts` へ追加する。
2. **2D→3D 自動切替**:
   - 2D ビュー表示中にユーザーが「3D でスカルプト開始」または「水源を配置」を押した場合、自動的に 3D ビューへ切り替えてからツールを有効化する。
3. **3D オーバーレイ要素（`src/city-editor/renderers/vector/sculptPreview.ts`）**:
   - **3D ブラシリング**: `radiusMeters` に合わせた円周リング（および `plateau` 内周リング、`ramp` 時の始点→終点方向帯）を地形表面に沿わせて描画。
   - **3D 水源マーカー**: 配置済み `VectorWaterSource` ごとにピン／波紋リングを描画（クリック選択・流量に応じたサイズ表現）。
   - **3D 水没基準面プレビュー**: `floodLevelMeters` が有効、または水没標高スライダーを操作中のとき、半透明青の水平プレーン（`y = floodLevelMeters`）をリアルタイム表示して水没域を直感的に見せる。
4. **3D 局所頂点パッチ**:
   - `scene3d.ts` の `ground.geometry` について、ドラッグ開始時は元の配列または補間対象領域を参照し、影響半径内の頂点だけ `sampleLatticeHeight` で `y` を更新、隣接頂点との勾配差から簡易法線・岩肌色（`earthOrRock`）を局所再計算して `needsUpdate = true` とする。
   - 樹木・建物は `pointerup` 後の `scene.update(vectorRenderData)` で新しい地盤高さへ再配置される。
5. **カメラ操作との共存**:
   - スカルプトまたは水源配置モードが **ON** のとき：`OrbitControls.mouseButtons.LEFT` を無効化し（`Alt` 押下時は一時的に回転復帰）、**左ドラッグ＝スカルプト（または左クリック＝水源配置）**、**右ドラッグ／中ドラッグ／`Alt`＋左ドラッグ＝カメラ回転・パン**、**ホイール＝ズーム** とする。
   - モードが **OFF** のときは従来のカメラ操作に戻る。

---

## 6. UI / UX 設計（`TOOLS > Terrain` タブ統合とツール排他制御）

### 6.1 `TOOLS` ウィンドウへの配置

`VectorEditorPage.ts`（L660-671）の `TOOLS` ウィンドウタブ先頭に **`Terrain`** を追加する。

```text
TOOLS ウィンドウタブ:
[ Terrain ] [ Roads ] [ Objects ] [ Markets ] [ Ships ] [ Landmarks ] [ Ledger ]
```

### 6.2 `VectorTerrainSculptPanel.ts` のレイアウト

```text
┌─ TOOLS ───────────────────────────────────────────────┐
│ [Terrain] [Roads] [Objects] [Markets] [Ships] ...     │
├───────────────────────────────────────────────────────┤
│ [ Sculpt in 3D: ON / OFF ]   [ Top-down View ]        │
│ Cursor: 42.3 m (slope 0.42)                           │
│                                                       │
│ Brush                                                 │
│   [Raise] [Lower] [Smooth] [Flatten]                  │
│   [Steep] [Erode] [Ramp]                              │
│                                                       │
│ Radius (m)    [────●────]  60 m                       │
│ Strength      [───●─────]  0.45                       │
│ Falloff       [ Smooth / Sharp / Plateau ▾ ]          │
│                                                       │
│ ── Flatten 設定（Flatten 選択時のみ表示） ──          │
│   Target      [ Auto (pick on click) ▾ / Fixed ]      │
│   Elevation   [ 20.0 ] m                              │
│   Direction   [ Both ▾ / Raise only / Lower only ]    │
│                                                       │
│ [✓] Preserve standing water (sea / lakes)             │
│ Shortcut: Shift = Invert Raise/Lower, [ / ] = Radius  │
│                                                       │
│ ── Water Sources & Flooding ───────────────────────── │
│   [ Place water source ]   Sources: 1 / 16            │
│   Selected: source-1  Discharge [───●──] 5.0 [Delete] │
│   [ ] Flood below elevation  [──●───]  0.0 m          │
│                                                       │
│ ── Hydrology & Woodland ───────────────────────────── │
│   River mode  [ From water sources ▾ / Retrace / ... ]│
│   Rivers      [ 1 ▾ ]   Width [ 1.0 ]                 │
│   [✓] Update sea/lakes   [✓] Update woodland          │
│   [ ] Auto-update hydrology after sculpt              │
│   [ Recalculate Hydrology ]  [ Update Woodland Only ] │
│                                                       │
│ ▸ Quick Terrain Ops (Smooth All / Erode All / Bake)   │
│ Status: Ready                                         │
└───────────────────────────────────────────────────────┘
```

### 6.3 操作性・ショートカットとツール排他調停

- **ショートカット**:
  - `[` / `]`: ブラシ半径を `-10 m` / `+10 m` 増減。
  - `Shift` キー押下中: `Raise` ⇄ `Lower` を一時反転（HUD 表示も追従）。
  - `Alt` キー押下中: 一時的に 3D カメラ回転へ切替。
  - `Escape`: ドラッグ中はストローク破棄、待機中はスカルプト／水源配置モード OFF。
- **ツール間排他調停（`VectorEditorPage.ts`）**:
  - 統一された排他調停（`deactivateMapTools(except)`）を設け、スカルプト／水源配置を ON にした時は `Objects` の配置待機、`Landmarks` の座標ピック待機、`Roads` の描画モードを自動解除し、逆に他ツールを開始した時はスカルプト／水源配置を自動 OFF にする。

### 6.4 多言語化（i18n）

- `src/i18n/locales/editors.en.json` および `src/i18n/locales/editors.ja.json` に `cityEditor.vector.terrainSculpt.*` を追加し、`lint:i18n` 指摘 0 件を守る。

---

## 7. 計測指標と検証基準

単体・結合テストおよびブラウザ検証において、以下の定量基準をすべて満たすことを合格条件とする。

| 指標名 | 定義 | 合格基準 |
| --- | --- | --- |
| `brushDabComputeMs` | 129×129 格子上での 1 ダブ演算時間（全 7 種ブラシ） | **最大 `<= 1.0 ms`** |
| `preview3dFrameMs` | 3D ドラッグ中の局所頂点パッチ更新時間 | **平均 `<= 5 ms`、最大 `<= 8 ms`** |
| `waterSourceFillSpillMs` | 複数水源＋窪地貯水・蒸発平衡・溢水シミュレーション単体時間 | **最大 `<= 30 ms`** |
| `hydrologyRecalcMs` | 水系＋森林再計算の合計所要時間 | **中央値 `<= 60 ms`、最大 `<= 120 ms`** |
| `docValidationErrors` | スカルプト・水源・水没・水系再計算後の `validateVectorDocument(doc)` エラー数 | **0 件**（全ケース） |
| `reliefJsonChars` | 連続スカルプト・水系再計算後の `JSON.stringify(doc.environment.relief).length` | **`<= 150,000` 文字**（`200,000` 上限内） |
| `retraceThalwegOffsetMeters` | `omega-meander` 等で谷を横方向 `20〜30 m` 掘り直した後の `retrace-existing` 谷底ずれ | **平均 `<= 1.5 m`**、単調降下 **100%** |
| `waterSourceFillSpillBehavior` | 窪地へ配置した水源で、少水量時に閉鎖湖（流出なし）、大水量時に溢水点から流出河川が形成され、かつ全流出河川が単調降下すること | **100% 成立** |
| `undoRedoIntegrity` | 1 ストローク／1 水源・水系操作＝履歴 1 件、Undo 実行後の標高・水源・河川・森林復元一致率 | **100%**（完全一致） |
| `manualRiverPreservation` | `origin === "manual"` または `editPolicy === "fixed"` 河川の水系再計算後残存率 | **100%** |

---

## 8. 段階的な実装計画（Phase S0〜S4）

| Phase | 内容 | 主な対象ファイル | 完了基準 |
| --- | --- | --- | --- |
| **S0** | コア地形スカルプトエンジン・全 meshless 文書共通格子正規化 | `editing/terrainSculpt.ts`, `terrainSculpt.test.ts` | 7 種ブラシ、ストローク補間、減衰 3 種、`preserveWater`、複合パーツ統合（`rock-mass` 保護/明示ベイク）、`0.1 m` 丸め・範囲クランプ・`validateVectorDocument` 0 件の単体テスト合格 |
| **S1** | `VectorRelief` 拡張・水源 Fill-Spill・指定標高水没・水系/森林再計算・`coastal-pass` 自然化 | `types/vector/relief.ts`, `validation/environment.ts`, `editing/terrainHydrology.ts`, `terrainGeneration.ts`, `terrainArchetypes.ts`, `terrainHydrology.test.ts` | `from-sources`（少水量閉鎖湖・大水量溢水河川・合流拡幅）・`floodLevelMeters`・`retrace-existing` / `drainage` / `keep-rivers`、手動河川 100% 保護、森林追従、`coastal-pass` 自然化のテスト合格 |
| **S2** | 3D ビュー直接スカルプト・ライブ頂点パッチ・3D オーバーレイ・真上視点 | `renderers/vector/sculptPreview.ts`, `view3d.ts`, `scene3d.ts`, `VectorPresentationPanel.ts`, `sculptPreview.test.ts` | 3D レイキャストによる左ドラッグスカルプト＋右/中/`Alt` カメラ操作、頂点パッチ `<= 8 ms`、ブラシリング・水源マーカー・水没基準面プレーン・真上視点、確定時 1 m 急崖細分整合を確認 |
| **S3** | `TOOLS > Terrain` UI 統合（2D→3D 自動切替・水源・水没・自動再計算）・排他調停・i18n | `VectorTerrainSculptPanel.ts`, `VectorEditorPage.ts`, `editors.*.json`, `VectorTerrainSculptPanel.test.ts` | `TOOLS > Terrain` で 7 種ブラシ・水源配置/流量変更・水没標高・水系再計算・Undo/Redo・他ツール排他が動作し、`lint:i18n` 指摘 0 件かつ UI テスト合格 |
| **S4** | 結合監査・パフォーマンス実測・Playwright Chrome 3D 目視確認・設計書完了記録 | CLI 計測テスト、Playwright ブラウザ検証、本設計書 | §7 全指標合格、Playwright での 3D スカルプト・凹み＋水源＋水量変化・水没スライダー・確定後 2D 切替の目視確認、`npm run lint` および関連テスト全通過、結果を本書へ追記 |

---

## 9. 第 3 段階への接続

本第 2 段階で整備した 3D 直接スカルプト・水源配置・水系再計算基盤は、ロードマップ第 3 段階（地形上への手動城郭・建物配置と `fort` 連携）へ次のように接続される。

1. **平坦化・崖切り出しの直結活用**: ユーザーが `Flatten` と `Steep` で造成した山頂平場や段丘の上に、`TOOLS > Objects` や将来の城壁・門配置ツールで建造物を置く際、第 3 段階では建物 footprint 直下に最小限の `earthworks.platform` / `road-grade` を自動生成して傾斜へフィットさせる。
2. **建造物配置時の整合検査**: スカルプトや水源・水没・水系再計算により既存の配置物・道路が急崖や水域に掛かった場合、第 3 段階で配置物側の高さ再投影・水没警告・道路路面追従を提供する。
3. **`fort` 側への Terrain-First 展開**: 第 2 段階の「格子確定 → 地形検証 → 水系/森林追従」の分離構造を土台に、将来的に `settlementGroup === "fort"` でも地形と谷筋を先に確定してから城郭を据える統合パイプラインへ発展させる。

---

## 10. 確定した設計判断（2026-12-18）

2026-12-18、ユーザー確認により設計判断 1〜4 および追加要件を以下の通り確定した。

### 判断 1: スカルプト操作の操作画面（3D 専用化と 2D Canvas 化見送り）

- **確定（3D 専用案）**: スカルプト・水源配置・水位調整の操作は **3D ビュー専用** とし、2D SVG の Canvas 化や 2D ライブスカルプトは実装しない。
  - 理由: 2D SVG 上での局所編集は全体再描画や Canvas との二重実装を招き保守・性能面で不利であり、かつ崖や起伏の実際の見栄えは 3D でしか判断できないため。2D 表示中にスカルプトや水源配置を開始した際は自動で 3D ビューへ切り替え、平面位置合わせが必要な場面向けに 3D ビューの「真上視点（Top-down）」ボタンを提供する。

### 判断 2: Terrain モード以外の文書（Settlement / `fort` / 平坦）でのスカルプト対象化

- **確定（案 A）**: meshless で生成するものすべて共通でスカルプト可能とする（単一 `129×129` 格子は直接編集、平坦文書は `129×129` 格子を新設、複合軟質パーツは `129×129` 単一格子へ統合、`rock-mass` は既定保護しつつ明示ボタンでベイク可能）。

### 判断 3: 水系再計算の河川モードと水源・指定標高水没の統合

- **確定（案 A＋水源配置・指定標高水没拡張）**:
  - 水源（`VectorWaterSource`）が配置されている場合は、地形の凹凸と水量（`discharge`）による **Fill-Spill モデル**（少水量で蒸発平衡の閉鎖湖、大水量で `sill` 溢水による流出河川、合流時の流量合算・川幅拡幅）で川と湖を形成する。
  - 水源が未配置で既存自動河川がある場合は **`"retrace-existing"`（谷底再吸着）** を既定とし、`"drainage"`（自然集水）および `"keep-rivers"`（静水域のみ更新）も選択可能とする。
  - あわせて **指定標高以下を水没させる `floodLevelMeters` オプション**（3D 半透明水位プレビュー付き）を備える。

### 判断 4: 都市・建造物がある文書（`doc.urban` あり）での水系再計算の扱い

- **確定（案 A）**: `doc.urban`・市壁・橋梁を持つ都市文書では水系再計算を既定無効（または警告・明示確認付き制限）とし、スカルプト（起伏調整）および「森林を再計算」は利用可能とする。

---

## 11. Phase S0 実装・検証記録（2026-12-18）

### 11.1 実装内容

1. **共通ヘルパの公開（`src/city-editor/generators/vector/generation/terrainGeneration.ts`）**:
   - `classifyReliefRange` および `applyTerrainWoodland` に `export` を付与し、スカルプト確定時の `terrainSummary` 再計算および後続の水系再計算から再利用できるようにした。
2. **コア地形スカルプトエンジンの新設（`src/city-editor/generators/vector/editing/terrainSculpt.ts`）**:
   - **7 種ブラシ演算**: `applyBrushDab`（`raise`・`lower`・`smooth`［`3×3` ガウシアン］・`flatten`［`auto`/`fixed`、`both`/`raise-only`/`lower-only`］・`steep`［局所平均からのコントラスト強調＋`MAX_SCULPT_SLOPE = 3.5` クランプ］・`erode`［局所熱侵食 2 反復＋`fbm2d` 岩肌揺らぎ］）、`applyBrushStrokeSegment`（連続ドラッグ補間）、`applyTerrainRamp`（2 点スロープ／谷筋造成、開始時格子 `baseElevations` 基準で冪等）を実装した。
   - **減衰カーブとカーソルサンプリング**: `falloffWeight`（`smooth` / `sharp` / `plateau`）、`normalizeBrushSettings`、`sampleHeightmapGrid`（クランプ付き Catmull–Rom 補間）、`sampleSculptCursorInfo`（連続標高・勾配・水域判定）、`buildStandingWaterMask`（静水域セル保護マスク）を実装した。
   - **全 meshless 文書共通格子正規化と確定**: `extractSculptableGrid` により、Terrain 文書（単一 `129×129` 格子）は直接複製、平坦文書は `129×129` 新規作成、複合軟質パーツは `naturalReliefHeight` で `129×129` 統合（`rock-mass` は保護）とした。`commitSculptedGridToDocument`（`[-80, 450] m` クランプ、`0.1 m` 丸め、`terrainSummary` 再集計、`commitVectorBeside` による履歴・検証保証）、`bakeRockMassesToLattice`、`applyGlobalTerrainSmooth`、`applyGlobalTerrainErode` を実装した。

### 11.2 検証結果

- **新設単体テスト** [terrainSculpt.test.ts](../../src/city-editor/generators/vector/editing/terrainSculpt.test.ts)（全 10 テスト）:
  - 減衰カーブ 3 種と設定正規化、`raise` / `lower` / `invert` 対称性、`smooth` 段差平滑、`flatten`（`auto`/`fixed`/`raise-only`/`lower-only`）、`steep` 連続適用時の非スパイク性、`erode` 局所侵食、`ramp` 単調傾斜と冪等性、長距離ストローク連続性と `preserveWater` 保護、Terrain・平坦・複合＋`rock-mass` 各文書での抽出/確定/ベイク（`validateVectorDocument` 0 件・JSON `<= 150,000` 文字・1 ダブ `< 15 ms`）、極端値クランプと全体平滑/侵食をすべて検証した。
- **テスト実行**: `terrainSculpt.test.ts`（10 件）、`terrainGeneration.test.ts`（6 件）、`architecture.test.ts`（10 件）の **3 ファイル・全 26 テスト合格**（Biome 整形後に再実行確認済み）。
- **`npm run lint`**: Biome チェック（4,768 ファイル）＋`lint:legacy`（`lint:architecture` 975 モジュール・`lint:i18n` 0 件含む）**指摘 0 件で通過**。
- 次工程: **Phase S1（`VectorRelief` 型拡張・水源 Fill-Spill シミュレーション・指定標高水没・水系/森林再計算・`coastal-pass` 自然化）** へ進む。

---

## 12. Phase S1 実装・検証記録（2026-12-18）

### 12.1 実装内容

1. **`VectorRelief` 型・バリデーション拡張（`src/city-editor/types/vector/relief.ts`, `src/city-editor/generators/vector/validation/environment.ts`）**:
   - `VectorWaterSource`（`id`, `position`, `discharge`, `kind?: "spring" | "inflow"`）を追加し、`VectorRelief` にオプショナルフィールド `waterSources?: VectorWaterSource[]` および `floodLevelMeters?: number` を追加した。
   - `validVectorRelief` へ両フィールドの型・有限値・個数（最大 16）・範囲（`discharge ∈ [0.1, 200]`, `floodLevelMeters ∈ [-100, 500]`）検証を追加し、既存ドキュメントとの後方互換を維持した。
2. **水系共通ヘルパ公開（`src/city-editor/generators/vector/terrain/heightmapHydrology.ts`）**:
   - セルマスクから Marching Squares 等高線ポリゴンを抽出する `extractWaterPolygonsFromCellMask`、および生ポリラインから谷底微調整・`pathSurface` 検証済み河川 `VectorPath` を生成する `buildRiverFromCenterline` を公開した。
3. **水源 Fill-Spill・水没・水系再計算エンジン（`src/city-editor/generators/vector/editing/terrainHydrology.ts`）**:
   - **水源・水没 CRUD & 保護**: `canRecalculateHydrologySafely`（`urban` / `walls` / `bridges` 保護）、`addTerrainWaterSource`・`updateTerrainWaterSource`・`removeTerrainWaterSource`・`setTerrainFloodLevel` を実装した。
   - **Fill-Spill 水収支シミュレーション（`simulateWaterSourcesHydrology`）**: `computePriorityFloodFlow` で各セルの脱出閾値（`filled`）を事前計算し、凹み到達時は `Heap` を用いた `fillBasinFromCell` で底から湛水。`areaM2 * WATER_SOURCE_EVAP_PER_M2 >= inflowQ` で蒸発平衡に達すれば閉鎖湖（流出なし）、溢水点 `sill` へ達すれば残余流量 `outflowQ` で下流へ流出河川を連鎖トレースする 3 パス収束ソルバを実装した。合流後の累積流量に応じた川幅拡幅（`sqrt(Q)` 比例）および湖ポリゴン化に対応した。
   - **統合水系再計算（`recalculateTerrainHydrology`）・森林再計算（`recalculateTerrainWoodland`）**: `"from-sources"`・`"retrace-existing"`（既存自動河川の谷底再吸着）・`"drainage"`・`"keep-rivers"` の 4 モードと `floodLevelMeters` による指定標高以下水没（解除 `null` 含む）、`origin === "manual"` / `editPolicy === "fixed"` 河川の 100% 保護、森林自動追従を実装した。
4. **`coastal-pass` クランプ境界の自然化（`src/city-editor/generators/vector/terrain/terrainArchetypes.ts`）**:
   - `coastal-pass` の `postOps` にあるハードクランプを `smoothstep` 遷移幅付きブレンド（狭隘路 `innerHalf = 22 * s`〜`outerHalf = 38 * s`、海側 `5 * s`〜`25 * s`）へ改め、直線的段差を解消した。

### 12.2 検証結果

- **新設単体テスト** [terrainHydrology.test.ts](../../src/city-editor/generators/vector/editing/terrainHydrology.test.ts)（全 7 テスト）:
  - `waterSources` / `floodLevelMeters` バリデーション、Fill-Spill の少水量閉鎖湖→大水量溢水河川（`< 100 ms`）、2 水源合流拡幅と 2 段湖連鎖、`floodLevelMeters` 適用・解除、`retrace-existing` 谷移動追従（平均 thalweg ずれ `<= 1.5 m`、単調降下 100%）、手動・固定河川 100% 保護、都市文書保護と森林再計算を検証した。
- **テスト実行**: `terrainHydrology.test.ts`（7 件）、`terrainSculpt.test.ts`（10 件）、`heightmapHydrology.test.ts`（5 件）、`terrainGeneration.test.ts`（6 件）、`terrainAudit.test.ts`（2 件、改善後 `coastal-pass` 合格）、`validation/document.test.ts`（20 件）の **6 ファイル・全 50 テスト合格**（Biome 整形後に再実行確認済み）。
- **`npm run lint`**: Biome チェック（4,770 ファイル、4 ファイル自動整形）＋`lint:legacy`（`lint:architecture` 975 モジュール・`lint:i18n` 0 件含む）**指摘 0 件で通過**。
- 次工程: **Phase S2（3D ビュー直接スカルプト・ライブ頂点パッチ・3D ブラシ／水源マーカー／水位面プレビュー・真上視点）** へ進む。

---

## 13. Phase S2 実装・検証記録（2026-12-18）

### 13.1 実装内容

1. **3D スカルプト可視化・局所頂点パッチモジュール（`src/city-editor/renderers/vector/sculptPreview.ts`）**:
   - `earthOrRockLinearColor`（`renderData.ts` 同一式の線形 RGB 変換）および `patchGroundGeometryFromGrid`（`hasReliefTerrain` メッシュ上の影響 BBox 内頂点 `y`・法線・勾配色のみを局所更新し、`needsUpdate` で `< 8 ms` 更新を実現）を実装した。
   - `createVectorSculptOverlay` を実装し、ブラシ種別ごとの色分け 48 分割外周リング・`plateau` 内周リング・`ramp` 方向帯（`updateBrushCursor`）、クリック選択可能な水源ピン＆流量比例波紋リング（`setWaterSources`, `pickWaterSource`）、半透明青の水没基準面プレビュープレーン（`setFloodPreview`）、および平坦文書 1 ストローク目の一時 65×65 ライブ地形メッシュ（`updateFlatLivePreview`, `clearFlatLivePreview`）と `dispose()` を整備した。
2. **3D 地形フラグとビューポート操作連携（`src/city-editor/renderers/vector/scene3d.ts`, `view3d.ts`）**:
   - `scene3d.ts`: `ground.userData.hasReliefTerrain = Boolean(data.terrain)` を付与。
   - `view3d.ts`: `Vector3dSculptCallbacks`（`mode: "off" | "sculpt" | "water-source"`）を受け取り、スカルプト有効時は `OrbitControls.mouseButtons` を左無効（`Alt`＋左ドラッグで一時回転復帰）・右回転・中パン・ホイールズームへ切替え、`Raycaster` で `model.ground` 上の世界座標を解決。`frameTopDown()`、`patchTerrainPreview`、`clearTerrainPreview`、`updateBrushCursor`、`setWaterSourcesOverlay`、`setFloodPreviewLevel` を実装した。
3. **プレゼンテーションパネル橋渡し API（`src/city-editor/components/vector/VectorPresentationPanel.ts`）**:
   - `is3dView`、`ensure3dView`（2D→3D 自動切替）、`frameTopDown`、および上記スカルプト・オーバーレイ操作 API（モック互換のオプショナル呼び出し付き）を追加し、`mountVector3d` 起動・再マウント時に状態を自動同期するようにした。

### 13.2 検証結果

- **新設単体テスト** [sculptPreview.test.ts](../../src/city-editor/renderers/vector/sculptPreview.test.ts)（全 3 テスト）:
  - 勾配別線形頂点色、`patchGroundGeometryFromGrid` による影響範囲内頂点・法線・色更新と範囲外不変・非 relief メッシュでの安全スキップ、および `createVectorSculptOverlay` のブラシリング／`plateau`／`ramp`・水源レイキャストピック・水没プレビュー・平坦ライブメッシュ・破棄を検証した。
- **テスト実行**: `sculptPreview.test.ts`（3 件）、`renderData.terrain.test.ts`（7 件）、`view3d.failure.test.ts`（1 件）、`VectorPresentationPanel.test.ts`（4 件）、`architecture.test.ts`（10 件）の **5 ファイル・全 25 テスト合格**。
- **`npm run lint`**: Biome チェック（4,772 ファイル、修正 0 件）＋`lint:legacy`（`lint:architecture` 975 モジュール・`lint:i18n` 0 件含む）**指摘 0 件で通過**。
- 次工程: **Phase S3（`TOOLS > Terrain` UI 統合：2D→3D 自動切替・7 種ブラシ・水源配置/流量・指定標高水没・水系/森林再計算・他ツール排他調停・i18n）** へ進む。

---

## 14. Phase S3 実装・検証記録（2026-12-18）

### 14.1 実装内容

1. **多言語リソース追加（`src/i18n/locales/editors.en.json`, `editors.ja.json`）**:
   - `cityEditor.vector.terrainSculpt.*` を英語・日本語で対称定義（7 種ブラシ・減衰・平坦化設定・水源/水没・水系/森林・全体操作・ショートカット・履歴ラベル・エラー）。
2. **`TOOLS > Terrain` スカルプトパネルの新設（`src/city-editor/components/vector/VectorTerrainSculptPanel.ts`）**:
   - `VectorTerrainSculptHost` を介し、「3D でスカルプト開始」「水源を配置」「真上視点（Top-down）」操作時に 2D ビューから自動で 3D へ切替え（失敗時は `status3dUnavailable` を表示）するようにした。
   - 7 種ブラシボタン・半径/強さ/減衰・Flatten 条件表示オプション・`preserveWater`・`[` / `]` 半径ショートカット・`Escape` キャンセル/終了・カーソル標高/勾配表示・`1 ストローク = 1 Undo` 確定を実装した。
   - 水源配置モード（3D クリック配置・ピック選択・水量変更・削除・件数表示）、指定標高以下水没（チェック＋スライダーリアルタイムプレビュー＋確定）、水系・森林再計算（`from-sources` 自動切替、`autoUpdateHydrology`、都市文書保護メモ・ボタン無効化）、全体平滑/侵食/岩体ベイクを実装した。
3. **他ツール排他停止とエディタ統合（`VectorObjectPanel.ts`, `VectorLandmarkPanel.ts`, `VectorEditorPage.ts`）**:
   - `VectorObjectPanel.ts`・`VectorLandmarkPanel.ts` に開始フックと `stop()` を追加し、`VectorEditorPage.ts` の `TOOLS` タブ先頭へ `Terrain` タブを追加するとともに `deactivateMapTools` でタブ切替・他ツール開始時に相互停止するようにした。`GENERATE` の `generationMode === "terrain"` 切替時は `TOOLS > Terrain` タブを自動選択する。

### 14.2 検証結果

- **新設単体テスト** [VectorTerrainSculptPanel.test.ts](../../src/city-editor/components/vector/VectorTerrainSculptPanel.test.ts)（全 6 テスト）:
  - 3D 切替・`Escape` 終了・3D 不可エラー表示、1 ストローク = 1 Undo 履歴・キャンセル非破壊・Undo 復元、7 種ブラシ切替・`[`/`]` ショートカット・`topDown`、水源配置/ピック/水量/削除、指定標高水没リアルタイムプレビュー＆水系再計算、都市文書保護と全体補助操作を検証した。
- **テスト実行**: `VectorTerrainSculptPanel.test.ts`（6 件）、`VectorPresentationPanel.test.ts`（4 件）、`VectorGenerationPanel.test.ts`（17 件）、`editorMessages.test.ts`（10 件）、`architecture.test.ts`（10 件）の **5 ファイル・全 47 テスト合格**（Biome 整形後に再実行確認済み）。
- **`npm run lint`**: Biome チェック（4,774 ファイル、2 ファイル自動整形）＋`lint:legacy`（`lint:architecture` 975 モジュール・`lint:i18n` ハードコード文字列 0 件含む）**指摘 0 件で通過**。
- 次工程: **Phase S4（結合監査・Playwright Chrome 3D 目視確認・設計書完了記録）** へ進む。

---

## 15. Phase S4 結合監査・実ブラウザ目視確認記録（2026-12-18）

### 15.1 実装・修正内容

1. **結合監査テストの新設（`src/city-editor/generators/vector/editing/terrainSculptAudit.test.ts`）**:
   - §7 の全目標値（1 ダブ `< 15 ms`、3D 局所頂点パッチ `< 8 ms`、1 水源 Fill-Spill `< 25 ms`、水系全体再計算中央値 `< 120 ms` / 最大 `< 180 ms`、複合文書→格子統合・`129×129` サイズ・`JSON <= 150,000` 文字・`validateVectorDocument` 0 件・手動/固定河川 100% 保持・`retrace-existing` 谷底追従差 `< 3.0 m`・都市文書保護）を自動計測・検証する結合監査スイートを実装した。
2. **Phase S4 で発見・解消した不具合**:
   - **TypeScript 型整合修正（`terrainHydrology.ts`）**: `forest` 型の不要な `existingForest.mode !== "off"` 判定による TS2367 エラー 2 件を解消し、Phase S0〜S4 関連全ファイルの型チェックエラーを 0 件にした。
   - **WebGPU レンダラ互換修正（`sculptPreview.ts`・`sculptPreview.test.ts`）**: Playwright 実ブラウザ Chrome 検証において、3D ブラシリング（`outerRing` / `innerRing`）および水源リング（`setWaterSources`）に使用していた `THREE.LineLoop` が `WebGPURenderer` 非対応で `THREE.Renderer: Objects of type THREE.LineLoop are not supported` コンソールエラーと未描画を起こしていたため、始終点を閉じた `THREE.Line`（`BRUSH_RING_SEGMENTS + 1` / `24 + 1` 頂点）へ置き換えて修正した。

### 15.2 §7 結合監査実測値

| 項目（§7 指標） | 基準 | 実測値（`terrainSculptAudit.test.ts`） | 判定 |
| --- | --- | --- | --- |
| ブラシ 1 ダブ平均 / 最大 | 平均 `< 15 ms` | 平均 `0.068 ms` / 最大 `0.360 ms` | PASS |
| 3D 局所頂点パッチ平均 / 最大 | `< 8 ms` | 平均 `3.755 ms` / 最大 `6.562 ms` | PASS |
| 水源 Fill-Spill 最大 | `< 25 ms` | 最大 `6.92 ms` | PASS |
| 水系再計算 中央値 / 最大 | 中央 `< 120 ms` / 最大 `< 180 ms` | 中央 `84.71 ms` / 最大 `89.91 ms` | PASS |
| `retrace-existing` 谷底誤差 | `< 3.0 m` | `0.040 m` | PASS |
| 手動・固定河川の保護 | 100% 保持 | 100% 保持（中心線・幅駅とも無変更） | PASS |
| 保存データサイズ・検証 | `JSON <= 150,000`・エラー 0 | 全シナリオ `validateVectorDocument` 0 件 | PASS |

### 15.3 Playwright Chrome 3D/2D 実ブラウザ検証結果

- Vite 開発サーバ＋Playwright Chrome（1440×900）で `city-editor` の meshless モードを起動し、以下を通しで確認した（`THREE.Line` 修正後の最終再検証にて `consoleErrors: []`・`pageErrors: []`・`failedRequests: []`）:
  1. `Generation mode: Terrain` 選択 → `coastal-pass`・`rolling-hills` 生成 → 3D ビュー表示。
  2. `TOOLS > Terrain` の `Sculpt in 3D` 起動 → カーソル標高・勾配表示（`Cursor: 30.4 m (slope 0.13)`）、`Lower`＋`Steep` ドラッグ、`Top-down View` 切替と 3D メッシュの彫り込み/斜面視認。
  3. `Place Water Source`（`Sources: 1 / 16`）→ 小流量 `1.5` での再計算（`Hydrology updated: 0 rivers, 1 lakes (28 ms).`：閉鎖湖のみ）→ 大流量 `18` での再計算（`Hydrology updated: 1 rivers, 2 lakes (35 ms).`：窪地湖からの溢水＋流出河川＋下流湖の形成）。
  4. `Flood below elevation`（`32 m`）チェック時の 3D 半透明水位面プレビュー描画。
  5. `Undo` 実行および `2D` 切替後の 2D SVG 再描画（等高線 `851` 本・河川 `1` 本の同期）。

### 15.4 最終検証・第 3 段階への引き継ぎ

- **関連 Vitest スイート（最終コード修正後）**: `terrainSculptAudit.test.ts`（1 件）・`terrainSculpt.test.ts`（10 件）・`terrainHydrology.test.ts`（7 件）・`sculptPreview.test.ts`（3 件）・`VectorTerrainSculptPanel.test.ts`（6 件）・`VectorPresentationPanel.test.ts`（4 件）・`terrainAudit.test.ts`（2 件）・`architecture.test.ts`（10 件）の **8 ファイル・全 43 テスト合格**。
- **`npm run lint`（最終コード修正後）**: Biome チェック（4,775 ファイル、修正 0 件）＋`lint:legacy`（`lint:architecture` 975 モジュール・`lint:i18n` ハードコード文字列 0 件含む）**指摘 0 件で通過**。
- **`npx tsc --noEmit`**: Phase S0〜S4 で追加・編集したファイルにエラーなし（既存の未修正ファイル `castlePlacementMode.ts`・`editorInput.ts`・`heightmapEngine.ts` に既存の 6 件が残存）。
- 次段階: 本設計書（第 2 段階）は完了。今後は [ce-meshless-terrain-mode.md](ce-meshless-terrain-mode.md) §9 の **第 3 段階（手動城郭・街道・集落配置モード）** へ進むことができる。
