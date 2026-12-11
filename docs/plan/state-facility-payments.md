# 国の施設の費用と材料を払う

状態: 完了（2026-12-08）。計測は §6

[economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した「国の施設の費用の行き先」を払う形にする（[market-stock-draw-payments.md](market-stock-draw-payments.md) §3.8）。

## 1. 今の決まり（変える前）

- 国の施設は約20種類ある。薬屋（apothecaryWorkshops.ts）、実験の工房、病院、ダム、堤防、電信、酸・塩素・塩素アルカリ・燐酸肥料・合成アンモニア・水銀・電解・石油精製・LNG の工場、冷蔵の倉、石炭とガスの発電所、転炉である。
- 国はこれらの費用を `debitTreasury()`（chemMedCommon.ts）で国庫から引く（チャネル `chemMed.spend`）。払えない時は全部を払わない。引いたお金はどこにも入らない。
  - 作る時は予算の全額を引く（`APOTHECARY_BUDGET` 12 〜 `ELECTROLYSIS_PLANT_BUDGET` 42）。
  - その後は毎年、更新費を引く。予算の10%（`FACILITY_MAINTENANCE_RATE`）で、ダム・堤防は2%（`CIVIL_INFRASTRUCTURE_MAINTENANCE_RATE`）。
  - 水銀の工場は、汚れが閾値を超えた年に後始末の費用も引く。
- 材料は `consumeNamed()` が、製錬の引き出し（`consumeForSmelting()`、チャネル `smelting.draw`）を借りて引く。代金は無い。
- 実験の工房は、人物の寄進（`getWorkshopPatronageAppliedGold()`）で足りない分だけを国庫から引く。

## 2. ユーザーの決定（2026-12-08）

1. 費用は、施設のある町（施設の `burgId`）の町の家に、施設を建てて動かす職人・働き手の賃金として入れる。町の工事（`payBurgWorks()`）や建築の賃金（[construction-wages.md](construction-wages.md)）と同じ形である。
2. 材料は、引く時に国庫が市場の買い値で別に払い、払えた分だけ引く。国の軍の物資（`military.supplies`）と同じ形で、国の支出は材料の分だけ増える。
3. 干ばつの救済（`climate.disasterRelief`、climateDisasters.ts）も国庫から引くだけで行き先が無いが、この作業では扱わない（§7）。

## 3. 設計（実装したもの）

- `debitTreasury(stateId, amount, burgId)` は、国庫から引いた額を施設の町の家に入れる（`creditHouseholdWealth()`、両側とも `chemMed.spend`）。町の引数は必ず渡す。
  - 作る時は、その時に選んだ町（`pickSponsorBurg()`・`findNearestBurgId()`）を渡す。
  - 更新と水銀の後始末の時は、施設の町を渡す。
  - 早送り（Fast-Forward）の間は、今までどおり国庫を動かさず、賃金も入れない。
- `consumeNamed(marketId, name, amount, payerStateId?)` は、国を渡されると、その国の国庫を払い手として製錬の引き出しを呼ぶ（チャネル `chemMed.materials`）。
  - 払いは `payForStockDraw()` が行う。国庫の金額までしか引かず、代金は在庫の持ち主に入る（市場の財布。薪・泥炭なら農村の家）。
  - 国を渡さない呼び出しは、今までどおり代金無しで引く（§7）。
  - 施設の材料は、すべて施設の国を渡す。ダム・堤防・病院は施設の `stateId`、ほかは決算している国の `state.i` である。
- `consumeForSmelting()`（marketStockConsumption.ts）に、払った時のチャネルを渡す引数 `paidChannel` を足した。施設の材料を、製錬の引き出し `smelting.draw` と分けて数えるためである。
- 施設の年の決算は simulation.ts から直接呼ばれ、決算の段の宣言（`moves`）を持たないので、宣言は変えていない。

## 4. テスト

- 施設ごとのテスト16ファイルは、国庫の期待値を「前 − 予算 − 更新費」で確かめていた。材料の代金も国庫から出るので、市場の財布が受け取った額を引くように直した。
- ガス発電所と転炉の「試しから本番へ」のテストは、2年分の材料を払えるように国庫を1,000にした。テストの国庫200では、2年目の材料を払いきれずに引く量が減っていた。
- golden（browser・node）を更新した。

## 5. 観測

scripts/auditStockDrawPayments.mts に、チャネル `chemMed.spend`・`chemMed.materials` を足した。

## 6. 計測

world-2101・2103・2104・2113 の36か月で、前（d8388972e）と後を比べた（[state-facility-payments-20261208](../analytics/state-facility-payments-20261208.md)）。

- 費用は年に1回、施設の町の家へ入る。36か月の国の総計は24,522〜26,973で、施設を作る1か月目が9,302〜12,664、更新費だけの36か月目は1,098〜1,802だった。market-stock-draw-payments.md §3.8 の「2101 で1か月約28」は、作る年の費用を含まない12か月の平均だった。
- 材料の代金は36か月で643〜902で、費用の約3%。全部が市場の財布に入った。国庫が足りずに引けなかった材料は少なかった。
- 36か月目の財布は、町の家・農村の家・町の金庫がほぼ増えた。国庫も4枚とも増えた（+0.7%〜+17.4%）。町の家に入ったお金が、税として戻るためと見られる。市場の財布は地図ごとに向きが違った。

## 7. 残るもの

- 干ばつの救済（`climate.disasterRelief`）。国庫から引くだけで行き先が無い。→ [famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P1 で、減免・施し（`relief.alms`、家の財布へ）・穀物の買い付け（`relief.grainPurchase`、売る市場の財布へ）に替えて、このチャネルを無くした（済み）。
- 国の施設でない `consumeNamed()` の使い手は、今も代金無しで引く。技術の教え（technologyInstruct.ts の本・紙、人物が写す）と、水銀の療法（mercurialTherapySupply.ts の水銀・辰砂）である。
- 蒸気の産業と設備（steamIndustry.ts・steamInstallations.ts）は、製錬の引き出しを払い手無しで使う。
- 実験の工房の寄進の金が、どこから来てどこへ入るかは調べていない。

これらは [economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に書く。
