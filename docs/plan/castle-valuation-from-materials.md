# 城の施設・建材量からの価値算出（Castle Valuation from Materials）

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-20 |
| 状態 | 設計案（段階 V1 完了。次は判断 §9 を確認し、段階 V2 の CE/MV 積算モジュール実装と校正へ進む） |
| 対象 | CE meshless（`src/city-editor`）・FMG 経済（`src/extensions/economy`） |
| 関連 | [ce-meshless-real-castle-references.md](ce-meshless-real-castle-references.md)（実在の城の参照データ）、[ce-meshless-fort-interior-facilities.md](ce-meshless-fort-interior-facilities.md)（砦の施設カタログ）、[goods-physical-units.md](goods-physical-units.md)（FMG 品目の物理単位）、[urban-housing-system.md](urban-housing-system.md)（都市の住宅価値評価）、[model-viewer-materials-guide.md](../model-viewer-materials-guide.md)（MV モデル作製時の建材・内装資材算定作業指示書） |

---

## 0. 結論

- CE の城を構成する施設（幕壁・塔・主塔・門楼・兵舎・橋・出郭など）の 3 次元寸法から、**石積み・木造・煉瓦・土工の体積**を積算し、FMG の建材品目（`Stone`・`Wood`・`Timber`・`Brick`・`Lime`・`Iron Ingot`・`Lead Ingot`）の必要単位数へ換算したうえで、FMG の価格を掛けて**城の価値（SP）**を算出する。
- 中世の築城会計簿は m³ やトン単位の総資材量を直接記さないため、**体積は CE のジオメトリから幾何学的に積算**し、**建築費の一次史料が残る実在 3 城（ハーレック城・コンウィ城＋町壁・ガイヤール城）**の参照データを使って換算係数を校正する。
- FMG の `Stone`（1 単位 = 1 t = 1 SP）は市場流通品の価格であり、現場採石・堀の掘削岩転用が主体の築城に物理重量（約 2.3 t/m³）をそのまま掛けると史料の約 3 倍になる。石積み 1 m³ あたりの FMG 市場調達等価量を **`0.748 SP/m³`**（既定価格時）に校正すると、実在 3 城の史料建築費（`£1 ≒ 1.62 SP` 換算）と **誤差 10% 以内** で一致し、既存の都市住宅価値（`getBurgSettlementValue`）のスケールとも整合する。
- 進め方は **V1（本書＋MV モデル作製時の作業指示書）→ V2（CE/MV 共通の積算・評価モジュールの実装と参照城・生成砦での校正）→ V3（FMG `settlementValuation.ts` への反映）** の順とする。
- MV（Model Viewer）で表示する単体モデル（建物・施設・城郭部品）の建材・内装資材の総量も同一の仕組みで扱う。3D モデルは軽量化のため各階の床や小屋組などの内部構造を省略して作られるため、メッシュ体積からの逆算ではなく、**モデル作製時の構造調査の段階で建材（`structure`）と内装用（`furnishings`）を宣言的メタデータ（`ModelMaterialSpec`）として定義**する（§6）。皮なめし場の皮やパン屋のパンなど建物に固定しない加工対象品・在庫は含めない。

---

## 1. 目的と範囲

### 1.1 目的

1. CE の城の施設（`CastleKitInput`・`FORT_FACILITY_CATALOG`、および参照の城の `VectorCityDocument`）から、必要な建材の量（品目ごとの FMG 単位数）を再現性よく算出できるようにする。
2. MV で表示する単体モデルについても、描画時に省略される内部構造を含めた**建材（`structure`）**と、家具・職人の工具などの**内装用（`furnishings`）**を分けて総量・価値（SP）を確認できるようにする。
3. 算出した建材量に FMG の石材・木材・金属などの価格を掛けて、城および単体建物の資産価値（再調達価値）を SP 建てで評価できるようにする。
4. 校正済みのモデルを、現在 `burg.group === "fort"` を `null` として除外している FMG の都市価値評価（`src/extensions/economy/generators/settlementValuation.ts`）へ反映できるようにする。

### 1.2 範囲外（本設計では扱わない）

