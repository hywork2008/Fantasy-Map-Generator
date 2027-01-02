# 汎用 GeoJSON インポーターと史実シナリオ再現（百年戦争 1337 年）

| 項目 | 内容 |
| :--- | :--- |
| Status | Draft（R1・R2 反映済み。2027-01-02 の再レビュー R3-1〜R3-13 を反映。§9.8〜§9.10 は決定済み） |
| Parent | なし |
| Related | [earth-geography-heightmaps.md](earth-geography-heightmaps.md)、[upstream-architecture-adoption.md](upstream-architecture-adoption.md)、[regeneration-after-start.md](economy/regeneration-after-start.md)、[`src/data/earthRegions.ts`](../../src/data/earthRegions.ts)、[`src/data/earthConfig.ts`](../../src/data/earthConfig.ts)、[`src/utils/localTerrainGeoref.ts`](../../src/utils/localTerrainGeoref.ts)、[`src/generators/earthRegionRaster.ts`](../../src/generators/earthRegionRaster.ts)、[`src/generators/generationSteps.ts`](../../src/generators/generationSteps.ts)、[`src/generators/states-generator.ts`](../../src/generators/states-generator.ts)、[`src/generators/provinces-generator.ts`](../../src/generators/provinces-generator.ts)、[`src/generators/burgs-generator.ts`](../../src/generators/burgs-generator.ts)、[`src/generators/vassalage.ts`](../../src/generators/vassalage.ts)、[`src/io/export.ts`](../../src/io/export.ts)、[`src/runtime/worldRuntime.ts`](../../src/runtime/worldRuntime.ts)、[`src/runtime/legacyWorldRuntime.ts`](../../src/runtime/legacyWorldRuntime.ts)、[`src/runtime/worldTopics.ts`](../../src/runtime/worldTopics.ts)、[`src/generators/earthRegionWindow.ts`](../../src/generators/earthRegionWindow.ts)、[`src/ui/dialogs/DiplomacyHistoryDialog.tsx`](../../src/ui/dialogs/DiplomacyHistoryDialog.tsx)、[european-wars-medieval-early-modern](../data/european-wars-medieval-early-modern/README.md)、[`src/simulation/settlementRebuild.ts`](../../src/simulation/settlementRebuild.ts)、[`src/types/models.ts`](../../src/types/models.ts)、[`src/encyclopedia/content/features/data-sources.ja.md`](../../src/encyclopedia/content/features/data-sources.ja.md) |
| Scope | FMG の地図（実在地形テンプレート `EarthRegion` および通常生成地図）に対し、GeoJSON（`RFC 7946` / `EPSG:4326`）から国家・州・都市・外交・外交年代記（Relations history）・文化・宗教・マーカーを取り込む汎用インポーターの設計、および第一のユースケースである史実ヨーロッパ・百年戦争（1337 年開戦と後続節目）の再現方針とデータソース・ライセンス整理 |

---

## 0. 結論

ヨーロッパ全域の海岸線・標高地形には、既に実在地形テンプレートのヨーロッパ領域（`EUROPE_REGION`、`id: "europe"`、[`src/data/earthRegions.ts`](../../src/data/earthRegions.ts)）が存在する。別途パブリックドメインの SVG から海岸線を描き直すのではなく、**既存の `EUROPE_REGION`（Natural Earth 10m＋実標高 DEM の `FMGE` ラスタ）を地形基盤のまま利用し、その経緯度座標系へ直接重ねられる汎用 GeoJSON インポーターを追加する**。

1. **SVG 経由の不整合を回避**：画像変換（`openImageConverter`、[`src/controllers/heightmapImage.ts`](../../src/controllers/heightmapImage.ts)）は色から標高を作る経路であり、別 SVG の海岸線と外部の歴史国境データを重ねると投影差による位置ズレが避けられない。海岸線と国境線を共通の `EPSG:4326` 経緯度（正距円筒図法 `equirectangular`）に統一する。
2. **汎用 GeoJSON インポーターとして実装**：1337 年専用のハードコードではなく、標準スキーマおよび外部歴史 GeoJSON（属性マッピング＋年フィルタ）を読み込める汎用インポーターを設計し、第一の適用対象として百年戦争（1337 年開戦）を扱う。
3. **ライセンス方針**：パブリックドメイン／CC0 を第一優先としつつ、事典（Encyclopedia、[`src/encyclopedia/content/features/data-sources.ja.md`](../../src/encyclopedia/content/features/data-sources.ja.md) / [`data-sources.en.md`](../../src/encyclopedia/content/features/data-sources.en.md)）への出典・ライセンス・加工内容の明記で条件を満たせる **CC BY 4.0**（Cliopatria 等）までを許容範囲とする。GPL-3.0 や CC BY-SA 等の継承条件付きデータは同梱しない。
4. **百年戦争の年表**：Relations history ダイアログに出る年代記（`pack.states[0].diplomacy`）を、シナリオの `chronicle`（§4.4）から取り込む。戦史カタログの百年戦争は 1 行の要約だけなので、会戦・条約の一覧を別に作る（§3.5）。
5. **地図は `europe` を使う**：座標を持つ既存の地図のうち、戦域を全て含む最小のもの（§3.6）。使い方は 2 つある。1454 年の地図では全期間を過去の年表として出す（§4.4）。1337 年の地図では、時間を進めると史実と同じ月日に出来事が起こる（§4.5）。

---

## 1. 背景と課題

### 1.1 やりたいこと

FMG 上で史実ヨーロッパの百年戦争（1337 年開戦、および 1360 年・1429 年・1453 年等の節目）を再現し、当時の国家配置・主要都市・封建的宗主従属関係（`Vassal` / `Suzerain`）・外交関係の上で FMG の世界・経済・戦争シミュレーションを動かしたい。

### 1.2 既存の基盤と不足しているピース

リポジトリ内には、実在地形と GeoJSON 出力の基盤が既に備わっている。

| 既存機能 | 場所 | 現状 |
| :--- | :--- | :--- |
| ヨーロッパ実在地形 `EUROPE_REGION` | [`src/data/earthRegions.ts`](../../src/data/earthRegions.ts) | `west: -11.5`, `east: 47.5`, `south: 34`, `north: 71.5`（アイルランド〜ジョージア、地中海〜北欧；アイスランドは対象外）、`EUROPE_STRAITS`（ドーバー・ジブラルタル・ボスポラス等）を備える |
| 地理参照メタデータ `EarthRegionGeoref` | [`src/types/WorldState.ts`](../../src/types/WorldState.ts) / [`src/utils/localTerrainGeoref.ts`](../../src/utils/localTerrainGeoref.ts) | 生成時に `worldContext.options.earthRegion` へ範囲と基準サイズを保存し、`georefLonLatToMap()` / `georefMapToLonLat()` で相互変換する |
| 実地形ラスタ変換 | [`src/generators/earthRegionRaster.ts`](../../src/generators/earthRegionRaster.ts) | `lonLatToMapPoint()` / `mapPointToLonLat()` による正距円筒図法の相互変換を持つ |
| 地球座標ユーティリティ | [`src/data/earthConfig.ts`](../../src/data/earthConfig.ts) / [`src/utils/commonUtils.ts`](../../src/utils/commonUtils.ts) | `getEarthCoordinatesAtMapPoint()` / `getCoordinates()` が `worldContext.mapCoordinates` と画素座標を結ぶ |
| GeoJSON エクスポート | [`src/io/export.ts`](../../src/io/export.ts) | `saveGeoJsonCells()` / `saveGeoJsonRoutes()` / `saveGeoJsonRivers()` / `saveGeoJsonMarkers()` / `saveGeoJsonZones()` は実装済み |

一方で、**外部の GeoJSON ベクトルデータ（ポリゴン・ポイント）を読み込んで `worldContext.pack` の国家・州・都市・外交へ反映するインポート経路が存在しない**。

### 1.3 技術的課題

1. **テンプレート識別と座標窓移動の判定**：`worldContext.options`（`WorldOptions`、[`src/types/WorldState.ts`](../../src/types/WorldState.ts)）は選択元の `template` 名を持たず、代わりに `EarthRegion` 由来で生成された地図には `worldContext.options.earthRegion`（`EarthRegionGeoref`）が保存される（ただし `Islet` スコープ生成では `undefined`、`Province` スコープ生成では `scopedMapSize` で縮小される）。また `calculateMapCoordinates()` が `computeMapCoordinates()`（[`src/data/earthConfig.ts`](../../src/data/earthConfig.ts)）経由で `rn(..., 1)` の小数 1 桁丸めを行ううえ、World Configurator で窓移動（`fmg:world-recalculate`）を行っても更新されるのは `worldContext.mapCoordinates` のみで、地形と `options.earthRegion` は動かない。そのため、地形に重ねる変換は `options.earthRegion` を使い、窓の移動は警告に使う（§5.1）。
2. **海岸線の食い違い**：歴史国境ポリゴン（Cliopatria や OpenHistoricalMap 等）の海岸線と `EUROPE_REGION`（Natural Earth 10m 基準＋セル離散化）の海岸線は完全には一致しない。単純な点内包判定（Point-in-Polygon）だけでは沿岸セルや小島が未割当（`state = 0` の虫食い）になる。
3. **14 世紀封建国家の表現と宗主従属制約**：百年戦争期の西欧は、イングランド王がフランス王の封臣としてガスコーニュ（アキテーヌ）等を保有する重層的な封建構造を持つ。しかし FMG 既存の `findSuzerainId()`（[`src/generators/vassalage.ts`](../../src/generators/vassalage.ts)）は 1 国家につき配列先頭 1 件の宗主国しか持てない 1 対 1 モデルであり、単一国家としてイングランドとガスコーニュをまとめるとイングランド本土まで貢納・駐留対象となる。FMG の `State`・`Province`・`diplomacy`（`Vassal` / `Suzerain`）へどう写像するか規約が必要である。
4. **4 層アーキテクチャと境界 lint**：FMG には依存方向検査（`lint:architecture`、[`scripts/architecture/layers.ts`](../../scripts/architecture/layers.ts)）、世界書き込み検査（`lint:world-writers`、[`scripts/lint-world-writers.ts`](../../scripts/lint-world-writers.ts)）、シミュレーション境界検査（`lint:sim-boundary`、[`scripts/lint-sim-boundary.ts`](../../scripts/lint-sim-boundary.ts)）、i18n 検査（`lint:i18n`、[`scripts/lint-i18n.ts`](../../scripts/lint-i18n.ts)）がある。`src/io/` は `lint:sim-boundary` でシミュレーションコア・生成ステップ（`GENERATION_STEPS`）からの参照が禁止され、`lint:i18n` は `src/ui/` だけでなく `src/controllers/`・`src/io/`・`src/services/` のリテラル文字列も検査する。純粋計算ロジックと IO・オーケストレーション・UI の責務分離を設計段階で明確にしておく必要がある。
5. **年代記の取り込み先が無い**：Relations history は `pack.states[0].diplomacy` の `[戦争名, ChronicleEvent, …]` の配列を表示する。現在これを作るのは `States.generateDiplomacy()` の乱数生成と、拡張機能の戦闘記録だけで、史実の出来事を入れる経路が無い。

---

## 2. 目標と非目標

### 2.1 目標

- 標準的な GeoJSON（`RFC 7946`、`FeatureCollection` / `Feature`、座標系 `EPSG:4326` 経度・緯度）を読み込み、FMG の `worldContext.pack`（国家 `State`、州 `Province`、都市 `Burg`、文化 `Culture`、宗教 `Religion`、マーカー `Marker`、外交年代記 `ChronicleEvent`）へ適用できる汎用インポーターを提供する。
- 第一のユースケースとして、既存の `EUROPE_REGION` 上に **1337 年（百年戦争開戦）** のヨーロッパ勢力・主要都市・外交関係を再現し、年別 GeoJSON の差し替えで他の節目（1360 年・1429 年・1453 年等）も展開できる構成にする。
- 百年戦争の会戦・条約を Relations history ダイアログに年代順で表示し、会戦の行から戦場に近い都市へ移動できるようにする。
- 1337 年から時間を進めた時に、百年戦争の出来事を史実と同じ年月日に起こす（§4.5）。
- 事前検証（ドライラン結果：マッチしたフィーチャ数、未割当沿岸セル数、海セルからスナップした都市一覧、スキップ・警告一覧）をユーザーへ提示してから適用できるようにする。
- 計算コア（座標変換・点内包判定・沿岸補間・スナップ・データ構築）を DOM・グローバル非依存の純粋 TypeScript モジュールとして切り出し、ブラウザ UI だけでなく Node CLI / Vitest からも直接検証可能にする。
- すべての既存 lint（`lint:architecture` / `lint:world-writers` / `lint:sim-boundary` / `lint:i18n` / `biome check`）に許可リスト追加なしで適合する。

### 2.2 非目標

