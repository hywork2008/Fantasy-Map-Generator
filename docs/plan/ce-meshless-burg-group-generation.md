# CE meshless における FMG `burg.group` 全9種対応 都市生成オプション・生成方式設計書

作成日: 2026-12-09
更新日: 2026-12-09（第2回レビュー R2-1〜R2-4 反映）
状態: 設計中（未実装）
対象: CE meshless（`src/city-editor/generators/vector/`）および連携する 3D 描画・入力検証・City Simulator 取り込み層。mesh-first（`src/city-editor/generators/fortGeneration.ts` の `FortSite` 等は構成要素の参照先として言及）および廃止予定の CG は対象外。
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

本書は、CE meshless が FMG の `burg.group` 全 9 種（および `"auto"`）を明示オプションとして受け取り、史料と機能整合性に基づいた空間構成・人口収容・施設プログラム・入力検証（`validation/*`）・3D 資産配置・City Simulator 互換（`ceImport.ts` / `ceImportVerify.ts`）を生成するためのオプション体系と生成方式を定める。

---

## 2. 現行実装の棚卸しと問題点

### 2.1 FMG 既定 `burg.group` 全 9 種の定義

`src/generators/burgs-generator.ts` の `getDefaultGroups()`（L2146-2218）および `defineGroup()`（L2220-2276）による評価順序（配列順）と条件は以下の通りである。実人口は `burg.population * worldContext.populationRate * worldContext.urbanization` で計算され、既定値（`populationRate = 1000`, `urbanization = 1`）では `min` / `max` の `1` が **1,000 人** に相当する。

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

1. **修道院が 1 棟も建たない**: `monasteries.ts`（L104-110）と `editorInput.ts`（L418-424, L606-612）が `monasteryCountFor(dwellings, period)`（`aerialLandmarks.ts` L481-487）を呼び出している。この関数は `buildings < 250`（`URBAN_DWELLING_SIZE = 4.5` 換算で人口約 1,125 人未満）で **`0` を返す**。ところが FMG の `monastery` の人口上限は `max: 0.8`（800 人、約 178 戸）であるため、**FMG 由来の `monastery` は原則すべて `monasteryCountFor() === 0`** となり、`monasteryLayout.ts` の修道院複合体が 1 棟も建たない。結果として `vectorHandoffSettings()` の `"burgage-village"` に従った単なる沿道農村＋教区教会が生成される。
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

#### (3) FMG `fort` 人口上限（`max: 1` = 1,000 人）の適正性評価

- FMG の `fort` は `max: 1`（最大 1,000 人）であり、史料上の「平時常駐の小城塞（10〜100 人）」より大きく、「戦時増強要塞〜大型駐屯地・近世砦（300〜1,000 人）」に相当する。
- このギャップに対しては以下の 2 案があり得る。
  - **FMG 側上限調整案**: `getDefaultGroups()` の `fort.max` を例えば `0.25`〜`0.4`（250〜400 人）へ下げる案。ただし既存 FMG セーブデータや地図上の既存の `fort`（最大 1,000 人）や単独起動時の任意人口入力には対応し切れない。
  - **CE 側収容設計案（本書推奨）**: FMG 側の人口（〜1,000 人、または超過時も含む）を前提として、**人口の 90〜100% を砦（内郭・外郭兵舎）と城外軍営に収容し、一般民家を 0〜ごく数軒に抑える**設計とする（比較と採否は §6.4「決めること」に整理）。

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

## 4. CE meshless 都市生成オプション（型・設定・UI・検証整合）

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
   | `src/city-editor/generators/vector/validation/urban.ts` & `urbanState.ts` | ① `u.algorithm` が `"vector-urban-v1"`〜`"v76"` 固定列挙（L174-251）<br>② `u.settings` の任意キー限定（L253-257）<br>③ `u.settings.population !== r.targetPopulation`（L471）、`r.capacityDwellings` と `placements`＋`fabricDwellings` 一致（L472-473）、`owned` の `facility` 数 `=== r.placedFacilities`（L474）、`u.assignments` と `allocateVectorResidents()` 一致（L540-588）、`b.kind === "facility"` に `dwellings > 1 \|\| (dwellings > 0 && !trade-workhome.*)` 禁止（L150）<br>④ `r.assignedPopulation + r.unplacedPopulation + (r.outsideMapPopulation ?? 0) !== r.targetPopulation`（L427） | ① 新版（例: `vector-urban-v77`）を `urbanState.ts` と `validation/urban.ts` に登録<br>② 必要に応じ `u.settings` へ `settlementGroup` を追加<br>③ **D6 案 A 採用**: `u.report` に非住宅・中核収容枠 `coreHousedPopulation`（および内訳メタ）を新設し、`u.settings.population === r.targetPopulation`（L471）を保ったまま `requiredDwellings` と `allocateVectorResidents()`（L550-588）は一般住宅対象人口（`targetPopulation - coreHousedPopulation`）のみを担当する形へ拡張。`L150` や `L474` の施設検査を壊さずに分離<br>④ `L427` を `r.assignedPopulation + (r.coreHousedPopulation ?? 0) + r.unplacedPopulation + (r.outsideMapPopulation ?? 0) === r.targetPopulation` へ更新 |
   | `src/city-editor/generators/vector/validation/environment.ts`, `src/city-editor/generators/vector/monastery.ts`, `src/city-editor/generators/vector/inn.ts` | `environment.ts` が呼ぶ `monastery.ts` は `kind` が `["abbey", "friary", "orthodoxMonastery"]` 固定、`inn.ts` は `kind` が `["inn", "caravanserai"]` 固定かつ `site.domain` 内・水際検査を実施 | 拡張 *curia* フィールド／非キリスト教外観識別子（`monastery.ts`）、大型ハン・囲い場（`inn.ts`）、軍営・木柵領域（`environment.ts`）のスキーマ検証を追加 |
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

   - ※ 2・3・4・5 の上限閾値（`1500` / `1000`）を FMG 既定グループの上限（`fort: 1000`, `monastery`/`caravanserai`/`trading_post: 800`）よりやや緩めているのは、カスタムグループで規模上限を少し引き上げて定義した砦・修道院・隊商宿・交易所を救済する意図による。`descriptor.biome?.tags` が旧データで未設定の場合は 4・5 をスキップし 6〜9 へ進む。
   - ※ ユーザーが UI で `settlementGroup` を `"auto"` 以外へ明示変更した場合は、その明示選択が `descriptor.burg.group` より優先される（FMG 本体の `burg.group` データ自体は書き換えない）。