- 城の建設に伴う月次の市場在庫引き落としや建設雇用の動的シミュレーション（将来拡張の入力として本書で算出する建材表 `CastleMaterialBill` を流用できる形にはする）。
- メッシュあり（mesh-first）CE への対応。
- 城の維持費・守備隊給与の算出（本設計は城の建設・再調達価値のみを扱う）。

---

## 2. 史料の根拠と FMG 通貨・建材単価の基準

### 2.1 通貨換算基準

`src/extensions/economy/generators/goods-generator.ts` の `Silver Ingot`（`value: 5`、`unit: "kg"`）の定義に従い、FMG の通貨単位 `1 SP` は **銀 0.2 kg（200 g）** に相当する。
1300 年頃のイングランド・ポンド `£1`（240 ペンス × 約 1.35 g ≒ 銀 324 g）は、FMG 通貨で **`£1 ≒ 1.62 SP`** となる。

### 2.2 校正に使う実在 3 城の史料建築費

[ce-meshless-real-castle-references.md](ce-meshless-real-castle-references.md) §6.1 の 17 城のうち、築城全体の一次会計簿が残る 3 城を基準とする。

| 城（参照 ID） | 築城時期 | 一次史料 | 史料の建築費 | FMG 換算（SP） | 範囲の注意 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **ハーレック城** (`harlech`) | 1283–1289 | イングランド財務府会計簿（Pipe Rolls E 372 / Particulars E 101、A. J. Taylor 集計） | 約 £8,190（主工事）〜£9,500（付帯込み） | **13,300〜15,400 SP** | **城単体**。基準として最も純度が高い |
| **コンウィ城と町の城壁** (`conwy`) | 1283–1287/89 | 同上 | 約 £14,500〜£15,000 | **23,500〜24,300 SP** | 城本体と約 1.3 km の町壁が合算計上 |
| **ガイヤール城** (`gaillard`) | 1196–1198 | ノルマンディー財務府会計簿（Norman Exchequer Rolls） | 地域予算 48,878 リーヴル（城本体推定 £10,000〜£12,000） | **16,200〜19,400 SP** | 4 リーヴル・アンジュヴァン ≒ £1 |

### 2.3 FMG の建材品目と既定価格

`src/extensions/economy/generators/goods-generator.ts` および [goods-physical-units.md](goods-physical-units.md) の定義は次の通り。

| 品目名（`Good.name`） | 単位（`unit`） | 物理量（設計値） | 既定 `value`（SP） | 城での主な用途 |
| :--- | :--- | :--- | :--- | :--- |
| `Stone` | `pallet` | 1 t | `1` | 幕壁・塔・主塔・橋脚の石積み |
| `Wood` | `pile` | 10 m³（約 6.5 t） | `1` | 足場・仮設・木柵・石灰焼成燃料 |
| `Timber` | `beam` | 約 7.5 m³ | `3` | 床梁・屋根組・跳ね橋・木造主塔 |
| `Brick` | `wain` | — | `2` | 煉瓦造・近世稜堡の被覆・内装 |
| `Lime` | `sack` | 50 kg（レシピ `Stone: 1`） | `2` | 石灰モルタル（`Slaked Lime` は `value: 3`） |
| `Iron Ingot` | `wagon` | 1 t | `8` | 門扉金具・落とし格子・釘・石工工具消耗 |
| `Lead Ingot` | `wagon` | 1 t（≒ 1 fother） | `7` | 主塔・塔・門楼の防水屋根 |

### 2.4 既存都市評価とのスケール整合

`src/extensions/economy/generators/settlementValuation.ts`（`getBurgSettlementValue`）では、住宅 1 戸あたり `WOOD_PER_DWELLING = 2.0`、`STONE_PER_DWELLING = 1.6`、`BRICK_PER_DWELLING = 1.6` を文化の配合（`HousingRecipe`）で按分しており、既定価格での住宅 1 戸価値は約 **2〜5 SP** である。
人口 1,000 人（約 200 戸）の町の住宅価値は **600〜1,000 SP** 程度となり、ハーレック級の王立石城（約 **14,000 SP**）はその 15〜20 倍に相当する。中世イングランド王国の年間経常歳入（£30,000〜£50,000 ≒ 50,000〜80,000 SP）に対し、ハーレック城 1 城が歳入の 2〜3 割を占めた史実の重みと整合する。

