# CE meshless 砦の段状の城 P4b の記録（2026-12-16）

- 日付: 2026-12-16
- 設計: [ce-meshless-fort-stepped-castle.md](../plan/ce-meshless-fort-stepped-castle.md) §3.2・§4・§6.1・§11・§15（段階 P4b）
- 全量データ: [ce-meshless-fort-stepped-castle-p4b-20261216.json](ce-meshless-fort-stepped-castle-p4b-20261216.json)（220 KB、SHA-256 `c8f4642ecd0aa972be33909c08f098ae7ce320dd1a2b3022e3a0b0460c7d3964`）
- 比較の元: [ce-meshless-fort-stepped-castle-p4a-20261216.md](ce-meshless-fort-stepped-castle-p4a-20261216.md)（P4a）

## 入れたもの

P4b で、山の頂点（主郭）から登城側の主背骨だけでなく、反対側・側面の自然斜面へ下る副背骨（`branch`: `"flank-1"` / `"flank-2"`）を導入し、木構造の段・外周城壁・石段・両斜面への施設分散配置を実装した。

| 対象 | 内容 |
| --- | --- |
| 型・検証（`castleTiers.ts`） | `CastleTier` に `branch?: CastleTierBranch` と `parentN?: number` を追加し、`castleTierProblems` の郭数上限を `CASTLE_TIER_MAX_COUNT`（9）へ合わせた |
| 副背骨の段生成と施設分散（`castleTierPlan.ts`） | `planCastleTiers` に `flankSpines?: Point[][]` を追加し、主郭から 0〜2 本の副背骨へ最大 3 段の副郭（`upper-ward`・`lower-ward`）を展開できるようにした。保存時の役割順単調性（§5.4）を保つため、最終採番 `n` を役割ランク順（`summit` → `upper-ward` → `lower-ward` → `gate-ward`）に揃えた。`placeCastleComponents` は段ごとの配置件数が少ない段を優先して両斜面へ建物を均等分散し、親段からの向きに合わせて配置する。`castleTierParent`・`isMultiBranchCastleTiers` を新設し、`castleTierWorks` を木構造の親段接続に対応させた |
| 副背骨の自動探索と木構造城壁・城門（`castle.ts`） | `flankSpinesForRock` で反対側・側面の自然斜面（12〜42°・非水域）を最大 2 本抽出し、`steppedFortSites` で複数枝（両斜面展開）の候補を優先試行するようにした。`steppedCastleCurtain` を `castleTierParent` ベースの木構造対応にし、`lowestTierEnd` が必ず主背骨の門郭（`gate-ward`）へ城門を開くようにした。また 2D シンボル高さ `heightMeters` を `0..100` にクランプし、副背骨の段が城門段より低い場合でも文書検証を通るようにした |
| H6 監査の指標追加（`fortReliefH6Audit.cli.test.ts`） | `multiBranch` と `multiBranchRate`（両側に斜面を持てる地形の高地・山岳での両斜面展開率）を追加した |

## 結果（114 本）

| 基準 | P4a | P4b |
| --- | --- | --- |
| 生成エラー | 0 | **0** |
| 文書の検証の違反（`validateVectorDocument`） | 0 | **0** |
| 城門アプローチの違反（`checkFortApproach`） | 0 | **0** |
| 水中の城壁（`wallWaterViolations`） | 0 | **0** |
| 城が岩体から外れた本数（`castleOffRock`） | 0 | **0** |
| 未配置の城（`castle-unplaced`） | 0 | **0** |
| 診断 `fort-castle-unreachable` | 0 | **0** |
| 段の上に建った城（`tiers >= 2`） | 88 本 | **88 本** |
| 両斜面展開の城（`multiBranchCount`） | — | **59 本** |
| 両斜面展開の割合（`multiBranchRate`、目標: 過半数） | — | **21 / 24（87.5%）** |
| 主郭の床の割合 10〜25% 達成（`mesa` 除く） | 84 / 84（100%） | **84 / 84（100%）** |
| `frameScale` 1・2 の一致 | 43 / 43、ずれ 0 m | **43 / 43、ずれ 0 m** |
| 生成時間 | 中央値 432 ms、最大 3.5 s | 中央値 485 ms、最大 3.6 s |
| 描画時間 | 中央値 733 ms、最大 3.0 s | 中央値 760 ms、最大 3.0 s |
| 3D の地面の floats の最大 | 1,574,028 | 1,543,278（予算内） |
| 城の部品の floats の最大（上限 164,208） | 85,848 | 109,194（予算内） |
| `VectorRelief` の JSON の最大 | 31.5 KB | 32.8 KB（予算内） |

段階別の段数・主郭割合・城内高低差は次のとおり。

| 段階 | 1 段 | 2 段 | 3 段 | 4 段 | 5 段 | 6 段 | 7 段 | 8 段 | 主郭割合 10〜25%（`mesa` 除く） | 城内で登る高さの最大 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 丘（35） | 12 | 10 | 7 | 5 | 1 | — | — | — | 23 / 23 | 8.0 m |
| 高地（42） | 9 | 8 | 5 | 13 | 3 | 2 | 1 | 1 | 30 / 30 | 37.2 m |
| 山岳（37） | 5 | 8 | 9 | 3 | 5 | 2 | 1 | 4 | 31 / 31 | 48.5 m |

## テスト

- [castleTierPlan.test.ts](../../src/city-editor/generators/vector/generation/castleTierPlan.test.ts) に、山の両斜面（`+X`・`-X`）への副背骨展開と両斜面への建物分散配置を検証する単体テストを追加した。
- [steppedCastle.test.ts](../../src/city-editor/generators/vector/generation/steppedCastle.test.ts) で、山岳の `summit-crag` が両斜面展開（`isMultiBranchCastleTiers`）され、全段が親段より低く、石段・段違い城壁・全施設配置を満たすことを検証した。
- 関連テスト 6 ファイル・45 件がすべて成功した（`castleTiers.test.ts`、`castleTierPlan.test.ts`、`steppedCastle.test.ts`、`strongholdRelief.test.ts`、`fortTerrainArchetypes.test.ts`、`fortStrongholdSite.test.ts`）。
- H6 監査（114 本）再現コマンド:

  ```sh
  CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/ce-meshless-fort-stepped-castle-p4b-20261216.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
  ```

## 次の作業

設計書 §15 の **P5**（3D の構成要素ごとの基壇・擁壁・石段・段違いおよび傾斜城壁・自然斜面の温存と、2D の描き分け）。
