# 計測に使う地図の作り直し（2026-12-17）

[labor-per-good.md](../plan/labor-per-good.md) §11 の1。羊の目標（`sheepPerRuralPerson`）の新しい地図での既定を1.3から3.5にしたので（同 §10.7）、計測に使う4枚の地図を今のコードで作り直した。地図を作った時の家畜（`settleWorldBirthHerds`）は地図を作る時に1回だけ置かれ、保存した地図を読む時には置き直さないため、前の地図は1.3頭の時の羊から始まる（[wool-herd-20261217.md](wool-herd-20261217.md) §4）。

## 1. 地図

- 置き場所: Git 管理外の `docs/analytics/raw/measurement-maps-20261217/`。前の地図（`docs/analytics/raw/ship-value-sv3/maps/` など）は、それで作った記録と比べる時のために残す。
- 作り方: `npm run fmg:small -- docs/analytics/raw/measurement-maps-20261217 --scope world --seed <seed> --local-storage docs/analytics/barilla-20261108/storage-warm.json --wait-extensions`。コードは 136005eea。2101・2113 は [wool-herd-20261217.md](wool-herd-20261217.md) §4 で作ったものを写した。
- 町・市場・陸のセルの数は、4枚とも前の地図と同じである。

| 地図 | 町 | 市場 | 陸のセル（`packLand`） | SHA-256 |
| --- | ---: | ---: | ---: | --- |
| world-2101 | 378 | 16 | 1,905 | e6efd0b7697b38e28beafb0217fefceba1324eacdc76e84d28cc0968df746f82 |
| world-2103 | 687 | 26 | 3,546 | 45b95cbbf23fdafcc28a7a3e7bd1f14351a07b5af9907978ad1a2557aff57b5c |
| world-2104 | 654 | 27 | 3,487 | c06ccc27312370a3b85181585c9b408c09e7d363aa1c25dee83adeb1ae1e3843 |
| world-2113 | 565 | 25 | 3,311 | 901bd04173e8e26be58f628cfd6eca947d1379f46e5beb1c52ef7aa7ca68497f |

読み込んだ直後の家畜（[birthSheep.mts](wool-herd-20261217/birthSheep.mts)、百万頭、カッコは目標）:

| 地図 | 羊 | 牛 | 馬 |
| --- | --- | --- | --- |
| world-2101 | 25.3（26.7） | 4.85（5.04） | 1.40（1.44） |
| world-2103 | 34.0（39.1） | 6.43（6.99） | 1.81（1.97） |
| world-2104 | 29.3（35.1） | 5.80（6.50） | 1.65（1.86） |
| world-2113 | 32.2（37.8）※ | 6.05 | 1.68 |

※ world-2113 は読み込んだ直後を数えておらず、[wool-herd-20261217.md](wool-herd-20261217.md) §4 の1か月目の終わりの値（目標は羊だけ）。

羊は目標の84〜95%、牛は89〜96%から始まる。どちらも牧草地と羊飼いで養える数に置かれる。

## 2. 土台の観測（L3 の後、12か月）

L4 の前と比べる土台として、L1〜L3 と同じ観測を走らせた。

- 観測: [laborProbe.mts](labor-l2-20261217/laborProbe.mts)。`MAPS=docs/analytics/raw/measurement-maps-20261217 bash docs/analytics/labor-l2-20261217/run.sh <raw> base '{}' 12 2101 2103 2104 2113`。1枚 109〜280秒で、前の地図と同じくらいである。
- 集計: [analyze.py](town-craft-gap-20261215/analyze.py)（[summary-base.json](measurement-maps-20261217/summary-base.json)）、[homeTextiles.py](labor-l1-20261217/homeTextiles.py)（[home-textiles.json](measurement-maps-20261217/home-textiles.json)）。7〜12か月目の平均。

前の地図での L3 の後（[labor-l3-20261217.md](labor-l3-20261217.md)）との比べ:

| | 2101 | 2103 | 2104 | 2113 |
| --- | --- | --- | --- | --- |
| 町の工房の働き（前の地図 → 新しい地図） | 24.8 → 26.0 | 22.9 → 23.7 | 22.3 → 23.2 | 24.4 → 26.6 |
| 町の繊維の工房 | 11.1 → 12.0 | 10.2 → 10.8 | 10.2 → 11.1 | 10.9 → 12.4 |
| 農村の家で作った衣服（ロット） | 222 → 241 | 297 → 341 | 260 → 307 | 302 → 366 |
| 農村の家で作った毛布（ロット） | 39 → 137 | 15 → 217 | 12 → 118 | 28 → 163 |
| 農村の家の働いた人手 | 108,087 → 133,334 | 138,877 → 183,302 | 120,320 → 159,871 | 140,958 → 195,739 |

- 羊が目標近くから始まるので、家の毛布は前の地図の3〜14倍に戻った。L2 の時点（前の地図で 203〜289ロット）よりは25〜53%少ない。衣服の量が L3 で増えた分、羊毛はまだ毛布まで足りない。
- 町の工房の働きは約1〜2増え、そのほとんどは繊維である。

## 3. 全量の出力

Git 管理外の `docs/analytics/raw/measurement-maps-20261217/base/`。SHA-256:

| ファイル | SHA-256 |
| --- | --- |
| base-2101.jsonl | 14f0eb20fd7e079e9e1855946488393e57f0200c3317d7138332fe2b85713fd0 |
| base-2103.jsonl | 53112b31a86df064cc56e796d4574ec02c2e6638905457972b21a3fccb4c0c03 |
| base-2104.jsonl | fa0f8a7745f6aca2d92f73506495c54f42c9725b4a5df7c9d408d259a7864343 |
| base-2113.jsonl | 763d5a1aec0b471534e5234c267f0729b73c8ef68f3de7de0803ad294da63872 |