#### (B) 単独起動時（`settings.descriptor` が無い場合）

1. `settings.settlementGroup` が `"auto"` 以外の明示値ならそれを採用する。
2. `"auto"` の場合は以下の順で解決する。
   1. 既存互換の砦条件: `settings.mode === "fort"`、または `vectorFortChoice(settings)` が真（`config.features.citadel && !config.features.walls && targetPopulation <= FORT_MAX_POPULATION && plotFabric !== "burgage-village"`） → `"fort"`
   2. 沿道村落パターン: `settings.plotFabric === "burgage-village"` → `targetPopulation <= 150 ? "hamlet" : "village"`
   3. 市壁なし極小集落: `!settings.config.features.walls && targetPopulation <= 150` → `"hamlet"`
   4. 市壁なし村落: `!settings.config.features.walls && !settings.config.features.citadel && targetPopulation <= 2000` → `"village"`
   5. 大都市帯: `targetPopulation >= 5000` → `"city"`
   6. それ以外 → `"town"`

#### (C) 境界条件（人口 0・人口 2,000 超の村/小村・無道路集落・`capital`/`city` の特徴フラグ）

1. **人口 `0` / `1` 未満の扱い**:
   - `populationPlan.ts`（L35-36）の `validPopulationSettings()` は `Number.isInteger(v.targetPopulation) && v.targetPopulation >= 1` を要求するため、`PopulationGenerationSettings.targetPopulation` には最小 `1` を維持する（UI の `population` 入力も最小 `1` へクランプまたは警告）。
   - 一方、特殊 4 種（特に `fort` の門前支援小屋 0 戸ケース）で「一般住宅需要が 0 戸」になる場合は、`urban.ts` へ渡す `housingPopulation = 0`（および `required = 0`）を明示許容し、`getUrbanDwellings(0)` が `1` を返す点（`urbanDwellings.ts` L6）を回避する（`urban.ts` L330 と同じ `0` 分岐を適用）。
2. **人口 `2,000` 超の `village` / `hamlet`**:
   - 現行の `editorCity.ts`（L76）および `urban.ts`（L276）は `plotFabric === "burgage-village" && population > VILLAGE_MAX_POPULATION`（`2000`）で `"urban-village-population"` 例外を投げる。
   - FMG のロック済み高人口村（`burg.lock && burg.group === "village" && population > 2000`）または UI で人口 `> 2000` のまま `village` / `hamlet` を選択した場合、`handoffSettings.ts`（L31）と同様に `plotFabric` を `"compact-medium"`（`walls` あり時は `"burgage"`）へ安全側フォールバックし、診断メッセージ（例: `"village-population-fallback"`）を残して生成がクラッシュしないようにする。
   - UI 側（`VectorGenerationPanel.ts`）では `hamlet` 選択時に推奨上限 150 人、`village` 選択時に `burgage-village` 上限 2,000 人のツールチップ／注記を表示する。
3. **無道路／海路のみ集落（孤立島・海岸集落）での基準軸道路生成**:
   - FMG の離島などで `descriptor.roads` に陸路（`group !== "searoutes"`）が 0 本の場合、現行の `villagePlan.ts` は `layVillageStreet()`（L594）で海岸線に沿った通りを自動生成する。
   - 同様に `caravanserai` / `trading_post` / `monastery` で陸路 0 本の場合は、`layVillageStreet()` に倣い中心（または船着場背後の岸辺基準線）を通る短い基準軸道路（`origin: "automatic"`, 幅 `5 m`）を `pipeline.ts` の骨格構築前に 1 本生成し、`rebuildRoadGraph()` および `joinVectorGenerationAnchors()` で道路グラフへ接続した上で、門前・大門・船着場をこの軸へ接続する。
4. **`capital`・`city` の特徴フラグ優先順位**:
   - `capital` で `citadel === false`（FMG の `burg.citadel === false` または単独起動で城オフ）の場合は、城塞を無理に建てず、代わりに大聖堂ランク引き上げ＋拡大市民広場＋王宮／庁舎（`civic` 内の主建築または特別 `palace` 施設）で首都らしさを表現する。
   - `city` で明示的に `burg.walls === false` またはユーザー操作で `config.features.walls === false` とされた場合は、その明示設定を尊重して開放都市（`wall: "none"`）とし、単独起動 `"auto"` の初期状態のみ `walls: true` を既定とする。
5. **貧民街（`wantsShanty`）および一般郊外帯（`openTownRing` / `raiseVectorRibbonLand`）の抑止**:
   - 現行の `shanty.ts`（`wantsShanty()`）は単独起動時に `doc.context.requestedSettings?.config?.features?.shanty`（`DEFAULT_SITE_CONFIG` 既定 `true`）を直接参照し、`approachBands.ts`（`openTownRing()` L20-30）は `settlement === "fort"` と `plotFabric === "burgage-village"` のみを除外し、`urban.ts`（L775）も `settlement !== "fort" && wantsShanty(doc)` のみを見ている。
   - そのため、特殊 4 種（`fort`・`monastery`・`caravanserai`・`trading_post`）が `burgage-village` から離脱すると、貧民街や一般郊外リボン（`raiseVectorShantyLand()` / `raiseVectorRibbonLand()`）が誤発動する。これら 3 箇所および `pipeline.ts`（L1971）を `settlementGroup` 対応に改め、特殊 4 種（および `hamlet` の貧民街）では `config.features.shanty` や `burg.shanty` が `true` でも貧民街・一般郊外帯を抑止する。

