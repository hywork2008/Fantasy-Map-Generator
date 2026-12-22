# 馬具を鞍職人の行に移す（H4、2026-12-20）

[arms-stockpile.md](../plan/arms-stockpile.md) §9.11 の判断 H4（案 A）。H5（延べ棒の無い市場）は案 A で、延べ棒の運びの課題でまとめて扱うので、ここでは変えていない。原因の調べは [horseshoe-shortfall-20261220.md](horseshoe-shortfall-20261220.md)。

## 1. 変えたこと

| 所 | 前 | 後 |
| --- | --- | --- |
| 職の行（`occupationalCalibration.ts`） | 鍛冶（`smithing`）: Tools・Arms・Harnesses・Horseshoes | 鍛冶: Tools・Arms・Horseshoes。鞍職人（`saddlery`、町1,000人に1〜5人）: Harnesses |
| 組合の領分（`guildKnowledgeTypes.ts`） | Harnesses: metallurgy | leather |
| 較正の行の業種（`craftDemandCalibration.ts`） | metallurgy | leather |

- 鍛冶の人物の技量で作る量に掛かる倍率（`smithingProductProgram.ts`）の「金具（transportFittings）」には、馬具を残した。馬具の鉄の金具は鍛冶の仕事とみるため。
- 職の行のテストを足した（`occupationalCalibration.test.ts`）。golden（browser・node）を更新した。

## 2. 走らせ方

- 観測・集計: [horse-owners-20261220/probe.mts](horse-owners-20261220/probe.mts)・[summary.mjs](horse-owners-20261220/summary.mjs)（同じ数え方）。36か月、3年目で比べる。条件は前と同じ。
- 前: H1・H2 の後（[horse-owners-20261220.md](horse-owners-20261220.md) の「後」の出力、地図 `measurement-maps-20261220-horses`）。
- 後: 今回の変更、地図を作り直した `docs/analytics/raw/measurement-maps-20261220-saddlery/`（町の数は同じ）。

| 地図 | SHA-256（measurement-maps-20261220-saddlery） |
| --- | --- |
| world-2101.fmg | aff2baec234b13ddab73e08da4a44895f04e27bd608991c512a0ea30d549f7eb |
| world-2103.fmg | 26beaf6f544cab9165c2b367ba771d45b566e092c86db9a744066d1754a80b31 |
| world-2104.fmg | 8696d115ba7eda3eea61ede04e4fb654a2853d2fc825d0af9b5d755b201405ad |
| world-2113.fmg | fe0a4dce9dbaa157bcc6dd0434eed4f117b5a7169117ee030e3f437fc6b9b7d3 |

## 3. 結果（3年目、前 → 後）

| 地図 | 蹄鉄 作った量（必要な量に対して） | 蹄鉄の値段（÷値） | 蹄鉄の在庫 | 馬具 作った量 | Tools 作った量 |
| --- | --- | --- | --- | --- | --- |
| 2101 | 1,748（66%） → 1,995（75%） | 2.17 (0.72) → 1.79 (0.60) | 16 → 37 | 300 → 309 | 1,908 → 1,974 |
| 2103 | 2,245（69%） → 2,480（77%） | 2.72 (0.91) → 2.77 (0.92) | 25 → 41 | 376 → 394 | 2,616 → 2,714 |
| 2104 | 1,675（65%） → 1,985（77%） | 2.75 (0.92) → 2.53 (0.84) | 34 → 46 | 336 → 345 | 2,594 → 2,539 |
| 2113 | 1,828（51%） → 2,567（72%） | 2.77 (0.92) → 2.29 (0.76) | 14 → 41 | 385 → 381 | 2,524 → 2,503 |

- 蹄鉄は +10〜+40% で、必要な量の72〜77%になった。馬具・道具・武具は揺れの範囲。
- 蹄鉄の在庫は少し増え（37〜46 lot）、値段は 2101・2104・2113 で下がった。
- Leather・Iron Ingot は揺れの範囲（Leather の値段は 2113 で 0.22 → 0.26）。
- 残りの不足（必要な量の約4分の1）は、§9.11 の調べで一番大きかった延べ棒の無い市場（H5、延べ棒の運びで扱う）とみる。今回は内訳を数え直していない。

## 4. 全量の出力

`docs/analytics/raw/saddlery-harness-20261220/`（Git 管理外。`before-*.jsonl` は horse-owners-20261220 の `after-*.jsonl` へのリンク）。

| ファイル | SHA-256 |
| --- | --- |
| after-2101.jsonl | 132ce497046b5308edc20d1d0f8c300a6afa61348f4dd53f743a7a29f5c135ac |
| after-2103.jsonl | dacc5a2407e8716b2bb312466b44d00f76bd7e0da104cb7110f1ab9e698ac17c |
| after-2104.jsonl | 37aa4bbf3055dd057072f02368a5959c2e4d8c0c09444e1070f191f9c08e182c |
| after-2113.jsonl | 360d1f931eae9a6c804e3756ea2864dff2472c2d2be3b0237019349dfef02f4e |