---

## 3. 施設・構造要素からの幾何体積の積算

積算の対象は、構造を直接持つ `CastleKitInput`（生成された城）と、保存データである `VectorCityDocument`（参照の城や手動編集後の城）の 2 経路とする。どちらも最終的には共通の中間集計（**石積み体積 $V_{\text{stone}}$・煉瓦体積 $V_{\text{brick}}$・木造材積 $V_{\text{timber}}$・土工体積 $V_{\text{earth}}$・施設固有加算**）へ落とし込む。

### 3.1 `CastleKitInput`（生成された城）からの積算規則

`src/buildings/fortresses/castleKit.ts` の各要素を次のように積算する。

| 要素（型） | 体積・面積の算出式 | 充填率・資材種別 | 備考 |
| :--- | :--- | :--- | :--- |
| **幕壁・内郭壁** (`KitWall`) | 各区間の延長 $L_i \times \text{thicknessMeters} \times (\text{heightMeters} + \text{skirt}_i)$ | `material === "stone"` → 石積み `1.0`。<br>`material === "timber"` → 木造 `0.60`（丸太柵の空隙・断面補正） | `segmentSkirtMeters[i]` があればそれを使い、無ければ `skirtMeters ?? 0` |
| **塔** (`KitTower`) | 底面積 $A \times (\text{heightMeters} + \text{skirtMeters})$。<br>`drum` / `gun` は $\pi r^2$、`square` / `watch` は $(2r)^2$ | `watch`（木造物見塔）→ 木造 `0.25`。<br>`drum` / `square` / `gun` → 石積み `0.55` ＋ 各階床・屋根の木材 $0.08 \times A \times \text{階数}$ | 階数は $\max(1, \lfloor \text{heightMeters} / 4.0 \rfloor)$。`drum` / `square` は屋根用 `Lead Ingot` を加算 |
| **稜堡** (`KitBastion`) | 多角形面積 $A$、外周長 $P$、高さ $H$ | 外周石張り・胸壁（石積みまたは煉瓦）：$P \times 2.0 \times H$。<br>内部盛土（土工）：$\max(0, A \times H - V_{\text{revet}})$ | `bastion-citadel` で使用。煉瓦比率は文化・時代で切替可能（§4） |
| **郭内建物** (`KitBuilding`) | 多角形面積 $A$、外周長 $P$、高さ $H$、階数 $N$（`FORT_FACILITY_CATALOG` があれば `storeys`、無ければ $\max(1, \lfloor H / 3.5 \rfloor)$） | 下表（3.1.1）の施設区分別ルールを適用 | `fortFacilityId` があればカタログの `storeys`・`roof`・`category` を参照 |
| **城門** (`KitGate`) | 壁の開口部自体は幕壁と重複するため体積は増やさず、門扉・落とし格子・補強枠を固定加算 | `material === "stone"` → 門 1 基あたり石積み `+15 m³`・木造 `+4 m³`・`Iron Ingot` `+0.4`。<br>`timber` → 木造 `+3 m³`・`Iron Ingot` `+0.1` | 独立した門楼（`fort.gatehouse.*`）がある場合は建物側で別途積算 |
| **外堡** (`KitOutwork`) | `outline` の周長 $P$ × `widthMeters` × 高さ（`barbican` 7 m、`ravelin` 5 m）＋基礎スカート | `barbican` → 石積み `1.0`。<br>`ravelin` → 外皮石積み `0.35` ＋ 土工 `0.65` | 通路開口（`passages`）の幅分を周長から差し引く |
| **モット** (`KitMotte`) | 円錐台体積 $\frac{\pi H}{3}(R^2 + Rr + r^2)$ | 土工 `1.0` | 盛土体積として土工単価を適用 |
| **橋・高架・階段** (`KitBridge`) | 長さ $L = \|\text{to} - \text{from}\|$、幅 $W$、平均高さ $H_{\text{avg}}$ | `viaduct` → 石積み $L \times W \times (2.5 + 0.35 \times H_{\text{pier}})$。<br>`stone-arch` → 石積み $L \times W \times 2.2$。<br>`drawbridge` → 木造 $L \times W \times 0.45$ ＋ `Iron Ingot` `+0.3`。<br>`ramp` / `stair` → 石積みまたは土工（`material` に従う） | `pierFloorMeters` から橋脚高 $H_{\text{pier}}$ を算出 |

