# CE meshless 砦（`fort`）の「天然の要害」広域地形生成 設計書

> **2026-12-23 の注意**: 要害地形の作り方（2段の格子とアーキタイプ別の地形）は、[ce-meshless-natural-fort-terrain.md](./ce-meshless-natural-fort-terrain.md) の §4・§12 に置き換えた。生成の処理は消した。設定 `fortTerrain` と型の名前は残る。

- 作成日: 2026-12-14
- 改訂日: 2026-12-14（設計レビュー反映：A1〜A6・B1〜B8 解消、§10 判断 1〜7 確定）
- 状態: 設計確定（§10 判断 1〜7 確定済み・未実装）
- 対象: CE meshless（`src/city-editor/generators/vector/`）における集落群 `fort`（`settlementGroup === "fort"` / `wall.settlement === "fort"`）の広域自然地形生成・要害立地選定・街道接続・城門アプローチ整合
- 後継の設計: 急峻な要害地形と高所の城は [ce-meshless-fort-steep-stronghold-relief.md](./ce-meshless-fort-steep-stronghold-relief.md)（本書の §4.4・§4.6・§5.2・§5.3 を置き換える）
- 関連設計書:
  - 砦の構造・高低差・城門アプローチ: [ce-meshless-fort-structure-and-relief.md](./ce-meshless-fort-structure-and-relief.md)
  - 城門アプローチ・立地地形・バービカン整合: [ce-meshless-fort-approach-consistency.md](./ce-meshless-fort-approach-consistency.md)
  - 城内軍事施設カタログ・3Dモデル仕様: [ce-meshless-fort-interior-facilities.md](./ce-meshless-fort-interior-facilities.md)
  - 城の配置5パターンと `CastleSiteTerrain`: [ce-meshless-castle-placement-variants.md](./ce-meshless-castle-placement-variants.md)
  - 自然な起伏基盤（`VectorRelief`）: [ce-meshless-natural-relief.md](./ce-meshless-natural-relief.md)
  - 地図の広がり・`frameScale` 不変性: [ce-meshless-widened-frame.md](./ce-meshless-widened-frame.md)
  - 実在地形 heightmap 基盤: [earth-geography-heightmaps.md](./earth-geography-heightmaps.md)
  - セル内の起伏: [fmg-cell-interior-relief.md](./fmg-cell-interior-relief.md)
  - 河川と橋の角度規則: [bridge-skew-policy.md](./bridge-skew-policy.md)

---

## 1. 背景と現行の課題

CE meshless のデフォルト設定から集落群（`SettlementGroup`、`settlementGroup`）を `fort`（砦）にして生成すると、現行実装では「天然の要害」と呼べる立体的な地形・周辺環境がほとんど得られない。コードベースの実測に基づく主な課題は以下の 4 点である。

1. **デフォルト設定から `settlementGroup = "fort"` にしただけでは完全平地になる**
   - `vectorInputFromEditor()`（`src/city-editor/generators/vector/generation/editorInput.ts`）が呼ぶ `settingsRelief()`（`src/city-editor/generators/vector/relief.ts`）は、既定の `elevationPreset` 未指定（`"flat"`）かつ `terrainField.template` 未指定のとき `undefined` を返す。
   - `allowsAutoCastleLandform()`（`src/city-editor/generators/vector/generation/castlePlacementMode.ts`）は、単独起動時（`doc.site?.kind !== "fmg"`）に `!!doc.environment?.relief` を要求するため、既定では `resolveCastleSiteTerrain()` が `"natural"` に落ち、起伏のない平地に砦が建つ。
2. **現行 `ElevationPreset`（`flat` / `slope` / `dome` / `basin` / `valley`）の起伏が単調**
   - `presetHeight()`（`src/city-editor/generators/vector/relief.ts`）は図枠全体にわたる単一の滑らかな関数であり、ノイズ振幅も `Math.max(1.5, amplitude * 0.06)` と小さい。
   - そのため、Precreated heightmap（`src/data/precreated-heightmaps.ts`）の `alps` や `japan` が持つ「鋭い尾根・深い V 字谷・支尾根の分岐・複数の鞍部・戦術的な起伏変化」が現れず、戦争の舞台としての変化に乏しい。
3. **現行 `CastleSiteTerrain`（`low-hill` / `steep-hill` / `cliff-crag`）が「平地に城の下だけ丘を後から生やす」構造**
   - `applyCastleSiteLandform()`（`src/city-editor/generators/vector/generation/castle.ts`）は、先に道路網と敷地を決めてから城の直下だけに局所的な `castle-landform` を加算する。
   - その結果、城の外周（戦場・攻城路・包囲陣地となる周辺一帯）は平地や緩斜面のままになり、「天然の要害」に当てはまらない景観が多い。
4. **城の位置選定が道路交点（`doc.site.center`）の近傍探索にとどまる**
   - `reserveVectorCastle()`（`src/city-editor/generators/vector/generation/castle.ts`）は中心ハブ周辺で道路と重ならない狭い領域を探す仕組みであり、広域地形の中から最も防御に有利な要害地点（尾根突端・峠の制高点・河川湾曲の高台等）を見つけてから街道をつなぐ構造になっていない。

---

## 2. コンセプトと基本方針

1. **「広域要害地形 → 砦の立地 → 街道・登城路」への因果逆転**
   - 先に戦場全体（地図全体）にわたる起伏に富んだ自然地形を生成し、中世ヨーロッパの築城原則に照らして最適な要害地点を選び、そこへ麓の幹線街道・登城路・城門アプローチを接続する。
2. **FMG 方式のランダム標高生成を CE スケールで標準化（主系）**
   - FMG 本体の `HeightmapGenerator`（`src/generators/heightmap-generator.ts`）が採用する `Hill`・`Range`（支尾根 `prominences` 付き）・`Trough`・`Pit`・`Strait`（CE スケールでは深い峡谷・隘路として解釈）等の命令体系を、グローバル状態非依存・メートル単位・決定論的 PRNG（`makeRng`）の CE 専用生成器として標準化する。
   - さらに、軽量な水理・熱侵食パス（数 ms）を加えることで、単なる丸い丘の重ね合わせではなく、鋭い稜線・樹枝状の谷・崖下の緩斜面（タラス）を持つ実在地形的な起伏を作る。
3. **既存 `VectorRelief`（`VectorReliefLatticePart` + `noise`）への統合**
   - 生成結果は既存の Catmull-Rom 補間格子（`VectorReliefLatticePart`）と高周波 `noise` として `doc.environment.relief.parts` に出力する。これにより、既存の 3D 投影（`projectTerrainGeometry()`、`src/city-editor/renderers/vector/terrainGeometry.ts`）・`vectorTerrain()`・`gradedRoute()`・保存データ検証（`validVectorRelief()`）との高い互換性を維持する。
4. **実在城郭地域の DEM・地形データサンプリングは「最終手段」と位置づける**
   - 地理的正確性は求めない。主系のプロシージャル生成で定量評価ゲート（多様性・3D 目視リアリティ・アプローチ成立率）を満たせない場合のみ、実在 DEM パッチのサンプリング・合成へ進む二段構えとし、同一の `VectorReliefLatticePart` 出力契約で透過的に差し替えられる設計とする。

---

## 3. 中世ヨーロッパの城・砦の立地類型と要害アーキタイプ（8種）

中世ヨーロッパ城郭学における山城・高地城（*Höhenburg*）および低地城・水城（*Niederungsburg* / *Wasserburg*）の典型立地に基づき、8 種の要害アーキタイプ（`FortTerrainArchetype`）を定義する。

### 3.1 アーキタイプ一覧と戦術的特徴

| アーキタイプ ID | 城郭類型（独語 / 例） | 地形構造・天然の要害性 | 適する城壁・アプローチ |
| --- | --- | --- | --- |
| `spur-fort` | **尾根突端城**（*Spornburg*：マルクブルク城、コルヴィン城、シャトー・ガイヤール） | 主山塊から谷へ突き出す細長い尾根（舌状台地）。三方が急崖で守られ、背後の主山塊とつながる細い付け根（鞍部）だけに堀切（首の堀）を切る | `terrain-hugging`（`crag-spur` / `ridge`）、`crag-viaduct`・`barbican-moat`・`graded-ramp` |
| `summit-crag` | **山頂・独立岩峰城**（*Gipfelburg*：ホーエンツォレルン城、モンセギュール城、エディンバラ城） | 周囲の谷・盆地・丘陵群から一段高く孤立した岩峰・急峻な頂。全周が急斜面で囲まれ、1本のつづら折り登城路または橋でアプローチする | `terrain-hugging`（`contour` / `crag-spur`）、`graded-ramp`・`crag-viaduct` |
| `ridge-crest` | **山稜・尾根筋城**（*Kammburg*：ペイルペルテューズ城、ケリビュス城） | 長大で鋸歯状の山稜（痩せ尾根）の頂に沿う連郭。長軸の両側が断崖となり、稜線沿いに内郭（本丸）と外郭（二の丸）を縦深配置しやすい | `terrain-hugging`（`ridge`）＋ `multi-ward`（`garrison >= 300`）、`crag-viaduct`・`graded-ramp` |
| `mountain-pass` | **峠・隘路扼守城**（*Passburg* / *Talsperre*：ホーエンヴェルフェン城、アルプス諸峠関所砦） | 両側に高い山壁が迫る狭い峡谷・峠道（ボトルネック）を見下ろす中腹の岩棚または谷間の突出峰。麓を幹線街道・川が通過し、進軍路を完全に封鎖する | `terrain-hugging` / `polygonal`、`graded-ramp`・`barbican-moat`・`crag-viaduct` |
| `river-bend` | **河川湾曲・合流点要害**（*Flussschleifenburg*：ブザンソン、コブレンツ、ライン渓谷諸城） | 深く刻まれた蛇行河谷（嵌入曲流）の内側の岩岬、または2河川の合流点の河岸段丘。水と河岸崖の二〜三面防御と、陸側の首の堀・堡塁を併せ持つ | `terrain-hugging`（`contour`）・`polygonal`、`barbican-moat`・`drawbridge-moat`・`graded-ramp` |
| `escarpment-edge` | **崖縁・段丘縁城**（*Hangburg* / *Randburg*：シュヴァーベン・アルプ等のケスタ・断層崖） | 高原・台地の一端が急崖で低地へ落ち込む縁辺。崖側からの奇襲を防ぎつつ、背後には波打つ起伏丘陵が広がり、深い堀・バービカンで台地側の正面を守る | `polygonal` / `terrain-hugging`、`crag-viaduct`・`barbican-moat`・`drawbridge-moat` |
| `coastal-headland` | **海崖・岬要害**（*Küstenburg*：ティンタジェル城、ダノター城、ドーバー城） | 海へ突き出した海食崖の岬・半島先端。三方を荒波と断崖に守られ、陸とつながる狭い地峡（ネック）を堀と門楼・バービカンで閉じる | `terrain-hugging`（`crag-spur` / `contour`）、`crag-viaduct`・`barbican-moat` |
| `lowland-moated` | **低地・水堀要害**（*Wasserburg* / *Niederungsburg*：ボディアム城、中世モット城、近世稜堡） | 周囲を丘陵・谷筋に囲まれた盆地や氾濫原の微高地。自然丘の代わりに河川引き込みや深い水堀・モット（`motte-bailey`）や稜堡式（`bastion-citadel`）で守りを固める | `polygonal`（`castrum-rect` 等）、`drawbridge-moat`・`stone-bridge-moat`・`barbican-moat` |

