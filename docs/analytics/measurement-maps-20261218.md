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

## 3. 閉じた市場の羊（2026-12-18）

閉じた市場（羊毛を地図の外へ出す港を持たない市場）の羊を、地図を作る時にその市場の羊毛の必要量に合わせるようにした（[labor-per-good.md](../plan/labor-per-good.md) §10.21）。地図を作る時の群れが変わるので、地図を作り直した。置き場所は `docs/analytics/raw/measurement-maps-20261218d/`、作り方は §1 と同じ。§10.19 の値の出し直しも入っている。`measurement-maps-20261218c/` は途中の実装（倍率を羊の目標から出した版）で作ったもので、使わない。

| 地図 | SHA-256 |
| --- | --- |
| world-2101 | 536c420056defde133fc9d81dc0054a11dcc02be0895c476f15599053617ff4b |
| world-2103 | c2b63e3e168cb4d0cc907dab8dd8384ae0f49d5ce8534e6f3041aae78381110a |
| world-2104 | a786810bfa7be48921940d89dd12624ca55c5312f2c344ebdf0c07dd097b7abc |
| world-2113 | 481f166f4ddb79cf8a16f06962c07298c04965a886992fcbe7fd5d690ca4ed31 |

- 2113 の閉じた市場の羊は、市場22で548,694頭から490,541頭（−11%）、市場24で113,532頭から94,211頭（−17%）になった（作り直す前の地図との比べ、途中の版の地図で確かめた数）。港を持つ市場の羊は変わらない。
- 計測には、これからはこの4枚を使う。

## 4. 家の羊毛の不足を直した後（2026-12-19）

家の羊毛の不足の数え方と羊毛の商人の枠を直した（[labor-per-good.md](../plan/labor-per-good.md) §10.22）。家の羊毛の不足は地図を作る時の最初の生産にも効くので、地図を作り直した。置き場所は `docs/analytics/raw/measurement-maps-20261219/`、作り方は §1 と同じ。

| 地図 | SHA-256 |
| --- | --- |
| world-2101 | 85065d9282c608392154b5d7ae44640ea55ea668dd8ed8355f3ad2b1ac17bf3f |
| world-2103 | 8cc47644e78952df9f056265a1adc33aa8f4a0458acc4a7af32a5abb41939d9a |
| world-2104 | 6f9a207868181ba3698a7fcd3cf562363ef3c6100108e30c1ddd732b853ede32 |
| world-2113 | 2aa38a777c690135467d07875bbcb1a338f8efe8986b7b21db66f8c168f6429b |

計測には、これからはこの4枚を使う。


## 5. 閉じた市場の判定を直した後（2026-12-19）

閉じた市場の判定を「港を持たない市場」から「港へ羊毛を運べる取引の道を持たない市場」に改めた（[labor-per-good.md](../plan/labor-per-good.md) §10.24）。地図を作る時の羊の数に効くので、地図を作り直した。置き場所は `docs/analytics/raw/measurement-maps-20261219b/`、作り方は §1 と同じ（4枚を1枚ずつ。`fmg:small` は Vite の開発サーバーを1つしか起こせないので並べられない）。町・陸のセルの数は前の4枚と同じ。4枚とも閉じた市場は無くなった。

| 地図 | SHA-256 |
| --- | --- |
| world-2101 | 7c8873e2e4817971ab5a38cf672877f3c77a77b05d4aa7bfddd39bddaf27051e |
| world-2103 | a6670d40246ef2ee0fc15f2ca5920a7451372e9496b89bcb9544c0e50585da1b |
| world-2104 | b109fdee9c9d89a6972e28dc60fa38661e02da5c1afa0b00197e956772206278 |
| world-2113 | ae141f86744f763482038d379d8cb87b79b943e6565f232b2ee1093489c8ad1e |

計測には、これからはこの4枚を使う。