#### 3.1.1 `KitBuilding`（`FORT_FACILITY_CATALOG` 対応）の区分別ルール

`src/city-editor/generators/vector/generation/fortFacilities.ts` の 20 施設および従来の `KitBuilding["kind"]` を 5 区分に分類する。

| 区分 | 該当する `fortFacilityId` / `kind` | 石積み体積（m³） | 木造材積（m³） | 固有加算（鉄・鉛・掘削） |
| :--- | :--- | :--- | :--- | :--- |
| **重厚石造（主塔・門楼）** | `fort.keep-tower.*`・`fort.gatehouse.*`・`fort.barbican-gate`・`fort.guard-post` / `keep` | $A \times (H + \text{skirt}) \times 0.45$ | $A \times N \times 0.12$（床梁・階段・扉） | `roof === "battlements"` は屋根鉛 $A \times 0.008$ t、門楼は `Iron Ingot` `+0.5` |
| **石造居館・礼拝堂** | `fort.officers-hall`・`fort.chapel` / `hall`・`chapel`・`residence` | $P \times 0.9 \times (H + \text{skirt})$ | $A \times (N \times 0.10 + 0.18)$（床＋切妻屋根組） | `chapel` は屋根鉛 $A \times 0.006$ t |
| **石壁＋木造兵舎・兵站** | `fort.barracks.*`・`fort.curtain-barracks.module`・`fort.granary`・`fort.infirmary`・`fort.armory-smithy` / `barracks`・`service` | $P \times 0.65 \times (H + \text{skirt})$ | $A \times (N \times 0.10 + 0.15)$ | `armory-smithy` は炉・金床分で `Iron Ingot` `+0.5` |
| **軽構造・木造主体** | `fort.stables` / `timber-keep` | `stables`: 基礎のみ $P \times 0.5 \times 1.5$。<br>`timber-keep`: `0` | $A \times (N \times 0.18 + 0.22)$ | — |
| **井戸・貯水槽** | `fort.well-cistern` / `roof === "well"` | 石枠・貯水槽 `35 m³` | 上屋 `3 m³` | 岩盤・井戸掘削として土工 `80 m³` |

※ 橋梁系カタログ（`fort.viaduct-pier.module`・`fort.stone-bridge.module`・`fort.drawbridge-span`）が `KitBuilding` として渡された場合も、`KitBridge` と同じ規則（橋脚は中実石積み、石橋はアーチ充填率 `0.45`、跳ね橋は木造＋鉄）で積算する。

### 3.2 `VectorCityDocument`（参照の城・手動編集文書）からの積算規則

参照の城（`src/city-editor/data/references/castles/*.json`）は `FortressPlan` を持たず、壁の道と押し出しの配置で構成される（[ce-meshless-real-castle-references.md](ce-meshless-real-castle-references.md) §5.2）。文書から直接積算する関数 `estimateDocumentCastleValuation(doc)` では次を読む。

1. **幕壁**（`doc.paths` のうち `role === "wall"`）：
   - 各区間の延長 $L$、幅 $W = \text{width.leftMeters} + \text{width.rightMeters}$。
   - 高さ $H$ は文書に壁高が無い場合、既定値（内郭 `11 m`、外郭・町壁 `8 m`、単郭 `10 m`）を使う。参照の城の検算では、`wall:town-walls` のように描画幅が実寸より太いケースを診断項目として併記できるようにする。
2. **塔・主塔・門楼**（`doc.placements` のうち `display.provenance === "massing"` かつ町屋 `reference:house:*` 以外）：
   - `site.outer`（または `display.footprint`）の面積 $A$ と `display.heightMeters` から、面積 `120 m²` 未満を塔（充填率 `0.55`）、`120 m²` 以上を主塔・門楼（充填率 `0.45`）として積算する。
   - `reference:house:*`（城外の町の家）は城の積算から除外する。
3. **門**（`doc.connections.gates`）：門 1 基あたり `KitGate` と同じ固定加算を適用する。

