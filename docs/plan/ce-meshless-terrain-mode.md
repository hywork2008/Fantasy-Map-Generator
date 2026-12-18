# CE meshless 地形生成モード（`Generation mode: Terrain`）設計書

- 作成日: 2026-12-18
- 状態: 設計確定（判断 1〜5 すべて推奨案 A で確定・Phase T0〜T5 全工程完了）
- 対象:
  - 型・設定: `src/city-editor/types/generationSettings.ts`、`src/city-editor/types/vector/relief.ts`、`src/city-editor/types/vector/document.ts`、`src/city-editor/types/vector/generation.ts`
  - 地形・水系エンジン: `src/city-editor/generators/vector/terrain/fortTerrain.ts`、新設 `src/city-editor/generators/vector/terrain/heightmapEngine.ts`、新設 `src/city-editor/generators/vector/terrain/heightmapHydrology.ts`、新設 `src/city-editor/generators/vector/terrain/terrainArchetypes.ts`、新設 `src/city-editor/generators/vector/generation/terrainGeneration.ts`
  - 地盤評価・海岸・森林・ディスパッチ: `src/city-editor/generators/vector/terrain.ts`、`src/city-editor/generators/vector/coast.ts`、`src/city-editor/generators/vector/relief.ts`、`src/city-editor/generators/vector/generation/forest.ts`、`src/city-editor/generators/vector/generation/dispatch.ts`、`src/city-editor/generators/vector/generation/settingSupport.ts`、`src/city-editor/generators/vector/validation/document.ts`、`src/city-editor/generators/vector/validation/environment.ts`
  - 描画・UI・パリティ: `src/city-editor/renderers/vector/renderData.ts`、`src/city-editor/renderers/vector/documentSvg.ts`、`src/city-editor/components/vector/VectorGenerationPanel.ts`、`src/city-editor/components/vector/VectorCitySettingsPanel.ts`、`src/city-editor/components/vector/VectorEditorPage.ts`、`src/i18n/editorMessages.ts`、`docs/plan/data/ce-meshless-parity.json`
- 関連設計書:
  - [CE meshless 砦（`fort`）地図生成プロセス](../ce-meshless-fort-generation-process.md)
  - [ce-meshless-fort-stronghold-terrain.md](ce-meshless-fort-stronghold-terrain.md)
  - [ce-meshless-fort-steep-stronghold-relief.md](ce-meshless-fort-steep-stronghold-relief.md)
  - [ce-meshless-ui-panel-reorganization.md](ce-meshless-ui-panel-reorganization.md)
  - [ce-meshless-burg-group-generation.md](ce-meshless-burg-group-generation.md)

---

## 1. 背景と目的

### 1.1 CE mesh-first と meshless の現状差

CE mesh-first（`CityEditorPage.ts`）の `Generation mode`（`GenerationSettings.mode`: `"city" | "fort" | "terrain"`）には、建造物や街区を持たず自然地形（`TerrainField`・`riverCorridor`・森林）だけを生成する `Terrain` モード（`generateTerrainOnDocument`）が存在する。

一方、CE meshless（`VectorEditorPage.ts`）には `Terrain` モードが未実装であり、`src/city-editor/generators/vector/generation/settingSupport.ts` の `MESHLESS_SETTING_SUPPORT` でも `mode` は `"missing"` のまま残されている（[ce-meshless-parity.json](data/ce-meshless-parity.json) 参照）。meshless では集落群（`SettlementGroup`）を選んで生成する前提になっており、純粋な地形だけを生成して確認・編集する経路がない。

### 1.2 現行 meshless の河川・山岳生成（特に `fort`）の構造的課題

[ce-meshless-fort-generation-process.md](../ce-meshless-fort-generation-process.md) で整理された通り、現行の CE meshless 生成（特に `settlementGroup === "fort"`）では以下の順序で処理が行われている。

1. `vectorInputFromEditor`（`editorInput.ts`）が、**標高がまだ存在しない段階**で `synthSite` / `syntheticVectorInput` により地図中央を通過する河川（`input-river`）を先に固定する。
2. その後、`applyFortStrongholdRelief` が `buildStrongholdBlueprint` と `buildStrongholdRelief` により軟質山塊（`lattice`）と岩体（`rock-mass`）を後付けで配置する。
3. 評価時の `vectorTerrain`（`terrain.ts`）では、`riverCorridor`（1:6 の広い谷）で軟質山塊を削り、岩体の裾野が川に掛かれば `ROCK_GORGE_RUN_METERS = 6 m` で切り落とす（`rockFirstGround`）。

この「川が先、山が後」の順序は、平地を直線的・緩やかに貫く都市の河川から発展した構造であり、次の限界を生んでいる。

- `fort` で山の城を生成すると、地形の谷筋と無関係な川・人工的な `rock-mass`・土工（`earthworks`）が噛み合わず、奇妙な形状の山塊になりやすい。
- 河川が「地形の中の低い溝（thalweg）」を自然に下るのではなく、先に引かれた線に合わせて周囲の地面を削り落とすため、蛇行する川が Ω 字に台地を回り込む地形、深い峡谷、湖畔の段丘や崖、海と崖に挟まれた狭隘路といった特徴的な地形を生成しにくい。

### 1.3 本設計の位置づけと長期ロードマップ

本設計では、**meshless の集落群（`SettlementGroup`）を「建造物付きの Terrain」と解釈し直し**、その対極として、建造物・街区・城郭を一切生成しない純粋な自然地形生成モード **`Generation mode: Terrain`** を CE meshless に新設する。

ただし mesh-first の `Terrain` モード（セルメッシュ上の単純なプリセット＋直線的な河川）をそのまま移植するのではなく、**FMG の heightmap 生成（`HeightmapGenerator`＋`RiverModule`）の発想を取り入れた高機能な自然地形・水系生成**を行う。

本機能は以下の 3 段階のロードマップの**第 1 段階（初期段階）**を担う。

1. **第 1 段階（本書）**: 多様な heightmap 生成パターンと、heightmap の溝・窪みに噛み合う蛇行河川・湖・海岸・崖・峡谷・隘路を生成できる `Terrain` モードを実装する。
2. **第 2 段階（次期）**: 生成された Terrain 上で、ユーザーが起伏を手動調整（スカルプト・平坦化・崖切り出し・河川微調整）できる地形編集ツールを追加する。
3. **第 3 段階（最終）**: 調整した自然な起伏の上に、手動で城郭・建物オブジェクト（`TOOLS > Objects` 等）・道路（`TOOLS > Roads`）を配置し、自然な山城や要害の景観を構築できるようにする。

---

## 2. 現行構造の制約と本設計の基本転換

コード調査で判明した現行 CE meshless の 5 つの構造的制約と、それに対する本設計の転換方針を以下に示す。

| # | 現行コードの制約 | 箇所 | 本設計での転換方針 |
| --- | --- | --- | --- |
| 1 | 地形無しで河川を先に固定し、`terrain.ts` L312-314 が `deepest * 6`（1:6）の広大な谷で事後削り込みする | `editorInput.ts`, `terrain.ts` | **Terrain-First / Hydrology-from-Heightmap**: 先に heightmap を生成・侵食し、その低い溝から上流→下流へ河川を導出する。`VectorRelief.channelMode` に `"follow-heightmap"` を新設し、河岸整形を最小幅（`2〜6 m`）に抑えて周囲の崖・谷壁を守る |
| 2 | `vectorCoast` が海・湖に接するすべての陸地を 1:6（`SHORE_RUN_PER_METER = 6`, 最大 `450 m`）で水面へ強制的に寝かせる | `coast.ts` L18-21, L141-147 | `VectorRelief.shoreMode` に `"heightmap-level"` を新設し、heightmap の水位面（`waterLevels`）以下の領域から水際ポリゴンを抽出する。陸側の高さは一切削らず、海蝕崖・海岸隘路・湖畔の断崖をそのまま保つ |
| 3 | `validVectorRelief` が `VectorReliefLatticePart` の格子点数を `<= 65536`（最大 `256×256`）、JSON を `<= 200,000` 文字に制限 | `validation/environment.ts` L488, L533 | 標準格子を **`129 × 129`（`16,641` 点、1200 m マップで約 `9.38 m` 間隔、0.1 m 丸め JSON 約 95 KB）** とし、現行上限を緩和せずに狭い峡谷・隘路・Ω 曲流を表現する |
| 4 | 3D 地形メッシュの急斜面 1 m 局所細分（`CLIFF_CELL_GRADE = 1.5`）と 2D 崖ケバが `rock-mass` 存在時のみ有効 | `renderData.ts` L1641-1655, L1792-1819 | `rock-mass` なしの `terrain.relief` でも自然勾配が `CLIFF_CELL_GRADE` を超えるセル（セル数上限ガード付き）を局所細分し、急崖をシャープかつ岩肌色（`earthOrRock`）で描画する |
| 5 | 既存の生成パイプライン `dispatchVectorGeneration` は `skeleton`（道路網・街区・城郭）と `urban` / `compound` を必須前提とする | `dispatch.ts`, `pipeline.ts` | `VectorDispatchTask` に `{ kind: "terrain", settings }` を追加し、道路・街区・建造物を一切生成しない専用エントリ `generateVectorTerrain` を通す |

### 2.1 文書構造の互換性

`VectorCityDocument` v8（`src/city-editor/types/vector/document.ts`）では、`site`・`generation`・`urban`・`fabric` はいずれもオプショナルであり、`paths`・`connections`・`regions`・`placements` が空（または河川 `paths` のみ）のドキュメントも正規の v8 文書として保存・読込・2D/3D 描画・編集が可能である。

したがって、Terrain モードの生成物は以下を持つ正規 `VectorCityDocument` v8 として出力する。

- `paths`: 導出された河川（`role: "river"`, `origin: "automatic"`, `editPolicy: "editable"`）のみ。道路・市壁は含まない。
- `site`: `kind: "synthetic"`（または FMG 由来の `"fmg"`）、`domain`（注: `validateVectorGeneration` が `s.domain.length >= 1` を要求するためフレーム矩形等を保持するか T2 時に空配列を許容する）、`water`（海・湖および河川ポリゴン）。
- `environment.relief`: `VectorRelief`（`parts` に 1 枚または 2 層の `VectorReliefLatticePart`、および `channelMode: "follow-heightmap"` / `shoreMode: "heightmap-level"` 等）。
- `environment.forest`: 森林設定が有効な場合のみ、急崖・水域を除いた森林ポリゴン。
- `generation` / `urban` / `fabric` / `placements`: なし（初期生成時は建造物・街区ゼロ）。

---

## 3. 地形アーキタイプ体系（4 カテゴリ・12 種）と集落群適性