- GeoJSON からの地形・標高（`grid.cells.h`）や海岸線の再生成。地形は既存の `EarthRegion` または生成済み地形を前提とする。
- GPL-3.0（例：`aourednik/historical-basemaps`）や CC BY-SA（Wikimedia Commons の多く）など継承条件（Copyleft / ShareAlike）を伴うデータの本リポジトリへの同梱。
- アプリ実行時の外部 Web API 通信（Overpass API や Wikidata SPARQL へのアクセス）。データ収集・変換は開発時のオフラインスクリプトで完結させ、アプリ本体はローカルまたはユーザー選択の `.geojson` ファイルのみを扱う。
- セル粒度（例：`10,000` セルのヨーロッパ全体で 1 セルあたり約 40 km 四方、上限の `32,500` セルで約 22 km）を超える微小な飛び地や町丁レベルの境界再現。

---

## 3. 歴史データソース・ライセンス方針と百年戦争の節目

### 3.1 ライセンス方針と Encyclopedia 記載

本リポジトリは MIT ライセンス（[`package.json`](../../package.json)）であり、従来の実在地形設計書（[`earth-geography-heightmaps.md`](earth-geography-heightmaps.md) §6.3）では同梱データの上限を PD / MIT に限定していた（その後、局地戦 3D では [`data-sources.ja.md`](../../src/encyclopedia/content/features/data-sources.ja.md) にて公共データ利用規約 PDL1.0 を採用）。本設計では歴史国境データの同梱・参照に向けて方針を以下のとおり拡張・明確化する：

| 区分 | ライセンス | 扱い | 備考 |
| :--- | :--- | :--- | :--- |
| パブリックドメイン / CC0 1.0 | PD / CC0 | **最優先で採用** | Natural Earth 10m、DEM（SRTM/GMTED2010/ETOPO1）、Wikidata SPARQL 抽出座標など |
| 帰属表示ライセンス | **CC BY 4.0** | **採用可（Encyclopedia へ詳細記載）** | Cliopatria（Seshat Global History Databank）。MIT コードとデータライセンスを分離明記し、出典ページにデータ名・著作者・ライセンス URL・**加工内容（変更箇所の明示：indicate if changes were made）** を記載する |
| 継承型ライセンス | GPL-3.0 / CC BY-SA / ODbL | **同梱しない** | `aourednik/historical-basemaps`（GPL-3.0）、Wikimedia Commons の CC BY-SA SVG などはリポジトリへ同梱しない（ユーザーがローカルで用意したファイルを自身で読み込む分には汎用インポーターとして制限しない） |

Encyclopedia 記載先：[`src/encyclopedia/content/features/data-sources.ja.md`](../../src/encyclopedia/content/features/data-sources.ja.md) および [`data-sources.en.md`](../../src/encyclopedia/content/features/data-sources.en.md) に「歴史国境・都市データ（Historical borders and settlements）」節を追加する。

### 3.2 百年戦争向けオープンデータの役割分担

| データ種別 | 一次候補（ライセンス） | 補助候補（ライセンス） | 用途・注意点 |
| :--- | :--- | :--- | :--- |
| 地形・海岸線・海峡 | 既存 `EUROPE_REGION`（Natural Earth 10m + AWS Terrain Tiles: **パブリックドメイン**） | — | 既存資産をそのまま利用。新設不要 |
| 歴史的勢力ポリゴン | **Cliopatria** / Seshat Global History Databank（**CC BY 4.0**、`FromYear` / `ToYear` 付き GeoJSON。配布元の `LICENSE.md` と README を 2027-01-02 に確認） | **OpenHistoricalMap**（**CC0 1.0** 既定だが個別 `license=*` タグ要検査・中世欧州カバレッジに疎密あり） | 1337 年など任意年のポリゴンを抽出。14 世紀西欧の封土細部は史料に基づきシナリオ側で補完。`Type` が `POLITY` と `RELATION` の 2 種あり、README に違いの説明が無い。既定は `POLITY` だけを読み、`RELATION` の中身は実データで確かめる |
| 中世都市・古戦場座標 | **Wikidata SPARQL**（**CC0 1.0**） | Natural Earth populated places（**PD**、名称・現代座標参考） | 主要都市・首都・港湾・古戦場（クレシー、ポワティエ、アジャンクール等）の経緯度 |

### 3.3 百年戦争（1337〜1453 年）の対象時期と「別の節目」

汎用インポーターを整備することで、初期ターゲットの **1337 年（開戦）** に加え、以下の主要節目を年別 GeoJSON（または同一 GeoJSON 内の `fromYear` / `toYear` 切替）として順次追加できる。

| 節目年 | 歴史的局面 | 西欧（英仏）の勢力特徴 | ヨーロッパ全域の見どころ・背景 |
| :--- | :--- | :--- | :--- |
| **1337 年**（第一対象） | **百年戦争開戦** | イングランド大陸領はガスコーニュ（アキテーヌ）とポンティユー。フランスは王領と有力諸侯領（ブルゴーニュ・ブルターニュ・フランドル等）が分立 | スコットランド独立戦争連動、イベリア諸王国（カスティーリャ・アラゴン・ポルトガル・グラナダ）、神聖ローマ帝国、イタリア都市国家、勃興期のオスマンと東ローマ帝国、黒死病（1347 年）直前 |
| **1360 年** | **ブレティニー条約** | ポワティエの戦い後のイングランド第一期絶頂。アキテーヌの広い範囲とカレーを得る。主権の放棄条項は履行されなかったので、主権領とは言い切らない | カスティーリャ内戦（英仏の代理戦争）へ波及する局面 |
| **1380 年** | **シャルル 5 世死去** | フランスの反撃が完了し、イングランド大陸領はカレー・ブレスト・シェルブール・ボルドー・バイヨンヌ等の沿岸拠点のみ | 教会大分裂（アヴィニョン対ローマ）で欧州全土が二極化 |
| **1420〜1429 年** | **トロワ条約〜オルレアン包囲戦** | イングランド・ブルゴーニュ同盟がパリを含む北仏を支配し、フランス王太子派がロワール以南へ追い詰められた最大の危機 | ジャンヌ・ダルク登場期。非対称勢力からの逆転シナリオとしてゲーム性が高い |
| **1435 年** | **アラスの和約** | ブルゴーニュ公国がイングランドから離反しフランスと和解、形勢が決定的に逆転 | フス戦争終盤、東欧・バルカンでオスマン勢力が拡大 |
| **1453 年** | **カスティヨンの戦い（終結）** | イングランドはカレーを除き大陸領を喪失 | **コンスタンティノープル陥落**（東ローマ帝国滅亡）と同年であり、中世末期〜ルネサンス転換点 |

### 3.4 14 世紀封建構造・文化宗教の FMG モデル写像方針

1. **二重臣従（ガスコーニュ問題）の扱い**：[`src/generators/vassalage.ts`](../../src/generators/vassalage.ts) の `findSuzerainId()` は 1 国家につき最初の `"Vassal"` 関係のみを宗主国として貢納・守備隊駐留（`establishVassalage()`）を行う 1 対 1 モデルである。そのためイングランド本体と大陸のガスコーニュ（アキテーヌ公領）を単一 `State` にまとめて対フランス `"Vassal"` にすると、イングランド本土（ロンドン等）までフランスの封臣として貢納・駐留対象になる。百年戦争シナリオでは次のいずれかで割り切る（詳細決定は §9.6）：
   - **分離案（推奨）**：ガスコーニュ（アキテーヌ公領）を別 `State`（イングランドと `"Ally"`、対フランスは史実・局面に応じ `"Vassal"` または `"Enemy"`）として表現するか、イングランド直轄の飛び地 `Province` として扱いイングランド本体は対フランス `"Enemy"` / `"Rival"` とする。
   - **諸侯領**：ブルゴーニュ公国・ブルターニュ公国・フランドル伯領等は独立 `State`＋対フランス `"Vassal"`／`"Suzerain"`（または局面に応じ `"Ally"` / `"Neutral"`）として定義する。
2. **文化・宗教の整合**：`EUROPE_REGION` テンプレートから生成した地図は、初期状態の `pack.cultures` と `pack.religions` が架空のランダム生成である。`States.defineStateForms()`（[`src/generators/states-generator.ts`](../../src/generators/states-generator.ts)）、`defineFeatures()` の `isChristianBurg()`（[`src/generators/burgs/burgFeatures.ts`](../../src/generators/burgs/burgFeatures.ts)）、`Military.generate()` の異文化・異宗教ペナルティ（[`src/generators/military-generator.ts`](../../src/generators/military-generator.ts)）はいずれも `pack.cultures` / `pack.religions` を参照するため、ポリゴンレイヤーとは別に少なくとも国家・都市単位の `cultureKey` / `religionKey` マッピング（既定文化・既定宗教テーブル）を早期段階から持たせる（§9.1）。

### 3.5 戦史カタログの網羅性（2027-01-02 確認）

[`european-wars.csv`](../data/european-wars-medieval-early-modern/european-wars.csv) は 72 の戦争を 1 行ずつ載せたカタログで、**百年戦争の年表の材料としては足りない**。

| 観点 | 結果 |
| :--- | :--- |
| 百年戦争の行 | `EW-025` の 1 行。開始・終了の年、主な当事者、原因、勝敗、講和（ブレティニー 1360 年、トロワ 1420 年）、1369 年の再開、1435 年のブルゴーニュの離反はある |
| 会戦・包囲 | `EW-025` の本文にあるのは終結のカスティヨンとボルドーだけ。クレシー、ポワティエ（1356 年）、アジャンクール、オルレアンの包囲は、どの行にも無い |
| 関係する戦争 | `EW-024` 第二次スコットランド独立戦争（1332〜1357 年）、`EW-026` カスティーリャ内戦（1366〜1369 年）はある。ブルターニュ継承戦争、アルマニャック派とブルゴーニュ派の内戦、ポルトガルの 1383〜1385 年の危機は無い |
| 列の形 | 日付、場所、攻めた側・守った側を別々に持つ列が無いので、`ChronicleEvent` へ機械的に変換できない |
| カタログの方針 | README が「一度きりの襲撃や包囲の一覧」を範囲外とする。会戦をこの CSV へ足さず、別のファイルにする |

会戦と条約の一覧は [`docs/data/hundred-years-war/`](../data/hundred-years-war/README.md) に作った（2027-01-02）。1337-05-24 のアキテーヌ没収から 1453-10-19 のボルドー開城までの 48 件で、月日、国、場所、町、日本語と英語の文、出典を持つ。Wikipedia と Wikidata の日付が一致したのは 32 件、記事だけで確かめたのは 11 件、食い違いを記録したのは 5 件である。インポーターが読む `hundred-years-war.geojson` は、`scripts/buildHundredYearsWarChronicle.mjs` がこれらの CSV から作る。

### 3.6 使う地図（2027-01-02 確認）

Precreated heightmaps の 27 枚のうち、緯度経度を持つのは `earthRegions` に登録された 13 枚だけである。残りの PNG の地図は `options.earthRegion` が無く、緯度経度が乱数で決まるので、史実の座標を重ねられない。

戦域の確認には、フランス、低地諸国、イングランド、スコットランド、イベリアの会戦地と主要都市など 34 地点を使った。面積は範囲の四角形の球面積で、海を含む。

| 地図 | 面積（万 km²） | 含む地点 | 外れる主な地点 |
| :--- | ---: | ---: | :--- |
| `alps` | 55 | 1 / 34 | ほぼ全て |
| `europe-central` | 116 | 20 / 34 | ボルドー、カスティヨン、バイヨンヌ、ブレスト、オーレ、スコットランド、イベリア |
| `britain` | 129 | 12 / 34 | 南端が北緯 49 度。パリ、オルレアン、ポワティエ、ボルドー |
| `mediterranean-sea` | 697 | 9 / 34 | 北端が北緯 46.2 度。北フランス、イングランド |
| **`europe`** | **1,626**（陸 992） | **34 / 34** | なし |
| `ancient-rome` | 2,368 | 34 / 34 | なし |
| `atlantics` | 11,483 | 34 / 34 | なし |

**結論は `europe`**。戦域をフランスとイングランドだけに絞っても変わらない。`europe` より小さい地図は、どれもボルドーかパリが外れるためである。`europe-accented`（PNG）は絵としては戦域を含み `europe` より狭く見えるが、緯度経度が無いので使えない。

`europe` の弱点は細かさである。クレシーとアジャンクールは約 28 km しか離れておらず、`10,000` セル（1 セル約 40 km）では同じセルに落ちうる。上限の `32,500` セルでも約 22 km なので、隣のセルになる程度である。年表だけなら困らないが、都市や国境を細かく置くなら、`japan-islands` が `japan.bin` を使うのと同じ形で `europe.bin` を共用する狭い領域を足す案がある。西経 11.5 度〜東経 10 度、北緯 36〜59 度なら面積は 410 万 km²（陸 191 万 km²）で、同じセル数でもセルの幅が半分になる（§9.9）。

---

## 4. 入力仕様（汎用 GeoJSON スキーマ）

### 4.1 受け付ける GeoJSON の構造

インポーターは `RFC 7946` 準拠の `FeatureCollection` を受け付ける。運用しやすくするため、次の両形式に対応する。

