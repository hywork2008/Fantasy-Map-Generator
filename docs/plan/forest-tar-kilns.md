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

新しく `forestTarKilns.ts` を作る。`forestGlasshouses.ts` と同じ作りにし、月の決済の段（`MONTHLY_SETTLEMENT_STEPS`）の `settleForestGlasshouses` の直後に `settleForestTarKilns` を足す。新しい地図の生成時にも `generateEconomyAfterProduction`（`simulation.ts`）で `settleForestGlasshouses` の直後に `settleForestTarKilns` を呼ぶ。どちらの場合も `Production.produce()` の後に動くので、窯の有無は次の月の `Production.produce()` から効く。生成時に呼ぶと、最初の月から効く。

保存した地図を読み込んだ最初の月は、窯の帳簿（`market.forestTarKilns`）がまだ無いので、町の工房がタールを作る。1か月だけなので、そのままにする。

### 3.1 窯を焚ける所と人

- 市場の陸のセルのうち、松のある森に住む農村の人。`pack.cells.canopy` のコードを `canopyKey()`（`biomeAttributes.ts`）で読み、`conifer` なら 1、`mixed` なら 0.5 とする。`broadleaf` と森でないセルでは焚かない。保存した地図に `pack.cells.canopy` が無い時は、`biomesData.keys?.[cells.biomeCode[cellId]]` を `canopyForKey`（`src/generators/biomeAttributes.ts`）で読んで補う。`canopyForKey` は今はファイルの中だけの関数なので、`export` して使う。
- 窯の数の上限は、松の森の農家の戸数（人数 ÷ 1戸の人数）× 1戸の年の量（`tarKilnBarrelsPerHousehold`、既定 **10樽**。17世紀の上限24樽と、地域全体の平均の間）÷ 12 とする。
- 1戸の人数は、`forestTarKilns.ts` に定数 `TAR_KILN_HOUSEHOLD_SIZE` = 5 として置く。布団の数を数える `BEDDING_HOUSEHOLD_SIZE`（5人、`textileHouseholdPolicy.ts`）とは値が同じだが、借りない。借りると、布団の側で値を変えた時に窯の上限まで変わる。
- 1樽に必要な木材は `TAR_WOOD_PER_LOT`（`woodRecipeContracts.ts`、2.88 t ≈ 0.443 `Wood` 単位）を使う。月の伐採は、ガラス工房と同じく、セルの伐れる木の1%まで（`getFellableWood`、`harvestWood`）。

### 3.2 焼く量

市場の在庫の目標まで焼き、川船の材料の不足を足す。

```text
目標 = max(下限, 引き出し × 目標の月数, 造船の発注の残り)
焼く量 = max(0, 目標 − 在庫) + 川船の材料の不足
```

- **下限**: 町の人口に応じた `getCalibratedMonthlyLots` の1か月分（`Tar` の校正の行、1人年 `0.002 × 0.6` 樽。町の綱の下限のタール）。ガラス工房の `floor` と同じ。下限が無いと、造船の発注の無い市場で次のように止まる。
  1. 在庫が0なので綱が作れない。
  2. 引き出しが0のままになる。
  3. 目標も0になり、窯が焚かない。
- **引き出し**: 月の引き出しの平滑値（`monthlyDraw`）。目標の月数は `tarKilnReserveMonths`（既定3か月）。
- **造船の発注の残り**: `getStrategicProductionDemandByGood` の `outstandingUnits`。発注の量から届いた量を引いた値で、市場の在庫は引いていない。そのため在庫と比べる目標に入れる。
- **川船の材料の不足**: `TransportAssetOrders.getMaterialDemandByGood`。これは既に市場の在庫を引いた不足である。目標に入れて在庫をもう一度引くと、川船の分が少なく焼かれるので、目標と在庫の差に足す。

引き出しは、次の流れで Tar が市場から出た量として数える。ガラスの `recordGlassDraw` と同じく、`goodsBalanceLedger.ts` の `recordGoodFlow` で `direction === "sink"` の `category` を拾う。