建造物付きの `SettlementGroup`（`capital`・`city`・`town`・`fort`・`monastery`・`caravanserai`・`trading_post`・`village`・`hamlet`）の立地に適した平地から、山の城・関所・歴史的戦場の舞台となる特徴的な峻険地形まで、**4 カテゴリ・12 種の地形アーキタイプ（`TerrainArchetype`）** と自動選択 `"auto"` を定義する。

### 3.1 アーキタイプ一覧と形状仕様

| カテゴリ | 識別子（`TerrainArchetype`） | 日本語名称 | 地形の骨格・特徴 | 代表的な歴史・地理モデル |
| --- | --- | --- | --- | --- |
| **平地・丘陵** | `alluvial-plain` | 沖積平野 | 起伏の小さい平坦〜微高地の平野。自然堤防や緩やかな蛇行河道、氾濫原の湿地・三日月湖状の低みを持つ | 都市・農村・大街道の標準立地 |
| **平地・丘陵** | `rolling-hills` | 丘陵と河谷 | 穏やかな波状丘陵と枝分かれする樹枝状の河谷。緩斜面と尾根筋が混在する | 丘陵都市・農村・修道院 |
| **平地・丘陵** | `river-confluence` | 河川合流点 | 2 本の河川が Y 字に合流する中州・舌状台地（Spur/Promontory）と背後の段丘 | コブレンツ・パッサウ・交易所 |
| **河川・湖沼** | `omega-meander` | Ω 曲流の還流丘陵 | 河川が **Ω 字（馬蹄形）** に大きく蛇行して深い谷を刻み、**Ω の内側中央部が周囲の河床より明確に高く盛り上がった**半島状の高台と、首にあたる狭い鞍部（neck）を形成 | ベルン、ダラム、チェスキー・クルムロフ、ブザンソン |
| **河川・湖沼** | `deep-gorge` | 深い峡谷 | 高原・山地を蛇行しながら深く切り裂く V 字〜箱型の峡谷（比高 `40〜160 m`）と、その上の平坦〜波状のリム台地（片岸または両岸に急崖） | ロンダ、コンスタンティーヌ、黒部・長江三峡 |
| **河川・湖沼** | `lakeside` | 湖畔と半島 | 盆地状の窪地に水を湛えた湖と、湖面へ突き出す半島・小島、緩やかな湖浜と背後の崖岸・流入流出河川が組み合わさる | シヨン城、トラカイ城、アンヌシー |
| **崖・山岳** | `escarpment-cliff` | 断崖と台地 | 一方が急峻な断崖・岩段（ケスタ／メサ／台地縁）で落ち、背後は緩やかな斜面または高原台地へ続く地形。崖下にタラス（崖錐）を形成 | メテオラ、マサダ、カルカソンヌ台地 |
| **崖・山岳** | `isolated-crag` | 孤立峰・独立丘 | 平野または広い谷底の中央にそびえる独立岩峰・火山頸状の山塊。3 方は急斜面〜断崖で、1 方向のみ鞍部から尾根が登り口として延びる | ホーエンツォレルン城、モン・サン＝ミシェル（内陸版）、金華山（岐阜城） |
| **崖・山岳** | `mountain-range` | 山岳連峰と尾根 | 主稜線と分岐する支脈・枝尾根、複数の峰、その間を刻む樹枝状の侵食谷・急流の溝からなる本格的な山岳地帯 | アルプス・ピレネー・日本アルプス山間部 |
| **隘路・海岸** | `coastal-pass` | 海岸隘路（テルモピュライ型） | 片側が海（または大湖）の汀線、もう片側が登攀困難な急峻な断崖山塊に挟まれ、その間に幅 `25〜70 m` の狭い平坦な通行回廊（bottleneck）が走る。両端は軍が展開できる平地へ開き、任意で山背後に険しい迂回用の間道（鞍部）を持つ | **テルモピュライの戦い**（紀元前 480 年）、壇ノ浦・一の谷の海岸線 |
| **隘路・海岸** | `mountain-pass` | 山岳隘路・峠 | 両側を急峻な山壁・岩崖に挟まれた狭い峠道または峡谷回廊（幅 `25〜80 m`）。前後は開けた盆地・谷底へ続き、中央最狭部に防衛線が張りやすい鞍部・関所地形を持つ | **カウディウムの屈辱**、**キルキアの門**、函谷関、関ヶ原・小仏峠 |
| **隘路・海岸** | `coastal-headland` | 海蝕崖の岬と湾 | 外海へ突き出す急峻な海蝕崖の岬と、その付け根に守られた天然の入り江（湾）。岬の頂部は城郭・灯台が置ける台地で、海へ落ちる崖と陸側の狭い地峡を持つ | ティンタジェル城、ドゥブロヴニク、ラ・ロシェル |

### 3.2 各アーキタイプの幾何・heightmap 構成要件（特筆すべき 4 種）

#### (a) `omega-meander`（Ω 曲流の還流丘陵）
- **課題**: 既存の単純な正弦波蛇行（`meander` テンプレート）では Ω の首が狭まらず、中央の盛り上がりと河床の高度差が不十分になりやすい。
- **生成設計**:
  1. 地図中央を回る角度振幅 `230°〜280°` の Ω 字中心線（外側半円弧＋首の両側の屈曲＋上流・下流の直線/緩曲接続）を生成し、低周波の fBm ドメインワープを加えて自然な曲線にする。
  2. 蛇行中心線の**内側コア（還流丘陵 / incised meander core）**に、外側の河谷縁（攻撃斜面・外岸）より高いドーム/メサ状の隆起（`hill` / `crag`＋構造面 `terrace`）を配置し、首（neck）部分はやや低い鞍部（`saddle`）とする。
  3. Ω 字中心線に沿って非対称な曲流溝（`meanderChannel`）を刻む。遠心力が働く外岸（cut bank）は急斜面〜崖とし、内岸（point bar / slip-off slope）は中央高台へ向かう緩斜面〜段丘にする。
  4. この溝の底を辿って河川が上流から下流へ流れ、中央の高台が「三方を深い川と急崖に囲まれ、一本の首だけで陸続きになった天然の城砦用地」として自然に立ち現れる。

#### (b) `coastal-pass`（テルモピュライ型の海岸隘路）
- **戦術的地形要件**: 「少数で多数の足止めができる」ためには、①迂回を阻む海、②迂回を阻む急崖の山塊、③その間に数人〜数十人幅（マップ上 `25〜70 m` 程度）で両端の開けた平地同士を結ぶ平坦な狭隘通路、の 3 要素が明瞭に噛み合う必要がある。
- **生成設計**:
  1. 回転角 `rotationDegrees` に基づき、マップの一方の半面（例: 東側または北側）を海面（`h <= waterLevelMeters`）へ落とす `seaSlope` を置く（任意で温泉・浅瀬を思わせる湿地縁を付与）。
  2. 反対側（山側）に、海岸線にほぼ平行〜やや湾曲して迫る急峻な断崖山脈（`range`＋`escarpment`＋稜線ノイズ）を配置し、崖の裾を海岸線から `25〜70 m`（`reliefClass`・`seed` により変動）手前で止める。
  3. 山裾と汀線の間に、標高 `waterLevelMeters + 1.5〜4 m` の連続した平坦回廊を残し、通路の両端（入口側・出口側）では山脈を海岸から遠ざけて広い展開平地（軍陣地・上陸平地）を作る。
  4. オプション（`seed` により確率発生）として、主山脈の背後に細い渓流谷と高所の迂回鞍部（アノパイアの間道相当）を彫り込み、単調でない山岳背面を作る。
  5. `shoreMode: "heightmap-level"` により海岸の陸地を 1:6 で削らないため、山側の崖脚がそのまま海辺の隘路に迫る迫力ある地形が維持される。

#### (c) `deep-gorge`（深い峡谷）
- まず高原・山塊のベース（`offset`＋複数 `range` / `terrace`＋Ridged/fBm `noise`）を形成し、その上に深い蛇行谷（`meanderChannel` / `gorge`、深さ `40〜160 m`）と急峻な壁面（`wallSteepness` 高め）を刻む。
- 谷壁は `applyThermalErosion` で安息角のタラスを部分的に生じさせつつ、上部のハードロック層には急崖（`CLIFF_CELL_GRADE` 超）を残す。
- 河川は峡谷の底（河床）に沿って上流から下流へ連続的に流れ、両岸（または蛇行の曲がり角）の上面台地は城や修道院を置ける平場として機能する。

#### (d) `lakeside`（湖畔と半島）
- 広域の凹地（`basin`）と流出側の閾値（sill）を設計し、山側からは急峻な崖や尾根（半島 `spur`）が湖水へ張り出し、反対側や入り江には緩やかな湖浜が広がる非対称な湖盆を作る。
- 湖面水位 `waterLevelMeters` を設定して水位以下のポリゴンを `site.water`（`riverPathId` なし）として抽出し、上流側の谷から湖へ注ぐ流入河川と、閾値（sill）を越えて下流へ流れ出す流出河川を接続する。

### 3.3 集落群（`SettlementGroup`）との適性マトリクス

`Terrain` モードは「建造物付き `SettlementGroup` の下地」であるため、どの集落群に向いた地形かを選択・自動重み付けできるよう適性を整理する（◎: 最適、○: 適、△: 条件付き可）。

| `TerrainArchetype` | `capital`/`city`/`town` | `fort`（砦） | `monastery`（修道院） | `caravanserai`（隊商宿） | `trading_post`（交易所） | `village`/`hamlet` |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| `alluvial-plain` | ◎ | △ | ○ | ◎ | ○ | ◎ |
| `rolling-hills` | ◎ | ○ | ◎ | ○ | ○ | ◎ |
| `river-confluence` | ◎ | ◎ | ○ | ○ | ◎ | ○ |
| `omega-meander` | ◎（ベルン型） | ◎ | ○ | △ | ○ | ○ |
| `deep-gorge` | ○（ロンダ型） | ◎ | ◎ | △ | △ | △ |
| `lakeside` | ○ | ◎ | ◎ | △ | ◎ | ○ |
| `escarpment-cliff` | ○ | ◎ | ◎ | △ | △ | △ |
| `isolated-crag` | △ | ◎ | ◎ | △ | △ | △ |
| `mountain-range` | △ | ◎ | ◎ | △ | △ | △ |
| `coastal-pass` | △ | ◎（関所砦） | △ | ○ | △ | △ |
| `mountain-pass` | △ | ◎（関所砦） | ○ | ◎（峠宿） | △ | △ |
| `coastal-headland` | ◎（港町） | ◎ | ○ | △ | ◎ | ○ |

---

## 4. FMG 方式 Heightmap 生成＋水系導出パイプライン

本機能の中核である「heightmap を先に作り、溝から川を導出する」処理は、以下の **6 ステージ** で実行する。

