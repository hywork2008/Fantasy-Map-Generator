# CE meshless 砦の段状の城 P0 ベースライン（2026-12-15）

- 日付: 2026-12-15
- 設計: [ce-meshless-fort-stepped-castle.md](../plan/ce-meshless-fort-stepped-castle.md) §11・§15（段階 P0）
- 全量データ: [ce-meshless-fort-stepped-castle-p0-20261215.json](ce-meshless-fort-stepped-castle-p0-20261215.json)（163 KB、SHA-256 `9053ee3cdcfa41a8193c52a0b1e128e6f943bc1ff5bdd489da090643331a6c7c`）
- 計測したコード: `feature/stepped-castle` の `ba2b21f62` の上で、監査 [fortReliefH6Audit.cli.test.ts](../../src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts) に §11 の指標を足した作業ツリー。城の生成は変えていない
- 比較の元: [ce-meshless-fort-relief-h6-20261215.md](ce-meshless-fort-relief-h6-20261215.md)（S 設計 H6）

## 条件

- S 設計 H6 の監査と同じ 114 本（`Relief scale` 1 の 14 通りの地形 × 段階 3 種 × 2 シード ＋ `lowland-moated` 2 本、`Relief scale` 3 の 14 通り × 2 シード）。条件の詳細は H6 の記録を参照。
- 114 本すべてに岩体（`rock-mass`）と城がある。§11 の合否は、この 114 本を城の段階（`context.fortStronghold.reliefClass`）で分けて数えた。
- 再現コマンド（約 3 分）:

  ```sh
  CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/ce-meshless-fort-stepped-castle-p0-20261215.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
  ```

  生成時間・描画時間は実行ごとに変わるので、再実行した JSON の SHA-256 は一致しない。

## 監査に足した指標

§11 の指標は、3D が組み立てる城（`vectorCastleAssembly`）から読む。今の平面の城には段の型（`CastleTier`）が無いので、次のとおり読み替えた。

| 指標 | 識別子 | 今の平面の城での読み方 |
| --- | --- | --- |
| 段の数 | `tierCount` | 1。2 段の複郭（`buildFortMultiWardPlan`、3D の `innerTerrace`）がある時は 2 |
| 城の中で登る高さ | `castleInnerClimbMeters` | 内郭の床（`innerTerrace.topMeters`）− 城の床（`baseMeters`）。1 段なら 0 |
| 城の外で登る高さ | `castleOuterClimbMeters` | 城の床 − 登城路（`feature:castle:approach`）の城門から遠い端の地面の高さ（仕上がった地面 `heightAt`） |
| 接する段の差の最大 | `maxTierStepMeters` | 城の中で登る高さと同じ |
| 基壇・擁壁の高さの最大 | `maxFoundationMeters` | 次の 2 つの大きい方 |
| 　城の土台の外面 | `maxTerraceMeters` | 土台（`terrace`）の上面 − その外周の仕上がった地面の高さ。3D の土台の柱体（`renderData.ts`）と同じ読み方 |
| 　部品の裾 | `maxSkirtMeters` | 城壁・塔・門・建物・外塁の裾（`skirtMeters`・`segmentSkirtMeters`）の最大。裾は地面へ 2.5 m 埋めた深さを含み、上限は 36 m（`WALL_SKIRT_MAX_METERS`） |
| 床の切り土・盛り土 | `courtCutMeters`・`courtFillMeters` | 城壁の線の上で、土工の前の地面（`naturalHeightFunction`）が城の床より高い・低い最大。§5.2 の上限（切り土 8 m、盛り土 10〜14 m）の比較用で、§11 の合否には使わない |
| 主郭の床の広さの割合 | `summitAreaShare` | 内郭の土台の面積 ÷ 城壁の内側の面積の目標（`fortTargetCurtainArea`）。2 段の時だけ |
| 城の部品の floats | `castleRenderFloats` | 城の部品（`createCastleAssembly`）のメッシュの頂点座標の数 |
| 診断 | `fort-castle-unreachable` | 未実装なので常に 0 件 |

## §11 の結果（今の平面の城）