### 4.3 UI 連携（`VectorGenerationPanel.ts`・`VectorCitySettingsPanel.ts`）

#### (1) UI 項目の配置と双方向同期

- **生成パネル（`VectorGenerationPanel.ts`）**: `plotFabric` 付近に `settlementGroup` の `<select>`（`"auto"` および 9 種）を配置する。`"auto"` 選択時は解決先の名称を補助テキストで示す。
- **都市設定パネル（`VectorCitySettingsPanel.ts`）**: 同じ `input.settings.settlementGroup` を編集・同期するコントロールを置き、FMG 連携時（`linked() === true`）であっても「CE 側の解釈グループを上書きして検証」できるよう、`settlementGroup` 自体は `linked()` による強制無効化対象（`VectorCitySettingsPanel.ts` L769-781）に含めない。

#### (2) 選択肢の連動・既存箇所の更新・不整合項目の無効化

| 対象箇所 | 現行の挙動 | 更新内容 |
| --- | --- | --- |
| `VectorCitySettingsPanel.ts`（L793-802） | `citadel` 判定は `descriptor.burg.citadel` / `config.features.citadel` のみ、`WALL_SETTINGS` 無効化は `plotFabric === "burgage-village"` のみ | `fort` 解決時は `citadel` を強制有効（`castleControls` 有効化）・`WALL_SETTINGS` と `plaza`/`shanty` を無効化。`monastery`/`caravanserai`/`trading_post` 解決時は `WALL_SETTINGS` と一般 `plaza`/`temple`/`shanty` を無効化（生成器側も `wantsShanty` / `openTownRing` で強制抑止） |
| `VectorGenerationPanel.ts`（L613-626） & `editorCity.ts`（L120, L131） | `wallPicked` 抑止条件が `villagePlots`（`plotFabric === "burgage-village"`）のみ | 都市市壁を持たない群（`fort`・`monastery`・`caravanserai`・`trading_post`・`hamlet`・`burgage-village` の `village`）すべてで `wall` 選択を無効化・`wallPicked` 抑止し、`wall: "none"` に固定 |
| `VectorGenerationPanel.ts`（L563-586 `develop`, L717-723 `refresh`） | `read().generation?.settings.settlement === "fort"` を直接見て `fortHousehold()` を呼ぶ | `settlementGroup` 解決関数（および旧 `settlement === "fort"` 互換）を通じて人口配分・再開発人口を決定する形へ刷新 |

#### (3) ステータス欄の人口内訳表示（`showUrban`）

`VectorGenerationPanel.ts` の `showUrban()`（L510-560）で、特殊 4 種については一般戸数だけでなく**収容先別の内訳**を表示する。

- `fort`: `総人口` / `城郭内収容` / `城外軍営収容` / `門前支援小屋` / `未配置`
- `monastery`: `総人口` / `修道院内郭・外郭収容` / `門前・領民小屋` / `未配置`
- `caravanserai`: `総人口` / `隊商宿本館・第2宿収容` / `付属囲い場・管理小屋` / `未配置`
- `trading_post`: `総人口` / `柵内商館・宿舎収容` / `柵外野営・丸太小屋` / `未配置`

---

## 5. 全 9 種の `burg.group` 別 都市生成仕様マトリクスと詳細設計

### 5.1 全 9 種の共通比較表