### 3.2 環境条件に応じた自動抽選重み（`fortTerrain === "auto"` 時）

低地水城（`lowland-moated`）は一般条件下で **10%**、山城・高地要害系が **90%**（§10 判断 5）となるよう重みを統一する。河川と海岸が両方ある場合は海崖岬（`coastal-headland`）と河口・湾曲段丘（`river-bend`）を優先抽選する。

| 環境条件・様式制約 | 抽選重み（目安、一般時は合計 100） | 狙い |
| --- | --- | --- |
| **内陸・標準（河川なし・海岸なし）** | `spur-fort`: 25, `summit-crag`: 21, `ridge-crest`: 18, `mountain-pass`: 14, `escarpment-edge`: 12, `lowland-moated`: 10 | 山城・要害系 90%・低地水城 10% とし、平地だけの単調さを解消する |
| **河川あり（`rivers.length > 0`・海岸なし）** | `river-bend`: 27, `mountain-pass`: 21, `spur-fort`: 18, `escarpment-edge`: 14, `summit-crag`: 10, `lowland-moated`: 10 | 川筋・峡谷・湾曲部と連動した天然の堀・河岸段丘を優先する |
| **海岸あり（`coast !== "none"`・河川なし）** | `coastal-headland`: 38, `escarpment-edge`: 22, `spur-fort`: 18, `summit-crag`: 12, `lowland-moated`: 10 | 海食崖の岬・海岸段丘上の要塞を高頻度で生む |
| **河川・海岸の両方あり（`rivers.length > 0 && coast !== "none"`）** | `coastal-headland`: 30, `river-bend`: 25, `escarpment-edge`: 18, `spur-fort`: 12, `summit-crag`: 5, `lowland-moated`: 10 | 河口・海岸段丘・海崖岬の両方の特徴が共存する立地を優先する |
| **モット・アンド・ベーリー（`motte-bailey`）** | `lowland-moated`: 75, `river-bend`: 25 | `ce-meshless-natural-relief.md` §2.2 の史実（低地・沖積土・水堀）に整合させる |
| **稜堡式（`bastion-citadel`）** | `escarpment-edge`: 30, `lowland-moated`: 30, `spur-fort`: 25, `coastal-headland`: 15 | 砲兵射界と星形多角形郭が成立しやすい広めの平坦台地・低地を優先する |
| **既存の `castle.siteTerrain` 明示時** | `low-hill` → 丘陵系中心、`steep-hill` / `cliff-crag` → 急峻山城系（`lowland-moated` 除外）、`natural` → 平坦部・低地系中心または `castle-landform` 抑止 | 利用者の立地地形指定と矛盾しないアーキタイプへ絞り込む |
| **既存の `castle.approachMode` 明示時** | `crag-viaduct` → `spur-fort` / `ridge-crest` / `summit-crag` / `escarpment-edge` / `coastal-headland`、`graded-ramp` → 丘陵・山城系、`barbican-moat` / `drawbridge-moat` / `stone-bridge-moat` / `barbican-flat`（湿堀なし） → `lowland-moated` / `river-bend` / `escarpment-edge` | `resolveCastleSiteTerrain()`（`src/city-editor/generators/vector/generation/castlePlacementMode.ts`）が `castle.approachMode` 明示時に `"natural"` や `"cliff-crag"` を返す規則と矛盾しないアーキタイプへ絞り込む |

---

## 4. FMG 方式 CE スケール標高生成アルゴリズム（主系）

### 4.1 2 段格子仕様と `frameScale` 不変性

CE meshless の地形評価は `VectorRelief`（`src/city-editor/types/vector/relief.ts`）に保存され、`VectorReliefLatticePart` は Catmull-Rom 補間（`latticeHeight()`、`src/city-editor/generators/vector/relief.ts`）により格子点の間に折れ目を残さない。

ただし、単独起動の生成範囲（`rangeExtentMeters`）は既定で `frameLimit = 10`（町の半径の 10 倍、`ce-meshless-widened-frame.md` §10）、FMG の書き出し窓も最大 `4,500 m` に及ぶため、生成範囲全体を単一の `65 × 65` 格子で覆うと格子間隔が `50〜70 m` に粗くなる。逆に町の大きさだけで狭い格子を置くと、`latticeHeight()` が格子外へ端値をそのまま延長する仕様のため、地図周辺に縞状の平地（アーティファクト）が生じる。

これを両立するため、**2 段の `VectorReliefLatticePart` 構成**を採用する（§10 判断 6）。

1. **外側・広域粗格子（`33 × 33`、1,089 点）**
   - カバー範囲は生成範囲全体 `rangeExtentMeters = doc.frame.rangeExtentMeters ?? doc.frame.extentMeters`。
   - 外縁の山並み・谷筋・河川／海岸へつながる大局傾斜を保持し、生成範囲全域を覆うことで端値クランプによる縞状の平地を防ぐ（格子間隔 約 `40〜140 m`、JSON サイズ約 `7〜8 KB`）。
2. **内側・近景細格子（`65 × 65`、4,225 点・採用）**
   - カバー範囲は町の大きさ基準 `townSpanMeters = Math.min(rangeExtentMeters, Math.max(1200, vectorTownExtent(doc) * 1.5))`（格子間隔 約 `15〜19 m`）とし、要害となる尾根・鞍部・支尾根・峡谷を細密に解像する。
   - 細格子単体ではなく**「外側粗格子に対する相対変位」**として計算し、最外周 2〜3 セルを `mask` により **`0 m` へ滑らかに減衰**させる。これにより、細格子の外側で `latticeHeight()` が端値（`0 m`）を延長しても外側粗格子に一切の段差や縞を出さず加算合成できる（JSON サイズ約 `25〜30 KB`）。
3. **データ上限と `frameScale` 不変性**
   - 2 パート合計の `elevationsMeters`（小数第 1 位 `0.1 m` 丸め）JSON 長は約 **`32〜38 KB`** であり、`validVectorRelief()`（`src/city-editor/generators/vector/validation/environment.ts`）の上限（1 パート `200,000` 文字・格子上限 `65,536` 点・パート数上限 `64` 個）に十分収まる。
   - 外側粗格子の原点・間隔は `rangeExtentMeters` のみ、内側細格子の原点・間隔は `vectorTownExtent(doc)`（`townSpanMeters`）のみから決め、`mapExtentMeters` や `frameScale` に一切依存させないことで、`frameScale` を変えても同一シードなら同一の格子が生成される。

| 比較項目 | `33×33`（粗）＋ `65×65`（細、採用） | `33×33`（粗）＋ `81×81`（細、高解像度候補） |
| --- | --- | --- |
| 格子点数 | 1,089 ＋ 4,225 点 | 1,089 ＋ 6,561 点 |
| 近景格子間隔（`townSpanMeters = 1,200 m` 時） | `18.75 m`（外周 `0 m` 減衰） | `15.0 m`（外周 `0 m` 減衰） |
| 生成・侵食計算時間目安 | `3〜6 ms` | `5〜10 ms` |
| 合計 JSON サイズ目安（小数 1 桁丸め） | `32〜38 KB` | `47〜56 KB` |

### 4.2 CE スケール地形命令セット（`FortTerrainOp`）と既存 `PointTerrainPart` の扱い

`VectorRelief` にはすでに CE スケールの `PointTerrainPart`（`hill` / `dome` / `range` / `trough` / `pit` / `crag` / `spur` / `scarp`、`src/city-editor/types/terrain.ts`）と `terrainField.template`（`crag` / `spur` / `meander` / `escarpment` / `dome`、`src/city-editor/generators/terrainField/templates.ts`）があり、`settingsRelief()` から利用できる。

それにもかかわらず本設計で格子配列（`Float32Array`）上の命令体系（`FortTerrainOp`）を導入する理由は以下の 3 点である。
1. **水理・熱侵食の実行に格子が必須**: 解析関数である `PointTerrainPart` の単純加算では、§4.3 の D8 流路蓄積ガリー侵食や崖錐（タラス）形成を実行できない。
2. **川の単調下降制約・外周 `0 m` 減衰の保証**: 川筋 `trough` の下流方向単調非増加クランプや、内側細格子境界での厳密な `0 m` マスク減衰は格子上で直接制御する必要がある。
3. **分岐支尾根と揺らぎ付き稜線**: FMG の `addHill()`（`floodFillDecay`）や `addRange()`（`prominences` 付き）のように隣接セル伝播とジッターを伴う有機的な山塊は、単純な円・線分距離関数より自然地形の多様性を出しやすい。

*比較検討（既存部品の再利用案）*: `FortTerrainOp` の初期形状の一部（`crag` / `spur` / `scarp` 相当）については、既存の `PointTerrainPart` を生成して `partHeightAt()`（`src/city-editor/generators/terrainField/parts.ts`）で `Float32Array` 格子へラスタライズしてから `trough` 彫り込みと侵食を掛ける併用も考えられる。Phase T1 では `FortTerrainOp` と `partHeightAt()` の両方式を比較実装し、地形多様性と保守性に優れる構成を採る。

FMG の `HeightmapGenerator`（`src/generators/heightmap-generator.ts`）の `Hill`・`Range`・`Trough`・`Pit`・`Strait`・`Add`・`Multiply`・`Smooth`・`Mask`・`Invert` は `Math.random` と `worldContext` 依存のため、CE ではグローバル状態非依存の純粋関数群（`Float32Array` 上で `makeRng` を受け取る）として移植・拡張する。

