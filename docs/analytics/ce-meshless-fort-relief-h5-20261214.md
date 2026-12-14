# CE meshless 砦の急峻な要害地形 H5 計測（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-steep-stronghold-relief.md](../plan/ce-meshless-fort-steep-stronghold-relief.md) §11・§15・§22（段階 H5）
- 全量データ: [ce-meshless-fort-relief-h5-20261214.json](ce-meshless-fort-relief-h5-20261214.json)（23 KB、SHA-256 `9a41f1f9c2750fd80ffbe42f0304cd0a033d233c03b9c7f5caada23483de1fd5`）
- 計測したコード: `feature/unlimited-fort-steep` の H4 のコミットの上の H5 の作業ツリー

## 条件

- 経路と設定は 23 通り × 2 シード（`h5-<route>-<fortTerrain>-<relief>-<0..1>`）の 46 本。
  - 単独・内陸: 急峻な 9 種（`summit-crag`・`ridge-crest`・`pinnacle`・`mesa`・`cuesta-crest`・`crag-and-tail`・`spur-fort`・`mountain-pass`・`escarpment-edge`）。
  - 単独・川: `river-bend`。
  - 単独・海: `coastal-headland`。
  - 上の 11 通りは、それぞれ `Relief scale`（`elevationRelief`）1 と 3 で測った。
  - FMG・起伏: 固定入力 `hrafjorni-shore-corner-20261130`、人口 500。
- 森林の設定（`forestSettings`）は `mode: "surroundings"`・`density: "standard"`。時代は `highMedieval`、生成範囲は 1,200 m。人口は単独で 250。
- 再現コマンド（約 6 分）:

  ```sh
  CE_FORT_RELIEF_H5_OUT=$PWD/docs/analytics/ce-meshless-fort-relief-h5-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH5Audit.cli.test.ts
  ```

  生成時間・描画時間（`generateMs`・`renderMs`）は実行ごとに変わるので、再実行した JSON の SHA-256 は一致しない。

## 指標の定義

| 指標 | 意味 |
| --- | --- |
| `terrainVertices` | 3D の地面（`vectorRenderData().terrain`）の頂点数。座標の floats は 3 倍、色も同じ数 |
| `withinBudget` | 座標の floats が `RENDER_BUDGET`（1,800,000）以内 |
| `contourPointsOnCliff` | 2D の等高線の点のうち、自然の地面の傾き（2 m の差分）が 1.5 を超える所にある点 |
| `hachures` | 崖記号（崖縁からのけば）の本数 |
| `woodOnSteepShare` | 岩の重心から 500 m 四方の森林を 4 m おきに読み、傾きが 1（45°）を超える所の割合 |
| `woodNearRockOnSteepShare` | 同じ割合を、崖縁の届く距離 ＋ 100 m の円の内側だけで読んだもの |

## 結果

| 項目 | H5 の前（シード 0 の 22 本） | H5（46 本） |
| --- | --- | --- |
| 地面の頂点数の最大 | 215,401 | 371,176（座標 1,113,528 floats、予算の 62%） |
| 等高線の点のうち崖の上の点 | 172,432 / 802,673（21.5%） | 1,441 / 1,135,399（0.13%） |
| 崖記号 | 0 | 9,634 本 |
| 傾き 45° を超える所の森林（500 m 四方） | 9.1% | 4.2% |
| 同じ（岩の近く） | — | 7.1% |
| 描画時間の平均・最大 | 361 ms・585 ms | 838 ms・2,072 ms |

- 46 本のうち 1 本（`h5-river-river-bend-1-0`）は、H4 の記録と同じ `width-fold` で生成が止まった。
- **崖の上に残った等高線**: 等高線の点が崖の上に 100 点以上残ったのは 3 本である。
  - `h5-coast-coastal-headland-3-0`: 453 点。
  - `h5-river-river-bend-3-1`: 420 点。
  - `h5-fmg-relief-auto-1-1`: 130 点。
  - どれも岩体の格子の判定（`CLIFF_CELL_GRADE`）から外れた、細い急斜面である。
- **岩の近くに残った森林**: 45° を超える所の森林が多いのは、`cuesta-crest`（0.08〜0.24）と `escarpment-edge`（0.11〜0.23）である。崖縁から 200 m ほど離れた急斜面で、岩体の面の帯（崖縁から地面が緩むまで）の外にある。原因は未特定。
- **生成時間**: `Relief scale` 3 で長い例がある。
  - 最長は `h5-standalone-pinnacle-3-1` の 94 s、次が `h5-standalone-escarpment-edge-3-1` の 59 s。
  - H5 の前のコードでも、同じ構成の `h5-standalone-pinnacle-3-0` は 19.5 s かかっていた（H5 の後は 20.0 s）。
- **目視（2D）**: 書き出した SVG を画像にして見た。`summit-crag`（`Relief scale` 3）では、崖縁に沿って崖記号が並び、面の帯から森林が抜け、つづら折りの登城路が見えた。`pinnacle`（`Relief scale` 3、シード 0）では、城が岩の上に建たず、岩から離れた所に建った。
- **目視（3D）**: 行っていない。