```text
[Stage 1] 設定解決（TerrainGenerationSettings + FMG descriptor 連携）
    │
    ▼
[Stage 2] 格子上への Heightmap 構築（129×129 標準、基本地形＋ガイド溝＋構造段丘＋ノイズ）
    │
    ▼
[Stage 3] 水理侵食・熱侵食・窪地処理（谷の刻み込み・崖錐タラス・湖窪地保持）
    │
    ▼
[Stage 4] Heightmap からの水系導出（heightmapHydrology.ts）
    ├─ 4A: 静水域（海・湖）の等高線ポリゴン抽出 → site.water
    ├─ 4B: 流路探索（自然集水 / ガイド谷底吸着 / 湖入出力）→ 滑らかな蛇行河川 VectorPath
    └─ 4C: 河床単調降下保証と最小限の河岸馴染ませ（follow-heightmap）
    │
    ▼
[Stage 5] 環境装飾（forestSettings に基づく森林生成、急崖・水域除外）＋品質指標計算
    │
    ▼
[Stage 6] VectorCityDocument v8 構築・保存・2D/3D 描画
```

### 4.1 Stage 1: 設定解決とスケール

- **設定オブジェクト**: `TerrainGenerationSettings`（§5.1 に型定義）。
- **既定値**: `archetype: "auto"`, `reliefClass: "auto"`, `reliefScale: 1.0`, `mapExtentMeters: 1200`, `waterPreset: "auto"`, `meanderStrength: 0.5`, `riverWidthScale: 1.0`, `erosionStrength: 0.5`。
- **比高クラス（`TerrainReliefClass`）ごとの標準標高差**:
  - `lowland`（低地・平地）: `8 〜 35 m`
  - `hill`（丘陵）: `30 〜 90 m`
  - `upland`（高地・台地）: `80 〜 180 m`
  - `mountain`（山岳）: `160 〜 340 m`（上限 `400 m`）
  - これらに `reliefScale`（`0.5 〜 2.5`）を乗じて目標比高を決める。
- **FMG 連携時（`settings.descriptor` あり）**:
  - §10 判断 3 により、`archetype === "auto"` の場合は FMG `descriptor.elevation` の粗い 17×17 標高と `descriptor.rivers` / `water` を下地にしつつ、本エンジンの高解像度詳細・侵食・崖表現を重ねる案を推奨する（詳細は §10 参照）。明示アーキタイプが選ばれた場合は、選択したアーキタイプを新規生成する。

### 4.2 Stage 2: 共通 Heightmap エンジン（`heightmapEngine.ts`）

既存の `src/city-editor/generators/vector/terrain/fortTerrain.ts` には、すでに FMG `HeightmapGenerator` 方式（`hill`・`pit`・`range`・`trough`・`gorge`・`escarpment`・`ridgeSharpen`・`smooth`・`mask`・`scale`・`invert`・`terrainPart`）および軽量水理・熱侵食が実装されている。

これらを汎用モジュール `src/city-editor/generators/vector/terrain/heightmapEngine.ts` へ抽出・共通化し（`fortTerrain.ts` は互換ラッパーまたは利用側へ整理）、Terrain モード向けに以下の **新規プリミティブ 6 種** を追加する。

| プリミティブ `kind` | 役割 | アルゴリズム・パラメータ要点 |
| --- | --- | --- |
| `noise` | 自然な岩肌・山塊の揺らぎ | 既存 `fbm2d` を拡張した多オクターブ **fBm** および山脈・稜線向けの **Ridged Multifractal**（`1 - |n|` の累乗）を世界座標メートル基準で加算。解像度非依存 |
| `meanderChannel` | Ω 曲流・蛇行峡谷の非対称谷 | ガイドポリライン `points`、半幅 `widthMeters`、深さ `depthMeters`、内岸勾配比 `innerSlopeScale`、外岸崖度 `outerSteepness` を指定。曲率（外岸＝攻撃斜面、内岸＝滑走斜面）に応じて左右非対称の谷断面を刻む |
| `terrace` | 河岸段丘・岩段・高原平坦面 | 標高範囲 `[minMeters, maxMeters]` または区間幅 `stepMeters` に対し、平坦度 `flatness` と崖比 `riserShare` で階段状の構造地形（ケスタの硬岩層・河岸段丘）を形成 |
| `saddle` | 峠・狭隘部・首の鞍部 | 2 点間または中心・方位に対し、軸方向に低く直交方向に尾根が立ち上がる双曲鞍部（saddle）を彫り込む。`omega-meander` の首や `mountain-pass` の峠に用いる |
| `basin` | 湖盆と流出閾値 | 中心・半径・不規則ワープ・目標底面標高および流出閾値（`sillPoint`, `sillElevationMeters`）を持ち、周囲より低い閉鎖窪地を形成 |
| `seaSlope` | 海岸・海底斜面＋崖維持 | 海岸軸（`origin`, `seaward` ベクトル、揺らぎ `wobble`）を境に海側を `waterLevelMeters - depth` へ落とし、陸側は `cliffRunMeters`（断崖）または `beachRunMeters`（砂浜）で接続。陸側の背後は削らない |

#### 格子サイズと多層構成
- 標準格子は **`129 × 129`（`columns = 129`, `rows = 129`）**。`mapExtentMeters = 1200 m` のとき格子間隔は約 `9.375 m`、1 格子あたりの JSON 文字列長（標高 0.1 m 丸め）は約 95 KB であり、既存の `validVectorRelief` 上限（`columns * rows <= 65536`、文字列 `<= 200,000`）に余裕で収まる。
- `elevationPreset` 連動用の粗格子が必要な場合や将来スカルプトを行う場合も、単一 `VectorReliefLatticePart`（または 2 層 `coarse 33×33` + `fine 129×129`）として同じ構造で扱える。

### 4.3 Stage 3: 侵食・谷筋形成・窪地処理

1. **水理侵食（流向・集水・下刻）**:
   - 現行 `applyFortTerrainErosion` の D8 急勾配流下を基本としつつ、格子軸に沿った不自然な直線溝を避けるため、斜め/隣接の重み付け（または複数方向流下 MFD による集水量 `flow` 算出と D8 による溝下刻）を採用する。
   - 意図的に設けた平坦面（`coastal-pass` の通行回廊の底など）には侵食マスク `erosionWeight` を設定可能にし、通行路がガタガタに削れ過ぎないようにする。
2. **熱侵食（Angle-of-Repose Talus）**:
   - 安息角（`talusSlope`）を超える斜面から下方へ土砂を移動させ、急崖の足元に自然な崖錐（タラス）を形成する。
   - `escarpment-cliff`・`deep-gorge` では、上層の硬岩域（高標高側または急崖指定域）の `talusSlope` を高く保ち、上部は急崖・下部は緩やかな崖錐という実地形に近い断面を作る。
3. **窪地処理（Sink Filling / Breaching）**:
   - 湖を持たないアーキタイプでは、河川が途中で行き止まりにならないよう、小規模な局所窪地を **Priority-Flood（最小コスト溢水・切り開き）** で解消する。
   - `lakeside` や意図的な湖を持つ設定では、湖ポリゴン領域を除外（sink 保持）し、湖の流出口（sill）から下流のみ連続降下させる。

### 4.4 Stage 4: Heightmap からの水系導出（`heightmapHydrology.ts`）

本段階が「heightmap と川が噛み合う」ための最重要工程である。

#### 4A. 静水域（海・湖）の抽出とポリゴン化
1. `waterLevelMeters`（例: 海あり時は `0.0 m`、湖時は指定湖面高）以下のセルを水域候補として 4 連結/8 連結ラベリングする。
2. マップ外周（境界セル）に接する水域成分を **海（`sea`）**、境界に接しない内陸閉鎖水域のうち面積閾値（例: `>= 1,200 m²`）以上のものを **湖（`lake`）** として分類する。微細な水たまりは地形微調整（埋め戻し）で消去し、不要なゴミ水域を作らない。
3. 各水域について **Marching Squares** で等高線（`h = waterLevelMeters`）を抽出し、Chaikin 平滑化＋Ramer–Douglas–Peucker 簡略化（頂点数上限 `<= 512`、自己交差チェック `isSimplePolygon`）を施し、`doc.site.water`（`riverPathId` なし）へ格納する。
4. 同時に `relief.waterLevels[waterId] = waterLevelMeters` を記録する。

#### 4B. 河川流路の導出（3 パターン統合）
河川の生成方式は、アーキタイプと `waterPreset` に応じて以下の 3 モードを統一フレームで扱う。

1. **自然集水抽出（Drainage Extraction）** — `rolling-hills`, `mountain-range`, `alluvial-plain` 等:
   - Priority-Flood で単調降下化した heightmap 上で集水面積 `flow[idx]` を計算し、最大集水点（河口または下流境界セル）から上流へ最大集水支流（および閾値以上の第 2 支流＝合流点）を遡及トレースする。
   - 支流から本流へ合流する流路（`river-confluence` や `two-rivers`）も、集水ネットワーク上のトポロジとして自然に得られる。
2. **ガイド谷底吸着（Guided Thalweg Tracing）** — `omega-meander`, `deep-gorge`, `river-confluence` 等:
   - Stage 2 で地形に彫り込んだ曲流溝・峡谷ガイドラインの近傍探索帯（幅 `±0.5 * channelWidth`）の中で、**侵食後の実際の heightmap における各横断面の最深点（thalweg）** を探索して連ねる。
   - これにより、侵食やノイズで谷底が数メートル横へずれた場合でも、河川は必ず「実際に一番低い谷底」を通る（溝から川が浮いたり崖の斜面に乗り上げたりしない）。
3. **湖の流入・流出接続（Lake Inlet / Outlet）** — `lakeside`:
   - 湖の集水域で最大の集水面積を持つ流入点を上流側河川の終点（湖岸に接する点）とし、湖面の外縁で最も低い溢水点（sill）から下流境界または海へ向かって流出河川を導出する。

#### 4C. サブセル滑らか化・3 次ベジェ化・単調降下保証
- 格子上の折れ線（8 近傍トレース）をそのまま使うと 45°/90° のジグザグになるため、以下の手順で滑らかな `VectorPath` へ変換する。
  1. **サブセル谷底吸着**: 各サンプル点において、流れに直交する方向へ `±0.6 * spacingMeters` の範囲を Catmull–Rom 補間（`sampleLatticeHeight`）で探索し、連続標高の最小点へ微調整する。
  2. **曲率制約付き平滑化**: 谷壁に乗り上げない範囲（移動後標高の上昇許容量チェック付き）でスムージングと点間引き（`12〜25 m` 間隔）を行う。
  3. **3 次ベジェ曲線化**: Catmull–Rom → Cubic Bezier 変換により、`VectorPath`（`role: "river"`）の `segments` を生成する。
  4. **川幅（`WidthStation`）の付与**: 上流の源流・細流から下流へ向かい、集水面積（または流下距離比率）と `riverWidthScale` に応じて川幅を単調増加させる（例: 上流半幅 `2〜4 m` → 下流半幅 `6〜18 m`）。
  5. **最終河床整合（`follow-heightmap`）**: `terrain.ts` における `channelMode === "follow-heightmap"` 評価では、河岸法面幅 `bank.runMeters` を従来の `deepest * 6` ではなく **`clamp(bedDepth * 1.5, 2, 6)` m** に制限する。また、もし局所補間で川の中心線が周囲よりわずかに高い場所があれば、河床（`bedMeters`）は上流→下流で単調降下させつつ、水面幅＋狭い河岸（`2〜6 m`）のみを馴染ませる。