| FMG 原型命令 | CE 版命令（`FortTerrainOp`） | CE スケールでの役割・拡張点 |
| --- | --- | --- |
| `addHill()`（`floodFillDecay`） | `hill` | 8 近傍グラフ上の指数減衰（`blobPower` 相当、格子数から `getBlobPower()` 類似式で導出）＋セルごとのジッターにより、正円でない有機的な山塊・丘陵塊を盛る |
| `addRange()`（`prominences` 付き） | `range` | 開始点〜終了点をランダム揺らぎ付き最短経路で結び、主稜線から `linePower` 減衰で山腹を広げつつ、一定間隔で下り勾配方向へ**支尾根（prominences）**を伸ばす |
| `addTrough()` | `trough` | 山塊を切る V 字谷・河谷・鞍部・空堀状の地形溝をランダム蛇行経路で刻む（両岸に支谷の派生付き） |
| `addPit()` | `pit` | 局所的な凹地・カルスト盆地・火山性凹み等を掘る |
| `addStrait()` | `gorge`（拡張） | FMG の海峡生成を CE スケール向けに再解釈し、山塊を貫く狭い峡谷・峠の切り通し・地峡の鞍部を形成する |
| `smooth()` / `mask()` / `modify()` / `invert()` | `smooth` / `mask` / `scale` / `invert` | 全体・標高帯ごとのスケーリング、境界減衰（`mask`）、左右上下反転によるバリエーション増加 |
| —（CE 固有拡張） | `escarpment` | 指定した方位・折れ線に沿って片側を高台、反対側を急崖（クリフ）に落とす（`escarpment-edge` / `coastal-headland` 用） |
| —（CE 固有拡張） | `ridgeSharpen` | 一定の高さ・尾根線に対して指数変換（尖鋭化）や谷底平坦化を適用し、`Alps` のような痩せ尾根と平底の谷を同時に作る |

### 4.3 軽量水理・熱侵食パス（`Alps` / `Japan` 的リアリティの鍵）

FMG のプリミティブ（`Hill` + `Range` + `Trough`）だけでは、近景（15〜20 m 間隔）で見たときに丸みを帯びた塊になりやすい。そこで、命令列の適用直後に以下の軽量 2 パス侵食を `65 × 65`（4,225 セル）上で実行する。

1. **D8 最急降下・流路蓄積による水理ガリー侵食（2〜4 反復）**
   - 各セルから 8 近傍の最も低い隣接セルへ排水先を決め、標高降順に流路蓄積量 `flow[i]` を伝播する（計算量 $O(N \log N)$）。
   - `flow[i]` と局所勾配の積に応じた一定上限付きの削り込みを行い、尾根から谷へ向かう自然な**樹枝状の支谷と分水界**を刻む。
2. **安息角ベースの熱侵食・タラス形成（2〜3 反復）**
   - 隣接セルとの勾配が閾値（例: 岩盤安息角 `tan(θ) ≈ 0.85〜1.1`）を超える箇所で、高所から低所へ土砂・崖錐（タラス）を少量移動させる。
   - 垂直ノイズスパイクを防ぎつつ、崖の下に自然な裾野（崖錐斜面）が形成され、`gradedRoute()` の登城路探索が安定しやすくなる。
3. **計算時間**: 4,225 セル規模では合計 **2〜5 ms** 程度であり、CE 生成全体のレイテンシに与える影響は軽微である。

### 4.4 アーキタイプ別テンプレート仕様（`elevationRelief = 1.0` 基準）

| アーキタイプ | マクロ命令の骨格 | 標準比高レンジ（`elevationRelief = 1`） | 侵食強度・特徴的制約 |
| --- | --- | --- | --- |
| `spur-fort` | 中央〜奥に主山塊 `range` + 外縁へ突出する細長い `range`（尾根） + 先端左右に深い `trough` 2本 + 付け根を切る `gorge`（鞍部） | `30〜52 m` | 水理侵食 3 回、尾根尖鋭化あり。突出先端の傾きは城内許容範囲に抑える |
| `summit-crag` | 中央寄りに高比高 `hill` + 放射状支尾根 `range` 2〜3 本 + 外周を囲む `trough` 環 + 周囲の衛星小丘 `hill` 群 | `38〜65 m` | 水理侵食 4 回 + 強めの `ridgeSharpen`。孤立峰の周りに波打つ丘陵地帯を伴う |
| `ridge-crest` | 対角または任意方位を貫く長大 `range` 2本（屈曲・交差） + 両側斜面の並列 `trough` + 遠景の別山塊 `range` | `35〜60 m` | 痩せ尾根の稜線上に小鞍部を残し、複郭（`multi-ward`）の段差に適応させる |
| `mountain-pass` | 両側にそびえる 2 つの高峻 `range` 山塊 + 中央を貫く狭い `gorge`（峠道・峡谷） + 谷を見下ろす中腹の `hill`（岩棚） | `40〜70 m` | 谷底と両岸山壁の比高を大きく取り、砦候補は谷底から 15〜35 m 上の中腹岩棚に誘導 |
| `river-bend` | 河川経路（または仮想蛇行流路）の `trough` を深く刻み、湾曲内側の舌状地に `hill` + 対岸外側に急峻 `range`（攻撃側が登りにくい外輪山） | `24〜46 m` | 川床を下流へ単調減少させつつ、湾曲内側の高台を崖で縁取る |
| `escarpment-edge` | 任意方位の `escarpment`（段差 `25〜45 m`） + 高台側の波打つ `hill` 群 + 崖縁を刻む短い `trough`（侵食谷） | `26〜48 m` | 片側は急崖で平地へ落ち、背後（攻め口側）は丘陵と谷が連続する |
| `coastal-headland` | 海域向きに伸びる `range`（岬） + 陸側の付け根を絞る `gorge` / `trough` + 岬先端の海食崖 `escarpment` | `25〜48 m` | 海岸ポリゴン境界を基準に陸側へ崖を後退させ、岬先端に平坦肩を確保 |
| `lowland-moated` | 外周（地図縁側）に低い丘陵環 `hill` / `range`（`12〜25 m`） + 中央盆地に平坦〜微起伏低地（`2〜6 m`）＋蛇行 `trough` | `12〜25 m`（中心周辺 `2〜6 m`） | 中央低地に広い平坦面を残し、水堀・モット・稜堡式城塞を成立させやすくする |

### 4.5 河川・海岸・FMG 17×17 標高場との統合規則

1. **河川あり（`doc.paths` に `role === "river"` が存在する場合）**
   - 河川の中心線（`samplePath()`）を格子座標へ投影し、格子生成の初期または中盤で川筋に沿った幅広の谷 `trough` を刻む。
   - 河床が下流へ向かって単調減少（または非増加）になるよう制約し、`vectorTerrain()` の川回廊生成（`ce-meshless-natural-relief.md` §4.2）と矛盾する「川が山を乗り越える」現象を防ぐ。
   - 砦が片岸に収容される規則（`fortKeepsToItsBank()`、`src/city-editor/generators/vector/generation/castleChoice.ts`）を維持し、河川湾曲の内側や渡河点を見下ろす高台に砦を誘導する。
2. **海岸あり（`doc.site.water` に海ポリゴンが存在する場合）**
   - 海域ポリゴン内は `0 m`（または海面基準以下）にクランプし、陸海境界から一定幅で海食崖・海岸斜面を立ち上げる。
   - 既存の `standingWater()`（`src/city-editor/generators/vector/terrain.ts`）が水面基準を計算した際、意図せず海域が陸に持ち上がったり城壁が海へ張り出したりしないようにする。
3. **FMG 由来（`settings.descriptor` あり）の場合**
   - FMG の世界地図では 1 セルの大きさが**約 40 km**であり、`vectorInputFromDescriptor()`（`src/city-editor/generators/vector/generation/input.ts`）は切り出し窓全体（最大 `4,500 m` 四方）を覆う `17 × 17` 格子（`HEIGHTFIELD_SIZE = 17`、格子間隔 `spacingMeters` は窓幅に応じて約 `75〜280 m`）を `fmgRelief()` で生成する。一方、`editorInput.ts` 内の `applyRelief()` は `settings.descriptor` があるとき早期リターンするため、`settingsRelief()` は呼ばれない。
   - したがって FMG 由来砦への適用は、`vectorInputFromDescriptor()` が `fmgRelief()` を付けた後（あるいは `editorInput.ts` の構築経路で `applyRelief()` とは別に呼ぶ専用フック `applyFortStrongholdRelief()`）で行う。
   - **合成方法（§10 判断 4）**: `fmgRelief()` が作る既存の `17 × 17` 低周波 `lattice` パートと大局的水面基準は一切壊さずそのまま残し、その上に本設計の**内側細格子（`65 × 65`）を「平均 0 にセンタリングし、最外周を `0 m` へ `mask` 減衰させた相対変位」**として `doc.environment.relief.parts` の末尾に追加する。
   - 元となる FMG セルの標高・地形傾向に応じて、山岳・高地セルでは比高係数を高め（`1.0〜1.3×`）、低地・湿地・平地セルでは丘陵・河岸段丘・`lowland-moated` 寄りの係数（`0.5〜0.8×`）へ調整する。
   - なお、既存 `fmg-cell-interior-relief.md` のマクロ山麓線（`RangeFront`）が将来導入された場合も、相対変位＋外周 `0 m` 減衰により競合せず重畳できる。

### 4.6 高周波ディテールと `Relief scale`（`elevationRelief`）連動

- **高周波 `noise` パーツの併用**: 2 段の `VectorReliefLatticePart`（外側 `33×33`＋内側 `65×65`・間隔約 `15〜19 m`）に加えて、既存の `noise` パート（`wavelengthMeters: 35〜65`、`amplitudeMeters: 1.2〜2.5`、`octaves: 2〜3`）を 1〜2 個重ね、岩肌や斜面の自然な細部を作る。ただし `terrainGeometry.ts` の細分割予算を圧迫する極短波長（< 20 m）の高振幅ノイズは禁止する。
- **`Relief scale`（`elevationRelief`、1.0〜8.0、既定 1.0）との連動**:
  - 既存の `elevationRelief` は `presetAmplitude()`（`src/city-editor/generators/elevationPreset.ts`）でのみ使われているが、砦の要害地形では格子生成後の相対比高に対して倍率 `strongholdScale = 1 + (elevationReliefScale(settings.elevationRelief) - 1) * 0.65` を乗じる。
  - ただし、`CART_GRADE`（10%）で 160 m を登ると登城路だけで 1.6 km を要して枠内に収まらなくなるため、**城門〜麓接続点の実効比高上限を `80 m`（地形全体の最大比高上限 `110 m`）**にクランプし、高比高設定時は山腹の鞍部・岩棚への立地に誘導して登城路長（目安 `<= 650 m`）を現実的な範囲に収める。

---

## 5. 要害地点探索と「水系先行 → 要害地形 → 砦位置合わせ → 街道再編」パイプライン設計

### 5.1 生成順序の刷新（§10 判断 7）

