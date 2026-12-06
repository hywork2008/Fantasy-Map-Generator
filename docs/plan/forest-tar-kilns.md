# 森のタール窯

日付: 2026-12-06

関連:

- [town-demand-coverage.md](town-demand-coverage.md) §7 の1（Tar の家計の行を外し、綱のレシピにタールを足した）
- [forest-glasshouses.md](forest-glasshouses.md)（同じ作りの森の仕事）
- [economy/20261201-balance.md](economy/20261201-balance.md) 課題3（Tar 窯の木炭と `Resin`）
- [shipyard-hull-material-orders.md](shipyard-hull-material-orders.md)（造船所の材料の発注）

## 1. 問題

[town-demand-coverage.md](town-demand-coverage.md) §7 の1で、Tar の家計の行を外し、綱（`Ropes`）のレシピにタールを足した（1巻にタール0.6樽）。golden の地図で12か月回すと、綱は年149巻から12巻に減った。Tar がほとんど作られないためである。

- Tar は町の職人の枠（`OCCUPATIONAL_CALIBRATION`）を持たない。そのため、町が自分の分を先に作る段（local stage）に入らず、利益の順位（`ranking`）でほかの品に負け続ける。工房の計画の診断では、4か月の間 Tar の出来高は0だった。
- 前に Tar が作られていたのは、家計の区分の需要が工房の需要の効果（`getDemandEffect`）で順位を押し上げていたためである。

史料では、タールは町の工房ではなく、松の森の農家が副業で焼いた（§2）。そこで、[forest-glasshouses.md](forest-glasshouses.md) と同じ作りで、市場の森の農家がタールを焼き、市場の在庫が求める分だけ売る仕組みにする。

## 2. 史料

### 2.1 誰がどこで焼いたか

