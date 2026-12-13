# CE meshless 砦の急峻な要害地形 H2 計測（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-steep-stronghold-relief.md](../plan/ce-meshless-fort-steep-stronghold-relief.md) §3.2・§12・§19（段階 H2）
- 全量データ: [ce-meshless-fort-relief-h2-20261214.json](ce-meshless-fort-relief-h2-20261214.json)（83 KB、SHA-256 `0e3a1fada7cafda00228efded5e6f504d687725f824acd78b846a7bfb0b4f6b0`）
- 計測したコード: コミット `46405d666`（`feature/unlimited-fort-steep`）の上の H2 の作業ツリー
- 比較の元: [H0 ベースライン](ce-meshless-fort-relief-h0-20261214.md)

## 条件

- 対象: 要害の地形 `buildStrongholdRelief` を単独で組み立てた。生成の流れへの組み込みは H3 で行う。
  - 内訳は、11 アーキタイプ × 3 段階（`hill`・`upland`・`mountain`）× 3 シード（`h2-<archetype>-<class>-<0..2>`）と、`lowland-moated`（丘のみ）× 3 シードの計 102 本。
- 敷地: 麓の街道交点 `[0, 0]`、町の幅 800 m、生成範囲 4,000 m、城の半径 28 m。シード番号 1 は複郭（`multiWard`）にした。
- 水域: `river-bend` は町を横切る川、`coastal-headland` は東側の海を置いた。ほかは内陸。
- `Relief scale`（`elevationRelief`）は既定の 1。
- 再現コマンド（102 本で約 4 秒）:

  ```sh
  CE_FORT_RELIEF_H2_OUT=$PWD/docs/analytics/ce-meshless-fort-relief-h2-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH2Audit.cli.test.ts
  ```

  生成時間（`ms`）は実行ごとに変わるので、再実行した JSON の SHA-256 は一致しない。そのほかの値は同じになる。

## 指標の定義

H0 と同じ `sampleStrongholdReliefMetrics` で、岩体を含む自然の地面（`naturalHeightFunction`）を測った。土工はまだ無い。城の輪郭には設計図の崖縁（`brow`）を使った。

- **`castleRiseMeters`・`maxCliffMeters`・`steepShare45`・`cliffArcShare`**: H0 の定義のとおり。
- **`guardedArcShare`（H2 で追加、監査の中で計算）**: 崖縁から外へ伸ばした 32 本の線のうち、最初の 20 m で 20 m 以上（平均 45° 以上）下がる線の割合。既存の `defensibleArcShare` は、10 m の落差か 0.28 の勾配があれば守られた方位と数える。そのため、高い要害では登り口の側も含めてほぼ 1 になり（平均 0.94〜0.97）、§3.2 の範囲の判定に使えない。§3.2 の `defensibleArcShare` の範囲は、この指標で判定した。
- **`tailMaxGrade`**: 設計図の登り口に沿って 4 m ごとに読んだ勾配の最大。
- **判定**: 比高は §3.2 の範囲の ±10%。ほかは §3.2 の範囲どおり。

## 段階別の集計

| 段階 | 本数 | 比高 平均 | 断崖 平均 | 45° 超の面積 平均 | `guardedArcShare` 平均 | `defensibleArcShare` 平均 | 比高 | 断崖 | 45° 超の面積 | 守られた方位 | 4 指標とも |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 丘 | 33 | 47.1 m | 32.3 m | 2.1% | 0.579 | 0.968 | 33 | 33 | 30 | 29 | 27 |
| 高地 | 33 | 116.5 m | 81.9 m | 6.8% | 0.779 | 0.942 | 33 | 33 | 29 | 27 | 23 |
| 山岳 | 33 | 234.4 m | 163.6 m | 11.6% | 0.788 | 0.962 | 33 | 33 | 27 | 31 | 25 |

`lowland-moated` の 3 本は、比高 2.9〜5.7 m、断崖 0 m だった。

共通の結果は次のとおり。

- **文書の検証**: 違反 0 件（地形を文書に入れて `validateVectorDocument`）。
- **設計図の規則**: 全件で守れた（`feasible`）。
- **登り口の勾配**: 最大は段階の値（丘 12%、高地 20%、山岳 28%、`crag-and-tail` は 0.75 倍）のまま。
- **JSON の大きさ**: 最大 26.5 KB（基準 60 KB）。
- **生成時間**: 平均 9 ms、最大 47 ms。崖縁の下の地面が高すぎる時の組み直しを含む。

## アーキタイプ・段階別（各 3 本の平均）