現行の `vectorInputFromEditor()`（`src/city-editor/generators/vector/generation/editorInput.ts`）では、先に `plainSite()`（内部で `syntheticVectorInput()`）または `vectorInputFromDescriptor()` が**河川・海岸と初期街道（`doc.site.center` 中心）**を生成し、その後に `applyRelief()` と `rerouteApproachesOnRelief()` が走る。`doc.site.center` は城の予約中心・地図切り抜き中心など複数箇所の基準を兼ねるため、中心座標を全面的に移すのではなく、**水系（川・海岸）を先に決めたうえで、川なし時は格子原点の平行移動・川あり時は川に合わせた限定探索**を行う（§10 判断 7）。

```mermaid
flowchart TD
  subgraph "現行フロー（平地先行・局所盛り上げ）"
    A1["1. 水系・道路・中心ハブ生成 (plainSite / descriptor)"] --> A2["2. 道路を避けて城位置探索 (reserveVectorCastle)"]
    A2 --> A3["3. 城の直下だけ丘を後付け (applyCastleSiteLandform)"]
    A3 --> A4["4. 周囲は平地・緩斜面のまま残る"]
  end

  subgraph "新フロー（水系先行・広域要害地形＋原点平行移動）"
    B1["1. 水系（河川・海岸）と外縁入口の確定 (plainSite / fmgRelief)"] --> B2["2. 2段要害地形の生成（川あり時は川筋 trough 統合）"]
    B2 --> B3["3. 最適要害候補探索＋川なし時は格子 origin を site.center へ平行移動"]
    B3 --> B4["4. 城地予約と幹線街道の山頂回避・麓迂回経路探索 (rerouteApproachesOnRelief)"]
    B4 --> B5["5. 城壁輪郭生成 (terrain-hugging / contour / multi-ward)"]
    B5 --> B6["6. 門前土工整形 (platform+ditch)・FortApproachMode＋フォールバック"]
    B6 --> B7["7. 城内施設配置＋CE検証 (validateVectorDocument / verifyFortApproach)"]
  end
```

- **水系と地形の前後関係**: 河川・海岸ポリゴンは必ず地形生成（Step 2）より前に確定する。川がある場合は固定された河川座標に沿って `trough` を刻む。
- **CS 検証の分離**: CS 側の `wallWaterViolations`（`src/city-simulator/core/ceImportVerify.ts`）は CE の生成パイプラインには組み込まず、Phase T0 / T6 のテスト・監査でのみ検証する。

### 5.2 要害地点探索とスコア関数（`evaluateFortStrongholdSite`）

生成された広域地形の標高関数 `heightAt` を対象に、探索範囲（半径 `0 〜 Math.min(townExtent * 0.35, 320)` m、探索ステップ `20〜24 m` 間隔、さらに各候補で上位の最適方位を探索）から最も築城に適した地点を選定する。川・海岸がある場合は水域・海岸境界からの制約下で探索し、川も海岸も無い場合は選定した最良要害点 `bestSite` が `doc.site.center` に一致するよう 2 段格子の `origin`（および付随する `noise` 位相基準が必要なら調整）を平行移動する。

#### ハード制約（満たさない候補は即除外）
1. **水域離隔（Water Clearance）**: 非河川水域（海・湖）の境界から外側へ `>= 6 m` 以上離れていること（CS 監査 `wallWaterViolations` の `2.0 m` 禁止基準に対する安全余裕）。河川時は `fortKeepsToItsBank()` により中心と同じ岸に収まること。
2. **城内高低差上限（Summit Flatness）**: 城壁予定半径内の最高点と最低点の差が、単郭で `<= 9 m`、複郭（`multi-ward`）で `<= 15 m` 以内（かつ平均勾配が許容内）であること。極端な鋸歯岩峰の斜面に壁を斜め掛けしない。
3. **アプローチ成立性（Approach Feasibility）**: 進入候補方位（または麓の目標高度帯）へ向けて、`CART_GRADE`（`10%`）以下の登城路が引けること、または `crag-viaduct` 用の首の堀（尾根の付け根で対岸と接続できる鞍部）が成立すること。

#### スコア評価項目（重み付き加算）
1. **比高突出度（Prominence）**: 敷地平均標高 − 周辺リング（半径 `60〜180 m`）の平均標高。周囲より高く抜きん出ているほど高得点（`lowland-moated` では平地・堀引き込みの広さと外周丘陵からの見下ろし抑制を別途評価）。
2. **防御方位率（Defensible Arc Share）**: 周囲 16 方位（半径 `35〜90 m`）のうち、外向きの下り勾配 `>= 28%`、または水域・深い谷底で守られている方位の割合。理想は `60〜85%`（全周断崖 100% よりも、1〜2 方位に進入尾根が残る方がアプローチ上望ましい）。
3. **尾根・岬形状適性（Topographic Fit）**: 対象サイトで `fortRidgeBearing()` が明確な尾根軸・急崖縁を検出できる度合い。
4. **谷底・街道扼守（Command of Valley / Pass）**: `mountain-pass`・`river-bend`・`spur-fort` において、谷底・峠道・河川渡河点から `60〜200 m` の射程内で見下ろす位置にある加点。
5. **中心・外縁余裕（Frame & Approach Margin）**: 地図枠外へのはみ出しや、将来配置されるアプローチ予約帯（`FortApproachPlan.reserve` / `castleApproachExclusion()`、`src/city-editor/generators/vector/generation/fortApproach.ts`・`castle.ts`）が枠外・水域に出るリスクを避ける微小ペナルティ。

### 5.3 街道・登城路の接続設計

- **格子平行移動＋幹線街道の山頂回避（川・海岸なし時）**: 最良要害点に合わせて格子 `origin` を平行移動すると、`doc.site.center` に要害の山頂が来る。`plainSite()` が最初に引いた直線的な幹線街道が山頂を貫通しないよう、要害敷地予約後に `rerouteApproachesOnRelief()` を拡張して幹線街道どうしを麓の谷筋・鞍部経由で結び直し、城門側には麓街道（または谷筋交差点）から分岐する **1 本の登城路** だけを接続する。
- **河川・海岸あり時の探索**: 川・海岸がある場合は格子 `origin` を動かさず、水系と矛盾しない岸・岬の中から最良の要害候補を選び、麓街道および渡河点から登城路（`gradedRoute()` / `rerouteApproachesOnRelief()`）を接続する。

### 5.4 城壁形状・複郭との連携

- **既存 `fortCurtain.ts` との連携**: `buildFortCurtainPolygon()`（`src/city-editor/generators/vector/generation/fortCurtain.ts`）はすでに `fortRidgeBearing()` と `drawToBrow()`（`BROW_DROP_METERS = 4.5`）を備える。広域要害地形が既にある状態では `hasExistingRelief = true` として動作するため、`contour`・`ridge`・`crag-spur` 形状が自然地形の崖縁・尾根肩に追従する。必要に応じて `BROW_DROP_METERS` や探索半径範囲（現在 `0.6r〜1.4r`）を自然尾根のスケールに合わせて調整できるようにする。
- **複郭（`multi-ward`、`garrison >= 300`）の地形段差活用**: 内郭（本丸）を候補地内の最高点・尾根先端側に置き、外郭（二の丸）を一段低い尾根肩・前面台地側へ展開させることで、人工的な `platform` 段差だけでなく自然地形の段差を防御線に組み込む。

### 5.5 既存 `CastleSiteTerrain`・`FortApproachMode`・`verifyFortApproach` との整合

1. **二重盛り上げの防止**:
   - 広域要害地形によってすでに十分な比高を持つ拠点では、従来の巨大な独立円形丘 `castle-landform` を二重に重ねない（`hasExistingProminentHill = true` 相当として扱い、`applyCastleSiteLandform()` による全周盛り上げを抑止する）。
2. **城門前面の局所土工整形（`VectorEarthwork`: `platform` + `ditch`）**:
   - 現行 `reliefHeightFunction()`（`src/city-editor/generators/vector/relief.ts`）は `parts` を加算合成するため自然地盤の斜面を水平にならすことはできず、また既存の `front`（首の堀・門前平場）は `VectorReliefCastleLandformPart` に従属するため、上記 1 で `castle-landform` を抑止すると `front` も同時に消える。
   - 一方、広域自然地形のままでは [ce-meshless-fort-approach-consistency.md](./ce-meshless-fort-approach-consistency.md) §7〜§8 の厳格な幾何規則（橋両端の高低差 `<= 0.5 m`［H2］、橋の勾配 `<= 8%`［H3］、バービカン足元起伏 `<= 1.5 m`［B6］）を満たせない箇所が生じうる。
   - そのため、広域要害地形上の門前（`FortApproachPlan.reserve` / `castleApproachExclusion()` の区間）では **`VectorEarthwork` の `platform`（門前平場・外バービカン基礎の水平整形、周辺へ `runMeters` の法面で接続）と `ditch`（首の堀の掘削）を主系として局所整形を行う**（§10 および Phase T4 で型契約を確定）。
3. **測定ベースの `castle-approach-fallback` 実装と自動検査維持**:
   - 自然地形の局所計測・門前土工整形後も特定 `FortApproachMode`（例: `crag-viaduct`）が H2/H3/B6 等の制約を満たせない場合は、[ce-meshless-fort-approach-consistency.md](./ce-meshless-fort-approach-consistency.md) §5.3 で一旦見送られていた **`castle-approach-fallback`（アプローチ再試行＋診断出力：`crag-viaduct` → `barbican-moat` → `drawbridge-moat` → `graded-ramp`）を Phase T4 で実装**し、`verifyFortApproach()`（`src/city-editor/generators/vector/validation/fortApproach.ts`）の違反 0 件を維持する。
   - なお、同 §13 に残る課題のうち「崖（`cliff-crag`）から麓へ下りる登城路が急すぎる問題」は、尾根・鞍部・法面を持つ広域地形上（`spur-fort` 等）では進入方位の選択により多くが緩和される一方、極端な独立岩峰（`summit-crag`）等で残るケースは `castle-approach-fallback` で吸収するか、`gradedRoute()` のつづら折り拡張を別課題として切り分けて扱う。

---

## 6. 設定・UI・後方互換・バリデーション

### 6.1 新設定キーと既存設定との相互作用

| 項目 | 仕様 |
| --- | --- |
| 新設定キー | `fortTerrain`（格納先: `GenerationSettings.fortTerrain` / `VectorGenerationSettings.fortTerrain`） |
| 型定義 | `type FortTerrainArchetype = "spur-fort" \| "summit-crag" \| "ridge-crest" \| "mountain-pass" \| "river-bend" \| "escarpment-edge" \| "coastal-headland" \| "lowland-moated"`<br>`type FortTerrainSetting = "auto" \| "off" \| FortTerrainArchetype` |
| 新しい地図での既定値 | `"auto"`（UI 未設定・キー省略時は `"auto"` として扱う） |
| 発動条件 | 集落群が `fort`（`resolveVectorSettlementGroup(settings) === "fort"`）かつ `fortTerrain !== "off"` のとき有効 |

