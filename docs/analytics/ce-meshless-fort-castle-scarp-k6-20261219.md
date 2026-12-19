# 切岸 K6: 実在の城との比べ（R4）の反映の計測（2026-12-19）

- 設計書: [ce-meshless-fort-castle-scarp.md](../plan/ce-meshless-fort-castle-scarp.md) §18（K6）
- 全量: [ce-meshless-fort-castle-scarp-k6-20261219.json](./ce-meshless-fort-castle-scarp-k6-20261219.json)（156 KB、SHA-256 `2853801d7314c9529c6d0e7491bbb57d3520fe3026da429f33f32702b8f18dd5`）
- 比べる相手:
  - K6 の前（K3 の後の生成）: [ce-meshless-real-castle-references-r4-20261219-forts.json](./ce-meshless-real-castle-references-r4-20261219-forts.json)（同じ 144 枚、同じ seed）
  - 実在の城: [ce-meshless-real-castle-references-r4-20261219.md](./ce-meshless-real-castle-references-r4-20261219.md)
- 計測: `src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts`

```sh
CE_FORT_SCARP_SEEDS=4 \
CE_FORT_SCARP_LANDFORMS=spur-fort,summit-crag,ridge-crest,mountain-pass,river-bend,escarpment-edge,coastal-headland,lowland-moated,crag-and-tail,cuesta-crest,mesa,pinnacle \
CE_FORT_SCARP_OUT=docs/analytics/ce-meshless-fort-castle-scarp-k6-20261219.json \
  npx vitest run src/city-editor/generators/vector/validation/fortCastleScarpAudit.cli.test.ts
```

## 1. 監査の変更

- K6-0 で、城壁の点ごとに切岸の掛かり方を数える `scarpPoints` を足した。
  - `faceShare`: 裾が見つかり、切岸の面で落ちる点
  - `ditchShare`: 裾が見つからず、堀の形で止まる点（§7.7、K3 の形）
  - `openedShare`: 除外区間（§7.6）の点
  - `invertedIn*`: それぞれの点のうち、外 20 m の地面が外 10 m より 0.5 m 以上高い点の割合
- 同じ 144 枚・同じ seed で、K6 の前と後を比べた。生成エラー 1 枚（`scarp-river-bend-mountain-1`、`width-fold`）は K0 から同じ。

## 2. 落差の逆転の原因（K6-0）

K6 の前の生成で、逆転の多い型（`coastal-headland`・`cuesta-crest`・`lowland-moated`・`mountain-pass`）と少ない型（`pinnacle`・`summit-crag`）の 36 枚（seed 2 本）を測った。

| 型 | 堀の形の点（1 枚ごとの幅） | 堀の形の点のうち逆転 | 面の点のうち逆転 |
| --- | --- | --- | --- |
| `coastal-headland` | 43〜95% | 76〜98% | 0% |
| `cuesta-crest` | 63〜76% | 61〜93% | 0〜11% |
| `lowland-moated` | 94〜97% | 94〜100% | — |
| `mountain-pass` | 38〜65% | 48〜97% | 0〜22% |
| `pinnacle` | 0〜45% | 14〜100% | 0〜7% |
| `summit-crag` | 28〜69% | 46〜71% | 2〜7% |

- 逆転は、ほぼ堀の形の点で起きる。地面が切岸の下の斜面（30〜40°）ほど速く落ちない所では裾が見つからず、K3 は切岸を面の足で止めて堀の形にした。そこは地面が緩く下がる側でも尾根続きでも同じで、城の周りの大半に堀が巡っていた。

## 3. 結果（型ごと、K6 の前 → 後）

