# CE meshless 砦の急峻な要害地形 H3 計測（2026-12-14）

- 日付: 2026-12-14
- 設計: [ce-meshless-fort-steep-stronghold-relief.md](../plan/ce-meshless-fort-steep-stronghold-relief.md) §15・§20（段階 H3）
- 全量データ: [ce-meshless-fort-relief-h3-20261214.json](ce-meshless-fort-relief-h3-20261214.json)（24 KB、SHA-256 `a035cbcc8a1e36da89ecc0edb382c3ba23235d1f4f1198f41450a4051fa88b92`）
- 計測したコード: コミット `661b4b925`（`feature/unlimited-fort-steep`）の上の H3 の作業ツリー
- 比較の元: [H2 計測](ce-meshless-fort-relief-h2-20261214.md)（地形だけを単独で組み立てた計測）

## 条件

- 対象: 砦（`settlementGroup === "fort"`）を、生成の流れ全体（`dispatchVectorGeneration`、土地利用なし）で生成した。H2 と違い、道・城・城壁まで作る。
- 経路と設定の内訳は 15 通り × 3 シード（`h3-<route>-<fortTerrain>-<population>-<0..2>`）の 45 本。
  - 単独・内陸: `fortTerrain` の `auto` と、`river-bend`・`coastal-headland`・`lowland-moated` を除く 9 種。人口 250。`spur-fort` は人口 800 も測った。
  - 単独・川: `river-bend`、合成した川 `meander`。
  - 単独・海: `coastal-headland`、合成した海岸 `bay`。
  - FMG・平ら: 固定入力 `gothengsfeld-20261012`（標高 7 m で一様）、人口 600、`fortTerrain` は `auto`。
  - FMG・起伏: 固定入力 `hrafjorni-shore-corner-20261130`（3〜42 m）、人口 500、`fortTerrain` は `auto`。
- 時代は `highMedieval`、`Relief scale`（`elevationRelief`）は既定の 1、生成範囲は `FRAME`（1,200 m、市の半径 396 m）。
- 各シードを `frameScale` 1 と 2 で生成し、両者を比べた。
- 再現コマンド（約 35 秒）:

  ```sh
  CE_FORT_RELIEF_H3_OUT=$PWD/docs/analytics/ce-meshless-fort-relief-h3-20261214.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH3Audit.cli.test.ts
  ```

  生成時間（`ms`）は実行ごとに変わるので、再実行した JSON の SHA-256 は一致しない。そのほかの値は同じになる。

## 指標の定義

- **城と岩の中心の距離（`castleRockDistanceMeters`）**: 城の区画（`feature:castle` の `boundary`）の重心と、岩体（`fort:stronghold-rock`）の崖縁（`brow`）の重心の距離。
- **岩の上の割合（`castleOnRockShare`）**: 城の区画の面積のうち、崖縁の内側にある割合。0.9 以上を「岩の上に建つ」と数えた。
- **比高（`riseMeters`）**: 岩体の頂部の高さ − 麓の街道交点（`site.center`）の地面の高さ。
- **文書の検証**: `validateVectorDocument` の違反の数。
- **水中の城壁**: `detectWallWaterViolations`（2.0 m）の違反の数。
- **`frameScale` の一致**: 地形の部品（`relief.parts`）が JSON で同じで、城の重心のずれが 0.1 m 未満。

## 経路・設定別の集計

