# 経済の値を1つずつ動かした時の、全ての品の動き（2026-12-29）

[economy-causal-map.md](../tools/economy-causal-map.md) §6 の元になる計測。校正の前に、どの値がどの品まで届くかを見積もるために行った。

## 1. 結論

1. **影響の広さは、変えるもので大きく違う。** 必要量を変えると4〜33品、お金・雨・気温・農家の払いを変えると41〜62品が動く。
2. **鉄の品は、道具の量でまとめて動く。** 延べ棒の69%を道具が使う。道具を増やすと、釘の値段が25%上がる。釘を2倍にしても、ほかの鉄の品はほぼ動かない。
3. **見込みと逆に動くものが3つあった。** 延べ棒の値を上げると生産が16%減り、蝋燭の必要量を増やすと町の蝋燭の生産が97%減り、亜麻の衣服の必要量を増やすと亜麻の衣服の生産が10%減った。
4. 数の一覧は因果の地図の §6.2、品ごとの結果は [summary.json](economy-sensitivity-20261229/summary.json)。`npm run economy:impact -- <品>` でも出る。

## 2. 変えたこと

地図を読み込んだ直後に、1回に1つだけ動かした。名前は [probe.mts](economy-sensitivity-20261229/probe.mts) の `NEEDS` と `LEVERS`。経済のコードは変えていない。

- 必要量: 釘2倍、家の塩+50%、家の燃料+20%（`PER_PERSON_NEEDS`）、町の道具+50%（`townToolsKgPerPerson`、既定0.8）、靴+25%（`footwearPairsPerPerson`、既定1）、蝋燭+50%（`candleKgPerPerson`、既定1）、石とれんが+60%（`townMasonryKgPerPerson`、既定25。整数に丸めるので+50%にできない）、毛の衣服+20%（`woolWardrobesPerAdultYear`）、亜麻の衣服+20%（`linenWardrobesPerAdultYear`）
- 供給: 農村1人の羊−20%（`sheepPerRuralPerson`、既定3.5）、鉄鉱床の能力−30%
- 値とお金: 延べ棒の値+25%、木材の値+50%、賃金+20%（`wageSubsistenceMultiple`、既定5）、陸の運賃2倍（`landFreightPercentPerKm`、既定0.25）、農家が町へ払う割合0.3→0.5（`ruralTownPaymentShare`、既定0.3）、始まりのお金+25%
- 気候: 雨−20%、気温−2 °C
- ぶれを測る回: ピューター・ワインを買う家のワイン・教会の鉛の必要量を、それぞれ1%だけ増やした3回

## 3. 走らせ方

- 地図は `measurement-maps-20261227-iron320/world-2101.fmg` の1枚。農村723万人、町107万人。
- コードは bdb9e8cc1。平和、隊商の襲撃なし、平年の天候（`harvestVariability` 0）。
- 24か月、23回。1回約200秒、最大メモリ約1.5 GB。`measure:maps` で2枚ずつ。
- 標準の36か月より短い。同じ地図の同じ月どうしを比べるので、立ち上がりの揺れは両方に同じだけ入る。頭数や鉱床のように遅く効くものは、小さく出ている。

再現:

```sh
raw=docs/analytics/raw/economy-sensitivity-20261229; mkdir -p $raw/maps
# 動かす値はファイル名で渡す: world-<probe.mts の名前>-2101.fmg
ln -s "$PWD/docs/analytics/raw/measurement-maps-20261227-iron320/world-2101.fmg" $raw/maps/world-tools_up-2101.fmg
FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/economy-sensitivity-20261229/probe.mts \
  --out $raw/run --ext json --heap 1536 --months 24 $raw/maps/*.fmg
python3 docs/analytics/economy-sensitivity-20261229/summarize.py $raw/run --json docs/analytics/economy-sensitivity-20261229/summary.json
python3 docs/analytics/economy-sensitivity-20261229/summarize.py $raw/run --good Tools   # 1つの品の使い道と、作れなかった理由
```

## 4. 数え方

- 2年目（13〜24か月目）の合計か平均。式は [summarize.py](economy-sensitivity-20261229/summarize.py) の冒頭にある。
- 値段は、市場の中央値の「値段 ÷ 値」に値を掛けたもの。
- 作った量と使った量は、市場の間の移動を除く。
- 1年に作った量か使った量が、値で300未満の品は除いた。残りは99品。
- 動いたと数える線は、5%、ぶれの3回の一番大きい動きの2倍、19回の動きの中央値の2倍のうち、一番大きいもの。
- 中央値の線を足したのは、ぶれの3回だけでは足りなかったためである。足す前は、ワインの値段が、釘でも塩でも運賃でも約−10%と出ていた。

## 5. 確かめたこと

