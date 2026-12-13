# CE meshless 砦の急峻な要害地形 H0 ベースライン（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-steep-stronghold-relief.md](../plan/ce-meshless-fort-steep-stronghold-relief.md) §3.2・§12・§15（段階 H0）
- 全量データ: [ce-meshless-fort-relief-h0-20261214.json](ce-meshless-fort-relief-h0-20261214.json)（26 KB、SHA-256 `7f755f0563d316dfbc779a724dc9989b60d15f56cbb108697a5b4ad4de1adf1a`）
- 計測したコード: コミット `628b73838`（`feature/ce-meshless-fort`）の作業ツリー

## 条件

- 対象: `fortTerrain` に 8 種のアーキタイプをそれぞれ明示し、各 3 シード（`fh0-<archetype>-<0..2>`）の計 24 本を、CE meshless の生成（`dispatchVectorGeneration`、`landUse: false`）で作った。
- 人口: シードの番号順に 80・350・800 人。
- 地図: `extentMeters: 1200`、`cityRadiusMeters: 396`。
- 水域: `river-bend` は川（`meander`）、`coastal-headland` は湾（`bay`）を付けた。ほかの 6 種は内陸。
- `Relief scale`（`elevationRelief`）は既定の 1。
- 再現コマンド（24 本で約 20 秒）:

  ```sh
  CE_FORT_RELIEF_H0_OUT=$PWD/docs/analytics/ce-meshless-fort-relief-h0-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH0Audit.cli.test.ts
  ```

## 指標の定義

指標の計算は [fortTerrainMetrics.ts](../../src/city-editor/generators/vector/validation/fortTerrainMetrics.ts) の `evaluateStrongholdReliefMetrics`・`sampleStrongholdReliefMetrics`・`accessRouteMetrics`（H0 で追加）で行う。

- **測る地面**: 断崖・急斜面・比高は、門前土工（`platform`・`ditch`・`mound`）を除いた仕上がりの地面で測る。この地面には川の谷・海岸の整形・城の立地地形 `castle-landform` を含む。掘った堀を断崖と数えないためである。土工を含めた断崖の高さは `maxCliffWithEarthworksMeters` に分けて記録した。
- **`castleRiseMeters`**: 城壁の輪郭（`castle:curtain`）上の点と中心の平均の高さから、麓の街道交点（`doc.site.center`）の高さを引いた値。
- **`maxCliffMeters`**: 城壁の輪郭から外へ伸ばした 32 本の線に沿って 1 m ごとに高さを読み、60° より急に下る区間が続く高さの最大。45° で同じように数えた値は `maxSteepDropMeters`。
- **`cliffArcShare`**: 8 m 以上の断崖（60°）がある線の割合。
- **`steepShare45`・`steepShare60`**: 城の中心から 300 m 以内を 3 m 間隔で読み、45°・60° を超える面積の割合。
- **登城路（`castle:approach`）の内訳**: 2 m ごとの勾配で、車道（11.5% 以下）・騾馬道（18% 以下）・石段（それを超える）に分けた長さ。
- **`terrainRenderFloats`**: 3D の地面の格子（`vectorRenderData(...).terrain.points`）の頂点数 × 3。

## アーキタイプ別の集計（各 3 本の平均）

| アーキタイプ | 城の比高 (m) | 比高の最大 (m) | 断崖 60° (m) | 急斜面 45° (m) | 断崖の方位割合 | 45° 超の面積 | 60° 超の面積 | 守られた方位割合 | 城と交点の距離 (m) | 登城路 (m) | 生成 中央値 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `spur-fort` | 33.3 | 40.8 | 15.9 | 17.4 | 0.573 | 1.0% | 0.6% | 1.000 | 188 | 242 | 538 |
| `summit-crag` | 5.2 | 40.1 | 20.1 | 21.5 | 0.813 | 1.5% | 0.9% | 0.875 | 201 | 381 | 1,001 |
| `ridge-crest` | 19.7 | 27.3 | 13.8 | 14.7 | 0.542 | 1.0% | 0.6% | 0.854 | 156 | 211 | 531 |
| `mountain-pass` | 39.1 | 58.9 | 9.8 | 18.3 | 0.042 | 0.6% | 0.1% | 0.875 | 266 | 509 | 678 |
| `river-bend` | 60.2 | 70.6 | 4.7 | 10.6 | 0.021 | 0.1% | 0.0% | 0.771 | 229 | 523 | 478 |
| `escarpment-edge` | 38.2 | 44.4 | 24.4 | 39.9 | 0.823 | 3.1% | 1.0% | 1.000 | 225 | 254 | 449 |
| `coastal-headland` | 67.7 | 89.1 | 12.4 | 14.1 | 0.396 | 1.1% | 0.5% | 0.605 | 297 | 555 | 284 |
| `lowland-moated` | 3.7 | 8.5 | 0.0 | 0.0 | 0.000 | 0.0% | 0.0% | 0.042 | 258 | 141 | 124 |