| 型 | 枚数 | 犬走り（中央値、最大） | 崖まで 20 m 超（中央値、最大） | 外が高い（最大） | 落差 10 / 20 / 40 m（後） | 逆転した砦 | 堀切（中央値） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `spur-fort` | 12 | 0% → 13%（最大 34%） | 0% → 14%（最大 27%） | 3% | 9.4 / 17.0 / 31.7 | 1 → 1 | 3.5 → 0.5 |
| `summit-crag` | 12 | 0% → 14%（最大 32%） | 2% → 13%（最大 23%） | 5% | 9.4 / 14.8 / 28.5 | 2 → 0 | 3.5 → 0 |
| `ridge-crest` | 12 | 0% → 12%（最大 34%） | 0% → 12%（最大 31%） | 3% | 9.35 / 17.0 / 30.2 | 3 → 1 | 4 → 2 |
| `mountain-pass` | 12 | 0% → 18%（最大 26%） | 1% → 16%（最大 23%） | 3% | 9.4 / 10.7 / 21.2 | 5 → 0 | 3 → 0 |
| `river-bend` | 11 | 0% → 16%（最大 27%） | 0% → 14%（最大 24%） | 4% | 9.3 / 12.8 / 24.1 | 1 → 0 | 4 → 0 |
| `escarpment-edge` | 12 | 0% → 17%（最大 23%） | 2% → 17%（最大 33%） | 1% | 9.4 / 14.1 / 22.5 | 1 → 0 | 3 → 1 |
| `coastal-headland` | 12 | 0% → 3%（最大 27%） | 1% → 5%（最大 28%） | 3% | 11.6 / 4.6 / 6.9 | 10 → 8 | 6 → 4.5 |
| `lowland-moated` | 12 | 0% → 2%（最大 26%） | 0% → 4%（最大 26%） | 0% | 5.0 / 0 / 0 | 12 → 12 | 5.5 → 5.5 |
| `crag-and-tail` | 12 | 0% → 12%（最大 28%） | 2% → 13%（最大 24%） | 4% | 9.4 / 14.8 / 25.8 | 1 → 0 | 4.5 → 0 |
| `cuesta-crest` | 12 | 0% → 16%（最大 20%） | 1% → 21%（最大 27%） | 6% | 9.4 / 10.0 / 10.8 | 10 → 0 | 5 → 2 |
| `mesa` | 12 | 0% → 1%（最大 19%） | 0% → 2%（最大 19%） | 3% | 9.4 / 17.0 / 31.5 | 4 → 4 | 1 → 0 |
| `pinnacle` | 12 | 0% → 1%（最大 26%） | 0% → 0%（最大 17%） | 1% | 9.4 / 17.0 / 69.0 | 0 → 0 | 0 → 0 |

- 全体（143 枚）の中央値は、犬走り 0% → 13%、崖まで 20 m 超 0% → 13%。実在の城（16本）は 22%・25%。
- 堀切は 577 本 → 220 本。尾根続き（外 40 m の地面が足元より低くない所）の砦に残る。
- 削った深さの中央値は 31.1 → 29.8 m、量は 10.3 万 → 9.7 万 m³。生成時間の中央値は 393 → 401 ms。

## 4. §18.4 の基準の判定

| 指標 | 基準 | 結果 | 判定 |
| --- | --- | --- | --- |
| 犬走り（1 枚） | 40% 以下 | 最大 34% | 満たす |
| 犬走り（型の中央値） | 5〜30% | 12〜18% の型が 8 つ。`coastal-headland` 3%・`lowland-moated` 2%・`mesa` 1%・`pinnacle` 1% は下回る | 急な型は下回る |
| 崖までの距離の中央値 | 15 m 以下 | 最大 6 m | 満たす |
| 崖まで 20 m 超 | 45% 以下 | 最大 33% | 満たす |
| 外 10 m が足元より高い | 10% 以下 | 最大 5.7% | 満たす |
| 落差が外へ行くほど大きい砦 | 9 割以上（`lowland-moated` を除く） | 131 枚中 117 枚（89%）。K6 の前は 93 枚（71%） | わずかに満たさない |
| 城壁の内側の変化 | 0 | 0 | 満たす |
| 文書の検証・`wallWaterViolations`・城門アプローチの違反 | 0 | 0 | 満たす |
| 城門から 60 m の登城路の最大勾配 | 悪くしない | 1 枚（`scarp-spur-fort-upland-3`）が 0.48 → 0.95 | 1 枚で満たさない |
| 出郭の数 | 減らさない | 145 → 145 | 満たす |

- 逆転が残るのは、`coastal-headland` 8 枚と `mesa` 4 枚（丘 3 枚・高地 1 枚）。どれも城壁の 43〜83% が尾根続き（堀の形の点）で、堀切がその外に巡る。陸続きの平らな岬と広いメサの上では、城の周りの地面が下がらず、堀で断つしかない。
- `scarp-spur-fort-upland-3` の登城路の悪化の原因は調べていない。

## 5. 残った事柄

- `coastal-headland`・`mesa` の逆転（§4）。岬とメサの地形の側（地面が城の外へ平らに続く）を、山の形の手当て（§6）で直すか。
- `scarp-spur-fort-upland-3` の登城路の勾配。
- 3D・2D の描き方（K4）。
