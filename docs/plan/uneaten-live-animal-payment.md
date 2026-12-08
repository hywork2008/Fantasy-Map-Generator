# 農場が市場に渡す食べない家畜の代金

状態: 完了（2026-12-08）。計測は §6

[economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した「農場が市場に渡す食べない家畜」の代金を払う形にする。

## 1. 今の決まり（変える前）

- 食べない家畜は、生きた家畜（`liveAnimal`）のうち食べ物（`food`）でない品である（`isUneatenLiveAnimal()`、markets-generator.ts）。馬・駱駝などの働く家畜がこれにあたる。
- 農村の産物は `addRuralOutput()` から市場に入る。食べない家畜の受け取りは `takeUneatenLiveAnimals()` が行い、市場が売れる月数分（需要 × `ruralGoodsStockMonths`）までを代金無しで受け取る。それを超えて差し出された分は売れ残りに数える（`unsoldRuralGoods`）。
- 在庫が売れる月数分を超えると、超えた分は代金無しで農場へ戻す（`rural.farmReturn`、品の流れの区分 `farmReturn`）。world-2101 で1か月約1,476、2103 で約2,671 の値になる（[market-stock-draw-payments.md](market-stock-draw-payments.md) §1.2）。
- 市場が家畜を売る時の代金は市場に入る。
- ほかの一般の農村の産物は、`buyRuralGood()` が農場の売り値で買う（[rural-goods-farmgate-payment.md](rural-goods-farmgate-payment.md)）。農場の売り値は市場の値段 × `FARMGATE_PRICE_SHARE`（0.8）で、市場の財布（`marketTreasury`）から農村の家（`ruralHouseholdWealth`）へ払う。払えない分は市場の付け（`ruralGoods`）になる。
- 食べる家畜は屠畜（slaughter.ts）の時に払われるので、ここでは扱わない。

受け取る側だけを払う形にすると、戻す側が代金無しのまま残り、片方に偏る。このため、戻す側の扱いを決めた。

## 2. ユーザーの決定（2026-12-08）

1. 市場が食べない家畜を受け取る時は、ほかの農村の産物と同じく農場の売り値で払う。払えない分は付けにする。
2. 売れる月数分を超えて戻す分は、農場が買い戻す。
   - 値段は、その時の農場の売り値である。在庫が余って値段が下がった時なので安い。市場は高く買って安く返すことになり、その損を負う。
   - 農村の家が払えない分は戻さず、市場に残す。

## 3. 設計（実装したもの）

markets-generator.ts の `takeUneatenLiveAnimals()` に、受け取りと戻しの代金を加えた。

### 3.1 受け取り

- `payForUneatenLiveAnimals()` が、受け取った頭数 × 農場の売り値を市場の財布から農村の家へ払う（チャネル `rural.liveAnimalPurchase`）。
- 値段は `getFarmgateIntakePrice()` で決める。受け取った分を在庫に入れた時の値段で、`buyRuralGood()` と同じ求め方である。
- 払いと付けは `payFarmsForRuralGoods()` が行う。これは `buyRuralGood()` から切り出した関数で、一般の農村の産物と共通に使う。
- 需要の記録がまだ無い最初の月は、差し出された頭数を全部受け取り、その全部に払う。

### 3.2 戻し（`returnUneatenLiveAnimals()`）

- 売れる月数分を超えた頭数を、農村の家が買い戻す（チャネル `rural.liveAnimalReturn`）。
  - 1頭の値段は、今の余った在庫での値段 × `FARMGATE_PRICE_SHARE` である。最初の実装は、在庫を売れる月数分に戻した時の値段にしていた。これは余って下がった値段より高く、決定と合わなかったので直した（§6）。
  - 払った額は市場の財布に入る。
  - 農村の家の財布が足りない時は、払えた割合の頭数だけ戻し、残りは市場の在庫に残す。
- 市場の財布か農村の家の財布（`foodLedger`）が無い市場では、今までどおり代金無しで全部戻す。受け取りも代金無しになるので、出入りの釣り合いは崩れない。
- 品の流れの区分 `farmReturn` には、実際に戻した頭数を記録する。

### 3.3 そのままにしたもの

- 決算の段 `Markets.collectRuralProduction` は、もとから `market`・`ruralHousehold` のお金の動きを宣言していたので、変えていない。
- 農村の家に入るお金は、領主の取り分の元（`lordsDuesAccrual`）に足される（`creditRuralHouseholdWealth()`）。買い戻しでは、この元から引かない。ほかの農村の家の支出と同じ扱いである。

## 4. テスト

- markets-generator.test.ts の "pays the farms for the horses it takes and has the farms buy back the ones above the keep" で、次の3つを確かめる。
  - 受け取った頭数 × 値段 × `FARMGATE_PRICE_SHARE` が、市場の財布から農村の家へ移ること。
  - 売れる月数分を超えた5頭を、農村の家が同じ値段で買い戻すこと。
  - 農村の家の財布が2頭分しか無い時は、2頭だけ戻すこと。
- golden（browser・node）を更新した。

## 5. 観測

scripts/auditStockDrawPayments.mts に、チャネル `rural.liveAnimalPurchase`・`rural.liveAnimalReturn`・`rural.goodsPurchase` と、引き出しの区分 `farmReturn` を足した。

## 6. 計測

world-2101・2103・2104・2113 の36か月で、前（d212d13b5）と後を比べた（[uneaten-live-animals-20261208](../analytics/uneaten-live-animals-20261208.md)）。

- 受け取りの代金は1か月491〜750で、一般の農村の産物の代金の約4%。
- 4〜36か月目の戻しは1か月0〜141の値で、買い戻しは0〜80。§1 の「2101 で1か月約1,476」は12か月の平均で、ほぼ全部が1か月目に保存の在庫をまとめて戻す分だった。
- 1か月目の買い戻しは7,964〜13,625で、戻した家畜の値（15,810〜33,979）の半分程度以下。農村の家は4枚とも全部を払えた。最初の実装（在庫を売れる月数分に戻した時の値段）では27,493〜48,292を払い、2103 では農村の家の財布の約30%になったので、今の在庫での値段に直した（§3.2）。
- 36か月目の財布の変化は、市場の財布が −23%〜+7%（2101 は元が8,911と小さい）、ほかは ±3% 以内。建築の進みは変わらなかった。
