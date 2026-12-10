# 船の値

日付: 2026-12-10

関連:

- [shipyard-build-speed.md](shipyard-build-speed.md)（造船の速さを史料の期間にした。この書類のきっかけ）
- [shipbuilding-viability.md](shipbuilding-viability.md)（造船の採算。§8.1 の費用 C、§8.3 の運び賃 ÷ 船の値）
- [freight-per-km.md](freight-per-km.md)（運び賃を km に比例させ、荷の値の史料で合わせた）
- [shipbuilding-ships-good-bridge.md](shipbuilding-ships-good-bridge.md)（船の品と値 `buildPointsRequired × 8` を決めた書類）
- [wage-multiple-1300.md](wage-multiple-1300.md)（帆の値を 18 → 50 にした。人手は決めた値）
- [construction-wages.md](construction-wages.md)（石工・大工の賃金の払い方）
- [unpaid-payments.md](unpaid-payments.md) §3.5・§6（余りの船を市場が船の品の値段で買う。財布が足りずに待った船）
- [carrier-freight-payment.md](carrier-freight-payment.md) §8.3（船の持ち主が材料を払う）

状態: SV1・SV2 実装済み、SV3 計測済み（2026-12-10、§11〜§13）。残った課題は §13.3（鉄の無い市場の Nails の待ち）。

## 1. 問題

造船の速さを史料に合わせ（年30点）、運び賃も史料で合わせた。船の値（Goods の `value`）は、2026-07 に決めた `buildPointsRequired × SHIP_VALUE_PER_BUILD_POINT`（8）のままで、史料にも材料にも合わせていない。

1. **材料だけで船の値を超える。** V2 で測った材料の費用 C（市場の値段）は、スループ 約170・キャラベル 約430・ガレオン船 約1,030 で、船の値（80・200・480）の約2倍になる（[shipbuilding-viability.md](shipbuilding-viability.md) §8.1）。
2. **余りの船で町の家が損をする。** 余りの船は造船所の町の家が材料を払い、できた船を市場が船の品の値段で買う（`addSurplusShipStock()`、`shipbuilding.surplusSale`）。スループ1隻ごとに町の家から約90が消える。
3. **帆の量と値が史料から遠い。** 帆1組は「1隻分の帆 1 t」（`goodMeasureCatalog.ts`）で、スループに2組（2 t）、ガレオン船に12組（12 t）を使う。作り方は Linen 1梱（200 kg）か Cloth 0.15ロット（600 kg）で、重さが合わない。値 50 の大半は人手（1組243人・月、`craftDemandCalibration.ts` の `laborPointsPerLotAtDefaultRate: 0.243`。[wage-multiple-1300.md](wage-multiple-1300.md) §1 の「決めた値」）で、C の約8割が帆になる。
4. **造船所の人手の費用が無い。** 船大工の賃金を誰も払わず、船の値にも C にも入っていない。
5. **材料が仕事の点に比例する。** 点は建造の期間（人手）を決めるが、材料も点に比例するので、ガレオン船（500 t）の材料はスループ（50 t）の6倍で、積める量の10倍と合わない。

## 2. 今の決まり

### 2.1 船の値

| 型 | 点 | 載貨重量 | 値（`shipGoodValue()`） | 1トンあたり |
| --- | ---: | ---: | ---: | ---: |
| スループ（`Sloop`） | 10 | 50 t | 80 | 1.6 |
| キャラベル（`Caravel`） | 25 | 100 t | 200 | 2.0 |
| ガレオン（`Galleon`） | 60 | 500 t | 480 | 0.96 |
| 蒸気船（`Steamship`） | 80 | 1,000 t | 640 | 0.64 |
| ガレー（`galley`、古代の軍船） | 20 | 5.4 t | 品が無い | — |

- 値は `goods-generator.ts` の `shipGoodValue()`、係数は `src/types/shipClasses.ts` の `SHIP_VALUE_PER_BUILD_POINT`。
- 値の単位は主食 1 wain（465 kg）。1300年ごろのイングランドで約123 d（小麦 0.265 d/kg）。
- ガレーは国の造船所だけが造る軍船（`role: "warship"`）で、船の品が無い。材料と賃金だけが関わる。

### 2.2 材料（`MATERIALS_PER_TEN_BUILD_POINTS`、10点あたり）

| 材料 | 量 | 品の単位と値 | スループの値 |
| --- | ---: | --- | ---: |
| Wood | 15 | 1 pile = 10 m³、1 | 15 |
| Sails | 2 | 1 set = 1 t、50 | 100 |
| Ropes | 2 | 1 coil = 450 kg、6（`TARRED_ROPE_VALUE`） | 12 |
| Tar | 1 | 1 barrel = 144 kg、5 | 5 |
| 計 | | | 132（帆が76%） |

材料は2.5点（`MATERIAL_REQUEST_WORK_POINTS`）ごとに、造船所の市場から全部引くか何も引かない（`tryConsumeShipbuildingMaterials()`）。払い手は船の持ち主である。

| 船 | 材料の払い手 |
| --- | --- |
| 国の船 | 国庫（`payerStateId`） |
| 市場の注文（`merchantHullOrders`） | 注文した母港の町の家（`payerBurgId: order.homeBurgId`） |
| 商会の自分の列・余りの船 | 造船所の町の家 |

払えない時は何も引かず、列は `insufficientFunds` で止まる。

### 2.3 人手