### 4.5 Stage 5〜6: 森林生成・ドキュメント構築

- **森林（`environment.forest`）**:
  - `forestSettings` が `"off"` でない場合、既存の `vectorCountryside` 相当のロジックを Terrain 用に適用し、水域・急崖（例: 勾配 `> 0.7` の裸岩帯）・高標高の森林限界を超える領域を除いた陸地に森林ポリゴンを生成する。
  - 既存の森林レンダリング（`vectorLandscapeSurfaces`、3D `createTownForest`）がそのまま動作するため、樹木の生えた自然な渓谷・湖畔・山岳が即座に 3D 表示される。
- **品質指標の記録とワーカー実行**:
  - `TerrainMetrics` を算出し、`context.terrainSummary` へ要約を保存する。
  - `vectorGenerationWorker.ts` 経由で非同期実行し、UI 応答性を阻害しない（129×129 生成＋侵食＋水系導出の目標合計時間 `<= 300 ms`）。

---

## 5. データモデル・設定キー・後方互換性

### 5.1 新規・拡張型定義

#### (1) `GenerationSettings`（`src/city-editor/types/generationSettings.ts`）

- 既存の `mode?: "city" | "fort" | "terrain"` を meshless でも解釈する。**新しい地図・未指定時の既定値は未指定（`"city"` 相当、従来通り集落生成）**。
- 新規フィールド `terrainGeneration?: TerrainGenerationSettings` を追加する。

```ts
export const TERRAIN_ARCHETYPES = [
  "alluvial-plain",
  "rolling-hills",
  "river-confluence",
  "omega-meander",
  "deep-gorge",
  "lakeside",
  "escarpment-cliff",
  "isolated-crag",
  "mountain-range",
  "coastal-pass",
  "mountain-pass",
  "coastal-headland"
] as const;

export type TerrainArchetype = (typeof TERRAIN_ARCHETYPES)[number];
export type TerrainArchetypeSetting = "auto" | TerrainArchetype;

export type TerrainReliefClass = "lowland" | "hill" | "upland" | "mountain";
export type TerrainReliefClassSetting = "auto" | TerrainReliefClass;

export type TerrainWaterPreset = "auto" | "none" | "river" | "two-rivers" | "lake" | "coast";

export interface TerrainGenerationSettings {
  /** 地形アーキタイプ。既定 "auto" */
  archetype?: TerrainArchetypeSetting;
  /** 起伏段階。既定 "auto"（アーキタイプから自動解決） */
  reliefClass?: TerrainReliefClassSetting;
  /** 起伏倍率（0.5〜2.5）。既定 1.0 */
  reliefScale?: number;
  /** 海岸・河川・湖の構成。既定 "auto" */
  waterPreset?: TerrainWaterPreset;
  /** 蛇行強さ（0〜1）。既定 0.5 */
  meanderStrength?: number;
  /** 川幅倍率（0.5〜2.0）。既定 1.0 */
  riverWidthScale?: number;
  /** 水理・熱侵食の強さ（0〜1）。既定 0.5 */
  erosionStrength?: number;
  /** 地形の主方位（度、0〜360）。未指定時は seed から決定 */
  rotationDegrees?: number;
}
```

#### (2) `VectorRelief`（`src/city-editor/types/vector/relief.ts`）

既存ドキュメントとの後方互換を完全に保つため、新規フィールドはすべてオプショナルとする。

```ts
export interface VectorRelief {
  version: 1;
  source: "settings" | "fmg";
  seed: number;
  template?: Exclude<TerrainTemplateId, "cells">;
  parts: VectorReliefPart[];
  earthworks: VectorEarthwork[];
  /**
   * 河川の地形整形モード。
   * - undefined / "carve-valley": 従来方式（1:6 の広い谷で地形を削る）
   * - "follow-heightmap": Terrain モード用（heightmap の溝に沿って 2〜6 m の狭い河岸のみ馴染ませる）
   */
  channelMode?: "carve-valley" | "follow-heightmap";
  /**
   * 海・湖岸の地形整形モード。
   * - undefined / "ease-land": 従来方式（陸側を 1:6 で水面高さへ寝かせる）
   * - "heightmap-level": Terrain モード用（waterLevels の高さで水位を保ち、陸側は削らず水底のみ整形）
   */
  shoreMode?: "ease-land" | "heightmap-level";
  /** 静水域（site.water[i].id）ごとの水面標高（m）。shoreMode === "heightmap-level" 時に参照 */
  waterLevels?: Record<string, number>;
}
```

#### (3) `VectorCityDocument.context`（`src/city-editor/types/vector/document.ts`）

```ts
export interface VectorTerrainSummary {
  archetype: TerrainArchetype;
  reliefClass: TerrainReliefClass;
  minElevationMeters: number;
  maxElevationMeters: number;
  riverCount: number;
  lakeCount: number;
  hasCoast: boolean;
}
```

`VectorCityDocument.context.terrainSummary?: VectorTerrainSummary` を追加する。

### 5.2 `terrain.ts` と `coast.ts` の挙動分岐

- **`terrain.ts`**:
  - `relief.channelMode === "follow-heightmap"` のとき、`bank.runMeters` を `Math.min(6, Math.max(2, (saved?.depthMeters ?? 1) * 2))` に抑え、また河川の向き（順方向 vs 逆方向）は `heightmapHydrology.ts` が上流→下流の順に `VectorPath` を出力するため反転させない。
  - `relief.shoreMode === "heightmap-level"` のとき、`standingWater` は `shoreLevel()` の最低値探索ではなく、`relief.waterLevels?.[w.id] ?? shoreLevel(...)` を水位として使用する。
- **`coast.ts`**:
  - `vectorCoast` にオプション `easeLand?: boolean`（既定 `true`）を追加する。
  - `easeLand === false`（`shoreMode === "heightmap-level"` 時）は、水域内部（`body >= 0`）のみ水面下の水底（`level - BED_DROP_METERS - ...`）へ落とし、陸地側（`body < 0`）の `natural` 標高は一切改変せずそのまま返す。これにより、海岸崖やテルモピュライ型の海岸隘路の陸側斜面が 1:6 で削り潰されなくなる。

### 5.3 バリデーションと設定サポート表の更新

- `src/city-editor/generators/vector/validation/environment.ts`（`validVectorRelief`）:
  - `channelMode`, `shoreMode`, `waterLevels` の厳密な型・有限値・キー数検証を追加（未指定時は従来通り通過）。
- `src/city-editor/generators/vector/validation/document.ts`（`validateVectorDocument`）:
  - `context` のオプショナルキーに `"terrainSummary"` を許可し、`terrainSummary` のスキーマ検証を追加。
- `src/city-editor/generators/vector/generation/settingSupport.ts` と `docs/plan/data/ce-meshless-parity.json`:
  - `mode` の `state` を `"missing"` から `"equivalent"`（または meshless 独自拡張を含む旨を明記して `"equivalent"`）へ更新する。

---

## 6. UI / UX 設計（`GENERATE` ウィンドウ統合）

[ce-meshless-ui-panel-reorganization.md](ce-meshless-ui-panel-reorganization.md) で構築された 6 ウィンドウ構成（`GENERATE`・`DOCUMENT`・`TOOLS`・`INSPECTOR`・`OBJECTS`・`HISTORY`）に沿って、`GENERATE` ウィンドウ内に `Generation mode` を統合する。

### 6.1 `GENERATE` ウィンドウのレイアウト

```text
┌─ GENERATE ──────────────────────── [−] ┐
│ Mode  [ Settlement ▾ / Terrain     ]   │  ← 新設：生成モード切替
│ [ Generate terrain ] [ Adopt ] [Cancel]│  ← Terrain 時はボタン文言を切替
│ Status: Ready                          │
├────────────────────────────────────────┤
│ Settlement 選択時:                     │
│   Settlement group / Population /      │
│   Plot pattern / Seed                  │
│ Terrain 選択時:                        │
│   Terrain type   [ auto (12種)     ▾ ] │  ← 新設：12種アーキタイプ
│   Relief class   [ auto / mountain ▾ ] │  ← 新設：起伏段階
│   Seed           [ 7o2luz    ] [🎲]    │
├────────────────────────────────────────┤
│ [ Basic ] [ Terrain ] [ Walls ] [ Adv ]│
│   ※ Terrain 時は Walls タブを非活性/   │
│      非表示にし、Terrain タブを初期選択 │
└────────────────────────────────────────┘
```

### 6.2 `Terrain` タブ内の詳細設定

`VectorCitySettingsPanel.ts` の `Terrain` タブに、Terrain モード時に有効となる設定を配置する（既存の `coast`, `river1/2`, `elevationPreset`, `fortTerrain` 等との整合を保つ）。

- **Terrain モード有効時**:
  - `Terrain type`（`auto` ＋ 12 種アーキタイプ）
  - `Relief class`（`auto`, `lowland`, `hill`, `upland`, `mountain`）
  - `Relief scale`（既存の `elevationRelief` スライダー/数値入力を共用、上限 `2.5`）
  - `Water preset`（`auto`, `none`, `river`, `two-rivers`, `lake`, `coast`）
  - `Meander strength`（蛇行の強さ `0.0 〜 1.0`）
  - `River width scale`（川幅倍率 `0.5 〜 2.0`）
  - `Erosion strength`（侵食の強さ `0.0 〜 1.0`）
  - `Terrain rotation`（地形方位 `auto` または `0〜360°`）
  - `Forest`（既存の `forestSettings`: `off` / `surroundings` 等、`sparse` / `standard` / `dense`）
  - `Biome`（既存の `biomeKey`: 森林の樹種・地表色の決定に使用）
- **Terrain モード時に無効化・非表示にする項目**:
  - `Settlement group`、`Target population`、`Plot pattern`（クイック領域）
  - `Walls` タブ内の市壁・城郭設定、`Basic` タブの `plaza` / `temple` / `housingCulture` 等

### 6.3 生成後の操作（既存ツールとの連携）

