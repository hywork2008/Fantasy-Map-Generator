# 市場の在庫から代金無しで引く使い手に払わせる

状態: 完了（2026-12-08）。決定は §5、計測は §7

[unpaid-payments.md](unpaid-payments.md) §5 に残した「使い手の引き出し」（市場の在庫から代金無しで引く流れ）を洗い出し、払う者と受け取る者を決める。

## 1. 洗い出し

市場の在庫の出入りを在庫のチャネル（`setStock()`・`postStock()` の `channel`）と品の流れの区分（`recordGoodFlow()` の `category`）ごとに数えた。値はその月の市場の値段の平均で、world-2101・2103 の12か月の1か月平均（`FMG_CONFLICT_AUTONOMY=peace`、`harvestVariability` 0、隊商の襲撃なし）。world-2101 は地図に保存した戦の方針でも回し、軍の引き出しは0で変わらなかった。

### 1.1 払われていない引き出し

| 流れ | 関数 | 品 | 2101 | 2103 | 使う者 |
| --- | --- | --- | ---: | ---: | --- |
| 町の建築と港の手入れ | `consumeForConstruction()`（constructionEmployment.ts）。チャネルは製錬と同じ `smelting.draw` | Wood 2,155、Lead Ingot 37、Brick 11、Stone 6、Roman Concrete | 約2,210 | 約4,000 | 町（石工・大工の仕事、家・教会の屋根） |
| 宿屋の建築 | `consumeForSmelting(..., "construction")`（innFacilities.ts） | Wood・石材 | （上に含む） | （上に含む） | 町の宿屋 |
| 葬式 | `consumeFuneralMaterialsFromPending()`（funeralGoodsConsumption.ts、`funeral.goods`） | Wood 218、Stone 33、Linen 12 | 約262 | 約533 | 亡くなった人のセルの家 |
| 国の軍の注文の品 | `consumeForMetallurg(..., "military")`（metallurgWork.ts、`metallurg.draw`） | Arms・Arrows・Harnesses | 約18〜21 | 約74 | 国 |
| 町の道具の注文 | `consumeForMetallurg(..., "burgDemand")` | Tools | 約4 | 約7 | 町の家 |
| 軍の物資 | `consumeForMilitary()`（militaryResources.ts、`military.draw`） | Fodder・Iron/Lead Ingot・Wood など | 0 | 0 | 国 |
| 農村の圧搾の樽 | rural processing（markets-generator.ts、`processing.recipeInput`） | Barrels | 約100 | 約155 | 農村の作り手 |
| 造船の獣脂 | `tryConsumeShipbuildingMaterials()` の `shipbuilding.tallow` | Tallow | 約1 | 0 | 造船所の払い手 |
| 堤防・ダム・蒸気・化学 | `consumeNamed()`（chemMedCommon.ts）、steamIndustry.ts、steamInstallations.ts | Stone 3、Timber 25（2101、堤防とダム） | 約28 | — | 国 |

### 1.2 払われている、または今は直さない流れ