造船所は船大工の人数を見ない（[urban-employment-demand.md](urban-employment-demand.md) §3.8）。賃金の流れも無い。町の賃金（`getSubsistenceWage()`）は、1人・月で 倍率 `wageSubsistenceMultiple`（既定5）× 主食 0.43 wain ÷ 12 ≒ 0.18、1日に約0.9 d である。

## 3. 史料

確かさは、本文を見た値を「本文」、検索の要約や引用で見た値を「引用」、計算した値を「計算」と書く。値の単位への換算は小麦の値段で行う（1416年は1300年とほぼ同じ、1590年代は約2.5倍として計算）。

### 3.1 新しく造った船の1トンあたりの値

| 船 | 値 | 1トンあたり | 値の単位/トン（計算） | 確かさ・出典 |
| --- | --- | ---: | ---: | --- |
| 王の balinger *Anne*（120 t、1416、Southampton） | £179 19s 1¾d（賃金込み） | 約30 s | 約2.9 | 本文。[Friel, A Balinger for the King](https://www.ianfriel.co.uk/a-balinger-for-the-king/)（建造の勘定から） |
| *Grace Dieu*（1,400 t、1416〜18） | 約 £3,800 | 約54 s | 約5.3 | 引用（Friel、maryrose.org）。£4,500 超の説もある |
| Canynges の *Mary and John*（900 t、1474以前） | 4,000マルク（£2,666 13s 4d） | 約59 s | 約5.2 | 引用（William Worcester の Itineraries）。丸い数で、トン数を疑う説がある |
| Elizabeth 1世の艦（1590年代） | £5 2s〜£6 7s 4d / トン | 100〜127 s | 約1.5〜2.5 | 本文。[Oppenheim, Administration of the Royal Navy](https://www.gutenberg.org/files/68713/68713-h/68713-h.htm) |
| スペインの galleon（Arana、1625〜28） | 35〜38 ducados / tonelada（契約は30） | — | 約1.4 | 引用（Phillips, *Six Galleons for the King of Spain* 付録C）。安く請け負った契約 |

- 中世のイングランドの新しい船は約30〜60 s/トン、値の単位で約3〜5/トンになる。上の側（約5）は大きな王の船と Canynges の丸い数で、普通の大きさの *Anne* は約2.9、1590年代の艦は約1.5〜2.5。
- スペインの記録では、小さい船ほど1トンあたりが高い（600 tonelada で37、300で43 ducados）。

### 3.2 費用の内訳

| 船 | 木材 | 鉄 | 賃金 | 索具・錨索 | 帆 | pitch・tar | 出典 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Newcastle のガレー（1294）。帆・索具を除く4項目 | 33% | 15% | 44% | — | — | 7% | 本文。[Newcastle HER 13532](https://sitelines.newcastle.gov.uk/SMR/13532) |
| *Triumph*（Elizabeth 1世の初め）。帆・艤装を除く | 32% | 18%（円材と） | 50% | — | — | — | 本文。Oppenheim |
| Arana の galleon（1625〜28、契約の内訳） | 28% | 15% | 18% | 27% | 7% | 5% | 引用（Phillips の表） |
| ヴェネツィアの galleon（1560） | 41%（木材・円材・船大工） | 20%（鉄・pitch・槙皮） | — | 40%（索具と帆） | | | 引用（Phillips の引用） |

- 船体だけでは、賃金が約45〜50%、木材が約30%、鉄が約15%。
- 帆は全体の約6〜10%、索具・錨索は約20〜27%。帆と索具を合わせて約1/3。
- 1620年代のイギリスの艦では、帆・錨・艤装品は船体の約12%（本文、Oppenheim）。

### 3.3 1隻あたりの量

| 項目 | 値 | 1トンあたり（計算） | 確かさ |
| --- | --- | ---: | --- |
| 帆布 | *Anne* 336 ells（約290 m²、幅0.75 m と仮定） | 約2.4 m²、約2 kg（0.6〜1.0 kg/m²） | 本文（Friel）。布の重さは 1902年の Encyclopaedia の bolt の重さから |
| 綱 | *Anne* 約1¼ t | 約10 kg | 本文（Friel） |
| 鉄 | *Anne* 鋲と座金 2.4 t、槙皮の釘 約0.2 t | 約22 kg | 本文（Friel） |
| 木材 | 1.4〜1.9 load/トン（1 load = 50 ft³ = 1.42 m³） | 約2.1〜2.7 m³ | 本文（Oppenheim の *Prince Royal*）と引用 |
| pitch・tar | 樽数は見つからない | — | — |

### 3.4 人手

- *Anne*（120 t）は約18週間、船大工23人で、約2,500人日（約20人日/トン、計算）。
- Newcastle のガレー（1294）は41週間、約21人。賃金 £66 4s を日給3.5 d で割ると約4,500人日（計算）。帆・索具を除く4項目の計 £150 は、*Anne*（120 t）の総額 £180 に近い。
- 日給は、1294〜97年に親方6 d・船大工4〜5 d・下働き2½ d（引用）。農の働き手の1.25〜1.8 d（[real-wage-1300](../analytics/real-wage-1300-20261117.md)）の約3倍。
- 帆を縫う手間は、中世の記録が見つからなかった。

### 3.5 帆布の値段

1515年の Olron の帆布は1 bolt 10〜15 s（本文、Oppenheim）。1 bolt を約15〜20 kg として、200 kg で値の単位約10〜18（計算）。

## 4. 比べた結果

### 4.1 シムの品の値で積み上げた船

§3.3・§3.4 の量を載貨重量に比例させ、今の品の値で積み上げた。綱は錨索を足して1トンあたり15 kg、帆は替えの帆を足して4 kg、Tar は今の量（50トンに1樽）とした。鉄は Nails（100 kg の樽で3）で数えた。人手は20人日/トン（1か月25日）。

| 項目 | スループ 50 t | キャラベル 100 t | ガレオン船 500 t |
| --- | ---: | ---: | ---: |
| Wood（2.4 m³/t） | 12 | 24 | 120 |
| Nails（22 kg/t） | 33 | 66 | 330 |
| Ropes（15 kg/t） | 10 | 20 | 100 |
| Sails（4 kg/t、1組200 kg・値10） | 10 | 20 | 100 |
| Tar（1樽/50 t） | 5 | 10 | 50 |
| 材料の計 | 70 | 140 | 700 |
| 人手（船大工の賃金 = 町の賃金 × 3） | 21 | 43 | 215 |
| 費用の計（町の賃金のままの時） | 91（77） | 183（154） | 915（772） |
| 船の値（費用 ÷ 0.85、§6.1） | 107 | 215 | 1,076 |
| 船の値の1トンあたり | 2.1 | 2.1 | 2.1 |
| 今の材料の費用（基準の値、§2.2） | 132 | 330 | 792 |

- 船の値は約2.1/トンで、1590年代の艦（1.5〜2.5）の中、*Anne*（2.9）の約7割になる。大きな王の船（約5）には届かない。
- 差の残りは、シムの Wood が立木の値に近く、運び・挽き・削りを含まないことから来る。§8 の1でこの差を受け入れた。
- 内訳は Nails が約36%で、史料の鉄の約15%より大きい。Nails の値（1 t で30）は Iron Ingot（1 t で8）の約4倍で、木材が安い分、割合が大きく出る。Tar は約5.5%で史料（5〜7%）に入る。

### 4.2 造船の採算への効き

造船の判定は、材料の費用 C（市場の値段）を、回収の年数（`fmg-shipyard-payback-years`、既定5年）の運び賃と比べる。C に人手を足す（§6.4）。V2 の C は基準の値の約1.3倍だった（スループ 170 ÷ 132）ので、同じ倍率で見積もる。

| 型 | 今の C | 後の C（材料 × 1.3 + 人手） |
| --- | ---: | ---: |
| スループ | 約170 | 約112（91 + 21） |
| キャラベル | 約430 | 約225（182 + 43） |
| ガレオン船 | 約1,030 | 約1,125（910 + 215） |

- スループとキャラベルは判定が今より通りやすくなる。ガレオン船は少し通りにくくなる。
- 運び賃 ÷ 船の値（[shipbuilding-viability.md](shipbuilding-viability.md) §8.3、スループ 約6.5%）は、スループで約10%（史料の約20%の半分）に近づく。

## 5. 前提: 運び賃は荷の値の史料で決めたまま

運び賃（`getTransportCost()`）は荷の値 × km あたりの率で、船の値を式に持たない。運び賃は荷の値の史料で合わせた（穀物 約12.5%、史料 5〜15%）。

- この設計は運び賃を変えない。船の値を史料に寄せて、運び賃 ÷ 船の値が史料（約20%）から離れても、運び賃の率で埋めない。差は船の使われ方の差（史料の船は満載で何度も航海し、シムの船は日の7割が港で空いている）とする。
- 造船の判定が厳しすぎる時は、回収の年数を史料で見直して受ける。
- こうすると、船の値を変えても穀物などの品の値段に直接は効かない。効くのは、船の数を通して運べる量が変わる道だけである。

## 6. 設計

### 6.1 船の値を、材料と人手の積み上げから出す

船の値 = （材料の基準の値の計 + 人手の基準の賃金）÷ 0.85。

- 0.85 は [wage-multiple-1300.md](wage-multiple-1300.md) §4 で手掛かりの無い品に使った、材料と人手を値の85%とする決まり。
- 値は品を作る時（`shipGoodValue()`）に、型の材料の量（§6.2）と品の基準の値、型の人手（§6.4）から計算する。`SHIP_VALUE_PER_BUILD_POINT` は無くす。
- 賃金は町の賃金の基準（倍率5、主食の基準の値）× 船大工の倍率（§6.4）で計算する。市場の値段は、在庫と需要で今までどおり動く。
- 蒸気船は積み上げに入れず、値を640のまま定数で持つ（§6.7）。

### 6.2 材料を型ごとに持つ

点は建造の期間（造船所の人手）を表すものとして残し、材料は型ごとの表（`ShipClassDefinition.materials`、1隻分）に持つ。

- `getMaterialsForWork()` は「その型の材料 × 進めた点 ÷ その型の点」にする。材料を引き出す単位（2.5点）と、見通し・初期在庫の計算は、この関数を通すので形は変わらない。
- 帆船（スループ・キャラベル・ガレオン船）は載貨重量に比例させる。

| 型 | Wood（pile） | Nails（keg） | Ropes（coil） | Sails（set） | Tar（barrel） |
| --- | ---: | ---: | ---: | ---: | ---: |
| スループ 50 t | 12 | 11 | 1.7 | 1 | 1 |
| キャラベル 100 t | 24 | 22 | 3.3 | 2 | 2 |
| ガレオン船 500 t | 120 | 110 | 17 | 10 | 10 |
| ガレー | 24 | 22 | 1 | 1 | 2 |
| 蒸気船 | 120 | 0 | 16 | 16 | 8 |

- **ガレー**: 載貨重量（5.4 t）は漕ぎ手の多い軍船の荷の量で、船体の大きさを表さない。Newcastle のガレー（1294）の帆・索具を除く費用（£150）が *Anne*（120 t）の総額に近いので、船体は100 t の帆船に当てる（Wood・Nails・Tar）。帆柱は1本なので、綱と帆はスループと同じくらいにする。
- **蒸気船**: 今の量（10点あたりの量 × 8）のまま。帆は数をそのまま残し、1組が200 kg になるので、重さは補助の帆に見合う3.2 t になる（§6.7）。

### 6.3 帆を直す

- **単位**: 帆1組を200 kg の帆布にする（`goodMeasureCatalog.ts`、今は1 t）。
- **作り方**: Linen 1梱（200 kg）のまま。Cloth は 0.15 → 0.08 ロット（値7.8）にして、Linen（値8）と原価をそろえる。重さを合わせた0.05ロット（値4.9）では Cloth の方が4割安くなり、Linen を使わなくなる。Linen の作り方は Flax だけなので、Cloth の作り方を外すと亜麻の無い地域で帆を作れなくなる。毛の帆布は麻より重いので、200 kg の帆に320 kg の布を使う形とする。
- **人手**: 1組1人・月（`laborPointsPerLotAtDefaultRate` 0.243 → 0.001）。縫う手間の史料は見つかっていない（§3.4）。
- **値**: (8 + 0.18) ÷ 0.85 ≒ 9.6 で、10 にする。史料の帆布の値段（§3.5、10〜18）の下の端に入る。
- **内陸の床**: `fixtureLotsPerMonth` 0.05組（50 kg）を、重さを保って 0.25組にする。
- **量**: 1トンあたり4 kg（替えの帆を含む）。§6.2 の表のとおり。
- 町の帆職人（`sailmaking`）は、作る量（重さで約1/10）と1組の人手の両方が減る。

### 6.4 船大工の賃金を払う

- **手間**: 帆船は1トンあたり20人日（*Anne*、§3.4）。1か月25日として、スループ 40人・月、キャラベル 80人・月、ガレオン船 400人・月。ガレーは Newcastle のガレーの約4,500人日から180人・月（年30点で8か月、約22人で、Newcastle の約21人と合う）。蒸気船は帆船と同じ20人日/トンで800人・月。
- **点あたりの人手**: 型の人手 ÷ 型の点。スループ 4・キャラベル 3.2・ガレオン船 6.7・ガレー 9・蒸気船 10（人・月/点）。
- **賃金の率**: 町の賃金（`getSubsistenceWage()`、造船所の市場の主食の値段）× 船大工の倍率3（史料の日給の比、§3.4）。倍率は Simulation settings に置く（`fmg-shipwright-wage-multiple`、既定3、範囲1〜5）。
- **払い方**: 材料と同じ2.5点ごとに、その点の材料の代金と賃金を同じ払い手が一度に払う。両方を払えない時は、材料も賃金も引かず、列は今までどおり `insufficientFunds` で止まる。払えた割合で点を進める形（[construction-wages.md](construction-wages.md)）は、材料を2.5点ごとに一括で引くことと合わないので採らない。
- **払い手と受け手**: 払い手は材料と同じ船の持ち主（§2.2 の表）。受け手は造船所の町の家（`shipbuilding.wages`、両側とも同じチャネル名）。
    - 市場の注文は、注文した母港の町の家が払う。母港が造船所の町と違う時は、母港の町の家から造船所の町の家へお金が動く。
    - 商会の自分の列と余りの船は、払い手と受け手が同じ造船所の町の家で、お金は動かない。流れの記録には残す。余りの船は、市場が船の値（人手込み）で買うので、人手の分が市場から町の家へ入る。
- **GDP**: 国の船と市場の注文の賃金は、[construction-wages.md](construction-wages.md) §7 の石工・大工と同じく、工業の手間として数える（`gdpAccounts.ts`）。余りの船は船の品の売り上げに入るので、賃金を別に数えない。
- **判定**: 造船の判定の C（`materialCost()`、`shipViability.ts`）に、その型の人手 × 造船所の市場の賃金の率を足す。

### 6.5 Nails を造船の材料に足す

`SHIPBUILDING_MATERIAL_IDS` に Nails を足す。足すと次の所も要る。

- **国の調達の注文**: `craftDemandCalibration.ts` の Nails の行の `provenances` に `"strategicOrder"` を足す。足さないと、国の造船の調達（`procurementOrder()`）が工房の作る量に入らない（`production-generator.ts`）。
- **初期在庫**: `shipbuildingInitialStock.ts` の `MATERIAL_RAW_GOOD_NAMES` に Nails を足す。Iron Ore は鉱山から出て `biomeOutput` を持たないので、自給の見積もり（`getBiomeSelfSufficiency()`）が0になる。市場に鉄の鉱山か製錬所がある時に自給とみなす形を SV1 で決める。国の造船所が目標に届いた地図では初期在庫を置かない（[shipyard-build-speed.md](shipyard-build-speed.md) 決めたこと12）ので、効くのは目標に届いていない国だけである。
- **値段**: 造船所の月の引き出しは市場の値段の需要に足す（`shipyardPriceDemand.ts` の `PRICED_MATERIALS`）。Nails には町の家の需要（`ironwareBuyers.ts`）もあるので、二つを足した値段の動きを SV1 のテストで確かめる。
- **量**: 町の家の Nails の需要は1人・年0.05 kg（人口5,000で月約0.2樽）で、スループ1隻（11樽）、ガレオン船1隻（110樽）が大きい。鉄の鉱山の無い小さな市場で材料の待ちが出やすくなるので、SV3 で見る。

### 6.6 保存した地図

品のカタログは地図に保存される。読み込んだ時に、次を一度だけ書き換える（`migratePeatFuelValue()`・`migrateLinenBale()` と同じ形）。

- **船の品**: 値が前の既定値（Sloop 80・Caravel 200・Galleon 480）の時だけ、新しい値にする。
- **Sails**: 値が50の時だけ、値を10、作り方を新しい作り方（Linen 1 / Cloth 0.08）、市場の在庫を5倍（1 t → 200 kg）にする。単位の名（set）は変わらないので、値で前の形かを見分ける。運ばれている荷と注文の帆は数のまま残す（量が小さいので、`migrateLinenBale()` と同じ）。
- 造船所の列の進み（`progress`）と貯めた仕事は点のままで、移行は要らない。

### 6.7 蒸気船

造船所は機関（`Marine Steam Engine`）や鉄を使わず、余りの船（`addSurplusShipStock()`）も蒸気船を扱わない。木の帆船の積み上げを1,000 t の鉄の船に当てるのは合わないので、値は640のまま定数で持ち、材料は今の量（§6.2）とする。賃金は帆船と同じ決まり（§6.4）で払う。蒸気船の材料と値は、機関と鉄の船体を造船所が使う設計で決める。

## 7. 影響

1. **造船の判定**: スループとキャラベルの C が下がり（§4.2）、商会の船の起工が増える見込み。ガレオン船は少し上がる。回収の年数の設定は変えない。
2. **材料の流れ**: Sails の需要が重さで約1/10になる。Linen・Cloth の造船向けの需要が減る。Nails の需要が足される。Wood はスループ・キャラベル船で減り、ガレオン船で増える。綱はスループで少し減り、ガレオン船で増える。
3. **お金**: 余りの船の損（スループ1隻で約90）が無くなる。船大工の賃金が新しい流れになる。国の造船所は目標に届いていて、今は自分の船を造らないので、国庫への効きは小さい。
4. **余りの船の売れ残り**: スループの値が80 → 107 に上がるので、市場の財布が足りずに造船所で待つ船（[unpaid-payments.md](unpaid-payments.md) §6、2101 で造船所×日 939）が増えうる。
5. **品の値段**: 運び賃は変えないので（§5）、穀物などの値段に直接は効かない。
6. **golden**: 経済と造船の区分が変わる。

## 8. 決めたこと（2026-12-10、ユーザーの決定）

Gemini のレビューの推奨案を採った（§10）。

1. **史料の約3〜5/トンに届かない分**: 船大工の賃金の倍率（3）だけを足す。船の値は約2.1/トン（§4.1）。残りの差（立木の値の Wood）は受け入れる。木材の加工の人手は *Anne* の20人日/トンと二重に数えやすいので足さない。船の値だけを史料にする案は、原価との差が余りの船の大きな利幅になるので採らない。Wood・Iron Ingot・町の賃金そのものは変えない。
2. **Nails**: 造船の材料に足す（§6.5）。足さないと船の値は約1.4/トンに下がる。
3. **帆布の値**: Linen と縫う手間から積み上げた約10（§6.3）。史料の帆布の値段は確かめに使う。
4. **Tar**: 値は5のまま、量は50トンに1樽。費用の約5.5%で史料（5〜7%）に入る。史料の pitch の値段（1514年 4 s/樽、値の単位で約0.4）との差は、綱の値（`TARRED_ROPE_VALUE`）と森の窯（`forestTarKilns.ts`）・Resin にも効くので、別の設計にする。
5. **蒸気船**: 値は640のまま（§6.7）。
6. **§5 の前提**: 運び賃は荷の値の史料で決めたまま、船の値で合わせない。

## 9. 進め方

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| SV1 | 帆の単位・作り方・人手・値・内陸の床（§6.3）、型ごとの材料と Nails（§6.2、§6.5）、船の値の積み上げ（§6.1）、保存した地図の書き換え（§6.6） | 関わるテスト（`shipyardQueue.test.ts`・`strategicProcurement.test.ts`・`goods-generator.test.ts`・`shipbuildingInitialStock` のテスト）。golden の監査（`scripts/auditShipyardHullOrders.mts`、1,095日）で材料の待ちが出ないこと、Nails の値段 |
| SV2 | 船大工の賃金（§6.4）。設定 `fmg-shipwright-wage-multiple`、2.5点ごとの一括の払い、払い手ごとの流れ、GDP、判定の C の人手 | 関わるテスト。払い手ごとのお金の流れ、払えない時に材料も賃金も引かないこと |
| SV3 | world-2101・2103・2104・2113 の36か月を、変える前と並べて回す | 判定の通過、商会の船の数、船を待った荷、余りの船の売れ残り（`insufficientFunds` の造船所×日）、小さな市場の Nails の待ち、穀物・Linen・Hemp・Nails の値段、町の家と国庫 |

## 10. レビュー（2026-12-10、Gemini）

指摘はすべてコードで確かめ、設計に入れた。

| 指摘 | 確かめたこと | 直した所 |
| --- | --- | --- |
| ガレーが抜けている | `shipClasses.ts` にある（20点、5.4 t、軍船）。載貨重量で比例させると材料がスループの約1/9になる | §2.1、§6.2、§6.4 |
| 市場の注文の払い手 | 材料は注文した母港の町の家が払う（`shipyardQueue.ts`、`payerBurgId: order.homeBurgId`） | §2.2、§6.4 |
| 払えた割合で進める形 | 材料は2.5点ごとに全部か無しで引く（`tryConsumeShipbuildingMaterials()`） | §6.4（2.5点ごとの一括の払い） |
| 同じ財布の間の賃金、GDP | 商会の自分の列も造船所の町の家どうし。GDP は `gdpAccounts.ts` が石工・大工の賃金を工業に数える | §6.4 |
| 帆の人手の定数 | `laborPointsPerLotAtDefaultRate: 0.243`、`fixtureLotsPerMonth: 0.05` | §6.3 |
| Cloth の作り方の原価の逆転 | Cloth 4 t で98、0.05ロットは4.9で Linen 8 より安い | §6.3（Cloth 0.08） |
| 保存した地図の作り方 | カタログは作り方も保存する（`migrateBeeswaxByproduct()` が作り方を消す） | §6.6 |
| Nails の供給の穴 | `provenances` は `householdPerCapita` だけ。`MATERIAL_RAW_GOOD_NAMES` に無い | §6.5 |
| §8 の1の数値（原価と値の混ざり） | 1.8/トンは費用で、÷ 0.85 で約2.1/トン | §4.1 |
| §4.2 のガレオン船の C | 基準の値で計算していた。市場の値段（約1.3倍）と人手を足すと約1,125で、今より少し上がる | §4.2 |
| 余りの船の売れ残り | unpaid-payments.md §6 に 2101 で造船所×日 939 | §7 の4、§9 の SV3 |

設計を直す中で次を足した。

- Linen の作り方は Flax だけなので、Cloth の作り方を外さず、量を原価のそろう0.08ロットにした（§6.3）。
- 蒸気船の材料と賃金の扱い（§6.7）。
- 船大工の倍率を Simulation settings に置く（§6.4）。

## 11. SV1 の記録（2026-12-10）

### 11.1 実装

- 型ごとの材料（`ShipClassDefinition.materials`）と船大工の手間（`shipwrightPersonMonths`、人・月）を `src/types/shipClasses.ts` に置いた。値は §6.2・§6.4 の表のとおり。`MATERIALS_PER_TEN_BUILD_POINTS` と `SHIP_VALUE_PER_BUILD_POINT` は無くした。
- `getMaterialsForWork()` は「型の材料 × 進めた点 ÷ 型の点」になった。2.5点ごとの引き出し、見通し、初期在庫はこの関数を通るので、ほかは変えていない。
- `SHIPBUILDING_MATERIAL_IDS` に Nails を足した。値段の需要（`shipyardPriceDemand.ts`）、商会の造船所の需要（`merchantYardMaterials.ts`）、国の調達、造船所の一覧の不足の表示は、この一覧を通るので Nails も数える。
- 船の値（`shipGoodValue()`）= （材料の基準の値の計 + 手間 × 町の賃金の基準 × 船大工の倍率 `SHIPWRIGHT_WAGE_MULTIPLE` 3）÷ 0.85。町の賃金の基準は、新しい地図での既定の倍率（`wageSubsistenceMultiple` 5）× `GROSS_FOOD_NEED` 0.43 ÷ 12 ≒ 0.179（主食の値 1）。整数に丸めて、スループ 108・キャラベル 215・ガレオン船 1,079（§4.1 の 107・215・1,076 は端数を丸めた後の計算）。蒸気船は 640 の定数（`STEAMSHIP_VALUE`）。
    - 材料の値は、品のカタログと同じ定数（`WOOD_PILE_VALUE`・`NAILS_KEG_VALUE`・`TARRED_ROPE_VALUE`・`SAILS_SET_VALUE`・`TAR_BARREL_VALUE`）から取り、カタログと離れないようにした。
    - 船大工の倍率は SV2 で Simulation settings（`fmg-shipwright-wage-multiple`、既定3）にするが、船の値は既定の3で固定する（カタログは地図に保存されるので、設定で値を動かさない）。
- 帆（§6.3）: 単位 200 kg、値 10、作り方 Cloth 0.08 / Linen 1、人手 `laborPointsPerLotAtDefaultRate` 0.001、内陸の床 `fixtureLotsPerMonth` 0.25。
- Nails の `provenances` に `"strategicOrder"` を足した（§6.5）。

### 11.2 SV1 で決めたこと

- **初期在庫の Nails の自給**: 市場に、鉄（`commodities` に `"iron"`）の鉱床を掘る動いている鉱山（`MineOperation`）か製錬所（`SmelterOperation`）がある時に 1、無い時に 0 とした（`getIronSelfSufficiency()`、`shipbuildingInitialStock.ts`）。Nails は町の鍛冶の作る中間の品として、Tar・綱・帆と同じ偏り（`INTERMEDIATE_MATERIAL_BIAS` 1.5）を受ける。
- **要らない材料**: 造船所が材料を引く時（`tryConsumeShipbuildingMaterials()`）、量が0の材料は品を探さない。前は量が0でも品が無いと `missingGood` で止まった。蒸気船の Nails（0）のため。
- **保存した地図**（§6.6、`migrateShipValue()`、`economy.goodsCatalog` の版 3）:
    - Nails の無いカタログ（2026-11-29 より前に保存した地図）には、Nails を足す。足さないと造船所が `missingGood` で止まる。
    - 船の品は、値が前の既定値（80・200・480）の時だけ新しい値にする。
    - Sails は値が50の時だけ、値10・作り方 Cloth 0.08 / Linen 1（その地図の品の番号で）・市場の在庫を5倍・値段を1/5 にする。在庫の値打ちが変わらないよう、値段も割った。

### 11.3 確かめたこと

テスト（`npx vitest run`）:

- `shipClasses.test.ts`・`shipyardQueue.test.ts`・`strategicMaterialObservations.test.ts`・`strategicProcurement.test.ts`・`goods-generator.test.ts`・`shipbuildingInitialStock.test.ts`・`markets-generator.test.ts`・`hullDebugCommands.node.test.ts` ほか造船と経済の関わるテスト。
- 足したテスト: 型の材料が載貨重量に比例すること、保存した地図の書き換え（Nails を足す、値を直す、利用者の変えた値は残す、Sails の在庫と値段）、鉄の鉱山のある市場の Nails の初期在庫。
- `shipVoyages.test.ts` の3件は変える前から失敗している（戦時の船が港に戻らない）。この変更とは関わらない。

golden の監査（`tests/fixtures/sim-golden.fmg`、1,095日、変える前と後）:

| | 変える前 | 変えた後 |
| --- | ---: | ---: |
| 材料の待ち（造船所×日） | 0 | 0 |
| できた船 | 0 | 0 |
| 国の造船所の市場3の Nails の値段（月末、36か月） | — | 3.8〜5.1（値3） |
| 同じ市場の Nails の在庫 | — | 0〜5.6 樽 |
| 同じ市場の帆の値段（最後の月） | 42（値50） | 7.9（値10） |

- この地図では、国の船は3年とも目標（国1: 60隻、国2: 20隻）に届いていて、国の造船所は船を起こさない。商会の造船所も船を起こさず、余りの船（町15）は2年目から点が貯まったまま進まない（変える前も同じ）。材料を引く船が無いので、待ちが0なのは確かめになっていない。材料の待ちと小さな市場の Nails の待ちは、船を造る地図を使う SV3 で見る。
- Nails の値段は値（3）の約1.3〜1.7倍で、在庫は造船の引き出しの無いままでも薄い。町の家の需要（`ironwareBuyers.ts`）だけで値段が値を上回っている。
- 全量の出力は `docs/analytics/raw/ship-value-sv1/`（Git 管理外）。before.json の SHA-256 は `f16946fe7f3bad56176e49e87a56aed37fc9466ff761dbc073875085d12f2b3a`、after.json は `5053250ca1bdc15c30f1979ad3775a96239209c8bb6d5f65fda6db9cad3765d1`。監査のスクリプトに、材料の値段（`stockByMonth[].prices`）と Nails を足した。

## 12. SV2 の記録（2026-12-10）

### 12.1 実装

- **設定**: 船大工の賃金の倍率（`fmg-shipwright-wage-multiple`、新しい地図での既定3、範囲1〜5、刻み0.1）を Simulation settings に置いた（`getShipwrightWageMultiple()`、`shipyardBuildSettings.ts`）。既定値は船の値の計算と同じ定数（`SHIPWRIGHT_WAGE_MULTIPLE`）から取る。地図に保存する設定（`WORLD_SETTING_KEYS`）に足した。
- **賃金の率**: 1人・月の船大工の賃金（`getShipwrightWagePerPersonMonth()`、`shipwrightWages.ts`）= 造船所の市場の町の賃金（`getSubsistenceWage()` ÷ 1,000）× 倍率。
- **要求**: 造船所の材料の要求（`ShipbuildingMaterialRequest`）に、その点の人手（`shipwrightPersonMonths` = 型の人手 × 進めた点 ÷ 型の点、`getShipwrightPersonMonthsForWork()`）を足した。国の船・市場の注文・商会の自分の列（`advanceQueueWithMaterials()`）と余りの船（`advanceSurplusQueue()`）の両方が送る。
- **払い方**（`tryConsumeShipbuildingMaterials()`）: 材料の代金と賃金の計を払い手が払えるかを先に見て、払えない時は何も引かず `insufficientFunds` を返す。払える時は、材料の代金（`shipbuilding.materials`）と賃金（`shipbuilding.wages`）を別に記録する。賃金は払い手の側も造船所の町の家の側も `shipbuilding.wages` で記録する。
- **判定の C**: `estimateShipViability()` の C に、型の人手 × 造船所の市場の賃金の率を足した。判定の要求の型（`classes[].shipwrightPersonMonths`）で人手を渡す。設定の説明（回収の年数と判定）も「材料の代金と船大工の賃金」に直した。
- **GDP**: `getShipwrightLabourIncome()`（`gdpAccounts.ts`）は、払いの記録（`setShipwrightWageObserver()`）から、余りの船（`owner: "shipyard"`）を除いた賃金を足す。

### 12.2 SV2 で決めたこと

- **GDP を払いの記録から数える**: お金の流れの集計（`startMoneyFlowTotals()`）は種類ごとの差し引きだけを持つ。市場の注文は母港の町の家から造船所の町の家へ動くので、町の家の差し引きでは0になり、賃金が見えない。そのため、払いごとの記録を観測の口（`setShipwrightWageObserver()`）から取る形にした。
- **GDP に数える船**: §6.4 の国の船・市場の注文に加えて、商会の自分の列（`owner: "market"`）も数える。売られずに町の家の持ち物になる船で、市場の注文と同じだから。除くのは、船の品として市場に売られる余りの船だけ。
- **払い手の無い船**: 払い手の無い要求（払い手の町も国も無い時）は、今までどおり材料の代金を払わず、賃金も払わない。
- **今の GDP の比べのスクリプト**（docs/analytics の `basket.mts` など）は過去の回の写しなので直していない。次に GDP を計る時に `getShipwrightLabourIncome()` を工業に足す（construction-wages.md §7.1 と同じ扱い）。

### 12.3 確かめたこと

テスト（`npx vitest run`）:

- `markets-generator.test.ts` に足したテスト: 材料は払えても賃金まで払えない時は、材料も賃金も引かない。市場の注文では母港の町の家から造船所の町の家へ賃金が動き、払いの記録が1件残る。国の船では国庫が材料と賃金を払い、造船所の町の家に賃金が入る。
- `shipViability.test.ts`: C に人手の分が入る。`gdpAccounts.test.ts`: 余りの船の賃金を数えない。
- `src/extensions/shipbuilding`・`strategicProcurement.test.ts`・`worldSettings.test.ts`・`moneyAccounts.node.test.ts`（golden の2か月で、お金の種類ごとの差が記録と合う）。
- `shipVoyages.test.ts` の3件は SV1 の前から失敗しているもので、この変更とは関わらない。

golden の監査は回していない。§11.3 のとおり golden では3年間船を起こさないので、賃金の払いが起きない。賃金の流れの量と判定への効きは SV3 で見る。

## 13. SV3 の記録（2026-12-10）

記録は [ship-value-sv3-20261210.md](../analytics/ship-value-sv3-20261210.md)。

### 13.1 条件

- 前の計測の地図が手元に無かったので、world-2101・2103・2104・2113 を変える前のコード（07720035a）で作り直した。変えた後は、保存した地図の書き換え（`migrateShipValue()`）を通る。
- 36か月、造船の採算の判定オン（`fmg-shipyard-viability-check`、新しい地図での既定オン）、回収の年数は既定の5年、平和、襲撃オフ、平年の天気。
- 観測は `scripts/auditShipEarnings.mts`。お金を待った造船所×日（余りの船の売れ残りは別に）、材料を待った造船所×日（品と市場ごと）、品の値段、町の家・国庫・市場の財布を足した。

### 13.2 確かめたこと

| 項目 | 結果 |
| --- | --- |
| 判定の C（スループ） | 151〜159 → 94〜123（−23〜−38%） |
| 判定の通過 | 4枚で 5 → 17 件 |
| 商会の船の増え（36か月） | 4枚で 2 → 11 隻（全部スループ、初めの約2,080隻の0.5%） |
| 船を待った荷 | 1〜2の港の数か月の山に集まり、向きはそろわない（V4 の揺れと同じくらい） |
| お金の待ち・余りの船の売れ残り | 前後とも0 |
| 材料の待ち | 0 → 2103 1,827・2104 1,826 造船所×日（ほぼ全部 Nails）。2101・2113 は0 |
| 穀物・Linen・Hemp の値段 | 差は2%以内（Linen は1〜2%下がる） |
| Nails の値段 | −24%〜+5%（地図による） |
| 帆の値段 | 値の約1.1〜1.3倍 → 約1.5〜1.8倍。Linen の値段に付いて動く。値段（15〜18）は史料（§3.5、10〜18）に入る |
| 町の家・国庫 | −3.7%〜+1.2%・−6.8%〜−1.0%。造船の流れ（月に10前後）よりずっと大きく、計測の揺れと見る |

- 判定を通らない主な理由は稼ぎの側にある。港に空いた船があるので、もう1隻の年の運び賃は中央値0になり、C を約4割下げても届かない（2101 の99パーセンタイルで年約5.3、5年で約27）。
- 余りの船の1隻ごとの損（§1 の2）は、C − 船の値で −14〜+15 になり、ほぼ無くなった。
- 船大工の賃金は、払い手と受け手が同じ種類（町の家）で、種類ごとの差し引きの観測では0になる。払った額は測っていない。国庫の払いは0（国の造船所は艦隊の目標に届いていて起工しない）。

### 13.3 残った課題

- **鉄の無い市場の Nails の待ち**: 2103 の市場18と2104 の市場22で、造船所が33〜34か月続けて Nails を待った。待ちの出た5つの市場は、どれも鉄の鉱山・製錬所が無い。§6.5 で見込んだ形で、町の鍛冶と交易で届く Nails が、造船の引き出し（スループで2.5点に約2.75樽）に足りない。どう直すか（交易で鉄の市場から Nails を引く形、造船所の引き出しを品ごとに分ける形など）は決めていない。待ちの間、造船所は材料も賃金も払わないので、お金の流れの誤りにはならない。
    - 2026-12-10 に調べた（[shipyard-nails-supply.md](shipyard-nails-supply.md)、[yard-nails-20261210.md](../analytics/yard-nails-20261210.md)）。需要は工房と交易に入っていて、原因は鉄の無い市場に Iron Ingot が届かないこと（売り手の流れの予算 `exportBudget` が0）だった。材料の届かない市場では国以外の船体を起工しない案（案D）を採り、材料の届く見込みの判定（`fmg-shipyard-material-reach-check`、新しい地図での既定オン）を足した。N2（[shipyard-nails-n2-20261210.md](../analytics/shipyard-nails-n2-20261210.md)）で材料の待ちは 2103 で 1,827 → 758、2104 で 1,826 → 700 造船所×日に減った。鉄の無い市場に Iron Ingot が届かないこと自体は別の設計で扱う（shipyard-nails-supply.md §10.3）。
- **判定の稼ぎ**: 船の値を史料に寄せても商会の船はほとんど増えない。これは船の値の設計の外で、[shipbuilding-viability.md](shipbuilding-viability.md) の判定（もう1隻の稼ぎの見積もり）の扱いになる。

