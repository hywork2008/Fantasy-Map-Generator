# メッシュなしCE 砦要害地形生成 T2 40本 Go/No-Go 評価（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-stronghold-terrain.md](../plan/ce-meshless-fort-stronghold-terrain.md) §7.1・§9（Phase T2）
- 全量データ: [ce-meshless-fort-terrain-t2-20261214.json](ce-meshless-fort-terrain-t2-20261214.json)（21 KB、SHA-256 `3111970f8923acb6b9e1b935e2cf10dcdf7f3a1592b6d7d5024827718bbb78b9`）

## 条件

- `FortTerrainArchetype` 全 8 種 × 各 5 シード（`t2-<archetype>-<0..4>`）の計 **40 本** を `applyFortStrongholdRelief()`（[relief.ts](../../src/city-editor/generators/vector/relief.ts)）で生成。
- 範囲設定: `townExtentMeters = 800`・`rangeExtentMeters = 3600`（2 段格子 `33×33`＋`65×65`、近景スパン `1,200 m`）。
- 環境条件: `river-bend` には合成蛇行河川ポリライン、`coastal-headland` には海域ポリゴン（`x >= 260 m`）を付与し、他 6 種は内陸条件。
- 再現コマンド:
  ```sh
  CE_FORT_TERRAIN_T2_OUT=$PWD/docs/analytics/ce-meshless-fort-terrain-t2-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortTerrainT2Audit.cli.test.ts
  ```
  （実行時間: 40 本で 1,512 ms）

## アーキタイプ別集計（各 5 本平均・最大 JSON）

| アーキタイプ | 検証違反 | 平均計算時間 (ms) | 最大 JSON 長 (chars) | 平均総比高 (m) | 平均方位エントロピー | 平均 D8 谷密度 | 平均尾根率 | 平均局所峰数 | 最適候補突出度 (m) | 最適候補防御方位率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `spur-fort` | 0 | 13.539 | 24,344 | 50.019 | 0.994 | 0.034 | 0.340 | 17.6 | 11.164 | 0.600 |
| `summit-crag` | 0 | 11.408 | 23,959 | 68.913 | 0.986 | 0.033 | 0.308 | 14.4 | 15.738 | 0.713 |
| `ridge-crest` | 0 | 9.179 | 26,209 | 65.800 | 0.970 | 0.041 | 0.356 | 24.8 | 14.600 | 0.788 |
| `mountain-pass` | 0 | 16.566 | 25,915 | 73.921 | 0.952 | 0.044 | 0.377 | 31.0 | 17.121 | 0.713 |
| `river-bend` | 0 | 9.127 | 24,668 | 54.607 | 0.985 | 0.028 | 0.363 | 21.6 | 11.367 | 0.625 |
| `escarpment-edge` | 0 | 8.206 | 24,368 | 51.367 | 0.970 | 0.023 | 0.292 | 14.4 | 10.951 | 0.513 |
| `coastal-headland` | 0 | 9.637 | 22,757 | 68.664 | 0.986 | 0.030 | 0.302 | 14.6 | 18.243 | 0.725 |
| `lowland-moated` | 0 | 8.088 | 21,012 | 18.710 | 0.987 | 0.024 | 0.183 | 6.8 | 2.045 | 0.050 |

※ `spur-fort` と `mountain-pass` の平均計算時間には、初回実行時の JIT ウォームアップを含む。最適候補プローブは `[-240, 240]`（60 m 間隔）の簡易探索による参考値。

## §7.1 Go / No-Go 判定結果：**Go（主系継続・Phase T-DEM 不発動）**

1. **定量多様性（合格）**:
   - 全 8 アーキタイプで斜面方位エントロピー **0.952〜0.994**（T0 `preset-slope` の `0.273` から大幅改善）、D8 谷密度 **0.023〜0.044**（T0 平地・`explicit-*` の `0.000` を解消）、尾根率 **0.183〜0.377**・多峰 **6.8〜31.0 峰** を安定して生成した。
   - 山城系 7 アーキタイプはいずれも簡易候補探索だけで突出度 **10.95〜18.24 m**・防御方位率 **51.3〜78.8%** を備え、`lowland-moated` は外周丘陵（平均総比高 `18.71 m`）に囲まれた低地水城用盆地を形成した。
2. **データ整合・サイズ・制約（合格）**:
   - 全 40 本で `validateVectorDocument` 違反 **0 件**、最大合計 JSON 長 **26,209 chars**（約 `25.6 KB`、`45 KB` 上限以内）。
   - 別途 [fortTerrainArchetypes.test.ts](../../src/city-editor/generators/vector/terrain/fortTerrainArchetypes.test.ts) で、海域 `<= 0 m` クランプ、河川 `monotonicDownstream`、FMG `17×17` 重畳時の平均 0 維持・境界 `0 m` 減衰、`elevationRelief = 8` 時の `110 m` 比高上限、`frameScale` 不変性を確認した。
3. **構造・アプローチ接続と 3D 目視**:
   - 本番生成パイプライン接続（要害探索・原点平行移動・幹線街道迂回・門前 `earthworks` 整形・`castle-approach-fallback`）後のアプローチ違反 0 件・CS `wallWaterViolations === 0`・3D 確認は、設計どおり Phase T3〜T4 および T6 で総合監査する。

主系プロシージャル生成で十分な地形多様性と品質が確認されたため、実在 DEM パッチ抽出（Phase T-DEM）は発動せず **Phase T3** へ進む。
