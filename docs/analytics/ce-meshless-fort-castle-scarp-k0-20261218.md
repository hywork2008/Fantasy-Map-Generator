# 城を頂く山のテーブル化 K0 の計測（2026-12-18）

- 設計書: [ce-meshless-fort-castle-scarp.md](../plan/ce-meshless-fort-castle-scarp.md) §9・§11 の K0
- 全量: [ce-meshless-fort-castle-scarp-k0-20261218.json](./ce-meshless-fort-castle-scarp-k0-20261218.json)（49 KB、SHA-256 `dbfbffa0794e91c6bba50bcb8372a730246e62bfc0dacc3aa2bb16c0482c33b0`）
- 計測: `src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts`（環境変数 `CE_FORT_SCARP_OUT`、seed の数 `CE_FORT_SCARP_SEEDS`、既定 2）
- 生成は変えていない。今の生成のベースラインである

```sh
CE_FORT_SCARP_OUT=docs/analytics/ce-meshless-fort-castle-scarp-k0-20261218.json \
  npx vitest run src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts
```

## 1. 測ったもの

- 独立生成の砦 60 枚: 地形 10 種（`spur-fort`・`summit-crag`・`ridge-crest`・`crag-and-tail`・`mesa`・`pinnacle`・`escarpment-edge`・`cuesta-crest`、川あり `river-bend`、海岸あり `coastal-headland`）× 比高の段階 3 つ（`hill`・`upland`・`mountain`）× seed 2 本（`scarp-<地形>-<段階>-<0|1>`）。人口 250、`Relief scale` 1、時代 `highMedieval`、生成範囲 1,200 m。
  - 生成エラー 1 枚: `scarp-river-bend-mountain-1`（`geometry:fmg-road:3:2:width-fold`）。切岸と関係なく、今の生成で起きる。
- 城壁の外の地面（59 枚）: 外周の城壁（`feature:castle:curtain`）の線を 4 m おきに読む。城壁の足元の高さは線から 2 m 内側の地面。城門（登城路が城壁を出る所）から 12 m の点と、外 10 m が水の点は数えない。
  - `flatBermShare`: 外 10 m の地面が足元より 3 m 以上低くない点の割合
  - `higherOutsideShare`: 外 10 m の地面が足元より 0.5 m 以上高い点の割合（K0 で足した指標）
  - `dropAt10/20/40`: 足元 − 外 10・20・40 m の地面
  - `scarpDistance`: 外へ 1 m ずつ進み、2 m の間の勾配が初めて 35° を超える所か水際までの距離（200 m まで）
- 登城路（`feature:castle:approach`、JSON の `wayUp`）: 城壁を出た所から 2 m おきに地面を読む。
  - `travelToNet`: 上り下りの合計 ÷ 高低差
  - `climbAgainstMeters`: 城門から麓へ下る向きで、逆に登る量の合計
  - `reversals`: 1 m 以上の上り下りが向きを変えた回数
  - `maxGrade10m`: 10 m の間の最大勾配。`gate60Grade`: 城門から 60 m の 2 m の間の最大勾配
- 切岸と堀切の削った量（`cutVolumeM3`・`maxCutMeters`）と城壁の内側の変化（`innerChangeMeters`）は、切岸の土工が無い K0 ではすべて 0。

## 2. 城壁の外の地面（組ごとの中央値）

| 組 | 枚数 | 外 10 m が 3 m 未満しか下がらない | 外 10 m が足元より高い | 落差 10 / 20 / 40 m 先 | 崖までの距離 | 崖まで 40 m 超 |
| --- | --- | --- | --- | --- | --- | --- |
| メサ・尖塔・川・海以外の丘 | 12 | 79% | 43% | 0 / 0 / 8.1 m | 36 m | 44% |
| 同 高地 | 12 | 75% | 45% | 0 / 0 / 5.2 m | 52 m | 75% |
| 同 山岳 | 12 | 76% | 43% | 0 / 0 / 2.6 m | 88 m | 86% |
| `mesa` | 6 | 96% | 31% | 0 / 0 / 0 m | 135 m | 91% |
| `pinnacle` | 6 | 76% | 15% | 0 / 10.7 / 78.6 m | 18 m | 5% |
| `river-bend` | 5 | 75% | 40% | 0 / 0 / 7.3 m | 37 m | 43% |
| `coastal-headland` | 6 | 80% | 51% | 0.6 / 2.6 / 7.1 m | 87 m | 97% |

- 1 枚ごとの `flatBermShare` は 42〜100%。設計書 §4 の基準（丘 20% 以下、高地・山岳 10% 以下）を満たす砦は無い。
- **城壁の外の地面が城の床より高い所が、城壁の 15〜51% ある。** 段（`CastleTier`）の床が丸い頂や扇形の斜面に切り込んで作られ、外周の城壁は段の床の縁を回るので、段の脇では城壁の外の自然の地面の方が高い。山頂の平らな面（崖縁の内側）が城の最上段の外まで続く所もある。城は山の上に建っているのではなく、山の頂に掘り込まれた形になっている。
- 設計書 §2 の使い捨ての検査は、城壁の線でなく城の区画（`features[feature:castle].boundary.outer`）の外から測っていたため、落差を大きく見ていた（10 m 先の落差の中央値 0.7〜1.8 m）。城壁の線から測った本記録の値の方が悪い。

## 3. 登城路（組ごとの中央値、§13 の次の設計書の参考）

| 組 | 上り下り ÷ 高低差 | 逆に登る量 | 向きを変えた回数 | 10 m の最大勾配 | 城門から 60 m の最大勾配 | 生成時間 |
| --- | --- | --- | --- | --- | --- | --- |
| メサ・尖塔・川・海以外の丘 | 1.08 | 2.4 m | 2 | 46% | 73% | 309 ms |
| 同 高地 | 1.06 | 3.6 m | 2 | 67% | 99% | 329 ms |
| 同 山岳 | 1.03 | 2.2 m | 0 | 87% | 157% | 658 ms |
| `mesa` | 1.06 | 7.4 m | 1 | 298% | 522% | 313 ms |
| `pinnacle` | 1.03 | 0.5 m | 0 | 116% | 143% | 317 ms |
| `river-bend` | 1.03 | 0.9 m | 0 | 49% | 88% | 997 ms |
| `coastal-headland` | 1.13 | 3.5 m | 2 | 47% | 65% | 367 ms |

- 向きを 2 回以上変える登城路は 59 枚中 24 枚、逆に 5 m 以上登る登城路は 16 枚。最大は `scarp-coastal-headland-mountain-1` の 56.6 m（3 回）、`scarp-river-bend-mountain-0` の 34.5 m、`scarp-mesa-upland-1` の 31.4 m。
- 城門から 60 m の 2 m の間で 500% を超える（ほぼ垂直の段差）登城路が 11 枚ある（`mesa` 3・`escarpment-edge` 3・`pinnacle` 2・`spur-fort`・`crag-and-tail`・`cuesta-crest` 各 1）。最大は `scarp-mesa-upland-1` の 1,433%。
- 生成時間は 1 枚 0.3〜1.0 秒。K3 の後の比較に使う。

## 4. 設計への反映

- 設計書 §2 の値は本記録で置き換え、§3 に「城の床が地面に掘り込まれる」原因（§3.6）を足した。切岸の `cap`（§7.1）は足元より高い地面も削るので、この形も切岸で直る。削る深さは、足元より高い分だけ深くなる。
- 次の段階は K1（山の形を城に近づける、§6）。
