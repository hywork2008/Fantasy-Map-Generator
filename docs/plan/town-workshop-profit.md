# 町の工房の利益を町の家に配る (Town Workshop Profit) 設計

2026-11-22 設計（ユーザーの決定：工房の利益を家に配る）。[economy-calibration-standard.md](economy-calibration-standard.md) §4の4「工房の利益の行き先」。調べは [workshop-toll-20261122.md](../analytics/workshop-toll-20261122.md)。

## 状態

- 実装済み。平時の計測は [workshop-profit-20261122.md](../analytics/workshop-profit-20261122.md)（町の家に年約15.5万、町の金庫は積み上がらなくなった。町の食料の予算の不足と農村の家の減りは直らない）。
- craftCredit.ts の `recordCraftIncome`（production-generator.ts の工房の売りと親方の取り分、markets-generator.ts の委託の精算）と、`settleCraftCredit` の後の `payWorkshopProfit`。町ごとの記録は `CraftCreditLedger.incomeThisMonth`・`profitCarry`。

## 1. 問題

1. 町の工房の売上を通行税にした後（[workshop-toll-war-subsidy.md](workshop-toll-war-subsidy.md)）、町の金庫の側で工房の利益が出る（3年目、世界で約10.2万、委託の精算の約12%）。
2. 町の金庫は、工房の材料と賃金を払い、売れた品の代金（委託の精算と市場への売り）を受ける。町の家に入るのは賃金だけで、利益は町の金庫に残る。36か月目の町の金庫は約10.7万厚くなり、町の家は約2.4万、農村の家は約2.1万薄くなった。サービスは約9%減った。
3. 町の金庫のゆとりの額を超えた分は、年に一度 `GuildTreasury.settleAnnual` が市場の金庫（balanced で9割）と国の金庫（1割）に移す（3年目に約30.3万）。工房の利益は家には流れず、1年かけて市場と国に行く。
4. 1300年ごろの町の工房は親方の家の商売で、利益は親方の家に入った。モデルの町の金庫は、町の公の金庫と工房の運転の資金を兼ねている。

## 2. 決まり

1. 町ごとに、毎月の工房の入り（委託の精算で受けた額 `settleCraftConsignments`、市場への売りで受けた額 `sellInventoryToMarket`。どちらも通行税と組合の取り分の後）と払い（材料・賃金・容器の洗い。今の `recordCraftSpend`）を数える。組合の親方に払った工房の取り分（`settleWorkshopEarnings`）は払いに数える。
2. 入り − 払いを、町の工房の利益の積み（`profitCarry`）に足す。赤字の月は積みを減らし、後の月の黒字で埋める。
3. 毎月、町の工房の掛けの返し（`settleCraftCredit`）の後に、積みの `townWorkshopProfitShare`（既定1）を町の家の財布に払う。払うのは、町の金庫が工房の払いの2か月分（`CRAFT_CREDIT_REPAY_ABOVE_MONTHS`、掛けを返す前に持つ額と同じ）を超えて持つ分まで。払えなかった分は積みに残る。
4. 0は前の決まり（利益は町の金庫に残る）。
5. 町の市の手数料（農家と町の家が町で使うお金の取り分 `RURAL_TOWN_SPEND_DUES_SHARE` など）は工房の利益ではないので配らない。今どおり町の金庫に入り、年に一度の移しで市場と国に行く。

## 3. 見込み

- 町の家に年約10万が入る（3年目の工房の利益）。町の家の入りは今の工房の賃金（約15.2万）の約1.7倍になる。
- 年に一度の移しが約10万減り、市場の金庫に入る額が約9万、国の金庫に入る額が約1万減る。市場の現金は市場の間の取引の枠（[trade-buyer-credit.md](trade-buyer-credit.md)）と農家への払いに使うので、農家への借りが増えうる。
- 町の家のサービスと品の買いが戻り、町の食料の予算の不足が減りうる。

## 4. 計測

- 地図2103、36か月、平和、略奪なし、既定の設定。比べる先は [workshop-toll-20261122.md](../analytics/workshop-toll-20261122.md) の after-2103.json と after-bands-2103.json。
- 町の金庫・町の家・農村の家・市場の金庫と農家への借り、町の家の入りの中身、サービス、町の食料の予算の不足、金庫0の町、年に一度の移しの額、品の付加価値。

## 5. 未確定事項

1. 既定の1（利益を全て配る）の根拠。親方が工房に残して運転の資金にした割合。
2. 赤字の積みに下限を置くか（赤字が続いた町の工房は、後の黒字を長く配らない）。
3. 町の家の財布は町の全ての家のものとして扱う。親方と職人の家の分け方は扱わない。
