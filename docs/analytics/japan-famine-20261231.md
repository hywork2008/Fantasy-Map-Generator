# 日本の飢饉の死者を史料に合わせる — 計測（2026-12-31）

[famine-mortality-japan.md](../plan/famine-mortality-japan.md) の実装の記録。前は [ヨーロッパの記録](great-famine-calibration-20261231.md)。

## 1. 結論

1. **日本の3枚で、全ての条件に入った。** 75・53・90%の死者は合わせて12.2〜12.8%、町6.7〜7.1%・農村12.7〜13.3%。
2. 前は、町0.03%・農村17.1%（`4102`）。変えたのは、町に日銭で暮らす人（`townPoorShare`、日本の既定0.5）を分けたことだけである。
3. 平年と、ヨーロッパの結果は変わらない。

## 2. 前の日本の町が飢えなかった理由

前のコードの記録（`great-famine-final/`）から。財布は、食費の何か月分か（町の人の数で重み付けした百分位）。

| 地図 | 場面 | 月 | 1% | 10% | 50% |
| --- | --- | ---: | ---: | ---: | ---: |
| `2101` | 平年 | 36 | 0.7 | 2.2 | 7.0 |
| `2101` | 75・53・90% | 36 | 0.2 | 0.4 | 0.7 |
| `4102` | 平年 | 36 | 9.6 | 10.4 | 12.3 |
| `4102` | 75・53・90% | 36 | 0.6 | 2.3 | 5.2 |

町の家に入るお金と食費（`4102`、25〜36か月目、千人あたり）:

| | 平年 | 75・53・90% |
| --- | ---: | ---: |
| 食費 | -335 | -865 |
| 領主の支出 | +205 | +451 |
| 職人の賃金 | +116 | +296 |
| 大工の賃金 | +59 | +153 |
| 農家が町で使うお金 | +363 | +199 |

- 町の不足は42か月目の5.5%が最大で、全てお金の不足。在庫の不足は0。
- 財布がヨーロッパより厚い理由そのものは調べていない。賃金の倍率（`wageSubsistenceMultiple`、日本7・ヨーロッパ5）と、無い品（肉・毛布・ワインなど）の出費が無いことが候補である。

## 3. 結果

60か月、平和、2〜4年目の収穫を全ての国で同じにした。比べる元は、同じ地図の平年。

| 地図 | 場面 | 合わせて | 町 | 農村 | 町÷農村 | 3年目の死亡、町・農村 | 4年目の死亡、町・農村（千人あたり） |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `4102` | 70%が1年 | 0.23% | 0.26% | 0.22% | — | +10.9%・+9.8% | 18.9・19.0 |
| | 75・53・90% | 12.66% | 6.72% | 13.15% | 0.51 | +10.5%・+9.1% | 80.6・151.4 |
| | 60・40・90% | 24.64% | 20.39% | 24.99% | 0.82 | +37.5%・+57.0% | 228.5・289.5 |
| `4103` | 70%が1年 | 0.21% | 0.24% | 0.21% | — | +10.3%・+9.5% | 18.7・19.0 |
| | 75・53・90% | 12.78% | 7.07% | 13.26% | 0.53 | +9.5%・+8.4% | 83.4・152.5 |
| `4104` | 70%が1年 | 0.23% | 0.25% | 0.23% | — | +10.8%・+9.8% | 18.8・19.0 |
| | 75・53・90% | 12.22% | 6.92% | 12.70% | 0.55 | +9.8%・+8.5% | 81.5・146.8 |

- 死は4年目に集まる。5年目の死亡は、平年より8〜10%多い。60か月目には町+1〜2%・農村+3〜4%に戻る（3枚とも）。農村の人口は、60か月目でも平年より約12%少ない。
- 農村から逃げた大人は2,781〜2,862人（農村の0.02%）。
- 1年だけの不作では、飢え死には0。増えた死は弱った子供などの病気である。
- 町の飢え死には、全て日銭で暮らす人から出た。蓄えのある家の体の蓄えは、0.99より下がらなかった。

### 日銭で暮らす人の割合を変えた時（`4102`）

