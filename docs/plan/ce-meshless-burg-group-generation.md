# CE meshless における FMG `burg.group` 全9種対応 都市生成オプション・生成方式設計書

作成日: 2026-12-09
更新日: 2026-12-10（Phase G6 の実装記録を追加）
状態: Phase G0〜G6 実装済み（§7.13 の既知の課題は本設計の範囲外として別途扱う）
対象: CE meshless（`src/city-editor/generators/vector/`）の共通基盤と 2 エンジン・論理 3 系統生成パイプライン（都市・農村エンジン＋拠点複合体エンジン `src/city-editor/generators/vector/compound/`）、および連携する 3D 描画・入力検証・共有レシピ・City Simulator 取り込み層。mesh-first（`src/city-editor/generators/fortGeneration.ts` の `FortSite` 等は構成要素の参照先として言及）および廃止予定の CG は対象外。屋内平面（部屋・壁・扉・中庭の屋内編集）は既存の独立サブシステム DE（`src/dungeon-editor/`）が担い、CE と DE 間のデータ受け渡し連携は本設計の範囲外とする。
関連設計書:
- [メッシュなしCEの城の手入れ: 立地・様式・砦の町・3Dの部品](ce-meshless-castle-overhaul.md)
- [CE meshless 市壁のない短冊形区画の村 — 街道に張り付く街区と裏小路](ce-meshless-roadside-burgage-village.md)
- [メッシュなしCEの地図を広げても同じ町になること（皮なめし場の列の未配置）](ce-meshless-widened-frame.md)
- [メッシュなしCEの川岸の市壁（片岸の町の壁を川へ直角に下ろす）](ce-meshless-river-bank-walls.md)
- [CE 史実の短冊形区画（burgage plot）で街区を作るオプション](ce-burgage-plot-fabric.md)

---

## 1. 背景と目的

FMG は世界地図上の都市（`Burg`）を `src/generators/burgs-generator.ts` の `getDefaultGroups()` で定義した **9 種類の集落群**（`burg.group`: `capital`・`city`・`town`・`fort`・`monastery`・`caravanserai`・`trading_post`・`village`・`hamlet`）に分類し、人口構成（`GROUP_DEMOGRAPHIC_SHARES`）や経済活動（建設・雇用・隊商宿・識字率）を群ごとに切り替えている。

一方、現在の CE meshless（`src/city-editor/generators/vector/`）は `vectorHandoffSettings()`（`src/city-editor/generators/vector/generation/handoffSettings.ts`）で `burg.group` を「町（`compact-medium`）か村（`burgage-village`）か」の 2 系統＋`fort` の簡易分岐に丸めており、以下の破綻が起きている。

1. `fort`（砦）の周囲に一般住宅街や一般都市工房・一般教区教会が建つ。
2. `monastery`（修道院）は人口上限 800 人に対して `monasteryCountFor()`（`src/city-editor/generators/aerialLandmarks.ts`）が `buildings < 250` で `0` を返すため、修道院複合体（`monasteryLayout.ts`）が 1 棟も建たず単なる沿道村になる。
3. `caravanserai`（隊商宿）は経済データ・交通量に依存するため隊商宿自体が建たないケースがあり、中心部がヨーロッパ風広場＋教区教会＋沿道農村トフト（`villageFarmstead`）になる。
4. `trading_post`（交易所）に一般農村トフトと教区教会が建ち、辺境交易拠点らしさが失われる。
5. `hamlet`・`village`・`town`・`city`・`capital` 間の空間的・制度的な差別化が乏しく、単独起動時に任意の `burg.group` を選んで検証できる UI / 設定も存在しない。

本書は、CE meshless が FMG の `burg.group` 全 9 種（および `"auto"`）を明示オプションとして受け取り、史料と機能整合性に基づいた空間構成・人口収容・施設プログラム・入力検証（`validation/*`）・3D 資産配置・City Simulator 互換（`ceImport.ts` / `ceImportVerify.ts`）を実現するためのオプション体系と生成方式を定める。

なお、設計方針として以下の分離を採用する。

1. **別アプリ（別ページ）へは完全分離しない**: FMG からの受け渡し（`BurgSiteDescriptor`）、自然起伏・水域・河川/橋梁（`bridgeSkewPolicy.ts`）・街道・周辺土地利用（`environment.landUse`）・2D/3D 描画エンジン（`scene3d.ts` / `renderData.ts` / MV モデル）・編集 UI・保存形式（`VectorCityDocument`）は全 9 種で共通であるため、CE meshless を共通基盤とする（別ページ化すると舞台装置の二重保守を招く）。
2. **生成エンジンを 2 エンジン・論理 3 系統へ分離する**: 都市向けパイプライン（`pipeline.ts` → `urban.ts`）に特殊 4 種の打ち消し分岐を散らすのではなく、共通前段のディスパッチャで **都市・農村エンジン**（①都市系／②農村系 `villagePlan.ts` 経路）と **拠点複合体エンジン**（③拠点複合体系 `compound/pipeline.ts`）へ振り分ける（D8）。
3. **屋内平面との階層分担**: 隊商宿・砦・修道院の「屋内平面（部屋・壁・扉）」は既存の独立サブシステム **DE（Dungeon Editor, `src/dungeon-editor/`）** が担い、CE は敷地・外観・3D 景観・周辺地形を担う（なお CE の建物から DE を直接開く等のデータ受け渡し連携は本設計の範囲外とする）。

---

## 2. 現行実装の棚卸しと問題点

### 2.1 FMG 既定 `burg.group` 全 9 種の定義

`src/generators/burgs-generator.ts` の `getDefaultGroups()`（L2146-2218）および `defineGroup()`（L2220-2276）による評価順序（配列順）と条件は以下の通りである。`defineGroup()` は `burg.population` の生値（既定設定 `populationRate = 1000`, `urbanization = 1` 時のみ千人単位）で `min` / `max` を判定する。一方、CE に渡される `descriptor.burg.population` は実人口（`burg.population * worldContext.populationRate * worldContext.urbanization`）であるため、人口倍率や都市化率が既定と異なる世界では `fort > 1,000` 人や `village > 2,000` 人が CE へ渡る場合がある。

| 評価順 | `name` | `order` | `features` 条件 | `min` / `max`（千人） | 既定設定での実人口帯 | `percentile` | `biomeTags` | `minZoom` | `isDefault` | `preview` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `capital` | 9 | `capital: true` | — | 制限なし | — | — | — | — | `"watabou-city"` |
| 2 | `city` | 8 | — | `min: 5` | 5,000 人〜 | 90 | — | — | — | `"watabou-city"` |
| 3 | `fort` | 6 | `citadel: true, walls: false, plaza: false, port: false` | `max: 1` | 〜1,000 人 | — | — | — | — | — |
| 4 | `monastery` | 5 | `temple: true, walls: false, plaza: false, port: false` | `max: 0.8` | 〜800 人 | — | — | — | — | — |
| 5 | `caravanserai` | 4 | `port: false, plaza: true` | `max: 0.8` | 〜800 人 | — | `["desert", "nomadic", "scrub"]` | — | — | — |
| 6 | `trading_post` | 3 | `plaza: true` | `max: 0.8` | 〜800 人 | — | `["forest", "wetland", "cold", "mountain"]` | — | — | — |
| 7 | `village` | 2 | — | `min: 0.1, max: 2` | 100〜2,000 人 | — | — | 9.5 | — | `"watabou-village"` |
| 8 | `hamlet` | 1 | `plaza: false` | `max: 0.1` | 〜100 人 | — | — | — | — | `"watabou-village"` |
| 9 | `town` | 7 | — | — | 上記以外（既定） | — | — | — | `true` | `"watabou-city"` |

> 注: `defineFeatures()`（`src/generators/burgs-generator.ts` L2113-2144）において、キリスト教圏（`CHRISTIAN_FAITHS` に該当する文化・宗教）の集落は人口にかかわらず **常に `burg.temple = 1`** になる。そのため、城塞でありながら `temple === 1` の `fort` や、`plaza === false, port === false, walls === false` を満たす小集落が `monastery` になりやすい。

### 2.2 `GROUP_DEMOGRAPHIC_SHARES` の人口構成比

`src/generators/burgDemographics.ts`（L16-84）で定義される年齢・性別構成比（`DemographicShares`）は以下の通りである（合計 1.0）。`town` は `DEFAULT_DEMOGRAPHIC_SHARES` を参照する。

| `burg.group` | `children` | `maleAdults` | `femaleAdults` | `elders` | 特徴（ソースコメントに基づく） |
| --- | --- | --- | --- | --- | --- |
| `fort` | `0` | `0.72` | `0.18` | `0.10` | 年少者 0、成人男女比 8:2（守備隊中心） |
| `monastery` | `0.05` | `0.50` | `0.20` | `0.25` | 終身居住者中心、修錬生少、高齢比率高 |
| `caravanserai` | `0.10` | `0.55` | `0.25` | `0.10` | 成年男性の隊商・働き手が多い |
| `trading_post` | `0.20` | `0.40` | `0.30` | `0.10` | 家族世帯がやや少ない交易拠点 |
| `village` | `0.42` | `0.22` | `0.23` | `0.13` | 家族中心の農村 |
| `hamlet` | `0.45` | `0.21` | `0.22` | `0.12` | 年少者比率が最も高い小村 |
| `capital` | `0.38` | `0.23` | `0.24` | `0.15` | 都市型ピラミッド |
| `city` | `0.38` | `0.23` | `0.24` | `0.15` | 都市型ピラミッド |
| `town` | `0.40` | `0.2205` | `0.2295` | `0.15` | `DEFAULT_DEMOGRAPHIC_SHARES` |

### 2.3 FMG 経済・社会システム側の扱い

FMG の各生成器は `burg.group` を以下のように扱っている（`src/extensions/economy/generators/` および `src/extensions/characters/literacyGeneration.ts`）。

| モジュール | `burg.group` の参照内容 |
| --- | --- |
| `settlementValuation.ts` | `getBurgSettlementValue()` は `burg.group === "fort"` を `null`（一般都市の住宅資産評価対象外）として除外 |
| `constructionEmployment.ts` | `ConstructionOperation` 生成・月次生産から `burg.group === "fort"` を除外（「forts are garrisons, not residential towns」） |
| `constructionJobPostings.ts` | 建設求人から `burg.group === "fort"` を除外 |
| `basicEmployment.ts` | 建設労働スロットから `burg.group === "fort"` を除外 |
| `urbanPregnancy.ts` | 都市の出生処理から `burg.group === "fort"` を除外 |
| `escortJobPostings.ts` / `threatCullJobPostings.ts` | `fort` は護衛依頼対象外・討伐依頼の特別扱い |
| `urbanWaterSystem.ts` | `burg.group === "fort"` はローマ水道遺構（`hasInheritedRomanWaterworks`）引継ぎ時のみ水道網を持つ |
| `innFacilities.ts` | `generateInnFacilitiesForBurgs()` は `fort` を除外し、`burg.group === "caravanserai"` に対して無条件で `["caravanserai", people >= 10000 ? 2 : 1]` を要求する |
| `literacyGeneration.ts` | `influences.local.monastery` を `burg.group === "monastery"` で判定し、修道院出身人物の識字率を加算する |

### 2.4 CE meshless の現行挙動と破綻箇所

#### (1) `vectorHandoffSettings()` と生成入口の現状

`src/city-editor/generators/vector/generation/handoffSettings.ts`（L23-45）の現在の振り分けは次の通りであり、`CityEditorPage.ts`（L3557）・`meshlessCityPerformance.ts`（L61）・`BurgCityPreview.tsx`（L119）から呼び出される。

- `capital`, `city`, `town`, `fort` → `plotFabric: "compact-medium"`（ブロック辺倍率 `1.5`）
- `village`, `hamlet` → 人口 `> VILLAGE_MAX_POPULATION`（`2000`）は `compact-medium`、それ以下は `burgage-village`（ただし `walls && population > 1000` は `settings.walledVillagePlots`［既定 `"burgage"`］）
- `monastery`, `caravanserai`, `trading_post` → `walls === true` なら `burgage`、`walls === false` なら `burgage-village`（人口 `> 2000` は `compact-medium`）
- いずれも `wallShape: "round"` を返す。

また CE の初期設定について、以下 3 箇所で既定値が異なっている。

| 設定キー | `defaultGenerationSettings()`（`settings.ts`） | `CityEditorPage.ts`（L1597-1605） | `vectorStandaloneSettings()`（`handoffSettings.ts` L52-63） |
| --- | --- | --- | --- |
| `facilityLayout`（人口連動施設配置） | `undefined`（オフ） | `"population"`（オン） | （`CityEditorPage` 側の `"population"` を継承） |
| `plotFabric` | `undefined`（`"compact"` 相当） | `"burgage-dense"` | `"compact-medium-v2"` |
| `config.features`（`DEFAULT_SITE_CONFIG` は `presetPopulation("smallCity")` = `12,000` 基準） | `walls: true, plaza: true, temple: true, citadel: false, port: false, shanty: true` | 左記を継承後、standalone 開設時に `citadel: true` を上書き | `citadel: true`, `wallShape: "organic"`, `historicalPeriod: "lateMedieval"` |
| `approachCommerce`（門前商業地区） | `undefined`（オフ。型 `"off" \| "on"`） | `undefined`（オフ） | `undefined`（オフ） |

#### (2) `fort`（砦）の破綻

1. **一般住宅街・都市工房の混入**: `castleChoice.ts` は `FORT_GARRISON_SHARE = 0.54` を定義し、人口の 54%（`fortGarrison()`）のみを城内駐屯兵とし、残り 46%（`fortHousehold()`）を `editorCity.ts`（L136）・`editorInput.ts`（L152）・`VectorGenerationPanel.ts`（L573）が**一般市民住宅需要**として市街化へ渡す。さらに `vectorHandoffSettings()` が `fort` に `compact-medium` を割り当てるため、城の外に商業・町家風の一般街区が建ち、`facilityLayout === "population"`（`CityEditorPage.ts` および `BurgCityPreview.tsx` の既定オン、未指定の `defaultGenerationSettings()` では `undefined` でオフ）の下では `buildPopulationFacilityRequests()` が一般都市と同じパン屋・醸造所・肉屋・革なめし場・ギルド会館等を並べてしまう。
2. **城外の一般教区教会＋墓地の重複**: `defineFeatures()` がキリスト教圏で常に `burg.temple = 1` とするため、`editorInput.ts`（L117-119）と `civic.ts`（`seedVectorCivicCentre()`）が城内礼拝堂（`chapel`）とは別に城外へ一般の教区教会（`feature:civic-church`）と墓地（`feature:civic-cemetery`）を建てる。
3. **UI 明示選択の欠如**: `VectorGenerationPanel.ts` / `VectorCitySettingsPanel.ts` に `burg.group` を選択する欄がなく、`vectorFortChoice()`（`castleChoice.ts` L52-64）の暗黙判定（FMG 連携時は `group === "fort" && citadel`、単独起動時は `citadel && !walls && targetPopulation <= 1000`、かつ `plotFabric !== "burgage-village"`）に依存している。
4. **mesh-first との乖離**: mesh-first の `generateFortOnDocument()`（`src/city-editor/generators/fortGeneration.ts`）は `FortSite` を用いてモット（`motte`）＋ベイリー（`bailey`）＋堀＋木柵＋城門と郭内建物 9 棟（`keep`, `chapel`, `hall`, `kitchen`, `barracks`, `blacksmith`, `workshop`, `stables`, `stores`）だけで構成され、**一般民家は 0 戸**である。

#### (3) `monastery`（修道院）の破綻

1. **修道院が 1 棟も建たない**: `monasteries.ts`（L104-110）と `editorInput.ts`（L418-424, L606-612）が `monasteryCountFor(dwellings, period)`（`aerialLandmarks.ts` L481-487）を呼び出している。この関数は `buildings < 250`（`URBAN_DWELLING_SIZE = 4.5` 換算で人口約 1,125 人未満）で **`0` を返す**うえ、**時代が `earlyMedieval` 未満（`classicalAntiquity` / `lateAntiquity`）でも `0` を返す**（L482）。そのため `lateAntiquity` では `religiousHousesFor()` が修道院を返すのに件数が 0 になり、かつ FMG の `monastery` の人口上限は `max: 0.8`（800 人、約 178 戸）であるため、**FMG 由来の `monastery` は原則すべて `monasteryCountFor() === 0`** となり、`monasteryLayout.ts` の修道院複合体が 1 棟も建たない。結果として `vectorHandoffSettings()` の `"burgage-village"` に従った単なる沿道農村＋教区教会が生成される。
2. **宗教・時代による空配列問題**: `monasteryKindsFor()`（`aerialLandmarks.ts` L465-474）が参照する `religiousHousesFor(faith, period)`（`src/data/civilizationTraditions.ts` L605-616）は、`latinCatholic`・`orthodox` であっても `lateAntiquity` 未満（`classicalAntiquity`）では `[]` を返し、また `protestant` やイスラーム・多神教・東洋・ファンタジー等の他の信仰に対しても常に `[]` を返す。このため非キリスト教圏・プロテスタント圏・古典古代で `burg.group === "monastery"` を生成すると宗教施設が空になる。

#### (4) `caravanserai`（隊商宿）の破綻

1. **経済・交通量依存による未配置**: `raiseVectorInns()`（`src/city-editor/generators/vector/generation/inns.ts`）は `site.descriptor?.economy?.facilities`（`descriptor.economy === undefined`［経済拡張オフ・単独起動時の既定］では空）と `road.traffic > 0`（または `approachCommerce === "on"`［既定 `undefined`＝オフ］の `vectorCommerceInn()`）に依存する。経済未有効または交通量 0 の場合、また単独起動時には `wanted` が空になるか `busiest` が見つからず、**隊商宿自体が 1 棟も建たない**。
2. **ヨーロッパ風農村への誤生成**: 中心部には `civic.ts` によりヨーロッパ風の広場（`feature:civic-plaza`）＋教区教会（`village-chapel` 等）＋市場十字架（`vectorCrossTown()`）が置かれ、周囲には `villageFarmstead()` によるヨーロッパ風のロングハウス・コテージの沿道農村トフトが並ぶ。

#### (5) `trading_post`（交易所）の破綻

- `vectorHandoffSettings()` により `burgage-village`（市壁あり時 `burgage`）に送られ、森林・寒冷・山岳・湿地の辺境交易拠点（木柵・倉庫群・船着場・商館）ではなく、一般のヨーロッパ風沿道農村トフトと教区教会・村の緑地（`villageGreen`）が生成される。

#### (6) `hamlet` / `village` / `town` / `city` / `capital` の課題

- `hamlet`（〜100 人）と `village`（100〜2,000 人）の区別がなく、極小集落でも `civicSizeForPopulation()` が一定の広場・教会・墓地を要求し、村の緑地や 2 列目トフト候補が作られうる。
- `town`・`city`・`capital` は人口差に応じた面積増減以外の特徴差が乏しい（`capital` の王宮・官庁街区や大広場・記念建造物の重み付け、`city` の市壁・二重市壁・街区密度・商業集中など）。
- 単独起動の UI で `burg.group` を直接切り替えて各グループの生成結果を確認する手段が無い。

---

## 3. 史料調査と人口・収容数の検証

`fort`・`monastery`・`caravanserai`・`trading_post` の 4 群について、史料上の規模・空間構成と FMG 側の人口設定（`max: 1` / `max: 0.8`）との整合性を検証する。

### 3.1 中世ヨーロッパの砦（`fort`）

#### (1) 史料上の守備隊規模

- **平時常駐の規模は極めて小さい**:
  - イングランド王室が北ウェールズに築いた大城塞 **ハーレフ城（Harlech Castle）** でも、1284 年時点の平時常駐守備隊は **約 36 名**（城代・兵士 30 名・司祭・鍛冶・大工・石工）であった。
  - 同心円式城塞の完成形である **ビューマリス城（Beaumaris Castle）** の平時駐屯は **6〜10 名** 程度に過ぎなかった。
  - イングランドの鍵と呼ばれた **ドーヴァー城（Dover Castle）** でも、平時の常駐守備隊は **数十〜100 名強** の水準であった。
