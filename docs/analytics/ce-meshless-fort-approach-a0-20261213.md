# メッシュなしCEの砦の城門アプローチの観測（A0）

日付: 2026-12-13
設計: [砦の城門アプローチ・立地地形・バービカンの整合](../plan/ce-meshless-fort-approach-consistency.md) の A0（§10・§14）
全量: [ce-meshless-fort-approach-a0-20261213.json](ce-meshless-fort-approach-a0-20261213.json)（111 KB、SHA-256 `5d1d9af5b660cf3edf4ba8b24c1dfa06a6273426a126236ab029cd7ff3f54910`）

## 条件

- 単独起動の標準の設定（`defaultGenerationSettings`、図枠 1,200 m）で、集落群（`settlementGroup`）を `fort` にした砦。川は無し、城あり（`citadel`）、市壁・広場は無し。パネルの「Generate city」と同じく `vectorCityRequest` → `dispatchVectorGeneration` を通す。
- 城の立地地形（`castle.siteTerrain`）5 通り × 城門アプローチ（`castle.approachMode`）7 通り（どちらも `auto` を含む）× seed 3 本（`fa-<立地地形>-<城門アプローチ>-<0〜2>`、人口は順に 80・250・600 人）の 105 本。
- 検査は `fortApproachGeometry` → `checkFortApproach`（`src/city-editor/generators/vector/validation/fortApproach.ts`）。2D の面は `vectorRenderData(doc, "housing")` の面のうち、橋の面と、城の面（地面の部品と道を除く）。
- 再現: `CE_FORT_APPROACH_OUT=$PWD/docs/analytics/ce-meshless-fort-approach-a0-20261213.json npx vitest run src/city-editor/generators/vector/validation/fortApproachAudit.cli.test.ts`（約 30 秒、1 本 0.1〜0.4 秒）。

## 結果

### 規則ごとの違反

列: 規則（設計書の番号）、違反の種類、違反のある砦の数（105 本中）、違反の数。

| 規則 | 種類 | 砦 | 違反 |
| --- | --- | --- | --- |
| §5.1 | `approach-incompatible-combination` | 12 | 12 |
| §6 | `approach-gate-off-sector` | 18 | 18 |
| H2 | `approach-bridge-end-level` | 14 | 14 |
| H3 | `approach-bridge-grade` | 3 | 3 |
| H5 | `approach-entry-step` | 44 | 44 |
| B1 | `approach-barbican-gap` | 38 | 38 |
| B2 | `approach-barbican-bypass` | 38 | 38 |
| B3 | `approach-road-misses-passage` | 11 | 11 |
| B4 | `approach-road-misses-passage` | 35 | 35 |
| B5 | `approach-barbican-road-overlap` | 1 | 1 |
| B6 | `approach-barbican-raised` | 39 | 39 |
| B7 | `approach-barbican-skew` | 9 | 9 |
| §9 | `approach-2d3d-mismatch` | 72 | 110 |

- 生成の失敗は 0 本。城門アプローチの計画が作られなかった砦も 0 本。
- 違反 0 件は 9 本。§9 を除くと 28 本。
- `crag-viaduct` の外バービカンの基礎スカート（B6）の中央値は 18.9 m（最大 24.3 m）、外門の床と道の地面の差（H5）の中央値は 12.5 m（最大 21.8 m）。報告の「高架橋の外端の塔」はこの値である。
- B1・B2 の測った値は、すべてちょうど 2.5 m（`buildFortApproachPlan` の `lipMargin`）。

### 組み合わせごとの違反のある砦（全規則）

指定した値ごと。分母は seed の数。

| 立地地形 ＼ 城門アプローチ | `auto` | `crag-viaduct` | `drawbridge-moat` | `stone-bridge-moat` | `barbican-moat` | `barbican-flat` | `graded-ramp` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `auto` | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 1/3 | 3/3 |
| `natural` | 2/3 | 3/3 | 3/3 | 3/3 | 3/3 | 1/3 | 3/3 |
| `low-hill` | 2/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 0/3 |
| `steep-hill` | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| `cliff-crag` | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |

### 組み合わせごとの違反のある砦（§9 を除く）

| 立地地形 ＼ 城門アプローチ | `auto` | `crag-viaduct` | `drawbridge-moat` | `stone-bridge-moat` | `barbican-moat` | `barbican-flat` | `graded-ramp` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `auto` | 1/3 | 3/3 | 0/3 | 0/3 | 3/3 | 1/3 | 3/3 |
| `natural` | 1/3 | 3/3 | 0/3 | 0/3 | 3/3 | 1/3 | 3/3 |
| `low-hill` | 1/3 | 3/3 | 1/3 | 2/3 | 3/3 | 3/3 | 0/3 |
| `steep-hill` | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |
| `cliff-crag` | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 | 3/3 |

### `auto` の解決

- 立地地形 `auto`（21 本）の解決: `natural` 15 本、`cliff-crag` 3 本（城門アプローチ `crag-viaduct` の明示で寄せたもの）、`steep-hill` 3 本（`graded-ramp` の明示で寄せたもの）。単独起動の平らな敷地では、城門アプローチを明示しない限り立地地形 `auto` は `natural` になる（`allowsAutoCastleLandform`）。
- 城門アプローチ `auto`（15 本）の解決: `barbican-flat` 2 本, `barbican-moat` 4 本, `crag-viaduct` 4 本, `drawbridge-moat` 4 本, `graded-ramp` 1 本。
- 明示した値が別の型に替わった砦は無い。

## 読み取り

1. 2D と 3D の食い違い（§9）は、橋を持つ砦（`crag-viaduct`・`drawbridge-moat`・`stone-bridge-moat`・`barbican-moat` の 72 本）のすべてで起きている。2D の面に城門アプローチの橋と外バービカンが無い。
2. 外バービカンを持つ 38 本（`barbican-moat`・`crag-viaduct`）は、すべて堀の縁から 2.5 m 離れて立ち、横を回れる（B1・B2）。
3. 道が外門を出てすぐ曲がる（B4）が 35 本。道がバービカンの壁を通り口以外で横切る（B3）が 11 本で、`crag-viaduct` に多い。
4. `steep-hill`・`cliff-crag` はどの城門アプローチでも全数が違反。橋の外端が地面に合わない（H2）、バービカンが斜面で持ち上がる（B6・H5）、城門が崖の登れる側を向かない（§6）が主。設計書 §6 の前面の形（首の堀・門前の平場）がまだ無いことによる。
5. `low-hill` × `graded-ramp` は 3 本とも 0 件。`natural`・`auto` × `drawbridge-moat`・`stone-bridge-moat` は §9 を除けば 0 件。

次は A1（2D と 3D を一本にする）。