| 流れ | `category` | `setStock` のチャンネル |
| --- | --- | --- |
| レシピの材料（綱） | `"recipeInput"` | — |
| 造船 | `"shipbuilding"` | `shipbuilding.materials` |
| 川船の材料 | `"marketInvestment"` | `transport.materials` |
| 市場の間の交易の出荷 | `"exportDeparture"` | — |

次の2つは数えない。

- **海軍輸出**（`"navyExport"`）: 外国の船が来航のたびに、市場の食料以外の在庫のうち値打ちの大きい品から10%（`EXPORT_STOCK_SHARE`、`navyTrade.ts`）を買う。余った在庫のはけ口で、補充すべき需要ではない。数えると、在庫が多いほど売れてまた焼く増産になる。
- **商人の注文**（`market.merchantOrderLots`）: ほかの市場へ売るために、この市場で作ってほしい量である。それを焼いて出荷すると、出荷として引き出しに数えられ、目標の月数の分まで残る。そのため出荷だけを数え、注文は目標に入れない。注文は町の工房の空いた手間（`spareLabor`）から量を決めるので、窯の市場には合わない。

焼く量は、上限（§3.1）、伐れる木（`fellable / TAR_WOOD_PER_LOT`）、市場の金庫で払える量（`tarPrice > 0 ? marketTreasury.balance / tarPrice : 0`）の最も小さい値にする。`tarPrice <= 0` の時と、`1e-4` 以下の量は焼かない。

### 3.3 お金と品

- 市場の金庫が市場の値段で買い、代金は農村の家計（`creditRuralHouseholdWealth`）へ入る。木は農家が自分の森で伐るので払わない。ガラス工房と同じである。
- 品の流れは `forestTar` の区分の源（`recordGoodFlow` の `source`）として記録し、`goodFlowTypes.ts`・`goodsAnnualBalance.ts`（`"made"`）・`goodsBalanceLedger.ts` へ足す。
- 窯の木炭（§5 の決めること2）は、既定では市場へ出さない（窯跡に残す）。

### 3.4 町の工房

窯のある市場（設定 `forestTarKilns === "on"` かつ、その月の上限 `capacityLots > 0` の市場。判定関数 `hasForestTarKilns(market)`）では、町の工房は Tar を作らない。

ガラス工房の `hasForestGlasshouses` は、町の校正の目標（`remainingCalibratedLots`）の地元分を0にするだけである。Tar ではそれだけでは止まらないので、`hasForestTarKilns(market)` が真の市場では、次の4か所で Tar を外す。

1. **町の校正の目標**: `remainingCalibratedLots` の Tar を0にする。地元分だけでなく、そこに直に足される造船の発注（`procurementOrder`）と川船の材料（`transportMaterialDemand`）も含める（`production-generator.ts` の `ordered`）。
2. **国の注文の段**（phase 1b）: `getCombinedStrategicDemand` から Tar を外す。造船の発注と川船の材料がここから町に回る。
3. **材料を先に作る経路**（phase 1a）: 綱を作る時に、足りないタールを町が先に作ろうとする。その候補から Tar を外す。
4. **利益の順位**（phase 2）: 値段が上がって順位で勝った時に作る。その候補から Tar を外す。

窯の無い市場（松の森が無い、または `forestTarKilns === "off"`）では、町の工房が今のレシピ（`Wood`・`Resin`）で作る。`forestTarKilns` を `"off"` にした時は `capacityLots` も 0 に戻し、切替直後に町の工房が止まり続けないようにする。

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
| T1 | `forestTarKilns.ts`、`canopyForKey` の `export`、月の決済の段と生成時呼び出し（`monthlySettlement.ts`・`simulation.ts`）、引き出しの記録と区分追加（`goodFlowTypes.ts`・`goodsAnnualBalance.ts`・`goodsBalanceLedger.ts`・`marketTypes.ts`）、`MarketSettings` 設定、町の工房を止める処理、単体テスト | 保存則のテスト（`stockMoves.node`、`moneyAccounts.node`） |
| T2 | golden の12か月と造船所の監査（730日） | 綱が前の量（年約149巻）に戻るか。造船所の Tar 待ち（H3 で国 183日）が減るか |
| T3 | world-2101〜2104 の36か月（[town-demand-coverage.md](town-demand-coverage.md) §5 と同じ条件） | 校正の行（rows.py）、Tar・綱・木炭・木の流れ、農村の家計、出荷を補うことによる焼きすぎの有無、窯の無い市場で綱が足りるか |