- **戦時・大要塞・近世要塞**:
  - 戦時・籠城戦では領主の動員や傭兵により **数百名規模** へ増強された。
  - 十字軍期の大規模騎士団要塞（**クラック・デ・シュヴァリエ / Krak des Chevaliers**）や近世の稜堡式要塞・駐屯地では **1,000〜2,000 名級** の収容を前提とした。

#### (2) 砦内部・外部の空間構成

- **砦内部（郭内: 内郭 inner ward / 外郭 outer bailey）の必須設備**:
  - 主塔（keep / donjon）・大広間（great hall）・指揮官宿舎（command）
  - 兵舎（barracks）・厩舎（stables）
  - 鍛冶場・武具庫（smithy / armory）
  - 厨房・製パン所・醸造所（kitchen / bakehouse / brewhouse）
  - 穀倉・倉庫・火薬庫（granary / stores / magazine）
  - 井戸・貯水槽（well / cistern）
  - 礼拝堂（chapel）
  - 門番所（gatehouse）・中庭／練兵場（courtyard / parade ground）
  - 幕壁（stone curtain wall）または木柵（palisade）＋堀（moat / ditch）
- **砦外部の設備**:
  - **原則として一般民家街は建てない**。置くとしても門前の支援小屋（馬繋場・荷車置場・番小屋・外郭鍛冶／小宿など **0〜ごく数軒**）にとどめる。
  - 人口が大きい場合（300〜1,000 人）に「城外の一般住宅を増やす」のではなく、**外郭（outer bailey）の拡張、郭内兵舎の増設・重層化、および城外の軍営／駐屯キャンプ（barrack compound / military camp、天幕列・仮設兵舎・馬繋場）** によって戦闘員と軍属を収容する設計が史実に合致する。
  - なお、FMG の `GROUP_DEMOGRAPHIC_SHARES.fort` が持つ女性（18%）と高齢者（10%）については、従来の `FORT_GARRISON_SHARE = 0.54`（単身男性のみ城内・残り 46% を城外一般住宅）ではなく、史料の駐屯地・城塞に倣い**外郭の職人・家政宿舎、城外軍営の従軍家族区画（*camp followers*：兵士の配偶者や炊事・洗濯・縫製を担う従軍者）、および門前支援小屋（0〜4 戸：退役衛兵・管理人・門前鍛冶等）**に居住する位置づけとする。

#### (3) FMG `fort` 人口上限（`max: 1` = 1,000 人）の適正性評価

- FMG の `fort` は `max: 1`（最大 1,000 人）であり、史料上の「平時常駐の小城塞（10〜100 人）」より大きく、「戦時増強要塞〜大型駐屯地・近世砦（300〜1,000 人）」に相当する。
- このギャップに対しては以下の 2 案があり得る。
  - **FMG 側上限調整案**: `getDefaultGroups()` の `fort.max` を例えば `0.25`〜`0.4`（250〜400 人）へ下げる案。ただし既存 FMG セーブデータや地図上の既存の `fort`（最大 1,000 人）や単独起動時の任意人口入力には対応し切れない。
  - **CE 側収容設計案（本書推奨・D1 採用）**: FMG 側の人口（〜1,000 人、または超過時も含む）を前提として、**門前支援小屋（0〜4 戸、全人口の 0〜8% 帯）を除く人口（92〜100%）を砦（内郭・外郭兵舎）と城外軍営で収容し、一般住宅街区を作らない**設計とする（比較と採否は §6.4 D1 参照）。

### 3.2 修道院（`monastery`）

#### (1) 史料上の規模

- **小〜中規模修道院**: ベネディクト会・シトー会等の一般的な修道院共同体は、修道士 **12〜40 名**（12 使徒＋修道院長を最小単位とする慣行）が多く、中〜大規模で **50〜80 名** 程度である。
- **大規模修道院**: シトー会大修道院では聖歌隊修道士 **60〜100 名** に加え、農作業や手工業を担う平修士（*conversi*）**100〜200 名超** と世俗の奉公人・職人が加わり、合計 **200〜350 名** 規模に達した。クリュニー修道院（Cluny）の最大期には修道士 **300〜400 名** に奉公人が加わった。
- **FMG `max: 0.8`（800 人）との照合**: 800 人は最大級の大修道院本体に加え、付属する門前領民・職人・救貧院／施療院の滞在者・巡礼宿坊の宿泊客を含めた複合共同体全体に相当する。

#### (2) 空間構成

- **内郭（cloister / inner precinct）**: 聖堂（church）・回廊（cloister）・参事会場（chapter house）・食堂（refectory）・寮（dormitory）・写字室（scriptorium）・院長館。
- **囲壁で囲まれた外郭（*curia*）**: 門番所（gatehouse）・巡礼宿坊（*hospitium*）・施療院（infirmary）・救貧院（almonry）・厨房／製パン所／醸造所・納屋／穀倉・水車／工房・薬草園（physic garden）・果樹園（orchard）・養魚池（fishpond）・修道院墓地（cemetery）。
- **門前と周囲**: 囲壁の外にはごく小規模な門前小作・巡礼支援小屋（**0〜数軒**）のみを置き、周囲は広大な修道院領の農地・牧草地・林地（`landUse`）とする。一般の商業・町家街区や独立の教区教会は置かない（修道院聖堂自身が礼拝の中心を担う）。

### 3.3 隊商宿（`caravanserai`）

#### (1) 空間構成と容量

- **史料上の代表例と寸法**: セルジューク朝〜オスマン朝の街道沿い（約 30〜40 km＝1 日の行程間隔）に建てられた隊商宿（スルタン・ハン / Sultan Han は総面積約 **4,900 m²**、夏用中庭約 **44 × 58 m** 等）。
- **必須の建築・空間要素**:
  - 高い無窓の外壁と隅塔（bastion / buttress tower）、**単一の強化大門**（防衛機能を持つ）
  - 夏季用の中庭（courtyard）：中央のキオスク型モスク／礼拝堂または噴水・水盤・貯水槽（water trough / cistern）
  - 中庭を囲むアーケード（arcade）と 1〜2 階建ての客室・宿房・商品倉庫（*ambar*）
  - 冬季用・家畜収容用のドーム／ヴォールト付き大厩舎（winter hall / covered stable）
  - 浴場（hammam）・鍛冶／蹄鉄工（farrier / smithy）・茶屋
- **収容人数**: 常駐職員（宿守・門衛・蹄鉄工・書記等）**15〜50 名** に加え、滞在中の隊商・商人・護衛 **50〜300 名**、荷駄獣（ラクダ・ラバ・馬）**数十〜数百頭** を収容する。
- **大規模人口（300〜800 人）の扱い**: 単一の巨大ハンのみで収容するのではなく、**大型ハン（または中核ハン＋第 2 ハン）＋付属の隊商囲い場（corral / 荷車・ラクダ繋留地）＋オアシス／給水池＋小バザール（露店列）＋最小限の管理人小屋（0〜数軒）** で構成する。ヨーロッパ風の農村トフトや教区教会・市場十字架（`vectorCrossTown`）は一切置かない。

### 3.4 交易所（`trading_post`）

#### (1) 空間構成と容量

- **史料上の類型**: 欧州商館（*factory*）、シベリア・ロシアの砦型交易所（*ostrog*）、北米の毛皮交易砦（trading fort）。
- **空間構成**:
  - 河川・湖岸・海岸の **船着場／桟橋**（水運がない場合は街道の交差点に直結）
  - **木柵（palisade）と隅櫓（corner blockhouse / watchtower）** で囲まれた方形または多角形の中庭
  - 柵内の **大型倉庫群（storehouse / warehouse）**、商館・支配人宅（factor's house）、労務者・警備員の宿舎（barracks / bunkhouse）、鍛冶場・桶屋（cooperage）・備蓄／火薬庫
  - 柵外には、季節交易民・毛皮猟師の **野営地（天幕・仮設小屋）**、木材・積荷資材置場、最小限の丸太小屋／木造小屋（数軒）
- **人口収容**: 小規模（〜200 人）では柵内商館＋宿舎＋倉庫で完結し、中規模（200〜800 人）でも柵外は季節野営と数軒の支援小屋・船着場作業場にとどめ、一般の農村ロングハウス街区や石造大聖堂は置かない。

---

## 4. アーキテクチャと生成オプション設計

### 4.0 生成エンジンの 2 エンジン・論理 3 系統パイプライン構成と DE 階層分担

従来の都市生成パイプライン（`pipeline.ts` → `urban.ts`）は「街区を切る」「一般住宅を敷き詰める」「人口比例の都市工房を並べる」「貧民街や沿道リボンを伸ばす」ことを前提としている。ここに特殊 4 種（`fort`・`monastery`・`caravanserai`・`trading_post`）を相乗りさせると、「市壁を消す」「広場を消す」「貧民街を消す」「一般工房を消す」「一般教会・二重墓地を消す」といった打ち消し分岐が全体に散らばり、将来変更時の漏れ（`wantsShanty` や `openTownRing` の取りこぼし等）を招く。

そこで、**入力・出力文書（`VectorCityDocument`）・地形/水域/道路基盤・3D 描画は CE meshless で共有**しつつ、生成エンジンを以下の **2 実装エンジン（論理 3 系統）** へ分離する（D8 採用）。

```mermaid
flowchart LR
  Entry["共通前段: editorInput.ts / editorCity.ts / dispatch.ts"] -->|"都市・農村エンジン (generation/pipeline.ts → urban.ts)"| UrbanRural["都市・農村エンジン"]
  UrbanRural -->|"① 都市系: capital, city, town, 市壁あり>1000人village"| UrbanMode["都市モード (perimeter / civic / facilities)"]
  UrbanRural -->|"② 農村系: village (非市壁/<=1000人), hamlet"| RuralMode["農村モード (villagePlan.ts 経路)"]
  Entry -->|"③ 拠点複合体系: fort, monastery, caravanserai, trading_post"| CompoundPipe["拠点複合体エンジン (compound/pipeline.ts)"]

  CompoundPipe --> FortMod["fortCompound.ts"]
  CompoundPipe --> MonMod["monasteryCompound.ts"]
  CompoundPipe --> CaraMod["caravanseraiCompound.ts"]
  CompoundPipe --> TradMod["tradingPostCompound.ts"]
  CompoundPipe --> SupportMod["supportHuts.ts (門前・柵外の極小支援 0〜数戸)"]

  UrbanMode --> OutDoc["共通出力契約: VectorCityDocument + cropVectorCityToMap + assertVectorDocument"]
  RuralMode --> OutDoc
  CompoundPipe --> OutDoc

  DE["別サブシステム DE (src/dungeon-editor/): 隊商宿・砦・修道院の屋内平面 (部屋・壁・扉)"] -. "階層分担 (CEは敷地・外観・3D)" .- CompoundPipe
```

1. **共通前段とディスパッチャ（`src/city-editor/generators/vector/generation/dispatch.ts` 新設）**:
   - `editorInput.ts` でサイト準備（起伏・水域・道路・`SettlementGroup` 解決）を行い、`editorCity.ts` が組み立てた `VectorCityRequest` をアプリ本体の入口（`vectorGenerationWorker.ts`, `vectorRecipeWorker.ts`, `meshlessCityPerformance.ts`）が `dispatchVectorGeneration()` 経由で実行する。
   - **段階移行のための有効化セット（`COMPOUND_ENABLED_GROUPS`）**: Phase G0〜G4 の過渡期に未実装の特殊群が壊れないよう、`dispatch.ts` は拠点複合体エンジンへ送る集落群を `COMPOUND_ENABLED_GROUPS: ReadonlySet<ResolvedSettlementGroup>` で制御する（G0 では空集合で既存経路を維持し、G2 で `"fort"`、G3 で `"monastery"`、G4 で `"caravanserai"`・`"trading_post"` を順に有効化し、全 4 種移行完了時にセットを撤去する）。あわせて `urbanState.ts` の `vectorUrbanAlgorithm()` も、同じ `COMPOUND_ENABLED_GROUPS` に含まれる群のみ `"vector-urban-compound-v1"` を返すよう同期させ、G0〜G3 過渡期でも `share.ts` L189 のアルゴリズム一致検査を壊さない。
   - 既存の `generateVectorSkeleton()` / `generateVectorUrban()` は都市・農村エンジンの既存 API としてそのまま維持し、これらを直接呼ぶ既存ユニットテスト群の互換性を保つ。
   - **都市・農村エンジン（`generation/pipeline.ts` → `urban.ts`）**:
     - **① 都市系（Urban）**: `capital`, `city`, `town`（および市壁あり 1,000 人超・または 2,000 人超フォールバック時の `village`）。
     - **② 農村系（Rural）**: `village`（市壁なしまたは 1,000 人以下、かつ 2,000 人以下）および `hamlet`。現行 `villagePlan.ts` が `urban.ts` の `joinPerimeterPlan()`・施設配置・住宅割当・`landUse` を共有しているため、別エンジンへ無理に抽出せず `urban.ts` 内の農村モードとして `settlementGroup` により明示分岐する（D8）。
   - **拠点複合体エンジン（③ 拠点複合体系 / Compound: `src/city-editor/generators/vector/compound/` 新設）**: `fort`, `monastery`, `caravanserai`, `trading_post` を担当する独立パイプライン。
2. **拠点複合体系パイプライン（`compound/pipeline.ts`: `generateVectorCompound`）の処理工程と `doc.urban` 出力契約**:
   1. サイト境界・対岸抑制（`fortKeepsToItsBank` 相当）・無道路時の基準軸道路（`doc.connections` 接続）を確定
   2. 中核複合体プランナー（`fortCompound.ts` / `monasteryCompound.ts` / `caravanseraiCompound.ts` / `tradingPostCompound.ts`）による中核囲壁（都市市壁 `role: "wall"` ではなく専用環境データとして保持。D9 参照）・郭内建物・付属施設（軍営・*curia*・囲い場・桟橋/野営）の配置と `site.domain` 確保
   3. 門前・大門・桟橋へのアプローチ道路・渡河橋（`bridgeSkewPolicy.ts` 準拠）の接続
   4. `supportHuts.ts` による門前・柵外の極小支援小屋（1 棟＝1 戸、`dwellings: 1`, `storeys: 1`、モデル ID 接頭辞 `"compound-hut."`）の直接配置。`perimeter` 街区分割を使わず、専用住宅地区 `compound-support`（`use: "residential"`）の `districtId` を持つ `building.kind === "housing"` かつ `u.ownedPlacements` 登録済み placement として出力する。また FMG 連携時の `descriptor.burg.dwellings`（都市一般住宅用の戸数）は拠点複合体では使用せず、`requiredDwellings = supportDwellings` を用いる。
   5. `task.landUse !== false` の場合のみ `raiseVectorLandUse()` による周辺耕地・牧草地・林地の分割を実行（`task.landUse === false` の遅延生成モード［`ce-meshless-deferred-land-use.md`］時は省略し、後続の遅延耕作地ジョブへ委ねる）
   6. **`doc.urban` 共通出力契約の具体値（`validation/urban.ts` 厳格適合）**:
      - `u.algorithm`: 拠点複合体専用の **`VECTOR_URBAN_COMPOUND_ALGORITHM = "vector-urban-compound-v1"`** を使用する（都市側の `v70`〜`v76` を不必要にバンプしないため、既存都市レシピ共有 URL との互換性を壊さない）。
      - `u.settings.mode`: 入力の `mode`（既定 `"medieval-facilities"`）を保持し、`u.checkpoints` を `vectorUrbanStages(u.settings.mode)` と完全一致させる。
      - `u.settings.houseModelId`: `share.ts` L131 要件に従い `DEFAULT_VECTOR_URBAN` 由来の `"house:mediterranean"` を保持する。
      - `u.settings.plotFabric`: 街区パターンを使わないため **`undefined`** とする。
      - **配置物の `building.kind` とチェックポイント配置先**: 中核複合体（城郭 `feature:castle`・修道院 `env.monasteries`・隊商宿本館/第 2 宿 `env.inns`・木柵郭 `env.features`）は `doc.environment` へ格納する。個別に `doc.placements` へ置く軍営兵舎・汎用天幕・倉庫・商館・桟橋・門前鍛冶等は **`building.kind === "facility"`, `dwellings: 0`**（`L150` 準拠）とし、`mode === "medieval-facilities"` 時は `"facilities"` チェックポイントへ登録して `urban-stage-order`（`L541-549`）および `r.placedFacilities`（`L474`）と一致させる。`"housing"` チェックポイントの `placementIds` には、`urban.ts` L974 と同様に施設（`dwellings: 0`）と `supportHuts.ts` の支援小屋の双方を含め（`mode === "medieval"` 時も同様）、UI で `"housing"` 段階表示時に施設が消えないようにする。
      - **`u.compound`（型 `VectorUrbanCompound`）による一般住宅枠と中核不足分の分離（R5-1）**: `u.compound` に支援小屋枠の目標人口 **`housingTargetPopulation`**（＝`P_support`、支援小屋 0 戸時は `0`）を保持する。中核枠の目標人口は `coreTarget = targetPopulation - housingTargetPopulation`、中核収容不足は `coreUnplaced = coreTarget - coreHousedPopulation`（`>= 0`）とし、`allocateVectorResidents()` 第 4 引数へは `housingTargetPopulation` のみを渡す。`r.unplacedPopulation` およびチェックポイントの `unplacedPopulation` を `allocation.unplacedPopulation + coreUnplaced` とすることで、支援小屋 0 戸時や中核収容不足時にも `urban-stage-population`・`urban-assignment`・`urban-totals` が厳密成立する。
      - **ベースライン・環境スナップショット・指紋・切り出し同期（R5-2, R5-3）**: `validateVectorGeneration(baseline)` を通過する `u.baseGeneration`/`u.baseConnections`/`u.baseContext` に加え、複合体生成前の `doc.environment` スナップショット **`u.baseEnvironment?: VectorEnvironment`**（`VectorUrban` 任意キー）を保持する。`matchesVectorUrbanFingerprint` 一致の `u.adoptedFingerprint` と非負整数 `u.report.coreHousedPopulation` を構築した後、`cropVectorCityToMap()`（`mapCrop.ts` L651-718）で地図外へ削除された地物 ID を `u.compound.entries` から除去して除去分 `housed` 合計を `outsideMapPopulation` へ加算・`coreHousedPopulation` を再集計し（`allocateVectorResidents()` L669/L678 へは `housingTargetPopulation` を渡す）、最後に `assertVectorDocument()` を通す。`frameScale` は村と同様に中核複合体の寸法へは作用させず、周辺耕地の表示範囲拡張のみに用いる（D8）。
3. **2 段階生成（`skeleton` / `urban` / `city`）と共有レシピ（`share.ts`）の契約（D7 採用）**:
   - **`kind: "city"`（主経路）**: `dispatchVectorGeneration()` が `settlementGroup` を見て都市・農村エンジンまたは `generateVectorCompound()` を実行する。
   - **`kind: "skeleton"`（Generate skeleton）**: 拠点複合体系は都市市壁・街区骨格を持たないため、UI の `Generate skeleton` ボタンを無効化する。ワーカー／API へ直接 `kind: "skeleton"` が渡された場合は基準軸・境界・中核囲壁のみの最小 `VectorGeneration` を返す。
   - **`kind: "urban"`（`develop` 再生成）**: 既に `doc.generation` / `doc.urban` を持つ文書に対し、`u.baseGeneration` / `u.baseConnections` / `u.baseContext` / **`u.baseEnvironment`** を復元して `u.ownedPaths` / `u.ownedPlacements`（および前回生成の `feature:castle`・`monasteries`・`inns`・`features`）を除去したベースラインへ巻き戻した上で `generateVectorCompound()` を再実行する。
   - **共有レシピ（`share.ts` / `vectorRecipeWorker.ts`）**: `validateShare()` の `recipe.skeleton` / `recipe.urban` 許可キーへ `settlementGroup`（および `settlement`・`tanneryBends`）を追加し、`vectorRecipe()`（`share.ts` L220-228）では `u.baseEnvironment` がある場合に `input.environment = structuredClone(u.baseEnvironment)` へ復元してから `ownedPlacements` / `ownedPaths` を削除して `serializeVectorDocument(input)`（L227）を通す。さらに `vectorRecipeWorker.ts` を `dispatchVectorGeneration()` 経由へ切り替えて拠点複合体系のレシピ再現を保証する。
