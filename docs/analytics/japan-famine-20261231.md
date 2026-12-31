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

## 5. 再現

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