- **造幣（`mint.draw`）。** 貨幣の量（`fmg-money-supply`、新しい地図の既定 "on"）では、造幣所が地金を貨幣の値で買い、市場の財布に払う（minting.ts）。"off" の古い形だけ払わないが、直さない。
- **製錬と炭焼き（`smelting` の鉱石・炭・薪）。** 市場が足した値（`valueAdded`）だけを製錬の持ち主と働き手に払い（`settleExtractionPayment()`）、鉱石と地金はどちらも市場の物として扱う賃加工である。払われていない支払いではない。
- **農場に戻す馬・駱駝（`rural.farmReturn`、2101 で約1,476、2103 で約2,671）。** 食べない家畜は代金無しで市場に入り（`takeUneatenLiveAnimals()`）、余りを代金無しで農場に戻す。出入りとも代金が無いので、戻す側だけ払わせると片方に偏る。入る側（農場が市場に渡す馬）が払われていないことは、[economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に候補として書く。 → 2026-12-08 に、受け取りは農場の売り値で払い、戻す分は農場が買い戻すようにした（[uneaten-live-animal-payment.md](uneaten-live-animal-payment.md)）。
- **市場の投資（`market.investment`）・家計の食べ物と燃料・屠畜・餌・塩・相乗り・国の調達・造船の材料。** 品と一緒にお金が動く。

### 1.3 在庫の持ち主

引き出しの代金を誰に払うかは、その品を市場が買ったかで変わる。

- 市場が買った品（土地の一般の産物の農場の値段 `buyRuralGood()`、鉱山・採石・製錬の山元の値段 `settleExtractionPayment()`、町の工房から買った品）は、市場の財布に払う。
- 薪・泥炭（`Wood`・`Peat`）は、代金無しで市場に入り（`isFarmgatePaidRuralGood()` が false）、家が燃料に買った時に代金がその市場の農村の家に入る（heating.ts の `heating.ruralFuel`）。市場は預かって売るだけである。
- 干し草（`Fodder`）も代金無しで入り、買われた時に払われる（livestockFeed.ts）。農場が預けた分（`marketTreasury.ruralHayConsignedLots`）から先に売れ、その代金は農村の家に入り、残りは市場の財布に入って買い掛け（`settlePayables()` の `fodderSale`）を払う。

## 2. 方針

- 引き出す時に、使う者がその市場の買い値（`customerBuyPrice()`）で払う。造船の材料（unpaid-payments.md §3.4）と同じ形にする。
- 受け取るのは在庫の持ち主（§1.3）。薪・泥炭は市場の農村の家（`creditRuralHouseholdWealth()`、食べ物の台帳の無い市場では市場の財布。heating.ts と同じ）。干し草は livestockFeed.ts と同じ預けた分の精算を通す。ほかは市場の財布。受け取り手の振り分けは1つの関数にまとめ、すべての引き出しが使う。
- 今も払っているが薪の代金を市場の財布に入れている造船の材料（`tryConsumeShipbuildingMaterials()`）と冬の屠畜の薪（winterSlaughterSettlement.ts）も、同じ関数で揃える（§3.7）。
- 払えない時は、払える分だけ引く。足りない分は今の在庫の割合の上限が足りない時と同じく、仕事の進みや充足が下がる（建築の `woodFactor`、軍の `unmetDemand` など）。造船所と違い、待ちの列は作らない。

## 3. 流れごとの設計

### 3.1 町の建築と宿屋（D1）

- 払う者は町の家（`debitHouseholdWealth(burgId)`）。家と宿屋は住む人と宿の主の物で、港の手入れ・屋根の鉛も町の家の負担とする（決めること2）。
- `consumeForConstruction()` に払い手の町を足し、買い値の合計が町の家の財布を超える時は、財布に合う量まで減らす（`consumeForMarketInvestment()` の `budget` と同じ）。宿屋の `consumeConstructionMaterial()` も同じ関数を使う。
- 町ごとの引く順は今のまま（Roman Concrete → Stone → Brick → 家の Wood → 港の Wood → Lead Ingot）。家の進み（`woodFactor` など）に効く材料が先に財布を使い、港の手入れと屋根の鉛は残った財布で買う。
- チャネルは `construction.materials`（お金と在庫）。今は製錬と同じ `smelting.draw` に入っている在庫のチャネルも分ける。
- 石工・大工の賃金は今も誰も払っていない。この設計では扱わず、navy-wage-rounding.md §8 に候補として書く。 → 2026-12-08 に町の金庫が払うようにした（[construction-wages.md](construction-wages.md)）。

### 3.2 葬式（D2）

- 払う者は、葬式のあったセルの家。町のセルなら町の家、ほかはその市場の農村の家（`debitRuralHouseholdWealth()`）。
- 品は Wood・Stone・Linen（無ければ Cloth）・香（Spices か Resin）のすべて。
- 払えない分は引かない。薪は今もセルの森で伐る（`harvestWood()`）ので、足りない薪はそちらに回る。石・亜麻布・香は足りないまま葬る。
- 農村のセルで薪を買うと、農村の家から同じ市場の農村の家へ払う（払い手と受け取り手が同じ財布）。お金は動かないが、財布が0なら市場から引けずに森で伐る。
- チャネルは `funeral.goods`。

### 3.3 国の軍の注文の品（D3）

今は1つの品に3つの流れがある。

1. 国庫が町の工房の材料と賃金を払う（`craft.ingredients`・`craft.wages`、production-generator.ts の `getStateMilitaryManufacturingFund()`）。
2. 町の工房はできた品を他の品と同じく市場に売り、市場が町に払う。
3. 国が市場から代金無しで引く（`consumeFinishedGoods()`）。

国は費用を払い、町は費用無しに売り上げを得て、市場は買った品を失う。直し方は2つ検討した。

- **案 A（採用）: 国が市場から買う。** 国が工房を支える形（1）をやめ、町の工房は他の品と同じく自分の財布（足りなければ工房の運転資金の貸し `craftCredit.ts`）で作って市場に売る。国は引く時に市場の買い値で払う（§2）。造船の材料と同じ形で、ほかの引き出しと揃う。注文の需要の優先（`stateFunded`）は残し、国庫の支えにだけ使っていた `getStateMilitaryManufacturingFund()` を外す。`stateFunded` は注文の材料（`order.materials`、Charcoal など）にも付くが、支えを外せば材料も町の工房が自分で買うので、材料の二重払いも同時に消える。
- 案 B: 国が払った分は国の品にする（国の預け分を市場ごと・品ごとに数える）。工房の売り（`Markets.sell()`・預け売り・売上税・ギルドと鍛冶の会計）を国の分だけ迂回させる分岐と、他の買い手が預け分を買った時・別の市場から引く時・国が消えた時の扱い、保存データの欄が要るので採らなかった。

国が冶金のために調達した荷（`purpose: "metallurg"`、strategicProcurement.ts）は、造船の材料と同じく、着いた時に届け先の市場がその市場の値段で国から買う（`sellToMarket()`、`procurement.metallurgSale`）。案 A では工房がその在庫から自分で買うので、市場が国に払わないと国の調達が代金無しで市場に入る。

案 A では、首都の町の財布が足りずに軍の品が作られなくなるおそれがある（国庫の支えはそのために入れた）。M3 で軍の品の充足を比べ、落ちた時に対策を足す。

町の道具の注文（`burgDemand`）は、町の家が引く時に買い値で払う。

### 3.4 軍の物資（D4）

国庫が引く時に買い値で払う（`military.supplies`）。干し草と薪の代金は §2 の振り分けで農村の家に入る。払えない分は引かず、今と同じく `unmetDemand` に残る。4枚の計測では起きなかったので、テストと場面のファイル（[payment-verification-scenarios.md](payment-verification-scenarios.md)）で確かめる。

### 3.5 農村の圧搾の樽（D5）

圧搾した Wine などは農場の値段で市場が買う（`buyRuralGood()`）ので、樽は作り手（市場の農村の家）が買う。引いた樽の代金を農村の家から市場の財布へ払う（`processing.recipeInput`）。樽は補いの分（レシピの `units`）と新しい器の分（`extra`）の2回引くので、2回の合計を払う。

圧搾の量は計画（`planCellFoodRescue()`）が在庫と働き手で決めるので、払える分で作る量を減らすと計画の作り直しになる。そこで樽の代金は、圧搾した酒を市場に売った（`addRuralOutput()`、農場の値段）後に払う（`payForDrawnStock()`）。売った代金で払えない分だけは払われずに残る。

### 3.6 造船の獣脂（D6）

獣脂を材料の請求（`bill`）に含め、同じ払い手が払う。獣脂は造船を止めないので、払えない時は獣脂を使わない。

### 3.7 薪の代金の受け取り手を揃える（D8）

造船の材料の Wood（自分の森で伐った分を除く）と冬の屠畜の薪（`winterSlaughter.ruralPurchase`）は、代金を市場の財布に入れている。§2 の振り分けを通し、薪の分は市場の農村の家に入れる。冬の屠畜は農村の家が払うので、薪の分は払い手と受け取り手が同じ財布になる。

### 3.8 堤防・ダム・蒸気・化学（D7）

国が施設を作る時、国庫から費用を引く（`debitTreasury()`、`chemMed.spend`）が、そのお金はどこにも入らない。材料も代金無しで引く。どちらも中世の地図ではほとんど起きない（2101 で1か月約28）ので、この設計では直さず、navy-wage-rounding.md §8 に「国の施設の費用の行き先」として書く。直す時は、費用のうち材料の分を市場（薪は農村の家）に払い、残りを働き手の賃金にする。 → 2026-12-08 に、費用は施設の町の家への賃金とし、材料は国庫が別に払う形にした（[state-facility-payments.md](state-facility-payments.md)）。

## 4. 進め方

| Phase | 内容 |
| --- | --- |
| M1 済み | 受け取り手の振り分けの関数（§2）、D1（建築と宿屋）・D2（葬式）・D5（樽）・D6（獣脂）・D8（造船と冬の屠畜の薪）。在庫のチャネル `construction.materials` を分ける。テスト |
| M2 済み | D3（国が市場から買う、国の支えを外す、冶金の調達を市場に売る）・D4（軍の物資）。払う者が国の流れ。テスト |
| M3 済み | world の4枚（2101・2103・2104・2113）の36か月で前後を比べる。払われた額、町の家と農村の家の財布、建築の進み（`woodFactor` など）、軍の品の充足 |

navy-wage-rounding.md §8 に、石工・大工の賃金、農場が市場に渡す馬・駱駝、国の施設の費用の3つを候補として書く（M1 の時）。

## 5. 決めたこと（2026-12-08、ユーザー）

Gemini のレビュー（冶金の国の調達、注文の材料の `stateFunded`、干し草の預けた分、造船と冬の屠畜の薪、建築の引く順、葬式の香、樽の2回の引き出し）を受けて §2・§3 を直した後に決めた。

1. 薪・泥炭の代金は、燃料と同じく市場の農村の家に払う。干し草は預けた分の精算を通す。
2. 建築の払う者は町の家。港の手入れと屋根の鉛も含める。
3. 国の軍の注文の品は案 A（国が市場から買う）。
4. 葬式で払えない時は、払える分だけ引く。

## 6. M1・M2 の実装（2026-12-08）

- **振り分けの関数。** src/extensions/economy/generators/stockDrawPayment.ts。`payForStockDraw()` は払い手（`StockDrawPayer`: 町の家 `burg`・農村の家 `rural`・国 `state`）が払える分だけを買い値（`customerBuyPrice()`）で払わせ、払った量を返す。呼び手はその量だけ引く。`creditStockOwner()` が在庫の持ち主に入れる（§2）。`payForDrawnStock()` は引いた後に払う（§3.5）。1セント未満の量は払わずに引く。請求をセントに丸めた分で引く量を削らない。
- **建築と宿屋（D1）。** `consumeForSmelting()`（marketStockConsumption.ts）に払い手を足し、`Markets.consumeForConstruction()` は払い手の町を必ず取る。建築の在庫のチャネルは `construction.materials` に分けた（製錬は `smelting.draw` のまま）。
- **葬式（D2）。** セルに市場の町があればその町の家、無ければ市場の農村の家が払う。香も同じ。
- **樽（D5）・獣脂（D6）・薪（D8）。** 樽は §3.5。獣脂は船体の払い手が払える分だけ使う。造船の材料の請求は材料ごとの割合で持ち主に入れ（`creditShipbuildingMaterials()`）、薪の分は農村の家に入る。冬の屠畜の薪の分も農村の家に入る。
- **国の軍の注文の品（D3、案 A）。** `getStateMilitaryManufacturingFund()` と `stateFunded` を消し、国の注文の品も町の工房が町の財布で作る。`consumeForMetallurg()` に払い手を足し、国の注文は国庫、町の道具の注文は町の家が払う（`metallurg.purchase`）。払い手の国が無い注文は引かない。冶金の調達は着いた時に市場が国から買う（`sellToMarket()`、`procurement.metallurgSale`）。
- **軍の物資（D4）。** `consumeForMilitary()` に払い手を足し、国庫が払う（`military.supplies`）。
- **決算の段の宣言。** `ConstructionOperations.produceMonth`・`MilitaryResources.settleMonthly`・`MetallurgWork.fulfillFromMarkets` の `moves` に、払い手と受け取り手の口座を足した。葬式（`FUNERAL_DEMAND_EVENT`）と宿屋（`InnFacilities.settleAnnual()`）は決算の段の外で動く。
- **テスト。** stockDrawPayment.test.ts（新規）、funeralGoodsConsumption.test.ts（払い手の選び方、払えない薪は森で伐る）、strategicProcurement.test.ts（冶金の調達を市場が買う）、production-generator.test.ts（国の注文の品も町の財布で作る。国庫で払う2件は消した）。建築・餌・冶金・軍のテストは払い手にお金を持たせた。golden（browser・node）を更新した。

## 7. M3 の計測（2026-12-08）

[stock-draw-payments-20261208](../analytics/stock-draw-payments-20261208.md)。world の4枚の36か月で、a0d3bfb42 と比べた。

- 1か月に、建築で町の家が1,918〜3,483（うち約95%は薪で農村の家へ）、葬式で196〜566、樽で農村の家が43〜936、国の軍の注文の品で国庫が11〜85を払った。軍の物資は平時でほぼ0。
- 建築の引き出しは12か月目ごろから約30%少なくなった（4〜36か月目の平均で16〜28%）。2101 では欲しい材料の値の約6%が、町の家が払えずに引かれなかった（361町のうち98町）。差の残りは調べていない。建築の進み（`buildingStock` 0.99）は変わらなかった。
- 国の軍の品を町の財布で作る形（案 A）で、国の冶金の注文の残りは1〜17%増えたが、作れずに止まることは無かった。
- 財布は、町の家 −1.4%〜+0.5%、農村の家 −2.2%〜0%、国庫 −0.2%〜+3.4%。市場の財布は 2101 で24%減り、ほかは −6.7%〜+4.3%。