4. **構造的メリットと旧 `settlement === "fort"` 分岐の撤去**:
   - 拠点複合体系は `perimeter` 街区分割・`buildPopulationFacilityRequests()`・`raiseVectorShantyLand()`・`raiseVectorRibbonLand()`・`approachBands`・`civic.ts` の一般広場/教区教会を**そもそも呼び出さない**。そのため、都市側への打ち消し分岐や漏れ（`wantsShanty` / `openTownRing` の誤発動等）が構造的に発生しない。
   - 現在 `pipeline.ts`・`urban.ts`・`shanty.ts`・`approachBands.ts` に散在している `settlement === "fort"` の特例分岐は、Phase G2 の拠点複合体系への移行完了後に整理・撤去する（保存データの後方互換フラグ `settlement: "fort"` のみ D5 案 B として出力互換を維持）。

### 4.1 型定義・設定キー・厳格バリデーションの拡張

CE meshless の生成設定、UI 選択、保存文書（`VectorCityDocument`）、および各所の厳格バリデータ（`src/city-editor/generators/vector/validation/*`）へ集落群を整合的に通すため、以下を導入・更新する。

1. **新型 `SettlementGroup` / `ResolvedSettlementGroup`**（定義先: `src/city-editor/types/generationSettings.ts` または `src/city-editor/types/vector/generation.ts`）:
   - `ResolvedSettlementGroup`:
     `"capital" | "city" | "town" | "fort" | "monastery" | "caravanserai" | "trading_post" | "village" | "hamlet"`
   - `SettlementGroup`:
     `"auto" | ResolvedSettlementGroup`

2. **`GenerationSettings`（`src/city-editor/types/generationSettings.ts`）**:
   - `settlementGroup?: SettlementGroup` を追加する。新しい地図・単独起動時の既定値（未指定時）は `"auto"`。
   - 後方互換: 既存の `mode?: "city" | "fort" | "terrain"` は残置し、`settlementGroup` 未指定または `"auto"` かつ `mode === "fort"` の場合は `"fort"` として扱う。

3. **`VectorGenerationSettings`（`src/city-editor/types/vector/generation.ts`）**:
   - `settlementGroup?: ResolvedSettlementGroup` を追加する（解決済みの 9 種のいずれかを保持）。
   - 後方互換: 既存の `settlement?: "fort"` は残置する。`settlementGroup === "fort"` の生成時は `settlement: "fort"` も同時に書き出し、旧版文書（`settlement === "fort"` のみ保持）を読み込んだ場合は `settlementGroup: "fort"` として扱う。

4. **`VectorCityChoices`（`src/city-editor/generators/vector/generation/editorCity.ts`）**:
   - `settlementGroup?: SettlementGroup` を追加する（パネル未操作または既定時は `"auto"`）。

5. **`VectorCityDocument["context"]`（`src/city-editor/types/vector/document.ts`）**:
   - `settlementGroup?: ResolvedSettlementGroup` を追加し、解決結果を保持する。ユーザー選択値（`"auto"` を含む）は `context.requestedSettings.settlementGroup` に保存する。

6. **厳格バリデーション（`validation/*`）およびバージョン管理の更新**:
   CE meshless は未知キーや未登録モデル・人口不一致をすべて拒否する厳格検査を持つため、以下を**必須更新対象**とする。

   | ファイル | 現行の厳格検査（問題となる制約） | 必要な更新内容 |
   | --- | --- | --- |
   | `src/city-editor/generators/vector/validation/document.ts` | `value.context` の許可任意キーは `["bridgeSkewTier", "requestedSettings", "frameScale", "frameLimit"]` に限定（L260）。未知キーがあると `"Invalid vector document: context"` で失敗 | 任意キーに `"settlementGroup"` を追加し、`ResolvedSettlementGroup` の 9 値のいずれかであることを検証 |
   | `src/city-editor/generators/vector/validation/generation.ts` | `g.settings` の許可任意キー列挙に `settlement` のみあり（L114-118） | `g.settings` 任意キーに `"settlementGroup"` を追加（`ResolvedSettlementGroup` 検証） |
   | `src/city-editor/generators/vector/generation/wallShape.ts` | `vectorWallSettings()`（L267）が `s.settlement === undefined \|\| (s.settlement === "fort" && s.wall === "none" && s.castle !== undefined)` 以外を拒否 | `s.settlementGroup` の 9 種検証を追加し、`fort` 時は `wall === "none" && castle !== undefined`、`monastery`/`caravanserai`/`trading_post` 時は `wall === "none"`（囲壁・木柵は専用機構）を許容 |
   | `src/city-editor/types/vector/urban.ts`, `validation/urban.ts`, `validation/fabric.ts`, `urbanState.ts`, `urbanCapacity.ts`, `mapCrop.ts` | ① `u.algorithm` が `"vector-urban-v1"`〜`"v76"` 固定列挙（`validation/urban.ts` L174-251、`validation/fabric.ts` L86 `ALGORITHMS`）<br>② `b.kind === "housing"` は `ce-perimeter-house` 以外、`VECTOR_HOUSE_FLOOR_AREA`・`VECTOR_HOUSE_STOREYS`・`vectorHouseDwellings()` の固定寸法のみ許可（L139-149）<br>③ `u.settings` 任意キー限定（L253-257）、`u` 本体任意キー限定（L172: `parks,wells,growth`）<br>④ `u.report` 許可キー固定（L380-384）かつ `unplacedFacilities`/`reasons` 以外の全フィールドに `nonnegative(v)` 強制（L409-412）<br>⑤ `L427` 総和等式、`L432-440` ベースライン検証（`environment` 未復元）、`L550-588` の `allocateVectorResidents()` が第 4 引数へ常に `r.targetPopulation` を渡し、`urbanCapacity.ts` L54-61 が `sum === 0`（`required === 0`・住宅 0）時に `unplacedPopulation = 1` を返す。`mapCrop.ts` L651-718 も `targetPopulation` 渡しで `u.compound` 未同期 | ① **`VECTOR_URBAN_COMPOUND_ALGORITHM = "vector-urban-compound-v1"`** を `types/vector/urban.ts`・`urbanState.ts`・`validation/urban.ts`・`validation/fabric.ts`（L86 `ALGORITHMS`）へ登録（`vectorUrbanAlgorithm()` で `COMPOUND_ENABLED_GROUPS` 同期で返却）<br>② `L139-149` に支援小屋（`p.modelId.startsWith("compound-hut.")`）の規則（`b.storeys === 1`, `b.residentialShare === 1`, `b.floorFootprintMeters2` が `b.footprint` 面積と `1e-5` 以内で一致, `b.dwellings === 1`）を追加<br>③ `u.settings` へ任意キー `settlementGroup` を追加し、`u` 本体任意キーへ **`compound`**（型 `VectorUrbanCompound`: `{ group, housingTargetPopulation, entries: VectorUrbanCompoundEntry[] }`、各項目 `{ id, role, capacity, housed }`）と **`baseEnvironment`**（`VectorEnvironment`）を追加<br>④ **D6 案 A 採用**: `u.report` 任意キー（L383）に非負整数 `coreHousedPopulation` のみを追加。検証規則として **(a)** `entries[*].id` が `doc.placements`・`env.features`・`env.monasteries`・`env.inns` に実在すること、**(b)** 各 `0 <= housed <= capacity`、**(c)** `sum(entries.housed) === (r.coreHousedPopulation ?? 0)`、**(d)** `0 <= u.compound.housingTargetPopulation <= r.targetPopulation` かつ `coreUnplaced = r.targetPopulation - u.compound.housingTargetPopulation - (r.coreHousedPopulation ?? 0) >= 0` を強制（`u.compound` 不在時は `0`/`undefined`）<br>⑤ `L427` を `r.assignedPopulation + (r.coreHousedPopulation ?? 0) + r.unplacedPopulation + (r.outsideMapPopulation ?? 0) === r.targetPopulation`、`L432-440` に `u.baseEnvironment` 復元を追加。`urbanCapacity.ts` L54 に `sum === 0` 時 `unplacedPopulation = population` 防御ガードを入れ、`L554`/`L576` の `allocateVectorResidents()` 第 4 引数を `u.compound ? u.compound.housingTargetPopulation : r.targetPopulation`、未配置期待値を `allocation.unplacedPopulation + coreUnplaced` とする。`mapCrop.ts` L651-718 も削除地物分の `u.compound.entries` 除外・`outsideMapPopulation` 加算・`coreHousedPopulation` 再集計・`housingTargetPopulation` 渡しへ同期 |
   | `src/city-editor/services/io/vector/share.ts` | `validateShare()` が `recipe.skeleton`（L93-109）と `recipe.urban`（L159-171）の許可キーを厳格列挙、`vectorRecipe()`（L220-228）が `doc.environment` を巻き戻さない | `recipe.skeleton` 許可キーに `settlement`・`settlementGroup` を、`recipe.urban` 許可キーに `tanneryBends`・`settlementGroup` を追加。`vectorRecipe()` L220-228 で `u.baseEnvironment` 復元を行い `serializeVectorDocument(input)` と整合させる |
   | `src/city-editor/generators/vector/validation/environment.ts`, `types/vector/environment.ts`, `src/city-editor/generators/vector/monastery.ts`, `src/city-editor/generators/vector/inn.ts` | `monastery.ts` は `kind` が `["abbey", "friary", "orthodoxMonastery"]` 固定、`inn.ts` は `kind` 固定・`polygon` 頂点数 `<= 16`（L17）・水際検査、`validation/environment.ts`（L140-162）と `urbanState.ts`（L108-115 指紋対象）が新環境キーを未許可 | 拡張 *curia* フィールド／非キリスト教外観識別子（`monastery.ts`）、大型ハン・囲い場および頂点数上限拡張（`inn.ts` L17）、D9 用新規 `VECTOR_FEATURE_KINDS`・軍営/木柵/専用囲壁領域（`types/vector/environment.ts`・`validation/environment.ts` L140-162・`urbanState.ts` L108-115 指紋対象）を同時更新 |
   | `src/city-editor/generators/vector/generation/settingSupport.ts` & `docs/plan/data/ce-meshless-parity.json` | `settingSupport.test.ts` が `MESHLESS_SETTING_SUPPORT` と `ce-meshless-parity.json` の `"category": "setting"` 行の**完全一致**を検証 | 両ファイルに `"settlementGroup"` 行（`state: "equivalent"`）を同時追加 |

### 4.2 `"auto"` の解決規則と境界条件

`"auto"` を `ResolvedSettlementGroup` へ解決する純関数 `resolveVectorSettlementGroup()`（新設: `src/city-editor/generators/vector/generation/settlementGroup.ts`）を設ける。

#### (A) FMG 連携時（`settings.descriptor` がある場合）

1. `descriptor.burg.group` が既定 9 種のいずれかに一致する場合は、**原則そのまま採用する**。
2. カスタムグループ名（ユーザーが FMG の `Burgs -> Configure Groups` で定義した独自グループ名）または空文字の場合は、次の順序でフォールバック判定する。
   1. `burg.capital === true` → `"capital"`
   2. `burg.citadel && !burg.walls && !burg.plaza && !burg.port && pop <= 1500` → `"fort"`
   3. `burg.temple && !burg.walls && !burg.plaza && !burg.port && pop <= 1000` → `"monastery"`
   4. `!burg.port && burg.plaza && pop <= 1000 && hasAnyBiomeTag(descriptor, ["desert", "nomadic", "scrub"])` → `"caravanserai"`
   5. `burg.plaza && pop <= 1000 && hasAnyBiomeTag(descriptor, ["forest", "wetland", "cold", "mountain"])` → `"trading_post"`
   6. `pop >= 5000` → `"city"`
   7. `pop <= 100 && !burg.plaza` → `"hamlet"`
   8. `pop <= 2000 && !burg.walls` → `"village"`
   9. それ以外 → `"town"`

   - ※ 2〜8 の `pop` はすべて **CE 実人口（人）**（`descriptor.burg.population`）である。2・3・4・5 の上限閾値（`1500` / `1000`）を既定設定時の FMG 既定上限（`fort: 1000`, `monastery`/`caravanserai`/`trading_post: 800`）よりやや緩めているのは、カスタムグループや `populationRate`/`urbanization` 非既定世界での砦・修道院・隊商宿・交易所を救済する意図による。また 6 番目（`pop >= 5000 → city`）は単一ブルグ情報のみを持つ CE 側では世界の全都市分布（FMG `city` の `percentile: 90`）を参照できないための実人口基準近似である。`descriptor.biome?.tags` が旧データで未設定の場合は 4・5 をスキップし 6〜9 へ進む。
   - ※ ユーザーが UI で `settlementGroup` を `"auto"` 以外へ明示変更した場合は、その明示選択が `descriptor.burg.group` より優先される（FMG 本体の `burg.group` データ自体は書き換えない）。

#### (B) 単独起動時（`settings.descriptor` が無い場合）

1. `settings.settlementGroup` が `"auto"` 以外の明示値ならそれを採用する。
2. `"auto"` の場合は以下の順で解決する（閾値は FMG 既定と揃え `hamlet` 上限を `100` 人に統一）。
   1. 既存互換の砦条件: `settings.mode === "fort"`、または `vectorFortChoice(settings)` が真（`config.features.citadel && !config.features.walls && targetPopulation <= FORT_MAX_POPULATION && plotFabric !== "burgage-village"`） → `"fort"`
   2. 沿道村落パターン: `settings.plotFabric === "burgage-village"` → `targetPopulation <= 100 ? "hamlet" : "village"`
   3. 市壁なし極小集落: `!settings.config.features.walls && targetPopulation <= 100` → `"hamlet"`
   4. 市壁なし村落: `!settings.config.features.walls && !settings.config.features.citadel && targetPopulation <= 2000` → `"village"`
   5. 大都市帯: `targetPopulation >= 5000` → `"city"`
   6. それ以外 → `"town"`

#### (C) 境界条件（人口 0・人口 2,000 超の村/小村・無道路集落・`capital`/`city` の特徴フラグ）

1. **人口 `0` / `1` 未満および `descriptor.burg.dwellings` の扱い**:
   - `populationPlan.ts`（L35-36）の `validPopulationSettings()` は `Number.isInteger(v.targetPopulation) && v.targetPopulation >= 1` を要求するため、`PopulationGenerationSettings.targetPopulation` には最小 `1` を維持する（UI の `population` 入力も最小 `1` へクランプまたは警告）。
   - 一方、特殊 4 種（特に `fort` の門前支援小屋 0 戸ケース）で「一般住宅需要が 0 戸」になる場合は、`compound/pipeline.ts`（`supportHuts.ts` および `doc.urban` 構築）側で `housingPopulation = 0`（および `requiredDwellings = 0`）を明示許容し、`getUrbanDwellings(0)` が `1` を返す点（`urbanDwellings.ts` L6）を回避する（`urban.ts` L330 と同じ `0` 分岐を適用）。また FMG 連携時の `descriptor.burg.dwellings`（都市一般住宅向けの必要戸数）は拠点複合体では使わず、`requiredDwellings = supportDwellings` とする。
2. **人口 `2,000` 超の `village` / `hamlet`**:
   - 現行の `editorCity.ts`（L76）および `urban.ts`（L276）は `plotFabric === "burgage-village" && population > VILLAGE_MAX_POPULATION`（`2000`）で `"urban-village-population"` 例外を投げる。
   - FMG 側での手動変更や人口倍率（`populationRate` / `urbanization`）等により高人口となった `village`（`descriptor.burg.group === "village" && population > 2000`）や、UI で人口 `> 2000` のまま `village` / `hamlet` を選択した場合、`handoffSettings.ts`（L31, L37）と同様に `walls === true` 時は `settings.walledVillagePlots ?? "burgage"`、非市壁時は `"compact-medium"`（都市モード扱い）へ安全側フォールバックし、診断メッセージ（例: `"village-population-fallback"`）を残して生成がクラッシュしないようにする。
   - UI 側（`VectorGenerationPanel.ts`）では `hamlet` 選択時に推奨上限 100 人、`village` 選択時に `burgage-village` 上限 2,000 人のツールチップ／注記を表示する。
3. **無道路／海路のみ集落（孤立島・海岸集落）での基準軸道路生成**:
   - FMG の離島などで `descriptor.roads` に陸路（`group !== "searoutes"`）が 0 本の場合、現行の `villagePlan.ts` は `layVillageStreet()`（L594）で海岸線に沿った通りを自動生成する。
   - 同様に `caravanserai` / `trading_post` / `monastery` で陸路 0 本の場合は、`layVillageStreet()` に倣い中心（または船着場背後の岸辺基準線）を通る短い基準軸道路（`origin: "automatic"`, 幅 `5 m`）を `compound/pipeline.ts` の工程 1（中核複合体配置前）で 1 本生成し、`rebuildRoadGraph()` および `joinVectorGenerationAnchors()` で道路グラフへ接続した上で、門前・大門・船着場をこの軸へ接続する。
4. **`capital`・`city` の特徴フラグ優先順位**:
   - `capital` で `citadel === false`（FMG の `burg.citadel === false` または単独起動で城オフ）の場合は、城塞を無理に建てず、代わりに大聖堂ランク引き上げ＋拡大市民広場＋王宮／庁舎（`civic` 内の主建築または特別 `palace` 施設）で首都らしさを表現する。
   - `city` で明示的に `burg.walls === false` またはユーザー操作で `config.features.walls === false` とされた場合は、その明示設定を尊重して開放都市（`wall: "none"`）とし、単独起動 `"auto"` の初期状態のみ `walls: true` を既定とする。
5. **貧民街（`wantsShanty`）および一般郊外帯（`openTownRing` / `raiseVectorRibbonLand`）の隔離と抑止**:
   - 現行の `shanty.ts`（`wantsShanty()`）は単独起動時に `doc.context.requestedSettings?.config?.features?.shanty`（`DEFAULT_SITE_CONFIG` 既定 `true`）を直接参照し、`approachBands.ts`（`openTownRing()` L20-30）は `settlement === "fort"` と `plotFabric === "burgage-village"` のみを除外し、`urban.ts`（L775）も `settlement !== "fort" && wantsShanty(doc)` のみを見ている。
   - 新構成では **特殊 4 種（`fort`・`monastery`・`caravanserai`・`trading_post`）は拠点複合体系パイプライン（`compound/pipeline.ts`）へ分離され、`raiseVectorShantyLand()`・`raiseVectorRibbonLand()`・`approachBands` 自体を一切呼び出さない**ため、設定値 `config.features.shanty` や `burg.shanty` が `true` でも貧民街・一般郊外帯が誤発動しない。
   - 都市・農村エンジン側では、`urban.ts` 内の農村モード（または `shanty.ts`）で `hamlet` の貧民街のみ抑止し、既存の `pipeline.ts` / `urban.ts` / `shanty.ts` / `approachBands.ts` に残っている旧 `settlement === "fort"` 特例分岐は Phase G2 の移行完了後に撤去する。

### 4.3 UI 連携（`VectorGenerationPanel.ts`・`VectorCitySettingsPanel.ts`）

#### (1) UI 項目の配置と双方向同期

