# 蹄鉄が必要な量に届かない理由（2026-12-20）

[horse-owners-20261220.md](horse-owners-20261220.md) §4 の1つ目。持ち主が蹄鉄・馬具を買うようにした後（H1・H2）、蹄鉄を作る量は必要な量の51〜69%に留まった。設計は [arms-stockpile.md](../plan/arms-stockpile.md) §9.10・§9.11。

## 1. 走らせ方

- [shoeTrace.mts](horseshoe-shortfall-20261220/shoeTrace.mts): [horseshoe-shortfall-a2-20261211](horseshoe-shortfall-a2-20261211/shoeTrace.mts) の写し。町の生産（`ProductionModule` の `runWorkerLoop`・`planGoodAction`・`executeManufacture`）を包み、最後の月に、町ごとに蹄鉄の下限、蹄鉄の計画の成否とその時の延べ棒・木炭の在庫と町の財布、作った試みを記録する。今回、鍛冶の行の4品（Tools・Arms・Harnesses・Horseshoes）の作った試みと人手も記録するようにした。
- [summarize.py](horseshoe-shortfall-20261220/summarize.py): 下限を理由ごとに足す（写し）。
- 地図 `measurement-maps-20261220-horses`（[horse-owners-20261220.md](horse-owners-20261220.md) §2）、後のコード（H1・H2）、平和、襲撃なし、平年の天気。25か月回し、25か月目を数えた。

## 2. 蹄鉄の下限はどこで止まったか（25か月目、lot/月）

| 項目 | 2101 | 2113 |
| --- | ---: | ---: |
| 下限（持ち主が買える量） | 234.1（386町） | 315.2（486町） |
| 作った | 105.9（45%） | 140.1（44%） |
| 計画が立たない: 延べ棒が無い | 56.8 | 86.5 |
| 計画は立つが、作らない・途中で止まる（そのほか） | 43.1 | 31.8 |
| 町に手の空いた働き手がいない | 20.9 | 45.4 |
| 作る途中で止まった: 町の財布が空 | 8.5 | 8.2 |
| 計画が立たない: 延べ棒はあるが木炭が無い | 4.6 | 4.4 |
| 作る途中で止まった: 棚が尽きた | 0.0 | 5.2 |

- 木炭は、12月11日（A2）の一番大きな理由だったが、今は小さい（案S2 の効き）。
- 「そのほか」の町（2101 で41町）は、計画は毎回立ち、延べ棒・木炭・財布もあるのに、蹄鉄を作る処理が呼ばれない。

## 3. 鍛冶の人手を馬具が先に取る

町の地元の段（`runWorkerLoop` の Phase 1a、urban-craft-staffing.md §6.2）は、品の一覧の順に、職の行ごとの人手の上限（町の見込みの職人 × `LOCAL_STAGE_CRAFT_CAP` 1.5）まで作る。鍛冶の行（`smithing`、occupationalCalibration.ts）は Tools・Arms・Harnesses・Horseshoes の4品で、品の一覧の順は Harnesses → Bronze → Tools → Horseshoes である。

2101 の25か月目に、鍛冶の4品が使った人手（労働点）:

| 品 | 人手 | 作った（lot） | 1 lot の手間（人月、`laborPointsPerLotAtDefaultRate` × 1,000） |
| --- | ---: | ---: | ---: |
| Harnesses | 1.12 | 22.2 | 54 |
| Tools | 1.35 | 183.0 | 2.5 |
| Arms | 0.34 | 5.5 | 67.5 |
| Horseshoes | 0.14 | 105.9 | 12.6 |

- 注（2026-12-20、[smith-labour-20261220.md](smith-labour-20261220.md) §2）: 表の「1 lot の手間」の Tools・Horseshoes の値は、使われていない行の値である。実際は設定 `smithIronLaborDaysPerKg`（0.325人日/kg）× 重さで、Tools 7.8人月、Horseshoes 1.56人月。
- 蹄鉄の計画は立ったのに1つも作らなかった町（31町）は、全て先に馬具を作っていた。馬具が鍛冶の人手の約38%を使い、後の蹄鉄に人手が残らない。
- 馬具は H1・H2 で年46 → 300 lot（2101）に増えた。1 lot（100組）に54人月（1組約11人日）で、1年に約1.6万人月を鍛冶の行に足した。
- 馬具（首当て・引き綱・鞍）は革の仕事で、中世には鞍・馬具職人（saddlers、harness-makers）が作り、金具は lorimers が作った。モデルには革の業種に鞍職人の行（`saddlery`、町1,000人に1〜5人）があるが、品が付いていない（`goodNames: []`）。

## 4. 延べ棒の無い市場

計画が立たない理由の2〜3割は、市場に延べ棒が無いことである。鉄のある市場から無い市場への延べ棒の届きにくさ（iron-supply.md の案I2・T22、[shipyard-nails-supply.md](../plan/shipyard-nails-supply.md) §5）と同じ課題で、今回は調べていない。

## 5. 全量の出力

`docs/analytics/raw/horseshoe-shortfall-20261220/`（Git 管理外）。

| ファイル | SHA-256 |
| --- | --- |
| shoe-trace-2101.json | eff63e2122d10b1c1d683755500368f69caa761d80736b0040fe5c48a30a3b84 |
| shoe-trace-2113.json | 072935c8f9ae16bf644b90481dfd08e39f485bbeb26d6b7779d92c6a37ba20ba |
| smith-trace-2101.json | 1989e1b0a20d55356f11dc978bbd4204246f8cdb0a358624ef4429992681235e |
