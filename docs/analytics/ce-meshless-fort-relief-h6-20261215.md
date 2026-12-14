# CE meshless 砦の急峻な要害地形 H6 総合検証（2026-12-15）

- 日付: 2026-12-15
- 設計: [ce-meshless-fort-steep-stronghold-relief.md](../plan/ce-meshless-fort-steep-stronghold-relief.md) §3.2・§13・§15・§23（段階 H6）
- 全量データ: [ce-meshless-fort-relief-h6-20261215.json](ce-meshless-fort-relief-h6-20261215.json)（104 KB、SHA-256 `6ace35b03dbdc5be2669c8a78e00a2fa17db24773be3978737da1344e5c7a3ad`）
- 計測したコード: `feature/unlimited-fort-steep` の H5 のコミット（`f2dcdb3f8`）の上の H6 の作業ツリー

## 条件

- 生成の流れ全体（Generate city と同じ `vectorCityRequest` → `dispatchVectorGeneration`）で 114 本を測った。
  - `Relief scale`（`elevationRelief`）1: 14 通りの地形 × 比高の段階 3 種（`fortRelief` に `hill`・`upland`・`mountain` を明示）× 2 シード ＝ 84 本と、`lowland-moated`（段階は常に丘）2 本。
  - `Relief scale` 3: 14 通りの地形 × 段階の自動（`fortRelief: "auto"`）× 2 シード ＝ 28 本。
  - 14 通りの地形は次のとおり。単独・内陸の 10 通り（`auto` と、`lowland-moated` を除く急峻な 9 種）、単独・川（`river-bend`）、単独・海（`coastal-headland`）、FMG・平ら（固定入力 `gothengsfeld-20261012`、人口 600）、FMG・起伏（固定入力 `hrafjorni-shore-corner-20261130`、人口 500）。
- 単独の人口は 250、時代は `highMedieval`、生成範囲は 1,200 m、森林は `mode: "surroundings"`・`density: "standard"`。
- `Relief scale` 1 のシード 0（43 本）は `frameScale` 2 でも生成し、地形の部品と城の位置を比べた。
- 生成時間（`generateMs`）は、H4・H5 の監査と違い、地形を組み立てる `vectorCityRequest` を含む。
- 再現コマンド（約 3 分）:

  ```sh
  CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/ce-meshless-fort-relief-h6-20261215.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
  ```

  生成時間・描画時間は実行ごとに変わるので、再実行した JSON の SHA-256 は一致しない。

## §3.2 の共通基準

| 基準 | 結果 | 判定 |
| --- | --- | --- |
| 生成エラー | 0 / 114 | 満たす |
| 文書の検証（`validateVectorDocument`） | 違反 0 件 | 満たす |
| 城門アプローチ（`checkFortApproach`） | 違反 0 件。`fortApproachAudit.cli.test.ts` の 105 本も違反 0 件 | 満たす |
| 水中の城壁（`wallWaterViolations`） | 0 件 | 満たす |
| 登城路のつながり | 登城路のある 114 本の全件でつながった | 満たす |
| `frameScale` 1・2 | 43 本の全件で地形の部品が一致し、城の重心のずれは 0 m | 満たす |
| 生成時間 | 中央値 327 ms（`Relief scale` 1 は 263 ms、3 は 591 ms）、最大 3.2 s | 下の「生成時間」を参照 |
| `VectorRelief` の JSON | 最大 28.4 KB（予算 60 KB） | 満たす |
| 3D の地面 | 座標の floats の最大 1,331,403（`RENDER_BUDGET` 1,800,000 の 74%） | 満たす |

## 段階の設定（`fortRelief`）と上限の診断

- 明示した段階は 84 本の全件で守られた（FMG の砦でも、FMG の標高から決まる段階より明示が勝つ）。
- 上限（320 m）で丸めた 13 本（すべて `Relief scale` 3）の全件で、診断 `fort-relief-capped` が出た。文書の `context.fortStronghold.askedRiseMeters` に、倍率が求めた比高が残る。

## §3.2 の地形の基準（`Relief scale` 1、`lowland-moated` を除く 84 本）