| `townPoorShare` | 75・53・90%、合わせて | 町 | 比 | 70%が1年、3年目の町 |
| ---: | ---: | ---: | ---: | ---: |
| 0（前） | 15.80% | 0.03% | 0.00 | 0.0% |
| 0.35 | 13.25% | 6.04% | 0.44 | +8.2% |
| **0.5** | **12.66%** | **6.72%** | **0.51** | **+10.9%** |
| 0.65 | 12.09% | 6.68% | 0.53 | +13.7% |

- 0.35〜0.65では、どれも条件に入る。割合を増やしても町の死者はほとんど増えない。町が買う量が減って値段が下がり、1人ごとの飢えが浅くなるためである。

### 平年

`4102` の変える前と後を60か月比べた。死亡・町の人口・財布・金庫・主食の値段の差は、どの年も0.1%以内。米の値段が平年では1.3倍を超えないので、決まりが働かない。

## 4. 確かめ

- `npm run typecheck` は報告なし。関係するテスト15ファイル・181件と、golden（node）と地域の表の2ファイル・6件が通った。goldenの値は更新していない。
- 新しい設定2つを、ヨーロッパの設定の基準（`europe-market-settings.json`）に足した。
- `npm run lint` は報告なし。

## 5. 町へ逃げる流民を入れた後

[設計書](../plan/famine-mortality-japan.md) §7。§1〜§4 の後に足した。平年と1年だけの不作は36か月、ほかは60か月。

| 地図 | 場面 | 合わせて | 町の住民 | 農村（流民を含む） | 逃げた人 | 町で死んだ流民 | 一番多い時、住民比 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `4102` | 70%が1年 | 0.20% | 0.24% | 0.20% | 7,493 | 1.2% | 0.5% |
| | 75・53・90% | 12.87% | 6.94% | 13.36% | 598,218 | 12.6% | 46.9% |
| | 60・40・90% | 24.93% | 20.63% | 25.30% | 1,057,435 | 20.9% | 85.7% |
| `4103` | 70%が1年 | 0.19% | 0.22% | 0.19% | 9,060 | 1.3% | 0.7% |
| | 75・53・90% | 13.00% | 7.34% | 13.46% | 620,671 | 12.7% | 47.7% |
| `4104` | 70%が1年 | 0.20% | 0.23% | 0.20% | 3,902 | 1.0% | 0.3% |
| | 75・53・90% | 12.40% | 7.15% | 12.87% | 561,572 | 12.3% | 41.1% |

- 70%が1年の割合は36か月目までの値で、§3（60か月目まで）より少し小さく出る。
- 流民は33か月目ごろから出て、44か月目に最も多くなり、45か月目にほぼ全員が帰る（75・53・90%）。
- 60か月目の死亡は、平年より町+1〜2%・農村+4%（75・53・90%）。
- 町の家が流民の食べ物に払った額は、60か月の合計で、町の食費の2.3〜3.0%。
- `4102` の平年は、流民の列を除いて、入れる前と36か月の全ての記録が一致した。
- 流民の死亡（`refugeeDeathRate`）が0.9の時、`4102` の60・40・90%は25.83%で、上限の25%を超えた。75・53・90%は13.21%だった（`japan-famine-flight/`）。0.5に決め直した。

確かめ: 関係するテスト（流民・逃散・食料台帳・人口動態・月の決算・設定）17ファイル・115件と、golden（node）が通った。`npm run lint` と `npm run typecheck` は報告なし。

再現: §9 の地図のリンクを使い、出力先を `japan-famine-flight2/` にした（`one` と `normal` は `--months 36`、`mild` と `famine` は `--months 60`）。まとめは `node docs/analytics/japan-famine-20261231/check.mjs docs/analytics/raw/japan-famine-r1 docs/analytics/raw/japan-famine-flight2 4102`。

## 6. 流民が運ぶ病気を入れた後

[設計書](../plan/famine-mortality-japan.md) §8。住民の「病気」は、流民が運んだ病気で死んだ人（12か月目の住民に対する割合）。