- フィンランドのタールは農民だけの産業だった（[Wikipedia: Tar](https://en.wikipedia.org/wiki/Tar)）。18世紀の主な産地は、中部・北部ポフヤンマー（Ostrobothnia）の内陸である。オウルとガムラカールレビーの2港が輸出の2/3を扱い、1770年代に最も多かった（[Swedish Finn Historical Society](https://www.swedishfinnhistoricalsociety.org/2020/05/10/early-industries-in-finland/)）。
- スカンディナヴィアでは、ヴァイキング時代の直前に、集落の家ごとの小さな焼き方から、森の奥の大きな窯へ移った（Hennius 2018, [*Antiquity*](https://www.cambridge.org/core/journals/antiquity/article/viking-age-tar-production-and-outland-exploitation/F5FBC37E7F0124DBD30D550E98C42AEB)）。
- 原料は松である。立っている松の皮を数年前から剥いで脂をためさせ、伐って割り、窯に積んで焼いた。

### 2.2 量

| 項目 | 値 | 出典 |
| --- | --- | --- |
| 1樽の量 | 124.8 L | [Virrat Heritage Village](https://www.marttinen.fi/to-do-in-virrat/virrat-heritage-village/) |
| 1樽の木 | 5〜6 m³ | 同上 |
| 1回の焼きの出来 | 小さな窯で3樽（約5日）、大きな窯で20樽まで | 同上、[Kainuu の資料](https://geoclimhomeblog.wordpress.com/wp-content/uploads/2016/04/tar-burning-pit.pdf) |
| 農家1戸の年の量 | 17世紀の北ポフヤンマーの上限は24樽。多い家は120樽 | [Scandinavian Economic History Review 2020](https://www.tandfonline.com/doi/full/10.1080/03585522.2020.1789732)、[Continuity and Change 2025](https://www.cambridge.org/core/journals/continuity-and-change/article/fire-disasters-and-institutional-responses-the-resilience-and-vulnerability-of-peasant-forest-communities-in-seventeenthcentury-north-ostrobothnia-finland/140872A9084291A268553D9B1E61F82A) |
| 農家1戸の年の量（18世紀） | ヴィッラトの大きな家で約30樽（1785年） | [Virrat Heritage Village](https://www.marttinen.fi/to-do-in-virrat/virrat-heritage-village/) |
| 国の量 | 17世紀のフィンランドで年5万〜7万樽、1875年に17.5万樽 | [Swedish Finn Historical Society](https://www.swedishfinnhistoricalsociety.org/2020/05/10/early-industries-in-finland/) |
| 手間（ヴァイキング時代） | 500 L に約1,600時間（1樽で約400時間） | Hennius 2018 |
| 窯の木炭 | 乾物の25〜30%が炭として残る。市場や製鉄へ運ぶか窯跡に残すかは、近くの鍛冶の需要による | [20261201-balance.md](economy/20261201-balance.md) §3.2 |

ゲームのレシピ（`woodRecipeContracts.ts`）は、144 kg の1樽に木 2.88 t（`TAR_WOOD_PER_LOT`、収率5%）、炭 576 kg（`TAR_CHARCOAL_PER_LOT`、20%）である。風乾した松の 5〜6 m³ は約 2.5〜3 t なので、木の量は史料と合う。

## 3. 仕組み

新しく `forestTarKilns.ts` を作る。`forestGlasshouses.ts` と同じ作りにし、月の決済の段（`MONTHLY_SETTLEMENT_STEPS`）に `settleForestTarKilns` を足す。

### 3.1 窯を焚ける所と人

- 市場の陸のセルのうち、松のある森（`pack.cells.canopy` が `conifer` なら1、`mixed` なら0.5）に住む農村の人。`broadleaf` と森でないセルでは焚かない。
- 窯の数の上限は、松の森の農家の戸数（人数 ÷ 1戸の人数）× 1戸の年の量（既定 **10樽**。17世紀の上限24樽と、地域全体の平均の間）÷ 12 とする。
- 月の伐採は、ガラス工房と同じく、セルの伐れる木の1%まで（`getFellableWood`、`harvestWood`）。

### 3.2 焼く量

市場の在庫の目標まで焼く。目標は次の大きい方である。

- 月の引き出しの平滑値（`monthlyDraw`）× 目標の月数（既定3か月）
- 造船の発注の残り（`getStrategicProductionDemandByGood`）

引き出しは、次の3つの流れで Tar が市場から出た量として数える（ガラスの `recordGlassDraw` と同じく `goodsBalanceLedger.ts` で拾う）。

- レシピの材料（綱）
- 造船（`shipbuilding.materials`）
- 川船の材料（`transport.materials`）

焼く量は、上限（§3.1）、伐れる木、市場の金庫で払える量（`marketTreasury`）の最も小さい値にする。

### 3.3 お金と品

- 市場の金庫が市場の値段で買い、代金は農村の家計（`creditRuralHouseholdWealth`）へ入る。木は農家が自分の森で伐るので払わない。ガラス工房と同じである。
- 品の流れは `forestTar` の区分の源（`recordGoodFlow` の `source`）として記録する。
- 窯の木炭（§5 の決めること2）は、既定では市場へ出さない（窯跡に残す）。

### 3.4 町の工房

窯のある市場（その月の上限が0より大きい市場）では、町の工房は Tar を作らない。森のガラス工房のある市場で、内陸の町がガラスを作らないのと同じ扱いである（`hasForestGlasshouses`）。窯の無い市場（松の森が無い）では、町の工房が今のレシピ（`Wood`・`Resin`）で作る。

### 3.5 設定

| 設定 | 既定 | 意味 |
| --- | --- | --- |
| `forestTarKilns` | `"on"` | `"off"` は今の作り（町の工房だけ） |
| `tarKilnBarrelsPerHousehold` | 10 | 松の森の農家1戸の年の上限 |
| `tarKilnReserveMonths` | 3 | 市場の在庫の目標の月数 |

既定値は新しい地図と保存した地図の両方に使う。市場の帳簿（`market.forestTarKilns`）は任意の項目なので、無い時は作る。

## 4. 進め方

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| T1 | `forestTarKilns.ts` と月の決済の段、引き出しの記録、設定、町の工房を止める処理、単体テスト | 保存則のテスト（`stockMoves.node`、`moneyAccounts.node`） |
| T2 | golden の12か月と造船所の監査（730日） | 綱が前の量（年約149巻）に戻るか。造船所の Tar 待ち（H3 で国 183日）が減るか |
| T3 | world-2101〜2104 の36か月（[town-demand-coverage.md](town-demand-coverage.md) §5 と同じ条件） | 校正の行（rows.py）、Tar・綱・木炭・木の流れ、農村の家計 |

## 5. 決めること

1. **1戸の年の量**: 既定10樽。17世紀の上限24樽は「焚きすぎを止める」上限で、平均ではない。
2. **窯の木炭**: 既定では市場へ出さない。[20261201-balance.md](economy/20261201-balance.md) の案3A（木炭の値段で回収の割合を変える）を窯にも使うかを決める。今の町の工房のレシピは、炭を全て市場へ出している。
3. **窯の無い市場**: 町の工房のまま作るか、交易で運ぶのを待つか。既定は町の工房のまま。
4. **窯の手間**: ヴァイキング時代は1樽に約400時間かかった。近世のフィンランドの手間は見つかっていない。上限は戸数と1戸の量で決めるので、手間は持たない。