### 3.3 土工（掘削・盛土）の扱い

堀（`VectorEarthwork` の `kind === "ditch"`）、モット（`KitMotte`）、稜堡の盛土（`KitBastion`）は石材・木材を直接消費しないが、築城費における掘削・運搬人件費（史料の 10〜20%）に相当する。
土工は独立した体積 $V_{\text{earth}}$（m³）として集計し、**掘削道具消耗（`Iron Ingot`）と労務等価（`Wood` または地域の賃金基準）**へ換算する（§4.2）。

---

## 4. 体積 → FMG 建材単位の換算係数（史料校正モデル）

### 4.1 なぜ物理重量そのままではなく「市場調達等価量」を使うのか

砂岩・石灰岩の石積み 1 m³ は物理的には石材約 1.8〜2.0 t ＋モルタル約 0.35 t である。これを FMG の `Stone`（1 t = 1 SP）にそのまま掛けると石材だけで `2.0 SP/m³` 以上になり、ハーレック城（石積み約 18,900 m³）は `38,000 SP` 超となって史料（`13,300〜15,400 SP`）の約 2.5〜3 倍に膨らむ。

これは、FMG の `Stone` が「市場で購入する運搬・切出し済みの石材」の価格であるのに対し、中世の築城では石材の大部分を**城の堀の掘削岩や近隣の王領・領主領の石切場から現地調達**し、壁の芯には割栗石（rubble core）を用いたためである。

そこで、**石積み 1 m³ あたりの FMG 市場調達等価量**を「現地採石＋野面積み＋施工労務込みで市場価格に引き直した等価単位数」として次のように定義する。これにより、既定価格で史料の単価（**約 `0.75 SP/m³`**）に一致しつつ、石材・木材・金属の地域価格差にも連動する。

### 4.2 換算係数テーブル（初期値・段階 V2 で校正）

| 集計体積 / 項目 | `Stone` | `Lime` | `Wood` | `Timber` | `Brick` | `Iron Ingot` | `Lead Ingot` | 既定価格時の単価（SP） |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **石積み 1 m³**（標準中世石城） | `0.50` | `0.05` | `0.08` | `0` | `0` | `0.005` | `0.004` | **`0.748 SP/m³`** |
| **煉瓦積み 1 m³**（煉瓦造・近世稜堡） | `0.10` | `0.06` | `0.06` | `0` | `0.25` | `0.005` | `0.002` | **`0.834 SP/m³`** |
| **木造 1 m³**（床梁・屋根・木柵・跳ね橋） | `0` | `0` | `0` | `0.133` | `0` | `0.005` | `0` | **`0.439 SP/m³`** |
| **土工 1 m³**（堀掘削・モット・稜堡盛土） | `0` | `0` | `0.04` | `0` | `0` | `0.002` | `0` | **`0.056 SP/m³`** |

※ 施設固有加算で計上した `Lead Ingot`（主塔・礼拝堂の屋根鉛）および `Iron Ingot`（門・跳ね橋・鍛冶場）は上記とは別に加算する。石積み側の `Lead Ingot`（`0.004`）は、参照の城のように屋根種別を持たない入力での按分値とし、施設別に屋根鉛を直接加算する場合は二重計上しない（`0` にする）。

### 4.3 城の価値の算出式

品目ごとの必要単位数 $q_g$（`CastleMaterialBill`）と、FMG の単価 $p_g$（既定 `good.value` または最寄り市場の `marketGood.price`）から次で算出する。

$$
V_{\text{raw}} = \sum_{g} q_g \cdot p_g
$$

$$
V_{\text{castle}} = V_{\text{raw}} \times f_{\text{quality}}(\text{fortificationQuality})
$$

ここで $f_{\text{quality}}(Q) = 0.5 + \frac{\operatorname{clamp}(Q, 0, 100)}{100}$ は `settlementValuation.ts` の `qualityFactor` と同一（既定 $Q = 50$ で `1.0×`、$Q = 0$ で `0.5×`、$Q = 100$ で `1.5×`）とする。

---

## 5. 実在 3 城（CE 参照データ）による初期検算

`src/city-editor/data/references/castles/` の 3 城の実測ジオメトリに §3・§4 の初期係数を当てた結果は以下の通り。