| 地図 | 場面 | 合わせて | 町の住民 | そのうち病気 | 農村（流民を含む） | 町÷農村 |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| `4102` | 70%が1年（36か月） | 0.20% | 0.24% | 0.01% | 0.20% | — |
| | 75・53・90% | 12.95% | 8.02% | 1.14% | 13.36% | 0.60 |
| | 60・40・90% | **25.11%** | 22.95% | 2.66% | 25.29% | 0.91 |
| `4103` | 75・53・90% | 13.08% | 8.41% | 1.14% | 13.46% | 0.62 |
| `4104` | 75・53・90% | 12.48% | 8.15% | 1.05% | 12.87% | 0.63 |

- 60・40・90%は、その時の仮の上限25%を0.11ポイント超えた。値は直さず、日本の上限を30%に上げた（ユーザーの決定、2026-12-31）。
- `4102` の平年は、36か月の全ての記録が前と一致した。golden（node）も通った。
- 70%が1年は `4102` だけを測った。流民が住民の0.5%しか出ないため。
- 出力先は `japan-famine-sickness/`。まとめ方は §5 と同じ。

## 7. 東北だけの不作

[設計書](../plan/famine-mortality-japan.md) §9。首都が北緯36.9度より北の国だけを不作にした（`FMG_STRUCK_NORTH_OF=36.9`）。`4102` は4か国・152万人、`4103` は7か国・266万人。

| 地図 | 収穫（2年目から、%） | 東北の死者 | 町 | 農村 | 人口、45・60か月目 | 東北の値段、3・4年目（平年比） | 東北の農村の不足、3・4年目 | ほかの地方の死者 |
| --- | --- | ---: | ---: | ---: | --- | --- | --- | ---: |
| `4102` | 75・53・90 | 0.11% | 0.03% | 0.11% | -0.1%・-0.1% | 1.14・1.16 | 0%・9% | 0.00% |
| | 65・10・100・70 | 8.40% | 0.57% | 8.81% | -7.2%・-8.2% | 1.24・1.28 | 5%・28% | 0.03% |
| `4103` | 75・53・90 | 6.37% | 5.17% | 6.44% | -5.5%・-6.2% | 1.69・1.76 | 5%・26% | 0.02% |
| | 65・10・100・70 | 24.38% | 16.80% | 24.85% | -23.9%・-24.0% | 2.08・1.97 | 24%・50% | 0.09% |

- 流民は元の土地ごとに記録していないので、上の死者に入れていない。町で死んだ流民は、東北の農村の人口の0.0〜1.2%。
- `4103` の東北の市場（人の99%が東北）は、値段が3.0倍で止まる（`staplePriceCeiling`）。
- 5年目の70%の影響は、60か月より後にも続くので、数えきれていない。
- 天保8年の作柄は110%だが、100%とした。

再現: `FMG_STRUCK_NORTH_OF=36.9` を付けて `mild` の地図を60か月走らせる。仙台藩の作柄は `FMG_HARVESTS=65,10,100,70`。まとめは `node docs/analytics/japan-famine-20261231/region.mjs docs/analytics/raw/japan-famine-r1 docs/analytics/raw/japan-famine-north-sendai 4103 mild`。

## 8. 日本の標準の地図を選ぶ

[設計書](../plan/famine-mortality-japan.md) §9.1。東北の農村の人のうち、東北の人が過半の市場に売る人の割合（作った直後）:

| シード | 4102 | 4103 | 4104 | 4105 | 4106 | 4107 | 4108 | 4109 | 4110 | 4111 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 割合 | 0% | **42%** | 0% | **99%** | **58%** | 0% | 27% | 0% | 12% | 0% |

| 地図 | 場面 | 合わせて | 町の住民 | 農村（流民を含む） | 60か月目の人口（東北） |
| --- | --- | ---: | ---: | ---: | ---: |
| `4105` | 75・53・90%、全国 | 12.32% | 7.97% | 12.69% | — |
| | 70%が1年、全国（36か月） | 0.19% | 0.22% | 0.19% | — |
| | 65・10・100・70%、東北だけ | 27.58% | 5.68% | 28.43% | -26.9% |
| `4106` | 75・53・90%、全国 | 13.81% | 9.25% | 14.20% | — |
| | 70%が1年、全国（36か月） | 0.20% | 0.27% | 0.20% | — |
| | 65・10・100・70%、東北だけ | 17.79% | 7.33% | 18.27% | -17.3% |

