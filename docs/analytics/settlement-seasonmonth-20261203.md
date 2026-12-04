# 生産の季節を決済する月に合わせた時の差（2026-12-03）

[advance-time-economy-pipeline](../plan/economy/advance-time-economy-pipeline.md) §9 の 4 つ目（季節）。段ごとに直し、段ごとに計る。条件は [settlement-feedmonth-20261203](settlement-feedmonth-20261203.md) §4 と同じ（2201・2203、25 か月）。表は [compare.py](settlement-seasonmonth-20261203/compare.py)（`compare.py <比較元> <候補> [品目 ...]`）。以前の対照は [settlement-phase6-20261203](settlement-phase6-20261203.md) の ±30 コインで、口座の差の絶対値の合計は 25 か月目に 20,371〜28,857 コイン。

## 1. 作物と農村の産出（比較元 `repaymonth-$N`、候補 `cropmonth-$N`）

`getEconomicMonth()`（[economyApi.ts](../../src/extensions/economy/context/economyApi.ts)）: 決済の間は決済する月、外では現在の月。次の 2 か所が読む。

- [markets-generator.ts](../../src/extensions/economy/generators/markets-generator.ts) の農村の産出の月。主食以外の作物（ぶどうなど）と、セルの生鮮の食料。
- [production-utils.ts](../../src/extensions/economy/generators/production-utils.ts) の `getSeasonalProductionMultiplier`。`getCellProduction` だけが使う表示用の値で、決済の数値には関わらない。

直さないもの: 農村の人口の写しの更新（`getRuralPopulationSnapshotPeriod`、季節ではなくキャッシュの鍵）、旅の所要日数の鍵（旅をする日の月）。

結果:

- ぶどうの市場への入りは 7〜9 か月目から 8〜10 か月目へ、1 か月後ろへ動いた。1 年の量は 2201 +1.1%・+3.2%、2203 +0.8%・−2.4%（1〜12・13〜24 か月目）。最初の 4 か月は世界のハッシュが一致する。
- 口座の差の絶対値の合計は 25 か月目に 19,768・15,263 コインで、対照より小さい。お金の総額は +0.16%・−0.20%。
- ワインの生産（1〜12・13〜24 か月目）は 2201 +1.1%・−2.1%、2203 −12.1%・−8.6%。2203 の減りの原因は調べていない。この段では干しぶどうの季節がまだ翌月を読む。次の段の後にもう一度見る。
- 残差の最大はお金 1.5e-9、品物 7.5e-10。宣言外の動きは 0 件。

## 2. 搾乳・夏の皮・暖房・塩・干しぶどう・倉の気候・風車（比較元 `cropmonth-$N`、候補 `seasonmonth-$N`）

`getSimulationMonth()` を `getEconomicMonth()` に替えた: [dairy.ts](../../src/extensions/economy/generators/dairy.ts)、[slaughter.ts](../../src/extensions/economy/generators/slaughter.ts) の `spoilSummerHides`、[saltProduction.ts](../../src/extensions/economy/generators/saltProduction.ts)、[foodProcessingLedger.ts](../../src/extensions/economy/generators/foodProcessingLedger.ts)、[millCapacity.ts](../../src/extensions/economy/generators/millCapacity.ts)。

暖房（[heating.ts](../../src/extensions/economy/generators/heating.ts)）は、時計の月の気温の格子 `seasonalTemp` を読んでいた。決済の間は、格子と同じ月別の気候の平年値から決済する月の値を読む（格子と同じく整数に丸める）。気候の年は時計の年のままにする。年をまたぐ 12 月分の決済で前の年を読むと、気候のキャッシュを年の間で作り直し続けるため。

結果:

- 家計の薪の使用、チーズの生産（3〜10 月分の 8 か月）、夏の皮の傷みは、2 枚とも 1 か月後ろへ動いた。
- 口座の差の絶対値の合計は 25 か月目に 22,195・18,158 コインで、対照と同程度かそれ以下。お金の総額は +0.17%・+0.04%。
- 町の家計は 13〜24 か月目の平均で −2.95%・−1.54%、商家の資本は +8.13%・+14.72%。どちらも 2 枚で同じ向き。
- 塩の生産は、年で ±1.4% 以内。
- 残差の最大はお金 1.6e-9、品物 7.6e-10。宣言外の動きは 0 件。

年の生産量（返済まで → 作物 → この段）:

| | 2201 1 年目 | 2201 2 年目 | 2203 1 年目 | 2203 2 年目 |
| --- | --- | --- | --- | --- |
| ワイン | 34,507 → 34,886 → 41,089 | 38,761 → 37,964 → 40,355 | 40,395 → 35,495 → 38,957 | 44,929 → 41,076 → 39,578 |
| チーズ | 47,985 → 47,708 → 46,790 | 44,953 → 44,899 → 44,099 | 46,633 → 46,611 → 44,843 | 44,139 → 44,089 → 43,330 |

§1 で見た 2203 のワインの減りは、この段の後も 2 年目に −12% で残る（`repaymonth` と比べて）。2201 は 1 年目 +19%、2 年目 +4%。向きが地図で違い、原因は調べていない。対照の揺れの幅も、ワインでは計っていない。

## 3. 収穫の備え（比較元 `seasonmonth-$N`、候補 `reservemonth-$N`）

`payOutMarketSurplus` の `getHarvestCashReserve`（[householdWealth.ts](../../src/extensions/economy/generators/householdWealth.ts)）が、決済する月を「今」とする。農家からの買い入れを書く側（`recordFarmgateCost`）は、前から決済する月で書いていた。今までは翌月を「今」としていたので、翌月に買う収穫の分が備えから抜け、その分 1 か月先まで数えていた。

結果:

- 2201 は 23 か月目まで、2203 は 13 か月目まで世界のハッシュが一致する。
- 口座の差の絶対値の合計は 25 か月目に 100・7,500 コイン。お金の総額は 0.00%・+0.01%。
- 2203 の 25 か月目は市場の金庫 +23%（約 2 千コイン）、商家の資本 −7.9%。13〜24 か月目の平均では −2.7%・+0.5%。
- 2 年目は、両方の地図とも市場のお金がほとんどの月で 1 万コイン未満と少ない。
- 残差の最大はお金 1.6e-9、品物 7.6e-10。宣言外の動きは 0 件。
