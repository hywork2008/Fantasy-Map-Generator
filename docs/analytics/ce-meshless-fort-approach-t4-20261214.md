# メッシュなしCE 砦門前アプローチ・土工整形 T4 105本監査（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-stronghold-terrain.md](../plan/ce-meshless-fort-stronghold-terrain.md) §5.4・§5.5・§9（Phase T4）
- 参照監査仕様: [ce-meshless-fort-approach-consistency.md](../plan/ce-meshless-fort-approach-consistency.md) §5〜§10
- 全量データ: [ce-meshless-fort-approach-t4-20261214.json](ce-meshless-fort-approach-t4-20261214.json)（SHA-256 `5c7bddaf080c077b87b943078f7cefde64b7dd9186ef66f90afdcb3a10a3605b`）

## 条件

- `CastleSiteTerrain` 全 5 種（`auto` / `natural` / `low-hill` / `steep-hill` / `cliff-crag`）× `FortApproachMode` 全 7 種（`auto` / `crag-viaduct` / `drawbridge-moat` / `stone-bridge-moat` / `barbican-moat` / `barbican-flat` / `graded-ramp`）× 各 3 シードの計 **105 本**。
- `fortTerrain` は `defaultGenerationSettings()` の既定値 **`"auto"`**（広域 2 段要害地形有効）で実行。
- 再現コマンド:
  ```sh
  CE_FORT_APPROACH_OUT=$PWD/docs/analytics/ce-meshless-fort-approach-t4-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortApproachAudit.cli.test.ts
  ```
  （実行時間: 105 本で 103,670 ms）

## 集計結果

| 指標 | 件数 |
| --- | ---: |
| 総ケース数 | 105 |
| 生成エラー（`error`） | 0 |
| `verifyFortApproach` 違反ケース（§5.1・§6・§9・H1〜H5・B1〜B7・R1） | **0** |
| 総違反件数 | **0** |
| `castle-approach-fallback` 診断 | 0 |
| `castle-approach-incompatible` 診断 | 14 |
| `castle-approach-*-unplaced` 診断 | 1 |

### 解決された立地地形（`resolved.terrain`）とアプローチ（`resolved.mode`）の内訳

- `resolved.terrain`: `cliff-crag`: 27 / `natural`: 28 / `steep-hill`: 20 / `low-hill`: 19 / `none`（アプローチ構造なし）: 11
- `resolved.mode`: `crag-viaduct`: 17 / `barbican-moat`: 22 / `drawbridge-moat`: 18 / `stone-bridge-moat`: 15 / `graded-ramp`: 13 / `barbican-flat`: 9 / `none`: 11

## 所見

1. 広域要害地形（`fortTerrain: "auto"`）下では局所 `castle-landform` を重畳せず、`laidCastleSiteTerrain()` が自然地盤起伏から `natural` / `low-hill` / `steep-hill` / `cliff-crag` を一貫して分類し、門前には `VectorEarthwork` の `platform`（`${CASTLE_FEATURE_ID}:approach-platform`、`edge: "slope"`）＋ `ditch`（`${CASTLE_FEATURE_ID}:approach-ditch`）を生成することで、全 105 本で `verifyFortApproach` 違反 **0 件**・エラー **0 件** を達成した。
2. 既定 `approach-platform` の門前水平整形により 105 本すべてで初回解決アプローチが `evaluateFortApproachFeasibility()` の幾何閾値（H1〜H5・B1〜B7・R1）を通過し、`castle-approach-fallback` は 0 件となった。非互換指定時（`castle-approach-incompatible`: 14 件）および急峻崖の副次的構造未配置（`-unplaced`: 1 件）も従来と同じ水準にとどまっている。