| 城（参照 JSON） | 実測ジオメトリ（幕壁・塔・主塔/門楼） | 推定石積み体積 | モデル算出価値（SP） | 史料建築費（SP 換算） | 差分 |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **ハーレック城** (`harlech.json`) | 外壁 260 m（幅 2.4 m）・内壁 200 m（幅 3.6 m）・円塔 4 基・大門楼 1 棟・郭内建物 | 約 18,900 m³ | **約 14,200 SP** | 13,300〜15,400 SP | **範囲内** |
| **コンウィ城＋町壁** (`conwy.json`) | 町壁 1,272 m（※実寸厚 1.7 m 補正）・城壁 236 m（幅 4.0 m）・円塔 8 基 | 約 34,800 m³ | **約 26,100 SP** | 23,500〜24,300 SP | **+7%** |
| **ガイヤール城** (`gaillard.json`) | 幕壁 3 重 計 635 m（幅 3.0 m）・主塔 1 基・外郭塔 2 基 | 約 21,700 m³ | **約 16,300 SP** | 16,200〜19,400 SP | **範囲内** |

### 段階 V2 の校正で確認する項目

1. **生成された砦（`fort`）の人口帯別分布**：人口 50・200・500・1,000 人の生成砦で算出価値がどう推移するか（小規模な木柵砦 `motte-bailey` が数百〜1,000 SP 台、大規模な同心円石城 `concentric` が 10,000〜20,000 SP 台に収まるか）。
2. **様式別の妥当性**：`motte-bailey`（木造＋モット土工）と `concentric`（石造）と `bastion-citadel`（稜堡・煉瓦＋土工）の価格比が史実の感覚（木造モットは石城の 1/5〜1/10 程度）に合うか。
3. **参照の城の壁幅の扱い**：`conwy.json` の町壁（`wall:town-walls`）は描画用の `halfWidthMeters: 1.2`（幅 2.4 m）で保存されており、そのまま掛けると体積が約 2 割大きく出る。積算時の壁厚補正（または参照用メタデータ）の要否を確認する。

---

---

## 6. MV 単体モデルの建材・内装資材仕様（`ModelMaterialSpec`）

MV（Model Viewer）で表示する単体モデル（建物・工房・城郭部品など）の建材総量と価値を扱うための設計である。モデル作製時の具体的な算定手順・仕分け基準は別途 [docs/model-viewer-materials-guide.md](../model-viewer-materials-guide.md) に定める。

### 6.1 基本原則：メッシュ逆算ではなく構造調査に基づく宣言値

- 3D モデルは表示軽量化のため、n 階建ての各階の床・天井・階段・間仕切り・小屋組・基礎といった内部構造を省略して作られることが多い。また、`low` と `high` の品質ティアでポリゴン構成は変わるが、実在の建物としての必要建材量は同じである。
- したがって、3D メッシュの体積から逆算するのではなく、**3D モデル作製時の建物構造調査の段階で、省略部分も含めた必要資材量を `ModelMaterialSpec` として定義**しておく。
- `ModelMaterialSpec` が未定義の既存モデルについては、`placementEnvelope`・`size` や §3 の幾何積算によるフォールバック概算を返し、MV 上で「宣言値（`declared`）」か「概算値（`estimated`）」かを区別して示す。

### 6.2 3 区分の境界（建材・内装用・対象外）

| 区分 | フィールド | 対象 |
| :--- | :--- | :--- |
| **建材（躯体・固定構造）** | `structure` | 基礎・壁・各階の床梁と床板・階段・小屋組・屋根・建具・造り付け炉/窯/煙突など、建物本体と一体に建築・固定される資材（3D で省略した内部構造を含む） |
| **内装用（家具・工具・設備）** | `furnishings` | 机・椅子・寝台・棚・作業台・金床・鞴・織機・祭壇・職人工具（`Tools`）など、建物の用途を成立させる家具・備品・工具。建材とは別枠で計上し、合算値と内訳の両方を見られるようにする |
| **対象外（含めない）** | — | 皮なめし場の皮、パン屋に並ぶパン・小麦粉、鍛冶屋の仕掛品・鉄在庫、倉庫の備蓄穀物・酒樽の中身、市場の商品、人物・家畜など、**建物に固定しない加工対象品・在庫・消耗品・生物** |