## 5. 決めること

1. **1戸の年の量**: 既定10樽。17世紀の上限24樽は「焚きすぎを止める」上限で、平均ではない。
2. **窯の木炭**: 既定では市場へ出さない。[20261201-balance.md](economy/20261201-balance.md) の案3A（木炭の値段で回収の割合を変える）を窯にも使うかを決める。今の町の工房のレシピは、炭を全て市場へ出している。
3. **窯の無い市場**: 町の工房のまま作るか、交易で運ぶのを待つか。既定は町の工房のまま。
4. **窯の手間**: ヴァイキング時代は1樽に約400時間かかった。近世のフィンランドの手間は見つかっていない。上限は戸数と1戸の量で決めるので、手間は持たない。
5. **輸出の引き出し**: 市場の間の交易の出荷（`"exportDeparture"`）だけを引き出しに数え、産地の市場が出荷した分を補う。海軍輸出と商人の注文は数えない（§3.2）。T3 で焼きすぎや在庫の積み上がりが見えたら見直す。

## 6. T2 の結果（2026-12-06）

記録: [forest-tar-kilns-20261206.md](../analytics/forest-tar-kilns-20261206.md)。golden の地図で、森のタール窯（`forestTarKilns`）を `"off"` にしたものと `"on"` にしたものを比べた。

- **綱**: 12か月で12巻から125巻に戻った。前の約149巻に近い。増えた分の6割は川船の材料である。
- **Tar**: 窯が年243樽を焼き、町の工房は作らなかった。在庫は引き出しの約3か月分（55〜63樽）で落ち着いた。値段は値打ちの0.29倍まで下がった（off は0.47倍）。
- **造船所（730日）**: Tar と Ropes の材料待ちが無くなった（off は国の造船所で Tar 462日・Ropes 183日）。5か所の造船所が全て3.5まで進み、2年止まっていた市場2の造船所も動いた。
- **木炭**: 町の Tar のレシピの副産物が無くなり、町の木炭が年123から46に減った。製錬所の木炭が増えて一部を埋めたが、製錬と材料で使う量は少し減った（209→198、69→52）。
- **窯の上限**: 松の森の全ての農家を数えるので、golden では月14.9万樽ある。焼く量を止めたことは無い。

T3 では、値段の下がり方、窯の木炭（§5 の2）、川船が使う Tar の量を world の地図で確かめる。

## 7. T3 の結果（2026-12-06）

記録: [forest-tar-kilns-20261206.md](../analytics/forest-tar-kilns-20261206.md) §5〜§10。world-2101〜2104 の36か月で、`forestTarKilns` の `"off"` と `"on"` を比べた。

- **校正の行**: GDP・お金・主食と家畜の値段は変わらない。2104 の Beer・Wine・Boots が0.14〜0.20下がったが、ほかの地図では上下が揃わない。
- **綱**: 2102〜2104 で1〜5割増えた。2101 は減ったが、1年目の在庫で足りていて、造船の綱は変わらない。
- **Tar**: 町の工房の Tar はほぼ0になり、窯が年13〜689樽を焼いた。在庫は2年目から横ばいで、出荷を補うことによる焼きすぎは見えない（§5 の5 は今のまま）。値段は値打ちの0.52〜0.69倍。
- **窯の木炭**: 町の木炭は大きく減ったが、減った分の大半は市場の間の出荷に回っていた余りで、製錬に使う量は変わらない。§5 の2 は既定（窯の炭を市場へ出さない）のままでよい。
- **窯の無い市場**: 4枚で0〜17市場。Tar の在庫と値段は off とほぼ同じで、悪くなった市場は無い。§5 の3 は既定（町の工房のまま）でよい。
- **川船**: 川船の任意の材料（`optionalMaterialNames` の Tar 1・Ropes 1）が、窯の在庫を見て使われるようになり、2102〜2104 で Tar の使い道の56〜67%を占めた。その引き出しが窯の目標を押し上げる。