| 段階 | 本数 | `castleRiseMeters` | `maxCliffMeters` | `steepShare45`（下回り / 上回り） | `guardedArcShare`（下回り / 上回り） | 4 指標とも |
| --- | --- | --- | --- | --- | --- | --- |
| 丘 | 28 | 28 | 26 | 18（0 / 10） | 23（2 / 3） | 14 |
| 高地 | 28 | 26 | 26 | 23（3 / 2） | 15（0 / 13） | 12 |
| 山岳 | 28 | 25 | 25 | 18（4 / 6） | 20（0 / 8） | 11 |

単独で組み立てる H2 の監査（99 本、`fortReliefH2Audit.cli.test.ts`）では、4 指標とも満たすのは丘 27/33・高地 27/33・山岳 28/33 だった。生成の流れ全体で満たす割合が下がる理由は、次の 2 つである。

- **`steepShare45` の上回り**: 城の区画の重心から 300 m の円で測るため、断崖が長い `cuesta-crest`・`mountain-pass`・`ridge-crest` は、山岳で 22〜34%、丘で 6.6〜8.4% になる。
- **`guardedArcShare` の上回り**: 高地・山岳の `spur-fort`・`summit-crag`・`mesa`・`ridge-crest` で 0.875〜0.97。登り口は 1 方位（32 方位のうち 1〜3）だけなので、ほかがすべて断崖になる。

比高・断崖を外した 9 本の内訳は次のとおり。

- **城が岩体から外れた**: 3 本（下の「残った不具合」の 1）。
- **海の砦の比高が設計図の半分以下**: 4 本（下の「残った不具合」の 2）。
- **丘の断崖が基準の 8 m に届かない**: 2 本（`coastal-headland` の丘、7.1・7.2 m）。

## 登城路の崖

登城路が 45° を超える段差を登る所は、`Relief scale` 1 で 8 本（86 本中）、3 で 19 本（28 本中）に残った。H4 の監査（`Relief scale` 1 だけ、44 本中 2 本）より多い。`Relief scale` 3 では、登城路が見つからずに直線の予備の道になる例が多い。

## 生成時間

- H5 の監査で 1 分を超えた例（`pinnacle` の `Relief scale` 3 で 94 s、`escarpment-edge` で 59 s）の原因は、登城路の探索（`strongholdAscentRoute` の `gradedRoute`）だった。
  - 同じ格子の一歩の崖の検査を、入ってきた向きごとに読み直していた（最大 9 回）。
  - 城門アプローチの型と街道ごとの試行で、同じ登城路を 60 回近く探し直していた。
- 次の 3 つを入れて、同じ例（`h5-standalone-pinnacle-3-1`）が 90.5 s から 5.1 s になった。
  - `gradedRoute` が一歩ごとの `crosses` の結果を覚える。
  - 登城路の地面の読みを 0.25 m の格子で覚え、同じ文書の試行の間で使い回す。
  - 同じ門から同じ街道への登城路を 1 回だけ探す。
- H6 の 114 本の最大は 3.2 s だった。

## 描画時間

中央値 650 ms（`Relief scale` 1 は 507 ms、3 は 1,139 ms）、最大 2.4 s。H5（平均 838 ms、最大 2.1 s）と同じ程度である。細分の閾値（`CLIFF_CELL_GRADE`）は変えていない。

## 残った不具合

1. **城が岩体から外れる（4 本）**: `mountain-pass`（山岳、シード 1）、FMG・平らの 2 本、`escarpment-edge`（`Relief scale` 3）。
   - 例の `h6-standalone-mountain-pass-1` では、登り口の尾が麓と反対の地図の隅へ向かい、地図の端で切れた。尾の終わりは麓より約 68 m 高く、そこから街道へ降りる道が `gradedRoute` で見つからない（探索の上限を 10 倍にしても見つからない）。
   - 予備の直線の道が自分と交わる（`self-intersection`）か、門に道が届かない（`gate-access`）ため、どの城門アプローチの型でも城が建たず、岩体から離れた町の範囲の中の地点に城が建った。
2. **海の砦の比高が設計図の半分以下（4 本）**: `coastal-headland` で、設計図の比高 54〜195 m に対し、測った比高が 21〜49 m。城は岩体の上に建っている（区画の 97% 以上）。原因は未調査で、海岸の処理が岩の頂部を下げている可能性がある。
3. **登城路の崖**: 上の「登城路の崖」のとおり。
