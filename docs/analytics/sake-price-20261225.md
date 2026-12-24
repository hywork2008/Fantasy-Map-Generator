# 酒とエールの値段（2026-12-25）

[japan-standard-remeasure-20261225.md](japan-standard-remeasure-20261225.md) §4 で、日本の酒（`Sake`）が品の値の約1.75倍に張り付いていた理由を調べて直した記録。ヨーロッパのエール（`Beer`）も同じ理由で高かった。

## 1. 結論

1. **品薄ではなかった。** 酒もエールも、町が月に飲む分をほぼ全て造れていた。飲み切るので在庫が残らず、値段の決まりがそれを品薄と見ていた。
2. 値段を決める時の供給に、在庫のほか、**先月に町が飲んだ量**を足した。
3. **日本の酒は、当時の1升が米 約4.37 kg から約2.45 kg になり、史料（2〜3 kg）の中に入った。** 造る量・食料・GDP は変わらない。
4. ヨーロッパのエールは、1 L が主食 1.21〜1.25 kg から0.69〜0.73 kg になった。史料（Dyer、約0.9 kg）の1.34〜1.39倍から0.77〜0.81倍で、どちらも幅の中である。

## 2. 前の記録の誤り

[japan-standard-remeasure-20261225.md](japan-standard-remeasure-20261225.md) の初めの版は、酒1升を米 約7.7 kg、史料の2.5〜3.8倍とした。**これは誤りである。** 今の1升（1.8 L）で計算していた。基準は京都の米価の升（今の0.585升、約1.05 L。[economy-calibration-standard-japan.md](../plan/economy-calibration-standard-japan.md) §2.3）を使っていて、それで数えると約4.37 kg、史料の1.5〜2.2倍になる。[clothing-light-sake-japan.md](../plan/clothing-light-sake-japan.md) の「約4.3 kg」は正しかった。3つの文書を直した。

## 3. 原因

手で作る品の値段は「材料費 ＋ 上乗せ × (月の需要 ＋ 5) ÷ (在庫 ＋ 5)」で、比の上限は3倍である（[markets-generator.ts](../../src/extensions/economy/generators/markets-generator.ts)）。酒とエールは、月の需要に合わせて造り、その月に飲む。3枚の日本の地図の酒の在庫は平均7〜18ロット（造る量は月に約740ロット）、ヨーロッパの4枚のエールは約110ロットしか無く、比はいつも上限の3倍だった。

## 4. 直しと結果

- 食料の台帳に、先月に町が受け取った量（`lastMonthDrawn`）を足し、`getPricedSupply()`（[foodProcessingLedger.ts](../../src/extensions/economy/generators/foodProcessingLedger.ts)）が「在庫 ＋ その量」を供給として返す。町が要る量に足りない月は、足りない分だけ値段が上がる。対象は醸造酒（`Beer`・`Sake`）だけ。
- 新しい地図と、保存した地図の最初の月は、要る量が届いていたとみなす。

3年目の平均（平和、隊商の襲撃なし、平年の天気、36か月。前 → 後）:

| 地図 | 値段 ÷ 品の値 | 酒1升（米 kg）・エール1 L（主食 kg） | 1人あたりの GDP（kg） | 町の食料（%） |
| --- | --- | --- | --- | --- |
| 日本 4102 | 1.78 → 1.00 | 4.37 → 2.46 | 315 → 315 | 100 → 100 |
| 日本 4103 | 1.78 → 0.99 | 4.37 → 2.44 | 307 → 307 | 100 → 100 |
| 日本 4104 | 1.78 → 1.00 | 4.37 → 2.45 | 316 → 316 | 100 → 100 |
| 2101 | 1.78 → 1.00 | 1.23 → 0.70 | 473 → 464 | 99.7 → 99.6 |
| 2103 | 1.75 → 1.00 | 1.23 → 0.70 | 466 → 462 | 99.4 → 99.3 |
| 2104 | 1.76 → 1.00 | 1.21 → 0.69 | 466 → 461 | 99.9 → 99.9 |
| 2113 | 1.74 → 1.01 | 1.25 → 0.73 | 463 → 459 | 96.6 → 96.3 |