| 項目 | `capital`（首都） | `city`（大都市） | `town`（町） | `fort`（砦） | `monastery`（修道院） | `caravanserai`（隊商宿） | `trading_post`（交易所） | `village`（村） | `hamlet`（小村） |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **適用条件・目安人口帯** | `capital: true`（制限なし、多くは 2,000〜50,000+） | 非首都・5,000 人〜 | 既定都市（通常 800〜5,000 人） | 〜1,000 人（`max: 1`）※超過時も収容可 | 〜800 人（`max: 0.8`） | 〜800 人（`max: 0.8`）、乾燥帯・草原 | 〜800 人（`max: 0.8`）、森林・湿地・寒冷・山岳 | 100〜2,000 人（`min: 0.1, max: 2`） | 〜100 人（`max: 0.1`） |
| **人口配分（中核収容 vs 周辺一般住宅）** | 城/王宮居住は城枠、他 100% 一般都市住宅 | 城居住除く 100% 一般都市住宅 | 城居住除く 100% 一般都市住宅 | **中核（砦郭内＋外郭＋軍営）90〜100%** / 門前支援小屋 0〜10%（上限 4 戸） | **中核（修道院内郭＋外郭 *curia*）85〜95%** / 門前小屋 5〜15%（上限 8 戸） | **中核（本館＋第2宿）80〜95%** / 管理・茶屋小屋 5〜20%（上限 4 戸） | **中核（柵内商館・宿舎）70〜85%** / 柵外野営・丸太小屋 15〜30%（上限 6 戸） | 100% 沿道農村トフト（`burgage-village`） | 100% 沿道農村トフト（1 列・最小規模） |
| **敷地サイズ算出** | `meshlessCityRadius` ＋王宮/城＋大広場・施設面積 | `meshlessCityRadius` ＋城＋施設面積（`walledScale`） | `meshlessCityRadius` ＋城＋施設面積 | **実効郭収容面積＋軍営面積＋最小門前地**（`fortHousehold` 基準の市街地拡張を廃止） | **修道院本体（`~3,870 m²`）＋拡張 *curia*（`~3,000–12,000 m²`）＋門前小作帯** | **専用ハン敷地（`1,225–4,875 m²`）＋囲い場＋給水地** | **木柵郭（`1,225–4,900 m²`）＋船着場＋野営地** | `villageHalfExtentMeters` / 街道沿い展開（円敷地不使用） | `villageHalfExtentMeters`（最小 120〜200 m、1 ブロック程度） |
| **市壁・堀・防壁** | 原則石造市壁（二重市壁・稜堡対応）、堀あり可 | 既定石造市壁（明示オフ時は尊重。片岸時は `riverBankWall`） | `walls` 設定に従う（1,500 人以上石、未満木） | **都市市壁なし（`wall: "none"`）**。城自体の幕壁/木柵/稜堡＋堀＋外郭防柵 | **都市市壁なし**。修道院 *curia* 囲壁（水域制約は市壁同等に検査） | **都市市壁なし**。隊商宿の無窓外壁・隅塔・強化大門 | **都市市壁なし**。木柵（`KitWall` timber）＋隅櫓（`KitTower` watch） | 市壁なし（`walls && pop > 1000` の特例のみ `burgage`） | 常に市壁なし |
| **主役施設・骨格配置** | 城（または王宮/庁舎）＋大広場＋大聖堂（tier 4〜5）＋ギルド群 | 城＋中核広場＋聖堂（tier 3〜4）＋商業街・港 | 城（任意）＋広場＋教会（tier 1〜3）＋工房 | **主役＝砦（`castleKit`＋外郭＋軍営）**。`fortKeepsToItsBank`（単独起動時も適用）で不要な架橋を禁止 | **主役＝修道院複合体（`monasteryLayout.ts` 拡張版）**。街道接点（無道路時は基準軸自動生成） | **主役＝隊商宿複合体（`caravanseraiPlan.ts`）**。主要街道（無道路時は基準軸）に直結 | **主役＝木柵交易所郭＋船着場**。水際または街道交点（無道路時は基準軸）に配置 | 街道交差点＋小教会＋墓地＋`villageGreen`（任意） | 交差点（または単路）＋小礼拝堂（`temple: true` 時のみ） |
| **街路・区画パターン** | `compact-medium-v2` / `burgage-dense` | `compact-medium-v2` / `burgage-dense` | `compact-medium`（FMG 連携既定）/ `compact-medium-v2` / `burgage-dense`（注: §5.2.5） | 一般都市区画を生成しない（軍道・練兵場・軍営配列） | 一般都市区画を生成しない（*curia* 内配置＋門前数戸＋耕牧地） | 一般都市区画を生成しない（中庭＋囲い場＋小バザール列） | 一般都市区画を生成しない（柵内中庭＋柵外野営配列） | `burgage-village`（街道両側トフト＋裏小路、1〜2 列） | `burgage-village` 最小構成（`tier: 1` のみ、`tier: 2`・裏小路・`villageGreen` なし） |
| **施設プログラム・`civic`** | `buildPopulationFacilityRequests()` 全種＋`civic`（王宮/大広場・大聖堂・ギルド会館・市場日） | `buildPopulationFacilityRequests()` 全種＋`civic`（広場・教会・市場日） | `buildPopulationFacilityRequests()`＋`civic`（規模相応） | **一般都市工房オフ**。軍事支援のみ（郭内設備＋門前鍛冶/小宿）。**一般教区教会・一般広場なし** | **一般都市工房オフ**。修道院内自給設備＋修道院墓地のみ。**一般教区教会・一般広場・二重墓地なし** | **経済/交通量非依存で専用生成**。付属設備は蹄鉄工・浴場・給水場・小バザール。**欧州教会・市場十字架なし** | 倉庫・商館・船着場・鍛冶・桶屋・季節野営のみ。**欧州教会・市場十字架なし** | 農村適応最小セット（鍛冶・宿・製粉）＋小教会・墓地 | 施設 0〜1 軒（鍛冶または水車のみ）＋小礼拝堂（`temple: true` 時） |
| **3D / MV 資産** | `castleKit`, `catalogue:basilica-temple`, `town-church-*`, `opusGuildHouse`, `opusWorkhome`, `townWalls` | 同左（規模に応じ `town-church-large` / `collegiate`） | `castleKit`, `town-church-parish`, `village-chapel`, `opusWorkhome` | `castleKit`, `createGarrisonBuilding`（`barracks`/`command`/`service`/`magazine`）, 新規汎用軍用天幕・支援小屋 | `createMonastery`（`abbey`/`friary`/`orthodoxMonastery`）, 拡張 *curia* 付属棟, 非キリスト教外観プロファイル（`friaryMeshes.ts`） | `createCourtyardLodging` 拡張（`facilityMeshes.ts` 接続）, 固定寸オプション `balkan-caravanserai`, 新規囲い場・モスクキオスク | `castleKit`（`KitWall` timber 木柵＋`KitTower` watch 隅櫓）, 新規商館・大型倉庫・桟橋・汎用野営テント | `villageFarmstead`（longhouse / cottage / barn, `village-cottage` 相当）, `village-chapel` | 簡素コテージ中心（`villageFarmstead` 小区画）、`village-chapel`（任意） |

> **水域・橋梁の共通不変条件**: 全 9 種を通じ、河川横断橋は `src/utils/bridgeSkewPolicy.ts` の角度上限（`BRIDGE_SKEW_PREFERRED_DEGREES = 10°`, 古代・中世 石造 `15°` / 木造 `20°`, 近世 `25°`, 近代 `30°`、`BRIDGE_SKEW_MAX_DEGREES = 30°`）を超えないこと。また市壁・城壁・修道院 *curia* 囲壁・交易所木柵（`role === "wall"` または壁面検査対象）は非河川水域（海・湖）の内側へ `2.0 m` を超えて張り出さず、河川に沿って水中を走らないこと（`src/city-simulator/core/ceImportVerify.ts` の `detectWallWaterViolations` で自動検証）。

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

この算術矛盾を解消するため、現行の `FORT_GARRISON_SHARE = 0.54` および「残り 46% を一般住宅とする」方式を廃止し、実際の配置建物から算出する **3 層収容方式** へ改定する。

1. **支援小屋上限の決定（`P_support`）**:
   - 門前支援住宅の上限戸数を単調非減少な式 `supportDwellings = Math.min(4, Math.floor((Math.max(0, targetPopulation) * 0.08) / URBAN_DWELLING_SIZE))`（`URBAN_DWELLING_SIZE = 4.5`：`0〜56` 人で `0` 戸、`57〜112` 人で `1` 戸、`113〜168` 人で `2` 戸、`169〜224` 人で `3` 戸、`225` 人以上で最大 `4` 戸）とし、人数換算を `P_support = Math.min(targetPopulation, Math.round(supportDwellings * URBAN_DWELLING_SIZE))`（`0〜18` 人、全人口の `0〜8%` 帯）と定める。一般住宅街区は作らない。
