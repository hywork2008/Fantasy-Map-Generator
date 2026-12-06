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

新しく `forestTarKilns.ts` を作る。`forestGlasshouses.ts` と同じ作りにし、月の決済の段（`MONTHLY_SETTLEMENT_STEPS`）の `settleForestGlasshouses` の直後に `settleForestTarKilns` を足す。新しい地図の生成時にも `generateEconomyAfterProduction`（`simulation.ts`）で `settleForestTarKilns` を呼び、最初の月の `Production.produce()` から窯の有無が反映されるようにする。

### 3.1 窯を焚ける所と人

- 市場の陸のセルのうち、松のある森に住む農村の人。`pack.cells.canopy` のコードを `canopyKey()`（`biomeAttributes.ts`）で読み、`conifer` なら 1、`mixed` なら 0.5 とする。`broadleaf` と森でないセルでは焚かない。保存した地図に `pack.cells.canopy` が無い時は、`biomesData.keys?.[cells.biomeCode[cellId]]` から `canopyForKey` 相当の判定で補う。
- 窯の数の上限は、松の森の農家の戸数（人数 ÷ 1戸の人数。農村家計の基準 `BEDDING_HOUSEHOLD_SIZE` = **5人**）× 1戸の年の量（`tarKilnBarrelsPerHousehold`、既定 **10樽**。17世紀の上限24樽と、地域全体の平均の間）÷ 12 とする。
- 1樽に必要な木材は `TAR_WOOD_PER_LOT`（`woodRecipeContracts.ts`、2.88 t ≈ 0.443 `Wood` 単位）を使う。月の伐採は、ガラス工房と同じく、セルの伐れる木の1%まで（`getFellableWood`、`harvestWood`）。

### 3.2 焼く量

市場の在庫の目標まで焼く。目標は次の最も大きい値とする。

- 町の人口に応じた下限（`getCalibratedMonthlyLots` の1か月分、`Tar` の校正行 `0.002 × 0.6` 樽/人・年。造船発注の無い市場で初期在庫が 0 のまま綱が止まり、引き出しも 0 のままになる鶏と卵の停止を防ぐ）
- 月の引き出しの平滑値（`monthlyDraw`）× 目標の月数（`tarKilnReserveMonths`、既定3か月）
- 造船・川船・商人の未充足の発注の合計（`getStrategicProductionDemandByGood` ＋ `TransportAssetOrders.getMaterialDemandByGood` ＋ `market.merchantOrderLots`）

引き出しは、次の流れで Tar が市場から出た量として数える（ガラスの `recordGlassDraw` と同じく `goodsBalanceLedger.ts` の `recordGoodFlow` で `direction === "sink"` の `category` を拾う）。

- レシピの材料（綱）: `"recipeInput"`
- 造船（`setStock` チャンネル `shipbuilding.materials`）: `"shipbuilding"`
- 川船の材料（`setStock` チャンネル `transport.materials`）: `"marketInvestment"`
- 輸出（産地市場が他市場や造船港へ出した分を補充するため）: `"exportDeparture"`・`"navyExport"`

焼く量は、上限（§3.1）、伐れる木（`fellable / TAR_WOOD_PER_LOT`）、市場の金庫で払える量（`tarPrice > 0 ? marketTreasury.balance / tarPrice : 0`）の最も小さい値にする。`tarPrice <= 0` または `1e-4` 以下の微小量は焼かない。

### 3.3 お金と品

- 市場の金庫が市場の値段で買い、代金は農村の家計（`creditRuralHouseholdWealth`）へ入る。木は農家が自分の森で伐るので払わない。ガラス工房と同じである。
- 品の流れは `forestTar` の区分の源（`recordGoodFlow` の `source`）として記録し、`goodFlowTypes.ts`・`goodsAnnualBalance.ts`（`"made"`）・`goodsBalanceLedger.ts` へ足す。
- 窯の木炭（§5 の決めること2）は、既定では市場へ出さない（窯跡に残す）。

### 3.4 町の工房

窯のある市場（設定 `forestTarKilns === "on"` かつ、その月の上限 `capacityLots > 0` の市場。判定関数 `hasForestTarKilns(market)`）では、町の工房は Tar を作らない。

ガラス工房の `hasForestGlasshouses` は `remainingCalibratedLots` の地元分を 0 にするだけだが、Tar は造船・川船の戦略需要（Phase 1b）、綱の材料自作（Phase 1a）、利益順位（Phase 2）の経路が残るため、`hasForestTarKilns(market)` が真の市場では町の工房の生産候補・材料自作候補・戦略需要（`getCombinedStrategicDemand`）から Tar を外す。窯の無い市場（松の森が無い、または `forestTarKilns === "off"`）では、町の工房が今のレシピ（`Wood`・`Resin`）で作る。`forestTarKilns` を `"off"` にした時は `capacityLots` も 0 に戻し、切替直後に町の工房が止まり続けないようにする。

### 3.5 設定

置き場所は `MarketSettings`（`src/simulation/marketSettings.ts`、`getMarketSettings()`）。

| 設定 | 既定 | 意味 |
| --- | --- | --- |
| `forestTarKilns` | `"on"` | `"off"` は今の作り（町の工房だけ） |
| `tarKilnBarrelsPerHousehold` | 10 | 松の森の農家1戸の年の上限 |
| `tarKilnReserveMonths` | 3 | 市場の在庫の目標の月数 |

既定値は新しい地図と保存した地図の両方に使う。市場の帳簿（`market.forestTarKilns`、`marketTypes.ts`）は任意の項目なので、無い時は作る。`pack.cells.canopy` が無い古い保存地図は §3.1 のとおりバイオームキーから補う。

## 4. 進め方

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| T1 | `forestTarKilns.ts`、月の決済の段と生成時呼び出し（`monthlySettlement.ts`・`simulation.ts`）、引き出しの記録と区分追加（`goodFlowTypes.ts`・`goodsAnnualBalance.ts`・`goodsBalanceLedger.ts`・`marketTypes.ts`）、`MarketSettings` 設定、町の工房を止める処理、単体テスト | 保存則のテスト（`stockMoves.node`、`moneyAccounts.node`） |
| T2 | golden の12か月と造船所の監査（730日） | 綱が前の量（年約149巻）に戻るか。造船所の Tar 待ち（H3 で国 183日）が減るか |
| T3 | world-2101〜2104 の36か月（[town-demand-coverage.md](town-demand-coverage.md) §5 と同じ条件） | 校正の行（rows.py）、Tar・綱・木炭・木の流れ、農村の家計、輸出補充による過剰増産の有無 |

## 5. 決めること

1. **1戸の年の量**: 既定10樽。17世紀の上限24樽は「焚きすぎを止める」上限で、平均ではない。
2. **窯の木炭**: 既定では市場へ出さない。[20261201-balance.md](economy/20261201-balance.md) の案3A（木炭の値段で回収の割合を変える）を窯にも使うかを決める。今の町の工房のレシピは、炭を全て市場へ出している。
3. **窯の無い市場**: 町の工房のまま作るか、交易で運ぶのを待つか。既定は町の工房のまま。
4. **窯の手間**: ヴァイキング時代は1樽に約400時間かかった。近世のフィンランドの手間は見つかっていない。上限は戸数と1戸の量で決めるので、手間は持たない。
5. **輸出の引き出し**: 既定は `"exportDeparture"`・`"navyExport"` を引き出しに含め、産地市場が輸出した分を補充する。T3 で過剰増産や在庫堆積が見られたら見直す。