### 決めること

1. **川船の任意の材料**: 引き出しに数えたままにするか、数えないか、1隻の量（Tar 1樽 = 144 kg）を見直すか。→ 1隻の量を見直した（§8）。
2. **2104 の校正の行**: 窯の多い地図でだけ Beer・Wine・Boots が下がる道があるかを調べるか。

## 8. 片道の川船の材料の見直し（2026-12-06）

T3 で、川船の任意の材料（`optionalMaterialNames`）が窯の在庫を見て使われるようになり、Tar の使い道の半分以上を占めた（§7）。片道の川船は、繋いだ丸太を浮かべて上に荷を載せ、川を下る筏である。1隻に Tar 1樽（144 kg）と綱1巻（450 kg）は多すぎる。

決めたこと（§7 の決めること1）:

- **Tar は使わない**: タールは丸太を繋ぐ綱の撥水に使う程度で、綱のレシピ（`ROPE_TAR_PER_COIL`、1巻にタール0.6樽）に入っている。筏が別に Tar を使うことはない。
- **綱は1隻に0.2巻（約90 kg）**（`RIVER_BARGE_ROPE_COILS`）: 木5単位（50 m³）の筏で、約40本の丸太を横木に縛る分と、舫い綱・舵の綱の分の見積もりである。史料の値ではない。市場に在庫が無ければ、今までどおり藤蔓で縛り、綱を使わない。
- **綱は川下で回収する**: 解体の時に、縛った綱の0.8（`RIVER_BARGE_ROPE_RECOVERY_SHARE`）を、木（`RIVER_BARGE_SALVAGE_WOOD_SHARE` 0.5）と同じく到着地の市場の在庫に戻す（品の流れの区分 `vesselSalvage`）。残りは切った結び目と傷みである。
- **綱の帳簿**: 市場の川船の帳簿（`MerchantRiverAssetBalance`）に、川船に縛ってある綱の量（`ropeCoils`）を持たせる。建造の時に足し、川船が出る時に1隻あたりの平均を引く。綱を使わずに造った筏からは、綱は戻らない。蒸気の航行の後に川船が到着地の市場の船になる時は、綱も到着地の帳簿へ移す。市場が解消される時は、吸収する市場の帳簿に足す。
- 綱の量と回収の割合は、筏の木の量（`RIVER_BARGE_WOOD_UNITS`）と同じく定数とする。

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| T4 | `transportAssetOrders.ts` の `river-barge` の材料、`merchantTransportAssets.ts` の綱の帳簿と回収、`marketDissolution.ts`、単体テスト | 保存則のテスト。golden の12か月と world-2101・2103・2104 の36か月（2102 は計測の時間が長く、人口の違いを見る計測ではないので外す） |

### 8.1 T4 の結果（2026-12-06）

記録: [forest-tar-kilns-20261206.md](../analytics/forest-tar-kilns-20261206.md) §11。

- 川船の Tar は0になり、窯の量は 2103・2104 で T3 の1割未満（年12〜19樽）、golden で243から86樽になった。残った使い道は綱と造船である。
- 川船の綱は約1/3になり、その8割が川下で戻る。町の綱は 2103・2104 で大きく減ったが、造船所が使う Tar と Ropes は4つの地図とも変わらない。
- T3 の 2104 で下がった Beer・Boots・Wool Garments・Fodder は off の値に戻った。Wine は 2101・2103 で下がったが、2点の平均の取り方による揺れで、飲んだ量は変わらない。

これで森のタール窯の T1〜T4 は終わった。
