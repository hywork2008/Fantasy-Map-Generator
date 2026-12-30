# 暮らしの不足のペナルティ P1 — 寒さの死の強さ（2026-12-30）

[living-shortfall-penalties.md](../plan/living-shortfall-penalties.md) の P1 の記録。老人の寒さの死の率を、年0.3の固定値（`COLD_ELDER_DEATH_RATE`）から、設定 `coldElderDeathRate`（既定0.1）に変えた。前は [P0 の記録](living-shortfall-p0-20261230.md)。

- 目安: 暖房の無い家で、冬の4か月が1 °C 寒くなる時の、年の死亡の増え方。史料の約2%（Lee 1981、二次の引用）の0.5〜2倍、つまり1〜4%に入ること。
- 地図: `world-2101` と `world-2113`（raw/measurement-maps-20261227-iron320）、36か月、平和、平年の天候。前と後は同じ地図・同じ月数。
- 1 °C あたりの値は、率と、計測した3年目の年齢の割合・普段の死から計算した。寒い冬と普通の冬を走らせ比べたものではない。

## 結果（3年目）

| | `world-2101` 前 | 後 | `world-2113` 前 | 後 |
| --- | ---: | ---: | ---: | ---: |
| 1 °C あたりの年の死亡 | +10.8% | **+3.6%** | +9.3% | **+3.1%** |
| 0 °C の4か月を暖房なしで過ごした年 | +195% | +65% | +167% | +56% |
| 寒さの死（人） | 393 | 136 | 1,205 | 321 |
| 寒さの死（千人あたり） | 0.363 | 0.126 | 0.878 | 0.234 |
| 寒さのあった町 | 56 | 56 | 85 | 78 |
| 寒さの死のうち、入りが代金以上の町の分 | 64% | 64% | 96% | 95% |

- **終わりの条件を満たした。** 2枚とも1〜4%に入る。ほかの3枚は、P0 の値（+7.7〜11.0%）を3分の1にすると+2.6〜3.7%になる。
- 巻き添えは小さい。3年目の町の人口は+0.01%と+0.10%、町の家の財布・町の金庫・衣服・毛布・食料と薪の代金の違いは、どれも1%未満だった。
- `world-2113` の寒さの死は、3分の1（約400人）よりも減った。寒さのあった町も7つ減っている。理由は調べていない。
- 前と後の寒さの差は、老人・子供・大人の比（1 : 0.5 : 0.1）を変えずに出たもの。この比の史料は確かめていない。

## 確かめ

- golden は365日目だけ変わった。既定値を一時的に0.3に戻すと、前の golden と完全に一致した。

## 再現

```sh
E=docs/analytics/raw/measurement-maps-20261227-iron320
FMG_CONFLICT_AUTONOMY=peace npm run measure:maps -- --probe docs/analytics/living-shortfall-p0-20261230/probe.mts \
  --out docs/analytics/raw/living-shortfall-p0-20261230 --prefix p1- $E/world-2101.fmg $E/world-2113.fmg
node docs/analytics/living-shortfall-p0-20261230/summary.mjs docs/analytics/raw/living-shortfall-p0-20261230/p1-2101.jsonl
```

| ファイル | SHA-256 |
| --- | --- |
| `p1-2101.jsonl` | 79dba6a2f6f3c623a8df6eeab68e6febb150ad027f0ee607c372dbb8dcfe242a |
| `p1-2113.jsonl` | d8d80250c479963b75fc5d6e7915a11a452344862d475801a0bd87deae2c5909 |
