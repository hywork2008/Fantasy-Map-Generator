# 散らばった城 N4-4 の総合計測（2026-12-18）

- 設計書: [ce-meshless-fort-scattered-castle.md](../plan/ce-meshless-fort-scattered-castle.md) §8・§9 の N4-4
- 全量: [ce-meshless-fort-scattered-castle-n4-4-20261218.json](./ce-meshless-fort-scattered-castle-n4-4-20261218.json)（40 KB）
- 計測: `src/city-editor/generators/vector/validation/fortOutpostN4Audit.cli.test.ts` の 2 本目（N4-2 の計測に、描いた出郭の指標を足した）
- 生成時間の比較の元: [N4-0 の全量](./ce-meshless-fort-scattered-castle-n4-0-20261218.json) の `generateMs`（同じ seed）

```sh
CE_FORT_OUTPOST_N4_2_OUT=docs/analytics/ce-meshless-fort-scattered-castle-n4-4-20261218.json \
CE_FORT_OUTPOST_N4_BASELINE=docs/analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.json \
  npx vitest run src/city-editor/generators/vector/validation/fortOutpostN4Audit.cli.test.ts -t "N4-4"
```

S 設計 H6 の監査（`fortReliefH6Audit.cli.test.ts`、114 本）は、N4 の前（`2420ef0f0`）と今の両方で回した。全量は Git 管理外に置いた。

| 全量（`docs/analytics/raw/n4-4/`） | 大きさ | SHA-256 |
| --- | --- | --- |
| `h6-pre-n4.json`（N4 の前） | 239 KB | `bc0aecd7933c0fddd0d445abee7b0cd39e6a2e60fe09f15680c6d70b8c0c40ed` |
| `h6.json`（N4-3 の後） | 239 KB | `72e819d9809cb7ce7e2ef9168a33d35b320e7bef756f31c53cf7532de0429215` |

```sh
CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/raw/n4-4/h6.json \
  npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
```

## 1. 測ったもの

- N4-0・N4-2 と同じ独立生成の砦 44 枚（地形 11 種 × 高地・山岳 × seed 2 本、人口 250、`Relief scale` 1、`highMedieval`）。生成エラーは N4 の前からの 1 枚（`n4-coastal-headland-mountain-1`、`site-center-water`）。対象（§3.1）は 39 枚、うち急な区間（`steepGuardedStretches`）は 15 枚。
- N4-2 の指標に、描いた出郭（`vectorCastleOutposts`）の指標を足した。
  - `outpostGatesUndrawn`: 道がくぐるはずの門（関門 1・小郭 2）のうち、描かれない門の数
  - `outpostWallFloat`: 描いた城壁の足元（裾と基礎 0.5 m を含む）が地面から浮く所の数（1 m おき）
  - `outpostDrawnWaterViolations`: 描いた城壁が非河川水域へ 2.0 m を超えて入る所の数
  - `outpostOrphans`: 警告 `castle-outpost-orphan` の数
  - `maxOutpostDrawMs`: 出郭を組み直す時間の最大

## 2. 結果（§8）

| 指標 | 基準 | 高地 | 山岳 | 判定 |
| --- | --- | --- | --- | --- |
| 関門・小郭の数（急な区間を除く） | 山岳の 70% 以上で 2 以上、高地の 50% 以上で 1 以上 | 12 / 13（92%） | 10 / 11（91%） | 満たす |
| `routeGatesPassed` の中央値 | 山岳で 4 以上 | 4 | 6 | 満たす |
| `outpostClimbShare` の中央値 | 山岳で 0.5 以上 | 0.78 | 0.91 | 満たす |
| `steepGuardedStretches` | 記録する | 8 / 21 | 7 / 18 | （N4-0 と同じ 15 / 39） |
| 関門・小郭・物見塔 | — | 12・11・5 | 15・16・3 | （N4-2 と同じ） |