- **生成パネル（`VectorGenerationPanel.ts`）**: `plotFabric` 付近に `settlementGroup` の `<select>`（`"auto"` および 9 種）を配置する。`"auto"` 選択時は解決先の名称を補助テキストで示す。
- **都市設定パネル（`VectorCitySettingsPanel.ts`）**: 同じ `input.settings.settlementGroup` を編集・同期するコントロールを置き、FMG 連携時（`linked() === true`）であっても「CE 側の解釈グループを上書きして検証」できるよう、`settlementGroup` 自体は `linked()` による強制無効化対象（`VectorCitySettingsPanel.ts` L769-781）に含めない。

#### (2) 選択肢の連動・既存箇所の更新・不整合項目の無効化

| 対象箇所 | 現行の挙動 | 更新内容 |
| --- | --- | --- |
| `VectorCitySettingsPanel.ts`（L793-802） | `citadel` 判定は `descriptor.burg.citadel` / `config.features.citadel` のみ、`WALL_SETTINGS` 無効化は `plotFabric === "burgage-village"` のみ | `fort` 解決時は `citadel` を強制有効（`castleControls` 有効化）・`WALL_SETTINGS` と `plaza`/`shanty` を無効化。`monastery`/`caravanserai`/`trading_post` 解決時は `WALL_SETTINGS` と一般 `plaza`/`temple`/`shanty` を無効化（生成器側も独立パイプラインによりこれらを使用しない） |
| `VectorGenerationPanel.ts`（L613-626） & `editorCity.ts`（L120, L131） | `wallPicked` 抑止条件が `villagePlots`（`plotFabric === "burgage-village"`）のみ | 都市市壁を持たない群（`fort`・`monastery`・`caravanserai`・`trading_post`・`hamlet`・`burgage-village` の `village`）すべてで `wall` 選択を無効化・`wallPicked` 抑止し、`wall: "none"` に固定 |
| `VectorGenerationPanel.ts`（L379 `skeleton`, L563-586 `develop`, L717-723 `refresh`） & `editorCity.ts`（L136） | `skeleton` ボタンが常時有効、`develop`/`refresh` および `editorCity.ts` L136 が `settlement === "fort"` を直接見て `fortHousehold()` を呼ぶ | 拠点複合体系群の選択時は `skeleton` ボタンを無効化（D7）。`develop` / `refresh` は `settlementGroup` 解決関数を通じて人口配分を決定し、拠点複合体系群で `develop` 押下時は `dispatchVectorGeneration()` 経由で `u.baseEnvironment` 含むベースライン復元＋`generateVectorCompound()` を再実行する経路へ刷新（※ `editorCity.ts` L136・`VectorGenerationPanel.ts` L572-574 の `fortHousehold` 切替は `COMPOUND_ENABLED_GROUPS` で `"fort"` を有効化する Phase G2 と同期） |

#### (3) ステータス欄の人口内訳表示（`showUrban`）

`VectorGenerationPanel.ts` の `showUrban()`（L510-560）で、特殊 4 種については一般戸数だけでなく**収容先別の内訳**を表示する。

- `fort`: `総人口` / `城郭内収容` / `城外軍営収容` / `門前支援小屋` / `未配置`
- `monastery`: `総人口` / `修道院内郭収容` / `外郭 curia 収容` / `門前・領民小屋` / `未配置`
- `caravanserai`: `総人口` / `隊商宿本館収容` / `第2宿・囲い場収容` / `管理・茶屋小屋` / `未配置`
- `trading_post`: `総人口` / `柵内商館・宿舎収容` / `柵外季節野営収容` / `柵外丸太小屋` / `未配置`

---

## 5. 全 9 種の `burg.group` 別 都市生成仕様マトリクスと詳細設計

### 5.1 全 9 種の共通比較表

| 項目 | `capital`（首都） | `city`（大都市） | `town`（町） | `fort`（砦） | `monastery`（修道院） | `caravanserai`（隊商宿） | `trading_post`（交易所） | `village`（村） | `hamlet`（小村） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **担当エンジン / 系統** | **都市・農村エンジン / ① 都市系**（`generation/pipeline.ts` → `urban.ts`） | **都市・農村エンジン / ① 都市系**（同左） | **都市・農村エンジン / ① 都市系**（同左） | **拠点複合体エンジン / ③ 拠点複合体系**（`compound/fortCompound.ts`） | **拠点複合体エンジン / ③ 拠点複合体系**（`compound/monasteryCompound.ts`） | **拠点複合体エンジン / ③ 拠点複合体系**（`compound/caravanseraiCompound.ts`） | **拠点複合体エンジン / ③ 拠点複合体系**（`compound/tradingPostCompound.ts`） | **都市・農村エンジン / ② 農村系**（`urban.ts` 内 `villagePlan.ts` 経路。※`walls && pop>1000` または `pop>2000` フォールバック時は ①都市系） | **都市・農村エンジン / ② 農村系**（`urban.ts` 内 `villagePlan.ts` 最小構成） |
| **適用条件・目安人口帯** | `capital: true`（制限なし、多くは 2,000〜50,000+） | 非首都・5,000 人〜 | 既定都市（通常 800〜5,000 人） | 〜1,000 人（`max: 1`）※超過時も収容可 | 〜800 人（`max: 0.8`） | 〜800 人（`max: 0.8`）、乾燥帯・草原 | 〜800 人（`max: 0.8`）、森林・湿地・寒冷・山岳 | 100〜2,000 人（`min: 0.1, max: 2`） | 〜100 人（`max: 0.1`） |
| **人口配分（中核収容 vs 支援小屋［1棟=1戸］）** | 城/王宮居住は城枠、他 100% 一般都市住宅 | 城居住除く 100% 一般都市住宅 | 城居住除く 100% 一般都市住宅 | **門前支援小屋 0〜4 戸**（0〜18 人、0〜8%帯） / 残余を **中核（砦郭内＋城外軍営）** へ収容 | **門前・領民小屋 0〜8 戸**（0〜36 人、0〜8%帯） / 残余を **中核（内郭＋外郭 *curia*）** へ収容 | **管理・茶屋小屋 0〜4 戸**（0〜18 人、0〜6%帯） / 残余を **中核（本館＋第2宿・囲い場）** へ収容 | **柵外丸太小屋 0〜6 戸**（0〜27 人、0〜8%帯） / 残余を **中核（柵内商館・宿舎＋柵外季節野営）** へ収容 | 100% 沿道農村トフト（`burgage-village`） | 100% 沿道農村トフト（1 列・最小規模） |
| **敷地サイズ算出** | `meshlessCityRadius` ＋王宮/城＋大広場・施設面積 | `meshlessCityRadius` ＋城＋施設面積（`walledScale`） | `meshlessCityRadius` ＋城＋施設面積 | **実効郭収容面積＋軍営面積＋最小門前地**（`fortHousehold` 基準の市街地拡張を廃止） | **修道院本体（`~3,870 m²`）＋拡張 *curia*（`~3,000–12,000 m²`）＋門前小作帯** | **専用ハン敷地（`1,225–4,875 m²`）＋囲い場＋給水地** | **木柵郭（`1,225–4,900 m²`）＋船着場＋野営地** | `villageHalfExtentMeters` / 街道沿い展開（円敷地不使用） | `villageHalfExtentMeters`（最小 120〜200 m、1 ブロック程度） |
| **市壁・堀・防壁** | 原則石造市壁（二重市壁・稜堡対応）、堀あり可 | 既定石造市壁（明示オフ時は尊重。片岸時は `riverBankWall`） | `walls` 設定に従う（1,500 人以上石、未満木） | **都市市壁なし（`wall: "none"`）**。城自体の幕壁/木柵/稜堡＋堀＋外郭防柵（専用環境データ。D9） | **都市市壁なし**。修道院 *curia* 囲壁（専用環境データ。`detectWallWaterViolations` 拡張で水際検査。D9） | **都市市壁なし**。隊商宿の無窓外壁・隅塔・強化大門 | **都市市壁なし**。木柵（`KitWall` timber）＋隅櫓（`KitTower` watch）（専用環境データ。D9） | 市壁なし（`walls && pop > 1000` の特例のみ `walledVillagePlots`［既定 `burgage`］） | 常に市壁なし |
| **主役施設・骨格配置** | 城（または王宮/庁舎）＋大広場＋大聖堂（tier 4〜5）＋ギルド群 | 城＋中核広場＋聖堂（tier 3〜4）＋商業街・港 | 城（任意）＋広場＋教会（tier 1〜3）＋工房 | **主役＝砦（`castleKit`＋外郭＋軍営）**。`fortKeepsToItsBank`（単独起動時も適用）で不要な架橋を禁止 | **主役＝修道院複合体（`monasteryLayout.ts` 拡張版）**。街道接点（無道路時は基準軸自動生成） | **主役＝隊商宿複合体（`compound/caravanseraiCompound.ts`）**。主要街道（無道路時は基準軸）に直結 | **主役＝木柵交易所郭＋船着場（`compound/tradingPostCompound.ts`）**。水際または街道交点（無道路時は基準軸）に配置 | 街道交差点＋小教会＋墓地＋`villageGreen`（任意） | 交差点（または単路）＋小礼拝堂（`temple: true` 時のみ） |
| **街路・区画パターン** | `compact-medium-v2` / `burgage-dense` | `compact-medium-v2` / `burgage-dense` | `compact-medium`（FMG 連携既定）/ `compact-medium-v2` / `burgage-dense`（注: §5.2.5） | 一般都市区画を生成しない（軍道・練兵場・軍営配列） | 一般都市区画を生成しない（*curia* 内配置＋門前数戸＋耕牧地） | 一般都市区画を生成しない（中庭＋囲い場＋小バザール列） | 一般都市区画を生成しない（柵内中庭＋柵外野営配列） | `burgage-village`（街道両側トフト＋裏小路、1〜2 列） | `burgage-village` 最小構成（`tier: 1` のみ、`tier: 2`・裏小路・`villageGreen` なし） |
| **施設プログラム・`civic`** | `buildPopulationFacilityRequests()` 全種＋`civic`（王宮/大広場・大聖堂・ギルド会館・市場日） | `buildPopulationFacilityRequests()` 全種＋`civic`（広場・教会・市場日） | `buildPopulationFacilityRequests()`＋`civic`（規模相応） | **一般都市工房オフ**。軍事支援のみ（郭内設備＋門前鍛冶/小宿）。**一般教区教会・一般広場なし** | **一般都市工房オフ**。修道院内自給設備＋修道院墓地のみ。**一般教区教会・一般広場・二重墓地なし** | **経済/交通量非依存で専用生成**。付属設備は蹄鉄工・浴場・給水場・小バザール。**欧州教会・市場十字架なし** | 倉庫・商館・船着場・鍛冶・桶屋・季節野営のみ。**欧州教会・市場十字架なし** | 農村適応最小セット（鍛冶・宿・製粉）＋小教会・墓地 | 施設 0〜1 軒（鍛冶または水車のみ）＋小礼拝堂（`temple: true` 時） |
| **3D / MV 資産** | `castleKit`, `catalogue:basilica-temple`, `town-church-*`, `opusGuildHouse`, `opusWorkhome`, `townWalls` | 同左（規模に応じ `town-church-large` / `collegiate`） | `castleKit`, `town-church-parish`, `village-chapel`, `opusWorkhome` | `castleKit`, `createGarrisonBuilding`（`barracks`/`command`/`service`/`magazine`）, 新規汎用軍用天幕・支援小屋 | `createMonastery`（`abbey`/`friary`/`orthodoxMonastery`）, 拡張 *curia* 付属棟, 非キリスト教外観プロファイル（`friaryMeshes.ts`） | `createCourtyardLodging` 拡張（`facilityMeshes.ts` 接続）, 固定寸オプション `balkan-caravanserai`, 新規囲い場・モスクキオスク | `castleKit`（`KitWall` timber 木柵＋`KitTower` watch 隅櫓）, 新規商館・大型倉庫・桟橋・汎用野営テント | `villageFarmstead`（longhouse / cottage / barn, `village-cottage` 相当）, `village-chapel` | 簡素コテージ中心（`villageFarmstead` 小区画）、`village-chapel`（任意） |

> **水域・橋梁の共通不変条件**: 全 9 種を通じ、河川横断橋は `src/utils/bridgeSkewPolicy.ts` の角度上限（`BRIDGE_SKEW_PREFERRED_DEGREES = 10°`, 古代・中世 石造 `15°` / 木造 `20°`, 近世 `25°`, 近代 `30°`、`BRIDGE_SKEW_MAX_DEGREES = 30°`）を超えないこと。また都市市壁（`role === "wall"`）および拠点複合体の専用囲壁（修道院 *curia* 囲壁・交易所木柵・砦外郭防柵、D9 採用）は非河川水域（海・湖）の内側へ `2.0 m` を超えて張り出さず、河川に沿って水中を走らないこと（`src/city-simulator/core/ceImportVerify.ts` の `detectWallWaterViolations` で自動検証）。

---

### 5.2 特殊 4 種の空間ゾーニングと詳細設計

#### 5.2.1 `fort`（砦）

##### (a) 空間ゾーニング

```mermaid
flowchart LR
  Approach["街道アプローチ（橋は bridgeSkewPolicy 準拠）"] --> GatePost["門前支援帯（番小屋・馬繋場・支援小屋 0〜4戸）"]
  GatePost --> Moat["堀・外濠（castle.moat）と架橋"]
  Moat --> OuterBailey["外郭（Outer Bailey: 兵舎・厩舎・鍛冶・倉庫・製パン/厨房）"]
  OuterBailey --> InnerWard["内郭（Inner Ward: 主塔 keep・大広間・指揮官棟・礼拝堂・井戸）"]
  GatePost -. "郭収容超過時のみ展開" .-> Camp["城外軍営（Barrack Compound / Military Camp: 兵舎・汎用軍用天幕列）"]
```

##### (b) 現行の収容矛盾の解消と新収容式

現行 `castle.ts`（L41, L48）では `TARGET_AREA = { tiny: 1800, small: 4000, standard: 9000, large: 18000 }` と `GARRISON_M2 = 30` から単純算出した場合、郭サイズごとの上限は **60 / 133 / 300 / 600 人** となる。さらに `castleCourt.ts`（L12, L28, L32）および `castle.ts`（L269）の実幾何計算では、以下が生じる。

- `tiny`（`1,800 m²`、一辺 `~42.4 m`）は幕壁内引き `CASTLE_CURTAIN_INSET_METERS = 8 m`（片側 `8 m`、両側 `16 m`）と通路 `COURT_WALK_METERS = 2 m`（片側）＋壁厚分を引くと中庭一辺が `~18–22 m` となり、`RANGE_MIN_COURT_METERS = 30 m` 未満のため**幕壁沿いの兵舎レンジ（`curtain-range-*`）が 1 棟も配置されない**。
- `small`（`4,000 m²`、一辺 `~63.2 m`）でも中庭一辺は約 `39–43 m` で、レンジ配置上限 `COURT_BUILT_SHARE = 0.35`（`~530 m²`）と主塔・大広間を除く実効兵舎床面積は限定される。

この算術矛盾を解消するため、現行の `FORT_GARRISON_SHARE = 0.54` および「残り 46% を一般住宅とする」方式を廃止し、**非循環の 1 パス手順による 3 層収容方式**へ改定する。なお、女性（18%）・高齢者（10%）は外郭の職人/家政宿舎・城外軍営の従軍家族区画・門前支援小屋に居住する位置づけとする（§3.1(2)）。

1. **工程 1 — 門前支援小屋上限の決定（`supportDwellings`, `P_support`）**:
   - 支援小屋は **1 棟＝1 戸（`dwellings: 1`）** とし、上限戸数を単調非減少式 `supportDwellings = Math.min(4, Math.floor((Math.max(0, targetPopulation) * 0.08) / URBAN_DWELLING_SIZE))`（`URBAN_DWELLING_SIZE = 4.5`：`0〜56` 人で `0` 戸、`57〜112` 人で `1` 戸、`113〜168` 人で `2` 戸、`169〜224` 人で `3` 戸、`225` 人以上で最大 `4` 戸）とする。人数換算は `P_support = Math.min(targetPopulation, Math.round(supportDwellings * URBAN_DWELLING_SIZE))`（`0〜18` 人、全人口の `0〜8%` 帯）。一般住宅街区は作らない。
2. **工程 2 — 城郭サイズ（`CastleSize`）の選定と配置**:
   - 残余目標人口 `P_core_target = Math.max(0, targetPopulation - P_support)` と地形余裕から `CastleSize` を一意に決定する（`<= 60`: `tiny`, `<= 150`: `small`, `<= 350`: `standard`, `> 350`: `large`［用地余裕あり時。不可なら収まる最大サイズへ降格］）。決定後に城郭と郭内建物を配置する。
3. **工程 3 — 砦郭内・外郭の実収容人数確定（`P_castle`）**:
   - `castleCourt.ts` で実際に配置された郭内居室建物（`barracks`・`service` レンジ・`great_hall` 上層等）の**実フットプリント面積合計 `A_quarters`** に階数係数 `storeys`（`motte-bailey` は `1`、中世石造 `barracks` および近世 `bastion-citadel` 兵舎は `2`）を掛け、兵員 1 人あたり床面積 `BARRACKS_M2_PER_SOLDIER = 12 m²` で割って `castleCapacity = Math.floor((A_quarters * storeys) / 12)` を算出する（概算目安：`tiny: 20〜40人`, `small: 60〜120人`, `standard: 150〜300人`, `large: 300〜600人`）。実収容人数は `P_castle = Math.min(P_core_target, castleCapacity)` とし、`u.compound.entries` へ `{ id: "feature:castle", role: "castle", capacity: castleCapacity, housed: P_castle }` を記録する。
4. **工程 4 — 城外軍営の展開（`P_camp`）と過不足の計上**:
   - 残余 `P_camp_target = Math.max(0, P_core_target - P_castle)` に対し、街道沿いの平坦地（`fortKeepsToItsBank` で渡河橋なし時は自岸内限定）へ軍用兵舎棟（`createGarrisonBuilding({ kind: "barracks" })`, `18 × 8 m × 2階` → 1 棟容量 `24` 人）と汎用軍用天幕（1 基容量 `8` 人）を配置し、実配置できた合計収容人数を `P_camp`（各配置物を `role: "camp"` として `u.compound.entries` へ登録）とする。
   - `coreHousedPopulation = P_castle + P_camp`。もし地形・水域制約で軍営が `P_camp_target` 全員を収容し切れなかった場合、その不足分は `unplacedPopulation`（`reasons` に `"compound-capacity"`）へ計上し、D6 の総和等式を厳守する。支援小屋は `compound/supportHuts.ts` が `supportDwellings` 戸を配置する。

##### (c) `fortCompound.ts`・`castleChoice.ts`・単独起動河川の整理

- **`vectorCastleChoice()` の強制適用**: `settlementGroup === "fort"` の場合、`descriptor.burg.citadel` や `config.features.citadel` の真偽にかかわらず必ず城塞を生成する。また `FORT_MAX_POPULATION = 1000` は `"auto"` 判定時の目安に留め、明示的に `settlementGroup === "fort"` が選ばれた場合は 1,000 人超でも動作させる（`editorInput.ts` L154 の `garrisonCastleSize` とも連動）。
- **`fortKeepsToItsBank()` の単独起動対応**: 現行（`castleChoice.ts` L75-76）は `!!site?.descriptor` を前提としている。単独起動（`!site?.descriptor`）かつ河川がある場合でも、渡河橋（`site.crossings` や有効な橋梁）を持たない `fort` は対岸へ郭や軍営を広げないよう条件を統一する。
- **不要工程の構造的排除**: `compound/fortCompound.ts`（`generateVectorCompound()` 経由）は、`buildPopulationFacilityRequests()`、`civic.ts` の一般広場・一般教区教会（礼拝は城内 `chapel`、墓地は城外の軍用墓地 1 か所のみ）、`raiseVectorShantyLand()`、`raiseVectorRibbonLand()`、`pipeline.ts` の `"civic-centre-unplaced"` 診断を**最初から実行しない**。

