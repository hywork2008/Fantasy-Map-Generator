# 案S2（町の炭焼きを地元の段で先に）の確かめ（2026-12-11）

- 設計: [arms-stockpile.md](../plan/arms-stockpile.md) §9.6・§9.7
- 木: 変える前は 75c2b2894（A2 と同じ、[horseshoe-shortfall-a2-20261211.md](horseshoe-shortfall-a2-20261211.md)）。変えた後は §9.6 の実装
- 地図: SV3 の 2104・2101。`FMG_CONFLICT_AUTONOMY=peace`、襲撃オフ、平年の天気。3か月回し、3か月目を数えた
- 観測:
    - A2 の [shoeTrace.mts](horseshoe-shortfall-a2-20261211/shoeTrace.mts)・[charcoalFlow.mts](horseshoe-shortfall-a2-20261211/charcoalFlow.mts)・[summarize.py](horseshoe-shortfall-a2-20261211/summarize.py) を変えた後の木で回した（[shoe-trace-2104.json](horseshoe-charcoal-s2-20261211/shoe-trace-2104.json)・[shoe-trace-2101.json](horseshoe-charcoal-s2-20261211/shoe-trace-2101.json)・[charcoal-flow-2104.json](horseshoe-charcoal-s2-20261211/charcoal-flow-2104.json)・[charcoal-flow-2101.json](horseshoe-charcoal-s2-20261211/charcoal-flow-2101.json)）。変える前は A2 の出力
    - [forgeFlow.mts](horseshoe-charcoal-s2-20261211/forgeFlow.mts): 鍛冶の品・Iron Ingot・Charcoal・Wood の世界の出入り（流れの分類ごと）と月の終わりの在庫。変える前（`forge-flow-before-*.json`）と後（`forge-flow-*.json`）を回した

注意: 町が自分で焼いた炭を同じ町の鍛冶が使う分は、町の棚（`state.inventory`）から出るので、流れ（`recordGoodFlow`）に残らない。町が作った Charcoal（`burgCraft`）は市場に売った分だけで、鍛冶の材料の Charcoal（`recipeInput`）は市場から買った分だけである。変えた後は町の鍛冶の炭の大部分が棚から出るので、Charcoal の材料の流れは比べられない。作った量は鍛冶の品の `burgCraft` で比べた。

## 1. 蹄鉄の下限はどこで止まったか（lot/月）

| 項目 | 2104 前 | 2104 後 | 2101 前 | 2101 後 |
| --- | ---: | ---: | ---: | ---: |
| 下限（国の予算で買える量） | 211.6 | 225.6 | 120.2 | 126.1 |
| 作った | 50.5 | 94.4 | 40.6 | 75.3 |
| 計画が立たない: 延べ棒はあるが Charcoal が無い | 65.3 | 2.3 | 42.7 | 0.0 |
| 計画が立たない: 延べ棒が無い | 59.5 | 85.9 | 16.0 | 30.9 |
| 作る途中で止まった: 町の財布が空 | 20.8 | 32.0 | 18.5 | 19.4 |
| 作る途中で止まった: 棚の延べ棒か Charcoal が尽きた | 8.0 | 0.6 | 2.4 | 0.5 |
| 町に手の空いた働き手がいない・ほか | 7.4 | 10.3 | 0.0 | 0.1 |

- Charcoal の無い町はほぼ無くなった。蹄鉄は約1.9倍になり、下限の42%（2104）・60%（2101）を作った。
- 残りの大きな理由は延べ棒の無さで、次に町の財布。Charcoal が揃って計画が先に進み、延べ棒と財布で止まる分が増えた。

## 2. 鍛冶の品と延べ棒（世界、3か月目、月）

| 項目 | 2104 前 | 2104 後 | 2101 前 | 2101 後 |
| --- | ---: | ---: | ---: | ---: |
| 作った Tools（組） | 42.8 | 61.9 | 47.5 | 69.4 |
| 作った Horseshoes（lot） | 50.5 | 94.4 | 40.6 | 75.3 |
| 作った Nails | 21.7 | 62.4 | 106.5 | 177.6 |
| 作った Cauldrons | 53.3 | 86.1 | 48.6 | 96.1 |
| 作った Arms | 4.6 | 3.5 | 7.8 | 8.0 |
| 作った Harnesses | 6.1 | 7.7 | 2.5 | 1.5 |
| 鍛冶の品に使った Iron Ingot | 36.0 | 57.6 | 49.7 | 75.4 |
| 月の終わりの Iron Ingot の在庫 | 81.2 | 45.8 | 169.0 | 138.6 |
| Iron Ingot の輸出（`exportDeparture`） | 40.5 | 33.5 | 19.2 | 29.8 |

- 炭で止まっていたのは蹄鉄だけではなかった。Tools は約1.45倍、Nails は1.7〜2.9倍、Cauldrons は1.6〜2.0倍になった。
- 鍛冶の品に使う延べ棒は約1.5倍になり、在庫は減った。延べ棒の残る市場の延べ棒が使われるようになった。

## 3. Charcoal（3か月目）

| 項目 | 2104 前 | 2104 後 | 2101 前 | 2101 後 |
| --- | ---: | ---: | ---: | ---: |
| 町の炭焼きの下限（袋/月） | 545.8 | 592.6 | 365.8 | 393.6 |
| 町が市場に売った Charcoal（`burgCraft`） | 44.5 | 383.6 | 43.9 | 208.7 |
| 製錬所が焼いた（`smelterSupply`）/ 製錬に使った | 108.1 / 95.1 | 40.5 / 95.1 | 90.6 / 96.9 | 60.5 / 96.9 |
| 炭に使った Wood | 1.9 | 18.2 | 2.6 | 12.6 |
| 月の終わりの在庫の合計 | 87.8 | 952.2 | 12.1 | 539.6 |

- 下限は減らなかった（約8% 増えた）。下限の大部分は Tools の町の下限（`townToolsKgPerPerson`）の炭で、Tools は延べ棒で止まって下限の一部しか作られない。蹄鉄・Nails・Cauldrons の炭が、今までの決まった分（0.0032 袋/人・年）より多かった。
- 使われない炭が市場に積もる（3か月で約950袋、2104）。在庫が下限の3か月分（`calibratedReserveFactor`）になると止まるので、上限は2104 で約1,800袋。Wood は月約18しか使わず、市場の Wood（約14万）から見ると小さい。
- 製錬所は自分で焼く炭を減らし、市場の炭を使った（2104 で108 → 41袋）。
