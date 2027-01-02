# 計測用の地図の作り直し（2027-01-02）

乳の出方、冬のチーズ、副産物の値付けなどの変更（[farm-leather-20270102.md](farm-leather-20270102.md)、[farm-cheese-20270102.md](farm-cheese-20270102.md)）の後、計測用の地図を同じ種で作り直し、36か月の基準の計測を取った。コードはコミット 78d1e82e5。

**これからの計測は、この組と `run/` の出力を「前」に使う。**

## 1. 地図

置き場所は raw/measurement-maps-20270102/（Git 管理外）。作り方は [economy-calibration-loop.md](../tools/economy-calibration-loop.md) §4.2。

- ヨーロッパ: `world-2101`・`2103`・`2104`・`2113`。日本: `world-4103`・`4105`・`4106`。
- 町・川・市場の数は、7枚とも前の組と同じ。
- 乳の「伝統」の量（`dairyTraditionLitersPerHead`、市場の平均）は、ヨーロッパで1人年97〜100 L。前の `2101` は118 L だった。始めに消す補正は、もう要らない。
- 日本の3枚は、東北に自分の市場がある（`north-market.mts` で42%・99%・58%。条件は40%以上）。
- 市場の設定は、地図で変えた時だけ保存される。この組は保存しておらず、いつもコードの既定で動く。既定を変えた後に「前」を測り直す時は注意する。

## 2. 基準の計測（36か月、平和、隊商の襲撃なし、平年の天候）

`run.sh run 36 <地図>`。2枚ずつで、合わせて約60分。

- 校正の表（`calib.py run`）で、幅の外に全て出た行は無い。
- 食べたチーズは必要量の96〜97%、付加価値は前の地図との差が0.7%以内。
- 鉄の値段は `2103` で史料の1.76〜1.89倍（前の地図で1.58〜1.71倍）。幅の中だが、上の端に近い。
- **前の地図と変わった点:** ヨーロッパの穀物の余りと傷みが減った（`2104` の3年目で余り689 → 466千、傷み317 → 146千ロット）。収穫は約2〜3%増え、食べた量は同じ。前の組は、農家の持ち越しの変更（[great-famine-mortality.md](../plan/great-famine-mortality.md) G1）より古く、多い蓄えで始まっていたためとみられる。
- `2113` の釘が前の地図より32%、蹄鉄が19%高い。`2103`・`2113` の陶器は19〜29%安い。理由は調べていない。

## 3. SHA-256

| ファイル | SHA-256 |
| --- | --- |
| `world-2101.fmg` | a407df4d8eeae953b6d45134043a9d9e9f2ac88881c9d57aabb4cc3ce255f969 |
| `world-2103.fmg` | 42a4a36bc5e7091f54d6ce38c929f384aaa598f93a6b22f8c8537a198d11c03b |
| `world-2104.fmg` | 8aa7d111e9911a0ec2d13c94336d45e534015e064beb58e8e1974593abd05995 |
| `world-2113.fmg` | cc871f927a5d2884166a610926b0eecbade9a933cc84805f601b49ecb933277c |
| `world-4103.fmg` | 91c628a83ac8fc4c0d7cfb750b16c962808f340bf6a94afbdc4b9ae9bdf3e7a3 |
| `world-4105.fmg` | 08b28469b56d985d4f96891a8dc4872636b4eab646977d9d35b1849ed37f3725 |
| `world-4106.fmg` | 260c362ab4ca726b443e87abf8e08803fe9cc6fa03f3c1ab803ad8b741ee4ec6 |
| `run/basket-2101.json` | 9eb734b74c1e5118e7ed0ff970b75105094f2eea20534f76888a48e04cad5f55 |
| `run/basket-2103.json` | ea7ca91773242676bba4d37933f6b3ef622e666a22b3a3da9bf3554173a1bd9f |
| `run/basket-2104.json` | 5df67c169031643fadf38385f17cf7b4a456b10146b3ae3f2ec74465a655ecb9 |
| `run/basket-2113.json` | c05d17a1801a2ed6a0094e8f00825edb848aca175139cf0f9447ecee0b742a08 |
| `run/basket-4103.json` | 20b7c2de1ed0d913cf94645c756f8212b7bfbbdaa4a6ea52ca28a4afe4f75189 |
| `run/basket-4105.json` | a139f4ee6dcb6cd79ac0a084b4ad47185e92c09dd92b3532ac0fb7b5ac338bf6 |
| `run/basket-4106.json` | e812552885108f64e12b967571dc5a1590621c47511c5065f4c26499cbd3291b |
| `basket.mts` | 77721ce676aed72c2e3037cbfaf0f2823126087bec510a1a03e80ed8b5d87227 |
| `check.mts` | d77a7c4aab15241a387200c9ba013d9538d5a3d56cfbccda8ad0fcb41e88f35f |
| `trial.mts` | de9c4dd518382d1c7d324a18e717a798f4018575c4b14d3c459014d276ad5b01 |
| `calib.py` | e6b164494198a80ec4ef0380cee4ba416bf0e24952ec75bc74728ac8157a0319 |
| `cmp.py` | 25678b1b7dc3a0c771c9cd23eec5950d1f82a30dfef764346b8e2b0fa59c3648 |
| `run.sh` | 0d07fec1ee20f2660cddad7454280b920474367ec8bf8ba3c8ad2168d1ecd8a6 |
