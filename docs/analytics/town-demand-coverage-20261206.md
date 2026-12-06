# 町の区分購入を校正済みの被覆にそろえた計測（2026-12-06）

設計: [town-demand-coverage.md](../plan/town-demand-coverage.md)。手順: [run.sh](town-demand-coverage-20261206/run.sh)。

- 変更の前: b02a40003
- 変更の後: 同じコミットに `production-generator.ts` の変更1〜3（設計 §3）を加えたもの

## 1. 条件

- 地図: world-2101〜2104（`docs/analytics/raw/normal-weather-20261128/maps/`）
- 期間: 36か月
- スクリプト: `docs/analytics/livestock-values-20261120/basket.mts`
- 設定: `FMG_SETTINGS='{"harvestVariability":0}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off`

golden の地図（`tests/fixtures/sim-golden.fmg`、大航海時代）では、造船所の監査（`scripts/auditShipyardHullOrders.mts`、730日）を回した。

## 2. 校正の行

全行は [rows.txt](town-demand-coverage-20261206/rows.txt) にある。GDP、お金、主食の値段、家畜の値段は変わらない（差は0.01〜0.05）。動いた行は次の通り。

| 行 | 2101 | 2102 | 2103 | 2104 |
| --- | --- | --- | --- | --- |
| Fodder | 0.53 → 0.43 | 0.94 → 0.89 | 1.28 → 1.13 | 1.14 → 1.07 |
| Wine | 1.50 → 1.28 | 1.52 → 1.59 | 1.32 → 1.38 | 1.50 → 1.55 |
| Boots | 1.37 → 1.46 | 1.33 → 1.29 | 1.59 → 1.54 | 1.56 → 1.45 |
| Wool Garments | 2.04 → 2.00 | 1.94 → 1.90 | 1.94 → 1.76 | 2.29 → 2.20 |

Fodder は4枚とも下がり、ほかの行は地図によって上下が逆になる。

## 3. 品ごとの流れ（3年目）

全ての品と地図は [compare.md](town-demand-coverage-20261206/compare.md) にある。

各列の意味:

- 作る量: 町の工房の量（月30と36の、それぞれの前の6か月分の合計）
- 町の購入: 町が買った量（`sinks` の `burgDemand:<品>`、12か月の合計）
- 造船: 造船所が使った量（`shipbuilding:<品>`）

| 品 | 2101 | 2102 | 2103 | 2104 |
| --- | --- | --- | --- | --- |
| Sails 作る量 | 33.8 → 27.6 | 117.1 → 20.8 | 104.6 → 11.7 | 129.6 → 13.9 |
| Sails 町の購入 | 0 → 0 | 51 → 0 | 57 → 0 | 100 → 0 |
| Sails 造船 | 23 → 18 | 17 → 13 | 12 → 13 | 13 → 14 |
| Tar 町の購入 | 595 → 1464 | 1443 → 2723 | 1023 → 1581 | 963 → 1511 |
| Tar 値段/値打ち | 0.34 → 0.87 | 0.70 → 0.94 | 0.90 → 1.05 | 0.91 → 1.06 |
| Arms 町の購入 | 217 → 0 | 293 → 0 | 135 → 0 | 152 → 0 |
| Arms 値段/値打ち | 0.70 → 0.46 | 1.03 → 0.66 | 1.08 → 0.70 | 1.11 → 0.67 |
| Harnesses 町の購入 | 99 → 0 | 185 → 0 | 111 → 0 | 124 → 0 |
| Wood 町の購入 | 625 → 605 | 883 → 1081 | 534 → 625 | 341 → 599 |
| Arrows 町の購入 | 737 → 700 | 964 → 1076 | 516 → 650 | 530 → 680 |

- **Sails**: 町の購入は0になった。作る量は造船の使う量に近づいた（2102〜2104 で約1/6〜1/9）。造船所が使う量は、2101 の 23 → 18 のほかはほぼ変わらない。
- **Tar**: 町の購入は1.5〜2.5倍になった。値段は値打ちの0.34〜0.91倍から0.87〜1.06倍へ上がった。目標量の縮め（変更2）と1人あたりの上限（変更3）を入れても、utilities 区分の残りの品として買われる量は増える（設計 §4・§7 の1）。
- **Arms・Harnesses**: 町の購入は0になり、値段は値打ちの約0.5〜0.7倍に下がった。軍の台帳が正本になった結果である（[craft-demand-calibration.md](../plan/craft-demand-calibration.md) §5）。
- **Arrows**: 町の購入は残る。被覆は hunting 区分への校正の割り当て（`residualCategory`）で、military の被覆は外れた。
- Boots・Leather Goods・Barrels・Tools・Ceramics・Ropes・Linen・Cloth: 作る量の差は数%から1割台で、方向は地図によって違う。

## 4. golden の造船所（730日）

| | H3（[shipyard-hull-orders-20261206.md](shipyard-hull-orders-20261206.md)） | 変更の後 |
| --- | --- | --- |
| 材料の無かった日の数 | state:Sails 90、state:Tar 183、market:Sails 30、market:Tar 700 | state:Tar 366、market:Tar 761 |
| 国の造船所の進み（`progressAtEnd`） | 3.5 | 3 |
| 市場3の帆 | 0から始まり、最大1.67 | 1.92から始まり、1.3〜1.9を保つ |

出力は [shipyard-after.json](town-demand-coverage-20261206/shipyard-after.json)。

帆の不足は無くなり、造船所を止めているのは Tar だけになった。変更1だけの時は、町が Tar を買い尽くし、state:Tar の無かった日の数が1644日、進みが0.5だった（設計 §4）。

## 5. 全量の出力

`docs/analytics/raw/town-demand-coverage-20261206/`（Git の管理外）に置いた。

| ファイル | バイト | SHA-256 |
| --- | ---: | --- |
| base-2101.json | 1759021 | f3fdc875b53210d14abde300c0998153d56c587aefca59ecf2e5251ce83272cb |
| base-2102.json | 2468069 | bcb8db0051fc761cb004e02ca6ee01ae0ebc2fe784bd94feca72722dc0adb61b |
| base-2103.json | 1982469 | b5a925253591e726ef21c9e89b8d2807df498168f49bb7ad4cd0bdf0c9d53f38 |
| base-2104.json | 2080679 | 087d81d8e29be7dc14a1688b728b1fa08ea2a6661c0d92dc89c1bd62a6c58a86 |
| after-2101.json | 1754617 | e1474e1f58b32e9bf247fdd23d2392b85dd1633f12acb21bac840d0a66927bc2 |
| after-2102.json | 2468982 | ae6e16064a5bb35cfeb067f3128cef26dfe58f188db07491bc6d0420101cf8b1 |
| after-2103.json | 1978434 | 5c6e2a069c9fc0d294987050e37c87eea9e86325b1babb827bd896944727df0f |
| after-2104.json | 2067990 | 20d15989fea66db56e64ee10f9d1ec4e1fcaffb782303c29164e818f8221574d |