Terrain モードで生成・採用（Adopt）したドキュメントに対して、ユーザーは直ちに既存のツールを使用できる。
- **表示確認**: 2D 等高線・崖表示および 3D 鳥瞰ビュー（`VectorPresentationPanel`）で地形・水系・森林を確認。
- **配置試験**: `TOOLS > Objects`（`VectorObjectPanel`）や `TOOLS > Landmarks` で建物・砦部品を地形上に手動配置、`TOOLS > Roads` で地形に沿った手動道路を引く。

---

## 7. 計測指標と自動監査・検証基準

12 種アーキタイプ × 複数シード（各 3〜5 シード、計 36〜60 本）を一括生成し、CLI 監査テストで以下の指標を定量検証する。

### 7.1 共通・水系整合指標

| 指標名 | 定義 | 合格基準 |
| --- | --- | --- |
| `docValidationErrors` | `assertVectorDocument(doc)` のエラー数 | **0 件**（全数） |
| `riverMonotonicDownstream` | 各河川の上流→下流サンプル標高が単調非増加（`bed[i+1] <= bed[i] + 0.05 m`）か | **100%** |
| `riverThalwegOffsetMeters` | 河川中心線上の地形標高と、横断方向 `±30 m` 内の最深点標高との差の平均 | **平均 `<= 1.5 m`**（崖越え・浮き川 0 件） |
| `riverBankCutWidthMeters` | `follow-heightmap` 適用時の河岸整形幅 | **`<= 6.0 m`**（周囲の地形・崖を削らない） |
| `generationComputeMs` | 1 枚あたりの生成時間（Stage 1〜6 合計） | **中央値 `<= 150 ms`、最大 `<= 300 ms`** |
| `reliefJsonChars` | `JSON.stringify(doc.environment.relief).length` | **`<= 150,000` 文字**（`200,000` 上限内） |

### 7.2 アーキタイプ別形態指標

| 対象アーキタイプ | 形態指標 | 合格基準 |
| --- | --- | --- |
| `omega-meander` | 蛇行中心線の累積偏角（曲流度）と、Ω 内側コア頂部と周囲河床との比高 `coreReliefMeters` | 偏角 `>= 200°`、中央高台比高 `>= 15 m`（`upland`/`mountain` 時 `>= 35 m`） |
| `coastal-pass` | 海と急崖（勾配 `>= 0.7`）に挟まれた通行帯の最小幅 `minPassWidthMeters` と、両端平地からの連続通行可能性（歩行可能勾配 `<= 0.2` で貫通） | 最狭部幅 `20〜80 m`、両端平地間が歩行可能勾配で途切れず連結 |
| `mountain-pass` | 左右の急峻壁の比高と最狭部鞍部幅 | 両壁比高 `>= 30 m`、鞍部通行帯幅 `25〜90 m` |
| `deep-gorge` | 峡谷底と両岸リム台地との比高 | リム比高 `>= 35 m`（`mountain` 時 `>= 80 m`） |
| `lakeside` | 抽出された湖ポリゴン数と面積割合 | 湖数 `>= 1`、湖面積がマップの `5%〜45%` |

---

## 8. 段階的な実装計画（Phase T0〜T5）

| Phase | 内容 | 主な対象ファイル | 完了基準 |
| --- | --- | --- | --- |
| **T0** | 基盤抽出・型定義・`terrain.ts` / `coast.ts` 拡張 | `heightmapEngine.ts`, `fortTerrain.ts`, `types/generationSettings.ts`, `types/vector/relief.ts`, `types/vector/document.ts`, `terrain.ts`, `coast.ts`, `validation/*` | 既存 `fort` テストが一切壊れず、`follow-heightmap` と `heightmap-level` の単体テストが通る |
| **T1** | Heightmap からの水系導出エンジン | `heightmapHydrology.ts` | 合成 heightmap から海・湖（`<= 512` 頂点・非自己交差）と単調降下する蛇行河川 `VectorPath` を安定抽出できる |
| **T2** | 12 種アーキタイプ・`generateVectorTerrain`・Worker 統合 | `terrainArchetypes.ts`, `terrainGeneration.ts`, `dispatch.ts`, `vectorGenerationWorker.ts`, `forest.ts` | 12 種 × 3 シードが CLI 生成でき、§7 の全指標が合格基準を満たす |
| **T3** | 3D 崖細分一般化・2D 等高線/崖表現 | `renderData.ts`, `documentSvg.ts` | `rock-mass` なしの `deep-gorge`・`coastal-pass`・`escarpment-cliff` が 3D でシャープな岩崖として描画される |
| **T4** | UI 統合・i18n・パリティ更新 | `VectorGenerationPanel.ts`, `VectorCitySettingsPanel.ts`, `VectorEditorPage.ts`, `editorMessages.ts`, `settingSupport.ts`, `ce-meshless-parity.json` | `GENERATE` ウィンドウで `Terrain` モード切替・12 種生成・Adopt・2D/3D 表示が完結し、UI テストが通る |
| **T5** | 全体監査・ブラウザ目視確認・ドキュメント確定 | CLI 監査テスト、ブラウザ検証 | 全 12 種の 2D/3D 目視確認、`npm run lint` および関連テスト全通過、結果を本設計書へ追記 |

---

## 9. 将来の拡張ロードマップ（第 2・第 3 段階への接続）

本設計書の実装（Phase T0〜T5）完了後、ユーザー要望の最終ゴールへ繋ぐための拡張設計を以下に予定する。

1. **第 2 段階（手動起伏調整・地形スカルプト）**:
   - 詳細設計（設計確定）: [ce-meshless-terrain-sculpting.md](ce-meshless-terrain-sculpting.md)
   - meshless 全文書共通の `129×129` `VectorReliefLatticePart` に対し、`TOOLS > Terrain` から 3D ビュー上で直接地形ブラシ（隆起 `raise`・掘削 `lower`・平滑 `smooth`・平坦化 `flatten`・崖立て `steep`・局所侵食 `erode`・スロープ造成 `ramp`）を適用する（2D SVG でのライブ編集・Canvas 化は行わない）。
   - 水源配置（`waterSources`）＋水量（`discharge`）に応じた Fill-Spill 川・湖形成、指定標高以下水没（`floodLevelMeters`）、既存河川の谷底再吸着、および森林再追従を行う「水系再計算」を用意する。
2. **第 3 段階（地形上への手動城郭・建物配置と `fort` 連携）**:
   - 建物・城壁・門・塔を地形上に配置する際、建物直下の局所的な土工（`earthworks.platform` / `road-grade`）を自動生成して傾斜地に水平な基礎・階段・坂道を作れるようにする。
   - さらに将来的には、本設計の `heightmapEngine` + `heightmapHydrology` の「Terrain-First（地形と溝を先に作り、その中の自然要害地点と尾根に城を据える）」アプローチを `settlementGroup === "fort"` 側へも展開し、§1.2 で述べた現行 `fort` の地形破綻の根本解消に繋げる。

---

## 10. 確定した設計判断（2026-12-18）

2026-12-18、判断 1〜5 はすべて推奨案 **A** で確定した。

### 判断 1: `GENERATE` ウィンドウの `Generation mode` の選択肢

- **確定: 案 A** — `Settlement`（集落・砦）と `Terrain`（地形のみ）の 2 択にする
  - meshless では既に `Settlement group` で `fort` を含む全 9 集落種別を選べるため、`city` / `fort` を `mode` に重複させず「建造物付きの集落（`Settlement`）か、純粋な自然地形（`Terrain`）か」の 2 択に整理する（内部の `GenerationSettings.mode` 型は mesh-first 互換の `"city" | "fort" | "terrain"` を維持し、UI 上で `Settlement` 時は `"city"`、Terrain 時は `"terrain"` として扱う）。
- *採らなかった案 B*: mesh-first と同じ `City` / `Fort` / `Terrain` の 3 択にする。

### 判断 2: Terrain 生成後の「建造物を後から自動生成する（Develop）」導線

- **確定: 案 A** — 初期段階（本書）では純粋な地形生成に集中し、自動集落載せは後続フェーズとする
  - まずは多様な地形の品質と、既存 `TOOLS > Objects` / `Roads` での手動配置を確実に仕上げる。生成済み Terrain を土台に自動で町・砦を載せる機能（`Develop` 連携）は、Terrain の完成後に別設計で扱う。
- *採らなかった案 B*: 最初から生成済み Terrain の上に `Develop` で集落や `fort` を自動生成できるようにする。

### 判断 3: FMG 連携サイト（`descriptor` あり）で `Terrain` モードを実行した時の挙動

- **確定: 案 A** — `Terrain type === "auto"` の時は FMG 標高・水系をベースに高解像度地形化し、明示アーキタイプ選択時はその地形を新規生成する
  - FMG の地図から「この場所の地形だけを取り出したい」用途と、「特定アーキタイプを試したい」用途の両方に応えられる。
- *採らなかった案 B*: FMG 連携時は常に FMG 標高を使い、12 種アーキタイプはスタンドアロン時のみ有効にする。

### 判断 4: Terrain モードにおける森林（`forestSettings`）の既定値

- **確定: 案 A** — 既定で `surroundings` / `standard`（急崖・水域は自動除外）を有効にし、設定で `off` にもできる
  - 2D/3D で見た時に起伏や谷のスケール感が掴みやすく、mesh-first の `Terrain` モード（`CityEditorPage.ts` L2786 で既定 `surroundings` / `standard` を自動設定）とも一貫する。
- *採らなかった案 B*: 既定は `off`（裸地のみ）にする。

### 判断 5: heightmap 標準格子解像度とデータ上限

- **確定: 案 A** — `129 × 129`（1200 m マップで約 `9.38 m` 間隔・JSON 約 95 KB）を標準とし、急崖は 3D 描画時の `1 m` 局所細分で補う
  - 現行の `validVectorRelief` の上限（`65,536` 点、`200,000` 文字）を変更せずに済み、生成速度（`<= 300 ms` 目標）と保存ファイルサイズのバランスが最も良い。
- *採らなかった案 B*: `193 × 193`（約 215 KB）や `257 × 257`（約 380 KB）を標準にし、ドキュメント検証上限を緩和する。

---

## 11. Phase T0 実装・検証記録（2026-12-18）

### 11.1 実装内容

1. **型定義の拡張**:
   - `src/city-editor/types/generationSettings.ts`: `TERRAIN_ARCHETYPES`（12 種）、`TERRAIN_RELIEF_CLASSES`（4 種）、`TERRAIN_WATER_PRESETS`（6 種）、`TerrainGenerationSettings`、および `GenerationSettings.terrainGeneration` を追加。
   - `src/city-editor/types/vector/relief.ts`: `VectorReliefChannelMode`（`"carve-valley" | "follow-heightmap"`）、`VectorReliefShoreMode`（`"ease-land" | "heightmap-level"`）、`VectorRelief.waterLevels` をオプショナルで追加（後方互換維持）。
   - `src/city-editor/types/vector/document.ts`: `VectorTerrainSummary` と `VectorCityDocument.context.terrainSummary` を追加。