| 指標 | 合格基準 | 丘（35 本） | 高地（42 本） | 山岳（37 本） |
| --- | --- | --- | --- | --- |
| `tierCount` | 丘 1〜2、高地 2〜5、山岳 3〜7 | 35（1 段 29、2 段 6） | **6**（1 段 36、2 段 6） | **0**（1 段 33、2 段 4） |
| `castleInnerClimbMeters` | 丘 15・高地 60・山岳 120 m 以内 | 35（最大 6.4 m） | 42（最大 6.8 m） | 37（最大 6.8 m） |
| `castleOuterClimbMeters` | 320 m 以内（S 設計 §8.3 の車道 160 m ＋ 騾馬道 160 m） | 35（中央値 47 m、最大 152 m） | 42（中央値 113 m、最大 316 m） | 36（中央値 227 m、最大 321 m） |
| `maxTierStepMeters` | 12 m 以下 | 35 | 42 | 37 |
| `maxFoundationMeters` | 14 m 以下 | **22**（中央値 11.1 m、最大 68.9 m） | **24**（中央値 11.0 m、最大 73.7 m） | **20**（中央値 12.8 m、最大 84.5 m） |
| `summitAreaShare` | 25〜45%（2 段以上） | 6 / 6 | 6 / 6 | 4 / 4 |

114 本全体では次のとおり。

| 指標 | 合格基準 | 結果 |
| --- | --- | --- |
| `castleOffRock`（区画の 90% 未満が崖縁の内側） | 0 本 | **4 本**（H6 と同じ: `h6-standalone-mountain-pass-1`（山岳）、`h6-fmg-flat-auto-0`（高地）、`h6-fmg-flat-auto-1`（山岳）、`h6-standalone-escarpment-edge-1`（`Relief scale` 3）） |
| `fort-castle-unreachable` | 0 件 | 0 件（未実装） |
| `castleRenderFloats` | 今の最大の 2 倍以内 | 今の最大 82,104（中央値 3.3 万〜3.6 万）。P5 以降の上限は **164,208** |

S 設計 §3.2 の共通基準は H6 と同じく満たした（生成エラー 0、文書の検証の違反 0、城門アプローチの違反 0、`wallWaterViolations` 0、生成時間の中央値 325 ms・最大 3.2 s、地面の floats の最大 1,331,403）。

## 読み取れること

1. **段の数が足りない**: 高地の 36 本・山岳の全 37 本が 1〜2 段で、基準（高地 2〜5、山岳 3〜7）を満たさない。2 段になるのは段階の自動（`fortTerrain: "auto"`）の 16 本だけで、内郭の差は最大 6.8 m である。P2 の完了の基準（山岳で 3〜7 段）の比較の元になる。
2. **高低差はすべて城の外**: 城の中で登る高さは最大 6.8 m で、山岳では城の外で登る高さの中央値が 227 m ある。`h6-standalone-summit-crag-0`（`Relief scale` 3、比高 320 m）は 320.5 m で予算をわずかに超えた。段状の城が受け持つべき高さ（山岳で 60〜120 m）が、今はすべて登城路に掛かっている。
3. **基壇・擁壁の上限を超える 48 本は、すべて部品の裾が原因**: 城壁の外面から 3 m 先まで地面を読む壁の裾（`computeSegmentSkirtDepth`）が、崖縁の外の崖下を読んで深くなる。36 m の上限に達した例が 14 本ある。段状の城では、崖縁の上の城壁は岩の切り出し（`rock-cut`）の上に立ち、裾を石積みとして数えるかを P1 で決める必要がある。
4. **城の土台の外面が 14 m を超える 21 本は、単独の地形には無い**: 川（`river-bend` の `Relief scale` 3）・海（`coastal-headland`）・FMG の地形だけで起き、最大 84.5 m。城の床と岩体の頂部の高さがずれている。
   - 例: `h6-river-river-bend-1`（`Relief scale` 3、山岳）は城壁の線の上で土工の前の地面が城の床より 161.8 m 高く、`h6-fmg-flat-auto-1`（山岳）は 76.3 m 低い。
   - 海の砦の比高が設計図の半分以下になる H6 の残った不具合 2 と同じ地形で起きている。原因は未調査で、P2 で段の床の高さを決める前に確かめる。
5. **城の外で登る高さが負の 3 本**: `h6-standalone-mountain-pass-1`・`h6-fmg-flat-auto-0`（城が岩体から外れた例）と `h6-coast-coastal-headland-0`（山岳）。城門が登城路の麓より低い。
6. **主郭の割合**: 2 段の 16 本はすべて 34〜42% で、§6.2 の目安（25〜45%）に入っている。

## 次の作業

設計書 §15 の **P1**（段の型 `CastleTier`・土台の上限・`platform` の `face`）。上の 3・4 は P1・P2 の前提に関わるので、P1 で土台の数え方（裾を基壇・擁壁に数えるか）を決め、P2 の前に 4 の床の高さのずれを調べる。