東北だけの行は、流民の死者を含まない（§7と同じ）。

校正の指標（3年目、平年。かっこは目標との比）:

| 指標 | 目標 | `4103` | `4105` | `4106` |
| --- | ---: | ---: | ---: | ---: |
| 人口（万人） | 1,430 | 1,461（1.02） | 1,442（1.01） | 1,431（1.00） |
| 1人あたりの耕地（ha） | 0.15 | 0.173（1.15） | 0.163（1.08） | 0.163（1.09） |
| 耕地1 ha の収穫（玄米 kg） | 1,380 | 1,115（0.81） | 1,191（0.86） | 1,186（0.86） |
| 1人の生産（玄米 kg） | 207 | 193（0.93） | 194（0.94） | 193（0.93） |
| 1万人以上の町（%） | 5 | 5.1（1.02） | 5.6（1.12） | 5.4（1.08） |
| 町の1日の賃金（玄米 kg） | 5.9 | 5.6（0.95） | 5.6（0.95） | 5.6（0.95） |
| 米の値段（SP） | 1 | 1.00 | 1.00 | 1.00 |
| 1人あたりの GDP（米 kg） | 343 | 305（0.89） | 304（0.89） | 302（0.88） |
| 第1次産業（%） | 77 | 61（0.79） | 61（0.80） | 61（0.80） |

町と農村の食料は、3枚とも100%届いた。塩・鉄・酒などの参考の指標は測っていない。

再現: 指標は [staples.mts](japan-iron-20261225/staples.mts) と [賃金の probe.mts](japan-wages-20261224/probe.mts)（読み込み先を1行直した）を `--prefix std-staples-`・`--prefix std-wages-` で36か月走らせ、`SEEDS=4103,4105,4106 node docs/analytics/japan-technology-calibration-20261224/targets.mjs docs/analytics/raw/japan-famine-standard/std`。

## 9. 再現（§1〜§3）

```sh
O=docs/analytics/raw/measurement-maps-20261231-japan; mkdir -p $O
for s in 4103 4104; do npm run fmg:small -- $O --scope world --seed $s \
  --local-storage docs/analytics/japan-staples-20261223/storage-japan.json --wait-extensions; done
R=docs/analytics/raw/japan-famine-r1; mkdir -p $R/maps
for c in normal one mild famine; do
  ln -sf "$PWD/docs/analytics/raw/measurement-maps-20261231-larder3/world-4102.fmg" $R/maps/world-$c-4102.fmg
  for s in 4103 4104; do ln -sf "$PWD/$O/world-$s.fmg" $R/maps/world-$c-$s.fmg; done; done
FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/great-famine-20261231/probe.mts \
  --out $R --months 60 $R/maps/world-{normal,one,mild,famine}-4102.fmg $R/maps/world-{normal,one,mild}-{4103,4104}.fmg   # 約17分
node docs/analytics/japan-famine-20261231/check.mjs $R $R 4102
```

割合を変えた計測は、`FMG_SETTINGS='{"townPoorShare":0.35}'` を付け、出力先を `japan-famine-poor-0.35/` にした。`world-4102` の地図のハッシュは[ヨーロッパの記録](great-famine-calibration-20261231.md) §6 にある。