2. **砦郭内・外郭の実際の兵舎収容人数（`P_castle`）**:
   - `castleCourt.ts` で実際に配置された郭内建物（`barracks`・`service` レンジ・`great_hall` 上層等）の**実フットプリント面積の合計 `A_quarters`** に、階数係数 `storeys`（`motte-bailey` は `1`、中世石造 `barracks` は `2`、近世 `bastion-citadel` 兵舎は `2`）を掛け、兵員 1 人あたり必要床面積 `BARRACKS_M2_PER_SOLDIER = 12 m²` で割って算出する（`tiny` で `curtain-range-*` が 0 棟の場合は主塔・小兵舎分の実面積のみカウントし、概算目安は `tiny: 20〜40人`、`small: 60〜120人`、`standard: 150〜300人`、`large: 300〜600人`）。
   - `targetPopulation > 300` かつ用地余裕がある単独・平地の `fort` では、`CastleSize` を `large`（`18,000 m²`）へ引き上げるか外郭（outer bailey）を追加して `P_castle` を拡大する。
3. **城外軍営の展開（`P_camp`）と `coreHousedPopulation` 計上**:
   - `P_camp = Math.max(0, targetPopulation - P_castle - P_support)` を城外軍営に割り当てる。特に `tiny` で兵舎レンジが入らない場合や `300〜1,000` 人規模で郭面積を超える場合、この残余すべてを城外軍営（`fortCamp.ts` 新設）が吸収する。
   - 軍営は街道沿いの平坦地（`fortKeepsToItsBank` で渡河橋なし時は自岸内限定）に、軍用兵舎棟（`createGarrisonBuilding({ kind: "barracks" })`、1 棟 `18 × 8 m × 2階 = 288 m²` ≒ `24` 人収容）と汎用軍用天幕（1 基 6〜10 人収容）を規則配列で並べ、馬繋場・輜重車置場を添える。
   - 実際に収容できた `P_castle + P_camp` を `u.report.coreHousedPopulation` に計上し、一般住宅割当（`allocateVectorResidents()`）には残余 `targetPopulation - coreHousedPopulation`（原則 `P_support` と一致）のみを渡す（D6 案 A）。

##### (c) `castleChoice.ts`・単独起動河川・教会抑止の修正

- **`vectorCastleChoice()` の強制適用**: `settlementGroup === "fort"` の場合、`descriptor.burg.citadel` や `config.features.citadel` の真偽にかかわらず必ず城塞を生成する。また `FORT_MAX_POPULATION = 1000` は `"auto"` 判定時の目安に留め、明示的に `settlementGroup === "fort"` が選ばれた場合は 1,000 人超でも動作させる（`editorInput.ts` L154 の `garrisonCastleSize` とも連動）。
- **`fortKeepsToItsBank()` の単独起動対応**: 現行（`castleChoice.ts` L75-76）は `!!site?.descriptor` を前提としている。単独起動（`!site?.descriptor`）かつ河川がある場合でも、渡河橋（`site.crossings` や有効な橋梁）を持たない `fort` は対岸へ郭や軍営を広げないよう条件を統一する。
- **一般都市工房・一般教区教会・一般広場・貧民街の抑止**:
  - `urban.ts` で `settlementGroup === "fort"` のときは `buildPopulationFacilityRequests()` を**呼び出さない**。
  - `editorInput.ts` で `civicOptions.temple = false`, `civicOptions.plaza = false` とし、`pipeline.ts`（L1741-1747）の `"civic-centre-unplaced"` 警告を抑止する。礼拝は城内 `chapel` が担い、墓地は城外の軍用墓地 1 か所のみ許容する。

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
- **規模拡大（*curia* 拡張）と収容式**:
  - 内郭の修道士・平修士寮（`range`）収容人数 `P_inner` に加え、人口に応じて外郭 *curia*（全体敷地面積 `~6,000〜16,000 m²`）を段階拡張し、巡礼宿坊（*hospitium*）・施療院・救貧院・平修士宿舎・厨房／製パン／醸造棟・大型納屋・水車（河川近接時）・薬草園・果樹園・修道院墓地を収める。
  - 外郭 *curia* を囲む囲壁は、CE 上の壁ポリライン（`role: "wall"` として扱うか、または `ceImportVerify.ts` の `detectWallWaterViolations` で検査対象に含める）として扱い、**水域へ張り出さない**ことを保証する。
  - 門前の世俗領民・小作小屋は内郭＋*curia* で収容しきれない最小限（**0〜8 戸**）に制限し、周囲は `raiseVectorLandUse()` による農地・牧草地にする。
- **非キリスト教圏・プロテスタント外観切替と二重教会/墓地抑止**:
  - 非キリスト教圏やプロテスタント圏の 3D 外観は、`monastery.ts`（`Monastery` 型への文化・外観プロファイル識別子の追加）と `src/city3d/three/friaryMeshes.ts` で中庭・僧房群の平面をベースに屋根・塔形状・壁仕上げを切り替える（古典古代は周柱式聖域・バシリカ風、イスラーム圏はアーチ中庭＋ドーム小堂等）。
  - `editorInput.ts` で `civicOptions.temple = false`, `civicOptions.plaza = false` とし、`pipeline.ts`（L1741-1747）の `"civic-centre-unplaced"` 警告を抑止する。さらに `civic.ts`（L98-113）は `temple: false, plaza: false` でも `burial === "churchyard"` の場合に `feature:civic-cemetery` を単独生成するため、`settlementGroup === "monastery"` ではこの一般墓地も抑止し、修道院内の墓地のみとする。また `wantsShanty`（`shanty.ts`）と `openTownRing`（`approachBands.ts`）で貧民街・一般郊外リボンを抑止する。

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
  - したがって、`settlementGroup === "caravanserai"` では `gateInnPlacement.ts` ではなく新設の専用生成器 **`caravanseraiPlan.ts`** を用い、**経済データ（`descriptor.economy`）および街道交通量（`road.traffic`）に一切依存せず**、集落の中心付近（主要街道沿い。無道路時は基準軸道路を生成し `doc.connections` へ接続）に隊商宿複合体を無条件に生成する。
