# 農村の陶器と村の窯（2027-01-02）

[overstock-investigation-tasks.md](../plan/overstock-investigation-tasks.md) の T22。農家が使う陶器（`Ceramics`）と村の窯をモデルに足した。

条件: `world-2101` と `world-4106`（raw/measurement-maps-20270102）、36か月、平和、隊商の襲撃なし、平年の天候。「前」は [measurement-maps-20270102.md](measurement-maps-20270102.md) の基準の計測（コミット 78d1e82e5）。

## 1. 結論

1. **農家の陶器は、市場を通さず村の窯から届く形にした。** 量は1人 年1 kg（`ruralPotteryKgPerPerson`、新しい地図での既定1、仮の値）。売り手も買い手も農家で、農家の財布は市場ごとに1つなので、お金は動かない。
2. **町の陶器の4分の3も、村の窯が焼いて市場に売る**（`villageKilnTownShare`、新しい地図での既定0.75）。代金は農家に入る。残りは町の陶工が作る。
3. 3年目に農家の必要量は全て届いた。町が買う量の変化は1%ほどで、陶器の在庫は増え続けない。
4. ほかの品への影響は小さい。町の食料・衣服・毛布は1ポイント以内、家と国のお金は2%以内の動き（職人の組合だけ、`4106` で−4.7%）。
5. **陶器の値（1荷3 SP）が高すぎる疑いが強まった。** 王の買い物の記録では、水差し1個が約0.24ペンスで、今の値の元（1個1ペンス）の4分の1である。→ T42

## 2. 仕組み（`villageKilns.ts`、`settleVillageKilns()`）

- 毎月、値段を決めた後、町の工房が作り始める前に焼く。農家の分が先、町の分が後。
- 粘土は窯が自分で掘り、市場の粘土（`Clay`）を使わない。薪は市場の森から伐る。
- 焼ける量の上限は、粘土の採れる土地の余った手（`clayPits`）と、伐ってよい薪。手間は町の陶工と同じ（1荷 約14人日）に、粘土を掘る分を足す。
- 町の分は、市場の在庫が多い時の止め（`calibratedReserveFactor()`）に従い、市場の金庫が払える量まで。
- 粘土の採れない市場や、窯が足りない時は、町の陶工が残りを全て作る。
- 結果は市場ごとに `market.villageKilns` に残る。焼けなかった農家の分（`farmShortLots`）も記録する。

農家が町で買う形は採らなかった。史料では陶器の多くが村の窯から来ており、農家の町の予算（`ruralTownBudget`）は靴などで既に足りないため。

## 3. 史料と量

### 農家の量: 1人 年1 kg（仮の値）

