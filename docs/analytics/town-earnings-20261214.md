# 空になる町の稼ぎ（2026-12-14）

[town-purse-intra-month.md](../plan/town-purse-intra-month.md) §5 P3 で、生産の後に町の金庫（`burg.treasury`）が空になって目標を残す中くらいの町が、なぜ売りの入りより大きく払うのかを調べた（I45）。

## 1. 走らせ方

- コード: 町の剰余の移しを毎月にした後（`townSurplusSweep` monthly が既定）。足したのは、計算を変えない観測だけである。
  - `setCraftMoneyObserver()`（craftMoneyObserver.ts）: 町の工房の品ごとの、作った量と払い（材料 `craft.ingredients`・賃金 `craft.wages`・空き樽の手入れ `craft.reuse`）、市場への現金の売り（市場の通行料とギルドの取り分 `guild.profitShare` を除いた入り）、委託した量、市場が払った委託の代金（`craft.consignmentSettle`）。
  - `setSettlementStepObserver()`（settlementSteps.ts）: 月の精算の手順ごとの後に呼ぶ。
- 地図・設定: [town-purse-20261214.md](town-purse-20261214.md) §1 と同じ4枚（world-2101・2103・2104・2113）、同じ設定、36か月。
- 観測:
  - [craftMoneyProbe.mts](town-earnings-20261214/craftMoneyProbe.mts): 町ごと・月ごと・品ごとの上の値、生産の始めと後の金庫、作り残した目標、月末の金庫と快適な水準、委託で売れ残っている品。毎月の市場の全体のエールの飲まれた量と満たされない需要（Beer の帳簿の `householdConsumption`・`unmetDemand`）、町の人の数。
  - [beerTraceProbe.mts](town-earnings-20261214/beerTraceProbe.mts): 委託の Beer を月の精算の手順ごとに追う（2101、7か月）。
- 実行: `bash docs/analytics/town-earnings-20261214/run.sh <raw> <接頭辞> '<設定>' 36 2101 2103 2104 2113`。
  - te: エールの列を足す前。tf と同じ値である。
  - tf: 既定（家計が市場から取る品の代金 `householdGoodsPayment` free）。
  - tp: 設定に `"householdGoodsPayment":"pay"` を足したもの。
  - tf と tp は8本を同時に走らせ、693〜1,815秒かかった。
- 集計: `python3 docs/analytics/town-earnings-20261214/analyze.py <raw> tf 2101 2103 2104 2113` → [summary-tf.json](town-earnings-20261214/summary-tf.json)、tp → [summary-tp.json](town-earnings-20261214/summary-tp.json)。
- 用語:
  - 「空になる」「目標を残す」は I42 と同じ。
  - 「続けて空になる町」は、その年の月の75%以上で空になった町を指す。
  - 「ほかの出入り」は、年の金庫の増減から、職人の品の入りと払いの差を引いたもの。

## 2. 続けて空になる町の稼ぎ（tf、3年目）

| 地図 | 町 | 職人の品の払い / 入り | 職人の品の入り − 払い | ほかの出入り | 払いのうち Beer | Beer の1樽の払い（材料・賃金・樽の手入れ） | Beer の現金の売りの入り（1樽、ギルドの取り分 0.50〜0.74 を除く） | Beer のうち現金で売れた / 委託した / 委託で代金が払われた |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2101 | 87 | 33,934 / 25,219 | −8,714 | +8,640 | 77% | 1.04・0.03・0.06 | 2.32 | 10% / 90% / 0.0% |
| 2103 | 175 | 71,636 / 62,144 | −9,492 | +9,791 | 68% | 1.04・0.03・0.05 | 1.94 | 15% / 85% / 0.0% |
| 2104 | 150 | 71,959 / 51,817 | −20,142 | +19,260 | 79% | 1.04・0.04・0.06 | 1.98 | 15% / 86% / 0.1% |
| 2113 | 115 | 53,770 / 44,977 | −8,793 | +9,310 | 68% | 1.03・0.03・0.05 | 1.85 | 14% / 86% / 0.2% |

- Beer は、現金で売れれば1樽あたり払いの約2倍の入りがある。しかし、作った量の85〜90%は委託になり、その代金はほとんど払われない。Beer の入りは払いの20〜26%しかない。
- ほかの品（Boots・Leather Goods）は、入りが払いの1.0〜2.3倍ある。続けて空になる町の職人の品の赤字は、Beer の分だけで説明できる（2101 で、Beer の払い約2.6万に対して入り約0.5万）。
- ほかの町も Beer では損をしている（入りは払いの8〜16%）。Boots などで稼ぐので、職人の品の全体では入りが払いの1.4〜1.5倍ある。Beer の払いの割合が大きい中くらいの町が、続けて空になる。