- **規模・配置・3D 接続**:
  - 中核ハンの寸法は人口に応じて、小規模 `35 × 35 m`（`1,225 m²`、常駐＋滞在計 `~80` 名）、標準 `55 × 50 m`（`2,750 m²`、計 `~200` 名）、大型 `75 × 65 m`（`4,875 m²`、スルタン・ハン相当、計 `~380` 名）とする。300〜800 人帯では第 2 ハン＋付属隊商囲い場（corral）＋給水池＋小バザール＋管理人小屋（0〜4 戸）で残余を収容し、`site.domain` を必要な矩形領域へ拡張して `inn.ts` および `mapCrop.ts` の境界検査と整合させる。
  - 3D 表現は **`createCourtyardLodging()`（`src/buildings/facilities/siteFacilities.ts`）の拡張**（可変寸法、中央水盤・キオスク礼拝堂・冬季大厩舎翼・囲い場）を主軸として `facilityMeshes.ts` で描画し、中〜小型やバルカン／オスマン系文化では固定寸法（`34 × 30 m`）の `balkan-caravanserai` を選択肢として `facilityMeshes.ts` へ接続できるようにする。
  - `civicOptions.temple = false`, `civicOptions.plaza = false` とし、`pipeline.ts` の `"civic-centre-unplaced"` 警告、`civic.ts` のヨーロッパ風教区教会・一般墓地・市場十字架（`vectorCrossTown`）・`burgage-village` 農村トフト、および `shanty.ts` / `approachBands.ts` による貧民街・一般郊外リボンを抑止する。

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
- **木柵郭の構成**: 一辺 `35〜70 m` の方形〜多角形の木柵（壁体・隅櫓は石造専用の `townWalls.ts` ではなく、木柵表現を持つ **`castleKit.ts` の `KitWall`［`material: "timber"`］＋ `KitTower`［`kind: "watch"`］** をベースに構成）で中庭を囲み、内部に商館兼支配人宅・大型倉庫（1〜3 棟）・労務者／警備宿舎・鍛冶場・桶屋（`cooperage`）・備蓄庫を置く。木柵のポリラインは `detectWallWaterViolations` の検査対象とし水域へ張り出させない。
- **柵外構成**: 季節交易民の野営地（新設の汎用季節／野営テントモデル群。16 世紀王室用の `TUDOR_LODGING` は流用しない）＋資材置場＋丸太小屋（`0〜6` 戸）。
- **抑止項目**: `burgage-village` 農村トフト、石造市壁、一般教区教会・一般墓地・市場十字架・`civic-centre-unplaced` 警告、一般都市工房群（`buildPopulationFacilityRequests()`）、および `shanty.ts` / `approachBands.ts` による貧民街・一般郊外リボンは生成しない。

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

`CityEditorPage.ts`・`meshlessCityPerformance.ts`・`BurgCityPreview.tsx` が呼ぶ `vectorHandoffSettings()` と、`editorInput.ts` / `urban.ts` 内の `plotFabric === "burgage-village"` 依存分岐が後続の特殊群実装と衝突するため、これらを **Phase G0** へ前倒しする。