- **蝋燭:** 農家が自分で使う獣脂が年78,555 → 103,417樽に増え、町へ出る獣脂が29,862 → 4,929樽に減った。町の蝋燭に使えた獣脂は8,718 → 283樽。
- **雨:** ビールに使う大麦が27,980 → 14,897に減り、樽の生産も減った。

## 6. 確かめていないこと

- ほかの3枚の地図と、日本の地図。特に、鉄の少ない `world-2104` での鉄の品の取り合い。
- 3年目より後。
- 亜麻の衣服が減る理由。農村が作る亜麻布が20,599 → 18,589に減り、材料が足りなかった所までは確かめたが、農村の布が減る理由は見ていない。→ 農家の庭の亜麻が尽きるためだった（[town-linen-20261230.md](town-linen-20261230.md)）。
- 羊毛の衣服の必要量を増やすと、羊毛の生産（市場に出た量）が16%減る理由。農家が自分で使う分が増えたためとみられる。
- 2つの値を同時に動かした時の効き。足し算になるとは限らない。
- 地図を作り直した時の雨と気温の効き（バイオーム、始まりの家畜と在庫）。

## 7. 全量の出力

`docs/analytics/raw/economy-sensitivity-20261229/run/`（Git 管理外）。

| ファイル | SHA-256 |
| --- | --- |
| `base-2101.json` | 9d64dd84ca10bef4bc706e47242ea513ccc5a7d282b22760e120232f485f4136 |
| `candles_up-2101.json` | 358c351c212b550c4de15d0e67e3857c47fe4d538d6862738278328ca769c7f7 |
| `cold-2101.json` | 41cb42548e41e5e5dc07d79d371155dc3f33dca31f0734d6d7f1a529341f8622 |
| `freight_x2-2101.json` | 6b41c8007be00813a98cd824f7352b71ecfd13ac863eda00cbc6455c45525f90 |
| `fuel_up-2101.json` | 1cb3d04e0fe76383e901870d8dee59ef1cc0c5b4f044fa284f57c27fdbe53caf |
| `iron_ore_down-2101.json` | 59633a07fc2c4edbb282d45f05466bbb6dba310c3e76516a4580bae6d1535176 |
| `iron_value_up-2101.json` | 410c9feddc9afc338d61f113bb3781a0c979c1291e8d4267466560b836761fcb |
| `linenwear_up-2101.json` | b28be74a391fa412503ddb7322ccf184e6c2d70ceb7d32d2715cdb3aa1f53254 |
| `masonry_up-2101.json` | 761d8146c5d2f14165105bed8b0c7d7610e721d5d7b9b1c14ff4be7e164f5fc2 |
| `money_up-2101.json` | e26b43f1cf58e4473e31ac9e765c016b4288bee96fcf27821822027d0822b1cd |
| `nails_x2-2101.json` | cf773f59c85aa3d6e352296c7c052da02606d584235d1883b27db7b1946fc969 |
| `noise_a-2101.json` | 93f9dda2ffa598b238c1694f287f3ecbf8142802866999026e2189b0fa8ee7a2 |
| `noise_b-2101.json` | 83e7785a0471d10089a27e28b36d3bc3042bb52f0923f7e42087a033c000c90e |
| `noise_c-2101.json` | 63d4d21e9fea306882bcd02ae975b7ca35c85331bc5fd2305e05fac3c2037361 |
| `rain_down-2101.json` | 0de668a9ddbead5063901353a7a6b949203d792fe1ac9f60a964e24300f0d0dc |
| `salt_up-2101.json` | 5d09e83f900a6bc10ab110dfb639deca55a18e5e779675794ab12935b5063cbc |
| `sheep_down-2101.json` | c7a3578466ecb1a43c0be0652a3e9670fe3b85d3f6fb6663c1b9d6335bd06396 |
| `shoes_up-2101.json` | 88593f5f51280813f004b9349486b3dbf7a6dca0cc96574869d4d6f392635b12 |
| `tools_up-2101.json` | bb44bafbf55974d7cf9b1c85e458dcaf794a8a6f0f5297e8011a69b8ed33d8d8 |
| `townpay_up-2101.json` | b815ef1ac6751252b22248614610ba98af8505f483deefbdb441d19652a39e4f |
| `wage_up-2101.json` | dcf8fc692f680bd3fdffed028bebd6a1f2778f3ea133d1bd05dad7596190f879 |
| `wood_value_up-2101.json` | 0da7b4ae27a0f5244cc422bffd7cda4c5aea57788e55e0e02743da070f798219 |
| `woolwear_up-2101.json` | 817c1f876912556002ba59644e99090d4c69dc19bc8f492cb5fd4df9df82821b |
| `world-2101.fmg` | dbf70fc975b19ecab465e98e2e2188dc231d532828903dc8925dcce231beb2d5 |