### 6.3 型定義とカタログへの接続

`src/buildings/medieval/modelKit.ts` の `MedievalModel`（および他カテゴリのモデル定義・`ModelVariant`）へ、任意の `materials?: ModelMaterialSpec | ModelMaterialResolver` を追加できる形にする。

```ts
export type MaterialGoodKey =
  | "stone"
  | "lime"
  | "wood"
  | "timber"
  | "brick"
  | "ironIngot"
  | "leadIngot"
  | "glass"
  | "ceramics";

export type FurnishingGoodKey =
  | MaterialGoodKey
  | "cloth"
  | "copperIngot"
  | "tools";

export interface ModelMaterialSpec {
  /** Building shell & fixed internal structure (including floors/stairs/trusses omitted in 3D). */
  structure: Partial<Record<MaterialGoodKey, number>>;
  /** Furniture, fixtures, and artisan tools — tracked separately from structure. */
  furnishings?: Partial<Record<FurnishingGoodKey, number>>;
  /** Architectural basis recorded during model research. */
  structureMeta?: {
    storeys: number;
    footprintM2: number;
    wallMaterial?: string;
    roofKind?: string;
    basisNote?: string;
  };
}

export type ModelMaterialResolver = (
  variantId: string,
  presentationValues?: Readonly<Record<string, string>>
) => ModelMaterialSpec;
```

- **品質ティア・別 AI 版の扱い**：同一 `family` の `low` / `high` は原則同じ `ModelMaterialSpec` を共有する。別 AI 版（`Created by`）で階数や構造材が大きく異なる独自設計にした場合のみ、`ModelMaterialResolver` またはバリアント側で上書きする。
- **パラメトリックモデル（`presentation`）**：間口・階数・地域様式を切り替えるモデルは `ModelMaterialResolver` で選択値に応じた `ModelMaterialSpec` を返す。
- **CE との合流**：CE で配置された施設や建物が `ModelMaterialSpec` を持つモデルを参照している場合、CE 側の積算でもその `structure`（および任意で `furnishings`）を直接合算でき、未定義モデルのみ §3 の幾何積算へフォールバックする。

---

## 7. モジュール構成と型仕様

### 7.1 段階 V2：CE / MV 共通の純粋計算モジュール

新規ファイル案：`src/city-editor/generators/vector/castleValuation.ts`（FMG の経済ストアへ直接依存しない純粋関数群。価格表は引数で渡す）。

```ts
export interface CastleMaterialBill {
  stone: number;      // Stone (pallet)
  lime: number;       // Lime (sack)
  wood: number;       // Wood (pile)
  timber: number;     // Timber (beam)
  brick: number;      // Brick (wain)
  ironIngot: number;  // Iron Ingot (wagon)
  leadIngot: number;  // Lead Ingot (wagon)
}

export interface CastleVolumeBreakdown {
  masonryM3: number;
  brickM3: number;
  timberM3: number;
  earthworkM3: number;
}

export interface CastlePartValuation {
  category: "wall" | "tower" | "bastion" | "building" | "gate" | "outwork" | "motte" | "bridge";
  id?: string;
  volumes: CastleVolumeBreakdown;
  materials: CastleMaterialBill;
  valueSp: number;
}

export interface CastleMaterialPrices {
  stone: number;
  lime: number;
  wood: number;
  timber: number;
  brick: number;
  ironIngot: number;
  leadIngot: number;
}

export interface CastleValuationResult {
  volumes: CastleVolumeBreakdown;
  materials: CastleMaterialBill;
  parts: CastlePartValuation[];
  rawValueSp: number;
  qualityFactor: number;
  totalValueSp: number;
}
```

主な公開関数：
- `DEFAULT_FMG_CASTLE_MATERIAL_PRICES: CastleMaterialPrices`（§2.3 の既定 `value`）
- `estimateCastleKitValuation(input: CastleKitInput, options?: { prices?: Partial<CastleMaterialPrices>; fortificationQuality?: number; masonryKind?: "stone" | "brick" }): CastleValuationResult`
- `estimateDocumentCastleValuation(doc: VectorCityDocument, options?: ...): CastleValuationResult`
- `priceCastleMaterialBill(bill: CastleMaterialBill, prices: CastleMaterialPrices, fortificationQuality?: number): { rawValueSp: number; qualityFactor: number; totalValueSp: number }`