| ファイル（`docs/analytics/raw/`） | SHA-256 |
| --- | --- |
| `measurement-maps-20261231-japan/world-4103.fmg` | c6ddfbb900ee641eff2de1208d60f240e5f6d8bce4283c19356266dfabec721c |
| `measurement-maps-20261231-japan/world-4104.fmg` | d7c743258321670202cc51e431cce2a8e6dfab5317b83dea9f0d4111228d79ac |
| `japan-famine-r1/famine-4102.jsonl` | 9725385902d5dbb5351889d72bfcf4f790dec45dc6b93d1f0d1550b77c225368 |
| `japan-famine-r1/mild-4102.jsonl` | 951f1b4c200a6e80db7f269534c321823098be6ffdaef037b80bee77599160a2 |
| `japan-famine-r1/mild-4103.jsonl` | 060c490ff95d23b8aaba2bd633da7b8a94ab2f0ad6b794805c0d3393b44ca6b5 |
| `japan-famine-r1/mild-4104.jsonl` | a97d212e2e449fccb4165d647088a1ed974780e3d39248f50c7f1d7c517a0e99 |
| `japan-famine-r1/normal-4102.jsonl` | 57eb027cf80e152272b6d0d7c462446305edadda659f1c8ec67f8328cdd0fbc5 |
| `japan-famine-r1/normal-4103.jsonl` | d84384c94c7c7c9f8eaf1922dca4e9783e826b02f1a916d254a0493d63b4cda4 |
| `japan-famine-r1/normal-4104.jsonl` | 2987889a526fd062ae3ca84c29a3ce3dd2d405966d8c572878f04c9ff31ed93f |
| `japan-famine-r1/one-4102.jsonl` | 2b2ce5708fec9ee91bd935c79c5bc630966b9d2a8f6d9d94915cde5968e282f0 |
| `japan-famine-r1/one-4103.jsonl` | 47ba9435667b189156746840a0d8e7db85dad435ee06c1718193d5dcc88a795f |
| `japan-famine-r1/one-4104.jsonl` | a32b6cdce16b331d1c373b2c3a943cb9cb71e4622865d6fe7c06b6c2157ccf08 |
| `japan-famine-poor-0.35/mild-4102.jsonl` | c963fc2da4007c17303bc4512467af4513f83ad4f02753af59448939da7a99b1 |
| `japan-famine-poor-0.35/one-4102.jsonl` | d4fc81b2b5cbbbc6828379ef2ebd580de59c00997023bb81103b12c692965156 |
| `japan-famine-poor-0.65/mild-4102.jsonl` | 27d6eb1abcd5110ad417a1a42e0cab3791a774f30b890aef1f76a1aeb6d84ecc |
| `japan-famine-poor-0.65/one-4102.jsonl` | 445013355fba5f757ed407032679a1f943a115398c91002aa18021d8d812d789 |
| `japan-famine-flight/famine-4102.jsonl` | 56571c7cc9a1b14cbc40b86a31167d4ab6ac7144c0cc86cf6771ac95744bc239 |
| `japan-famine-flight/mild-4102.jsonl` | de322949014c3f35f7ea019783c8bc1a6ca4ba4862b2081ceeea92e24ae4fd3c |
| `japan-famine-flight2/famine-4102.jsonl` | b184bea1224f0d3ab7bd069ae9aac59eaac8fe4201405c58ceb710de56a2a458 |
| `japan-famine-flight2/mild-4102.jsonl` | 0426e02ff2ad3488817b2ffab5c49a6bd8065df81315388e1f1102176fef8e6b |
| `japan-famine-flight2/mild-4103.jsonl` | 36e2e13f6a5fb1b34c6a537a418303355ba0f878cf2a33e6889ec8f6a26d2774 |
| `japan-famine-flight2/mild-4104.jsonl` | f2aa6fb59a4b76af9d542ec71512ff18f3de86739cbcbdfe8b3264485d307caf |
| `japan-famine-flight2/normal-4102.jsonl` | 2cc99a19005110e31edaf404f35341991f73027774d6dc51b706ee57d246d7aa |
| `japan-famine-flight2/one-4102.jsonl` | bf867d837b81f7e698979bf3035d305e05626fadd768379bd25c7a196683c074 |
| `japan-famine-flight2/one-4103.jsonl` | 038212799d2e9450bd76f1ed76acd294b74a038f7d1561d2fd8eaaf163f6a281 |
| `japan-famine-flight2/one-4104.jsonl` | 9bc5aceabea3b9eca09470247b1d00611b3113f03932ae788d2ab0b43929e604 |
| `japan-famine-sickness/famine-4102.jsonl` | 43d041f232a53d47f741c9542147348226ae1d375721fde403a57a980729d5b6 |
| `japan-famine-sickness/mild-4102.jsonl` | be184473a42b65395243a9441996d1efd6de3da9c044f579e93073305cc1db06 |
| `japan-famine-sickness/mild-4103.jsonl` | 9223dd86850d518d3380eef692d8a8b65f744810918295d34bb65b45197316bb |
| `japan-famine-sickness/mild-4104.jsonl` | cda94e07da745cd73d99631fad0f1ee33389b8cc6e5fec99495965715d57032d |
| `japan-famine-sickness/normal-4102.jsonl` | c5c229c09c05770032c8392ee7c0c12703963e7ae8e39c56f06cb30db232df7f |
| `japan-famine-sickness/one-4102.jsonl` | c2918b37de91607f606a28377ee30f5c8dd3d54525edc28c3c956d8246b93643 |
| `japan-famine-north-mild/mild-4102.jsonl` | 7dd508ccdf075900593eb8ad943e90cc100e3225834b5645bd14df3f703b4b99 |
| `japan-famine-north-mild/mild-4103.jsonl` | 522aafccfd392a1f7dab249959807681967f90685e1027b9e60dea0b031d2ae1 |
| `japan-famine-north-sendai/mild-4102.jsonl` | e55aac90773ffa42d9954f3ab75b9f5ab0af115b3350ace9df5549865ba41f02 |
| `japan-famine-north-sendai/mild-4103.jsonl` | 9170c5eebf208d8ba6fb23b938cc6cdeadef8385f427de27e9736947a03b7405 |
| `measurement-maps-20261231-japan-north/world-4105.fmg` | 358e1ee2e8d4749af7a3504fce9a78e224244ab5c5bfdf8029f7ad3f4ccf6196 |
| `measurement-maps-20261231-japan-north/world-4106.fmg` | 8c5e085e463ecab110c43230062fff1680a7016e1fcd5ae366af65aa863cfc5e |
| `japan-famine-standard/mild-4105.jsonl` | 88380336e519a3290f37d3181d6ccaa52c3c43c5d557d607f7b86552d82f4d1d |
| `japan-famine-standard/mild-4106.jsonl` | b385ba260945bf8efb01403b59400cb35dc0043efb9a173142757ffbe698a3d2 |
| `japan-famine-standard/normal-4105.jsonl` | df9fca8049edc361e9982b2f0ef316e1fc173d11027dd9096cbdb9d145471bc5 |
| `japan-famine-standard/normal-4106.jsonl` | 4dcc7d99579aa26e25df2ed883059b2f22cce18c00f8a4543cc8a1ccdefb25cf |
| `japan-famine-standard/one-4105.jsonl` | fa7b164b7806da88d172c0ca706aa00275deae92000e8e06856c258d1bfbd70d |
| `japan-famine-standard/one-4106.jsonl` | 194627f8df9e1c007b777a6c600a33ca6f4e92dc476f7018c0eeca90eccd640f |
| `japan-famine-standard/std-staples-4103.jsonl` | 9233b9538aa2fdde41116d28e92cdd3736ade21c7232bbc21233060b4a609788 |
| `japan-famine-standard/std-staples-4105.jsonl` | 9abc16209767fb98c4d3b8f21a541a9af1e1e72d71dcc2e3072d35ff3576199d |
| `japan-famine-standard/std-staples-4106.jsonl` | 7eb7d9e226a2e4952319f28826a24cd18e18d1d7eb7c1d7347cb00e39de98977 |
| `japan-famine-standard/std-wages-4103.jsonl` | 34de767f24c1755cd41a3f93c82eaa9d0ad313e5611514927a6f19fffe4d2e13 |
| `japan-famine-standard/std-wages-4105.jsonl` | 3ec15c2b182b13f694446b0332f8cd520410ad325e7bc4fb6fd56255a32cf221 |
| `japan-famine-standard/std-wages-4106.jsonl` | dc3c80a36675845183c1f973c8c468e02094ab8c706524e175a78d07225f336d |
| `japan-famine-standard/sendai/mild-4105.jsonl` | 2ce202eaaca9d9f3368852286c46fe728517226d3ec3ecf2e8eed38b2c084261 |
| `japan-famine-standard/sendai/mild-4106.jsonl` | 7cd775182efa2f9d4a0f3eda41e6481469535a0249af3c2ca69be57cee9b68a1 |