**重要**: デフォルト設定（`elevationPreset` 未指定＝`"flat"`、`elevationRelief` 未指定＝`1`、`castle.siteTerrain` 未指定＝`"auto"`、`castle.approachMode` 未指定＝`"auto"`）から `settlementGroup = "fort"` を選んだだけで、`fortTerrain` の既定値 `"auto"` により自動的に広域要害地形が生成される。平地砦を生成したい場合は `fortTerrain = "off"` を選択する。

#### 既存設定との相互作用マトリクス

| `fortTerrain` | `elevationPreset` | `terrainField.template` | `castle.approachMode` | 動作 |
| --- | --- | --- | --- | --- |
| `"off"` | 任意 | 任意 | 任意 | 従来の挙動を維持（`flat` なら平地、プリセット／テンプレートありなら `settingsRelief()` ＋局所 `castle-landform`） |
| `"auto"` | 未指定 / `"flat"` | 未指定 / `"cells"` | `"auto"` | §3.2 の環境重みで 8 種アーキタイプから自動抽選し、広域要害地形を生成 |
| `"auto"` | `"slope"` / `"dome"` / `"basin"` / `"valley"` | 未指定 / `"cells"` | 任意 | 指定プリセットを大局傾斜（マクロ）として維持した上で、矛盾しない要害アーキタイプ（`valley` → `mountain-pass` / `river-bend`、`slope` → `escarpment-edge` / `spur-fort`、`dome` → `summit-crag`、`basin` → `lowland-moated` / `summit-crag`）を重畳合成 |
| `"auto"` | 任意 | 明示（`crag` / `spur` / `meander` / `escarpment` / `dome` / `noise`） | 任意 | 利用者が明示した `terrainField.template` を優先し、要害地形の自動上書きを抑止（または平均 0 細起伏の補助のみ可） |
| `"auto"` | 任意 | 未指定 / `"cells"` | 明示（`crag-viaduct`・堀系等） | `resolveCastleSiteTerrain()` が返す立地制約（堀系明示時は `"natural"`、`crag-viaduct` 時は `"cliff-crag"`）と矛盾しない §3.2 アーキタイプ重みへ絞り込む |
| `<archetype>` 明示 | 任意 | 任意 | 任意 | 指定の要害アーキタイプを固定生成（`elevationPreset !== "flat"` の場合はマクロ傾斜と合成）。`castle.approachMode` と非互換な場合は §5.5-3 の `castle-approach-fallback` と診断に従う |

- `castle.siteTerrain` が明示されている場合（`auto` 以外）：`natural` は追加の丘盛り上げなし、`low-hill` は比高を抑えた丘陵系、`steep-hill` / `cliff-crag` は急峻山城系アーキタイプへ絞り込み、`ce-meshless-fort-approach-consistency.md` の組み合わせ表（◯・△・×）と整合させる。

### 6.2 UI 配置と i18n（CE meshless 専用）

- `VectorCitySettingsPanel.ts`（`src/city-editor/components/vector/VectorCitySettingsPanel.ts`）に「砦の地形（`fortTerrain`）」ドロップダウンを追加する（`auto`・`off`・8 種アーキタイプ）。
- `settlementGroup` が `"fort"` に解決されるときに有効化し、他の集落群では非活性または注記表示とする。
- 日英メッセージは `src/i18n/locales/editors.ja.json` および `src/i18n/locales/editors.en.json` に選択肢ラベルとツールチップを追加する。
- なお、`CityEditorPage.ts`（mesh-first）にも起伏設定欄が存在するが、`fortTerrain` は **CE meshless 専用設定であり mesh-first は対象外** とする（他要素と競合しないよう mesh-first UI には露出しない）。

### 6.3 保存データ互換とバリデーション

- 生成された地形は既存の `VectorRelief`（`version: 1`）の `parts` に既存の 2 段 `VectorReliefLatticePart`（`kind: "lattice"`）と `noise`（`kind: "noise"`）として格納するため、既存レンダラ・`vectorTerrain()`・既存保存データに対する破壊的変更は発生しない。
- `VectorRelief` に任意のメタデータ（例: `fortArchetype?: FortTerrainArchetype`）を追加する場合は、`validVectorRelief()`（`src/city-editor/generators/vector/validation/environment.ts`）および共有レシピ復元処理（`src/city-editor/services/io/vector/share.ts`）を更新し、同フィールドを持たない旧文書もそのまま通過させる。
- 既存の `VectorRelief` における配列長・文字数チェック（`elevationsMeters.length === columns * rows`、`JSON.stringify(part).length <= 200000`）に対して、2 段格子（`33×33` 約 7〜8 KB ＋ `65×65` 約 25〜30 KB、計 32〜38 KB）は十分安全な範囲内である。

---

## 7. 最終手段：実在城郭地域の DEM・地形データサンプリング計画

主系の「FMG 方式 CE スケール標高生成＋軽量侵食」で地形の多様性や要害のリアリティを標準化できない場合に限り、実在城郭周辺の標高・地形データをサンプリングする方式へ切り替える。正確性は不要であり、あくまで地形バリエーションの母集団として利用する。

### 7.1 移行判定ゲート（Go / No-Go 条件）

Phase T2 の完了時に、主系プロシージャル地形 **40 本（全 8 アーキタイプ × 5 シード）**を生成し、次の 3 基準をすべて満たすかを評価する。**1 つでも未達かつ調整で解決しない場合のみ、本セクション（Phase T-DEM）を発動する。**

| 評価軸 | 合格基準（主系継続条件） |
| --- | --- |
| 1. 定量多様性 | 斜面方位エントロピー、尾根屈曲度、谷密度、比高分布が単一丘陵に偏らず、`alps` / `japan` 切り出しパッチ群と近い多峰・分岐指標を示すこと |
| 2. 3D 目視リアリティ | 鳥瞰・城門正面・側面からの確認で「平地に丸い丘を置いた不自然さ」「格子状の規則的な波打ち」が見えないこと |
| 3. 構造・検査成立率 | `verifyFortApproach()` 違反 0 件、登城路（`CART_GRADE`）成立、CS 監査での `wallWaterViolations === 0` を 95% 以上のシードで達成すること |

### 7.2 データソース・ライセンス・対象地域候補

[earth-geography-heightmaps.md](./earth-geography-heightmaps.md) の方針に準じ、パブリックドメインまたは帰属表示のみで商用・配布可能な公開 DEM のみを使用し、ODbL / GPL / CC BY-SA ライセンスのデータは使用しない。

- **推奨データソース**: **Copernicus DEM GLO-30**（解像度 約 30 m、ESA / Copernicus ライセンス）または **SRTM 1-Arc-Second**（解像度 約 30 m、NASA / USGS パブリックドメイン）。
- **対象地域候補（計 15〜20 パッチ、各 `1.5〜2.5 km` 四方）**:
  1. ライン渓谷中流（ドイツ：嵌入曲流と川岸急崖の *Spornburg* 群）
  2. アルプス・チロル / ザルツブルク周辺（オーストリア：峠・峡谷・山岳砦群）
  3. 南仏ラングドック / カタルーニャ（フランス・スペイン：カルスト石灰岩の痩せ尾根・山頂岩峰）
  4. トランシルヴァニア（ルーマニア：コルヴィン城周辺の深い峡谷・尾根）
  5. シュヴァーベン・アルプ（ドイツ：ケスタ断層崖と独立石灰岩峰）
  6. スコットランド / ウェールズ沿岸（英国：海食崖の岬・入り江）
  7. イタリア中部凝灰岩台地（イタリア：切り立った火山性台地・崖縁集落）

### 7.3 格納形式とランタイム多様化

- **オフライン前処理**: 専用スクリプトで各地域から `1.5〜2.5 km` 四方を切り出して `65 × 65`（または `49 × 49`）にバイリニア／バイキュービック再サンプリングし、最小値基準の相対標高（整数 `0.5 m` または `1 m` 単位）として圧縮格納する（1 パッチ約 4〜8 KB、20 パッチ合計 100 KB 未満を静的アセットとしてバンドル可）。
- **ランタイム派生生成**: そのまま使わず、シードに応じて以下を組み合わせることで、元地域と一致させずに数百通りの地形を派生する：
  - ランダム回転（`0° / 90° / 180° / 270°` または任意角リサンプル）＋鏡像反転（X / Y）
  - サブ窓の切り出し（`2.5 km` 元のパッチから異なる `1.2〜1.6 km` 窓をオフセット抽出）
  - 水平・垂直スケーリング（比高をアーキタイプと `elevationRelief` に合わせる）
  - 異なる 2 パッチの低周波・中周波ブレンド＋微小フラクタルノイズ加算

### 7.4 透過的切替

DEM サンプラも主系と同じ `VectorReliefLatticePart` を返すアダプタとして実装するため、§5 の要害地点探索・街道経路探索・城壁追従・城門アプローチ整合・3D 描画コードには一切変更を入れずに差し替えられる。

---

## 8. 技術的制約・リスクと対策

| # | リスク・制約 | 緩和策 |
| --- | --- | --- |
| 1 | **3D 地面細分割予算（`RENDER_BUDGET = 1,800,000` floats）超過**（`terrainGeometry.ts`） | 内側細格子の間隔を `15〜19 m` に保ち、高周波 `noise` の最短波長を `35 m` 以上・振幅 `<= 2.5 m` に制限して不要な細分割連鎖を防ぐ |
| 2 | **急峻地形での A* 経路探索遅延・登城路過長・探索失敗**（`reliefRoutes.ts` `gradedRoute()`） | 城門〜麓の実効比高を上限 `80 m`（全体比高上限 `110 m`）に抑えて登城路長予算（`<= 650 m`）内に収める。幹線街道は麓の谷筋に限定し、急斜面登攀探索は登城路区間のみに絞って `bounds` と `maxExpansions` を適用する |
| 3 | **城内の急斜面による建物の浮き・埋まり** | §5.2 のハード制約で城内高低差上限（単郭 `<= 9 m`、複郭 `<= 15 m`）を設け、城壁内は郭の `platform` 面と基礎スカートで吸収する |
| 4 | **河川の逆流・不自然な垂直峡谷と橋角度規約違反**（`src/utils/bridgeSkewPolicy.ts`） | 河川・海岸確定後の生成 Step 2 で川筋 `trough` を刻んで川床を下流単調非増加に一致させ、橋が必要な場合も既存ポリシー角度上限を遵守する |
| 5 | **非河川水域への城壁張り出し**（`wallWaterViolations` > `2.0 m`、CS `ceImportVerify.ts`） | 海岸ポリゴン内を 0 m 以下にマスクし、要害候補探索で水域境界から `>= 6 m` 離隔をハード制約にする。`wallWaterViolations` は CE 生成流に入れず T0/T6 の CS 監査テストで検証する |
| 6 | **`fortApproachAudit.cli.test.ts`（105 本）の既存テスト退行** | 門前の `VectorEarthwork`（`platform` + `ditch`）整形と、`castle-approach-fallback` 実装（Phase T4）により、`verifyFortApproach()` 違反 0 件を維持する |
| 7 | **`frameScale` 変更時の地形変化**（`ce-meshless-widened-frame.md` 違反） | 2 段格子の座標・間隔を、外側粗格子は `rangeExtentMeters`、内側細格子は `vectorTownExtent(doc)` に固定し、`mapExtentMeters` / `frameScale` に依存させない |