### 7.2 段階 V3：FMG 側への反映（校正後に実施）

`src/extensions/economy/generators/settlementValuation.ts` の `getBurgSettlementValue(burgId)` は現在 `if (burg.group === "fort") return null;` で砦を除外している。
V2 の校正完了後、次の二層で FMG へ反映する。

1. **CE の保存データ（またはキャッシュ済み `CastleMaterialBill`）がある場合**：`priceCastleMaterialBill` に最寄り市場の価格（無ければ `good.value`）と `burg.fortificationQuality` を渡して算出する。
2. **CE を一度も開いていない FMG 地図上の `fort`**：V2 の校正で得た「守備隊人口・時代（様式）・立地に応じた回帰近似式（`CastleMaterialBill` の近似）」を使って、CE を起動せずに全 `fort` の価値を `getBurgSettlementValue`・`getStateSettlementValue` へ組み込む。

---

## 8. 段階と完了条件

| 段階 | 内容 | 完了条件 |
| :--- | :--- | :--- |
| **V1** | 設計書の作成（本書）、MV 作製作業指示書（[docs/model-viewer-materials-guide.md](../model-viewer-materials-guide.md)）の作成、`docs/plan/CHANGELOG.md` への追記 | 本書が確定し、§9 の判断が揃う |
| **V2-1** | `castleValuation.ts`（`estimateCastleKitValuation`・`estimateDocumentCastleValuation`）および `ModelMaterialSpec` 評価ヘルパの実装と単体テスト | 参照 3 城とサンプル単体モデル（`structure` / `furnishings` 分離）のテストが通り、内訳が再現性よく出る |
| **V2-2** | 校正（参照の城全件＋生成砦の人口帯・様式別サンプリング計測）と係数の微調整 | 計測結果を `docs/analytics/` に記録し、史料 3 城と様式間の価格比が妥当範囲に収まる |
| **V3** | FMG `settlementValuation.ts` への反映（`burg.group === "fort"` の評価対応・回帰近似式の組み込み・既存テスト更新） | `getBurgSettlementValue` と `getStateSettlementValue` が `fort` を正しく評価し、関連テストと `npm run lint` が通る |

---

## 9. 決めること（V2 着手前の判断事項）

V2 に進む前に、次の 4 点の方針を確認したい。

| # | 判断事項 | 推す案（A） | ほかの案（B） |
| :--- | :--- | :--- | :--- |
| **1** | 建材価格の参照元（V3 反映時） | **A**: 既存の `settlementValuation.ts` と同じ `good.value`（基準価格）を既定とし、市場価格を使う選択肢はオプションにする（価格急騰で国の資産価値が乱高下するのを防ぐ） | **B**: 最寄り市場の `marketGood.price` を直接使う |
| **2** | 出力する建材品目 | **A**: §4.2 の 7 品目（`Stone`・`Lime`・`Wood`・`Timber`・`Brick`・`Iron Ingot`・`Lead Ingot`）に加え、単体モデルの `Glass`・`Ceramics`・内装用の `Cloth`・`Tools` 等を出力する | **B**: `settlementValuation.ts` に合わせて `Stone`・`Wood`・`Brick` の 3 品目だけに簡略化する |
| **3** | CE / MV の UI への表示（V2 の範囲） | **A**: V2 は計算モジュール・型定義と校正（CLI 監査・テスト）に絞り、CE / MV の UI 表示は校正後に別枠で足す | **B**: V2 の中で MV のメトリクス欄および CE パネルへの表示まで入れる |
| **4** | `furnishings`（内装用）の城の価値への合算 | **A**: `structure`（建材）と `furnishings`（内装用）を常に分けて保持・出力し、FMG の建物/城の資産価値（`settlementValuation`）には既定で `structure` のみを使う（家具・工具は別指標または任意加算） | **B**: `structure + furnishings` の合算をそのまま城・建物の資産価値とする |