2. **バリデーションの拡張**:
   - `src/city-editor/generators/vector/validation/environment.ts`（`validVectorRelief`）: `channelMode`・`shoreMode`・`waterLevels` の型および値範囲・キー数検証を追加。
   - `src/city-editor/generators/vector/validation/document.ts`（`validateVectorDocument`）: `context.terrainSummary` のスキーマ検証を追加。
3. **共通 Heightmap エンジンの抽出と拡張**:
   - `src/city-editor/generators/vector/terrain/heightmapEngine.ts` を新設し、`fortTerrain.ts` のコア演算・2 層格子ビルダーを汎用化するとともに、新規 6 プリミティブ（`noise`［fBm / ridged］・`meanderChannel`［攻撃斜面/滑走斜面の非対称谷］・`terrace`・`saddle`・`basin`［流出ノッチ sill 付き］・`seaSlope`［陸側保全］）、`applyHeightmapErosion` の `erosionMask`・`useMfdFlow`・`hardRockElevationMeters` 対応、および標準 `129×129` 単層ビルダー `buildHeightmapLattice` を実装。
   - `src/city-editor/generators/vector/terrain/fortTerrain.ts` は `fort-terrain:ops` シードタグと全公開 API を維持したまま `heightmapEngine.ts` へ委譲する構成に整理。
4. **地盤評価・海岸整形の拡張**:
   - `src/city-editor/generators/vector/coast.ts`: `VectorCoastOptions`（`easeLand?: boolean`）を追加し、`easeLand: false` 時は水底のみ整形して陸側斜面（海蝕崖・海岸隘路）を 1:6 で寝かせないよう拡張。
   - `src/city-editor/generators/vector/terrain.ts`: `channelMode === "follow-heightmap"` 時に河岸整形幅を `2〜6 m` に制限・河川反転チェックを抑止し、`shoreMode === "heightmap-level"` 時に `relief.waterLevels` 参照と `easeLand: false` 適用を追加。
5. **単体テストの追加と発見事項**:
   - `heightmapEngine.test.ts` を新設し、新規 6 プリミティブ・侵食マスク/MFD・`129×129` 生成（`validateVectorDocument` 0 件・JSON < 150 KB）を検証。
   - `coast.test.ts`・`terrain.test.ts` に `easeLand: false`、`follow-heightmap`、`heightmap-level`、`terrainSummary` 不正値拒否のテストを追加。
   - 確認時に `validateVectorGeneration`（`validation/generation.ts` L51）が `site.domain.length >= 1` を必須としていることが判明したため、Phase T2 にて Terrain 時にフレーム矩形を入れるか、空配列を許容するかを §2.1 に明記した。

### 11.2 検証結果

- 関連テスト 6 ファイル（`heightmapEngine.test.ts`, `fortTerrain.test.ts`, `strongholdRelief.test.ts`, `coast.test.ts`, `terrain.test.ts`, `validation/document.test.ts`）: **全 47 テスト合格**（`fortTerrain.test.ts` の 2 層格子中央値 `8.11 ms` < `12 ms` 維持）。
- `npm run lint`（Biome チェック + `lint:legacy` 全項目）: **指摘 0 件で通過**。
- 次工程: **Phase T1（`heightmapHydrology.ts`：静水域の Marching Squares ポリゴン抽出および 3 モード対応の谷底吸着蛇行河川導出）** へ進む。

---

## 12. Phase T1 実装・検証記録（2026-12-18）

### 12.1 実装内容

1. **水系導出エンジン `src/city-editor/generators/vector/terrain/heightmapHydrology.ts` の新設**:
   - **`extractStandingWaterBodies`**: 外周 1 セルパディング付き Marching Squares により、`waterLevelMeters` 以下の海（外周接触）および内陸湖（閉鎖水域）を閉ループ等高線として抽出し、境界固定 Chaikin 平滑化＋Ramer–Douglas–Peucker 簡略化（頂点数 `<= 400`、`<= 512` 上限内）・中島 hole 割り当て・`simpleContour` 保証を行う。さらに `minDepressionDepthMeters` 指定時は Priority-Flood による閉鎖窪地（`filled - elev`）を検出し、周囲の溢水高（`lakeLevel = maxFilled - 0.15`）で高地・山間の湖を独立水位として抽出する機能を備えた。
   - **`computePriorityFloodFlow`**: `Heap` を用いた Barnes Priority-Flood による窪地埋め・D8 流向 `flowDir`・集水面積 `flowAcc` の算出。
   - **`extractHeightmapRivers`**:
     - `"drainage"`（自然集水・本流＋最大支流または第 2 水系の 2 本対応）
     - `"guided"`（ガイド線横断帯上の動的計画法［Viterbi DP］による侵食後谷底 thalweg 吸着）
     - `"lake-connected"`（湖流入河川＋湖再進入を禁止した `outletFlow` による真の溢水点 `sill` からの流出河川）
     の 3 モードを実装し、サブセル谷底微調整・標高上昇ガード付きスムージング・スパイク除去・上流→下流へ漸増する `WidthStation` 付き 3 次ベジェ `VectorPath` 化・`pathSurface(path)` 100% 通過リトライを実装した。
   - **`measureRiverHydrologyMetrics` / `deriveHeightmapHydrology`**: 谷底一致度（横断 `±30 m` 最深点との差）および下流単調降下性を計測する統合エントリを実装した。
2. **実装時に判明した技術的知見**:
   - `geom.ts` の `polygonArea` は `(poly[j][0] + poly[i][0]) * (poly[j][1] - poly[i][1]) / 2` を計算するため、反時計回り（CCW）の外周ループは**負値**、時計回り（CW）の島 hole は**正値**となることを確認し、それに合わせて外周・hole 判定を実装した。
   - 湖の流出河川探索では、湖セルを通常通り sink にすると岸辺セルの `flowDir` が湖へ逆流してしまい溢水点を選べないため、湖セルを壁（`1e6`）に置き換えた専用の `outletFlow` を用いて外周/海へ抜ける真の `sill` を特定する方式とした。

### 12.2 検証結果

- **新設単体テスト** [heightmapHydrology.test.ts](../../src/city-editor/generators/vector/terrain/heightmapHydrology.test.ts):
  - 海ポリゴン抽出（`seaSlope`）、湖＋中島 hole 抽出と極小水たまり除外、自然集水 1 本・2 本（合流）、Ω 曲流ガイド DP 谷底吸着（`meanThalwegOffsetMeters <= 1.5 m`）、高地湖の窪地検出＋流入・流出河川接続、全ケースの `pathSurface`・`validateVectorDocument` 0 件・`vectorTerrain` 単調降下を確認。
- **テスト実行**: `heightmapHydrology.test.ts`, `heightmapEngine.test.ts`, `terrain.test.ts`, `validation/document.test.ts` の **4 ファイル・全 39 テスト合格**。
- **`npm run lint`**: Biome チェック＋`lint:legacy`（`lint:architecture` 循環参照なし検査含む）**指摘 0 件で通過**。
- 次工程: **Phase T2（12 種アーキタイプ設計図 `terrainArchetypes.ts`・`generateVectorTerrain`・`dispatch.ts` / `vectorGenerationWorker.ts` 統合）** へ進む。

---

## 13. Phase T2 実装・検証記録（2026-12-18）

### 13.1 実装内容

1. **バリデーションと急崖・しきい値等高線抽出**:
   - `src/city-editor/generators/vector/validation/generation.ts`（`validateVectorGeneration`）: `doc.context.terrainSummary` が設定された Terrain モード文書に限り `site.domain: []`（都市領域なし）を許容するよう拡張。
   - `src/city-editor/generators/vector/terrain/heightmapHydrology.ts`: 汎用しきい値ポリゴン抽出 `extractThresholdPolygons`（`contourPolygonsForField` の `<= level` 内側規約に合わせて符号反転で接続）と急崖ポリゴン抽出 `extractSteepSlopePolygons`（`|grad h| >= minSlope`）を実装・公開。
2. **12 種地形アーキタイプ設計図 `src/city-editor/generators/vector/terrain/terrainArchetypes.ts`**:
   - `resolveTerrainArchetype`・`defaultReliefClassForArchetype`・`buildTerrainArchetypePlan` を実装し、全 12 種（`alluvial-plain`・`rolling-hills`・`river-confluence`・`omega-meander`［Ω 曲流＋中央高台］・`deep-gorge`・`lakeside`・`escarpment-cliff`・`isolated-crag`・`mountain-range`・`coastal-pass`［テルモピュライ型：`buildErosionMask` と `postOps` で狭隘路 `4.5..13.5 m` を保全］・`mountain-pass`・`coastal-headland`）と `waterPreset` 上書き・`reliefClass` / `reliefScale` / `meanderStrength` / `riverWidthScale` / `erosionStrength` / `rotationDegrees` を接続。
3. **Terrain モード生成器 `src/city-editor/generators/vector/generation/terrainGeneration.ts`**:
   - `generateVectorTerrain` を実装し、単独生成（12 種アーキタイプ → `129×129` 格子・侵食・水系導出 → `channelMode: "follow-heightmap"`・`shoreMode: "heightmap-level"`）および FMG 連携切替（`descriptor` あり＋`archetype: "auto"` 時は `descriptor.terrain.heightfield` を `129×129` へバイリニア補間＋微細ノイズ/水マスク保全侵食で `relief.source = "fmg"`、明示指定時は指定アーキタイプで新規生成）を実現。
   - 森林（`applyTerrainWoodland`）は既定 `surroundings` / `standard` とし、`vectorTreesGrow` による気候・バイオーム判定を踏まえつつ、`extractThresholdPolygons`＋河川/静水域ラスタ除外マスクで急崖（`slope >= 0.7`）・水域を避けるパッチを生成して `validateVectorForest` 通過と `< 300 ms` 予算を両立（1 万頂点超の巨大外周ポリゴン化と `regionsOverlap` 多重呼び出しによる 2.8 秒遅延を回避）。
4. **ディスパッチ・ワーカークライアント・リクエスト連携**:
   - `src/city-editor/generators/vector/generation/dispatch.ts`（`VectorDispatchTask`・`vectorTaskSettlementGroup`・`dispatchVectorGeneration`・`dispatchVectorGenerationAsync`）および `src/city-editor/services/vectorGenerationWorkerClient.ts`（`VectorGenerationTask`）へ `{ kind: "terrain"; settings: VectorTerrainTaskSettings }` を追加（`vectorGenerationWorker.ts` は `dispatchVectorGenerationAsync` 経由でそのまま対応）。
   - `src/city-editor/generators/vector/generation/editorCity.ts` に `vectorTerrainRequest`（`VectorTerrainChoices`・`VectorTerrainRequest`）を追加。

### 13.2 検証結果