- 7枚とも、10%より大きく値段が動いた品は酒かエールだけである。
- 町の1人が酒に使う米は10.6〜11.0 kg のまま。4103で造った酒は9,257 → 9,254ロット。
- 4103では、町の人が酒に払うお金が年8.2万 → 4.6万 SP に減り、その分、造り手の工房の利益（`craft.workshopProfit`、全ての品の合計）が2.0万 → 0.7万 SP に減った。
- ヨーロッパの GDP の減りは0.7〜1.8%。酒の値が下がった分が大きいとみられるが、内訳は調べていない。

## 5. 確かめていないこと

- 酒の足りない年（不作で米が高い時）の値段の上がり方。
- ほかに、造った月に使い切る品が、同じ理由で高くなっていないか。4枚のヨーロッパの地図では、梨の酒（`Perry`）が在庫ほぼ0で値の2.01倍だった。これは本当に足りないのか、同じ見落としなのかを調べていない。

## 6. 全量の出力

`docs/analytics/raw/sake-price-20261225/`（Git 管理外）。観測は [farm-start-purse-20261224/probe.mts](farm-start-purse-20261224/probe.mts) と [japan-east-ou-salt-20261224/probe.mts](japan-east-ou-salt-20261224/probe.mts)（`money-`）、集計は [drinks.mjs](sake-price-20261225/drinks.mjs)。地図は、日本が [japan-standard-remeasure-20261225.md](japan-standard-remeasure-20261225.md)、ヨーロッパが [farm-start-purse-20261224.md](farm-start-purse-20261224.md) の「後」のもの。

| ファイル | SHA-256 |
| --- | --- |
| `after-2101.jsonl` | 599af2a4b9b80d5c13480f67f13747757e0e37079f58d0a70a1bfc5427d4f908 |
| `after-2103.jsonl` | 5911c76f092b80a0ea9a41b1a3c78a5ddcf770f12c8b6527738d88077a77d82c |
| `after-2104.jsonl` | 9aa1f8555955186f1c5c0dd07cdfc567d2d96cc460c1e0e742c335c176a73024 |
| `after-2113.jsonl` | b902090e3f80c0ed4506f49bbcee5353af542c072029e0ab9f78aaacb52702b4 |
| `after-4102.jsonl` | 37c09b96869d90827d3e034614c6568e2630e4041c420dfcba4e033d7fe9d3d1 |
| `after-4103.jsonl` | e8b8430ca3464693ec561e76508a848754ba1cc7c28cdd168969c358429954eb |
| `after-4104.jsonl` | 2f3f644cf19db307a8f753b4dee512e4a051413c1f3c42703942a8d12fa20b68 |
| `before-2101.jsonl` | cec551200900b7dc431fa39ea73ca93376c49e598222248086b586f21400bd6e |
| `before-2103.jsonl` | 24c0e836f6bd7036ca89b9ef33f1f8d47148e1e9d7800b10b2267f8c3da23bfd |
| `before-2104.jsonl` | a36650742e99af69a0a4d1a66c187d3a8c441d9786d4a133edc5b28bf70adec1 |
| `before-2113.jsonl` | 18cf3437b1f8b2887646e61a10024d253187a9219d745b540ffbde4a1fb6c65b |
| `before-4102.jsonl` | 3b3c64b26035159db66013badb70d7fd7123e54938268b1b91500d38641dd54c |
| `before-4103.jsonl` | f1a4e7efb2c27a8d627b7acb233e8f67d1abf0adaefed3857c674b54258bf234 |
| `before-4104.jsonl` | efed7d95c87a368660720f2c85e967c6c01e76b8c5d888a40045371ff6a07891 |
| `money-after-4103.jsonl` | 60c9bb5e0002431a709dbb6a9ea04cb37c0a5776ec40228487d2d0163e45ef9e |
| `money-before-4103.jsonl` | e341fd3b75fc447ae53f33f275f3e45ba90c55e5553cba9c7ec5f1e9552161bb |
