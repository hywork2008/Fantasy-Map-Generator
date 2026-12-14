# CE meshless 砦の急峻な要害地形 H4 計測（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-steep-stronghold-relief.md](../plan/ce-meshless-fort-steep-stronghold-relief.md) §15・§21（段階 H4）
- 全量データ: [ce-meshless-fort-relief-h4-20261214.json](ce-meshless-fort-relief-h4-20261214.json)（38 KB、SHA-256 `e2073a96f3f4e07ac509097d5c18280ff0ab74072cd6e1d511339d258d68efda`）
- 計測したコード: コミット `49a32bb86`（`feature/unlimited-fort-steep`）の上の H4 の作業ツリー
- 比較の元: [H3 計測](ce-meshless-fort-relief-h3-20261214.md)

## 条件

- 経路・設定・シードは H3 と同じ 15 通り × 3 シード（`h3-<route>-<fortTerrain>-<population>-<0..2>`）の 45 本。`frameScale` は 1 だけ。
- 時代は `highMedieval`、`Relief scale`（`elevationRelief`）は既定の 1、生成範囲は 1,200 m。
- 再現コマンド（約 30 秒）:

  ```sh
  CE_FORT_RELIEF_H4_OUT=$PWD/docs/analytics/ce-meshless-fort-relief-h4-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH4Audit.cli.test.ts
  ```

  生成時間（`ms`）は実行ごとに変わるので、再実行した JSON の SHA-256 は一致しない。

## 指標の定義

登城路は城の門から出る道（`feature:castle:approach`）を 4 m おきに読んで測る。橋・高架（`vectorFortApproachPlan().viaduct`、`doc.connections.bridges`）の上と、門前の堀（`plan.ditch.footprint`）の中は飛ばす。

| 指標 | 意味 |
| --- | --- |
| `connected` | 登城路の端が、ほかの道から 3 m 以内にある |
| `maxGrade20` | 20 m 区間の勾配の最大 |
| `cartShare`・`muleShare`・`walkShare`・`stairShare` | 勾配が 10%・18%・35% 以下、それを超える区間の長さの割合 |
| `cliffSteps` | 4 m 以上の歩幅で読んだ勾配が 1.0 を超える所の数（崖を道が登る所） |
| `castleOnRockShare` | 城の区画のうち崖縁（`brow`）の内側の割合 |
| `curtainOnBrowShare` | 城壁の点のうち崖縁から 12 m 以内の割合 |
| `approachViolations` | 城門アプローチの規則の違反（`checkFortApproach`） |

`cliffSteps` は H4 の途中で、短い区間（曲がり角の丸めの数十 cm の弦）を 1 歩として読まないように直した。直す前は、地面の読み取りの数十 cm の段差を崖として数えていた。

## 結果（経路ごと、3 シード）