- **新設単体テスト** [terrainGeneration.test.ts](../../src/city-editor/generators/vector/generation/terrainGeneration.test.ts):
  - 全 12 種アーキタイプ × 3 シード（36 通り）で `elapsedMs < 300 ms`、`validateVectorDocument(doc) === []`、relief JSON `<= 150,000` 文字、`site.domain === []`、`urban === undefined`、`129×129` 格子、全河川の上流→下流単調降下を確認。
  - 形態特性（`omega-meander` 中央高台、`coastal-pass` 海岸＋狭隘路＋背後の高峻崖壁、`deep-gorge` 峡谷落差、`lakeside` 湖＋接続流、`river-confluence` 合流 2 河川）、`waterPreset` 上書き、`forestSettings`（既定 `surroundings`／`legacy` 無効化）、FMG 連携モード切替、`dispatchVectorGeneration` / `vectorTerrainRequest` 通し動作を確認。
- **テスト実行**: `terrainGeneration.test.ts`, `heightmapHydrology.test.ts`, `heightmapEngine.test.ts`, `validation/document.test.ts`, `generation/dispatch.test.ts` の **5 ファイル・全 38 テスト合格**（Biome 整形後の再実行で確認済み）。
- **`npm run lint`**: Biome チェック（4,760 ファイル）＋`lint:legacy`（`lint:architecture` 975 モジュール検査含む）**指摘 0 件で通過**。
- 次工程: **Phase T3（3D 崖細分一般化・2D 等高線/崖表現：`renderData.ts`・`documentSvg.ts`）** へ進む。

---

## 14. Phase T3 実装・検証記録（2026-12-18）

### 14.1 実装内容

1. **3D 自然崖の 1 m 局所細分と岩肌勾配色（`src/city-editor/renderers/vector/renderData.ts`）**:
   - `cliffs` 判定を `rock-mass` 専有から一般的な `terrain.relief` へ拡張し、`hasRockMass` 時は従来の `CLIFF_CELL_GRADE = 1.5` を無制限適用、`hasRockMass` なしの自然地形では `NATURAL_CLIFF_CELL_GRADE = 1.0` で候補抽出し落差順上位 `MAX_NATURAL_CLIFF_CELLS = 4000` セルまで 1 m 級に細分する頂点数保護付き細分を導入した。
2. **2D 等高線間隔・計曲線・水面クリッピング・自然崖ケバ**:
   - `renderData.ts`: `VectorRenderData` にオプショナルな `contourIntervalMeters` と `niceTerrainContourInterval`（標高差 `<= 28 m` → `2 m`、`<= 90 m` → `5 m`、`<= 240 m` → `10 m`、超 → `20 m`）を追加。Terrain モード文書（`doc.context.terrainSummary`）では河川・海・湖の水面上（`terrain.waterAt(p) !== null`）の等高線頂点を除外した。
   - 急崖セルを持つ自然地形には `naturalCliffHachures`（勾配 `>= 1.0`・崖眉フィルタ・`HACHURE_SPACING_METERS` 間引き・落差 `>= 7.5 m`・上限 `MAX_NATURAL_CLIFF_HACHURES = 1200`・水上除外）を実装し、ケバ位置の等高線を分断した。
   - [documentSvg.ts](../../src/city-editor/renderers/vector/documentSvg.ts): `data.contourIntervalMeters * 5` ごとの計曲線（index contour）を濃色太線（`#6a5f50`・幅 `1.0`・`data-vector-contour-index="true"`）で描き分けた。
3. **河川ポリゴンの頂点予算保護（`src/city-editor/generators/vector/terrain/heightmapHydrology.ts`）**:
   - 検証中に沖積平野 `alluvial-plain` の蛇行河川リボン（`pathSurface`）が 16,000 頂点超となり `regionBoolean(..., [frame], "intersection")` で `Error: region-budget` を起こす事象を確認したため、`buildValidatedRiverPath` で `pathSurface` 頂点数上限（`9000`、最終フォールバック `<= 15000`）を超える過密ノットを平滑・間引きする保護を追加した。

### 14.2 検証結果

- **新設単体テスト** [renderData.terrain.test.ts](../../src/city-editor/renderers/vector/renderData.terrain.test.ts)（全 7 テスト）:
  - `deep-gorge`・`coastal-pass`・`escarpment-cliff`（`rock-mass` なし）で 3D メッシュ細分・岩肌頂点色（`r < 0.72`）・陸上ケバ（`1..1200`）・SVG 計曲線/ケバ属性（`[data-vector-contour-index="true"]`・`[data-vector-cliff-hachures]`）を確認。
  - `alluvial-plain` で `2 m` 等高線間隔とケバ誤検出 0 件、`mountain-range` で細分頂点数 `< 300,000`、`coastal-pass`・`lakeside` で等高線点の静水域混入 0 件を確認。
- **テスト実行**: `renderData.terrain.test.ts`, `renderData.test.ts`, `terrainGeneration.test.ts`, `heightmapHydrology.test.ts` の **4 ファイル・全 20 テスト合格**（Biome 整形後の再実行で確認済み）。
- **`npm run lint`**: Biome チェック（4,761 ファイル）＋`lint:legacy`（`lint:architecture` 975 モジュール検査含む）**指摘 0 件で通過**。
- 次工程: **Phase T4（UI 統合・i18n・パリティ更新：`VectorGenerationPanel.ts`・`VectorCitySettingsPanel.ts`・`VectorEditorPage.ts`・`editorMessages.ts`・`settingSupport.ts`・`ce-meshless-parity.json`）** へ進む。

---

## 15. Phase T4 実装・検証記録（2026-12-18）

### 15.1 実装内容

1. **多言語リソースの追加（`src/i18n/locales/editors.en.json`・`src/i18n/locales/editors.ja.json`）**:
   - `cityEditor.vector.generation` 配下に `generationMode`・`generationModes`（`settlement` / `terrain`）・`terrain`・`readyTerrain`・`terrainType`・`terrainReliefClass`・`terrainResult` を追加。
   - `cityEditor.vector.settings` 配下に `terrainArchetype`（`auto` ＋ 12 種 `terrainArchetypes`）・`terrainReliefClass`（`auto` ＋ 4 段階 `terrainReliefClasses`）・`terrainWaterPreset`（`auto` ＋ 5 種 `terrainWaterPresets`）・`terrainMeanderStrength`・`terrainRiverWidthScale`・`terrainErosionStrength`・`terrainRotation` および説明文を追加。
2. **`GENERATE` クイック生成パネル統合（`src/city-editor/components/vector/VectorGenerationPanel.ts`）**:
   - 最上部に `generationMode`（`Settlement` / `Terrain`）セレクトを新設し、Terrain 選択時は主ボタン文言を `Generate terrain`（`terrain`）へ切替え、`settlementGroup`・`population`・`plotFabric` を隠してクイック `terrainType`・`terrainReliefClass` を表示し、`skeleton`（`generate`）・`develop` ボタンを無効化。
   - 実行時は `vectorTerrainRequest` → `dispatch`（`kind: "terrain"`）で生成し、採用・`terrainResult` ステータス更新・タイミング出力に対応。`syncTerrainSettings` で `Terrain` タブ設定と双方向同期。
3. **詳細設定パネル `Terrain` タブ（`src/city-editor/components/vector/VectorCitySettingsPanel.ts`）**:
   - 7 種の Terrain モード専用設定（`terrainArchetype`・`terrainReliefClass`・`terrainWaterPreset`・`terrainMeanderStrength`・`terrainRiverWidthScale`・`terrainErosionStrength`・`terrainRotation`）を追加し、`forestMode`（Terrain 既定 `surroundings` 表示）・`forestDensity`・`elevationRelief`（`Relief scale`）と合わせて `Terrain` タブ（`TERRAIN_KEYS`）へ配置。
   - Terrain モード時は集落向け地形設定（`coast`・`river1/2`・`elevationPreset`・`landform`・`fortTerrain`・`fortRelief`・`approachBearings`・`port*`）・壁・城・建物・集落設定を無効化・整理し、Settlement モード復帰時に再有効化。
4. **タブ連動とパリティ更新**:
   - [VectorEditorPage.ts](../../src/city-editor/components/vector/VectorEditorPage.ts): Terrain モード時に `Walls` タブボタンを非活性・非表示化し、切替時に `Terrain` タブを自動選択（`syncGenerateTabs`）し、両パネル間で選択内容を同期。
   - [settingSupport.ts](../../src/city-editor/generators/vector/generation/settingSupport.ts)・[ce-meshless-parity.json](data/ce-meshless-parity.json): `mode` 項目の対応状況を `missing`（`P9`）から `equivalent`（`T4`）へ更新。

### 15.2 検証結果

- **単体テスト追加・実行**:
  - [VectorGenerationPanel.test.ts](../../src/city-editor/components/vector/VectorGenerationPanel.test.ts)（17 テスト）: `Settlement` ↔ `Terrain` 切替、クイック項目の表示・ボタン活性状態、`Generate terrain` による `omega-meander` 生成と `validateVectorDocument(doc) === []` を検証。
  - [VectorCitySettingsPanel.test.ts](../../src/city-editor/components/vector/VectorCitySettingsPanel.test.ts)（10 テスト）: Terrain モード時の 7 設定・`elevationRelief`・`forestMode` 有効化と `terrainGeneration` 更新、集落向け地形・市壁設定の無効化／非表示、Settlement 復帰を検証。
  - `VectorGenerationPanel.test.ts`, `VectorCitySettingsPanel.test.ts`, `settingSupport.test.ts`, `editorMessages.test.ts` の **4 ファイル・全 39 テスト合格**（Biome 整形後の再実行で確認済み）。
- **`npm run lint`**: Biome チェック（4,761 ファイル）＋`lint:legacy`（`lint:i18n` ハードコード文字列 0 件・`lint:architecture` 975 モジュール検査含む）**指摘 0 件で通過**。
- 次工程: **Phase T5（全体監査・ブラウザ目視確認・ドキュメント確定）** へ進む。

---

## 16. パフォーマンスチューニングおよび Phase T5 全体監査・ブラウザ目視確認記録（2026-12-18）

### 16.1 パフォーマンスチューニング実施内容と定量効果

Phase T4 完了時点で V8 CPU プロファイリングと 12 種アーキタイプ計測を行った結果、河川コリドー検索（`corridorStation` が `vectorRenderData` の約 86.5%）および heightmap 生成・水系導出の反復処理が主要ボトルネックであることが判明したため、以下の最適化を実施した。

1. **河川コリドー検索の階層空間インデックス化**（`src/city-editor/generators/terrainField/corridor.ts`）:
   - `candidateEntry` を SoA 配列（`ax`, `ay`, `dx`, `dy`, `invLenSq` 等）＋全体 BBox＋16 セグメントごとのチャンク BBox＋`12 m` 遅延セルキャッシュ（`CANDIDATE_CELL_METERS = 12`）へ刷新し、`findNearestCorridor` でオブジェクト確保なしに `corridorStation` / `corridorGround` / `corridorWaterAt` を評価。