## 3. 委託の Beer の行き先

[beerTraceProbe.mts](town-earnings-20261214/beerTraceProbe.mts) で、2101 の1〜7か月目を追った。

- 町の生産（`burgLoop`）の後、委託の Beer が残る（1か月目 10,735 樽、市場の Beer の在庫は 18,036 樽）。
- 家計の食べ物の手順（`settleFoodProcessingHouseholds`）の後、市場の Beer の在庫と委託の残りは毎月 0 になる。市場の `craft` の claim は立たず、町への払いも無い。
- 既定の `householdGoodsPayment` free では、家計は代金を払わずに在庫から取る（`drawHouseholdDemand`、foodProcessingLedger.ts）。取った量は委託から先に外し（`releaseConsignedUnpaid()`、craftConsignment.ts）、町には払わない（[market-goods-settlement.md](../plan/market-goods-settlement.md) §2.2、2026-11-06 の決定）。
- 町は、市場の現金で売れなかった Beer の分、穀物の代金と賃金を払ったまま何も受け取らない。

## 4. 家計が品の代金を払う形（tp、3年目）

| 地図 | 空になって目標を残した町・月（free → pay） | 作り残した目標 | 続けて空になる町 | 飲まれたエール ÷ 需要 | 町の人の数（36か月目） |
| --- | --- | --- | --- | --- | --- |
| 2101 | 1,288 → 204（−84%） | 264,263 → 94,471（−64%） | 87 → 4 | 79% → 37% | 928.3 → 935.8（+0.8%） |
| 2103 | 2,553 → 576（−77%） | 493,762 → 250,610（−49%） | 175 → 21 | 84% → 26% | 1,292.5 → 1,307.1（+1.1%） |
| 2104 | 2,154 → 496（−77%） | 437,909 → 183,074（−58%） | 150 → 20 | 79% → 31% | 1,339.6 → 1,346.5（+0.5%） |
| 2113 | 1,832 → 272（−85%） | 385,343 → 223,996（−42%） | 115 → 5 | 82% → 33% | 1,188.6 → 1,197.8（+0.8%） |

- `pay` では、空になる町・月が77〜85%減り、作り残した目標も42〜64%減った。続けて空になる町はほとんど無くなる。続けて空になる町の Beer の入りは、払いの0.93〜1.31倍になった（2〜3年目）。
- 代わりに、飲まれたエールは需要の79〜84%から26〜37%に減った。町の家計が市場の値段でエールを買い切れないことは、[market-goods-settlement.md](../plan/market-goods-settlement.md) §3.1（11〜21%）、[ale-cask-repricing.md](../plan/ale-cask-repricing.md) §4.1 と同じである。
- 町の人の数は0.5〜1.1%多い。
- 鍛冶の Tools の作り残しは、このプローブでは数えていない（作り残した目標の全部の品の合計だけ）。

## 5. 全量出力

docs/analytics/raw/town-earnings-20261214/（Git 管理外）。

| ファイル | SHA-256 |
| --- | --- |
| te-2101.jsonl | 30c1857bb5a10141f2b8312c9be23c452ef2f6c93cd362515d80c1f3f9ccce0f |
| te-2103.jsonl | 0972a2ab8af2d9b379421ef1f0e0c0ca28c23ab67adbd3929d9a6eeb02d0a577 |
| te-2104.jsonl | 6fec13b45e21f309defea60f380af73790dc61fdb78509f1ad275b1e23467932 |
| te-2113.jsonl | 3b8da5fa438c709481b972df1c992195af3bf447525d73572c71cb3deef42ec1 |
| tf-2101.jsonl | af97923d52c0ec3031decf2d4700308c160e447a15bc8a4a03507be2823bed66 |
| tf-2103.jsonl | 3ce6156ee6777b2536ea2855b447fa15ebb685571d700d90abfb492c8be90ab2 |
| tf-2104.jsonl | b3e844438e9548c382c8518a1d2bec0f86ebeed2f4bd5b7680e94d22de321427 |
| tf-2113.jsonl | cfaf97c49f51d648e11df6b300b26c8299af25aa9f09a63863aade1ed54a42e1 |
| tp-2101.jsonl | 424c26ecf60d013eda3630dd4981d089af52f13fd91f2a41e578c88a8466030d |
| tp-2103.jsonl | 8de8972d75a8b1f39e1f03d0919c5571954fb2d62f207df20f985b7f37839f10 |
| tp-2104.jsonl | dd40d3f285d117e03e1031c5960c2d4bed040fe3ff2a356644ebaefb5092a140 |
| tp-2113.jsonl | 8ea2a662bfc9eaa2d8ccd848e176202b3ae122aa12cad0cb48c83ba490c4b6f6 |