---

#### 5.2.2 `monastery`（修道院）

##### (a) 空間ゾーニング

```mermaid
flowchart TD
  Road["街道・門前アプローチ（無道路時は基準軸自動生成）"] --> Gatehouse["外郭門番所（Gatehouse）と門前支援小屋（0〜8戸）"]
  Gatehouse --> Curia["外郭 *curia*（囲壁で囲む: 巡礼宿坊・施療院・厨房・醸造・納屋・水車・墓地）"]
  Curia --> InnerCloister["内郭（聖堂・回廊・参事会場・食堂・寮・写字室）"]
  Curia --> Garden["薬草園・果樹園・養魚池"]
  Curia --> Farmland["周囲の修道院領耕地・牧草地・林地（landUse）"]
```

##### (b) `monasteryLayout.ts` 実寸法に基づく設計とバイパス

- **実寸法の確認**: `monasteryLayout.ts`（L75-95, L385-395）の `cloisterProgram("abbey", 1)` が生成する修道院本体は **`62 × 47.5 m`（`2,945 m²`）**、余白 `margin = 5 m` を含めた最小トリミング敷地は約 **`72 × 54 m`（`~3,870 m²`）** である（※ `100 × 90 m` は `friary.ts` のプレビュー関数 `monasteryPreviewPlan` が入力として渡すリングの寸法であり、プログラム本体の面積ではない）。
- **`monasteryCountFor()` と `religiousHousesFor()` のバイパス**:
  - `settlementGroup === "monastery"` では、`monasteryCountFor(dwellings, period)`（`< 250` 棟で `0` を返すルール）をバイパスし、最低 1 棟の修道院複合体を `site.center` 付近の主街区へ確実に予約・配置する。
  - また `religiousHousesFor(faith, period)`（`src/data/civilizationTraditions.ts` L605-616）は `classicalAntiquity`（`lateAntiquity` 未満）、`protestant`、および非キリスト教信仰（イスラーム・仏教/東洋・多神教等）に対して `[]` を返すため、`settlementGroup === "monastery"` 時はこれもバイパスし、常に 1 棟以上の宗教複合体を生成する。
- **収容式と規模拡大（*curia* 拡張）**:
  1. **門前・領民小屋（1 棟＝1 戸）**: `supportDwellings = Math.min(8, Math.floor((Math.max(0, targetPopulation) * 0.08) / URBAN_DWELLING_SIZE))`（`0〜8` 戸、`0〜36` 人、全人口の `0〜8%` 帯、`800` 人時 `4.5%`）、`P_support = Math.min(targetPopulation, Math.round(supportDwellings * URBAN_DWELLING_SIZE))`。
  2. **内郭収容（`P_inner`）**: 修道院本体（`62 × 47.5 m` 基盤）の寮（`dormitory`）・修道房の床面積 ÷ `10 m²/人` で `innerCapacity`（標準 `60〜80` 名、大規模修道院で最大 `120` 名）を算出し、`P_inner = Math.min(targetPopulation - P_support, innerCapacity)`（`role: "monasteryInner"`）。
  3. **外郭 *curia* 収容（`P_curia`）**: 残余 `P_curia_target = Math.max(0, targetPopulation - P_support - P_inner)` に応じ、外郭 *curia*（全体敷地面積 `~6,000〜16,000 m²`）へ平修士宿舎（1 棟容量 `30` 名）・巡礼宿坊 *hospitium*（1 棟容量 `40` 名）・施療院／救貧院（1 棟容量 `25` 名）を段階配置し、実配置合計を `P_curia`（`role: "monasteryCuria"`）とする。あわせて厨房／製パン／醸造棟・大型納屋・水車（河川近接時）・薬草園・果樹園・修道院墓地を収める。
  4. `coreHousedPopulation = P_inner + P_curia`。地形・水域制約で *curia* に収まり切らない不足分は `unplacedPopulation`（`reasons` に `"compound-capacity"`）へ計上する。
  - 外郭 *curia* を囲む囲壁は都市市壁（`role: "wall"`）とはせず専用環境データ（`env.monasteries[*].curiaWall`）として保持し、`ceImportVerify.ts` の `detectWallWaterViolations()` 拡張対象に含めて**水域へ張り出さない**ことを保証する（D9）。周囲は `raiseVectorLandUse()` による農地・牧草地にする。
- **非キリスト教圏・プロテスタント外観切替と都市工程の排除**:
  - 非キリスト教圏やプロテスタント圏の 3D 外観は、`monastery.ts`（`Monastery` 型への文化・外観プロファイル識別子の追加）と `src/city3d/three/friaryMeshes.ts` で中庭・僧房群の平面をベースに屋根・塔形状・壁仕上げを切り替える（古典古代は周柱式聖域・バシリカ風、イスラーム圏はアーチ中庭＋ドーム小堂等）。
  - `compound/monasteryCompound.ts`（`generateVectorCompound()` 経由）は `civic.ts` の一般教会・一般広場・単独墓地、`pipeline.ts` の `"civic-centre-unplaced"`、`buildPopulationFacilityRequests()`、`shanty.ts` / `approachBands.ts` の貧民街・一般郊外リボンを**一切呼ばない**ため、二重教会・二重墓地・貧民街の誤配置は構造的に発生しない（墓地は修道院 *curia* 内の墓地のみ、門前小屋は `compound/supportHuts.ts` が配置）。

---

#### 5.2.3 `caravanserai`（隊商宿）

##### (a) 空間ゾーニング

```mermaid
flowchart TD
  TradeRoad["主要街道（無道路時は基準軸自動生成。外周を無窓外壁・隅塔で防衛）"] --> Portal["単一の強化大門（Vaulted Gate）"]
  Portal --> Courtyard["夏季用中庭（アーケード周囲に宿房・商品倉庫、中央にキオスク/水盤）"]
  Courtyard --> WinterHall["冬季用ヴォールト大厩舎・荷駄獣収容翼"]
  TradeRoad -. "門前・隣接" .-> Corral["付属隊商囲い場（Corral）・給水池・小バザール・蹄鉄工"]
  Corral -. "大規模時（300〜800人）" .-> SecondHan["第2ハン（または拡張中庭）と管理人小屋（0〜4戸）"]
```

##### (b) `gateInnPlacement.ts` からの分離と専用生成経路

- **既存制約との切り離し**:
  - `gateInnPlacement.ts`（L25, L27）は `MAX_COURT_M2 = 1400`, `RING.caravanserai = 7.5` のため最大外形が **`~60.1 × 46.1 m`（`~2,772 m²`）** に制限されており、かつ `fits()`（L237）が `site.insideTown(point)` を拒否して城外・街外専用となっている。また `balkan-caravanserai`（`42-caravanseraisModels.ts`）は `34 × 30 m` 固定寸法の個別モデルであり、現行 CE 3D 描画経路（`renderData.ts` → `scene3d.ts` → `src/city3d/three/facilityMeshes.ts`）では `LODGING_VARIANTS`（`createCourtyardLodging`）のみが接続されている（なお `src/dungeon-editor/core/gen/caravanserai.ts` は 2D 屋内 `LayoutPlan` 生成器である）。
  - したがって、`settlementGroup === "caravanserai"` では `gateInnPlacement.ts` や `inns.ts` ではなく拠点複合体系パイプライン配下の **`compound/caravanseraiCompound.ts`** を用い、**経済データ（`descriptor.economy`）および街道交通量（`road.traffic`）に一切依存せず**、集落の中心付近（主要街道沿い。無道路時は基準軸道路を生成し `doc.connections` へ接続）に隊商宿複合体を無条件に生成する。
- **収容式・規模・配置・3D 接続**:
  1. **管理人・茶屋小屋（1 棟＝1 戸）**: `supportDwellings = Math.min(4, Math.floor((Math.max(0, targetPopulation) * 0.06) / URBAN_DWELLING_SIZE))`（`0〜4` 戸、`0〜18` 人、全人口の `0〜6%` 帯、`800` 人時 `2.3%`）、`P_support = Math.min(targetPopulation, Math.round(supportDwellings * URBAN_DWELLING_SIZE))`。
  2. **本館ハン収容（`P_main`）**: 残余目標 `P_core_target = Math.max(0, targetPopulation - P_support)` に応じ、小規模 `35 × 35 m`（`1,225 m²`, 容量 `80` 名）、標準 `55 × 50 m`（`2,750 m²`, 容量 `200` 名）、大型 `75 × 65 m`（`4,875 m²`, スルタン・ハン相当, 容量 `380` 名）を選定・配置し、`P_main = Math.min(P_core_target, mainCapacity)`（`role: "caravanseraiMain"`）とする。
  3. **第 2 ハン・付属隊商囲い場収容（`P_annex`）**: 残余 `P_annex_target = Math.max(0, P_core_target - P_main)` がある場合（概ね 380 人超）、第 2 ハン（容量 `200`〜`380` 名）および付属隊商囲い場（corral 幕営区画、1 区画容量 `40` 名）＋給水池＋小バザールを配置し、実配置合計を `P_annex`（`role: "caravanseraiAnnex"`）とする。
  4. `coreHousedPopulation = P_main + P_annex`。収まり切らない不足分は `unplacedPopulation`（`reasons` に `"compound-capacity"`）へ計上し、`site.domain` を必要な矩形領域へ拡張して `inn.ts` および `mapCrop.ts` の境界検査と整合させる。
  - 3D 表現は **`createCourtyardLodging()`（`src/buildings/facilities/siteFacilities.ts`）の拡張**（可変寸法、中央水盤・キオスク礼拝堂・冬季大厩舎翼・囲い場）を主軸として `facilityMeshes.ts` で描画し、中〜小型やバルカン／オスマン系文化では固定寸法（`34 × 30 m`）の `balkan-caravanserai` を選択肢として `facilityMeshes.ts` へ接続できるようにする。
  - 拠点複合体系パイプラインとして実行されるため、都市側の `civic.ts`（欧州式教区教会・一般墓地・市場十字架 `vectorCrossTown`）・`pipeline.ts`（`"civic-centre-unplaced"`）・`burgage-village` 農村トフト・`shanty.ts`・`approachBands.ts` は実行されない。

---

#### 5.2.4 `trading_post`（交易所）

##### (a) 空間ゾーニング

```mermaid
flowchart LR
  Water["河川・湖岸・海岸（ある場合）"] --> Quay["木造桟橋・船着場・荷揚場"]
  Quay --> Palisade["木柵＋隅櫓の交易所郭（商館・大型倉庫群・宿舎・鍛冶・桶屋・備蓄庫）"]
  Road["街道・踏み分け道（無道路時は基準軸自動生成）"] --> Palisade
  Palisade --> CampGround["柵外空地（季節交易民の野営テント列・資材置場・丸太小屋 0〜6戸）"]
```

##### (b) 生成仕様と資産選定

- **立地軸**: 水運（河川・湖・海岸）がある場合は乾いた岸辺に木造桟橋・荷揚場を設け、背後に木柵郭を配置する。内陸の場合は主要街道・小道（`trails`）交点（無道路時は基準軸道路）に配置する。
- **木柵郭の構成（`compound/tradingPostCompound.ts`）と収容式**:
  - 一辺 `35〜70 m` の方形〜多角形の木柵（壁体・隅櫓は石造専用の `townWalls.ts` ではなく、木柵表現を持つ **`castleKit.ts` の `KitWall`［`material: "timber"`］＋ `KitTower`［`kind: "watch"`］** をベースに構成。都市市壁 `role: "wall"` にはせず専用環境データとして保持し、`detectWallWaterViolations()` の拡張対象に含めて水域へ張り出させない。D9）で中庭を囲み、内部に商館兼支配人宅・大型倉庫（1〜3 棟）・労務者／警備宿舎・鍛冶場・桶屋（`cooperage`）・備蓄庫を置く。
  1. **柵外丸太小屋（1 棟＝1 戸）**: `supportDwellings = Math.min(6, Math.floor((Math.max(0, targetPopulation) * 0.08) / URBAN_DWELLING_SIZE))`（`0〜6` 戸、`0〜27` 人、全人口の `0〜8%` 帯、`800` 人時 `3.4%`）、`P_support = Math.min(targetPopulation, Math.round(supportDwellings * URBAN_DWELLING_SIZE))`。
  2. **柵内収容（`P_stockade`）**: 商館・支配人宅（容量 `20` 名）＋労務者／警備宿舎（1 棟容量 `24` 名 × `1〜6` 棟、最大計 `164` 名）の実配置合計を `stockadeCapacity` とし、`P_stockade = Math.min(targetPopulation - P_support, stockadeCapacity)`（`role: "stockade"`）。
  3. **柵外季節野営収容（`P_camp`、`coreHousedPopulation` へ計上）**: 残余 `P_camp_target = Math.max(0, targetPopulation - P_support - P_stockade)` に対し、季節交易民の汎用野営テント（1 基容量 `8` 名。16 世紀王室用の `TUDOR_LODGING` は流用しない）と仮設交易小屋（1 棟容量 `16` 名）＋資材置場を配置し、実配置合計を `P_camp`（`role: "seasonalCamp"`）とする。季節野営は一時滞在収容であり一般恒久住宅ではないため、`fort` の城外軍営と同じく **`coreHousedPopulation`（`P_stockade + P_camp`）へ計上**する。
  4. 収まり切らない不足分は `unplacedPopulation`（`reasons` に `"compound-capacity"`）へ計上する。丸太小屋は `compound/supportHuts.ts` が配置する。
- **構造的排除**: 拠点複合体系パイプラインとして実行されるため、`burgage-village` 農村トフト、石造市壁、一般教区教会・一般墓地・市場十字架・`civic-centre-unplaced` 警告、一般都市工房群（`buildPopulationFacilityRequests()`）、`shanty.ts` / `approachBands.ts` はそもそも呼び出されない。

---

#### 5.2.5 一般集落 5 種（`hamlet`, `village`, `town`, `city`, `capital`）の差別化仕様

| 群 | 区画・街路・施設・視覚表現の差別化ポイント |
| --- | --- |
| `hamlet`（小村、〜100 人） | `burgage-village` を基礎としつつ、**第 1 列トフト（`tier: 1`）のみ**に制限（`tier: 2` の 2 列目ブロック・裏小路・`layVillageLanes` を生成しない）。`villageGreen` なし。`civic` は人口 50 人未満で教会・広場を省略可（`temple: true` 時のみ最小 `village-chapel`）。施設要求 0〜1 軒（鍛冶または水車のみ）。 |
| `village`（村、100〜2,000 人） | 現行の `burgage-village`（`villagePlan.ts`）を標準とする。街道両側のトフト（`villageFarmstead`, `"village-cottage"` 相当）＋裏小路、`villageGreen`、小規模教会（`village-chapel`）・墓地、村向け施設。`walls && pop > 1000` 特例時のみ `burgage`（市壁内短冊区画）、`pop > 2000` 時は §4.2(C)2 のフォールバックを適用。 |
| `town`（町、既定都市） | 標準の中世都市。現行実装では FMG 連携（`vectorHandoffSettings()` L30）が `"compact-medium"`、単独起動初期状態（`vectorStandaloneSettings()` L58）が `"compact-medium-v2"`、CE ページ初期値（`CityEditorPage.ts` L1603）が `"burgage-dense"` となっている。本書では既存ベンチマークと視覚品質の両立のため、明示選択が無い場合の既定は FMG 連携・単独とも従来の入口値を尊重しつつ（または Phase G5 で `"compact-medium-v2"` / `"burgage-dense"` へ統一検討）、単一市壁・標準 `civic`（広場＋`town-church-parish` 等＋英語圏ギルドホール）・`buildPopulationFacilityRequests()` 全種を適用する。 |
| `city`（大都市、5,000 人〜） | 市壁ありを標準とするが、FMG `burg.walls === false` またはユーザー明示の `config.features.walls === false` 時は開放都市を尊重する。`walledAreaShare` による壁外住宅帯・二重市壁（`townWallRings`）が自然に機能し、階数・建築密度・大聖堂ランク（`town-church-large` / `town-church-collegiate`）・複数ギルド会館を優先配置。 |
| `capital`（首都、`capital: true`） | `city` の上位仕様。`civic` の広場面積・聖堂ランクを最低 tier 3 以上へ引き上げ（大規模時は `town-church-collegiate` / `catalogue:basilica-temple`）。`citadel === true` 時は城郭（`palace_wing` / `great_hall` 重視）を配置し、`citadel === false` 時は `civic` 周辺に王宮／庁舎（`palace` 特別施設）＋拡大記念広場を配置して首都の格を保つ。幹線道路幅員強調とバービカン／記念門配置を強化。 |

---

## 6. 段階的実装計画・検証方針・City Simulator 互換・決めること

### 6.1 段階的実装計画（Phase G0〜G6）

`CityEditorPage.ts`・`meshlessCityPerformance.ts`・`BurgCityPreview.tsx` が呼ぶ `vectorHandoffSettings()` と、`editorInput.ts` / `urban.ts` 内の `plotFabric === "burgage-village"` 依存分岐が後続の独立パイプライン分離と衝突するため、ディスパッチャおよび拠点複合体系の骨格構築とあわせて **Phase G0** で整理する。