---

## 9. 実装フェーズ計画（Phase T0〜T6）

| Phase | 内容 | 主な対象ファイル（予定） | 完了基準 |
| --- | --- | --- | --- |
| **T0** | **地形評価ハーネスと指標計測の整備** | `src/city-editor/generators/vector/validation/` 配下（`fortTerrainMetrics.ts`・`fortTerrainMetrics.test.ts`・`fortTerrainAudit.cli.test.ts`） | 現在の `fort`（平地・`preset`）の比高・防御方位率・谷密度・`verifyFortApproach()`・テスト監査上の `wallWaterViolations`・生成時間を数値でベースライン計測できる。**完了（2026-12-14、§11）** |
| **T1** | **FMG 方式 CE スケール地形生成器コア＋軽量侵食パス＋2 段格子生成** | [fortTerrain.ts](../../src/city-editor/generators/vector/terrain/fortTerrain.ts)・[fortTerrain.test.ts](../../src/city-editor/generators/vector/terrain/fortTerrain.test.ts) | `33×33`（粗）＋外周 `0 m` 減衰付き `65×65`（細）の純粋関数生成器が完成し、`FortTerrainOp` と `partHeightAt()` ラスタライズ案を比較評価した上で、決定論性・計算時間 `< 12 ms`・合計 JSON 長 `< 45 KB` を単体テストで確認。**完了（2026-12-14、§12）** |
| **T2** | **8 種アーキタイプ＋河川/海岸/FMG 統合＋最終手段判定ゲート** | [fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)・[fortTerrainArchetypes.test.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.test.ts)・[relief.ts](../../src/city-editor/generators/vector/relief.ts)・[generationSettings.ts](../../src/city-editor/types/generationSettings.ts)・[fortTerrainT2Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortTerrainT2Audit.cli.test.ts) | 8 種アーキタイプと環境統合（河川・海岸・FMG `17×17` 上への平均 0 細格子重畳）を実装し、§7.1 の **40 本（8 種 × 5 シード）**評価で Go/No-Go を判定。**完了（2026-12-14、§13：判定 Go）** |
| **T-DEM** | *（T2 が No-Go の場合のみ発動）* **実在 DEM パッチ抽出とサンプラ実装** | `scripts/`（オフライン抽出）・`src/city-editor/data/`・`fortTerrain.ts` | T2 で Go 判定となったため **不発動（スキップ）** |
| **T3** | **要害地点探索と「水系 → 要害地形 → 平行移動 → 街道再編」接続** | [fortStrongholdSite.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.ts)・[fortStrongholdSite.test.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.test.ts)・`editorInput.ts`・`castle.ts`・`reliefRoutes.ts`・`pipeline.ts` | 川なし時は最適要害点へ格子原点を平行移動し幹線街道を山頂回避で迂回接続、川・海岸あり時は水系整合で限定探索・接続でき、二重 `castle-landform` 盛り上げが起きない。FMG 由来経路（`applyFortStrongholdRelief()` 等）も接続済み。**完了（2026-12-14、§14）** |
| **T4** | **城壁地形追従・複郭段差・門前 `earthworks` 整形と `castle-approach-fallback`** | [fortCurtain.ts](../../src/city-editor/generators/vector/generation/fortCurtain.ts)・[fortApproach.ts](../../src/city-editor/generators/vector/generation/fortApproach.ts)・[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts)・[pipeline.ts](../../src/city-editor/generators/vector/generation/pipeline.ts)・[terrain.ts](../../src/city-editor/generators/vector/terrain.ts)・[wallShape.ts](../../src/city-editor/generators/vector/generation/wallShape.ts)・[fortApproach.ts (検証)](../../src/city-editor/generators/vector/validation/fortApproach.ts)・[fortApproachStronghold.test.ts](../../src/city-editor/generators/vector/generation/fortApproachStronghold.test.ts) | 城門前面の `VectorEarthwork`（`platform` + `ditch`）整形と、測定に基づく `castle-approach-fallback` が動作し、`fortApproachAudit.cli.test.ts` で全件違反 0 を維持する（§13 の崖下登城路急勾配との切り分け境界もテストで固定）。**完了（2026-12-14、§15）** |
| **T5** | **設定・UI・i18n・`Relief scale` 連動・保存互換** | [generationSettings.ts](../../src/city-editor/types/generationSettings.ts)・[generation.ts](../../src/city-editor/types/generation.ts)・[vector/generation.ts](../../src/city-editor/types/vector/generation.ts)・[VectorCitySettingsPanel.ts](../../src/city-editor/components/vector/VectorCitySettingsPanel.ts)・[wallShape.ts](../../src/city-editor/generators/vector/generation/wallShape.ts)・[validation/generation.ts](../../src/city-editor/generators/vector/validation/generation.ts)・[validation/environment.ts](../../src/city-editor/generators/vector/validation/environment.ts)・[share.ts](../../src/city-editor/services/io/vector/share.ts)・[incomingCity.ts](../../src/city-editor/services/io/incomingCity.ts)・[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)・[editors.ja.json](../../src/i18n/locales/editors.ja.json)・[editors.en.json](../../src/i18n/locales/editors.en.json) | CE meshless パネルから `fortTerrain` を切り替えられ（mesh-first `CityEditorPage.ts` は対象外）、`terrainField.template`・`castle.approachMode` を含む相互作用表どおり動作し、保存・読込・共有レシピが検証を通る。**完了（2026-12-14、§16）** |
| **T6** | **総合検証** | 複数シード監査・CS 取り込み・2D/3D 目視確認 | `frameScale` 変更で地形・城位置が変わらないこと、CS 取り込み監査（`wallWaterViolations === 0`）、2D/3D 描画で破綻がないことを確認 |

---

## 10. 確定した設計判断（2026-12-14）

レビュー指摘（A1〜A6・B1〜B8）を反映したうえで、以下の **判断 1〜7 はすべて「案 A（推奨案）」を採用して確定**とする。次段階は **Phase T0** に進む。

1. **設定の持ち方と UI 露出** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: 独立設定 `fortTerrain`（`"auto" | "off" | FortTerrainArchetype`、新地図での既定 `"auto"`）を新設し、`VectorCitySettingsPanel.ts`（CE meshless 専用）に表示する（`CityEditorPage.ts` は対象外）。
   - **案 B**: 既存の `ElevationPreset` に `"stronghold"` を追加する。
   - *採用理由*: `ElevationPreset`（`flat` / `slope` / `dome` / `basin` / `valley`）の既存契約や他集落群への影響を避けつつ、デフォルト設定から `settlementGroup = "fort"` を選んだだけで自動的に要害地形を有効化できるため。
2. **デフォルト `Elevation = flat` 時の `fort` の挙動** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: `fort` 選択時は `Elevation = flat`（未指定）のままでも `fortTerrain = "auto"` により自動で広域要害地形を生成し、平地砦にしたい場合のみ `fortTerrain = "off"` で抑止する。
   - **案 B**: `Elevation` を `flat` 以外に変更したときだけ要害地形を有効にする。
   - *採用理由*: 要件「CE meshless のデフォルト設定から `Settlement group = fort` で砦を生成する時に、地形を『天然の要害』にしたい」を直接満たすため。
3. **保存データ形式** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: 生成済みの 2 段 `VectorReliefLatticePart`（`33×33` 約 `7〜8 KB` ＋ `65×65` 約 `25〜30 KB`、計約 `32〜38 KB`）を `VectorRelief.parts` に保存する。
   - **案 B**: テンプレート ID とシードのレシピのみを保存し、文書読込のたびに地形生成・侵食を再実行する。
   - *採用理由*: 既存の `VectorRelief`・描画・検証器がそのまま読めるうえ、将来の生成器チューニングで過去保存文書の標高や建物接地がずれる事故を防げるため。
4. **FMG 由来（`settings.descriptor` あり）の `fort` への適用** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: `fmgRelief()` が約 40 km セル内の書き出し窓（最大 4.5 km）から作る `17×17` 低周波 `lattice` パート（`spacingMeters` 約 75〜280 m）を土台としてそのまま残し、`applyFortStrongholdRelief()` 経路で**平均 0・外周 `0 m` 減衰の内側細格子（`65×65`）**を合成する。
   - **案 B**: 単独起動時のみ適用し、FMG 由来では従来の局所 `castle-landform` のままとする。
   - *採用理由*: FMG の世界地図から開いた砦（アルプスや日本列島の山岳砦など）でも水面基準や大局標高を壊さず周辺 1〜2 km を自然な要害起伏になじませられるため。
5. **低地水城（`lowland-moated`）の自動抽選比率** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: §3.2 の一般環境（内陸・河川・海岸・川＋海）では山城・高地要害系を **90%**、低地水城（`lowland-moated`）を **10%** とする（ただし `motte-bailey` 様式時は低地水城 `75%` ＋ `river-bend` `25%` を優先）。
   - **案 B**: 自動抽選では山城・高地系のみ 100% とし、低地水城は手動選択時のみとする。
   - *採用理由*: 圧倒的多数を「天然の要害」にしつつ、モット・アンド・ベーリーや低地水城のバリエーションも自然に混ざるバランスが良いため。
6. **格子の範囲と 2 段格子構成（A1）** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: **2 段格子構成**（外側粗格子 `33×33` で生成範囲 `rangeExtentMeters` 全体を覆い、内側細格子 `65×65` で `vectorTownExtent(doc)` 基準の `15〜19 m` 解像度領域を覆って外周を `0 m` へ `mask` 減衰する）。
   - **案 B**: 単一の `65×65` 格子のみで生成範囲全体（または町範囲のみ）を覆う。
   - *採用理由*: 生成範囲が 3〜4.5 km に及ぶ条件でも、外周クランプによる縞状平地を起こさず、`frameScale` 不変性・近景 `15〜19 m` 解像度・JSON サイズ（計 `32〜38 KB`）のすべてを両立できるため。