| 経路 / `fortTerrain` / 人口 | 本数 | 岩の上 | 中心の距離 最大 (m) | 岩の上の割合 最小 | 比高 平均 (m) | 生成時間 平均 (ms) | 検証違反 | 水中の城壁 | `frameScale` 不一致 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `standalone/auto/250` | 3 | 3/3 | 4.5 | 1 | 139.6 | 104 | 0 | 0 | 0 |
| `standalone/spur-fort/250` | 3 | 3/3 | 13.3 | 1 | 96.2 | 106 | 0 | 0 | 0 |
| `standalone/summit-crag/250` | 3 | 3/3 | 16.2 | 0.985 | 90.7 | 124 | 0 | 0 | 0 |
| `standalone/ridge-crest/250` | 3 | 3/3 | 16.7 | 1 | 181.6 | 158 | 0 | 0 | 0 |
| `standalone/mountain-pass/250` | 3 | 3/3 | 5.1 | 0.996 | 149.7 | 112 | 0 | 0 | 0 |
| `standalone/escarpment-edge/250` | 3 | 3/3 | 2.5 | 0.981 | 100.7 | 86 | 0 | 0 | 0 |
| `standalone/crag-and-tail/250` | 3 | 3/3 | 19.7 | 1 | 102.3 | 98 | 0 | 0 | 0 |
| `standalone/cuesta-crest/250` | 3 | 3/3 | 3.7 | 0.987 | 127.5 | 139 | 0 | 0 | 0 |
| `standalone/mesa/250` | 3 | 3/3 | 17.3 | 1 | 116.7 | 161 | 0 | 0 | 0 |
| `standalone/pinnacle/250` | 3 | 3/3 | 6.6 | 0.982 | 201.3 | 77 | 0 | 0 | 0 |
| `standalone/spur-fort/800` | 3 | 3/3 | 9.8 | 1 | 188.7 | 102 | 0 | 0 | 0 |
| `river/river-bend/250` | 2 | 2/2 | 12.1 | 0.97 | 85.7 | 494 | 0 | 0 | 0 |
| `coast/coastal-headland/250` | 3 | 3/3 | 21.1 | 0.95 | 127 | 226 | 0 | 0 | 0 |
| `fmg-flat/auto/600` | 3 | 3/3 | 19.6 | 0.979 | 179.5 | 344 | 0 | 0 | 0 |
| `fmg-relief/auto/500` | 3 | 3/3 | 21.3 | 0.979 | 139.5 | 316 | 0 | 0 | 0 |

まとめると次のとおり。

- **城の位置**: 生成できた 44 本の全件で、城が岩体の上に建った（岩の上の割合 0.95 以上、中心の距離 21.3 m 以下）。中心の距離が 0 でないのは、城の区画を長方形で置き、複郭では外郭の分だけ重心がずれるためである。
- **`frameScale`**: 44 本の全件で、地形の部品が一致し、城の重心のずれは 0 m だった。
- **検証と水中の城壁**: 全件で 0 件。
- **比高**: 3.4〜319.6 m。3.4 m の 1 本（`standalone/auto/250` のシード 2）は、自動抽選で `lowland-moated` を引いた低地の平城である。
- **生成時間**: 平均 169 ms、最大 494 ms（町全体の生成を含む、`frameScale` 1 の側）。

## 生成できなかった 1 本

`river/river-bend/250` のシード 2（`h3-river-river-bend-250-2`）は、市民の中心を置く処理（`seedVectorCivicCentre` → `vectorCivicOffset` → `pathSurface`）で `width-fold` の例外を投げた。

- コミット `661b4b925`（H2、要害の地形を生成の流れに入れる前）でも同じシードで同じ例外が出る。H3 の変更で起きたものではない。
- 道の幅の帯を作る時に、道の折れが急すぎて帯が裏返る例外である。川を渡る道の形が原因と見られる。H4 で登城路と道の経路を作り直す時に併せて調べる。

## 修正の過程で見つかった事柄

監査の最初の実行では、45 本のうち 4 本で城が岩から 270〜840 m 離れた所に建ち、ほかに 1 本で岩が麓の街道交点を覆った（比高 0 m）。設計図（`buildStrongholdBlueprint`）に次の 3 つを足して直した。

1. **道から離す**: 既にある道（`roadLines`）から城の半径 ＋ 50 m（`ROAD_CLEARANCE_METERS`、門前の土地と道の半幅）を空ける規則。城の区画が道の帯に重なり、城の配置（`reserveVectorCastle`）が設計図の位置を捨てていた（単独 2 本・FMG 1 本）。
2. **川の水面から離す**: FMG の川は幅が広く、中心線（`riverLines`）からの距離では足りなかった。川の水面の多角形（`riverPolygons`）も城の水域の規則に入れた（FMG 1 本）。
3. **広い崖縁の距離**: 実際の城の大きさを渡すようになって、`mesa`（崖縁の倍率 1.8）の丘では崖縁が段階の距離（200 m 前後）より広くなった。段階の距離で規則を守れない時は、「崖縁の届く距離 ＋ 比高 × 0.6 ＋ 20 m」とその 1.2 倍の距離も試す。
