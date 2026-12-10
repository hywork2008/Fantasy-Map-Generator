# 蹄鉄が国の予算で買える量に届かない理由の調べ（A2、2026-12-11）

- 設計: [arms-stockpile.md](../plan/arms-stockpile.md) §9.5（§9.4 の残った課題の1つ目）
- 木: 案Q の後（I11、[arms-stockpile-i11-20261211.md](arms-stockpile-i11-20261211.md)）
- 地図: SV3 の 2104・2101。`FMG_CONFLICT_AUTONOMY=peace`、襲撃オフ、平年の天気。3か月回し、3か月目を数えた
- 観測:
    - [shoeTrace.mts](horseshoe-shortfall-a2-20261211/shoeTrace.mts): 町の生産（`ProductionModule` の `runWorkerLoop`・`planGoodAction`・`executeManufacture`）を包み、町ごとに蹄鉄の下限（`remainingCalibratedLots`）、蹄鉄の計画の成否と止まった理由、その時の市場の Iron Ingot・Charcoal の在庫と町の財布、作る試みごとの人手の枠・作れた量を記録する（[shoe-trace-2104.json](horseshoe-shortfall-a2-20261211/shoe-trace-2104.json)・[shoe-trace-2101.json](horseshoe-shortfall-a2-20261211/shoe-trace-2101.json)）
    - [summarize.py](horseshoe-shortfall-a2-20261211/summarize.py): 上を理由ごとに足す
    - [charcoalFlow.mts](horseshoe-shortfall-a2-20261211/charcoalFlow.mts): 市場ごとの Charcoal の出入り（作った・製錬所・作り方の材料ごと）、町の炭焼きの下限、月の終わりの在庫（[charcoal-flow-2104.json](horseshoe-shortfall-a2-20261211/charcoal-flow-2104.json)・[charcoal-flow-2101.json](horseshoe-shortfall-a2-20261211/charcoal-flow-2101.json)）
    - [goodDiag.mts](horseshoe-shortfall-a2-20261211/goodDiag.mts): A1 の smithDiag.mts の見る品を `WATCH` で変えられるようにしたもの。Charcoal と Wood の生産の診断（[charcoal-diag-2104.json](horseshoe-shortfall-a2-20261211/charcoal-diag-2104.json)）

## 1. 蹄鉄の下限はどこで止まったか（lot/月）

町の最初の蹄鉄の計画で分けた。計画が立った町は、作った量と、足りない分の理由に分けた。

| 項目 | 2104 | 2101 |
| --- | ---: | ---: |
| 下限（国の予算で買える量） | 211.6（654町） | 120.2（378町） |
| 作った | 50.5 | 40.6 |
| 計画が立たない: 延べ棒はあるが Charcoal が無い | 65.3 | 42.7 |
| 計画が立たない: 延べ棒が無い | 59.5 | 16.0 |
| 作る途中で止まった: 町の財布が空 | 20.8 | 18.5 |
| 作る途中で止まった: 棚の延べ棒か Charcoal が尽きた | 8.0 | 2.4 |
| 町に手の空いた働き手がいない・ほか | 7.4 | 0.0 |

- 蹄鉄1 lot の作り方は Iron Ingot 0.1・Charcoal 0.2。2104 で延べ棒の残る市場（I11 §2 の「下限の約1/3」）は、多くが Charcoal の無い市場だった（例: 市場15 は延べ棒24、Charcoal 0。市場18 は延べ棒9、Charcoal 0）。
- 計画の診断の `materials+labor` は、材料が棚に無く、材料を作る準備の段も人手で立たないことを示す。準備の段の人手は較正の無い見積もり（`minWorkersByGood`、Charcoal は1袋2.5点）で数え、計画は品の lot をそのまま人手の点に数える（`laborFor`）。町の鍛冶の枠は町ごとに0.005点ほどで、準備の段は立たない。
- 町の財布: 町の鍛冶は延べ棒と炭を町の財布（`burg.treasury`）で買う。国は出来た蹄鉄を市場から買う。財布が0の町は作れない。

## 2. Charcoal（3か月目）

| 項目 | 2104 | 2101 |
| --- | ---: | ---: |
| 町の炭焼きの下限（袋/月） | 545.8 | 365.8 |
| 町が作った | 44.5 | 43.9 |
| 外から届いた | 16.9 | 13.8 |
| 製錬所が焼いた / 製錬に使った | 108.1 / 95.1 | 90.6 / 96.9 |
| 鍛冶の材料: Tools / Cauldrons / Horseshoes / Nails / Arms / Bronze | 42.1 / 8.9 / 8.5 / 2.2 / 3.5 / 2.1 | 45.9 / 9.3 / 7.5 / 6.7 / 1.8 / 0.7 |
| 月の終わりの在庫の合計 | 87.9 | 12.2 |

- 町の炭焼きは下限の約1/12しか作らない。Charcoal は職の行（`getOccupationalRowForGood`）を持たないので、町の地元の段（urban-craft-staffing.md §6.2）では作られない。利益の順位の段と、国の鍛冶の注文の材料の時だけ作られる。2104 の計画の診断は、Charcoal が「順位」で負けた681、計画が通った37、材料と人手10。
- Wood は市場に約14万あり、炭を焼く材料は足りている。
- 作られた Charcoal は、町の地元の段で品の一覧の先にある Tools が先に使う（月42〜46袋）。蹄鉄の作る順の町では、棚に Charcoal が残らない。
- 町の炭焼きの下限（Tools の下限 ＋ 0.0032 袋/人・年）は、使った量（鍛冶の材料の合計 月約70袋）の約8倍あり、蹄鉄・Nails・Cauldrons の炭は数えていない。

## 3. 答え

蹄鉄が予算で買える量の約1/4しか作られない理由は、多い順に次のとおり。

1. 延べ棒の残る市場でも、Charcoal が無い（2104 で下限の31%、2101 で36%）。町の炭焼きの下限を作る段が無く、Charcoal は利益の順位で負けて作られない。
2. 延べ棒が届かない（2104 で28%、2101 で13%）。延べ棒の量と運びの課題（iron-supply.md の案I2・T22）。
3. 町の鍛冶の財布が空（10〜15%）。