7. **生成順序と原点合わせ（A2）** — **案 A 採用（確定）**
   - **案 A（確定・採用）**: **水系先行＋川なし時は格子原点の平行移動＋幹線街道の山頂回避迂回**。`plainSite()` / `vectorInputFromDescriptor()` で河川・海岸を先に確定してから 2 段地形を生成し、川・海岸が無いときは最適要害点 `bestSite` が `doc.site.center` に一致するよう格子 `origin` を平行移動した上で幹線街道を麓の谷・鞍部へ迂回させる（川・海岸あり時は格子を動かさず水系と整合する岸・岬で探索）。
   - **案 B**: 地形を完全に先に固定し、街道交点 `valleyHub` を新設して `doc.site.center` から全面分離する。
   - *採用理由*: `doc.site.center` に依存する城予約・地図切り抜き・既存不変条件への波及を最小限に抑えつつ、実コードの `plainSite()` → `applyRelief()` → `rerouteApproachesOnRelief()` の順序と川筋 `trough` 統合を破綻なく繋げるため。

---

## 11. T0 の結果（2026-12-14）

記録は [ce-meshless-fort-terrain-t0-20261214.md](../analytics/ce-meshless-fort-terrain-t0-20261214.md)（全量 JSON 32 KB、SHA-256 `d66f562a34cdebe80841815e6fe1821adbadb90bd0a2de1441d5375337e61096`）。

- **実装**:
  - 指標計算モジュール [fortTerrainMetrics.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.ts)（`sampleTerrainFieldMetrics` / `evaluateFortTerrainMetrics`）、単体テスト [fortTerrainMetrics.test.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.test.ts)、および `CE_FORT_TERRAIN_OUT` で起動するベースライン監査 [fortTerrainAudit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortTerrainAudit.cli.test.ts) を整備した。
- **ベースライン計測（11 プロファイル × 3 シード＝33 本、`landUse: false`、合計 17,711 ms）**:
  - `default-flat-inland`: `partKinds: []`、`prominenceMeters` 平均 `0.000 m`、`valleyDensity` `0.000`、`defensibleArcShare` `0.167`（門前堀のみ）、生成中央値 `66 ms`。
  - `preset-slope` / `dome` / `valley` / `basin`: 12 本中計 15 件の `checkFortApproach` 違反、`preset-slope` の斜面方位エントロピーは `0.273` と単調。
  - `explicit-steep-hill` / `cliff-crag`: 局所隆起のみで `valleyDensity = 0.000`。
  - `template-spur` / `crag`: 地形テンプレートが城から外れるため `prominenceMeters` 平均 `3.770 / 5.065 m`、アプローチ違反計 7 件。
  - 全 33 本で生成エラー 0 件、`validateVectorDocument` 違反 0 件、CS 監査 `wallWaterViolations` 0 件を確認した。

次は **Phase T1**（`src/city-editor/generators/vector/terrain/fortTerrain.ts` の 2 段格子生成器コアおよび軽量水理・熱侵食パスの実装）。

---

## 12. T1 の結果（2026-12-14）

- **実装**:
  - 純粋関数コア [fortTerrain.ts](../../src/city-editor/generators/vector/terrain/fortTerrain.ts): `createFortHeightGrid`、`applyFortTerrainOp` / `applyFortTerrainOps`（`hill`・`pit`・`range`［支尾根 `prominences` 付き］・`trough`［`monotonicDownstream` 対応］・`gorge`・`escarpment`・`ridgeSharpen`・`smooth`・`mask`・`scale`・`invert`・`terrainPart`［`partHeightAt()` ラスタライズ］）、D8 水理ガリー＋安息角熱侵食パス `applyFortTerrainErosion`、および 2 段格子合成器 `buildTwoTierFortLattices`（`33×33` 外側粗格子＋外周 3 セル `0 m` 減衰付き `65×65` 内側残差細格子、`fineOnly` / `zeroMeanFine` による FMG 17×17 重畳モード対応）を実装。
  - 単体テスト [fortTerrain.test.ts](../../src/city-editor/generators/vector/terrain/fortTerrain.test.ts)（5 テスト）を作成。
- **実測値（5 シード計測）**:
  - **計算時間（中央値）**: **`8.07 ms`**（目標 `< 12 ms` を達成）
  - **JSON 長（`0.1 m` 丸め）**: 外側 `33×33` **2,641 chars**＋内側 `65×65` **17,226 chars**＝合計 **19,867 chars**（約 `19.4 KB`、上限 `45 KB` および `validVectorRelief()` 上限に対して十分余裕、検証違反 0 件）
  - **境界連続性**: `fine` 外周は厳密に `0 m` であり、細格子領域外では `reliefHeightFunction` が外側 `coarse` 格子と一致すること、および `fineOnly + zeroMeanFine` の重畳時平均が `|mean| < 0.5 m` に収まることを確認。
- **§4.2 手法比較（`FortTerrainOp` vs `partHeightAt()` ラスタライズ＋`trough`＋侵食）**:
  - `FortTerrainOp`: `8.78 ms`、総比高 `69.5 m`、斜面方位エントロピー `0.985`、D8 谷密度 `0.051`、局所峰数 `14`。
  - `partHeightAt()` ラスタライズ併用: `7.59 ms`、総比高 `65.7 m`、斜面方位エントロピー `0.917`、D8 谷密度 `0.033`、局所峰数 `5`。
  - **Phase T2 への方針**: 有機的な分岐尾根・多峰・樹枝状谷を主眼とする山城系（`spur-fort` / `summit-crag` / `ridge-crest` / `mountain-pass` / `river-bend` / `lowland-moated`）は `FortTerrainOp` を主系とし、シャープな断層崖縁や岬先端など幾何的崖形状が有効な箇所では `terrainPart` 併用も活用できる。

次は **Phase T2**（`fortTerrain.ts`・`relief.ts` への 8 種アーキタイプ＋河川/海岸/FMG 17×17 重畳統合と、§7.1 基準の 40 本 Go/No-Go 評価）。

---

## 13. T2 の結果（2026-12-14）

記録は [ce-meshless-fort-terrain-t2-20261214.md](../analytics/ce-meshless-fort-terrain-t2-20261214.md)（全量 JSON 21 KB、SHA-256 `3111970f8923acb6b9e1b935e2cf10dcdf7f3a1592b6d7d5024827718bbb78b9`）。

- **実装**:
  - 型定義: [generationSettings.ts](../../src/city-editor/types/generationSettings.ts)・[generation.ts](../../src/city-editor/types/generation.ts) に `FORT_TERRAIN_ARCHETYPES`・`FortTerrainArchetype`・`FortTerrainSetting`・`GenerationSettings.fortTerrain` を追加。
  - アーキタイプ生成器 [fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts): §3.2/§6.1 準拠の自動抽選 `resolveFortTerrainArchetype`、全 8 アーキタイプ `buildFortArchetypePlan`、河川 `monotonicDownstream` 統合・海域 `<= 0 m` クランプ・`elevationRelief` 倍率（総比高上限 `110 m`、`FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS`）付き `buildFortStrongholdLattices` を実装。
  - `VectorRelief` 統合 API [relief.ts](../../src/city-editor/generators/vector/relief.ts): `fortStrongholdRelief`・`applyFortStrongholdRelief` を追加（`elevationPreset` マクロ合成および FMG `17×17` 低周波への平均 0・外周 `0 m` 細格子重畳 `fmgStrongholdReliefScale` を実装）。
- **40 本 Go/No-Go 評価結果（8 アーキタイプ × 5 シード、`1,512 ms`）**:
  - **Go 判定（Phase T-DEM 不発動）**: 全 40 本で `validateVectorDocument` 違反 0 件・最大 JSON 長 **26,209 chars**（`45 KB` 以内）。全 8 種で斜面方位エントロピー **0.952〜0.994**、D8 谷密度 **0.023〜0.044**、多峰 **6.8〜31.0 峰** を達成し、山城系 7 種は簡易プローブのみで突出度 **10.95〜18.24 m**・防御方位率 **51.3〜78.8%**、低地水城は外周丘陵囲み盆地（平均総比高 `18.71 m`）を形成した。

次は **Phase T3**（`editorInput.ts`・`input.ts`・`castle.ts`・`reliefRoutes.ts`・`pipeline.ts` の「水系 → 要害地形 → 格子原点平行移動＋幹線街道山頂回避 → 登城路」接続および `applyFortStrongholdRelief()` の本流組み込み）。

---

## 14. T3 の結果（2026-12-14）

- **実装**:
  - **2段格子外側パディングと FMG `source` 整備**（[fortTerrain.ts](../../src/city-editor/generators/vector/terrain/fortTerrain.ts)・[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)・[relief.ts](../../src/city-editor/generators/vector/relief.ts)）: 単独内陸の格子平行移動で枠端に縞が出ないよう `coarsePadMeters`（`700 m`）を追加し、平坦な FMG セル（`fmgRelief()` が `undefined` を返す場合）でも `source: "fmg"` として要害地形を構築できるようにした。
  - **要害地点探索・格子平行移動モジュール** [fortStrongholdSite.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.ts): §5.2 のハード制約（非河川水域からの離隔 `>= 6 m` `FORT_STRONGHOLD_WATER_CLEARANCE_METERS`・同岸制約・城内高低差上限 `<= 9 m` / 複郭 `<= 15 m`・`CART_GRADE` 接近可否）と 5 項目スコア評価を行う `evaluateFortStrongholdSite`、麓ハブを `site.center` へ合わせる平行移動計算 `computeStrongholdOriginShift` / `shiftFortRelief`、および `hasFortStrongholdRelief` を実装した。
  - **山頂回避付き街道迂回** [reliefRoutes.ts](../../src/city-editor/generators/vector/generation/reliefRoutes.ts): `rerouteApproachesOnRelief` に `avoidZone`（山頂予約回避＋内端の麓側旋回）・ローカル探索窓（`boundsPadMeters` / `maxExpansions`）・迂回フォールバック（`0.16`）を追加し、既存の都市・村向け呼出しは無変更で維持した。
  - **生成流・城地予約統合**（[editorInput.ts](../../src/city-editor/generators/vector/generation/editorInput.ts)・[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts)・[pipeline.ts](../../src/city-editor/generators/vector/generation/pipeline.ts)）: `applyRelief()` から `applyFortStrongholdRelief()` を接続し、単独内陸では `valleyHub → site.center` 平行移動＋山頂回避迂回、水系あり・FMG 由来では格子位置を維持したまま水系整合で要害候補を選択するようにした。`reserveVectorCastle()` では `areaM2` 外側ループ内で上位要害候補を優先し、`vectorTownExtent(doc)` 基準で `frameScale` 不変性を確保したうえで高比高拠点の `terrain-hugging` 輪郭・`useAscent` 登城路・複郭自然段差を有効化し、`applyCastleSiteLandform()` による二重 `castle-landform` 盛り上げを抑止した。