- **単一混在ファイル**：1 つの `FeatureCollection` 内に `state` / `province` / `burg` / `culture` / `religion` / `marker` の各 `Feature` を混在させる形式。
- **レイヤー別複数ファイル**：外部 GIS（Cliopatria、Natural Earth、Wikidata 変換物など）から取得した `states.geojson` と `burgs.geojson` 等を同時に選択し、インポート設定でレイヤー役割を割り当てる形式。

ジオメトリ型の対応表：

| ターゲットレイヤー | 対応 `geometry.type` | FMG 格納先 |
| :--- | :--- | :--- |
| `state`（国家） | `Polygon`, `MultiPolygon` | `pack.cells.state`, `pack.states` |
| `province`（州） | `Polygon`, `MultiPolygon` | `pack.cells.province`, `pack.provinces` |
| `culture`（文化） | `Polygon`, `MultiPolygon` | `pack.cells.culture`, `pack.cultures` |
| `religion`（宗教） | `Polygon`, `MultiPolygon` | `pack.cells.religion`, `pack.religions` |
| `burg`（都市・町） | `Point`（`MultiPoint` は各点へ展開） | `pack.burgs`, `pack.cells.burg` |
| `marker`（古戦場等マーカー） | `Point`（`MultiPoint` は各点へ展開） | `pack.markers` |

### 4.2 標準プロパティ規約

各 `Feature.properties` は以下の標準キーを解釈する（すべて省略可能で、欠損時は FMG の生成器または既定値で補う）。

#### 共通・メタデータ

- **ルート任意メタデータ**（`FeatureCollection.fmgScenario`、拡張プロパティ）：
  - `year?: number`（世界年 `worldContext.options.year` および `simulationContext.currentYear` に反映、例：`1337`）
  - `historicalPeriod?: HistoricalPeriod`（[`src/types/historicalPeriod.ts`](../../src/types/historicalPeriod.ts) の `HISTORICAL_PERIODS`、1337 年なら `"lateMedieval"`）
  - `targetRegionId?: string`（例：`"europe"`、`worldContext.options.earthRegion?.id` との一致確認・警告用）
  - `diplomacy?: GeoJsonDiplomacyEntry[]`（`{ a: string; b: string; relation: RelationKey }`。型 `RelationKey` は [`src/utils/diplomacyRelations.ts`](../../src/utils/diplomacyRelations.ts) に準拠し `"Ally" | "Friendly" | "Neutral" | "Suspicion" | "Enemy" | "Unknown" | "Rival" | "Vassal" | "Suzerain"`。なお `a` が `b` の `"Vassal"` のとき逆向きは自動で `"Suzerain"` を、逆に `a` が `b` の `"Suzerain"` のとき逆向きは自動で `"Vassal"` を設定する）
  - `chronicle?: GeoJsonChronicleWar[]`（Relations history に入れる戦争と出来事。§4.4）
  - `attribution?: string`（UI 確認画面への出典表示）
- **フィーチャ共通**：
  - `fmgLayer?: "state" | "province" | "burg" | "culture" | "religion" | "marker"`（未指定時はインポート時のファイル指定またはジオメトリ種別既定値）
  - `key?: string | number`（ファイル内での参照キー。未指定時は `id` または `name` にフォールバック）
  - `name?: string`
  - `priority?: number`（ポリゴン重複時の優先度。大きいほど優先）
  - `fromYear?: number` / `toYear?: number`（年フィルタ用。`FromYear` / `ToYear` もエイリアスとして認識）

#### 国家（`state`）

- `fullName?: string`、`formName?: string`（`"Kingdom"`, `"Duchy"`, `"Grand Duchy"` 等）
- `form?: "Monarchy" | "Republic" | "Theocracy" | "Union" | "Anarchy"`（`Provinces.generate()` の `this.forms[s.form!]` 等と互換な 5 値に正規化。自由文字列が来た場合は既定マッピング表で 5 値へ変換または `"Monarchy"` へフォールバックし、名称表現は `formName` に保持）
- `color?: string`（`#rrggbb`）、`type?: CultureType`（[`src/types/models.ts`](../../src/types/models.ts) の `CULTURE_TYPES`）
- `cultureKey?: string`、`religionKey?: string`（国家の主文化・国教の参照キー）
- `expansionism?: number`、`capitalName?: string` / `capitalKey?: string`（該当 `burg` を首都に紐付け）
- `lock?: boolean`（既定 `true` にできるオプションを持たせ、以後の不用意な上書きを防止）

#### 州（`province`）

- `stateKey?: string`（所属国家キー。未指定時は中心点または最頻所属国家を自動判定）
- `formName?: string`（`"Duchy"`, `"County"`, `"Margraviate"` 等）、`fullName?: string`、`color?: string`
- `capitalKey?: string` / `capitalName?: string`（州都 `Province.burg`）

#### 都市（`burg`）

- `stateKey?: string`（明示時は優先、未指定時は配置セルの `cells.state` を採用）
- `provinceKey?: string`、`cultureKey?: string`
- `capital?: boolean`（`true` なら所属 `state` の首都 `State.capital` に設定）
- `population?: number`（実人口〔人単位〕として入力し、§6.3 の換算式で `Burg.population` へ変換。`fmgPopulation` が明示されていれば内部値を直接使用）
- `port?: boolean`（`true` なら沿岸セルへのスナップを優先し、§5.4・§6.2 の規則に従い `Burg.port` に水体 `featureId`〔数値〕、必要に応じて `Burg.seaPort` / `Burg.riverPort` を設定）
- `walls?: boolean`、`citadel?: boolean`、`temple?: boolean`、`plaza?: boolean`、`shanty?: boolean`（格納時は `models.ts` に合わせて `Number(...)` で `0 | 1` へ変換）
- `type?: CultureType`、`group?: string`

#### 文化（`culture`）・宗教（`religion`）・マーカー（`marker`）

| レイヤー | 主なプロパティ | 格納先・補完規則 |
| :--- | :--- | :--- |
| `culture` | `key`, `name`, `code?`, `color?`, `type?`（`CultureType`）, `base?`（`nameBase` ID）, `shield?`, `origins?`, `expansionism?` | `pack.cultures`・`pack.cells.culture`（`[0]` は Wildlands 維持）。未指定属性は既存 `Cultures` 既定値で補完 |
| `religion` | `key`, `name`, `code?`, `type?`（`"Folk" | "Organized" | "Cult" | "Heresy"`）, `form?`, `color?`, `deity?`, `expansion?`, `expansionism?` | `pack.religions`・`pack.cells.religion`（`[0]` は No religion 維持）。`burgFeatures.ts` の `isChristianBurg()` 等の宗教判定と整合させる |
| `marker` | `key`, `name`, `type?`（例：`"battlefields"`）, `icon?`（絵文字等）, `legend?` / `notes?`（`worldContext.notes` 本文）, `dx?`, `dy?`, `px?`, `pin?`, `lock?` | `pack.markers`（[`src/types/models.ts`](../../src/types/models.ts) `Marker` 準拠）。最寄りセルへ配置し `notes` へ `marker{i}` として追記 |

### 4.3 外部 GeoJSON マッピング（ノーコード前処理対応）

Cliopatria（`Name`, `FromYear`, `ToYear`, `Wikipedia`, `Type` 等）や Wikidata GeoJSON（`label`, `pop` 等）をユーザーが手直しせずそのままテスト・試用できるよう、インポート設定 `GeoJsonImportMapping` を持たせる。

- `targetYear?: number`：指定時、`fromYear <= targetYear <= toYear` を満たすフィーチャのみ抽出（年属性が無いフィーチャは通過）。
- `propertyAliases`：`nameField`（例：`["name", "Name", "NAME", "label"]`）、`fromYearField`、`toYearField`、`populationField`、`stateKeyField` の候補配列。
- `typeFilter?: { field: string; values: string[] }`：属性値で地物を絞る。Cliopatria の既定は `Type` が `POLITY` のものだけ。`POLITY` と `RELATION` を混ぜて国にすると、重なりの優先順（§5.2）が意図しない側を選びうる。
- `mergeByName?: boolean`：同一 `name` を持つ複数ポリゴン（同一年代・複数レコードに分かれた飛び地）を同一 `State` ID に統合するオプション。

### 4.4 外交年代記（Relations history）の取り込み

`GeoJsonChronicleWar` は戦争または局面の 1 まとまりで、`{ key, name, events[], startYear, endYear?, attackerKey, defenderKey }` を持つ。`events[]` の各要素は `{ key, year, month?, day?, kind, fromKey, toKey, fromBurgKey?, toBurgKey?, transitType?, relationAfter?, text }` とする。適用時に `[name, ChronicleEvent, …]` へ変換し、`pack.states[0].diplomacy` に入れる。

| 項目 | 規則 |
| :--- | :--- |
| 年 | 入力は西暦の `year`。`yearsAgo = simulationContext.currentYear - year` に変換する。ダイアログは現在の年から `yearsAgo` を引いて表示し、時間を進めると `timeEngine.ts` が `yearsAgo` を足すので、表示される年は変わらない |
| 月日 | `ChronicleEvent` は年しか持たない。`month`・`day` は過去と未来の判定と並び順に使い、画面に出す月日は `text` の頭に付ける |
| 未来の出来事 | 日付が現在の日より後のものは年代記に入れず、予定として保存する（§4.5）。件数を確認画面に出す。年代記へ先に入れてはならない。負の `yearsAgo` は画面には正しく出るが、国境の緊張度（`computeBorderHeat()`）が「今年の戦い」として数え、`getChronicleContestedBurgs()` も争奪済みの町とみなす |
| 並び | 生成器は新しい戦争を上に置く。局面（1337〜1360 年、1369〜1389 年、1415〜1453 年）ごとに 1 まとまりとし、新しい局面を上、まとまりの中は古い順にする |
| `action` | 地図の矢印は、`declared a war`・`declared a holy war`・`declared a trade war`・`launched a` で始まるものと、`joined the war on attackers side`・`joined the war on defenders side` にだけ引かれる。`kind` から決まった英語の文字列へ変換し、会戦・包囲は `launched a …` で始める。条約・休戦・戴冠には矢印を引かない |
| 緊張度 | `ACTION_WEIGHTS` に無い `action` は重み 1 の戦いとして数えられる。条約・休戦・戴冠の `action` を重み 0 で `diplomacyHeat.ts` に足す |
| 国と都市 | `fromKey`・`toKey` を国に解決できない出来事は取り込まず警告する。`toBurg` があると行に移動のアイコンが出る。会戦地に町が無い時は最寄りの町を使い、`text` に会戦地の名を書く |
| 経路 | `routeCells` は空にする。`getWarRouteCoordinates()` が表示時に探す。海を渡る遠征は `transitType: "naval_expedition"` とする。海路が見つからない時は矢印が出ない |
| 文の言語 | `rawText` は 1 つの文字列で、表示言語を変えても訳されない。取り込む時の表示言語で `text` の日本語か英語を選ぶ |

**戦争の記録（`State.campaigns`）**：年代記とは別の配列で、次に影響する。局面ごとに 1 件を、主な当事国の双方に入れる。会戦ごとには入れない。

- 為政者の好感度は 2 国間の戦争 1 件につき 20 下がる（`characterLifecycle.ts`）。出来事ごとに 1 件を入れると、20 件で 400 下がってしまう。
- 終わりの年が無いか新しい戦争は、国境の脅威を強める（`frontierAnalysis.ts` の `getThreatWeight()`）。
- 古戦場の注記と連隊の由来に戦争名が使われる。`campaigns` が未定義の国には、古戦場の生成時に架空の戦争が作られるので、戦争の無い国には空の配列を入れる。

詳細ボタン（`WarDetails`）は初回では出さない。`WarParticipant.forces` が兵数を必須とし、カタログの方針は史料に無い数を作らないためである。

**年表だけの取り込み**：ポリゴンが無いファイルでも `chronicle` を適用できるようにする。その時は `fromKey`・`toKey`・都市のキーを、今の地図の国名・都市名と照合する。国名を手で付けた地図でも年表を試せる。

名前が合わない時は、`options.earthRegion` を持つ地図に限り、座標で探す。国は首都の場所を領土に持つ国、町は緯度で 1 度（約 110 km）以内の最も近い町とする。1 つの国を 2 つのキーには当てない（英仏が同じ国になると、その間の出来事が全て失われるため）。国の対応はダイアログで選び直せる。過去の出来事の取り込みでは、`relationAfter` による関係の変更はしない。

**既存の年代記**：`replace` モードでは国の番号が変わり、古い出来事が別の国を指すので、`pack.states[0].diplomacy` を空にしてから入れる。`merge` モードと年表だけの取り込みでは既存の年代記を残し、同じ `key` の戦争だけを置き換える。

### 4.5 予定の出来事（1337 年から時間を進める使い方）

取り込んだ時点より後の出来事を、史実と同じ年月日に年代記へ加える（2027-01-02 実装。`src/generators/scheduledChronicle.ts`）。

