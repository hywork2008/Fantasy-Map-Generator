# 誰も払っていない支払いを払う

状態: 完了（2026-12-08）

[economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した「払われていない支払い」のうち、運び賃（[carrier-freight-payment.md](carrier-freight-payment.md)）の後に残った5つを払う形にする。

## 1. 今の決まり（変える前）

| 流れ | 品・荷の動き | お金の動き |
| --- | --- | --- |
| 穀物の相乗り（`isFoodCoLoad`、foodCoLoad.ts） | 輸出する市場の穀倉から引き、着くと輸入する市場の穀倉に原価（`unitCost`）付きで入る（`settleFoodCoLoadOnArrival()`） | 運び賃だけ輸入する市場が払う（carrier-freight-payment.md §8.3）。主食の代金は誰も払わない |
| 国の調達（`procureUnits()`、strategicProcurement.ts） | 売る市場の在庫から引き、隊商（`spawnStrategicProcurementWithReason()`）で届け先の市場の在庫に入る | 国庫が着いた値段（品の値段＋売上税＋運び賃、`landedUnitPrice`）を払い、売る市場の中心の町の財布（`burg.treasury`）が品の値段だけ受け取る。運び賃は誰にも入らない。§8 の「国庫の支払いより町の受け取りが少ない」はこの運び賃 |
| 家畜の群れ（`departDrove()`、caravans.ts） | 車も船も使わずに歩く | 運び賃を払わない（交易の荷は予約の時に `payFreight()` で払い済み） |
| 国の船の材料（`owner: "state"`） | 造船所の市場の在庫から引く。国が調達で届けた分も、町の工房が作った分も同じ在庫にある | 誰も払わない |
| 余りの船（`owner: "shipyard"`、`advanceSurplusQueue()`） | 材料を造船所の市場の在庫から引き、できた船は市場の在庫（`Sloop` などの品）に入る（`addSurplusShipStock()`） | 材料も船も誰も払わない |

## 2. ユーザーの決定（2026-12-08）

- 相乗りの主食: 着いた時に、輸入する市場が届いた量×原価を輸出する市場に払う。道で傷んだ分は輸出する市場の損（交易の荷と同じ）。
- 国の調達: 運び賃も品の代金も直す。運び賃は運んだ物の持ち主（町の荷と同じ受け取り手）へ、品の代金は在庫を持っていた売る市場の財布へ。
- 家畜の群れ: 群れの出る町の家に運び賃を払う（雇った車と同じく、土地の追い手が稼ぐ）。
- 国の船の材料: 国庫が使う時に市場に払う。国が調達で届けた分は市場に売った形にする（届いた時に市場が国に払う）。

余りの船は、商会の船の材料と同じく造船所の町の家が材料を払う形にした（carrier-freight-payment.md の決定「造船の費用は母港の町の家が払う」を当てた）。

## 3. 設計（実装したもの）

### 3.1 相乗りの主食の代金

`settleFoodCoLoadOnArrival()` が届いた量×`unitCost` を足し、`payCoLoadPrice()` で輸入する市場の財布（`marketTreasury`）から輸出する市場の財布へ払う（`transferMarketCash()`、チャネル `food.coLoadPrice`）。財布が足りない時は有る分だけ払い、残りは払わない。

### 3.2 国の調達の品の代金と運び賃

隊商が出た時に `payForProcurement()` が払う。

- 国庫から、着いた値段から運び賃を除いた額（品の値段＋売上税）を引く（`procurement.strategic`）。売上税は今までどおり取引（`deal.tax`）として売り手の国に入る（taxes-generator.ts）。
- 売る市場の財布に、品の値段×量を入れる（`procurement.strategic`）。今までの中心の町の財布には入れない。
- 運び賃は、注文の値段を決めた時の1単位あたりの運び賃（`freightPerUnit`）×量を、`payDepartureFreight(caravan, { stateId, freightUnitCost })` が国庫から運んだ物の持ち主に払う（`procurement.freight`）。経路は一度に出るので（港での積み替えが無い）、全部の区間の分を出る時に払う。受け取り手は町の荷と同じ（船は母港の町の家、市場の車と川船は市場の中心の町の家、雇った車は出る町の家、車の無い陸は §3.3）。

国庫は注文の時に着いた値段の全額で確かめているので、国が払う合計は今までと同じ。受け取り手が無い分（母港の無い船など）だけ国庫に残る。

### 3.3 家畜の群れの運び賃

`payDepartureFreight()` で、陸の区間に車の割り当てが無い荷（群れ）は、陸の分を荷の出る町の家に払う（`byWay` の `drove`）。`departDrove()` が出る時に呼ぶ。払う者は町の荷なら町、国の調達なら国。交易の荷は予約の時に払い済みなので払わない。

車と一緒の荷でも、車の枠を取らずに歩く家畜（陸だけの経路）の陸の分は、同じく出る町の家に払う（[payment-verification-scenarios.md](payment-verification-scenarios.md) §9、2026-12-08）。

### 3.4 国の船の材料

- Shipbuilding は国の船体の材料の要求に `payerStateId`（造船所の町の国）を付ける（`ShipbuildingMaterialRequest`）。
- `tryConsumeShipbuildingMaterials()` は、町の家と同じく買い値（`customerBuyPrice()`）の合計を国庫から造船所の市場の財布へ払う（`shipbuilding.materials`）。国庫が足りない時は何も引かず、止まった理由を `insufficientFunds` にする。自分の森で伐る Wood は払わない。
- 国が造船の材料として調達した荷（`purpose: "shipbuilding"`）は、着いた時に届け先の市場がその市場の値段（中値）で国から買う（`sellToMarket()`、`procurement.shipbuildingSale`）。市場の財布が足りない時は有る分だけ払う。冶金の調達（`purpose: "metallurg"`）は今までどおり（§5）。

### 3.5 余りの船

- 材料の要求に `payerBurgId`（造船所の町）を付け、町の家が材料を払う。
- できた船は、市場がその市場の船の品の値段で町の家から買って在庫に入れる（`addSurplusShipStock()`、`shipbuilding.surplusSale`）。市場の財布が足りない時は在庫に入れず、船は造船所で待つ（`ShipbuildingSurplusShipRequest.result` の `insufficientFunds`。列の止まった理由も `insufficientFunds`）。次の日から仕事のたびに売るのをやり直し、売れるまで次の船を起工しない。

## 4. テスト

- carrierFreight.test.ts: 群れの運び賃が出る町の家に入ること、国の調達の運び賃を国庫が払うこと。
- foodCoLoad.test.ts: 輸入する市場が届いた量×原価を輸出する市場に払うこと。
- markets-generator.test.ts: 国庫が国の船の材料を払うこと、足りない時は何も引かないこと。
- strategicProcurement.test.ts: 品の代金が売る市場の財布に入ること、造船の材料が着いた時に市場が国に払うこと。
- golden（browser・node）を更新した。

## 5. 残る払われていない流れ

市場の在庫から代金無しで引く「使い手の引き出し」が残る。どれも、国か町が買って届けた品と、市場の品が同じ在庫に混ざっている。

- 冶金の材料（`consumeForMetallurg()`）。国が冶金の調達で届けた分もある。
- 軍・建築・造幣・製錬の引き出し（`consumeForMilitary`・`consumeForConstruction`・`consumeForMint`・`consumeForSmelting`）。

[economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に記録する。

洗い出しと設計は [market-stock-draw-payments.md](market-stock-draw-payments.md)（2026-12-08）。造幣は貨幣の量（`fmg-money-supply`、既定 "on"）で払われていて、製錬は賃加工なので、残るのは建築・葬式・冶金・軍・樽・獣脂・国の施設である。

## 6. 計測（2026-12-08）

world-2101・2103・2104・2113 の36か月で、変更前（654947db3）と後（adb083ce6）を比べた（[unpaid-payments-20261208](../analytics/unpaid-payments-20261208.md)）。計測が1枚だけ長くかかった world-2106 は world-2113 に替えた。

- 相乗りの主食の代金は1か月に830〜1,720払われ、相乗りの運び賃と同じくらいの額になった。
- 余りの船の代金は1か月に0〜53。2101 では市場の財布が小さく、できた船が造船所で待った（造船所×日で939）。
- 国の調達の運び賃は1か月0.4以下。国の船の材料と、国が調達した造船の材料を市場が買う支払いは0（国の造船所が艦隊の目標に届いて起工しない）。家畜の群れの運び賃も0（町の荷で車を使わずに歩く荷が出ない）。これらは、起きる地図での確認が残る。