| 指標 | 基準 | 結果 |
| --- | --- | --- |
| `outpostFloorMismatch` | 0 | 0 |
| `outpostBypassable` | 0 | 0 |
| `outpostWaterViolations` | 0 | 0 |
| `outpostWingClash`（N4-2 で追加） | — | 0 |
| `outpostGatesUndrawn`（本計測で追加） | — | 0 |
| `outpostWallFloat`（本計測で追加） | — | 0（直す前 397。§3） |
| `outpostDrawnWaterViolations`（本計測で追加） | — | 0 |
| `outpostOrphans`（本計測で追加） | — | 0 |
| 文書の検証（`validateVectorDocument`） | 0 | 0 |
| 城門アプローチの違反（`checkFortApproach`） | 0 | 0 |
| `wallWaterViolations`（2.0 m） | 0 | 0 |
| 生成時間（N4-0 の同じ seed との比の中央値） | 増加 15% 以内 | 1.06 |
| 出郭の組み直し（出郭のある 23 枚） | — | 最大 7 ms |

人口 5,000 の砦（`fortCompound.test.ts`）の生成時間は N4-2 で測った（2,904〜2,985 ms、N4-2 の前 2,935〜2,971 ms）。N4-3・N4-4 は生成を変えていない。

### 2.1 H6 監査（114 本）

N4 の前と今で、地形・段・城の判定はすべて同じだった（段階ごとの比高・崖・急斜面・守る弧、段の数と配置、両斜面展開 19 / 24、城が岩体から外れた本数 0、`frameScale` 1・2 の一致 43 / 43）。

| 指標 | N4 の前 | 今 |
| --- | --- | --- |
| 生成エラー・文書の検証・城門アプローチの違反・`wallWaterViolations` | 0 | 0 |
| 生成時間の中央値 / 最大 | 598 ms / 4.5 s | 581 ms / 4.8 s |
| 描画時間の中央値 / 最大 | 645 ms / 6.4 s | 635 ms / 6.6 s |
| `VectorRelief` の JSON の最大（予算 60 KB） | 34.9 KB | 41.7 KB |
| 3D の地面の floats の最大 | 1,144,803 | 1,144,803 |

JSON が増えたのは出郭の床（`platform`）の分である。予算内に収まる。

## 3. 分かったことと直したもの

1. **小郭の城壁が床の縁で浮く**（`outpostWallFloat` 397）: 地形の高さは格子から補間して読むので、盛り土の床の縁の近くでは床の高さより最大約 1 m 低く読める。城壁は床の縁から城壁の厚さの半分だけ内側にあり、この低い所に掛かっていた。城壁の区間ごとに、その下の地面が足元より下がる深さ（`skirtsMeters`、4 分の 1 m おきに読む）を求め、3D の部品の壁の裾（`segmentSkirtMeters`）で地面まで下ろすようにした（§7.1）。
2. **つづら折りの小郭で城壁が床の縁に乗る**（`n4-river-bend-upland-1`、6 m 浮く所が 1 つ）: 道の測点が詰まった所で、床の外形に小さな折り返しができ、内側へずらす計算（`offsetRing`）が失敗して、城壁を床の縁にそのまま置いていた。詰まった角（1 m 未満）を除いてからずらし直し、それでも失敗する時は角を二等分線に沿って動かす（`bufferPolygon`）ようにした（`wardWallRing`）。
3. 主城の城門の前の平場（`feature:castle:approach-platform`）が出郭の床より後の土工なので床を下げているのではと疑ったが、調べた城では重なっていなかった。出郭の計画は変えていない。

## 4. 目視

独立生成の砦 8 枚（`spur-fort` 山岳 3 枚、`summit-crag` 山岳、`cuesta-crest` 山岳、`ridge-crest` 山岳、`river-bend` 高地、`crag-and-tail` 高地）で、3D の鳥瞰図・出郭ごとの近景と 2D を見た。画像は Git 管理外の `docs/analytics/raw/n4-3/`・`docs/analytics/raw/n4-4/shots/` に置いた。

- 登城路が麓から関門・小郭を順にくぐり、主城の城門に至る形が見える（`cuesta-crest` 山岳は関門 2・小郭 2 で、主城の城門を含めて 7 門）。
- 関門の袖壁は谷側へ段違いに下り、山側は岩肌に取り付く。
- つづら折りの曲がり角の小郭は、道が郭の中で向きを変えて出ていく形になる。郭の中に番所が建つ。
- 残る見た目の問題: 小郭の中で、道の路盤と中庭の床の境が段に見える所がある（地形と道の帯の描き方で、N4 の前から）。