| 項目 | 規則 |
| :--- | :--- |
| 保存 | `SimulationContext` に任意の項目 `scheduledChronicle` を足し、まだ起きていない出来事を日付順に持つ。国と町は取り込み時に番号へ直す。`.fmg` に保存し、`worldArchive.ts` の検証と `dataFieldOwnership.ts` に加える。項目が無い古い保存は「予定なし」と読む |
| 実行 | `SimulationSystem` を 1 つ登録し、予定がある時だけ動かす（動いたシステムは乱数の記録を地図に残すため、予定の無い地図は以前と 1 ビットも変わらないようにする）（`id: "scheduled-chronicle.tick"`、`phase: "politics"`、`writes: ["map.politics", "simulation.states"]`、`cadence: { every: 1 }`）。先頭の日付だけを見るので、予定が無い日は何もしない |
| 判定 | 「日付が今日と同じ」ではなく「今日以前」を全て起こす。歴史モードは 1 か月単位で進むことがあり、等号では飛ばしてしまう。月をまたぐ歩幅では年代記に入るのが数日遅れるが、書かれる年月日は史実の日のままにする |
| `yearsAgo` | 現在の年 − 出来事の年。`timeEngine.ts` の年送りは全システムより先に済むので、起きた日に 0 から始まる |
| 日付が月までのもの | その月の 1 日に起こす |
| 暦 | 史料のユリウス暦の月日を、換算せずゲームの月日とみなす |
| 二重の実行 | 起こした出来事は予定から除く。同じ取り込みの中で `ChronicleEvent.id` を出来事の `key` から作り、既にあれば加えない |
| 巻き戻し | 1 日ごとの処理の巻き戻し（`DaySnapshot`）と文書の控えの両方に、`scheduledChronicle` が含まれることを確かめる |
| 国や町の変化 | 当事国が滅びていれば、その出来事は起こさず予定から除く。町が無くなっていれば `toBurg` を付けずに入れる。国の統合では、統合した国が予定を引き継ぐ（`mergeStates()`）。Tools で国や町を作り直した時は、`SettlementIdMap` の `territory`（元の首都の場所を今持つ国、最寄りの町）へ付け替える。両方が同じ国になった出来事は起こさない |
| 年の手動変更 | 年を先へ飛ばすと、飛ばした分は次の 1 日でまとめて起こる。年を戻しても、起きた出来事は取り消さない |

**出来事が世界に与える影響**：年代記への記録と、`relationAfter` による 2 国の関係の変更までとする。開戦で `Enemy`、休戦と条約で `Neutral` になる。会戦の勝敗、死傷者、領土は変えない。

- 兵の損失や領土の移動まで史実に合わせると、シミュレーションの結果（その時点の兵力、既に失った町）と食い違うためである。
- Nobility の戦争の自動進行（`conflictAutonomy`）は、史実に無い戦いも起こす。年表だけを見たい時は、自動進行を止めるよう確認画面で案内する。
- 国の関係が `Vassal`・`Suzerain` の時に `relationAfter` を当てると、主従が切れる。史実でも開戦は封土の没収だったので、そのまま適用する。
- 戦争の記録（`State.campaigns`）は、局面の最初の出来事が起きた日に加え、局面の最後の出来事で終わりの年を書く（最後の出来事が、国の滅亡で除かれた時も書く）。先に入れると、起きる前から好感度と国境の脅威に効く。

---

## 5. 座標投影・セル割当・スナップアルゴリズム

### 5.1 座標投影モード（`GeoJsonCoordinateMode`）

インポーターは GeoJSON の `[lon, lat]`（`EPSG:4326`、度数法）を FMG マップ座標 `[x, y]`（`0 <= x <= graphWidth`, `0 <= y <= graphHeight`）へ変換する際、次の 3 モードを選択可能にする。

1. **`earth-region`（実在地形テンプレート精密一致・推奨既定）**
   - 適用条件：`worldContext.options.earthRegion`（`EarthRegionGeoref`）が存在する。`Islet` スコープでは `undefined` になる。`Province` スコープでは、領域全体の範囲が縮小した地図の大きさで入る（`heightmap-generator.ts` の `generate()`）。
   - **窓を動かした地図でもこのモードを使う**：World Configurator は `worldContext.mapCoordinates` だけを変え、地形は元の領域の形のまま残る。国境と都市は地形に合わせるものなので、`mapCoordinates` に切り替えると海岸線からずれる。R2 までの「移動を検知したら `map-coordinates` へ切り替える」は誤りだった（R3-3）。
   - **窓の判定は警告に使う**：既存の `getShownEarthRegion()`（[`src/generators/earthRegionWindow.ts`](../../src/generators/earthRegionWindow.ts)、許容 `0.25°`）が `undefined` を返す時は、「気候の緯度が実際の場所と違う」と確認画面に出す。`computeMapCoordinates()` で作り直す独自の判定は書かない。
   - **地形を手で変えた地図**：高さの編集で海岸線が元の地形と違う時は、ドライランの未割当セルとスナップ距離に表れる。既存の `georefConsistency()` による照合は必要になってから足す。
   - **変換式**：[`src/utils/localTerrainGeoref.ts`](../../src/utils/localTerrainGeoref.ts) の `georefLonLatToMap(earthRegion, lon, lat, graphWidth, graphHeight)`（`west, east, south, north` を直読みする線形写像）を使用する。これにより、`calculateMapCoordinates()` の `rn(..., 1)` 丸めによる最大 0.05° のズレを避け、`europe.bin` 生成時（`lonLatToMapPoint`）と **サブピクセル単位で完全一致** する。
2. **`map-coordinates`（任意配置・保存地図対称）**
   - 変換式：`worldContext.mapCoordinates` の `lonW, lonT, latN, latT` を直接用いて次式で変換する（`getEarthCoordinatesAtMapPoint()` や `saveGeoJsonCells()` と完全な逆変換）。
     $$x = \frac{\mathrm{lon} - \mathrm{lonW}}{\mathrm{lonT}} \cdot \mathrm{graphWidth}, \qquad y = \frac{\mathrm{latN} - \mathrm{lat}}{\mathrm{latT}} \cdot \mathrm{graphHeight}$$
   - `options.earthRegion` が無く、`mapCoordinates` を持つ `.fmg` / `.map` の地図で使う。この座標は架空の地形に付けた値なので、実在の海岸線とは合わない。FMG から書き出した GeoJSON を同じ地図へ戻す用途が主になる。
3. **`fit-bounds`（架空地図向けフィット）**
   - GeoJSON 全体の `[minLon, minLat, maxLon, maxLat]` を算出し、中緯度補正 `cos(midLat)` を考慮したアスペクト比維持（`earthRegionAspect` 準拠）で地図全体または陸地セルのバウンディングボックスへ内接マッピングする。

> **範囲外・辺境国家の扱い**：対象座標が `[0..graphWidth, 0..graphHeight]` を大きく外れるフィーチャはスキップまたは境界外クリップする。`EUROPE_REGION` の端で一部だけ掛かる辺境国家（北東欧・ステップ・マムルーク朝等）の断片化を防ぐため、最小セル数閾値 `minStateCells`（既定値 `1`、UI で調整可能）未満の極小国家をスキップ・統合するオプションを設ける。

### 5.2 ポリゴン → セル割当（Point-in-Polygon と重複解決）

1. **対象セル**：陸地セル（`pack.cells.h[i] >= HeightThreshold.WATER_MAX_HEIGHT`、すなわち `h >= 20`）のみを割り当て対象とする。海セル（`h < 20`）は常に `state = 0`, `province = 0` とする。
2. **前処理（空間索引と穴あき・`MultiPolygon` 面積計算）**：
   - 全ポリゴン頂点をマップ座標 `[x, y]` へ事前投影し、各リングの向き（自己交差があっても偶奇則 Ray Casting が安定動作するよう判定し、面積は靴紐公式の絶対値で算出）および AABB `[minX, minY, maxX, maxY]` を計算する。
   - 穴（hole：`Polygon.coordinates[1..]`）は「外輪（ring 0）に含まれ、かついずれの内輪（ring >= 1）にも含まれない」場合のみ内包とみなす。
   - **面積計算の確定仕様**：各 `Polygon` パートの実面積は $\mathrm{netArea} = |\mathrm{area}(\mathrm{ring}_0)| - \sum_{k \ge 1} |\mathrm{area}(\mathrm{ring}_k)|$ とする。`MultiPolygon` は **飛び地（例：本国とは別の小飛び地・沿岸拠点）を独立パートへ分解し、個別パートの `netArea` で比較**する（これにより、広大な本国を持つ国の小さな飛び地が大国の領内に埋もれるのを防ぐ）。
3. **重複ポリゴンの優先順位**：
   - パートを次の優先順でソートし、最初に内包判定が真となったフィーチャを採用する：
     1. 明示的 `priority` 降順（未指定は `0`）
     2. 個別パートの正味面積 `netArea` 昇順（小国・飛び地を大国より優先）
     3. 入力順
4. **州と国家の厳格不変条件**：
   - FMG は **`cells.state[i] === pack.provinces[cells.province[i]].state`** を前提とする。これを検査するのはセル割当のコマンド（[`src/runtime/worldCommands/cellAssignment.ts`](../../src/runtime/worldCommands/cellAssignment.ts) の `assignCells()`）だけで、保存の検証 `assertValidWorldDocument()` は番号の範囲しか見ない。インポーターは自分で検査し、テストでも確かめる。
   - そのため、州ポリゴン割当時は当該州の `stateKey` に対応する `stateId` と **`cells.state[i]` が一致するセルのみ** へ割り当て、他国家セルへの越境を禁止する。
5. **多角形外の表現**：どのポリゴンにも属さない陸地セルは `0`（Neutrals / Unclaimed）とする。既存国家を残す `merge` モードと、既存国家を置換する `replace` モード（既定）を提供する。

### 5.3 海岸線ズレによる未割当沿岸セル・小島の救済

Natural Earth 10m 由来の `EUROPE_REGION` 海岸線と歴史 GeoJSON の海岸線には数 km〜十数 km のズレが生じる。これにより、イベリア半島先端やブルターニュ半島・地中海諸島の陸地セルが「ポリゴン外（中立）」として虫食いになる問題が起きる。

対策として `unassignedMode` オプションを設ける：

- **`"nearest-within-km"`（推奨既定、`maxCoastFillKm = 50`）**：
  1. **同一陸塊 BFS 補間**：全陸地セルに対してポリゴン判定を終えた後、未割当（`0`）だが隣接セル（`pack.cells.c[i]`）に割当済みセルがあるセルをキューに入れ、**同一陸塊（`pack.cells.f[neighbor] === pack.cells.f[cell]`）かつ陸地セル（`h >= 20`）のみ** を辿る多始点 BFS で最寄りの割り当て済み国家を伝播させ、`maxCoastFillKm`（`worldContext.distanceScale` で距離換算）を超えた時点で打ち切る。これにより、ドーバー海峡など海を跨いだ誤伝播や内陸空白地帯の過剰塗潰しを防ぎつつ、沿岸の虫食いだけを埋める。
  2. **未割当小島の救済（`fillIsolatedIslands`、既定 `true`、上限 `maxIslandFillKm = 30`）**：同一陸塊 BFS だけでは、1 セルもポリゴンと交差しなかった小島（チャンネル諸島・バレアレス諸島・エーゲ海小島等）が島ごと `0` のまま残る。島全体のセル数が閾値以下かつ島内に 1 つも割当セルがない `featureId` については、島の重心または各セルから `maxIslandFillKm` 以内で最も近いポリゴン（または最寄りの割当済み陸地セル）を探索して割り当てる。
- **`"neutral"`**：補間せず未割当のままにする（厳密なポリゴン境界確認用）。

### 5.4 ポイント → 都市（`pack.burgs`）配置と衝突解決

> **純粋探索の注意**：[`src/services/worldCellLookup.ts`](../../src/services/worldCellLookup.ts) の `findCell(x, y, radius)` は第 3 引数が半径であり内部でグローバルの `worldContext.pack` を参照する。また `pack.cells.q` は `Quadtree<[number, number, number]>` であり `reGraph()`（[`src/generators/pack-generator.ts`](../../src/generators/pack-generator.ts)）では未初期化の場合がある。そのため純粋計算モジュール `src/generators/geoJsonAssign.ts` では、引数で受け取った `pack` に対して **`getPackQuadtree(pack.cells.p)` と `findAllCellsInRadius(x, y, radius, pack)`（[`src/utils/graphUtils.ts`](../../src/utils/graphUtils.ts)）** を使用する。

1. **座標投影と初期セル検索**：都市の `[lon, lat]` をマップ座標 `(x, y)` へ変換し、`quadtree.find(x, y)` で最寄りセルを取得する。
2. **海セル・沿岸港湾へのスナップ**：
   - 最寄りセルが海セル（`h < 20`）、または `port: true` が指定された都市が内陸セル（海洋・航行可能湖に面していないセル）へ落ちた場合、設定半径 `maxBurgSnapKm`（既定 `50 km`）以内の陸地セル候補を `findAllCellsInRadius()` で探索する。
   - `port: true` または元座標が海上だった都市では、単なる `pack.cells.t[c] === 1`（[`src/generators/features.ts`](../../src/generators/features.ts) により内陸湖岸にも付与される）ではなく、**`cells.haven[c] > 0` かつ `pack.features[cells.f[cells.haven[c]]]?.type === "ocean"`**（または `lakeCanHostPorts` を満たす湖）の海洋沿岸セルを最優先に選択する（内陸の湖岸への誤スナップを防止）。
   - 半径内に条件を満たす陸地セルが無ければ、その都市はスキップして警告ログ（理由：`off-land`）へ記録する。
