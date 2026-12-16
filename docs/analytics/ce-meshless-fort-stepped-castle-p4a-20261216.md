# CE meshless 砦の段状の城 P4a の記録（2026-12-16）

- 日付: 2026-12-16
- 設計: [ce-meshless-fort-stepped-castle.md](../plan/ce-meshless-fort-stepped-castle.md) §6.2・§8・§9.1・§15（段階 P4a）
- 全量データ: [ce-meshless-fort-stepped-castle-p4a-20261216.json](ce-meshless-fort-stepped-castle-p4a-20261216.json)（217 KB、SHA-256 `a22fccb90f301301f8da188bdc42178da76765d9c4603f70951ed325c24c1cea`）
- 比較の元: [ce-meshless-fort-stepped-castle-p3-20261215.md](ce-meshless-fort-stepped-castle-p3-20261215.md)（P3）

## 入れたもの

P4a で、岩体のメサ化解消（`brow` の縮小・両側自然斜面の確保）、設計図の背骨の向き規則（`gateReachable`）、および城が岩体から外れないための斜面下方延長・フォールバック（§8・§9.1）を入れた。

| 対象 | 内容 |
| --- | --- |
| 岩体の頂部縮小（`strongholdBlueprint.ts`） | `mesa` と `lowland-moated` 以外の地形で、`brow` の半径を主郭サイズ（面積目標の 22% 相当、最小半径 15 m）＋余裕 4 m（`STEPPED_BROW_MARGIN_METERS`）へ縮小した |
| 自然斜面の確保（`strongholdBlueprint.ts`） | 山城地形（`summit-crag`・`ridge-crest`・`spur-fort`・`mountain-pass`・`river-bend`・`crag-and-tail`・`cuesta-crest` 等）の登城側と反対側／側面に 30°〜36° の自然斜面を残し、42° 未満の斜面を `cliff` へ変換しないようにした |
| 背骨の向き選定（`strongholdBlueprint.ts`） | 城門予定地の地図端からの余裕 60 m・水域回避・粗い騾馬道勾配（18%）を見る `gateReachable` を追加し、`accessOffsets` に街道寄りの方位も補った。さらに `hub` から岩体への河川・海ポリゴン横断（`crossesWaterPolygons`）にペナルティを課した |
| 主郭の縮小と岩体優先（`castle.ts`） | `mesa`・`lowland-moated` 以外の岩体では、主郭の床面積を目標の 18%（最小 250 m²）で作って段を足すようにした。岩体候補（`rockCandidate`）はすべての `roadGaps`・`waterClearances` で他候補より先に試し、`sameBankAsHub` による過剰な棄却を外した |
| 背骨の曲げ・急勾配登城路・最終フォールバック（`castle.ts`） | 背骨の下部を `hub` 方向へ最大 90° 曲げる `bentSpineTowardHub`、`strongholdAscentRoute` への石段徒歩道（55%）と自己交差しない直線フォールバック、および `raiseVectorCastle` の最終フォールバック（診断 `fort-castle-unreachable`）を入れた |
| 段の最小面積と奥行き（`castleTiers.ts`・`castleTierPlan.ts`） | `TIER_MIN_AREA_M2` を主郭 250 m²・他の段 200 m²、`BAND_MAX_METERS` を 32 m へ見直した |
| H6 監査の基準更新（`fortReliefH6Audit.cli.test.ts`） | `SUMMIT_SHARE` を 10〜25%（`mesa` 除く）、`TIER_TARGETS` を改訂後の §11 に合わせた |

## 結果（114 本）

| 基準 | P3 | P4a |
| --- | --- | --- |
| 生成エラー | 0 | 0 |
| 文書の検証の違反（`validateVectorDocument`） | 0 | 0 |
| 城門アプローチの違反（`checkFortApproach`） | 0 | 0 |
| 水中の城壁（`wallWaterViolations`） | 0 | 0 |
| 城が岩体から外れた本数（`castleOffRock`） | 5 | **0** |
| 未配置の城（`castle-unplaced`） | 0 | **0** |
| 診断 `fort-castle-unreachable` | 0 | **0** |
| 段の上に建った城（`tiers >= 2`） | 66 本 | **88 本** |
| 主郭の床の割合 10〜25% 達成（`mesa` 除く） | —（旧基準 25〜45%） | **84 / 84（100%）** |
| `frameScale` 1・2 の一致 | 43 / 43、ずれ 0 m | 43 / 43、ずれ 0 m |
| 生成時間 | 中央値 417 ms、最大 4.6 s | 中央値 432 ms、最大 3.5 s |
| 描画時間 | 中央値 789 ms、最大 3.0 s | 中央値 733 ms、最大 3.0 s |
| 3D の地面の floats の最大 | 1,331,403 | 1,574,028（予算内） |
| 城の部品の floats の最大（上限 164,208） | 88,170 | 85,848 |
| `VectorRelief` の JSON の最大 | 31.8 KB | 31.5 KB |

段階別の段数・主郭割合・城内高低差は次のとおり。

| 段階 | 1 段 | 2 段 | 3 段 | 4 段 | 5 段 | 7 段 | 主郭割合 10〜25%（`mesa` 除く） | 城内で登る高さの最大 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 丘（35） | 9 | 26 | — | — | — | — | 26 / 26 | 8.0 m |
| 高地（42） | 9 | 22 | 6 | 1 | 4 | — | 30 / 30 | 23.0 m |
| 山岳（37） | 8 | 19 | 1 | 2 | 4 | 3 | 28 / 28 | 48.5 m |

## テスト

- [steppedCastle.test.ts](../../src/city-editor/generators/vector/generation/steppedCastle.test.ts) に、P3 で岩体から外れていた standalone・FMG の 4 ケース（`h6-standalone-cuesta-crest-1`、`h6-fmg-flat-auto-0`、`h6-fmg-flat-auto-1`、`h6-fmg-relief-auto-1`）が岩体の上に建つことを検証する回帰テストを追加した。
- 関連テスト 6 ファイル・44 件がすべて成功した（`castleTiers.test.ts`、`castleTierPlan.test.ts`、`steppedCastle.test.ts`、`strongholdRelief.test.ts`、`fortTerrainArchetypes.test.ts`、`fortStrongholdSite.test.ts`）。
- H6 監査（114 本）再現コマンド:

  ```sh
  CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/ce-meshless-fort-stepped-castle-p4a-20261216.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
  ```

## 次の作業

設計書 §15 の **P4b**（副背骨による反対側・側面斜面への段・構成要素の展開）。