| アーキタイプ / 段階 | 比高 (m) | 断崖 60° (m) | 45° 超の面積 | 断崖の方位割合 | 守られた方位割合 | 4 指標とも満たす |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `spur-fort` / `hill` | 43.3 | 30.3 | 1.6% | 0.479 | 0.604 | 3/3 |
| `spur-fort` / `upland` | 138.2 | 94.3 | 6.7% | 0.792 | 0.823 | 2/3 |
| `spur-fort` / `mountain` | 230.5 | 157.6 | 9.0% | 0.834 | 0.865 | 2/3 |
| `summit-crag` / `hill` | 46.8 | 32.1 | 1.5% | 0.469 | 0.490 | 3/3 |
| `summit-crag` / `upland` | 113.3 | 76.2 | 6.6% | 0.854 | 0.792 | 1/3 |
| `summit-crag` / `mountain` | 221.3 | 159.0 | 7.0% | 0.917 | 0.781 | 0/3 |
| `ridge-crest` / `hill` | 48.4 | 31.6 | 3.2% | 0.271 | 0.635 | 3/3 |
| `ridge-crest` / `upland` | 113.8 | 81.8 | 7.9% | 0.646 | 0.865 | 1/3 |
| `ridge-crest` / `mountain` | 236.2 | 162.3 | 17.8% | 0.802 | 0.886 | 2/3 |
| `mountain-pass` / `hill` | 40.6 | 25.9 | 1.9% | 0.479 | 0.771 | 1/3 |
| `mountain-pass` / `upland` | 90.0 | 62.8 | 3.4% | 0.479 | 0.823 | 1/3 |
| `mountain-pass` / `mountain` | 263.5 | 180.3 | 12.9% | 0.573 | 0.834 | 3/3 |
| `river-bend` / `hill` | 37.7 | 26.6 | 1.5% | 0.313 | 0.677 | 2/3 |
| `river-bend` / `upland` | 115.3 | 83.1 | 9.9% | 0.573 | 0.802 | 2/3 |
| `river-bend` / `mountain` | 257.1 | 188.5 | 11.9% | 0.656 | 0.823 | 3/3 |
| `escarpment-edge` / `hill` | 57.4 | 38.7 | 3.2% | 0.438 | 0.615 | 3/3 |
| `escarpment-edge` / `upland` | 129.8 | 88.1 | 5.0% | 0.552 | 0.709 | 3/3 |
| `escarpment-edge` / `mountain` | 283.2 | 183.9 | 14.5% | 0.656 | 0.719 | 3/3 |
| `coastal-headland` / `hill` | 38.5 | 26.4 | 1.5% | 0.396 | 0.458 | 2/3 |
| `coastal-headland` / `upland` | 108.3 | 77.7 | 6.8% | 0.656 | 0.792 | 2/3 |
| `coastal-headland` / `mountain` | 197.8 | 139.5 | 10.5% | 0.865 | 0.792 | 3/3 |
| `lowland-moated` / `hill` | 4.3 | 0.0 | 0.0% | 0.000 | 0.000 | 3/3 |
| `crag-and-tail` / `hill` | 62.0 | 41.2 | 2.5% | 0.459 | 0.490 | 3/3 |
| `crag-and-tail` / `upland` | 102.7 | 70.9 | 7.1% | 0.750 | 0.750 | 3/3 |
| `crag-and-tail` / `mountain` | 241.4 | 169.7 | 11.1% | 0.781 | 0.750 | 3/3 |
| `cuesta-crest` / `hill` | 46.0 | 31.7 | 2.5% | 0.417 | 0.656 | 3/3 |
| `cuesta-crest` / `upland` | 127.3 | 88.4 | 7.6% | 0.438 | 0.625 | 3/3 |
| `cuesta-crest` / `mountain` | 247.3 | 149.8 | 17.4% | 0.521 | 0.656 | 3/3 |
| `mesa` / `hill` | 52.3 | 41.9 | 2.7% | 0.521 | 0.479 | 3/3 |
| `mesa` / `upland` | 118.6 | 92.8 | 7.0% | 0.917 | 0.834 | 2/3 |
| `mesa` / `mountain` | 233.8 | 188.4 | 8.2% | 0.959 | 0.802 | 2/3 |
| `pinnacle` / `hill` | 44.8 | 28.4 | 1.2% | 0.448 | 0.490 | 1/3 |
| `pinnacle` / `upland` | 123.9 | 84.9 | 7.4% | 0.927 | 0.761 | 3/3 |
| `pinnacle` / `mountain` | 166.6 | 121.3 | 7.1% | 0.917 | 0.761 | 1/3 |

## 満たさなかった例

- **45° 超の面積の不足（13 本）**: すべて下限を下回った。上限を超えた例は無い。
  - 山岳の `summit-crag` 3 本・`mesa` 1 本・`pinnacle` 2 本（5.6〜7.8%）と、高地の `summit-crag`・`mountain-pass`・`mesa`（1.9〜3.5%）。崖がほぼ垂直で、断崖の割合が高い形である。
  - 丘の `pinnacle` 2 本・`coastal-headland` 1 本（0.6〜0.8%）。
- **守られた方位の超過（12 本）**: 多くは複郭の高地・山岳（0.875〜0.938）で、外郭の段丘も断崖で下がるためである。
  - 丘の `mountain-pass`・`river-bend`・`coastal-headland`（0.719〜0.844）。
  - 丘の `coastal-headland` の 1 本は 0.125 で、下限を下回った。
- **扱い**: 設計 §19 に書いた。
  - 45° 超の面積の下限は H6 の総合判定までに決め直す。
  - 守られた方位は H4 で外郭の門の側と併せて直す。

## H0 との比較

| 指標 | H0（8 アーキタイプ × 3 本、旧来の地形） | H2（段階別の平均） |
| --- | --- | --- |
| 城の比高 | 3.7〜67.7 m | 丘 47.1 m・高地 116.5 m・山岳 234.4 m |
| 断崖 60° | 0〜24.4 m | 丘 32.3 m・高地 81.9 m・山岳 163.6 m |
| 45° 超の面積 | 0〜3.1% | 丘 2.1%・高地 6.8%・山岳 11.6% |