2. **地盤評価・補間・街路評価の重複解消**:
   - `src/city-editor/generators/vector/terrain.ts`: `heightAt` で `relief` ありかつ橋梁なし時は `waterAt` の二重呼び出しを省き `naturalAt` を直接使用。
   - `src/city-editor/generators/vector/relief.ts`: `latticeHeight` から内部クロージャと一時配列を撤去し、単一格子・土工なしの `reliefHeightFunction` 直接パスを追加。
   - `src/city-editor/renderers/vector/reliefStreets.ts`: 街路・広場なし時（`noStreets`）の `finishGround` / `roadAt` / `surfaceAt` を即返却化。
   - `src/city-editor/renderers/vector/renderData.ts`: `yardGroundFromNatural` / `groundAtFromNatural` でベースグリッドの `heightAt` 二重呼び出しを解消し、自然崖細分セル（`step / sub === 1` かつ `cuts.length === 0`）を周囲 `7×7` バッファ一括評価化。
3. **Heightmap 生成・侵食・水系導出・森林クリップの高速化**:
   - `src/city-editor/generators/vector/terrain/heightmapEngine.ts`: `noiseHash2d` 抽出・`applyNoiseOp` オクターブ定数事前計算・ワープ前距離枝刈り・ポリライン事前フラット化に加え、`applyHeightmapErosion` の `order.sort` を Float32 ビット変換による 3 パス基数ソートへ置換。
   - `src/city-editor/generators/vector/terrain/heightmapHydrology.ts`: `computePriorityFloodFlow` を `popOrder` 逆順累積化してソート撤去、`contourPolygonsForField` の頂点キー（`edgeVertexKey`）整数化、`deriveHeightmapHydrology` で丸め済み `lattice` を共有、`buildValidatedRiverPath` の間引き閾値を `Math.min(36, 18 + attempt * 4)` へ引き上げ。
   - `src/city-editor/generators/vector/generation/terrainGeneration.ts` / `geometry/surfaces.ts`: `applyTerrainWoodland` で `regionsOverlap(regions, water, 0.5)` による一括早期スキップを追加し、`buildPathSurface` の `unitDirection` を抽出。

#### Before / After 比較（シード `alpha`、事前計測 vs チューニング後実測）

| 指標 | Before（チューニング前） | After（チューニング後） | 主な改善例 |
| --- | --- | --- | --- |
| `generateVectorTerrain`（12 種 `alpha`） | `67.5 〜 217.2 ms` | **`12.1 〜 85.3 ms`** | `deep-gorge`: `201.6 → 25.8 ms`、`alluvial-plain`: `217.2 → 85.3 ms` |
| `vectorRenderData`（12 種 `alpha`） | `240.2 〜 8,020.0 ms` | **`37.0 〜 285.6 ms`** | `deep-gorge`: `8,020.0 → 126.0 ms`、`omega-meander`: `5,832.3 → 108.6 ms` |

### 16.2 Phase T5 品質監査で見つかった改善と対処

12 種 × 5 シード（60 本）の事前監査で確認した 3 件の品質課題を修正した。

1. **`river-confluence` の合流点段差解消**（`terrainArchetypes.ts`、`heightmapHydrology.ts`）:
   - 左右支流 `trough` の終端を `[-55, 35]` / `[55, 35]` に離し、本流 `trough` との 3 重窪地重なりを解消した。また、`extractHeightmapRivers` で支流終端を格子点ではなく確定済み `mainRiver.centerline` 上の最近傍点へスナップし、合流点の河床段差・非単調を解消した。
2. **`lakeside` の湖面積安定化**（`terrainArchetypes.ts`）:
   - 湖盆 `basin` 半径を `205×160 m` から `265×215 m` へ拡大し、全シードで湖面積割合が `7.2% 〜 8.8%`（§7.2 基準 `5% 〜 45%`）に収まるよう調整した。
3. **`coastal-pass` の狭隘路幅調整**（`terrainArchetypes.ts`）:
   - `coastEdge = 150 * s * sign`、`passBand.halfWidthMeters = 34 * s`、`buildErosionMask` 保護帯 `44 * s`、`postOps` 平坦帯半幅 `30 * s` に調整し、最狭部幅を `52 m`（§7.2 基準 `20 〜 80 m`）に収めた。
4. **`buildValidatedRiverPath` のリトライ安定化**（`heightmapHydrology.ts`）:
   - 試行回数上限を 10 回に引き上げ、頂点数上限超過時（`<= 15,000`）の最良候補 `bestOverBudget` をフォールバック保持することで、緩勾配平野（`alluvial-plain` / `rolling-hills`）での河川欠落を解消した。

### 16.3 §7 定量監査結果（12 種 × 5 シード = 60 本）

新設した自動監査テスト [terrainAudit.test.ts](../../src/city-editor/generators/vector/generation/terrainAudit.test.ts)（12 種 × 3 シード = 36 本）および 60 本 CLI 監査の計測結果は以下の通り。

| アーキタイプ | 生成平均 (`ms`) | `vectorRenderData` 平均 (`ms`) | 河川単調性 | 平均 thalweg ずれ (`m`) | 最大 Relief JSON (`chars`) | 形態指標メモ |
| --- | ---: | ---: | :---: | ---: | ---: | --- |
| `alluvial-plain` | 58.6 | 93.8 | 5 / 5 | 0.00 | 79,468 | 緩傾斜・自由蛇行 |
| `rolling-hills` | 43.4 | 81.3 | 5 / 5 | 0.21 | 80,140 | 波状丘陵＋谷 |
| `river-confluence` | 58.6 | 119.2 | 10 / 10 | 0.20 | 80,255 | Y 字 2 河川合流 |
| `omega-meander` | 47.2 | 112.9 | 5 / 5 | 0.00 | 80,842 | 偏角 `>= 200°`、中央高台比高 `>= 35 m` |
| `deep-gorge` | 25.5 | 116.5 | 5 / 5 | 0.00 | 95,905 | 高低差 `194〜209 m`（`>= 80 m`） |
| `lakeside` | 49.2 | 140.3 | 7 / 7 | 0.01 | 83,329 | 湖面積割合 `7.2% 〜 8.8%`（`5% 〜 45%`） |
| `escarpment-cliff` | 34.8 | 110.6 | 5 / 5 | 0.38 | 79,869 | ケスタ断崖＋河川 |
| `isolated-crag` | 11.1 | 37.0 | — | — | 80,388 | 独立岩峰＋1 方向尾根 |
| `mountain-range` | 39.4 | 129.1 | 5 / 5 | 2.45 | 92,744 | 主稜線・支脈＋谷 |
| `coastal-pass` | 18.4 | 161.2 | — | — | 87,623 | 最狭部幅 `52 m`（`20 〜 80 m`）、貫通勾配 `<= 0.2` |
| `mountain-pass` | 12.9 | 51.9 | — | — | 86,064 | 両壁比高 `>= 30 m`、鞍部幅 `36 〜 44 m` |
| `coastal-headland` | 10.8 | 107.6 | — | — | 79,591 | 海蝕崖岬＋湾 |

- **§7.1 全体集計（60 本）**:
  - `docValidationErrors`: **0 件**（全 60 本合格）
  - `riverMonotonicDownstream`: **47 / 47 本（100%）**
  - `riverThalwegOffsetMeters`（全体平均）: **`0.37 m`**（基準 `<= 1.5 m` 合格）
  - `generationComputeMs`: **中央値 `36.4 ms` / 最大 `78.1 ms`**（基準 中央値 `<= 150 ms`・最大 `<= 300 ms` 合格）
  - `reliefJsonChars` 最大: **`95,905` 文字**（基準 `<= 150,000` 合格）

### 16.4 実ブラウザ 2D / 3D 目視確認結果（Playwright Google Chrome）

Vite dev サーバ（`http://localhost:5179/Fantasy-Map-Generator/city-editor/`）上で Playwright Google Chrome（SwiftShader WebGL 有効）を用い、meshless 切替 → `Mode: Terrain` → 全 12 種アーキタイプの 2D / 3D 表示を目視確認した。

- **UI 動作**: `Mode: Terrain` 切替で `Terrain type`・`Relief class`・`Generate terrain`（`dataset.generationMode="terrain"`）が表示され、`Walls` タブが非表示・`Terrain` タブが選択されることを確認。全 12 種で即時生成・反映（100〜274 ms、初回 JIT のみ 449.5 ms）し、コンソールエラー・ページエラー・HTTP エラーは Terrain 操作中 **0 件**（初期ページ読込の別ルート 404 を除く）。
- **2D / 3D 視覚所見**:
  - 全 12 種で WebGL `<canvas>`（`1440×900`）が正常描画され、地形スパイク・浮き川・水域への森林被りなどの破綻はなし。
  - `omega-meander` の Ω 字曲流と中央高台・外岸岩肌、`deep-gorge` の急崖峡谷と河床水流、`lakeside` の中島付き湖と流入出河川、`river-confluence` の Y 字合流、`escarpment-cliff`・`isolated-crag`・`mountain-range`・`mountain-pass`・`coastal-headland` の急崖ケバ・岩肌勾配色・計曲線がそれぞれ意図通り視認できた。
  - 補足所見: `coastal-pass` は 52 m 狭隘通路と海・崖壁が明瞭に成立している一方、`postOps` での標高クランプ境界が 2D/3D でやや直線的な段差線として視認されるため、第 2 段階以降の地形ブラシ・自然化改善時のブラッシュアップ対象として控える。

### 16.5 最終検証結果と次期ロードマップへの引き継ぎ

- **関連テスト実行（14 ファイル）**: `corridor.test.ts`, `heightmapEngine.test.ts`, `heightmapHydrology.test.ts`, `fortTerrain.test.ts`, `terrain.test.ts`, `coast.test.ts`, `renderData.terrain.test.ts`, `renderData.test.ts`, `reliefStreets.test.ts`, `validation/document.test.ts`, `terrainGeneration.test.ts`, `terrainAudit.test.ts`, `VectorGenerationPanel.test.ts`, `VectorCitySettingsPanel.test.ts` — **14 ファイル・全 96 テスト合格**。
- **`npm run lint`**: Biome チェック（4,762 ファイル）＋`lint:legacy`（`lint:architecture` 975 モジュール・`lint:i18n` 0 件含む）— **エラー・警告ともに 0 件で通過**。
- **今後の拡張（§9）**: Phase T0〜T5 により第 1 段階（Terrain モード基盤）が完了した。次期は §9 に従い、第 2 段階（`129×129` 格子スカルプトブラシ＋水系再計算）および第 3 段階（手動配置建物の局所土工・`fort` との Terrain-First 統合）へ進む。