| Phase | 内容 | 対象主なファイル | 完了条件 |
| --- | --- | --- | --- |
| **G0** | 型定義・`"auto"` 解決関数（`resolveVectorSettlementGroup`）・後方互換レイヤ（`settlement: "fort"`）・**`handoffSettings.ts` 刷新と `editorInput.ts`/`urban.ts`/`shanty.ts`/`approachBands.ts` の `burgage-village` / `fort` 分岐の `settlementGroup` ベース移行**・`validation/document.ts` / `generation.ts` / `wallShape.ts` のコンテキスト・設定許可キー更新 | `generationSettings.ts`, `vector/generation.ts`, `document.ts`, `settlementGroup.ts`（新設）, `handoffSettings.ts`, `editorInput.ts`, `urban.ts`, `shanty.ts`, `approachBands.ts`, `wallShape.ts`, `validation/document.ts`, `validation/generation.ts`, `castleChoice.ts` | 既存全テスト通過、`settlementGroup` 解決テスト通過、特殊 4 種が `handoffSettings` で誤って `burgage-village` に入らず貧民街・一般郊外帯も抑止されること |
| **G1** | UI 対応（`VectorGenerationPanel.ts`, `VectorCitySettingsPanel.ts` の `settlementGroup` 選択・双方向同期・連動無効化・`wallPicked`/`develop`/`refresh` 更新・ステータス内訳表示）・`i18n`・`settingSupport.ts` & `docs/plan/data/ce-meshless-parity.json` 更新 | `VectorGenerationPanel.ts`, `VectorCitySettingsPanel.ts`, `editorCity.ts`, `settingSupport.ts`, `ce-meshless-parity.json`, `i18n` | `settingSupport.test.ts` 通過、UI から全 9 種＋`"auto"` を選択・生成でき、不整合設定が無効化されること |
| **G2** | `fort` 刷新（`FORT_GARRISON_SHARE = 0.54` 撤廃、実効郭収容＋城外軍営 `fortCamp.ts` による 3 層収容、単調式による門前支援 0〜4 戸、一般都市工房・一般教会/広場・`civic-centre-unplaced` 抑止、単独起動河川の `fortKeepsToItsBank` 拡張）、`validation/urban.ts`（`u.report.coreHousedPopulation` 導入と `u.algorithm` / L427 / L471 / L550-588 更新） | `castleChoice.ts`, `castle.ts`, `castleCourt.ts`, `fortCamp.ts`（新設）, `editorInput.ts`, `pipeline.ts`, `urban.ts`, `urbanState.ts`, `urbanCapacity.ts`, `validation/urban.ts` | 人口 50〜1,000 人の `fort` で一般住宅街・一般教区教会が建たず、郭＋軍営で `coreHousedPopulation` に収容かつ `validateVectorDocument` 通過 |
| **G3** | `monastery` 刷新（`monasteryCountFor()`・`religiousHousesFor()` バイパス、実寸法 `62 × 47.5 m` 基盤の *curia* 拡張、一般教会・二重墓地・`civic-centre-unplaced`・一般工房・`shanty.ts` / `approachBands.ts` 抑止、無道路時基準軸、`src/city-editor/generators/vector/monastery.ts` / `validation/environment.ts` 更新） | `monasteries.ts`, `monasteryLayout.ts`, `editorInput.ts`, `civic.ts`, `pipeline.ts`, `urban.ts`, `shanty.ts`, `approachBands.ts`, `src/city-editor/generators/vector/monastery.ts`, `validation/environment.ts` | 人口 50〜800 人・非キリスト教/古典古代/プロテスタントを含む `monastery` で必ず修道院複合体が建ち `validateVectorDocument` 通過 |
| **G4** | `caravanserai`・`trading_post` 専用生成器（`gateInnPlacement.ts` から分離した `caravanseraiPlan.ts`、木柵＋倉庫＋船着場＋野営 `tradingPostPlan.ts`、無道路時基準軸、欧州式施設・広場・一般墓地・`shanty.ts` / `approachBands.ts` 抑止、`src/city-editor/generators/vector/inn.ts` / `mapCrop.ts` / `ceImportVerify.ts` 検査更新） | `inns.ts`, `caravanseraiPlan.ts`（新設）, `tradingPostPlan.ts`（新設）, `editorInput.ts`, `pipeline.ts`, `urban.ts`, `shanty.ts`, `approachBands.ts`, `mapCrop.ts`, `src/city-editor/generators/vector/inn.ts`, `ceImportVerify.ts` | 経済オフ・交通量 0 の単独起動・離島でも隊商宿・交易所が専用構成で生成され、*curia*・木柵が水際違反しないこと |
| **G5** | `hamlet`〜`capital` 差別化調整（`hamlet` 1 列制限、`capital` 王宮/庁舎・大広場強調）と 3D / MV 連携（汎用軍用/野営テント新設、木柵 `castleKit` timber 接続、`createCourtyardLodging` 拡張と `balkan-caravanserai` 接続、非キリスト教修道院外観 `friaryMeshes.ts` 接続） | `villagePlan.ts`, `civic.ts`, `src/city3d/three/facilityMeshes.ts`, `src/city3d/three/friaryMeshes.ts`, `src/city-editor/renderers/vector/renderData.ts`, `src/buildings/` | 全 9 種の差別化および新規・拡張 3D 施設の描画がエラーなく表示されること |
| **G6** | 総合回帰検証・City Simulator 互換対応（`ceImport.ts` 非住宅収容・`mapCeFacilityToShopType` / `SHOP_SPECS` 対応）・ドキュメント最終化 | `src/city-simulator/core/ceImport.ts`, `ceImportVerify.ts`, `types.ts`, テスト群, 本設計書 | CLI 観測・3D 目視・CS 検証ループ（`npm run cs:loop`）が基準を満たすこと |

### 6.2 検証方針

1. **ユニットテスト（Vitest）**:
   - `resolveVectorSettlementGroup()` の全 9 種・カスタムグループ（`biomeTags` 含む）・単独起動後方互換テスト。
   - `settingSupport.test.ts` による `MESHLESS_SETTING_SUPPORT` と `ce-meshless-parity.json` の一致テスト。
   - `fort` / `monastery` / `caravanserai` / `trading_post` / `hamlet` の不変条件と `validateVectorDocument()` 完全通過テスト。
   - `bridgeSkewPolicy.ts` の角度上限と `verifyCeImportFidelity()` の `wallWaterViolations === 0` の自動アサーション。
2. **CLI 生成観測**:
   - 単独起動シード複数件および FMG 実世界（9 種すべてを含む地図）から各グループを抽出し、生成時間・建物数・収容率・未配置理由（`unplacedFacilities`）を集計する。
3. **3D 目視確認**:
   - CE 3D ビューで `fort`（内郭＋外郭＋軍営）・`monastery`（回廊＋*curia*＋耕地）・`caravanserai`（中庭ハン＋囲い場）・`trading_post`（木柵＋船着場＋野営）の各スケール（最小・中・最大）を目視確認する。

### 6.3 City Simulator 互換方針

`src/city-simulator/core/ceImport.ts`・`src/city-simulator/core/ceImportVerify.ts`・`npm run cs:loop -- --count 10 --strict` との互換性を保つため、以下の 4 点を実装要件とする。

1. **非住宅都市の CS 取り込み人口ゼロ問題の解消（`ceImport.ts` L42, L616-656）**:
   - 現行 `ceImport.ts` は `doc.fabric.cells` と `building.kind === "housing"` のみから `rawHouses`（住民ドット、`PEOPLE_PER_DWELLING = 5` 換算）を生成するため、一般民家が 0〜数戸の特殊 4 種では CS 側の `totalPopulation` が 0〜数人となりカバレッジ・移動シミュレーションが破綻する。
   - **D6 案 A に基づく対策**: `ceImport.ts` が `doc.urban?.report.coreHousedPopulation`（および内訳となる `env.features["feature:castle"]`, `env.monasteries`, `env.inns`, 軍営・交易所の中核収容構造物）を参照し、中核収容人口分の居住ノード（`rawHouses` の住人ドット）を各収容構造物の中心／入口最寄り道路ノードへ展開する。
   - 店舗機能と滞在者収容を兼ねる構造物（隊商宿の本館など）は、**`rawHouses`（滞在者・職員の居住ノード）と `rawShops`（`tavern` / `market` 等の店舗ドット）の双方へ役割を分離して登録**し、居住と訪問の双方が破綻しないようにする。
