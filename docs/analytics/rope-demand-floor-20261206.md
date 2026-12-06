# 綱の作る下限（R2 の計測）

日付: 2026-12-06

- 設計書: [rope-demand-floor.md](../plan/rope-demand-floor.md)（案A、§5 の R2）
- 基準: e2bebd4a7（森のタール窯と筏の見直しの後）。変更後: e2bebd4a7 に案Aを足したもの（作業ツリー、未コミット）
- 手順: [run.sh](rope-demand-floor-20261206/run.sh)

## 1. 変えたこと（案A）

`craftDemandCalibration.ts` の校正の行（`GOOD_DEMAND_CALIBRATION`）:

| 行 | 前 | 後 |
| --- | --- | --- |
| 綱（`Ropes`） | `householdPerCapita` + `strategicOrder`、1人年0.002巻（`annualLotsPerPerson`）、基準の町で月1.5ロット | `strategicOrder` だけ、基準の町で月0.05ロット（`fixtureLotsPerMonth`） |
| タール（`Tar`） | 1人年0.002 × 0.6（`annualLotsPerPerson`）、基準の町で月0.9ロット | 基準の町で月0.03ロット（0.05 × 0.6） |

## 2. 条件

- world: `FMG_SETTINGS='{"harvestVariability":0}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off`、36か月、`basket.mts`。森のタール窯（`forestTarKilns`、既定 `"on"`）は既定のまま。
- 地図: world-2101・2103・2104（[town-demand-coverage.md](../plan/town-demand-coverage.md) §5 と同じ）。基準はそれぞれ e2bebd4a7 の kilns-*（[forest-tar-kilns-20261206.md](forest-tar-kilns-20261206.md)）。
- world-2102（陸のセル5,187・町1,032）は、ほかの倍近い時間がかかるので外した。代わりに world-2106 を新しく作った（`npm run fmg:small -- … --scope world --start-seed 2105 --tries 12 --max-burgs 700`、storage-warm.json、e2bebd4a7 で生成）。陸のセル（`packLand`）3,343、町683、国22。seed 2105 は町736で外れた。2106 は基準も回した（base-2106）。
- 2106 の36か月は約30分かかった（2101 は約15分、2103・2104 は約20分）。陸と町の数の割には重い。
- golden: `tests/fixtures/sim-golden.fmg` の12か月の流れ（`flows.mts`）と造船所の監査（`scripts/auditShipyardHullOrders.mts`、730日）。基準と変更後。

## 3. 結果

### 3.1 綱（world）

[balance.txt](rope-demand-floor-20261206/balance.txt) より。供給は作った量と採った量の和、在庫は全市場の月末の和。

| 地図 | 1年目 供給 / 使う量 | 3年目 供給 / 使う量 | 36か月目の在庫 |
| --- | --- | --- | ---: |
| 2101 基準 → 後 | 454 / 18 → 159 / 18 | 36 / 23 → 0 / 23 | 466 → 94 |
| 2103 基準 → 後 | 518 / 46 → 224 / 45 | 37 / 41 → 18 / 39 | 479 → 138 |
| 2104 基準 → 後 | 758 / 212 → 331 / 202 | 133 / 126 → 106 / 113 | 580 → 94 |
| 2106 基準 → 後 | 767 / 163 → 149 / 87 | 149 / 151 → 90 / 89 | 632 → 81 |

- 36か月目の在庫は、3年目に使う量の4〜20年分から、0.8〜4年分になった。2101・2103 は在庫がまだ減り続けている。
- 2101 の1年目の供給159巻は、月ごとの記録（`tarFlows` の `+burgCraft:Ropes`）には現れない。基準の454巻にも同じ分が入っている。計測が始まる前の作る量らしい。調べていない。

### 3.2 タール（world）

| 地図 | 1年目 供給 / 使う量 | 36か月目の在庫 | 農家の窯の売り上げ（3年目） |
| --- | --- | ---: | ---: |
| 2101 | 311 / 183 → 15 / 8 | 125 → 10 | 45 → 38 |
| 2103 | 299 / 178 → 14 / 6 | 148 → 11 | 27 → 25 |
| 2104 | 396 / 256 → 21 / 8 | 157 → 10 | 56 → 56 |
| 2106 | 579 / 383 → 156 / 50 | 232 → 75 | 42 → 0 |

