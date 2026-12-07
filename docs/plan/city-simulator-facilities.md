# City Simulator 施設拡充・迷惑施設モデル設計書

## 1. 背景と課題

現在の City Simulator（CS：`src/city-simulator/`）はプロトタイプ段階の 5 業種（`bakery`, `well`, `market`, `tavern`, `smithy`）のみを扱っている。CE（City Editor）には、人口需要に基づく職種施設（`populationFacilityRequests.ts` / `occupations.csv`）、水場（`urban.wells`）、教会・修道院（`civic:church`, `environment.monasteries`）、ギルド会館・作業場（`environment.guilds`）、宿屋（`environment.inns`）、市場・倉庫（`environment.features`, `environment.commerce`）、水車・風車（`environment.watermills`, `environment.landmarks.windmills`）、公園（`urban.parks`, `environment.landscape.parks`）など多様な施設が存在するが、以下の課題があった。

1. **施設種類の不足と取りこぼし**: CE の多様な施設が 5 業種へ強引に集約されるか、インポート対象外（`doc.urban.wells` や `doc.environment.*` は未取り込み）となっていた。
2. **皮なめし場（`tannery`）の誤分類と不自然な人流**: `ceImport.ts` の `mapCeFacilityToShopType` において、`market` 判定の正規表現に部分一致の `shop` が含まれていたため、CE のモデル ID `trade-workshop.dedicated-wet-tannery` などが `market` に誤分類されていた。結果として、水質汚濁を避けて川下に配置された皮なめし場へ大量の住民ドット（`ResidentAgent`）が買い物に向かう不自然な挙動が発生していた。
3. **非公開工業・迷惑施設の役割未分離**: 皮なめし場や窯・郊外作業場、製粉所・倉庫などは一般住民が日常的に買い物へ行く場所ではなく、関係者および物流荷車（`CartAgent`）のみが往来する場所である。特に皮なめし場・鍛冶屋・窯などは悪臭・騒音・煤煙を発生させ、周囲の住宅の快適性（`comfort`）を低下させる迷惑施設として扱う必要がある。

## 2. 施設分類と 14 業種の定義

`ShopSpec` に施設の役割区分 `FacilityRole`（`"service" | "industry" | "nuisance"`）を導入し、CE の施設体系に対応した 14 業種（`ShopTypeId`）へ拡充する。

| 役割 (`role`) | ID (`ShopTypeId`) | 表示名 | 主な CE 対応先 | 徒歩圏 (m) | 収容人数 | 快適性重み (`comfortWeight`) | 迷惑半径 (m) / 減点 | 住民訪問重み (`visitWeight`) | 荷車配送 (`needsCartDelivery`) |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | :---: |
| `service` | `bakery` | Bakery | `baking` | 210 | 320 | 0.22 | 0 / 0 | 0.24 | Yes |
| `service` | `butcher` | Butcher & Fish | `butchery`, `fishmongery` | 230 | 380 | 0.14 | 0 / 0 | 0.16 | Yes |
| `service` | `well` | Well | `urban.wells` (`well`, `publicBasin`, `cistern`, `spring`) | 155 | 260 | 0.22 | 0 / 0 | 0.22 | No |
| `service` | `market` | Market | `features[kind=market]`, `commerce.yards` (livestock/grain/retail) | 380 | 950 | 0.14 | 0 / 0 | 0.14 | Yes |
| `service` | `tavern` | Tavern & Inn | `brewing`, `environment.inns` | 260 | 420 | 0.09 | 0 / 0 | 0.09 | Yes |
| `service` | `craft` | Craft Shop | 街中ショップハウス（`tailoring`, `weaving`, `shoemaking`, `furriery`, `leatherGoods`, `saddlery`, `goldsmithing`, `cooperage`, `joinery`, `bowyery`, `cutlery`, `metalwares`, `bookTrades`, `printing`, `instrumentMaking`） | 280 | 450 | 0.07 | 0 / 0 | 0.07 | Yes |
| `service` | `church` | Church | `civic:church`, `features[kind=temple]`, `environment.monasteries` | 360 | 900 | 0.08 | 0 / 0 | 0.05 | No |
| `service` | `park` | Park | `urban.parks`, `landscape.parks`, `features[kind=park]` | 240 | 500 | 0.04 | 0 / 0 | 0.03 | No |
| `industry` | `guild` | Guild Hall | `guild:*`, `civic:plaza-guildhall`, `environment.guilds.halls` | 0 | 0 | 0 | 0 / 0 | 0.02 | Yes |
| `industry` | `mill` | Mill | `milling`, `environment.watermills` (`gristmill`, `fulling`), `landmarks.windmills` | 0 | 0 | 0 | 0 / 0 | 0 | Yes |
| `industry` | `warehouse` | Warehouse | `commerce.warehouses`, `commerce.yards[form=granary]` | 0 | 0 | 0 | 0 / 0 | 0 | Yes |
| `nuisance` | `smithy` | Smithy | `smithing`, `guilds.yards[smithyYard]`, `watermills[forge]` | 0 | 0 | 0 | 80 / 0.20 | 0.01 | Yes |
| `nuisance` | `tannery` | Tannery | `tanning`, `dedicated-wet-tannery`, `tanners-row` | 0 | 0 | 0 | 135 / 0.35 | 0 | Yes |
| `nuisance` | `kiln` | Kiln & Yard | `limeAndTile`, `pottery`, `glazing`, `chandlery`, `ropemaking`, `guilds.yards` (`limeKiln`, `timberYard`, `stoneYard`, `sandYard`, `bleachingField`) | 0 | 0 | 0 | 105 / 0.26 | 0 | Yes |

