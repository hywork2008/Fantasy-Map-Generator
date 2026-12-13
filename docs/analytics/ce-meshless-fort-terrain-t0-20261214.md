# メッシュなしCE 砦要害地形生成 T0 ベースライン計測（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-stronghold-terrain.md](../plan/ce-meshless-fort-stronghold-terrain.md) §9（Phase T0）
- 全量データ: [ce-meshless-fort-terrain-t0-20261214.json](ce-meshless-fort-terrain-t0-20261214.json)（32 KB、SHA-256 `d66f562a34cdebe80841815e6fe1821adbadb90bd0a2de1441d5375337e61096`）

## 条件

- 単独起動の標準設定（`defaultGenerationSettings`、図枠 `1200 m`）に `settlementGroup: "fort"`、`citadel: true`、`walls: false`、`plaza: false` を設定し、`vectorCityRequest` → `dispatchVectorGeneration(..., { landUse: false })` で生成。
- 11 プロファイル × 各 3 シード（`ft0-<profile>-<0..2>`、人口は順に 80・350・800 人）の計 33 本を計測。
- 評価関数: [fortTerrainMetrics.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.ts) の `evaluateFortTerrainMetrics`（`41×41` 標本格子・D8 谷密度 `valleyDensity`・8 方位斜面エントロピー `aspectEntropy`・周囲 16 方位防御率 `defensibleArcShare`・比高突出度 `prominenceMeters`）、`validateVectorDocument`、`checkFortApproach`、および CS 監査 `detectWallWaterViolations(doc, 2.0)`。
- 再現コマンド:
  ```sh
  CE_FORT_TERRAIN_OUT=$PWD/docs/analytics/ce-meshless-fort-terrain-t0-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortTerrainAudit.cli.test.ts
  ```
  （実行時間: 33 本で 17,711 ms）

## プロファイル別ベースライン集計（各 3 本平均・中央値）

| プロファイル | エラー | 総比高 (m) | 突出度 (m) | 防御方位率 | 方位エントロピー | 谷密度 | 局所峰数 | 生成中央値 (ms) | 文書検証違反 | アプローチ違反 | 水壁違反 | 荷車勾配内 (`withinCartGrade`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `default-flat-inland` | 0 | 3.246 | 0.000 | 0.167 | 0.667 | 0.000 | 0.000 | 66 | 0 | 0 | 0 | 3/3 |
| `default-flat-river` | 0 | 23.234 | 15.122 | 1.000 | 0.889 | 0.000 | 5.000 | 514 | 0 | 0 | 0 | 0/3 |
| `default-flat-coast` | 0 | 16.009 | 3.777 | 0.521 | 0.347 | 0.004 | 2.333 | 88 | 0 | 0 | 0 | 2/3 |
| `preset-slope` | 0 | 57.316 | 11.429 | 1.000 | 0.273 | 0.147 | 1.333 | 73 | 0 | 3 | 0 | 0/3 |
| `preset-dome` | 0 | 59.239 | 8.765 | 0.750 | 0.998 | 0.104 | 0.667 | 462 | 0 | 2 | 0 | 1/3 |
| `preset-valley` | 0 | 59.263 | 14.607 | 0.833 | 0.634 | 0.055 | 1.000 | 890 | 0 | 6 | 0 | 0/3 |
| `preset-basin` | 0 | 49.346 | 12.400 | 0.792 | 0.998 | 0.107 | 1.333 | 881 | 0 | 4 | 0 | 0/3 |
| `explicit-steep-hill` | 0 | 17.562 | 10.881 | 1.000 | 0.971 | 0.000 | 5.333 | 47 | 0 | 0 | 0 | 0/3 |
| `explicit-cliff-crag` | 0 | 21.375 | 15.505 | 1.000 | 0.895 | 0.000 | 5.000 | 51 | 0 | 0 | 0 | 0/3 |
| `template-spur` | 0 | 36.859 | 3.770 | 0.521 | 0.597 | 0.024 | 5.000 | 518 | 0 | 3 | 0 | 1/3 |
| `template-crag` | 0 | 37.791 | 5.065 | 0.646 | 0.967 | 0.020 | 2.000 | 76 | 0 | 4 | 0 | 2/3 |

※ `withinCartGrade` は `vectorTerrain(doc).heightAt`（堀・土工 `ditch` を含む地表高）で `${CASTLE_FEATURE_ID}:approach` 全体を計測しているため、橋区間の下の堀段差も含まれる点に留意。

## ベースラインから確認された課題

1. **既定の内陸平地（`default-flat-inland`）は完全平地**
   - `partKinds: []` で地形起伏パートが一切無く、`totalReliefMeters` 3.246 m は城門前の堀（`approach-ditch`）のみによる数値。`prominenceMeters = 0`、`valleyDensity = 0`、`localPeakCount = 0`。
2. **`ElevationPreset`（`slope` / `dome` / `valley` / `basin`）は単調かつアプローチ違反が多発**
   - `preset-slope` は斜面方位エントロピー `aspectEntropy = 0.273` と単調な一様斜面に偏る。
   - 4 種 12 本中計 **15 件の `checkFortApproach` 違反**が発生しており、大局斜面上に要害候補探索と門前土工整形を組み合わせる必要性が数値でも裏付けられた。
3. **`explicit-steep-hill` / `explicit-cliff-crag` は周囲の谷・起伏が皆無**
   - `castle-landform` 単体では城の直下だけが隆起し、`valleyDensity = 0.000` と周辺地形の谷・尾根が形成されない。
4. **`template-spur` / `template-crag` は城が要害に建たない**
   - `settingsRelief()` が既存の地形テンプレートを町の外側（`townRadiusMeters + 110`）に退避させる仕様のため、`prominenceMeters` が `3.77〜5.07 m` と低く、アプローチ違反も 3〜4 件発生している。
5. **文書構造・水域境界の健全性**
   - 全 33 本で `validationErrors = 0`、`wallWaterViolations = 0`、エラー 0 本を確認した。

次は Phase T1（`fortTerrain.ts` の `33×33`＋`65×65` 2 段格子生成器コアおよび軽量水理・熱侵食パスの実装）へ進む。