3. **1 セル 1 都市の衝突解消**：
   - FMG の `pack.cells.burg` はセルあたり 1 つの `burgId` しか持てない。既に他の都市が占有しているセルへ落ちた場合、元座標からの距離順で近傍の空き陸地セル（同一 `state` を優先）へシフトする。近傍に空きが無ければスキップして警告（理由：`cell-occupied`）とする。
4. **首都・`State.center`・`merge` 衝突の整合保証**：
   - 国家 `S` に複数の `capital: true` が指定された場合は最初の 1 件（または `priority` / 人口最大）を採用し、残りは通常都市として警告を記録する。
   - 首都に指定された都市 `B` が海岸線ズレやスナップで別国家・中立セルに落ちた場合、`(1) まず国家 S に属する最寄り陸地セルへ優先スナップ`、`(2) それでも別セルならそのセルの cells.state[B.cell] を S.i に補正` し、`S.capital === B.i`、`S.center === B.cell`、`B.capital === 1`、`B.state === S.i` の不変条件を満たす。
   - 都市を持たない国家の `S.center` は、所属セルのうちポリゴン重心に最も近いセル（または最初の割当セル）を設定する。
   - `merge` モード時に既存国家の首都セルが新規領域へ上書きされた場合は、既存首都セルを保護する（上書きをスキップ）か、既存国家内の最寄り有効都市・中心セルへ再選定して首都喪失を防ぐ。
5. **領土 0 セル国家の扱い**：
   - ポリゴンが狭すぎて 1 セルも内包されなかった小国家については、`ensureCapitalCell` オプション（既定 `true`）が有効かつ首都・代表点が存在する場合、その 1 セルを割り当てて消滅を防ぐ。都市も座標も無い場合、および §5.1 の `minStateCells` 未満の断片国家はスキップして警告（理由：`no-cells` / `below-min-cells`）とする。

---

## 6. FMG データモデル・生成パイプライン・拡張との統合

### 6.1 `PackedGraph` の不変条件

FMG のコア配列は **インデックス `0` を予約値** とする契約を持つ。インポーターはこの契約を厳守する。

- `pack.states[0]`：`{ i: 0, name: "Neutrals", diplomacy: [] }`（`states[0].diplomacy` は外交年代記 `ChronicleEvent` 配列を格納する特殊な役割がある。[`src/generators/states-generator.ts`](../../src/generators/states-generator.ts) の `generateDiplomacy()`）
- `pack.provinces[0]`：`0 as unknown as Province`（未所属セルの `cells.province[i] === 0` に対応。[`src/generators/provinces-generator.ts`](../../src/generators/provinces-generator.ts) の `generate()`）
- `pack.burgs[0]`：`0 as unknown as Burg`（[`src/runtime/worldArchive.ts`](../../src/runtime/worldArchive.ts) の `assertEntityTableArray()` 準拠）
- `pack.cultures[0]`：Wildlands（`culture 0`）
- `pack.religions[0]`：No religion（`religion 0`）

また、`replace` モード時は `removed` フラグの残骸を残さずクリーンな配列へ再採番する（`lock` 付き既存エンティティを保持する場合は [`src/controllers/tools.ts`](../../src/controllers/tools.ts) の `recreateStates()` と同様の ID 再配置ルールを適用する）。

### 6.2 再計算パイプライン（既存生成器との整合）

既存生成器（`StatesModule`, `ProvinceModule`, `BurgModule`）には `private` メソッドや全項目上書き・全リセットの副作用があるため、設計上それぞれの挙動に合わせて呼び出し方法と独自補完の境界を厳密に定める。

| 順序 | 処理 | GeoJSON インポート時の具体的仕様と副作用対策 |
| :--- | :--- | :--- |
| 1 | 年次・時代・文化・宗教の同期 | メタデータ `year` / `historicalPeriod` があれば **`worldContext.options.year`・`worldContext.options.historicalPeriod`・`simulationContext.currentYear`** の 3 者を同期する（年は `syncSimulationClockFromOptions()` を使う）。ただし技術の開始状態や時代ごとの生成結果は作り直されないので、**生成する前に時代 `lateMedieval` と開始年を設定しておく**のを正式な手順とし、違う時は警告する。文化・宗教レイヤーまたは国家既定マッピングがあれば先に `pack.cultures` / `pack.religions` を反映する |
| 2 | `States` / `Burgs` 基本構築と色・政体・外交 | GeoJSON ポリゴン・ポイント割当結果を書き込み、国ごとに必須フィールド（`security: 50`, `sanitation: 50`, `medicalCare: 50`, `expansionism`, `culture`, `form` 等）および都市の初期フィールド（`Burgs.add()` と同様の `security: 50`, `sanitation: 50`, `medicalCare: 50`, `foundedSource: "observed"`, `foundedYear: simulationContext.currentYear`, `type`、施設 `Number(...)`、暫定 `population`）を設定する。<br>**色・政体**：`Provinces.generate()` 実行前に `s.form`・`s.color` を確定させておく必要があるためここで構築する。`States.assignColors()`（`states-generator.ts`）は `!s.lock` 全国を上書きし `getMixedColor()` も走らせるため色指定国を一時 `lock` するか独自配色で未指定国のみ補う。`States.defineStateForms(state, list)`（同）は `s.form`, `s.formName`, `s.fullName`（条件により `s.name` まで）を全上書きするため欠損フィールド専用の補完ヘルパーを用意する。<br>**`generateDiplomacy()` は使用禁止**：`States.generateDiplomacy()`（同）は `states[0].diplomacy = []` と全国家配列を `"x"` でリセットするため使用せず、インポーター側で長さ `pack.states.length` の配列を初期化して `[0] = "x"`, `[s.i] = "x"`, `removed` スロット `"x"`, 指定ペアに対称 `RelationKey`（`Vassal`↔`Suzerain` 対含む）、残り有効ペアを `"Neutral"` で埋める。`states[0].diplomacy` には国同士の関係ではなく年代記（§4.4）を、国と都市の番号が決まった後に入れる |
| 3 | ネットワーク整理・`Routes.generate` | **`replace` モード時は旧参照による破損（`worldArchive.ts` の `assertHarbourReferences` 等）を防ぐため、まず旧街道（`pack.routes`）・軍連隊（`state.military`）・港湾（`pack.harbours`）をクリアする**。次の `BurgModule.specifyImported()` 内の `definePopulation()` / `defineFeatures()` が `Routes.getConnectivityRate` / `Routes.isCrossroad` / `Routes.hasRoad` を参照するため、街道再生成オプションがオンの場合は **`Burgs` 仕様確定より前（`generationSteps.ts` の `GENERATION_STEPS` と同順）** に `Routes.generate()` を実行する |
| 4 | `BurgModule.specifyImported()` と水際更新 | `definePopulation()`（`burgs/burgPopulation.ts`）、`defineEmblem()`（`burgs/burgEmblem.ts`）、`defineFeatures()`（`burgs/burgFeatures.ts`）は、分割で `export` された関数になった。一方、まとめ役の `specifyBurgs()`（`burgs/specifyBurgs.ts`）は `burg.lock` の町の人口・紋章・施設を飛ばす。そのため `src/generators/burgs/specifyImportedBurgs.ts` に `specifyImportedBurgs(world, state, lockedFieldsByBurg)` を新設し、`BurgModule.specifyImported()` は既存の `specify()` と同じ形でそれを呼ぶだけにする。この関数は明示済み属性（人口・施設・紋章等）を保護しつつ未指定項目・`demographics`・`group` だけを補完する。領域に人口表がある時の補正（`fitTownsToRegionPeople()`）は通さない。あわせて `port` に沿岸または可航河川の水体 `featureId`（数値、`0` は非港）を設定し、最後に `updateAllBurgWaterAccess(pack)`（[`src/services/burgWaterAccess.ts`](../../src/services/burgWaterAccess.ts)）を実行する |
| 5 | `States.getPoles` / `findNeighbors` / `collectStatistics` | 必須実行（`pole`, `neighbors`, `cells`, `area`, `burgs`, `rural`, `urban` を整備）。後続の `Provinces` および `Military.generate()` が前提とする `s.area` / `s.neighbors` をここで確定する |
| 6 | `pack.cells.province` / `pack.provinces` 構築 | **`province` レイヤーあり時**：§5.2 の `cells.state[i] === province.state` 制約付きでセルへ割り当てた後、`Provinces.collectStatistics()` だけでは埋まらない **`State.provinces` 配列および `Province` 必須フィールド（`center`, `formName`, `fullName`, `color`, `coa`, `security: 50`, `sanitation: 50`, `medicalCare: 50`）** を独自構築し、`Provinces.collectStatistics()` と `Provinces.getPoles()` を実行する。<br>**`province` レイヤー無し時**：自動生成オプション時は `Provinces.generate()`（`s.form` / `s.color` / `burg.population` / `burg.coa` が揃ったこの段で実行。ただし `stateBurgs.length < 2` の小国は州なしになる仕様）＋ `Provinces.getPoles()`、空維持時は `pack.provinces = [0 as unknown as Province]`, `cells.province.fill(0)`, 全 `state.provinces = []` へ明示リセットする |
| 7 | `assignWildLandTags(pack.cells)` | 必須実行（`cells.state === 0` の未領有地分類を更新） |
| 8 | 軍事・宗主連携（任意） | オプションオン時：`Military.generate()` + `establishVassalage()` を実行する |

### 6.3 都市人口・農村人口・`populationRate` の整合

[`src/generators/burgs/burgPreview.ts`](../../src/generators/burgs/burgPreview.ts) の `getBurgPreview()` 等のとおり、FMG 内部の `Burg.population` と画面上の実人口（人）の間には次の関係がある：

$$\text{実人口（人）} = \text{Burg.population} \times \text{worldContext.populationRate} \times \text{worldContext.urbanization}$$

- GeoJSON の `properties.population` は汎用データ（Wikidata 等）との互換のため **実人数（人）** として定義する。
- インポート時は `burg.population = rn(realPopulation / (worldContext.populationRate * worldContext.urbanization), 3)` へ逆算して格納する（分母が 0 以下にならないよう安全ガードを入れる）。往復エクスポート用途向けに `properties.fmgPopulation` も任意対応する。
- **人口動態コホート（`burg.demographics`）**：実人口から `burg.population` を直接設定する場合、そのままでは `applyDemographics(burg)` により `capacity`・`effectiveCapacity`・`seedCapacity` がすべて初期人口と同値に張り付くため、中世都市の自然余地として既定係数または属性指定で `capacity` を設定する仕様を §6.2 順 4 に組み込む。
- **農村人口（`pack.cells.pop`）**：既存の [`redistributeRuralPopulationInScope()`](../../src/generators/population-generator.ts)は総人口を維持してセル間配分を混ぜ直す関数であり総人口スケーリング機能を持たない（かつ `worldContext.pack` を直接参照する）。そのため初回（§9.5 案 A）は既存 `cells.pop` を維持し、将来案 B（国・州単位の総農村人口スケーリング）を実装する際は `cells.pop` および `cells.children`, `maleAdults`, `femaleAdults`, `elders` を一括比例スケーリングする純粋関数を新設する。

### 6.4 適用タイミング・整合再構築・描画更新