## 3. 評価モデル・エージェント行動の変更

### 3.1 静的カバレッジと快適性評価（`coverage.ts`）

- **サービス割当対象**: `spec.role === "service"` かつ `serviceRadiusMeters > 0`・`capacityPeople > 0` の業種のみ、住宅から店舗への距離昇順キャパシティ割当を行う。`industry` / `nuisance` 施設は一般住民の生活サービス充足対象としない。
- **迷惑度（`disamenity`）の算出**: `disamenityRadiusMeters > 0` の施設（`smithy`, `tannery`, `kiln` など）について、直線距離に応じた線形減衰ペナルティを各住宅へ加算する。複数施設（川下の皮なめし場群など）の重複を考慮し、上限を `0.65` とする。
- **迷惑影響人口の集計**: `ShopTypeSummary` に `affectedPeople`（その業種の迷惑半径内に含まれる住宅の延べ人口）を追加し、迷惑施設がどれだけの住民の快適性を下げているかを UI 上で可視化する。

### 3.2 エージェント移動と物流（`simulation.ts`）

- **一般住民ドット（`ResidentAgent`）**:
  - `visitWeight > 0` かつ都市内に実際に存在する（またはサービス対象である）施設種別から目的地を選ぶ。
  - `tannery`, `kiln`, `mill`, `warehouse` は `visitWeight === 0` のため、**一般住民は一切向かわない**。
  - フォールバック探索（未充足時に最寄り施設へ向かう処理）でも、選択対象は `visitWeight > 0` の施設に限定し、誤って皮なめし場等へ住民が吸い寄せられないようにする。
- **物流荷車ドット（`CartAgent`）**:
  - `needsCartDelivery: true` の施設へ城門から資材・商品を運ぶ。
  - 2 段階配送のハブ（`hubTypes`）として `market` に加え `warehouse` も扱い、城門 → 市場/倉庫 → 各店舗・工房（`tannery`, `smithy`, `bakery` 等）→ 城門 の物流フローを再現する。

## 4. CE インポートの拡充（`ceImport.ts`）

### 4.1 厳密な業種マッピング（`mapCeFacilityToShopType`）

1. **Pool 名の完全一致テーブル（`CE_POOL_TO_SHOP_TYPE`）を最優先**する（`baking`, `butchery`, `fishmongery`, `tanning`, `smithing`, `brewing`, `milling`, `tailoring`, `limeAndTile` など `occupations.csv` の全 27 職種）。
2. `modelId` / `id` / `label` からの推定では、**`tanner` / `tanning`・`kiln` / `ropewalk` / `chandlery`・`smithy`・`mill`・`warehouse`・`guild`・`church`・`park` を先に判定**し、一般単語 `shop` による `workshop` 誤爆を防ぐ（単語境界 `\b` を用い、`workshop` 単独では `market` にしない）。
3. `civic:market-stall:*` や `civic:plaza-furniture` などの小物（`display.kind === "object"`）は個別の `market` として重複計上せず、`civic:plaza-guildhall` のみ `guild` として取り込む。

### 4.2 `VectorCityDocument` / `CityDocument` からの追加抽出

- `doc.urban?.wells` → `well`（`use === "domestic"` および `publicBasin` / `well` / `cistern` / `spring`）
- `doc.urban?.parks` / `doc.environment?.landscape?.parks` → `park`
- `doc.environment?.features` → `market`, `temple`（`civic:church` と近接重複を除外）, `park`
- `doc.environment?.monasteries` → `church`
- `doc.environment?.guilds` → `halls` は `guild`、`yards` は `smithyYard` → `smithy`、その他は `kiln`
- `doc.environment?.inns` → `tavern`
- `doc.environment?.commerce` → `yards`（`granary` は `warehouse`、その他は `market`）、`warehouses` → `warehouse`
- `doc.environment?.watermills` → `kind === "forge"` は `smithy`、その他は `mill`
- `doc.environment?.landmarks?.windmills` → `mill`

## 5. プリセット・UI・描画の更新

- **プリセット配置（`presets.ts`）**: `buildSpreadShops` では `service` 施設を都市内に分散配置し、`nuisance` 施設（`smithy`, `tannery`, `kiln`）は外周部へ配置する。`buildEdgeClusteredShops` では同数の施設を端に固めて比較できるようにする。
- **Canvas 描画（`canvasRenderer.ts`）**: 迷惑施設（`role === "nuisance"`）はサービス半径の代わりに迷惑半径を赤破線で表示し、施設ドット自体も役割が判別しやすい形状（サービス＝円、生産/物流＝角丸四角、迷惑＝ひし形または警告枠）で描き分ける。
- **UI（`CitySimulatorPage.tsx`）**: 施設配置パレット・パラメータ編集・メトリクス表を 3 役割（Service / Industry / Nuisance）で整理し、迷惑施設には影響住民数と迷惑半径を表示する。