- **検証結果**:
  - 新設テスト [fortStrongholdSite.test.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.test.ts)（9 テスト）を含む関連 8 テストファイル計 133 テストがすべて合格した（内陸の山頂平行移動＋幹線街道回避＋`CART_GRADE` 登城路接続、河川・海岸の同岸維持と CS `detectWallWaterViolations === 0`、FMG 非平坦セル `17×17 + 65×65` 重畳および平坦セル `33×33 + 65×65` 付与、`frameScale: 1` vs `2` の完全一致、`fortTerrain: "off"` での平地維持、および人口 5,000 `fort-b` の `< 3,000 ms` 生成を確認）。
  - `npm run lint`（Biome `No fixes applied`・`lint:architecture` の循環参照・層検査を含む全項目）クリーン、`npm run typecheck` 新規エラー 0 件（既存の無関係な `castlePlacementMode.ts:88` TS2367 のみ）。

次は **Phase T4**（`fortCurtain.ts`・`fortApproach.ts`・`castle.ts`・`relief.ts` における門前 `VectorEarthwork` `platform`＋`ditch` 局所整形と測定ベース `castle-approach-fallback` 実装、`fortApproachAudit.cli.test.ts` 全件違反 0 維持）。

---

## 15. T4 の結果（2026-12-14）

記録は [ce-meshless-fort-approach-t4-20261214.md](../analytics/ce-meshless-fort-approach-t4-20261214.md)（全量 JSON [ce-meshless-fort-approach-t4-20261214.json](../analytics/ce-meshless-fort-approach-t4-20261214.json)、SHA-256 `5c7bddaf080c077b87b943078f7cefde64b7dd9186ef66f90afdcb3a10a3605b`）。

- **実装**:
  - **設定・キャッシュ連携**（[generation.ts](../../src/city-editor/types/vector/generation.ts)・[wallShape.ts](../../src/city-editor/generators/vector/generation/wallShape.ts)・[terrain.ts](../../src/city-editor/generators/vector/terrain.ts)・[pipeline.ts](../../src/city-editor/generators/vector/generation/pipeline.ts)）: `VectorGenerationSettings.castle.resolvedApproach`（`ResolvedFortApproachMode | "none"`）を追加して `vectorWallSettings()` の許可リストと `pipeline.ts` の保存経路へ接続し、生成中に追加する土工を即時反映できるよう `invalidateVectorTerrain()` を公開した。
  - **城壁地形追従・複郭高所配置**（[fortCurtain.ts](../../src/city-editor/generators/vector/generation/fortCurtain.ts)）: `buildFortCurtainPolygon()` に調整可能な `browDropMeters`（既定 `BROW_DROP_METERS`）を追加し、`buildFortMultiWardPlan()` に自然標高関数 `heightAt` オプションを組み込んで、複郭（`multi-ward`）の内郭を後方半平面（`[0, ±30°, ±60°]`）内で最も標高の高い自然尾根肩・頂部寄りへ配置するようにした。
  - **門前土工 `platform`＋`ditch` と測定ベース適合判定**（[fortApproach.ts](../../src/city-editor/generators/vector/generation/fortApproach.ts)）: 広域要害地形の門前へ法面（`edge: "slope"`）付き `platform` 土工を生成する `buildFortApproachPlatform()`、H1〜H5・B1〜B7・R1 閾値を検証する `evaluateFortApproachFeasibility()`、および地形・濡れ堀と両立する代替順を返す `approachFallbackChain()` を実装した。
  - **立地分類・パイプライン統合・検証器連携**（[castle.ts](../../src/city-editor/generators/vector/generation/castle.ts)・[fortApproach.ts (検証)](../../src/city-editor/generators/vector/validation/fortApproach.ts)）: 広域要害地形上の 16 方位自然起伏から `natural` / `low-hill` / `steep-hill` / `cliff-crag` を判定する `laidCastleSiteTerrain()` を共有化し、`castle-landform` なしでも生成・3D 構築・`verifyFortApproach()` が同じ分類を参照するようにした。`raiseCastleDitches()` では門前 `approach-platform`（`${CASTLE_FEATURE_ID}:approach-platform`）を先行配置して `invalidateVectorTerrain()` 後にアプローチ計画・`approach-ditch`（`${CASTLE_FEATURE_ID}:approach-ditch`）を組み立て、`castleCurtainBaseLevel()` と `vectorCastleAssembly()` は `CASTLE_PLATFORM_ID` のみを中庭床面参照とすることで `H1 === 0` を維持した。また `raiseVectorCastle()`（広域要害地形時）に `evaluateFortApproachFeasibility()` に基づく `castle-approach-fallback` 再試行ループと警告診断（`resolvedApproach` 永続化）を組み込んだ。
- **検証結果（全変更後）**:
  - **105 本アプローチ監査（`fortTerrain: "auto"`、`fortApproachAudit.cli.test.ts`）**: 全 105 本（`5 terrains × 7 modes × 3 seeds`、`103,670 ms`）で生成エラー **0 件**・`verifyFortApproach()` 違反 **0/105 件**（`castle-approach-fallback` 0 件、`castle-approach-incompatible` 14 件、`castle-approach-*-unplaced` 1 件）。
  - **新設テスト・関連テスト群**: 新設の [fortApproachStronghold.test.ts](../../src/city-editor/generators/vector/generation/fortApproachStronghold.test.ts)（6 テスト：5 アーキタイプの門前土工＋2D/3D 整合・`approachFallbackChain`・`buildFortApproachPlatform`・`evaluateFortApproachFeasibility` H2/H3/B4/B6/R1・複郭 `heightAt` 配置・§13 高比高 `elevationRelief = 4` 境界）を含む対象 7 テストファイル計 **121 テスト**（Batch A 4 ファイル 37 テスト・Batch B 3 ファイル 84 テスト）がすべて合格した。
  - **Lint / Typecheck**: `npm run lint`（Biome `Checked 4730 files`, `No fixes applied`・`lint:legacy` 全項目）クリーン、`npm run typecheck` 新規エラー 0 件（既存の無関係な `castlePlacementMode.ts:88` TS2367 のみ）。

次は **Phase T5**（`generationSettings.ts`・`VectorCitySettingsPanel.ts`・`validation/environment.ts`・`share.ts`・`src/i18n/locales/editors.{ja,en}.json` の設定・UI・i18n・`Relief scale` 連動・保存互換の整備とテスト）。

---

## 16. T5 の結果（2026-12-14）

- **実装**:
  - **設定型とガード**（[generationSettings.ts](../../src/city-editor/types/generationSettings.ts)・[generation.ts](../../src/city-editor/types/generation.ts)・[vector/generation.ts](../../src/city-editor/types/vector/generation.ts)）: `FORT_TERRAIN_SETTINGS` と型ガード `isFortTerrainSetting()` を追加・再エクスポートし、`VectorGenerationSettings.fortTerrain` を追加して生成結果への永続化経路を用意した。
  - **検証・永続化・共有リンク互換**（[wallShape.ts](../../src/city-editor/generators/vector/generation/wallShape.ts)・[validation/generation.ts](../../src/city-editor/generators/vector/validation/generation.ts)・[validation/environment.ts](../../src/city-editor/generators/vector/validation/environment.ts)・[share.ts](../../src/city-editor/services/io/vector/share.ts)・[incomingCity.ts](../../src/city-editor/services/io/incomingCity.ts)・[fortTerrainArchetypes.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.ts)）: `vectorWallChoice()`・`vectorWallSettings()`・`validateVectorGeneration()`・`decodeShare()`（City Editor 共有）・`decodeVectorShare()`（レシピ共有）に `fortTerrain`（`settlement === "fort"` 限定検証）を統合し、`validVectorRelief()` の `lattice` 検査へ `origin` 座標確認と格子点数上限（`<= 65536`）を追加した。また `fortTerrainArchetypes.ts` に `siteTerrain: "low-hill"` 時のアーキタイプ絞り込みを補完した。
  - **CE meshless UI・i18n・`Relief scale` 連動**（[VectorCitySettingsPanel.ts](../../src/city-editor/components/vector/VectorCitySettingsPanel.ts)・[editors.ja.json](../../src/i18n/locales/editors.ja.json)・[editors.en.json](../../src/i18n/locales/editors.en.json)）: CE meshless の設定パネルへ `fortTerrain` ドロップダウン（`auto`・`off`・8 アーキタイプの日英ラベルとヒント文）を追加し（`CityEditorPage.ts` の mesh-first は対象外）、`settlementGroup === "fort"` のとき（FMG 由来 `descriptor` 連携砦を含む）のみ `fortTerrain` を有効化、`fortTerrain` が実効状態のときは `elevationPreset === "flat"` でも `elevationRelief`（`Relief scale`）を操作可能、`fortTerrain === "off"` や `landform` 明示＋`fortTerrain === "auto"` 時は無効化するように `sync()` を連動させた。
- **検証結果（全変更後）**:
  - **対象 7 テストファイル計 78 テスト全件合格**: [VectorCitySettingsPanel.test.ts](../../src/city-editor/components/vector/VectorCitySettingsPanel.test.ts)（9）、[share.test.ts](../../src/city-editor/services/io/vector/share.test.ts)（5：`fortTerrain: "spur-fort"` 砦の保存/読込・文書共有・レシピ共有および不正/非砦拒否）、[incomingCity.test.ts](../../src/city-editor/services/io/incomingCity.test.ts)（35）、[fortTerrainArchetypes.test.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.test.ts)（12：§6.1 相互作用表の全パターン検証を含む）、[settingSupport.test.ts](../../src/city-editor/generators/vector/generation/settingSupport.test.ts)（2）、[fortStrongholdSite.test.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.test.ts)（9）、[fortApproachStronghold.test.ts](../../src/city-editor/generators/vector/generation/fortApproachStronghold.test.ts)（6）。
  - **Lint / Typecheck**: `npm run lint`（Biome `Checked 4730 files`, `No fixes applied`・`lint:legacy` 全項目）クリーン、`npm run typecheck` 新規エラー 0 件（既存の無関係な `castlePlacementMode.ts:88` TS2367 のみ）。

次は **Phase T6**（総合検証：`frameScale` 不変性を含む複数シード監査・CS 取り込み監査 `wallWaterViolations === 0`・2D/3D 目視および描画整合確認）。