- **モード A：生成済み地図への適用（主経路）**
  - **書き込み境界（`lint:world-writers`）**：`src/controllers/` や `src/io/` から直接 `worldContext.pack` へ代入せず、[`src/runtime/worldRuntime.ts`](../../src/runtime/worldRuntime.ts) に新規の型付きドメインコマンド `ImportGeoJsonCommand`（`type: "world.importGeoJson"`）を追加して実行する。分割後の置き場所は、型が `src/runtime/worldCommands/geoJsonImport.ts`、型の一覧への追加が `worldCommand.ts`、実行が `legacyWorldRuntime.ts`、公開の入口が `worldRuntime.ts` である。生成器を呼ぶ処理は `registerHeightmapFinalizeHandler()` と同じ登録式にし、runtime から生成器を直接 import しない。
  - **実在 `DataTopic` によるコミット通知**：[`src/runtime/worldTopics.ts`](../../src/runtime/worldTopics.ts) の `DataTopic` に存在するトピックのみを使用し、`["map.identity", "map.politics", "map.settlements", "map.networks", "map.annotations", "simulation.states", "simulation.burgs", "simulation.military", "simulation.clock"]` を発行する（存在しない `"simulation.provinces"` / `"map.routes"` は使わない）。
  - **原子的ロールバック**：`LegacyWorldRuntime.execute()` は通常コマンドで自動ロールバックを行わないため、`LegacyWorldRuntime` の `world.importGeoJson` の分岐で `this.captureRollbackDocument()` を取り、例外時に `this.restoreRollbackDocument()` で戻す。`worldCommands/` の関数が受け取る `CommandTarget` にはこの 2 つが無いので、`applyEditCommand()` には載せない。
    **経済はこれだけでは戻らない**：Economy はコマンドの前に来る `SETTLEMENTS_REBUILDING_EVENT` で自分を空にし、失敗しても `finally` で作り直す。そこで、(1) 失敗しうる検証と組み立ては `runSettlementsRebuild()` を呼ぶ前に済ませ、(2) 呼ぶ前にも外側で `worldRuntime.captureRollbackDocument()` を取り、失敗した時は `runSettlementsRebuild()` が終わった後にそれを戻して再描画する。
  - **参照整合と `.fmg` 保存互換（`assertValidWorldDocument`）**：[`src/runtime/worldArchive.ts`](../../src/runtime/worldArchive.ts) の `assertEntityTableReferences()` の検証を通すため、`replace` 時は削除・再採番された国家に追従しない **`pack.languageWorld.states`**、`worldContext.notes`（`state*` / `burg*` / `province*`）、外交年代記 `pack.states[0].diplomacy`（§4.4）、`simulationContext.frontier` 等の国家 ID 参照をクリーンアップまたは再生成する。
  - **シミュレーション状態バインドと時間進行済み地図（再入禁止の回避）**：`LegacyWorldRuntime.execute()`（[`src/runtime/legacyWorldRuntime.ts`](../../src/runtime/legacyWorldRuntime.ts)）は `this.committing === true` の間の同期ディスパッチ再入を禁止している。一方 [`src/simulation/settlementRebuild.ts`](../../src/simulation/settlementRebuild.ts) の `runSettlementsRebuild()` は `async` 関数であり、内部で発火する `SETTLEMENTS_REBUILDING_EVENT` と `SETTLEMENTS_REBUILT_EVENT` を受けた `Economy` 拡張（[`src/extensions/economy/registration/settlementRebuild.ts`](../../src/extensions/economy/registration/settlementRebuild.ts) の `listenToSettlementRebuilds()`）がリスナー内で `api.dispatchExtensionCommand()` を呼ぶため、**`world.importGeoJson` ハンドラ内部から `runSettlementsRebuild()` を呼ぶと必ず再入エラーでクラッシュする**。そのため [`src/controllers/tools.ts`](../../src/controllers/tools.ts) の `rebuildSettlements()` と同様に、**外側のコントローラ／Node 非同期オーケストレータから `await runSettlementsRebuild({ target, people, ships, pack: () => worldContext.pack, bind: () => bindExtensionStateSlices(worldContext, simulationContext), dispatch, rebuild: () => worldRuntime.dispatch({ type: "world.importGeoJson", ... }) })` を呼ぶ**構造にする。内側の `world.importGeoJson` ハンドラは同期的な `PackedGraph` 書換え・ロールバック保証・`bindSimulationBurgState()` / `bindSimulationStateState()` / `bindSimulationMilitaryState()`・旧 `simulation.*` 残骸の破棄と再初期化のみを完結させ、外側の `finally` で `bindExtensionStateSlices()` と `SETTLEMENTS_REBUILT_EVENT`（`records` / `economy` / `assets` 段階）および必要に応じた経済の初期化（`initializeEconomy`、[`docs/glossary.md`](../glossary.md)）の案内へ繋ぐ。
- **モード B：プリセット／新規地図生成フローとの連携（将来段階）**
  - `GENERATION_STEPS`（[`src/generators/generationSteps.ts`](../../src/generators/generationSteps.ts)）は `lint:sim-boundary` の監視下にあるため、`src/io/` を直接 import しない。将来組み込む場合は §7 の純粋計算層（`src/generators/`）のみを呼ぶ構成にする。
- **描画更新**：
  - `replace` や国家・都市の変更前に、[`src/controllers/tools.ts`](../../src/controllers/tools.ts) の `recreateStates()`・`regenerateSettlementPattern()` と同様に旧 `#stateLabel*`, `[id^=stateCOA]`, `[id^=burgCOA]`, `[id^=provinceCOA]`, `#emblems use` 等を除去する。
  - `viewContext.renderMode === "webglHybrid"` に対応するため、個別 SVG レンダラーだけでなく **`drawLayers()`**（[`src/controllers/layers.ts`](../../src/controllers/layers.ts)、内部で `DeckGlRenderer.render()` と `StateLabelsRenderer` / `BurgLabelsRenderer` 等のハイブリッド描画を実行）および必要に応じ `scheduleWebglUpdate()` を呼び出す。`toggleCultures()` / `toggleReligions()` は `activeCultures.length` / `activeReligions.length` が 0 の場合オンにならない点にも留意する。
  - 最後に `document.dispatchEvent(new CustomEvent("fmg:refresh-editors"))` を発火する。

---

## 7. モジュール構成とアーキテクチャ制約

[`scripts/architecture/layers.ts`](../../scripts/architecture/layers.ts) の 5 層（`app → ui → render → model → foundation`）、[`scripts/lint-sim-boundary.ts`](../../scripts/lint-sim-boundary.ts)、および [`scripts/lint-i18n.ts`](../../scripts/lint-i18n.ts) に従い、以下のモジュール分割を行う。

| 層 | 配置ファイル（予定） | 責務 | 境界・lint 上の制約 |
| :--- | :--- | :--- | :--- |
| `foundation` | `src/types/geoJsonImport.ts` | GeoJSON 入力型、マッピング設定型、ドライラン検証レポート型、結果サマリー型 | 外部・他層依存なし |
| `model`（純粋計算・`sim-boundary` 内） | `src/generators/geoJsonProjection.ts` | `EPSG:4326` ↔ `[x, y]` 変換（`earth-region` / `map-coordinates` / `fit-bounds`）、AABB・穴あき対応 Point-in-Polygon | DOM / `i18n` / `viewContext` / `src/io/` / 指数演算子 `**`（`pow()` を使用） / ブラウザグローバル検査（`window` 等）禁止 |
| `model`（純粋計算・`sim-boundary` 内） | `src/generators/geoJsonAssign.ts` | ポリゴン優先順位解決、同一陸塊 BFS 沿岸補間、小島救済、海セルからの都市スナップ、1 セル 1 都市退避、首都・`Province`・対称外交配列の純粋構築 | 既存生成器（`States` / `Routes` 等、`viewContext` 連鎖を持ちうるモジュール）を直接 import せず、`PackedGraph` を返す純粋データ構築に徹する |
| `model`（純粋計算、実装済み） | `src/generators/chronicleImport.ts` | `chronicle` を `ChronicleEvent` の配列と `Campaign` へ変換（年の換算、キーの解決、未来の出来事の除外） | 国・都市の番号の対応表を引数で受け取る |
| `model`（`generators`、実装済み） | `src/generators/scheduledChronicle.ts` | 予定の出来事を日付で取り出し、年代記・関係・戦争の記録に反映（§4.5） | 世界とシミュレーションの文脈を引数で受け取る。登録は `timeEngine.ts` の他のシステムと同じ場所で行う |
| `foundation` | `src/utils/diplomacyHeat.ts` | 条約・休戦・戴冠の `action` を重み 0 で追加 | 既存ファイルの拡張 |
| `model`（`generators`） | `src/generators/burgs/specifyImportedBurgs.ts`、`src/generators/burgs-generator.ts` | 明示値の保護と未指定項目の補完、`BurgModule.specifyImported()` の入口 | 役割ごとの分割に合わせ、処理は `burgs/` に置く |
| `model`（`io`） | `src/io/geoJsonImport.ts` | JSON パース、スキーマ検証・正規化、外部属性マッピング、年フィルタ、ドライラン生成 | `src/io/` のためコア生成ステップからは import 禁止。警告メッセージは構造化キー＋引数で返し、`lint:i18n` に適合させる |
| `model`（`runtime`） | `src/runtime/worldCommands/geoJsonImport.ts`、`src/runtime/legacyWorldRuntime.ts`、`src/runtime/worldRuntime.ts` | 型付きコマンド `world.importGeoJson` のディスパッチ、ロールバック保護、登録されたハンドラによる既存生成器の呼び出し、参照クリーンアップ、コア `simulation.*` 再バインド、トピック発行（拡張の再バインドと `runSettlementsRebuild()` は外側から呼ぶ） | `lint:world-writers` 準拠（allowlist 追加なし）、再入禁止遵守 |
| `ui` | `src/controllers/geoJsonImport.ts` | ファイル選択、ドライラン呼び出し、外側での `await runSettlementsRebuild(...)`＋`worldRuntime.dispatch` 実行、旧 SVG 要素掃除＋`drawLayers()` 描画更新、`fmg:refresh-editors` 発火 | `lint:i18n` 対象ディレクトリのため通知文言（`tip()` 等）はすべて `i18n.t()` を使用 |
| `ui` | `src/ui/dialogs/GeoJsonImportDialog.tsx` | GeoJSON 読込ダイアログ（ファイル選択、座標モード・マッピング・年フィルタ・補間・再生成オプション、ドライラン結果、適用） | `lint:i18n` 準拠（UI 文字列を `src/i18n/locales/` へ配置） |
| `encyclopedia` | `src/encyclopedia/content/features/data-sources.{ja,en}.md` | 歴史 GeoJSON / 都市座標データの出典・CC BY 4.0（加工内容明示含む）/ CC0 ライセンス表記 | — |

---

## 8. 実装フェーズとテスト・検証方針

### 8.1 段階計画（Phase G0〜G4）

- **Phase G0：型定義・投影・幾何コア**（済、2027-01-02）
  - 結果は国と都市を「入力の何番目か」で返す。FMG の番号を振るのは G2 で行う。外交の対称配列と `Province` の必須項目の組み立ても、番号が要るので G2 に移した。
  - 実装で決めた点：
    - 距離は `distanceScale` ではなく、座標変換の緯度幅から求める（`GeoJsonProjection.kmPerPixel`）。`distanceScale` は利用者が変えられ、単位も km とは限らない。
    - 沿岸の補間は、段数ではなく距離の近い順に広げる。
    - 小島の上限は 20 セル（`maxIslandCells`）。最も近いポリゴンの縁までの距離で決める。
    - 国を指定した都市は、首都でなくても同じ規則にする。50 km 以内に自国の空きセルがあればそこへ移し、無ければそのセルを自国にする（カレーのような飛び地を残すため）。
    - 港の指定があるのに 50 km 以内に海岸も大きな湖も無い都市は、港なしで置いて `no-shore` と報告する。
    - 首都も都市も無い極小の国は、最大のポリゴンの中心のセルを 1 つ取る。
    - `minStateCells` で除いた国の土地は、隣の国の補間に回す。
  - 計測：`europe.bin` の陸地、国 200（各 2,000 頂点）、都市 1,000 で、9,894 セルは 0.3 秒、32,384 セルは 1.1 秒。
  - `src/types/geoJsonImport.ts`、`src/generators/geoJsonProjection.ts`、`src/generators/geoJsonAssign.ts` を実装。
  - 単体テスト：
    - `earth-region` モードと `georefMapToLonLat()` / `mapPointToLonLat()` の往復一致
    - `map-coordinates` モードと `saveGeoJsonCells()` 出力（[`src/io/export.ts`](../../src/io/export.ts)）の往復一致
    - `fit-bounds` のアスペクト維持変換、穴あき `Polygon`、`MultiPolygon` 飛び地の個別パート正味面積優先、海峡を跨がない沿岸補間 BFS、小島救済、海セル・湖岸区別を含む都市スナップと 1 セル衝突退避。
- **Phase G1：GeoJSON パーサ・属性マッピング・ドライラン**（済、2027-01-02）
  - 読み込みは `src/io/geoJsonImport.ts`（国名と政体の読み取りは `geoJsonFeatureNames.ts`）、取り込む前の見込みは `src/generators/geoJsonPlan.ts` の `planGeoJsonImport()`。G2 はこの計画をそのまま適用する。
  - 使えない地物は除いて `issues` に理由を記録し、残りを読む。文化・宗教の領域は第 2 弾なので、`unsupported-layer` として除く（§9.1 の案 A）。
  - 実データで決めた点（Cliopatria の 1337 年、ヨーロッパの 107 件）：
    - `POLITY` の中にも `(Kingdom of France)` のような、構成国を足し合わせたレコードがある。`Type` の絞り込みだけでは国が二重になるので、`Components` が空でないものを除く（`skipComposites`）。
    - `MemberOf` が指す王国と同じ名前の国を宗主とし、`Vassal` の関係を作る（`memberOfAsVassal`）。1337 年はフランスに 12 国、イングランドに 1 国が付く。神聖ローマ帝国は代表の国が無いので作らない。シナリオの `diplomacy` が優先する。
    - `Kingdom of England` は、名前 `England`、`formName` `Kingdom`、`fullName` に分ける。
    - 年を持つデータに年の指定が無いと、全ての年代が重なる。`year-needed` と報告する。
    - ボルドーやロンドンは川港なので、航行できる川（`MIN_NAVIGABLE_FLUX` 以上）に面したセルは、港を指定しても海岸へ動かさない（`TownPlacement.riverPort`）。
  - 確認：`europe.bin` の陸地に 1337 年の 96 国と 42 都市が全て置けた（32,384 セルで 0.2 秒）。
  - データの注意：アキテーヌはイングランドではなくフランスの構成国として入っている。ブルゴーニュ公領は無く、ディジョンは `Kingdom of Arles` に入る。G4 のシナリオで補正する。全期間のファイルは展開後 177 MB あるので、年と範囲で切り出したファイルを使う。
  - `src/io/geoJsonImport.ts` を実装（混在／複数ファイル、年フィルタ、Cliopatria 等のプロパティエイリアス、外交配列パース、ドライランサマリー生成）。
  - 単体テスト：正常系・異常系（不正 JSON、不正ジオメトリ、範囲外座標、重複首都、0 セル国家、不正 `form` 正規化）。