| Phase | 内容 | 対象主なファイル | 完了条件 |
| --- | --- | --- | --- |
| **G0** | 型定義・`"auto"` 解決関数（`resolveVectorSettlementGroup`）・ディスパッチャ（`dispatch.ts`＋段階移行用 `COMPOUND_ENABLED_GROUPS`、G0 では空集合、`urbanState.ts` の `vectorUrbanAlgorithm` と同期）・**拠点複合体共通オーケストレーター骨格（`compound/pipeline.ts`: `generateVectorCompound` と `validation/urban.ts` 準拠の `doc.urban` 出力契約［`vector-urban-compound-v1`・`u.compound.housingTargetPopulation` 分離・`u.baseEnvironment` 保持とベースライン巻き戻し・遅延 `landUse` 対応］）**・`editorInput.ts` の `burgage-village` 分岐整理・`validation/document.ts` / `generation.ts` / `urban.ts` / `fabric.ts` / `wallShape.ts` / `urbanCapacity.ts` / `mapCrop.ts` / `share.ts` の許可キー・アルゴリズム登録・切り出し/レシピ巻き戻し対応（※ `handoffSettings.ts` の返却値は G0 では非変更） | `generationSettings.ts`, `vector/generation.ts`, `vector/urban.ts`, `document.ts`, `settlementGroup.ts`（新設）, `dispatch.ts`（新設）, `compound/pipeline.ts`（新設）, `editorInput.ts`, `wallShape.ts`, `urbanState.ts`, `urbanCapacity.ts`, `mapCrop.ts`, `validation/document.ts`, `validation/generation.ts`, `validation/urban.ts`, `validation/fabric.ts`, `share.ts`, `vectorGenerationWorker.ts`, `vectorRecipeWorker.ts`, `meshlessCityPerformance.ts` | 既存全テスト（`handoffSettings.test.ts` 含む）が一切無修正でそのまま通過すること、`settlementGroup` 解決・ディスパッチ・`compound/pipeline.ts` 骨格（`u.baseEnvironment` 巻き戻し・`mapCrop.ts`・中核不足分離）・レシピ共有（`share.ts`）の新規単体テストが通過すること |
| **G1** | UI 対応（`VectorGenerationPanel.ts`, `VectorCitySettingsPanel.ts` の `settlementGroup` 選択・双方向同期・連動無効化・`skeleton` 無効化・`wallPicked`/`develop`/`refresh` 更新・ステータス内訳表示）・`i18n`・`settingSupport.ts` & `docs/plan/data/ce-meshless-parity.json` 更新（※ `fortHousehold` 切替は G2 同期） | `VectorGenerationPanel.ts`, `VectorCitySettingsPanel.ts`, `editorCity.ts`, `settingSupport.ts`, `ce-meshless-parity.json`, `i18n` | `settingSupport.test.ts` 通過、UI から全 9 種＋`"auto"` を選択・生成でき、不整合設定が無効化されること |
| **G2** | `fort` 独立化（`compound/fortCompound.ts` ＋ `compound/supportHuts.ts` 実装、`COMPOUND_ENABLED_GROUPS` へ `"fort"` 有効化、`FORT_GARRISON_SHARE = 0.54` 撤廃と `editorCity.ts` L136/`VectorGenerationPanel.ts` L572-574 の `fortHousehold` 切替、非循環 1 パス 3 層収容、単調式による門前支援 0〜4 戸［1 棟＝1 戸］、単独起動河川の `fortKeepsToItsBank` 拡張）、`validation/urban.ts` の `fort` 固有最終整合確認（`compound-hut.*` 等）、`handoffSettings.ts`・`handoffSettings.test.ts` の `fort` ケース更新、および**都市パイプライン側に散在していた旧 `settlement === "fort"` 打ち消し分岐の撤去** | `compound/fortCompound.ts`（新設）, `compound/supportHuts.ts`（新設）, `dispatch.ts`, `handoffSettings.ts`, `handoffSettings.test.ts`, `editorCity.ts`, `VectorGenerationPanel.ts`, `castleChoice.ts`, `castle.ts`, `castleCourt.ts`, `pipeline.ts`, `urban.ts`, `shanty.ts`, `approachBands.ts`, `validation/urban.ts` | 人口 50〜1,000 人の `fort` が `compound/pipeline.ts` 経由で生成され一般住宅街・一般教区教会が建たず、`validateVectorDocument` を通過すること |
| **G3** | `monastery` 独立化（`compound/monasteryCompound.ts` 実装、`COMPOUND_ENABLED_GROUPS` へ `"monastery"` 有効化、`monasteryLayout.ts` 部品再利用＋実寸法 `62 × 47.5 m` 基盤の *curia* 拡張と収容式、非キリスト教/古典古代/プロテスタント対応、無道路時基準軸、`src/city-editor/generators/vector/monastery.ts` / `validation/environment.ts` / `handoffSettings.test.ts` 更新） | `compound/monasteryCompound.ts`（新設）, `dispatch.ts`, `handoffSettings.ts`, `handoffSettings.test.ts`, `monasteryLayout.ts`, `monasteries.ts`（共通部品供給）, `src/city-editor/generators/vector/monastery.ts`, `validation/environment.ts` | 人口 50〜800 人・非キリスト教/古典古代/プロテスタントを含む `monastery` で都市市街化を通らず修道院複合体が建ち、`validateVectorDocument` 通過 |
| **G4** | `caravanserai`・`trading_post` 独立化（`compound/caravanseraiCompound.ts`, `compound/tradingPostCompound.ts` 実装、全 4 種移行完了に伴い `COMPOUND_ENABLED_GROUPS` 撤去、経済・交通量非依存の隊商宿複合体、木柵＋倉庫＋船着場＋季節野営、無道路時基準軸、`src/city-editor/generators/vector/inn.ts` / `mapCrop.ts` / `ceImportVerify.ts`［専用囲壁リングの `detectWallWaterViolations` 拡張］/`handoffSettings.test.ts` 更新） | `compound/caravanseraiCompound.ts`（新設）, `compound/tradingPostCompound.ts`（新設）, `dispatch.ts`, `handoffSettings.ts`, `handoffSettings.test.ts`, `mapCrop.ts`, `src/city-editor/generators/vector/inn.ts`, `ceImportVerify.ts` | 経済オフ・交通量 0 の単独起動・離島でも隊商宿・交易所が専用構成で生成され、*curia* 囲壁・木柵が水際違反しないこと |
| **G5** | 農村系・都市系 5 種（`hamlet`〜`capital`）の差別化仕上げ（`hamlet` 1 列制限と農村系内での貧民街抑止、`capital` 王宮/庁舎・大広場強調）と 3D / MV 連携（汎用軍用/野営テント新設、木柵 `castleKit` timber 接続、`createCourtyardLodging` 拡張と `balkan-caravanserai` 接続、非キリスト教修道院外観 `friaryMeshes.ts` 接続） | `villagePlan.ts`, `civic.ts`, `shanty.ts`, `src/city3d/three/facilityMeshes.ts`, `src/city3d/three/friaryMeshes.ts`, `src/city-editor/renderers/vector/renderData.ts`, `src/buildings/` | 全 9 種の差別化および新規・拡張 3D 施設の描画がエラーなく表示されること |
| **G6** | 総合回帰検証・City Simulator 互換対応（`ceImport.ts` 非住宅収容・`mapCeFacilityToShopType` / `SHOP_SPECS` 対応）・ドキュメント最終化 | `src/city-simulator/core/ceImport.ts`, `ceImportVerify.ts`, `types.ts`, テスト群, 本設計書 | CLI 観測・3D 目視・CS 検証ループ（`npm run cs:loop`）が基準を満たすこと |

### 6.2 検証方針

1. **ユニットテスト（Vitest）**:
   - `resolveVectorSettlementGroup()` の全 9 種・カスタムグループ（`biomeTags` 含む）・単独起動後方互換テスト。
   - `settingSupport.test.ts` による `MESHLESS_SETTING_SUPPORT` と `ce-meshless-parity.json` の一致テスト。
   - `fort` / `monastery` / `caravanserai` / `trading_post` / `hamlet` の不変条件と `validateVectorDocument()` 完全通過テスト。
   - `bridgeSkewPolicy.ts` の角度上限と `verifyCeImportFidelity()` の `wallWaterViolations === 0` の自動アサーション。
2. **CLI 生成観測**:
   - 単独起動シード複数件および FMG 実世界（9 種すべてを含む地図）から各グループを抽出し、生成時間・建物数・収容率・未配置理由（`unplacedFacilities`）を集計する。
   - 計測に使う FMG 地図はプロジェクト規約に従い陸のセル（`packLand`）3,500 以下・町（`counts.burgs`）700 以下を目安とし、手元に無い場合は `npm run fmg:small -- --max-burgs 700` で生成する。2 MB を超える全量観測 JSON は Git 管理外の `docs/analytics/raw/` へ出力し、コミットするのは記録 md・派生比較と SHA-256 一覧のみとする。
3. **3D 目視確認**:
   - CE 3D ビューで `fort`（内郭＋外郭＋軍営）・`monastery`（回廊＋*curia*＋耕地）・`caravanserai`（中庭ハン＋囲い場）・`trading_post`（木柵＋船着場＋野営）の各スケール（最小・中・最大）を目視確認する。

### 6.3 City Simulator 互換方針

`src/city-simulator/core/ceImport.ts`・`src/city-simulator/core/ceImportVerify.ts`・`npm run cs:loop -- --count 10 --strict` との互換性を保つため、以下の 4 点を実装要件とする。

1. **非住宅都市の CS 取り込み人口ゼロ問題の解消（`ceImport.ts` L42, L616-656）**:
   - 現行 `ceImport.ts` は `doc.fabric.cells` と `building.kind === "housing"` のみから `rawHouses`（住民ドット、`PEOPLE_PER_DWELLING = 5` 換算）を生成するため、一般民家が 0〜数戸の特殊 4 種では CS 側の `totalPopulation` が 0〜数人となりカバレッジ・移動シミュレーションが破綻する。
   - **D6 案 A に基づく対策と換算規則**: `ceImport.ts` が `doc.urban?.compound?.entries`（総和＝`doc.urban.report.coreHousedPopulation`）を参照し、中核収容人口分の居住ノード（`rawHouses` の住人ドット）を各収容構造物の中心／入口最寄り道路ノードへ展開する。CS 側は `PEOPLE_PER_DWELLING = 5`（CE の `4.5` 人/戸と異なる）で人口換算するため、全体の居住ノード数 `totalCoreNodes = Math.round(coreHousedPopulation / PEOPLE_PER_DWELLING)`（`coreHousedPopulation > 0` 時は最低 `1`）を算出し、`entries` の `housed` 比に基づく最大剰余法（largest-remainder、`housed > 0` かつ `totalCoreNodes >= 非ゼロエントリ数` なら最低 1 ノード）で各構造物へ配分することで、`ceImport` 後の `totalPopulation` が `coreHousedPopulation` と誤差 ±2 人以内で一致するようにする（`coreHousedPopulation >= 3` 時。`1〜2` 人のときのみ最低 1 ノード＝5 人により差 `+3〜+4` 人）。
   - 店舗機能と滞在者収容を兼ねる構造物（隊商宿の本館など）は、**`rawHouses`（滞在者・職員の居住ノード）と `rawShops`（`tavern` / `market` 等の店舗ドット）の双方へ役割を分離して登録**し、居住と訪問の双方が破綻しないようにする。
2. **`landmark` を含む施設マッピングと `unmappedPlacements` 回避（`ceImport.ts` L663-674, `ceImportVerify.ts` L581-595）**:
   - 現行は `kind === "facility"` と `"landmark"` を区別なく `mapCeFacilityToShopType()` に通し、`null` が返ると `ceImportVerify.ts` の `unmappedPlacements` に計上される。
   - したがって、新設する軍営・修道院付属棟・隊商宿付属・交易所倉庫・王宮/庁舎については、`mapCeFacilityToShopType()`（`ceImport.ts` L74-119）で適切な `ShopTypeId`（倉庫→`warehouse`、隊商宿→`tavern`、鍛冶→`smithy`、製パン→`bakery`、礼拝堂→`church`、非商業な軍営兵舎・火薬庫・門番所・見張櫓は `SHOP_SPECS` 上の `visitWeight: 0` 工業/軍事枠または `ceImportVerify.ts` 側の非店舗中核構造物除外ルール）へ明示的に対応付け、`unmappedPlacements` が増加しないようにする。
3. **壁と水域の検査（`wallWaterViolations`、`ceImportVerify.ts` L226-315）**:
   - 現行 `detectWallWaterViolations()` は `doc.paths` の `role === "wall"` のみを検査する。D9 に従い、修道院 *curia* 囲壁・交易所木柵・砦外郭防柵は都市市壁（`role: "wall"`）とはせず専用環境データとして保持した上で、`detectWallWaterViolations()` 側の検査対象へこれら専用囲壁リングを追加して水域内 `2.0 m` 超張り出し・川沿い走行を自動検知する。
4. **道路連結性（`csGraph.unreachableHouses` / `unreachableShops` / `unbridgedRiverCrossings`）**:
   - 無道路集落で自動生成した基準軸を含め、郭内・軍営・門前・船着場・野営地・修道院・隊商宿のすべてが道路グラフと連結され、渡河点は `bridgeSkewPolicy.ts` 準拠の橋またはフェリーとして解決されること。

### 6.4 設計上の決定事項（D1〜D9：全件推奨案を採用・確定）

以下の 9 論点について選択肢を比較評価し、**すべて推奨案を採用して確定**した。

| # | 論点 | 選択肢の評価 | 採用案（確定）と根拠 |
| --- | --- | --- | --- |
| **D1** | **FMG `fort` 人口上限（`max: 1` = 1,000 人）の扱い** | 案 A（FMG 側を 300〜400 人へ引き下げ）は既存セーブ・人口統計との互換を壊し、単独起動での 1,000 人要塞テストも満たせない。<br>案 B（FMG 据え置き、CE 側で実効郭収容＋外郭＋城外軍営により最大 1,000 人を収容）は互換性・表現力とも優れる。 | **案 B を採用**（既存 FMG セーブ・人口統計を壊さず、平時小砦から戦時 1,000 人要塞まで単一ロジックで収容できるため） |
| **D2** | **`fort` 門前支援小屋の上限戸数** | 案 A（完全 0 戸）は馬繋場・門前鍛冶等の実在する門前支援を欠く。<br>案 B（0〜4 戸［1 棟＝1 戸］の単調式 `supportDwellings`、一般民家街区なし）は街区化を防ぎつつ最小リアリティを保てる。 | **案 B を採用**（門前鍛冶・小宿・番小屋の最小リアリティと非市街化を両立できるため） |
| **D3** | **`SettlementGroup` UI の主配置** | 案 A（生成パネルのみ）・案 B（都市設定パネルのみ）はいずれも片側からの操作性や設定同期が欠ける。<br>案 C（両パネルで同一 `input.settings.settlementGroup` を同期表示、FMG 連携時も上書き検証可能）が最も一貫性が高い。 | **案 C を採用**（単独起動・FMG 連携の双方で即座に検証でき、両パネルの同期も崩れないため） |
| **D4** | **非キリスト教圏・古典古代・プロテスタント `monastery` の 3D 外観** | 案 A（未生成）は `burg.group === "monastery"` なのに修道院が 1 棟も建たない破綻を残す。<br>案 B（`orthodoxMonastery` 平面をベースに `friaryMeshes.ts` で文化別壁・屋根材を適用し、後に専用 MV 部品を追加）は即座に破綻を解消しつつ段階拡張できる。 | **案 B を採用**（全文化・時代で修道院未生成を確実に解消でき、将来の専用 MV 部品差し替えとも整合するため） |
| **D5** | **保存データ（`VectorCityDocument`）の後方互換** | 案 A（`settlement: "fort"` 削除）は既存テストと旧保存文書の読込を破壊する。<br>案 B（`settlementGroup` を正としつつ `fort` 時は `settlement: "fort"` も併記）は段階移行と旧文書互換を両立できる。 | **案 B を採用**（既存テストと旧保存文書の読込互換性を壊さずに段階移行できるため） |
| **D6** | **中核収容人口の `doc.urban` / `validation/urban.ts` 計上と CS 取り込み方式** | 案 A（`u.report.coreHousedPopulation`［非負整数］＋実在検証付き構造化内訳 `u.compound` を別枠追加し、`requiredDwellings` / `allocateVectorResidents()` は一般住宅分のみ担当、`ceImport.ts` が `u.compound.entries` から `PEOPLE_PER_DWELLING = 5` 最大剰余法で居住ノードを展開）は非 `placement` 地物（`feature:castle`・`monastery`・`inns`）と厳格検査（L139-150/L409-412/L427/L471-474/L550-588）に完全適合する。<br>案 B（施設へ `dwellings >= 1` を許可）は非 `placement` 地物を扱えず `placedFacilities` 混入や `4.5` 人/戸換算誤差を生む。 | **案 A を採用**（既存施設検査と数値専用 `u.report` 契約を壊さず、実在地物と整合した `assignedPopulation + coreHousedPopulation + unplacedPopulation + outsideMapPopulation === targetPopulation` を厳密に満たせるため） |
| **D7** | **拠点複合体系の 2 段階生成（`skeleton` / `develop`）と共有レシピ（`share.ts`）の扱い** | 案 A（`skeleton` ボタンは拠点複合体系で無効化・API 直接呼出時は最小 `VectorGeneration` のみ返却、`develop` は `base*` / `owned*` 巻き戻し後に `generateVectorCompound()` を再実行、`share.ts` 許可キー拡張＋`vectorRecipeWorker.ts` の `dispatchVectorGeneration()` 経由化）は既存 2 段階 UI と共有 URL の双方を破綻なく維持できる。<br>案 B（拠点複合体系はレシピ共有不可・`develop` 無効化）は検証・共有の利便性を大きく損なう。 | **案 A を採用**（UI の不整合操作を防ぎつつ、パラメータ調整後の `develop` 再生成とレシピ共有 URL の再現性を完全に維持できるため） |
| **D8** | **農村系の実装境界と遅延 `landUse`・`frameScale` の扱い** | 案 A（実エンジンは「都市・農村エンジン」と「拠点複合体エンジン」の 2 エンジン・論理 3 系統とし、農村系は `urban.ts` 内の `villagePlan.ts` 経路を明示分岐。拠点複合体系は `task.landUse === false` 遅延生成に準拠し、`frameScale` は村同様に周辺耕地範囲のみへ作用）は `villagePlan.ts` の重複実装を避け Phase 計画と一致する。<br>案 B（農村系も独立 `rural/pipeline.ts` へ全面抽出）は `joinPerimeterPlan` 等の切り出し工数が大きく本課題の主目的から外れる。 | **案 A を採用**（最小の保守コストで特殊 4 種の構造的分離を実現しつつ、遅延耕作地と拡大地図フレームの既存規約とも整合するため） |
| **D9** | **修道院 *curia* 囲壁・交易所木柵・砦外郭防柵の表現方式** | 案 A（`doc.paths` の `role: "wall"` として表現）は `castle.ts`（L95）・`townCircuits()`・石造市壁 3D 描画（`townWalls`）と誤認衝突する。<br>案 B（専用環境データ［`env.monasteries[*].curiaWall`、`env.features` の木柵／外郭リング］として保持し、`ceImportVerify.ts` の `detectWallWaterViolations()` を拡張して水際 `2.0 m` 検査へ組み込む）は都市市壁処理と完全に分離できる。 | **案 B を採用**（石造市壁専用処理との衝突を防ぎつつ、`wallWaterViolations` による水際違反の自動検知を確実に維持できるため） |

---

## 7. レビュー対応の記録

### 7.1 第 1 回レビュー（2026-12-09、指摘 10 件：必須 8 件、推奨 2 件）

| 指摘 ID | 区分 | 主な反映内容 |
| --- | --- | --- |
| **R1-1** | 必須 | `validation/document.ts`（`value.context` キー許可）、`validation/generation.ts`（`g.settings` キー）、`wallShape.ts`（`vectorWallSettings()`）、`validation/urban.ts`（`u.algorithm`、`u.settings`、`r.targetPopulation` 一致等）＆`urbanState.ts`、`validation/environment.ts`・`src/city-editor/generators/vector/monastery.ts`・`inn.ts`、`docs/plan/data/ce-meshless-parity.json`（`settingSupport.test.ts` 一致制約）を §4.1・§6.1・D6 に明記 |
| **R1-2** | 必須 | `vectorHandoffSettings()` 呼び出し元（`CityEditorPage.ts`, `meshlessCityPerformance.ts`, `BurgCityPreview.tsx`）の整理と、`handoffSettings.ts`・`editorInput.ts`・`urban.ts` の `burgage-village` 分岐置き換えを Phase G0 へ前倒し。§5.2.5 の `town` における 3 系統の現行区画差異を追記 |
| **R1-3** | 必須 | 人口 `0` / `1` 未満（`populationPlan.ts` L35-36 要件と `housingPopulation = 0` 分岐）、人口 `2,000` 超の村/小村フォールバック、`VectorCitySettingsPanel.ts`・`VectorGenerationPanel.ts`・`editorCity.ts` の連動・`wallPicked`/`develop`/`refresh` 更新漏れを §4.2(C)・§4.3 に追記 |
| **R1-4** | 必須 | `fort` の `TARGET_AREA / GARRISON_M2` 実数値（`60/133/300/600` 人）と `tiny` で幕壁レンジが 0 棟になる `castleCourt.ts` 実計算を明記し、実配置面積＋`P_camp` による 3 層収容式へ改定。`vectorCastleChoice()` の `citadel` 強制、単独起動河川の `fortKeepsToItsBank()` 拡張を追記 |
| **R1-5** | 必須 | `religiousHousesFor()` の古典古代・プロテスタント空配列を追記。`monasteryLayout.ts` 本体の実寸法（`62 × 47.5 m`, `2,945 m²`、余白込 `~3,870 m²`）へ訂正。*curia* 囲壁の水際検査（`detectWallWaterViolations`）、`civic-centre-unplaced` 警告抑止、`civic.ts` 二重墓地抑止、`friaryMeshes.ts` 更新先を追記 |
| **R1-6** | 必須 | `gateInnPlacement.ts` の面積上限（`~60.1 × 46.1 m`）と `insideTown` 拒否から分離した `caravanseraiPlan.ts`（のち §7.3 で `compound/caravanseraiCompound.ts` へ改称・統合）新設を明記。`balkan-caravanserai`（`34 × 30 m` 固定寸法）と現行 `facilityMeshes.ts`（`createCourtyardLodging`）および `dungeon-editor/core/gen/caravanserai.ts` の実態に即して記述を修正 |
| **R1-7** | 必須 | `TUDOR_LODGING` 流用を廃止し汎用軍用/野営テント新設へ変更、木柵を `castleKit.ts`（`KitWall` timber）ベースへ変更、`stGeorgesChapel` と非存在 `COTTAGE` を削除し実存モデル ID・シンボルへ訂正、Phase G5 パスを正確に明記 |
| **R1-8** | 必須 | `ceImport.ts`（L616-656）の非住宅都市人口ゼロ問題と `ceImport.ts`（L663-674）/`ceImportVerify.ts`（L581-595）の `landmark` マッピング問題を §6.3 に明記し、対応方針を定義 |
| **R1-9** | 推奨 | 無道路／海路のみ集落の基準軸道路自動生成（`layVillageStreet()` 準拠）と `doc.connections` 接続手順、`capital` (`citadel: false`)・`city` (`walls = false`) 規則、カスタムグループ補完の `biomeTags` と閾値意図を §4.2 に追記 |
| **R1-10** | 推奨 | `facilityLayout`・`approachCommerce`・`descriptor.economy`・`DEFAULT_SITE_CONFIG`（`presetPopulation("smallCity") = 12_000`）・`vectorStandaloneSettings` の設定キーと既定値を徹底併記し、§7 および `CHANGELOG.md` を同期 |