- **Wharram Percy（ヨークシャーの村）の家の跡2か所**では、1300〜1400年に19個の器を保つのに362個より多くが要った（Green & Mair 2026、[The Past の紹介記事](https://the-past.com/news/science-notes-using-modern-economics-to-understand-the-past/)で確認。[論文](https://doi.org/10.1016/j.jas.2026.106524)の本文は読めていない）。村に窯は無く、器は外から来た。
- 計算: 年3.6個を家1〜2軒で割ると1軒 年1.8〜3.6個。1個1.5 kg・1軒5人と置くと、1人 年0.5〜1.1 kg。見つからない破片があるので、少なめの数である。1個の重さ、家の数、人数は仮定。
- 比べ: アメリカ南西部の Duckfoot 遺跡では、煮炊きの鍋だけで1軒 年5.3〜6.7 kg（[University of Arizona Press](https://open.uapress.arizona.edu/read/sedentism-and-mobility-in-a-social-landscape/section/4b6b7778-060c-4a57-af0c-f76473a8e04d)、検索の抜き書き）。1軒5人なら1人1.1〜1.3 kg。
- 町の1人 年2 kg（仮の値）は変えていない。
- 日本の量の史料は見つからなかった。鉄鍋と木の椀が多く使われ、甕は長く使われたので、少ない可能性がある。今は同じ1 kg としている。

### 村の窯の割合: 町の分の4分の3（仮の値）

- 中世のイングランドの窯は主に農村にあり、町の中の窯はまれだった。農村の陶工は多くが小屋住みの農民だった（[Jervis, *Antiquity*](https://www.cambridge.org/core/journals/antiquity/article/minoritarian-entrepreneurs-pottery-commerce-and-urbanisation-in-medieval-england-c-ad-12001350/0D0129C5E72DF6B02D3A2FE804E48F8E)、本文の約8割で確認）。割合の数字は無い。
- 0.75は、町の陶工の人数から出した。経済の表は町の1,000人に2人、CE の表（[occupations.csv](../plan/medieval-urban-calibration-targets/occupations.csv)）は0.5人で、村の窯が4分の3を作ると差が埋まる。CE の0.5人も仮の値である。

### 値段

| 記録 | 1個 | 出典 |
| --- | ---: | --- |
| 1268年、水差し1,000個を20シリング。Winchester までの運び賃5シリング | 0.24ペンス | Laverstock の窯の報告（[*Archaeologia*](https://www.cambridge.org/core/journals/archaeologia/article/abs/iithe-medieval-pottery-kilns-at-laverstock-near-salisbury-wiltshire/75D83B2ACD17767FFFC4518684867531)、検索の抜き書き） |
| 1264年、Kingston の水差し1,000個を21シリング5ペンス（運び賃込み） | 0.26ペンス | 検索の抜き書きだけで、2度目の検索では確かめられなかった |

- 今の値と同じ置き方（1個0.7〜1.5 kg）なら、1荷は約0.6〜1.3 SP になる。今の値3は2〜5倍高い。
- 王の大口の買い物なので、市で1個ずつ買う値段はこれより高かったかもしれない。
- 値は [castle-valuation-from-materials.md](../plan/castle-valuation-from-materials.md) の判断8で決めたものなので、ここでは変えていない。

## 4. 前後の比べ（3年目、前 → 後）

| | 2101 | 4106 |
| --- | --- | --- |
| 陶器を作った量（荷、農家の分を含む） | 4,476 → 20,049 | 5,018 → 33,092 |
| うち町の工房 | 4,476 → 約1,100 | 5,018 → 約1,250 |
| 町が買った量 | 4,554 → 4,502 | 4,893 → 4,894 |
| 年末の在庫（1・2・3年目） | 359・498・459 → 592・693・712 | 41・100・244 → 70・76・96 |
| 1荷の値段（SP、年の平均） | 1.57 → 1.22 | 2.50 → 2.99 |
| 農家に入った代金（SP） | 0 → 4,451 | 0 → 9,457 |
| 農家の財布 | −0.2% | +0.7% |
| 町の家の財布 | −1.9% | +0.2% |
| 職人の組合の蓄え | −1.9% | −4.7% |
| 品の付加価値 | +0.5% | +3.4% |
| 町の衣服 | 93.1 → 93.8% | 99.3 → 99.0% |
| 町の毛布 | 95.5 → 96.5% | 必要量なし |

- 町の工房の量は、半年分の記録を2倍した概算。
- 日本の付加価値の増えの大部分は、新しく数えた農家の陶器（約2.8万荷 × 3 SP）である。陶器の値が高いため、大きく出ている。
- 村の窯の手間は `2101` で月に約2.3万人日（約1,100人分）で、焼ける量の上限の約4%にとどまる。
- 煉瓦（`Brick`）の作る量は1%以内の動き。
- `4106` の銅（+35%）と綿（+37%）の値上がりは、村の窯の直接の効きではなく、取引と織りの材料が別の道に分かれたため。陶器の値段の差の元と合わせて [pottery-copper-cotton-20270102.md](pottery-copper-cotton-20270102.md) に記した。
- `2101` の1年目は、醸造が陶器を先に多く使い、町の家が買えた分が3,300 → 2,915荷（−12%）に減った。2年目は−1%。
- `2101` の校正の表で、幅の外に全て出た行は無い。

## 5. 確かめていないこと

- **ほかの5枚**（`2103`・`2104`・`2113`・`4103`・`4105`）。効きが小さいため、ヨーロッパと日本を1枚ずつにした。
- 粘土の採れない市場での動き。`2101` では、全ての市場に粘土の土地がある。
- `2101` の4年目より後の在庫。増え方は年101 → 19荷に縮んでいる。
- 経済の表の町の陶工（1,000人に2人、`occupationalCalibration.ts`）は変えていない。

## 6. 再現

出力は raw/village-pottery-20270102/（Git 管理外）。`run.sh after 36 <地図>` が36か月の計測、`m12/` は12か月の試し（持ち越しの仕組みを外す前のコード）、`kilns.mts`・`kilns.py` は市場ごとの窯の記録（同じく前のコード）、`short.py`・`cmp.py`・`calib.py` は集計。golden 3つと、ヨーロッパの基準値（`__baselines__`）2つを更新した。

| ファイル | SHA-256 |
| --- | --- |
| `after/basket-2101.json` | 6ac8206d34e053caf4bec6874015e8edf0c6b071d727ae189957306d8556451b |
| `after/basket-4106.json` | f2c585c5fb5440f25558a91b6c9320c4c186a620f43d0a8187d2e8bb72d3a036 |
| `m12/basket-2101.json` | 501dabeb8dfd52adeb4d0e7f79c87b42fadaeb48485084259a3aca8ca8a557e6 |
| `m12/basket-4106.json` | c84d4b845a5ab71e5624c819352a467bec49248ec366507f39b289743dcea61b |
| `kilns-2101.json` | 80a2b31d1abef8b99edfe5e13031792179b291376ac3b7dd2c66775fe5d5b2c9 |
| `basket.mts` | 77721ce676aed72c2e3037cbfaf0f2823126087bec510a1a03e80ed8b5d87227 |
| `kilns.mts` | f2a3dcb7091f75d80742361e72fbe44d87d57efa9d8a45ef383d14cae1cbbe78 |
| `trial.mts` | de9c4dd518382d1c7d324a18e717a798f4018575c4b14d3c459014d276ad5b01 |
| `calib.py` | e6b164494198a80ec4ef0380cee4ba416bf0e24952ec75bc74728ac8157a0319 |
| `cmp.py` | 25678b1b7dc3a0c771c9cd23eec5950d1f82a30dfef764346b8e2b0fa59c3648 |
| `kilns.py` | 69288ac12034ce8b8cc922f43c5b6e6a03c93c186cd2ef8b028e4b7c17daf2bf |
| `short.py` | f99f4a1bc2a747dc0cdac47109c5b7c4605f821e82bb7e8d1f445c00eaef1609 |
| `run.sh` | 2ac251417f1defe80536174766b688e2cc2c045a7ce40c8d02a74f04b5dae006 |
| `changes.diff` | 22407c3b0b53123f0bf1b7c5845021758d639ce2bd4723bf52bffd8c9393e571 |