2. **`landmark` を含む施設マッピングと `unmappedPlacements` 回避（`ceImport.ts` L663-674, `ceImportVerify.ts` L581-595）**:
   - 現行は `kind === "facility"` と `"landmark"` を区別なく `mapCeFacilityToShopType()` に通し、`null` が返ると `ceImportVerify.ts` の `unmappedPlacements` に計上される。
   - したがって、新設する軍営・修道院付属棟・隊商宿付属・交易所倉庫・王宮/庁舎については、`mapCeFacilityToShopType()`（`ceImport.ts` L74-119）で適切な `ShopTypeId`（倉庫→`warehouse`、隊商宿→`tavern`、鍛冶→`smithy`、製パン→`bakery`、礼拝堂→`church`、非商業な軍営兵舎・火薬庫・門番所・見張櫓は `SHOP_SPECS` 上の `visitWeight: 0` 工業/軍事枠または `ceImportVerify.ts` 側の非店舗中核構造物除外ルール）へ明示的に対応付け、`unmappedPlacements` が増加しないようにする。
3. **壁と水域の検査（`wallWaterViolations`、`ceImportVerify.ts` L226-315）**:
   - 現行 `detectWallWaterViolations()` は `doc.paths` の `role === "wall"` のみを検査する。修道院 *curia* 囲壁、交易所木柵、砦外郭防壁についても `role === "wall"` で表現するか、`detectWallWaterViolations()` 側の検査対象に含めて水域内 `2.0 m` 超張り出し・川沿い走行を自動検知する。
4. **道路連結性（`csGraph.unreachableHouses` / `unreachableShops` / `unbridgedRiverCrossings`）**:
   - 無道路集落で自動生成した基準軸を含め、郭内・軍営・門前・船着場・野営地・修道院・隊商宿のすべてが道路グラフと連結され、渡河点は `bridgeSkewPolicy.ts` 準拠の橋またはフェリーとして解決されること。

### 6.4 決めること（未決事項と推奨案）

| # | 論点 | 選択肢 | 推奨案と理由 |
| --- | --- | --- | --- |
| **D1** | **FMG `fort` 人口上限（`max: 1` = 1,000 人）の扱い** | 案 A: FMG 側の `fort.max` を 0.3〜0.4（300〜400 人）へ引き下げる<br>案 B: FMG 側は据え置き（`max: 1`）、CE 側で実効郭収容＋外郭＋城外軍営により最大 1,000 人を収容する | **案 B**（既存 FMG セーブ・人口統計を壊さず、単独起動で 1,000 人の要塞をテストする需要にも対応できるため） |
| **D2** | **`fort` 門前支援小屋の上限戸数** | 案 A: 完全に 0 戸（城外施設も置かない）<br>案 B: 0〜4 戸（門前鍛冶・小宿・番小屋のみ、一般民家街区は作らない） | **案 B**（中世〜近世の砦門前に必ず生じる馬繋場・門前鍛冶・小宿の最小リアリティを保ちつつ、街区化を防ぐ） |
| **D3** | **`SettlementGroup` UI の主配置** | 案 A: `VectorGenerationPanel.ts` のみに置く<br>案 B: `VectorCitySettingsPanel.ts` のみに置く<br>案 C: 両パネルで同一 `input.settings.settlementGroup` を同期表示し、FMG 連携時でも上書き検証可能にする | **案 C**（単独起動テスト時は生成パネル上で `population` / `plotFabric` と並べて即座に切り替えられ、都市設定側との同期も崩れないため） |
| **D4** | **非キリスト教圏・古典古代・プロテスタント `monastery` の 3D 外観** | 案 A: 当面は未生成（空のまま）にする<br>案 B: `orthodoxMonastery` 平面をベースに `friaryMeshes.ts` で文化別壁・屋根材を適用し、後に専用 MV 部品を追加する | **案 B**（`burg.group === "monastery"` なのに修道院が 1 棟も建たない破綻を確実に解消するため） |
| **D5** | **保存データ（`VectorCityDocument`）の後方互換** | 案 A: `settlement: "fort"` を削除し `settlementGroup` のみに統一する<br>案 B: `settlementGroup` を正としつつ、`fort` 時は `settlement: "fort"` も併記して旧コード・テストとの互換を維持する | **案 B**（既存テストと旧保存文書の読込互換性を壊さずに段階移行できるため） |
| **D6** | **中核収容人口の `urban.ts` 計上と CS 取り込み方式** | **案 A**: `u.report` に `coreHousedPopulation` を別枠追加して一般戸数・`placedFacilities` から分離し、一般住宅割当（`requiredDwellings`, `allocateVectorResidents()`）には `targetPopulation - coreHousedPopulation` を渡し、`ceImport.ts` は中核収容地物から居住ノードを展開する<br>**案 B**: 軍営・寮・ハン宿房・交易所宿舎の施設へ `dwellings >= 1` を許可し `assignments` へ計上する | **案 A**（`fort` 郭内 `feature:castle`・`monastery`・`inns` 等は `doc.placements` を持たないため案 B 単独では `L427`/`L471`/`L550-588` の不変条件を満たせず、`facility` に `dwellings` を持たせると `r.placedFacilities` 混入や `4.5` 人/戸換算誤差を生む。案 A は既存施設検査と綺麗に分離しつつ `r.assignedPopulation + coreHousedPopulation + r.unplacedPopulation + (r.outsideMapPopulation ?? 0) === r.targetPopulation` を厳密に満たせるため） |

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
| **R1-6** | 必須 | `gateInnPlacement.ts` の面積上限（`~60.1 × 46.1 m`）と `insideTown` 拒否から分離した `caravanseraiPlan.ts` 新設を明記。`balkan-caravanserai`（`34 × 30 m` 固定寸法）と現行 `facilityMeshes.ts`（`createCourtyardLodging`）および `dungeon-editor/core/gen/caravanserai.ts` の実態に即して記述を修正 |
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