- **Phase H：百年戦争の年表（最初に作る。G1 のうち年表に要る読み込みだけを含む）**
  - H0（済、2027-01-02）：出来事の一覧 `docs/data/hundred-years-war/`（§3.5）を出典付きで作る。
  - H1（済、2027-01-02）：過去の年表の取り込み。関係史のダイアログの「読み込む」から使う。読み込みは `src/io/chronicleImport.ts`、変換は `src/generators/chronicleImport.ts`、コマンド `chronicle.import` は `src/runtime/worldCommands/chronicle.ts`、画面は `src/controllers/chronicleImport.ts` と `src/ui/dialogs/ChronicleImportDialog.tsx`。出来事の `id` は `chronicle-<戦争の key>-<出来事の key>`、戦争の記録は `Campaign.chronicleKey` で見分け、取り込み直すと置き換える。
  - `src/generators/chronicleImport.ts` と、年表だけの取り込み（§4.4）を実装する。国の番号を変えないので、`runSettlementsRebuild()` も経済の作り直しも要らない。コマンドと最小の読み込みボタンを先に作り、G2・G3 で広げる。
  - 単体テスト：年の換算、未来の出来事の除外、解決できないキーの警告、`campaigns` が局面ごとに 1 件であること。
  - 画面の確認：`europe`、時代 `lateMedieval`、開始年 1454 年の地図で、48 件の行、矢印、保存の検証を確かめた。
  - H2（済、2027-01-02）：予定の出来事（§4.5）。単体テストは、史実の日に 1 回だけ起こること、1 か月単位で進めても飛ばさないこと、保存して読み直しても続くこと、滅びた国の出来事を除くこと。画面では 1337-05-23 から 1 日進め、没収の行と `Enemy` への変化を確かめた（`europe`、1337 年 1 月 1 日開始、町 353）。保存して開き直しても、残り 47 件の予定が続く。
- **Phase G2：`WorldRuntime` コマンドと適用パイプライン**（済、2027-01-02。`replace` だけ。`merge` は未実装）
  - 構成：適用の本体は `src/generators/geoJsonApply.ts`（都市は `geoJsonApplyTowns.ts`、国・関係・州は `geoJsonApplyStates.ts`）。コマンドの型と登録は `src/runtime/worldCommands/geoJsonImport.ts`。拡張の作り直しと巻き戻しを含む入口は `src/simulation/geoJsonImport.ts` の `importGeoJsonIntoWorld()` で、G3 の画面はこれを呼ぶ。
  - 実装で決めた点：
    - **既存の都市は既定で残す**（`existingTowns: "keep"`）。史実のファイルは国の数より都市が少ないことが多い（1337 年は 96 国に 42 都市）ため。同じセルにある都市は、番号と場所の歴史を残して史実の都市になる。`"remove"` を選ぶと、ファイルの都市だけを残す。
    - **都市の人口を取り込むと、集落の成長（`ruralUrbanMigration`、新しい地図での既定は `independent`）を `megacity` にする**（`enableTownMigration`、既定でオン。2027-01-02）。移住の無い地図では、史実の大都市が少しずつ減るため（[計測](../analytics/large-city-decline-1337-20270102.md)）。人口が 1 つも無いファイルでは変えない。変えるのはその地図の値だけで、次の地図の既定や固定（ロック）には触れない。Economy が無効なら効果は無い。
    - **全ての国に首都を置く**。ファイルの指定、自国で最大の都市、国の中心に新しく建てる都市、の順に選ぶ。
    - **古い国と都市の番号は再利用しない**。`removed` の記録として残し、新しい国には続きの番号を付ける。§6.1 の「残骸を残さない」から変えた。番号を詰めると、拡張が番号で持つ古い値が、同じ番号の新しい国や都市に付いてしまい、保存の検証にも失敗したため。
    - ファイルに州が無い土地は、既存の州生成で分ける。ファイルの州は一時的に `lock` して守る。
    - 国ごとの記録（技術、諜報、戦略目標、辺境、兵の名簿など）は初めからにする。技術は開始年の状態を入れ直す。
    - `cultureKey`・`religionKey` は、地図にある同じ名前の文化・宗教に当て、その国の土地に塗る。無い名前は報告する。
    - 人物は常に作り直す。生成した地図が持つ人物の候補の一覧（`extensions.characters.referenceGeneration`）も消す。中の国の番号が元の地図のもので、残すと、もう無い国の宮廷と州が名簿に戻り、保存の検証に失敗する。Tools の States・Settlement Pattern の作り直しは同じ一覧を消していない（国の番号を使い回すので検証は通るが、元の国の人物が同じ番号の別の国に付きうる）。この計画では直さない。
    - 控えは外側で 1 回だけ取る。適用の後に `assertValidWorldDocument()` で全体を検証し、失敗したら元へ戻す。
  - 確認：`europe`・1337 年の地図（最小の密度、拡張は全て有効）に Cliopatria の国境と 42 都市を適用した。89 国が置かれ、2 か月の進行、保存と読み直し、途中で失敗した時の復元で、首都・州・都市・セルの食い違いは 0 件だった。適用そのものは約 3 秒、経済の作り直しを含めると約 45 秒。
  - 進行の速さ：国が 15 から 89 に増えると、31 日の進行が 23 秒から 200 秒になった。Nobility の諜報（`espionage-generator.ts`）が、国の組ごとに人物 1 人を見るたびに君主を探し直していたためで、国ごとに 1 回にまとめて 49 秒にした（結果は同じ。計測はプロファイラー込み）。残りの約半分は、経済の交易路の鍵の計算（`tradeRouteCache.ts` の `getTradeRouteCacheKey()`）で、この計画では直さない。
  - `world.importGeoJson` コマンド、`BurgModule.specifyImported()`、`States` / `Provinces` / `Burgs` / `Diplomacy` / 参照整合（`languageWorld`, `notes`, `harbours`）統合を実装。
  - Node headless 統合テスト：`EUROPE_REGION` で地図を生成し、テスト用小規模ヨーロッパ GeoJSON（英仏＋ガスコーニュ＋ブルゴーニュ＋海峡跨ぎ都市）を取り込み、不変条件（0 番要素、首都整合、`cells.state === province.state`、`.fmg` 保存検証 `assertValidWorldDocument()`・再読込ラウンドトリップ、30 日時間進行の無エラー完走）を確認。
- **Phase G3：UI ダイアログ・i18n・Encyclopedia**（済、2027-01-02）
  - 入口は Tools タブの「作成」にある「GeoJSON を取り込む」。画面は `src/ui/dialogs/GeoJsonImportDialog.tsx`（見込みの表示は `GeoJsonImportReportView.tsx`）、適用と再描画は `src/controllers/geoJsonImport.ts` の `applyGeoJsonImport()`。翻訳は `dialogs.{ja,en}.json` の `geoJsonImport`、出典は `data-sources.{ja,en}.md` の「歴史国境・都市データ」。
  - 実装で決めた点：
    - 設定を変えるたびに読み直し、見込みを出し直す。文字と数の欄は、入力し終えて欄を離れた時に反映する。
    - 地図に置ける国が 1 つも無い時は適用できない。適用は国を全て置き換えるので、都市だけのファイルでは国が無くなるため。
    - 見込みの後に地図が編集されていることがあるので、適用の直前に計画を作り直す。
    - 適用の前に、ほかのダイアログを閉じる。無くなる国や都市を持ったままになるため。時間の進行中と、地図の準備中は適用しない。
    - 進行済みの地図への適用（§9.4 の案 A）は、警告を出して許す。時代や年の違い、別の領域用のファイル、緯度を動かした地図も警告する。
    - 選んだファイルに年表（`chronicle`）もあれば、適用の後に年表の取り込み画面を開く。年表だけのファイルには、関係史から取り込むよう案内する。
    - 国名は地図のラベルに HTML として書き込まれる。ファイルの文字列で処理が動かないよう、読み込みの時に名前から `<`・`>` を除き、`"` を `'` に替える。注記（`legend`）は文字として表示されるように変換する。
  - 画面に無いもの：`merge` モード（未実装）、街道を作り直さない選択（常に作り直す）、`fit-bounds` を陸地だけに収める選択（地図全体に収める）。
  - 確認：固定の地図（`sim-golden.fmg`）と、英仏 2 国・2 都市・年表を持つ試験用のファイルで、SVG と WebGL 併用の両方の描画を確かめた。不正な JSON と都市だけのファイルは適用できない。途中で失敗させると元の国・都市・年に戻る。適用後は古い国のラベルが残らず、年表の画面で英仏が自動で選ばれ、2 日進めてもエラーは無い。`europe` の地図と実データは、画面からはまだ試していない（G4）。
  - `npm run typecheck` と `npm run lint` は全て通過。
- **Phase G4：百年戦争（1337 年）実データ検証と調整**（済、2027-01-02。1337 年と 1454 年のファイルは同梱済み）
  - 抽出：`scripts/buildHundredYearsWarBorders.mjs` が、Cliopatria v0.2.2 から 1 年分の国境を切り出し、`docs/data/hundred-years-war/` の補正（`polities.csv`・`seats.csv`・`relations.csv`）、都市、年表を合わせて 1 つのファイルにする。1337 年は 95 国・157 都市、1454 年は 76 国・157 都市で、どちらも約 190 KB。使い方と限界は [README](../data/hundred-years-war/README.md)。
  - 実データで決めた点：
    - **G1 の記録の訂正**：ガスコーニュは `Kingdom of England` の図形に、飛び地として入っている。フランスの構成国の `Duchy of Aquitaine` はリムーザンにある別の土地なので、フランスに合わせた。ブルゴーニュ公領は欠けておらず、`Kingdom of Arles` の名前でフランスの構成国として入っている。名前だけを直した。
    - **ガスコーニュは別の国にしない**（§9.6 の案 A のうち、イングランドの飛び地の方）。イングランドを封臣にしないので、本土が貢納する問題は起きず、開戦の出来事もそのまま英仏の間に起こる。
    - 国の関係は、出典を確かめた 9 件（1337 年 7 件、1454 年 2 件）だけを入れた。英仏は 1337 年 1 月には `Rival` で、5 月 24 日の没収の出来事で `Enemy` になる。
    - 文化は「ヨーロッパ」の組の名前に国ごとに当てた。宗教は地図ごとに名前が乱数で決まるので、当てていない。
  - 確認（画面から取り込み、`europe`・約 10,000 セル・陸 6,546〜6,615 セル）：

    | 地図 | 置けた国 | 動かした都市 | 置けない都市 | 中立で残る陸 | 取り込みの時間 |
    | :--- | ---: | ---: | :--- | ---: | ---: |
    | 1337 年、拡張なし | 94 / 95 | 27（最大 49 km） | メッシーナ | 545（8%） | 14 秒 |
    | 1337 年、拡張は全て有効 | 94 / 95 | 27 | メッシーナ | 545 | 106 秒 |
    | 1454 年、拡張なし | 75 / 76 | 22（最大 46 km） | カレー、メッシーナ | 345（5%） | 13 秒 |

    - 首都・州・都市・セルの食い違いは 3 回とも 0 件で、画面のエラーも無い。保存の検証も通る。
    - 1337 年は 48 件全てが予定に入り、144 日進めると没収が年表に加わり、英仏が `Enemy` になった。1454 年は 48 件全てが過去の年表に入り、英仏の戦争の記録は局面ごとの 3 件になった。年表の 7 国は自動で当たった（1454 年のナバラは、位置からアラゴンになる）。
    - 沿岸の補間 50 km・小島 30 km の既定値は変えない。
  - 残ること：
    - **カレー**。約 10,000 セルではイングランドのカレー領（1454 年）が 1 セルに満たず、消える。セルを増やした地図での確認はしていない。
    - **大都市の人口は 2〜3 年目に減る**。水の病死と `megacity` の移住を直し（2027-01-02）、1 年目は増えるようになった。36 か月進めると、4 万人以上の都市は 1337 年の地図で −1.1%、1454 年で +0.4%（2 年目の +1.3% から下がる）。残る原因は、薪の値段が大きい市場ほど上がること、工房の利益が家計に届かないこと、市場が広すぎることの 3 つ（[計測](../analytics/megacity-long-run-1337-1454-20270102.md)）。取り込みではなく経済の側の問題で、対策の案は [market-extent-and-town-fuel.md](market-extent-and-town-fuel.md)（未実装）。修正前の分析は [large-city-decline-1337-20270102.md](../analytics/large-city-decline-1337-20270102.md)。
  - **人口と同梱**（2027-01-02）：
    - 人口は Buringh（DANS）と Bosker ほか（Harvard Dataverse）から取った。どちらも CC0。157 都市のうち 129 都市に値が入り、規則は README の「人口」に書いた。パリは 25 万人（1300 年）と決定。
    - 切り出しの結果を、別のプログラムで元のデータから計算し直して照合した。国の数・図形の数・面積、都市の座標、人口の全件で、食い違いは 1337 年・1454 年とも 0 件。
    - 拡張が全て有効な 1337 年の地図で 7 か月進めた。481 都市全てで `foodSecurity` が 1.0、食料が足りない市場は 0、食料の在庫は 1 月の 95 万から 8 月の 104 万になった。パリは 24.7 万人から 24.4 万人。画面では 31 日の進行に 93 秒（人口なしは 81 秒。2 つを並べて動かした値）。
    - 1454 年のパリは、史料の値が無いので、1450 年に 10 万人（25 万人の約 6 割減）という推定を置いた。1454 年は約 10.6 万人になる（ユーザーの決定。フィレンツェの長い低迷にならう）。
    - 1454 年のフィレンツェは、課税調査の数（1427 年 37,144 人、1459 年 37,369 人、1469 年 40,332 人）を足し、約 3.7 万人にした（Buringh の補間では 5.5 万人）。1337 年は、約 6 割減に合わせて 9.5 万人という推定を置いた（ユーザーの決定。Buringh は 6.5 万人）。
    - 条件を満たしたので、`borders-1337.geojson`（189 KB）と `borders-1454.geojson`（187 KB）を `docs/data/hundred-years-war/` に同梱した（§9.3）。1454 年も、拡張が全て有効な地図で 7 か月進めた。487 都市全てで `foodSecurity` が 0.8 以上（平均 1.0）、在庫は 1 月の 90 万から 8 月の 103 万になった。7 月から、31 市場のうち 2 つに軽い食料の逼迫（`urbanFoodStressQuarters`）が記録された。