### 7.2 第 2 回レビュー（2026-12-09、指摘 4 件：必須 3 件、推奨 1 件）

| 指摘 ID | 区分 | 主な反映内容 |
| --- | --- | --- |
| **R2-1** | 必須 | `validation/urban.ts`（L471-474, L540-588）の不変条件（`u.settings.population === r.targetPopulation`, `placedFacilities`, `checkpoints`, `allocateVectorResidents()`）と `feature:castle`/`monastery`/`inns` の非 `placement` 構造を踏まえ、D6 を **案 A（`u.report.coreHousedPopulation` 別枠＋`L427` 拡張）** 推奨へ改定し、§4.1・§5.2.1・§6.1・§6.3（店舗兼収容施設の居住/店舗分離登録）を統一 |
| **R2-2** | 必須 | 非実在パス `validation/monastery.ts` を削除し、実在パス `src/city-editor/generators/vector/monastery.ts` および `src/city-editor/generators/vector/inn.ts`（`generation/inns.ts` と区別）へ §4.1・§6.1・§7.1・`CHANGELOG.md` を修正 |
| **R2-3** | 必須 | `shanty.ts`（`wantsShanty` の単独起動時 `config.features.shanty` 直読み）・`approachBands.ts`（`openTownRing` の `fort`/`burgage-village` のみ除外）・`urban.ts`（L775）・`pipeline.ts`（L1971）を `settlementGroup` 対応に改め、特殊 4 種が `burgage-village` から離脱しても貧民街・一般郊外リボンが誤発動しない仕様を §4.2(C)・§4.3(2)・§5.2.2〜5.2.4・§6.1 へ追記 |
| **R2-4** | 推奨 | §5.2.1(b) の `supportDwellings` から 100→101 人の非単調段差を除去し、単調非減少式 `Math.min(4, Math.floor((Math.max(0, targetPopulation) * 0.08) / URBAN_DWELLING_SIZE))` と人数換算式 `P_support = Math.min(targetPopulation, Math.round(supportDwellings * URBAN_DWELLING_SIZE))` を明記 |

### 7.3 独立パイプライン構成への改訂（2026-12-09）

- 都市向けパイプライン（`pipeline.ts` → `urban.ts`）へ特殊 4 種を相乗りさせて打ち消し分岐（`if`）を増やす構成を見直し、CE meshless の共通基盤（`VectorCityDocument`・地形/水域/橋/道路・`landUse`・3D/2D 描画・UI）の上で生成エンジンを **都市・農村エンジン（①都市系／②農村系）** と **拠点複合体エンジン（③拠点複合体系 `src/city-editor/generators/vector/compound/`）** の 2 エンジン・論理 3 系統へ分離する設計（§4.0、のち D8 で明文化）へ改訂した。
- これにより、拠点複合体系は `perimeter` 街区分割・`buildPopulationFacilityRequests()`・`wantsShanty`・`openTownRing`・`civic.ts` の一般教区教会/広場をそもそも実行せず、移行後に既存の `settlement === "fort"` 特例分岐も撤去できる構成とした。また、屋内平面（部屋・壁・扉）は既存 DE（`src/dungeon-editor/`）が担う階層分担を明記した。

### 7.4 第 3 回レビュー（2026-12-09、指摘 6 件：必須 4 件、推奨 2 件）および決定事項の確定

| 指摘 ID | 区分 | 主な反映内容 |
| --- | --- | --- |
| **R3-1** | 必須 | 2 段階生成（`kind: "skeleton"` / `"urban"` / `"city"`）と共有レシピ（`share.ts` `validateShare` の `recipe.skeleton`/`recipe.urban` 許可キー、`vectorRecipeWorker.ts` の `dispatchVectorGeneration()` 経由化）の契約を §4.0(3)・§4.1・§4.3・§6.1 Phase G0・D7 へ明記 |
| **R3-2** | 必須 | `validation/urban.ts` の厳格契約（`u.checkpoints` ステージ一致、`u.base*` ベースライン検証、`u.adoptedFingerprint`、`u.report` の `nonnegative(v)` 強制［L409-412］）に合わせ、`u.report.coreHousedPopulation`（非負整数）と構造化内訳メタ `u.compound`（`VectorUrban` 任意キー）を分離し、`supportHuts.ts` の `compound-support` 地区・`ownedPlacements` 契約を §4.0(2)・§4.1・D6 へ明記 |
| **R3-3** | 必須 | `villagePlan.ts` が `urban.ts` 内部と密結合している実態に合わせ、実エンジンを「都市・農村エンジン」と「拠点複合体エンジン」の 2 エンジン・論理 3 系統として §4.0・§5.1・D8 を統一 |
| **R3-4** | 必須 | 遅延 `landUse`（`task.landUse === false` 時のスキップと遅延ジョブ委譲）および `frameScale`（中核複合体寸法へ非適用、周辺耕地範囲のみ拡張）を §4.0(2)・D8 へ明記 |
| **R3-5** | 推奨 | `generateVectorSkeleton()` / `generateVectorUrban()` は既存テスト互換のため残置し、アプリ本体入口（`vectorGenerationWorker.ts`・`vectorRecipeWorker.ts`・`meshlessCityPerformance.ts`）を `dispatchVectorGeneration()` へ統一する範囲を §4.0(1)・Phase G0 へ明記 |
| **R3-6** | 推奨 | §4.2(C)1（`urban.ts` → `compound/pipeline.ts`）・§4.2(C)3（`pipeline.ts` → `compound/pipeline.ts` 工程 1）・§6.1 Phase G0（`meshlessCityPerformance.ts`・`share.ts` 追記）・§6.4 D6（タイトル整合）の旧構成表現を修正。あわせて §6.4 の **D1〜D8 全件を推奨案で確定**し、文書状態を「設計確定（Phase G0 着手可能）」へ更新 |

### 7.5 第 4 回レビュー（2026-12-09、Opus 指摘：必須 5 件 M1〜M5、推奨 9 件 R1〜R9、軽微 6 件）

| 指摘 ID | 区分 | 主な反映内容 |
| --- | --- | --- |
| **M1** | 必須 | 門前支援小屋の戸数上限（1 棟＝1 戸）と比率の矛盾を解消（`fort` 0〜4 戸［0〜8%帯］、`monastery` 0〜8 戸［0〜8%帯］、`caravanserai` 0〜4 戸［0〜6%帯］、`trading_post` 0〜6 戸［0〜8%帯］）。`trading_post` 柵外季節野営を `coreHousedPopulation` へ統一計上し、特殊 4 種すべての収容式と超過時の `unplacedPopulation` 扱いを §5.1・§5.2.1〜5.2.4 へ明記 |
| **M2** | 必須 | G0〜G4 の過渡期制御として `dispatch.ts` に `COMPOUND_ENABLED_GROUPS`（G0 は空、G2=`fort`, G3=`monastery`, G4=`caravanserai`/`trading_post` 有効化後に撤去）を導入し、G0 で `handoffSettings.test.ts` を壊さず段階移行できる計画へ §4.0(1)・§6.1 を改訂 |
| **M3** | 必須 | `validation/urban.ts` L139-149 の `housing` 固定寸法検査へ支援小屋規則（`compound-hut.*`, `storeys: 1`, `dwellings: 1`, `footprint` 面積一致）を追加する要件と、1 棟＝1 戸の定義を §4.0(2)・§4.1・§5.2・§6.1 G2 へ明記 |
| **M4** | 必須 | 拠点複合体出力の `doc.urban` 具体値を確定（`u.algorithm = "vector-urban-compound-v1"`［`validation/fabric.ts` L86 `ALGORITHMS` 含む］、`u.settings.mode` 保持、`u.settings.plotFabric = undefined`、配置物は `facility`/`dwellings: 0` で適切チェックポイントへ登録）。`u.compound` 実在・容量上限・総和一致の厳格検証と、`validation/urban.ts` L554/L576 の `allocateVectorResidents()` 引数変更を §4.0(2)・§4.1 へ明記 |
| **M5** | 必須 | D8（2 エンジン・論理 3 系統）と食い違っていた §1・§4.2(C)5・§7.3 の記述を統一 |
| **R1〜R9** | 推奨 | `fort` の女性 18%・高齢者 10% の居住位置づけ（§3.1(2), §5.2.1）、FMG `defineGroup()` 生値 vs CE 実人口および `percentile: 90` 近似注記（§2.1, §4.2(A)）、`hamlet` 上限 `100` 人統一（§4.2(B)/(C)）、2,000 人超村の `walledVillagePlots` 尊重と §5.1 系統整合（§4.2(C)2, §5.1）、修道院囲壁・交易所木柵・砦外郭防柵の専用環境データ＋`detectWallWaterViolations` 拡張確定（D9）、`fort` 非循環 1 パス収容順序（§5.2.1(b)）、`monasteryCountFor()` の `earlyMedieval` 未満 0 返却（§2.4(3)）、`descriptor.burg.dwellings` の拠点複合体非使用（§4.0(2), §4.2(C)1）、CS `PEOPLE_PER_DWELLING = 5` 最大剰余法換算（§6.3(1)）を反映 |
| **軽微 6 件** | 軽微 | `docs/glossary.md` へ集落群・拠点複合体関連用語を追記、§7.1 R1-6 の `caravanseraiPlan.ts` 改称注記、§4.2(C)2 の非存在 `burg.lock` 表現修正、§6.2 CLI 観測への計測地図規約（`packLand <= 3500`, `burgs <= 700`, `npm run fmg:small`）および `docs/analytics/raw/` 追記、CE–DE データ連携の範囲外明記（対象欄・§1） |

### 7.6 第 5 回レビュー（2026-12-09、サブエージェント再レビュー：必須 4 件 R5-1〜R5-4、推奨 5 件、軽微 3 件）

| 指摘 ID | 区分 | 主な反映内容 |
| --- | --- | --- |
| **R5-1** | 必須 | `urbanCapacity.ts`（`sum === 0` 時 `unplacedPopulation = 1` 問題と `required` 基準割当）による中核収容不足時の算術矛盾を解消するため、`u.compound.housingTargetPopulation` を導入して `allocateVectorResidents()` 第 4 引数へ支援小屋枠目標人口のみを渡し、`unplacedPopulation` に中核不足分 `coreUnplaced` を合算する規則、および `urbanCapacity.ts` L54 防御ガードを §4.0(2)・§4.1・Phase G0 へ明記 |
| **R5-2** | 必須 | `mapCrop.ts`（L651-718）での地図外地物切り出し時に `u.compound.entries` 除去・`outsideMapPopulation` 加算・`coreHousedPopulation` 再集計・`housingTargetPopulation` 渡しを同期する仕様を §4.0(2)・§4.1・Phase G0 へ追加 |
| **R5-3** | 必須 | `develop`（`kind: "urban"`）再生成・`vectorRecipe()`（`share.ts` L220-228）・`validation/urban.ts` ベースライン検証（L432-440）で `doc.environment` を安全に巻き戻すため、`u.baseEnvironment?: VectorEnvironment` スナップショットの保持と復元契約を §4.0(2)/(3)・§4.1・§4.3(2)・Phase G0 へ明記 |
| **R5-4** | 必須 | G0 で `handoffSettings.ts` の返却値を変えると `handoffSettings.test.ts` L12-15 の `toEqual` 完全一致と衝突するため、G0 では `handoffSettings.ts` 返却値を非変更とし（`resolveVectorSettlementGroup()` が `descriptor.burg.group` を直接参照）、既存全テスト無修正通過を保証する形へ §6.1 Phase G0 を修正 |
| **推奨 5 件 / 軽微 3 件** | 推奨・軽微 | `vectorUrbanAlgorithm()` と `COMPOUND_ENABLED_GROUPS` 同期（§4.0(1)・§4.1）、`"housing"` チェックポイントへ施設 ID を含める規則（§4.0(2)）、`inn.ts` L17 頂点数上限拡張と `types/vector/environment.ts`・`validation/environment.ts`・`urbanState.ts` 指紋対象の同時更新（§4.1）、`editorCity.ts` L136/`VectorGenerationPanel.ts` L572-574 の `fortHousehold` 切替の Phase G2 同期（§4.3(2)・§6.1）、`types/vector/urban.ts`・`b.residentialShare === 1`・`ceImport` 誤差注記（`1〜2` 人時）・`VectorUrbanCompoundEntry` 型名・`u.settings.houseModelId` 保持・`CHANGELOG.md` 同期を反映 |

### 7.7 Phase G0 の実装記録（2026-12-09）

| 項目 | 実装内容 |
| --- | --- |
| 型 | `ResolvedSettlementGroup` / `SettlementGroup` を `src/city-editor/types/generationSettings.ts` に定義し、`GenerationSettings.settlementGroup`・`VectorGenerationSettings.settlementGroup`・`VectorCityDocument["context"].settlementGroup`・`VectorUrbanSettings.settlementGroup`・`VectorUrban.compound`（`VectorUrbanCompound` / `VectorUrbanCompoundEntry`）・`VectorUrban.baseEnvironment`・`VectorUrbanReport.coreHousedPopulation` を追加。`VectorCityChoices.settlementGroup` は UI と同時に G1 で追加する |
| 解決関数 | `resolveVectorSettlementGroup()`・`fmgSettlementGroup()`・`vectorSettlementGroupOf()`（旧 `settlement: "fort"` の読替え）を `generation/settlementGroup.ts` に新設 |
| 段階移行セット | `COMPOUND_ENABLED_GROUPS`（G0 は空集合）は `urbanState.ts` → `dispatch.ts` → `compound/pipeline.ts` → `urban.ts` → `urbanState.ts` の循環 import を避けるため `settlementGroup.ts` に置き、`dispatch.ts` から再 export する。`vectorUrbanAlgorithm()` は `usesCompoundEngine()` で同じセットを参照する |
| ディスパッチャ | `generation/dispatch.ts` に `dispatchVectorGeneration()` / `dispatchVectorGenerationAsync()` / `dispatchVectorUrban()` / `vectorGenerationEngine()` を新設し、`vectorGenerationWorker.ts`・`vectorRecipeWorker.ts`・`meshlessCityPerformance.ts` を経由させた。都市・農村エンジンの呼び出し引数は従来と同一 |
| 拠点複合体の骨格 | `compound/pipeline.ts` の `generateVectorCompound()` が §4.0(2) の `doc.urban` 出力契約（`vector-urban-compound-v1`・段階チェックポイント・`housingTargetPopulation` 分離・`coreUnplaced` 合算・`baseEnvironment` 保持と `develop` 時の巻き戻し・遅延 `landUse`・`cropVectorCityToMap()`）を担う。群ごとの中核配置は `VectorCompoundPlanner`（`VECTOR_COMPOUND_PLANNERS`、G0 は未登録）として G2〜G4 で登録する。支援小屋の戸数式は `compoundSupportDwellings()`（§5.2 の群別上限・比率） |
| 検証・切り出し・共有 | `validation/document.ts`・`generation.ts`・`urban.ts`（`compound-hut.*` 規則、`urban-compound` 検査、L427 総和、ベースライン環境、`allocateVectorResidents()` 第 4 引数）・`fabric.ts`・`wallShape.ts`・`urbanCapacity.ts`（需要 0 時の全員未配置ガード）・`mapCrop.ts`・`share.ts`（許可キー・`baseEnvironment` 復元）を更新 |
| `editorInput.ts` | 沿道村の判定 6 か所を `isRoadsideVillagePlan()` に一本化（挙動は不変）。集落群への置換は G5 で行う |
| 未変更 | `handoffSettings.ts` の返却値、都市・農村エンジンの出力（`settlementGroup` をまだ書き出さない） |

### 7.8 Phase G1 の実装記録（2026-12-09）

| 項目 | 実装内容 |
| --- | --- |
| 選択欄と同期（D3） | 生成パネル（`data-generation-field="settlementGroup"`）と都市設定パネル（`data-city-setting="settlementGroup"`）の両方に `"auto"` と 9 種の選択欄を置き、どちらも `input.settings.settlementGroup`（`"auto"` は未設定として保存）を編集する。`VectorEditorPage.ts` が一方の変更で他方を再同期する。FMG 連携時も無効化しない。`"auto"` の時は生成パネルに解決先、都市設定パネルの title に同じ内容を示す |
| 明示選択の生成への反映 | `VectorCityChoices.settlementGroup` を追加し、`vectorCityRequest()` が解決結果を `context.settlementGroup` に書く。明示した `fort` は citadel 設定にかかわらず城を置き（`vectorCastleChoice()`）、砦の町として生成する（`vectorFortChoice()`。明示した他の群は砦にしない）。市壁を持たない群の判定は `vectorSettlementWallLess()` に一本化し、`vectorWallChoice()`・`editorCity.ts`・両パネルが同じ判定を使う |
| 市壁なしの範囲 | 沿道村、砦、明示選択した `monastery`・`caravanserai`・`trading_post`・`hamlet`。`"auto"` で FMG の市壁ありの隊商宿・交易所などは、その群を拠点複合体エンジンへ移すまで従来どおり市壁を持つ（UI の無効化も同じ判定なので食い違わない） |
| 広場・教会・貧民街と `skeleton` | 都市設定パネルの `plaza`/`temple`/`shanty` の無効化と、生成パネルの `Generate skeleton` ボタンの無効化は、`COMPOUND_ENABLED_GROUPS` に入った群（`usesCompoundEngine()`）でだけ働く。G1 の時点では都市・農村エンジンが生成しており、これらの設定を使うため |
| ステータス内訳 | `compound/breakdown.ts` の `vectorCompoundBreakdown()` を新設し、`showUrban()` が §4.3(3) の 4 種別ラベルで中核・付属/軍営・支援小屋（・地図外）を表示する（拠点複合体の文書がある時のみ） |
| `develop` | 拠点複合体エンジンへ送る群では `VectorUrbanSettings.settlementGroup` を渡す。`fortHousehold()` の切替は計画どおり G2 で行う |
| 設定対応表 | `MESHLESS_SETTING_SUPPORT` と `docs/plan/data/ce-meshless-parity.json` に `settlementGroup`（`equivalent`、`G1`）を追加 |
| i18n | `cityEditor.vector.generation.settlementGroup*`・`compoundBreakdown.*`・`compoundNoSkeleton`・`outsideMap`・`urbanDiagnostics.compound-capacity`、`cityEditor.vector.settings.settlementGroup`・`groupUnwalled`・`compoundUnused`・`fortCastle` を英日に追加 |

### 7.9 Phase G2 の実装記録（2026-12-10）