- 1年目に窯が焼く量は、売れない綱の材料の分だけ減った。
- 2106 は1年目の在庫が窯の目標を超え、3年目には窯が焼いていない（`+forestTar:Tar` 0）。農家の売り上げも0。
- 造船の使う量（3年目の `-shipbuilding:Ropes`・`-shipbuilding:Tar`）は、4枚とも基準と同じ。

### 3.3 筏の綱（world、3年目）

[compare.md](rope-demand-floor-20261206/compare.md) の `-marketInvestment:Ropes`（筏の材料）と `+vesselSalvage:Ropes`（川下での回収）:

| 地図 | 筏の綱 | 回収 |
| --- | ---: | ---: |
| 2101 | 0.6 → 0.4 | 0.5 → 0.3 |
| 2103 | 25.0 → 21.6 | 19.8 → 18.1 |
| 2104 | 110.8 → 97.2 | 89.0 → 79.2 |
| 2106 | 135.6 → 72.8 | 108.8 → 57.8 |

綱の在庫の無い市場で、藤蔓で縛る筏が増えた（設計書 §4 の3）。2106 では筏の綱が半分になった。筏の数そのものは数えていない。

### 3.4 golden

[flows.md](rope-demand-floor-20261206/flows.md)（12か月）:

| 流れ | 基準 | 後 |
| --- | ---: | ---: |
| 町が作った綱 | 103.0 | 5.1 |
| 筏の綱 | 24.4 | 15.0 |
| 造船の綱 | 2.0 | 2.0 |
| 窯のタール | 86.0 | 3.7 |
| 綱の材料のタール | 61.3 | 2.3 |
| 全市場のタールの在庫（10か月目） | 24.0 | 1.5 |

造船所の監査（730日、`shipyard-base.json`・`shipyard-after.json`）:

- 材料の待ち（`waitDays`・`missingMaterialDays`）は、両方とも0。材料の要求（`materialRequests`）は、両方とも国21件・市場14件がすべて満たされた。
- 造船所の市場（3）の在庫は、2年目の末で綱 40.1 → 0.6、タール 8.2 → 0.9。造船の注文の分だけが届き、余りが無い。
- 小口の出荷の試み（`attempts`）は 6 → 28 件に増え、すべて川船の最小の荷（`belowRiverCargoMinimum`）で止まった。届いた出荷は 1 → 0 件（基準の1件は帆）。
- 完成した船体は両方とも0（基準も2年で完成しない。[forest-tar-kilns-20261206.md](forest-tar-kilns-20261206.md) と同じ）。

### 3.5 ほかの品と全体

[rows.txt](rope-demand-floor-20261206/rows.txt): GDP・通貨の量・人口・主食の値段は、4枚とも基準との差が1%以内。ワインの行は 2101 で 1.08 → 1.50 と動いた（ほかの3枚は 0.1 以内）。綱職人の空いた手間がほかの品に回った影響かもしれないが、調べていない。

## 4. まとめ

- 売れない綱の積み上がりは止まった。36か月目の在庫は 81〜138 巻で、基準の1/4〜1/8。
- 窯が売れない綱のために焼くタールも無くなった。1年目の窯の量は基準の1/4〜1/20。
- 造船の使う量と材料の待ちは変わらない。golden の造船所の在庫は注文の分だけになった。
- 筏は綱の無い市場で藤蔓を使う。2106 で筏の綱が半分になった。
- 綱職人の空いた手間は、この計測では数えていない。

## 5. 出力（Git の管理外）

`docs/analytics/raw/rope-demand-floor-20261206/`。基準の kilns-* は `docs/analytics/raw/forest-tar-kilns-20261206/`（e2bebd4a7 で2026-12-06に回したもの。条件は §2 と同じ）。

| ファイル | SHA-256（先頭16桁） |
| --- | --- |
| ../forest-tar-kilns-20261206/kilns-2101.json | 7fd1fb3341e5f122 |
| ../forest-tar-kilns-20261206/kilns-2103.json | c8ebc8daa3be13b6 |
| ../forest-tar-kilns-20261206/kilns-2104.json | 6b53770bfa3dc538 |
| after-2101.json | 6267d15de99c99f0 |
| after-2103.json | 3348b7ef7914d574 |
| after-2104.json | 338aada10387b44a |
| after-2106.json | 2c8685f02e47919e |
| base-2106.json | ba1ca80f33109366 |
| maps/world-2106.fmg | c986d27a9daf0f6c |
