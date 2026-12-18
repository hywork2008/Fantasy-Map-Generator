# 計測に使う地図の作り直し（2026-12-18）

[labor-per-good.md](../plan/labor-per-good.md) §10.14。地図を作る時に、農村の家が6か月分の羊毛を取り置いて始まるようにした（`settleStartHomeWool`、[start-provisioning.md](../plan/start-provisioning.md) §6.8）。衣服の量の既定（`woolWardrobesPerAdultYear`）も0.75から0.625にした。地図を作る時の初めの在庫は保存した地図を読む時には置き直さないので、計測に使う4枚の地図を今のコードで作り直した。

## 1. 地図

- 置き場所: Git 管理外の `docs/analytics/raw/measurement-maps-20261218/`。前の地図（`docs/analytics/raw/measurement-maps-20261217/`）は、それで作った記録と比べる時のために残す。
- 作り方: `npm run fmg:small -- docs/analytics/raw/measurement-maps-20261218 --scope world --seed <seed> --local-storage docs/analytics/barilla-20261108/storage-warm.json --wait-extensions`。コードは cd77b041d に §10.14 の変更を入れた作業の木。
- 町・陸のセルの数は、4枚とも前の地図と同じである。

| 地図 | 町 | 陸のセル（`packLand`） | SHA-256 |
| --- | ---: | ---: | --- |
| world-2101 | 378 | 1,905 | 2297c0dbf1316ba4faa935b0417dac1263df601d37f31f1767e4c4d99b30e9eb |
| world-2103 | 687 | 3,546 | 354ecbb1ba708adae3b032c8291a05bed54fea16c961afb8f940776de1407610 |
| world-2104 | 654 | 3,487 | 4af197ed858eb37ea35270ef4bb9816e13ced86900799c8ed97f337f56274422 |
| world-2113 | 565 | 3,311 | 839b4e51fe9ece6201018109b9a1df43b7ca86e54e80afe7d2bd123ac47130dc |

- world-2101 を読んだ直後の家の取り置きの羊毛（`homeWoolStock`）は2,719ロットで、家の羊毛の月の必要量（453ロット）の6.0か月分である。前の地図は0だった。
- 計測の結果は [n5-materials-20261218.md](n5-materials-20261218.md) §6.2。

## 2. もう一度の作り直し（1組1.6 kg、2026-12-18）

毛の1組の布を4 kg から1.6 kg にした（[labor-per-good.md](../plan/labor-per-good.md) §10.15）。地図を作る時の家の取り置きの羊毛は家の羊毛の必要量から出すので、地図をもう一度作り直した。置き場所は `docs/analytics/raw/measurement-maps-20261218b/`、作り方は §1 と同じ。町・陸のセルの数は同じである。

| 地図 | SHA-256 |
| --- | --- |
| world-2101 | 00208a7b2f3044311116b99dd2ec6601b56dacb91170c9e9e5934d77cdcb29d7 |
| world-2103 | 7add15e4d2c82cc523380d3775acfb7fb9a93b15c176feb157cbbc3b8e5f58bf |
| world-2104 | a5ece1a428ceb269a3f8a6b1b83a3521d9769be043b93880b019478e3c478f66 |
| world-2113 | f09ab9f789b9ec0cd2dfa563d1f0378762f4321400a83e7a0048a4f20d66a814 |

- world-2101 を読んだ直後の家の取り置きの羊毛は889ロットで、家の羊毛の月の必要量（148ロット）の6.0か月分である。
- 計測には、これからはこの4枚を使う。