| 項目 | 実装内容 |
| --- | --- |
| 有効化 | `COMPOUND_ENABLED_GROUPS` に `"fort"` を追加。`kind: "city"`・`"urban"`（`develop`）・共有レシピの砦は `generateVectorCompound()` で生成され、生成パネルの `Generate skeleton` と都市設定パネルの広場・教会・貧民街は砦で無効になる |
| 砦の判定 | 解決後の集落群が `fort` なら砦とする（`isFortSettlement()`）。FMG の `fort` 群は `citadel` がオフでも城を置き（`vectorCastleChoice(settings, fort)`、§5.2.1 (c)）、`vectorFortChoice()` も FMG では `burg.group === "fort"` だけを見る。`vectorWallChoice()` は砦に `settlement: "fort"` と `settlementGroup: "fort"` を併記する（D5） |
| 守備兵の割合の撤廃 | `FORT_GARRISON_SHARE`・`fortGarrison()`・`fortHousehold()` を削除。`castle.garrison` は中核の目標人口 `P_core_target`（`compoundCoreTarget()`）となり、城の大きさは §5.2.1 (b) 工程 2 の閾値（60/150/350 人）で決める（`garrisonCastleSize()`）。生成パネルの `develop` と `editorCity.ts` は全人口を渡す。旧「城の守備兵」表示と i18n キー `garrison` は内訳表示に置き換えて削除 |
| 3 層収容（`compound/fortCompound.ts`） | 工程 3: 3D 用に組み直した城の計画（`vectorCastleQuarters()`、`vectorCastleAssembly()` と共通の `laidCastlePlan()`）から兵舎・付属棟・大広間・宮殿翼の実面積を出し、`floor(面積 × 階数 / 12)` を城の収容数とする（モット・アンド・ベイリーは 1 階、ほかは 2 階）。工程 4: 残りを城門近くの道路沿いに兵舎（24 人）と天幕（8 人）で収容。道路沿いが尽きたら幅 4 m の軍営の通り（`compound:camp-street:*`、最大 16 本）を区画の奥へ通して続ける。収まらない人は `unplacedPopulation`（`reasons` に `compound-camp-room`） |
| 門前支援小屋（`compound/supportHuts.ts`） | 0〜4 戸を城門近くに 1 棟＝1 戸（`compound-hut.cottage`、6 × 5 m、1 階）で置き、`compound-support` 地区に入れる。配置は都市エンジンの `createUrbanPacker()` を近い区画から順に使う |
| 骨格での付属物の省略 | 拠点複合体の骨格（`isCompoundSkeleton()`）では、修道院・ギルド・宿・門前商業・貧民街の用地・沿道リボン・定期市・`civic-centre-unplaced` 診断を作らない。`editorInput.ts` は砦に広場と教区教会を置かず、施設用地を 0 とし、用地を「支援小屋の住宅＋城の郭＋城が収容しきれない見込み人数 × 25 m²（軍営）」で見積もる。墓地（`feature:civic-cemetery`）は城外の 1 か所として残す（§5.2.1 (c) の軍用墓地） |
| 旧分岐の整理 | `urban.ts`（貧民街）と `pipeline.ts`（広場の診断・貧民街の診断）の `settlement === "fort"` を撤去し、骨格側は `isCompoundSkeleton()` に一本化。`approachBands.ts` の `openTownRing()` も同じ判定にした。`castle.ts` の `settlement === "fort"`（稜堡式城塞の様式、離れた丘の城の扱い）は城自体の規則なので残す |
| 川岸（§5.2.1 (c)） | `fortKeepsToItsBank()` は FMG の砦に限ったまま。単独起動では骨格が自分の街道に架ける橋が「有効な橋梁」に当たるため。代わりに、橋が 1 本も無い砦では軍営と支援小屋を城の側の岸の区画に限る（`campLand()`）。単独起動へ広げると、対岸から来る街道が橋を架けられず `fixed-port-unreachable` で生成に失敗した |
| 3D | 城は従来どおり castle kit で描く。軍営の兵舎・天幕・支援小屋は CE の配置カタログにモデルが無いため仮の箱（provisional）で描く。MV の `citadel-barracks` などの接続は G5 で行う |
| `handoffSettings.ts` | 返却値は変えず、砦の説明のみ更新（区画パターンは拠点複合体では使わない） |
| 既知の不具合（範囲外） | 単独起動で川があり城のある町は、種によって川の合成が `width-fold` で失敗する（変更前から市壁ありの町で再現）。砦は用地の大きさが変わったため同じ種で当たるようになった |

### 7.10 Phase G3 の実装記録（2026-12-10）

| 項目 | 実装内容 |
| --- | --- |
| 有効化 | `COMPOUND_ENABLED_GROUPS` に `"monastery"` を追加し、`VECTOR_COMPOUND_PLANNERS` に `planVectorMonastery`（`compound/monasteryCompound.ts`）を登録。`vectorWallChoice()` は修道院に城も市壁も付けず `settlementGroup: "monastery"` を返す。`vectorSettlementWallLess()` は拠点複合体エンジンへ送る群を `auto` でも市壁なしとする |
| 件数規則の迂回 | `raiseVectorMonasteries()` に `options.kinds`・`options.margin` を追加し、修道院集落では `monasteryCountFor()` と町の件数規則を通さず 1 棟を必ず置く。種類と外観は `monasteryHouseFor()` が決める: その信仰・時代に修道院があればそれ（ラテン圏は `abbey`、正教圏は `orthodoxMonastery`）、無ければ `orthodoxMonastery` の中庭平面に外観区分 `Monastery.profile`（`classical`・`protestant`・`islamic`・`dharmic`・`eastAsian`・`folk`）を付ける（D4）。3D の外観切替（`friaryMeshes.ts`）は G5 |
| 収容式 | 内郭: 回廊の付属棟（`range`）の床面積 ÷ 10 m²、上限 120 人（`monasteryInnerCapacity()`、修道院本体で約 75〜89 人）。外郭 *curia*: 境内のゆとり（`margin`）を 12〜82 m の段階で広げ、余地に修道院墓地（20 × 14 m の `cemetery` 中庭）と、平修士宿舎（30 人）・巡礼宿坊（40 人）・施療院（25 人）を門に近い所から順に並べる（`layVectorCuria()`）。必要な外郭の建物数から足りそうなゆとりを見積もって、そこから試す |
| 外郭の囲壁（D9） | 修道院の境内の塀（`Monastery.wall`）が外郭の囲壁を兼ねる。専用の `curiaWall` キーは設けていない。水際の検査（`detectWallWaterViolations` の拡張）は G4 |
| `u.compound` の内訳 | 1 つの修道院が `monasteryInner` と `monasteryCuria` の 2 件を持つため、`validation/urban.ts` の重複検査を「id と役割の組」に改めた |
| 用地（`editorInput.ts`） | 拠点複合体の群は沿道村として扱わない（`villagePlan`）。修道院には広場・教区教会・市民墓地を置かず（市民中心を作らない）、施設用地を 0 とし、用地を「支援小屋の住宅＋`monasteryLandM2()`（境内 6,500 m² ＋外郭の建物 1 棟あたり 1,100 m²）」で見積もる。陸路の無い修道院は `layVillageStreet()` の通りを基準軸として引く（§4.2 (C) 3） |
| `handoffSettings.ts` | FMG の修道院は市壁の有無にかかわらず `compact-medium` を返す（拠点複合体では使わない。沿道村として開かれて村扱いになるのを防ぐ）。`handoffSettings.test.ts` を更新 |
| 門前・領民小屋 | 0〜8 戸を修道院の門の近くに置く（`placeSupportHuts()`） |
| 2D | 修道院墓地の中庭の色を `renderers/vector/monastery.ts` に追加 |
| 未対応 | 修道院の境内・外郭の建物は環境データのため、`urbanState.ts` の指紋の対象（`environment.monasteries`）には加えていない。加えると既存の採用済み文書の指紋が一致しなくなるため |

### 7.11 Phase G4 の実装記録（2026-12-10）

| 項目 | 実装内容 |
| --- | --- |
| 有効化セットの撤去 | 4 種すべてを移し終えたので `COMPOUND_ENABLED_GROUPS` を削除し、`usesCompoundEngine()` は `COMPOUND_SETTLEMENT_GROUPS` を直接見る。`VECTOR_COMPOUND_PLANNERS` に `planVectorCaravanserai`・`planVectorTradingPost` を登録 |
| 共通部品（`compound/siting.ts`） | 道路沿いに長方形の敷地を探す `siteBesideRoad()`（地図の切り出し範囲内、水際から 4 m、道路・予約地を避ける。水辺優先も可）、敷地外なら用地へ取り込む `takeIntoSite()`、砦から移した軍営の通り（`layCampStreets()`）と区画（`campLand()`）、置けるまで通りを足して置く `placeInCamp()` |
| 隊商宿（`compound/caravanseraiCompound.ts`） | 経済データ（`descriptor.economy`）と交通量に関係なく、本館を集落の中心に近い道路沿いに `doc.environment.inns`（`kind: "caravanserai"`、id `compound-han-0`）として置く。大きさは収容人数で 35 × 35 m（80 人）・55 × 50 m（200 人）・75 × 65 m（380 人）から選び、入らなければ小さくする。残りが 40 人を超えれば第 2 宿（`compound-han-1`）、さらに残れば 30 × 20 m の隊商囲い場（40 人、`compound-facility.corral`）を本館の門の近くに並べる。3D は既存の中庭型の宿（`createCourtyardLodging`）で描く。給水池・小バザールの列は G5 |
| 交易所（`compound/tradingPostCompound.ts`） | 35〜70 m 四方の木柵郭を新しい地物の種類 `stockade`（`feature:stockade`、`VECTOR_FEATURE_KINDS` に追加）として道路沿いに置く（水域があれば水辺を優先）。柵内の商館（20 人）・倉庫 1〜3 棟・宿舎（24 人）・鍛冶場・桶屋と、木柵・隅櫓は地物の piece として持つ。70 m 四方で宿舎は 4 棟まで（柵内 116 人）で、設計書の上限 164 人（宿舎 6 棟）は柵内に入らないため、残りは柵外の季節野営（交易小屋 16 人・天幕 8 人）で収容する。水域があれば荷揚場（`compound-facility.landing`）を岸に置く |
| 支援小屋 | 隊商宿は 0〜4 戸、交易所は 0〜6 戸を門の近くに置く |
| 水際の壁検査（D9） | `ceImportVerify.ts` の `detectWallWaterViolations()`（公開にした）が、`role: "wall"` の道に加えて修道院の境内の塀（`<id>:wall`）と交易所の木柵（`feature:stockade:palisade`）を検査する |
| 用地と受け渡し | `editorInput.ts` は隊商宿・交易所にも市民中心と施設用地を作らず、`caravanseraiLandM2()`・`tradingPostLandM2()` で用地を見積もる。`handoffSettings.ts` は 4 種とも `compact-medium` を返す。FMG の市壁ありの隊商宿・交易所も `auto` で市壁なしになる |
| 既存テストの前提の変化 | 港のある FMG の交易所 Ablos（`villagePlan.test.ts`）は沿道村ではなくなり、港への専用の道（`harbor-road:*`）が無くても港が岸に届くので、その確認を外した |
| 未変更 | `inn.ts` の頂点数上限（16）と `mapCrop.ts` は、長方形の宿と既存の地物・宿の切り出し処理で足りるため変更していない |

### 7.12 Phase G5 の実装記録（2026-12-10）

| 項目 | 実装内容 |
| --- | --- |
| `hamlet` | 沿道の屋敷地を 1 列だけにする（`planRoadsideBlocks()` の `singleRow`: 2 列目・裏小路なし。`planVillagePerimeter()` の `hamlet`: 村の緑地と不足時の小路なし）。広場を置かず（`civicOptions.plaza = false`）、貧民街を作らず（`wantsShanty()`）、施設は鍛冶場 1 軒まで。小村に解決した時は、選んだ区画パターンにかかわらず `burgage-village` で生成する（`vectorCityRequest()`）。文書の `context.settlementGroup` を見て判定する |
| `capital` | 広場を 1.35 倍にし、教会を人口 3,000 人相当以上（tier 3、`town-church-large`）にする。城（`citadel`）を持たない首都は、広場の教会の反対側に王宮・庁舎の地物 `feature:civic-palace`（新しい地物の種類 `palace`）を置き、モデル `medieval-town-hall` を据える（`vectorCivicLayout()` の `capital`・`palace`）。幹線道路の幅員の強調とバービカン・記念門は未対応 |
| `village`・`town`・`city` | 変更なし。人口に応じた現行の差（教会の tier、広場、市壁）のまま |
| 拠点複合体の建物モデル | `src/buildings/facilities/compoundFacilities.ts` と `src/buildings/medieval/63-compound-campModels.ts` を新設し、兵舎（`compound-facility.barracks`、castle kit の駐屯兵舎）・兵の天幕・交易民の天幕・支援小屋・交易小屋・隊商囲い場・荷揚場の 7 モデル（Low/High）を MV と CE の配置カタログに登録。`compoundAsset()` はカタログに同寸のモデルがあれば `bvModel` を付けて、仮の箱ではなくモデルで描かせる。`placementHeights.json` を再生成（変更前から古くなっていたギルドハウス 10 種の高さも同時に直った） |
| 木柵郭の 3D | `compound/stockadeAssembly.ts` の `vectorStockadeAssembly()` が、交易所の地物の名前付き piece（`…:piece:<n>:<part>`）から castle kit の木柵（`KitWall` timber）・見張り櫓（`KitTower` watch）・建物・門を組み、`renderData` の `stockade` と `scene3d` の `stockade` レイヤーで描く（地物の高さのある piece は隠す） |
| 隊商宿の 3D | `createCourtyardLodging()` に、中庭が 14 m 四方以上の隊商宿だけ中央の水盤とキオスク型の礼拝所を加えた（町の隊商宿にも及ぶ）。冬季の大厩舎翼と、固定寸法の `balkan-caravanserai` の接続は未対応（本館は可変寸法のため寸法が合わない） |
| 修道院の外観区分（D4） | `monasteryComponents.ts` の `createMonasteryBuilding()` が `Monastery.profile` を見て、ドームと鐘楼を描き分ける: イスラームは半球ドームと三日月の頂飾・ミナレット、インド系はストゥーパ型ドームと相輪・楼閣、東アジアは重層屋根と楼閣、古典・プロテスタント・民間信仰は十字架の無い低いドームと素朴な塔。正教会の十字架は付けない |
| 給水池・小バザール | 隊商宿の給水池と小バザールの列は未対応 |

### 7.13 Phase G6 の実装記録（2026-12-10）

| 項目 | 実装内容 |
| --- | --- |
| 中核収容の居住ノード（§6.3 1、D6） | `ceImport.ts` に `compoundResidentDots()` を追加。`doc.urban.report.coreHousedPopulation` から `round(中核人口 / 5)`（最低 1）個の 5 人ノードを作り、`doc.urban.compound.entries` の `housed` 比で最大剰余法により各収容構造物へ配る。ノードが非ゼロのエントリ数以上ある時は、収容のある構造物すべてに最低 1 個を割り当てる。位置は配置物（`placements`）の位置、地物（`feature:castle`・`feature:stockade`）の入口、宿（`environment.inns`）の敷地の重心、修道院（`environment.monasteries`）の境内の重心 |
| 店舗との分離 | `ceCompoundHousingIds()` が `entries` に載る配置物（軍営の兵舎・天幕、交易小屋・天幕、隊商囲い場）を住居として扱い、`importVectorCityDocument()` の店舗と `verifyCeImportFidelity()` の `unmappedPlacements` から外す。隊商宿の本館は従来どおり `environment.inns` から `tavern` の店舗にもなり、居住ノードと店舗の両方に登録される |
| 施設の対応付け（§6.3 2） | `mapCeFacilityToShopType()` で荷揚場（`compound-facility.landing`）を `warehouse` にした。交易所の木柵郭の piece は部位名で店舗にする: 商館（`factor`）→`market`、倉庫（`store`）→`warehouse`、鍛冶場（`smithy`）→`smithy`、桶屋（`cooperage`）→`craft`。首都の王宮・庁舎（`feature:civic-palace`）のモデルは配置物の店舗に当たらず、`unmappedPlacements` も 0 のまま |
| 水際と連結（§6.3 3・4） | 専用囲壁の水際検査は G4 で実装済み。G6 の観測で拠点複合体 4 種の `wallWaterViolations`・`unreachableHouses`・`unreachableShops` はすべて 0 |
| CLI（`cs:loop` / `ce:generate`） | `scripts/lib/ceVectorGenerator.ts` と `scripts/ce-cs-loop.ts` に `--group <種類\|mixed>` を追加。種類を指定した時は CE の Generate city と同じ `vectorCityRequest()` → `dispatchVectorGeneration()` で生成し、人口を省くとその種類の人口帯から選ぶ。指定しない時の生成と乱数の消費は従来と同じ。手順書 [cs-import-verification-loop.md](../tools/cs-import-verification-loop.md) に追記 |
| テスト | `ceImport.test.ts` に、中核ノードの配分（26 人→5 ノード、2 人の構造物にも 1 ノード）と兵舎が `unmappedPlacements` に入らないことの確認を追加 |

#### 観測（単独起動、`npm run cs:loop -- --group <種類> --count 8`）

CS の人口と CE の中核＋支援小屋の人口の差（CS − CE）は、中核分は ±2 人以内、支援小屋は 1 戸 4.5 人を CS が 5 人に換算するため最大 +5 人。

| 種類 | 生成 | CS 検査 | 人口の差 | `unmapped` | 水際 | 未到達 | CE 側の未配置（`unplacedPopulation`） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `fort` | 8/8 | 8/8 PASS | −2〜+1 | 0 | 0 | 0 | 8 件中 3 件で 78〜218 人（`compound-camp-room`）、70 人の砦 1 件で `fort-castle-unplaced` |
| `monastery` | 8/8 | 8/8 PASS | 0〜+5 | 0 | 0 | 0 | 200〜400 人の 3 件で 27〜209 人（`compound-capacity`。外郭が敷地に入らない） |
| `caravanserai` | 7/8 | 7/7 PASS | 0 | 0 | 0 | 0 | 0（1 件は川の合成の `width-fold` で生成失敗） |
| `trading_post` | 8/8 | 8/8 PASS | 0〜+5 | 0 | 0 | 0 | 1 件で 13 人（`trading-post-landing-unplaced`） |

都市・農村系 5 種（各 2 件）と `--group mixed --count 24` でも、生成できた都市の CS 検査で `unmapped` は 0。種類なしの `npm run cs:loop -- --count 10 --strict` は 10/10 PASS。

ブラウザ（CE meshless、600 人の交易所）では生成・2D/3D 表示でエラーが無く、「Open in City Simulator」の取り込みで人口 575 人（CE の目標 600 人から未配置 27 人を引いた 573 人に対して +2）、店舗 10 軒を確認した。

#### 既知の課題（本設計の範囲外）

いずれも種類を指定しない生成（区画パターン `burgage-village` や通常の町）でも同じ種で再現するため、G0〜G6 の変更が原因ではない。

1. 単独起動の川（`bend`・`fork`）があり人口 30〜40 人ほどの小さな村・小村が `site-center-water`（`generation/input.ts` の `seal()`）で生成に失敗する。`--group mixed --count 24` の失敗 3 件はすべてこの小村。
2. 単独起動の川のある町で、川の合成が `width-fold` で失敗する（§7.9 の既知の不具合と同じ）。
3. 都市 `g6city-2`（5,300 人、多角形の市壁、湾）で市壁が海へ 14.6 m 張り出す（`wallWaterViolations` 1 件）。種類なしの同じ条件でも再現する。
4. 拠点複合体の CE 側の収容不足: 砦の軍営の用地不足（`compound-camp-room`）と、中規模の修道院の外郭が敷地に入らないこと（`compound-capacity`）。CS は CE が収容した人数だけを取り込むので、CS の人口はそのぶん目標を下回る。