---

## 9. 決めること（実装着手前に確定すべき事項）

1. **初期対応レイヤーの範囲（文化・宗教を含むか）**
   - 案 A（推奨）：Phase G1〜G3 で `state`・`province`・`burg`・`diplomacy`・`marker` に加えて **国家・都市の簡易 `cultureKey` / `religionKey` マッピング（既定値割当）** を実装し、`culture` / `religion` のポリゴン領域上書きは第 2 弾とする（`isChristianBurg()` や異文化軍事ペナルティが架空データのまま歪むのを防ぐため）。
   - 案 B：`culture` / `religion` は第 2 弾へ完全に回し、第 1 弾では既存文化・宗教を触らない。
   - 案 C：初回から全 6 レイヤーのポリゴン上書きまで同時実装する。
2. **沿岸未割当セルの補間（`unassignedMode`）の既定値**
   - 案 A（推奨）：既定で `nearest-within-km`（`maxCoastFillKm = 50 km`、同一陸塊 `pack.cells.f` 限定＋小島救済 `fillIsolatedIslands = true` / `30 km`）を有効化し、UI から `neutral` や距離変更を選べるようにする。
   - 案 B：既定を `neutral` にし、必要なユーザーだけがオンにする。
3. **1337 年百年戦争シナリオデータの扱い（同梱 vs 外部読込）**
   - 案 A（推奨）：汎用 GeoJSON インポーターのみ先に本体へ入れ、1337 年データ（Cliopatria CC BY 4.0 加工＋Wikidata CC0）は精査した上で、`data-sources.{ja,en}.md` に出典・加工内容を明記して `public/scenarios/` 等へ同梱するか外部配布かを決める。
   - 案 B：最初から 1337 年 GeoJSON をリポジトリへ同梱する。
4. **時間進行済み世界（`tickCount > 0`）へのインポート可否**
   - 案 A（推奨）：警告確認の上で許可し、適用後に `runSettlementsRebuild()` および経済の初期化（`initializeEconomy`）の確認導線を出す。
   - 案 B：`tickCount === 0` の地図にのみ限定する。
5. **農村人口（`pack.cells.pop`）の扱い**
   - 案 A（推奨）：初回は地形・気候から生成済みの `cells.pop` をそのまま維持し（史実都市人口のみ `burg.population` へ反映）、国・州の総農村人口スケーリング（年齢コホート一括比例の純粋関数新設）は後続オプションとする。
   - 案 B：初回から GeoJSON に農村人口／総人口属性を持たせ、州／国単位でスケーリングする。
6. **14 世紀フランス諸侯領およびガスコーニュの表現**
   - 案 A（推奨）：インポーター自体は中立とし、1337 年シナリオデータではブルゴーニュ・ブルターニュ・フランドル等の有力諸侯領を独立 `State`＋対フランス `"Vassal"`/`"Suzerain"`、ガスコーニュ（アキテーヌ）を別 `State`（イングランド `"Ally"`）またはイングランド飛び地 `Province` として表現する（`findSuzerainId()` の 1 対 1 制約によりイングランド本土がフランスへ貢納する不整合を避けるため）。
   - 案 B：フランス単一 `State` の内部 `Province` とする。
7. **座標投影モードの既定値**
   - 案 A（推奨）：`options.earthRegion` が存在する場合は窓の移動に関わらず `earth-region`、それが無い経緯度付き地図は `map-coordinates`、経緯度無しの架空地図は `fit-bounds` を自動選択する。
8. **年表を見せる地図の年**（2027-01-02 決定）
   - 両方を作る。1454 年の地図で全期間を過去の年表として出す使い方（H1）を先に作り、1337 年の地図で時間を進めると同じ年月日に起こる使い方（H2）を続ける。当初は 1453 年としたが、地図は 1 月 1 日に始まるので、同年 7 月のカスティヨンと 10 月のボルドーが未来になる。全件を出すには 1454 年にする。
9. **地図の範囲**（2027-01-02 決定：案 A）
   - 案 A：既存の `europe` で始める。年表には足り、追加の作業が無い。
   - 案 B：`europe.bin` を共用する狭い領域（面積が約 4 分の 1）を足す。会戦地を別々のセルに置きやすいが、神聖ローマ帝国の東、イタリアの大半、東欧が外れる。
10. **実装の順番**（2027-01-02 決定：案 A）
   - 案 A：年表（Phase H）を先に出し、国境と都市の取り込み（G2 以後）を続ける。
   - 案 B：G0〜G4 の順に進め、年表は最後に足す。

---

## 10. レビュー対応履歴

- **2026-12-09 初回レビュー（別 AI：`pro` サブエージェント）対応**：R1-1〜R1-14（必須 9 件 / 推奨 4 件 / 軽微 1 件）をすべて反映。
  - `options.earthRegion`（`EarthRegionGeoref`）と `georefLonLatToMap()` による未移動判定・精密変換（R1-1）
  - 純粋関数における `getPackQuadtree()` / `findAllCellsInRadius()` 使用（R1-2）
  - `pack.burgs[0]` センチネル、`BurgModule.specifyImported()`、施設数値化、水体 `featureId` としての `Burg.port`、`Burgs.add()` 相当初期値（R1-3）
  - `States.assignColors()` / `defineStateForms()` の上書き回避、`States.generateDiplomacy()` の全面リセット回避と独自対称行列構築、`form` の 5 値正規化（R1-4）
  - `Province` 必須フィールド構築、`cells.state === province.state` 不変条件、`Provinces.generate()` 最小都市数制約と空リセット手順（R1-5）
  - 実在 `DataTopic` への修正、`LegacyWorldRuntime` 内部でのロールバック、`languageWorld` / `notes` / `harbours` / シミュレーションスライス再バインド、`runSettlementsRebuild()` 連携（R1-6）
  - `webglHybrid` 対応の `drawLayers()` と事前 SVG 掃除（R1-7）
  - 海洋・航行可能湖優先のスナップ、小島救済、正味面積・`MultiPolygon` 個別パート比較、`State.center`・複数首都・`merge` 保護、往復テスト分離（R1-8）
  - `redistributeRuralPopulationInScope` の役割訂正、`burg.demographics` 容量設定、`simulationContext.currentYear`・`historicalPeriod` 同期（R1-9）
  - `pow()` 制約と `lint:i18n` 対象ディレクトリ、純粋構築と生成器オーケストレーションの分離（R1-10）
  - PD/MIT 同梱方針からの拡張と CC BY 4.0 の加工内容明示要件（R1-11）
  - 文化・宗教の簡易マッピング第 1 弾検討、二重臣従制約に基づくガスコーニュ表現、領域端 `minStateCells`（R1-12）
  - `RelationKey` 修正および `culture` / `religion` / `marker` プロパティ規約追加（R1-13）
  - 用語・識別子整理と `CHANGELOG.md` 同期（R1-14）
- **2026-12-09 修正レビュー（第 2 回、同一 `pro` サブエージェント）対応**：R2-1〜R2-4（必須 2 件 / 推奨 1 件 / 軽微 1 件）をすべて反映。
  - §6.2 パイプライン順序を実依存順（色・政体確定 → 旧 networks クリア・`Routes.generate` → `BurgModule.specifyImported(worldContext, viewContext, appServices, state, lockedFieldsByBurg)` → `States` 統計 → `Provinces` 構築/generate → `Military.generate`）へ修正（R2-1）
  - `WorldRuntime.execute()` の再入禁止を遵守するため、`runSettlementsRebuild()` をコマンド外側（コントローラ／非同期ラッパー）から呼ぶ構造へ修正（R2-2）
  - §5.1 未移動判定で `computeMapCoordinates()` 第 4 引数に `getTemplateLatitudeSpan()` を渡す仕様を明記（R2-3）
  - `isChristianBurg()` 修正、`"map.identity"` トピック追加、`"Suzerain"` 指定時の逆向き `"Vassal"` 自動設定、`minStateCells` の既定値 `1` 表記統一（R2-4）
- **2027-01-02 再レビュー（ソースの分割後、コードと突き合わせ）対応**：R3-1〜R3-13。
  - R3-1（必須）：目的の Relations history への取り込みが設計に無かった。`chronicle` の入力形式、変換の規則、Phase H を追加（§4.4、§8.1）
  - R3-2（必須）：戦史カタログの百年戦争は 1 行だけで、年表を作れない。別の一覧を作る方針と候補を追加（§3.5）
  - R3-3（必須）：窓を動かした地図で `map-coordinates` へ切り替えると、国境が地形からずれる。`options.earthRegion` を優先するよう修正（§5.1、§9.7）
  - R3-4（必須）：失敗時の巻き戻しが、先に空になる経済を戻せない。外側でも控えを取る手順を追加（§6.4）
  - R3-5（必須）：`replace` で国の番号が変わると、古い年代記が別の国を指す。消してから入れる（§4.4、§6.4）
  - R3-6（必須）：1337 年の地図には、それより後の年表を出せない。年の選び方を決めることに追加（§9.8）
  - R3-7（推奨）：地図の候補を面積と地点で比べ、`europe` が最小と確認（§3.6）
  - R3-8（推奨）：移動の判定を独自に書かず、既存の `getShownEarthRegion()` を使う。R2-3 の `climateAnchor` は `EarthRegionGeoref` に無い項目だった（§5.1）
  - R3-9（推奨）：ランタイムの分割に合わせ、コマンドの置き場所と、`CommandTarget` から巻き戻しを呼べない制約を記載（§6.4、§7）
  - R3-10（推奨）：`BurgModule` の分割に合わせ、`specifyImported()` の処理を `burgs/` に置く。`private` の記述を訂正（§6.2、§7）
  - R3-11（推奨）：州と国の一致を保存の検証が見るという記述は誤り。検査するのは `assignCells()` だけ（§5.2）
  - R3-12（推奨）：Cliopatria の `Type`（`POLITY` / `RELATION`）の絞り込みと、生成前に時代と年を設定する手順を追加（§3.2、§4.3、§6.2）
  - R3-13（軽微）：行番号の参照を、ファイル名と関数名に置き換え（AGENTS.md「ファイルの分割」）
  - 関連して見つけた既存の不具合（この計画では直さない）：`diplomacyHeat.ts` の `ACTION_WEIGHTS` のキー `avoided_war`・`severed_defense_pact` は、年代記の実際の `action`（`avoided entering the war`・`severed the defense pact`）と一致しない。参戦を避けた出来事も重み 1 の戦いとして数えられている
- **2027-01-02 ユーザーの決定と要望の反映**：§9.8〜§9.10 を決定。1337 年から時間を進めて出来事を起こす使い方（§4.5、Phase H2）と、出来事の一覧 48 件（§3.5、Phase H0）を追加。