全 24 本で、次の結果だった。

- 生成エラー 0 件、`validateVectorDocument` の違反 0 件、城門アプローチの違反（`checkFortApproach`）0 件、CS の `wallWaterViolations` 0 件。
- `VectorRelief` の JSON は最大 25,787 文字。
- 3D の地面の格子は最大 732,228 floats。

## 設計の合格基準（§3.2）との差

既定の段階は高地（`upland`）なので、高地の基準と比べた。

| 指標 | 高地の基準 | 現状 |
| --- | --- | --- |
| `castleRiseMeters` | 70〜160 m | 平均 3.7〜67.7 m。24 本中、70 m 以上は 3 本だけ（`river-bend` 1 本、`coastal-headland` 2 本） |
| `maxCliffMeters` | 30 m 以上 | 平均 0〜24.4 m。30 m 以上は 24 本中 1 本だけ（`escarpment-edge-0` の 36.4 m） |
| `steepShare45` | 4〜15% | 全アーキタイプの平均で 0〜3.1%。基準に届いたのは 24 本中 1 本（`escarpment-edge-0` の 4.5%） |
| `defensibleArcShare` | 0.4〜0.85 | 0.60〜1.00（低地の水城を除く）。今の判定（20 m 先で勾配 28%、または 10 m 下る）は緩く、断崖の割合（`cliffArcShare`）と大きく食い違う。H2 からは `cliffArcShare` を併せて見る |

山岳（`castleRiseMeters` 150 m 以上、断崖 80 m 以上）に届いた例はなく、グアイタの塔の約 200 m の断崖との差は大きい。

## 観測した事柄

1. **城が麓の交点より低い例がある**: `summit-crag-0` では、城が麓の街道交点より 48.8 m 低かった（城の頂部 45.4 m、交点 93.4 m）。交点が峰の上にあり、城がその脇に建っている。§2.2-10（地形を作ってから地点を探す順序）の典型例で、設計図を先に決める H3 で解消を確かめる。
2. **城の立地地形が全例で入っている**: 24 本すべての地形に `castle-landform` が入っていた（コミット `c8a97024e` の「城の下の局所の立地地形」）。計測した断崖の多くは、この部品の崖（`cliff-crag`）による。広域の格子だけの断崖は、さらに低い。H1・H2 で `rock-mass` に置き換える時に、`castle-landform` を残すかどうかを決める。
3. **海岸の砦は城門アプローチの検査を通っていない**: `coastal-headland` の 3 本では、`fortApproachGeometry` が城門アプローチの形を返さなかった。そのため、`checkFortApproach` の違反 0 件はこの 3 本を検査していない。H4 で原因を確かめる。
4. **石段の長さは地面に沿った勾配で数えている**: 登城路のうち勾配 18% を超える区間は、24 本で 0〜164 m あった。ただし、`accessRouteMetrics` は道の路面ではなく地面に沿って勾配を数えている。そのため、橋（`crag-viaduct`）や堀を渡る区間の深さも石段として数えている。H4 では、道の路面（`reliefRoads` の `surfaceAt`）に沿って測るように直す。
5. **描画と時間の余裕**: 3D の地面の格子（`renderData.ts`）は 0.59〜0.73 M floats だった。この格子は `projectTerrainGeometry` の予算（`RENDER_BUDGET`、1 面あたり 1.8 M floats）とは別の格子である。生成時間の中央値は 124〜1,001 ms だった。

## 次の作業

H1（`rock-mass` の部品と `max` 合成）。