| 経路 | 本数 | つながった | 比高 (m) | 登城路の長さ (m) | `maxGrade20` | 石段の割合 | 崖を登る本数 | 岩の上の割合（最小） | 崖縁沿いの城壁 | 違反 | 生成 (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `standalone/auto/250` | 3 | 3 | 139.6 | 1136.4 | 0.639 | 0.05 | 0 | 0.998 | 0.067 | 0 | 246 |
| `standalone/spur-fort/250` | 3 | 3 | 92.1 | 771.9 | 0.249 | 0.011 | 0 | 1 | 0 | 0 | 69 |
| `standalone/summit-crag/250` | 3 | 3 | 90.7 | 616.2 | 0.26 | 0.006 | 0 | 0.983 | 0.167 | 0 | 73 |
| `standalone/ridge-crest/250` | 3 | 3 | 179.7 | 1329.6 | 0.683 | 0.058 | 0 | 1 | 0 | 0 | 316 |
| `standalone/mountain-pass/250` | 3 | 3 | 149.7 | 1281.5 | 0.713 | 0.057 | 0 | 0.996 | 0.056 | 0 | 162 |
| `standalone/escarpment-edge/250` | 3 | 3 | 100.7 | 1428.2 | 0.59 | 0.021 | 0 | 0.979 | 0.111 | 0 | 249 |
| `standalone/crag-and-tail/250` | 3 | 3 | 98.7 | 950.7 | 0.521 | 0.013 | 0 | 1 | 0 | 0 | 83 |
| `standalone/cuesta-crest/250` | 3 | 3 | 127.5 | 1088.8 | 0.59 | 0.033 | 0 | 0.987 | 0.083 | 0 | 128 |
| `standalone/mesa/250` | 3 | 3 | 116.7 | 942.1 | 0.477 | 0.011 | 0 | 1 | 0 | 0 | 128 |
| `standalone/pinnacle/250` | 3 | 3 | 201.3 | 1011.4 | 0.653 | 0.056 | 0 | 0.952 | 0.742 | 0 | 250 |
| `standalone/spur-fort/800` | 3 | 3 | 188.6 | 1338.9 | 0.515 | 0.029 | 0 | 1 | 0 | 0 | 710 |
| `river/river-bend/250` | 2 | 2 | 86.6 | 624.7 | 0.462 | 0.029 | 0 | 0.975 | 0.291 | 0 | 251 |
| `coast/coastal-headland/250` | 3 | 3 | 127.9 | 464.9 | 0.769 | 0.226 | 1 | 0.976 | 0.095 | 0 | 211 |
| `fmg-flat/auto/600` | 3 | 3 | 87.3 | 1283.4 | 0.485 | 0.006 | 1 | 0.979 | 0.125 | 0 | 426 |
| `fmg-relief/auto/500` | 3 | 3 | 137.6 | 1199.4 | 0.334 | 0.018 | 0 | 0.975 | 0.037 | 0 | 494 |

## まとめ

- **つながり**: 生成できた 44 本の全件で登城路がつながった。違反（`approachViolations`）・文書の検証の誤り・水中の城壁（`wallWaterViolations`）は全件で 0 件。
- **道の種類**: 長さの割合の平均は、車道 49.1%・騾馬道 33.4%・歩く道 11.9%・石段 4.2%。登城路の長さは平均 1,040 m、最長 2,131 m（§8.3 の予算 2.5 km 以内）。
- **崖を登る所**: 2 本に残った。
  - `h3-coast-coastal-headland-250-2`: 門から 62 m（4 か所、最大の勾配 3.4）。
  - `h3-fmg-flat-auto-600-2`: 門から 62 m（2 か所、最大の勾配 2.0）。
  - どちらも門の前の、岩の頂部から登り口へ渡る所である。
- **崖縁沿いの城壁**: 3 本で城壁が崖縁に沿った（`curtainOnBrowShare` 0.6 以上）。ほかは、崖縁の内側が求めた区画の 1.8 倍を超えるか、二郭の城なので、従来の形のまま岩の上に建った。
- **城門アプローチ**: `crag-viaduct` 19 本・`graded-ramp` 6 本・`barbican-moat` 5 本・`barbican-flat` 3 本・`stone-bridge-moat` 1 本・アプローチ無し 10 本。
- **生成時間**: 平均 253 ms、最大 1,134 ms。
- **生成できなかった 1 本**: `h3-river-river-bend-250-2`。H3 から引き続き、`width-fold` で止まる。
  - 止まる所は、広場の位置を決める `vectorCivicOffset` が道の帯を作る所。
  - 道は取り込んだ街道 `fmg-road:4:3`。3 点で 180° 折り返す形のまま残っている。
  - 取り込みの関数 `importedRoad` の折り返しの除去（`withoutSpikes`）を通れば直る形なので、どの段階で戻るかは未特定である。

## 単独の地形の再計測（H2 の監査）

`fortReliefH2Audit.cli.test.ts` を再実行した。4 指標とも満たす本数（`lowland-moated` を除く）は次のとおり。

| 段階 | H3 の時 | H4 |
| --- | --- | --- |
| 丘 | 28/33 | 27/33 |
| 高地 | 23/33 | 27/33 |
| 山岳 | 25/33 | 28/33 |

## 城門アプローチの一斉検査

`fortApproachAudit.cli.test.ts` を再実行した。105 本で違反 0 件、生成の誤り 0 件。
