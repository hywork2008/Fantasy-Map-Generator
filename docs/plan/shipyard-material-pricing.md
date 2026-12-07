# 造船の材料の値段

状態: 実装・計測済み（2026-12-07、未コミット）。結果は §6。

- 関わる設計: [merchant-yard-material-supply.md](merchant-yard-material-supply.md)（商会の造船所の材料の需要）、[shipyard-build-speed.md](shipyard-build-speed.md)、[shipbuilding-viability.md](shipbuilding-viability.md)（造船の採算、この後の作業）
- 計測: [yard-price-20261207](../analytics/yard-price-20261207.md)

## 1. 問題

world-2104 の市場7の商会の造船所は、綱を600日以上待った。市場7に Hemp は無く、Reeds と Tar から綱を作れるのに、町の工房は採算の判断（`profitability`）で作らなかった（[yard-price-20261207](../analytics/yard-price-20261207.md) §1）。

綱・帆・Tar の値段は、加工品の値段の段（`initializeMarketPrices()`）で次の式で決まる。

  材料の費用（`costBasis`）＋ 上乗せ × (需要＋5)÷(在庫＋5)（上下は 0.25〜3）

- 需要（`calculateGoodDemand()`）は、町の人口に家計と工業の係数を掛けたもの。綱・帆・Tar には係数が無く、4枚・36か月・造船所のある全市場で毎月0だった。
- 造船所の需要は、国の造船所の分も商会の造船所の分も、値段に入っていない。入っているのは、交易の需要（国の調達、`strategicDemandByMarket`）、町の工房の作る量と順位、森の窯の目標だけ。
- 需要が0なので、在庫が0でも (0＋5)÷(0＋5)＝1 で、値段は「材料の費用＋上乗せ×1」で頭打ちになる。市場の取り分（`MARKET_MARGIN` 0.1）が売りと買いに掛かるので、材料費が値打ちに近い綱は採算がほぼ0になる。市場7の綱は在庫が20から0.2に減っても、採算は −1.93 から +0.04 までしか上がらなかった。

## 2. 案

造船所が次の1か月に使う材料を、その市場の綱・帆・Tar の値段の需要に足す（採用）。国の造船所と国以外の造船所の両方を数える。

- 値段の需要は「1か月の需要」と在庫の比なので、造船所の分も1か月の量にそろえる。
- 先例: 国の Metallurg の注文の残りを、原料の値段の需要に足している（`collectOutstandingStateMetallurgDemand()`）。

採らなかった案: 商会の造船所の材料を採算の判断から外す。赤字は36か月で1市場30前後と小さいが（[yard-price-20261207](../analytics/yard-price-20261207.md) §2）、値段が造船所の需要を表さないままになり、交易で運ぶ側にも儲けが出ない。

## 3. 1か月の量

造船所の材料は仕事の点に比例する（`getMaterialsForWork()`）。どちらも「次の1か月の仕事（年の仕事の点÷12）の材料」とする。

| 造船所 | 月の見通し | 1か月の量 |
| --- | --- | --- |
| 国 | 船体ごとの残りの材料（`ShipbuildingHullOutlook.remainingMaterials`、残りの点 `remainingWorkPoints`） | 残りの材料 × min(1, 年の点÷12 ÷ 残りの点) |
| 国以外 | 造船所ごとの3か月の枠の材料（`ShipbuildingYardMaterialOutlook.materials`、枠の点 `workPoints`） | 枠の材料 × min(1, 年の点÷12 ÷ 枠の点) |

- 国以外の見通しに、造船所の年の仕事の点（`workPointsPerYear`）を足した。古い見通しで無い時は0とする（足さない）。
- 国の造船所は、起工していなくても、目標までの船を起工してよい造船所（`nextHullsAllowed`）は見通しに入るので数える。目標に届いて空いている造船所は入らない。
- Wood は入れない。Wood は木こりの引き出しで値付けし（[firewood-pricing.md](firewood-pricing.md)）、造船所が伐る分と買う分はそこに入っている。
- 保存しない。読み込んだ直後は次の月の初めまで0（[merchant-yard-material-supply.md](merchant-yard-material-supply.md) §4.4 と同じ）。

## 4. 実装

- Shipbuilding: `getYardMaterialOutlook()`（`shipyardQueue.ts`）が `workPointsPerYear` を足す。型と検査（`ShipbuildingYardMaterialOutlook`、`isShipbuildingYardMaterialOutlook()`）は欄が無くても通す。
- Economy: `ShipyardPriceDemand`（`shipyardPriceDemand.ts`）が月の見通し（`fmg:shipbuilding-hull-material-outlook`）で市場ごとの1か月の量を置き換える。市場を作り直す時と Economy を片付ける時に消す。
- 値段: 加工品の段で、家計の需要に `ShipyardPriceDemand.getMonthlyDrawByGood()` を足す。年の需要の記録（`recordAnnualDemand()`）にも入る。

## 5. 影響

1. **造船所のある市場の綱・帆・Tar の値段**: 在庫が造船所の1か月の量より少ない時に上がる。上乗せの倍率は在庫0で最大 (1か月の量＋5)÷5。年30点の造船所1か所は1か月に綱・帆 0.5、Tar 0.25 なので、倍率は約1.1。造船所が多い市場ほど大きい。
2. **工房の採算と交易**: 値段が上がると町の工房の採算の判断が通りやすくなり、交易でも造船所の市場へ運ぶ儲けが出やすくなる。
3. **国の造船所の市場**: 国の調達で届いた在庫が多い間は、値段はほとんど動かない。
4. **家計**: 綱・帆・Tar を家計は買わないので、町の家の支出は変わらない。

## 6. 結果（2026-12-07）

world の4枚で、造船所の監査（1,095日）と値段の観測（36か月）を回した（[yard-price-20261207](../analytics/yard-price-20261207.md) §7）。

| 地図 | 商会の造船所の材料の待ち（日、変更前 → 後） | 主な変化 |
| --- | --- | --- |
| 2101 | 559 → 559 | 変わらない（町376の帆） |
| 2103 | 558 → 162 | 町201の帆 398 → 91 |
| 2104 | 79 → 7 | 市場7の綱の待ち 72 → 0 |
| 2106 | 1,069 → 1,069 | 変わらない（町680の帆・綱） |

- 造船所のある市場の値段の平均は、綱が約3〜10%、帆が約11〜14%上がった。
- 2104 の市場7の綱は11か月目から作られるようになったが、採算は1巻あたり −0.4〜+0.1 で、0の近くを行き来する。上乗せの倍率は在庫0でも (1か月の量＋5)÷5 にとどまるので（§5 の1）、値段の上がり方は小さい。
- 残る待ちは、村の造船所（2101 の町376、2106 の町680）で、注文の段に届かない形（`stepLimit`、[merchant-yard-material-supply.md](merchant-yard-material-supply.md) §6.3）による。値段では直らない。
