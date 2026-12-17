# 散らばった城 N4-2 の計測（2026-12-18）

- 設計書: [ce-meshless-fort-scattered-castle.md](../plan/ce-meshless-fort-scattered-castle.md) §9 の N4-2
- 全量: [ce-meshless-fort-scattered-castle-n4-2-20261218.json](./ce-meshless-fort-scattered-castle-n4-2-20261218.json)（31 KB）
- 計測: `src/city-editor/generators/vector/validation/fortOutpostN4Audit.cli.test.ts` の 2 本目（N4-2）
- 生成時間の比較の元: [N4-0 の全量](./ce-meshless-fort-scattered-castle-n4-0-20261218.json) の `generateMs`（同じ seed）

```sh
CE_FORT_OUTPOST_N4_2_OUT=docs/analytics/ce-meshless-fort-scattered-castle-n4-2-20261218.json \
CE_FORT_OUTPOST_N4_BASELINE=docs/analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.json \
  npx vitest run src/city-editor/generators/vector/validation/fortOutpostN4Audit.cli.test.ts -t "N4-2"
```

## 1. 測ったもの

- N4-0 と同じ独立生成の砦 44 枚（地形 11 種 × 高地・山岳 × seed 2 本、人口 250、`Relief scale` 1、`highMedieval`）。生成エラーは N4-0 と同じ 1 枚（`n4-coastal-headland-mountain-1`、`site-center-water`）。
- 生成した文書に保存された出郭（`feature:castle:outpost:*` の `platform`）を読み、設計書 §8 の指標を測った。
- 対象（§3.1）は 39 枚。うち守る区間の平均の落ち方が 55% を超える城（`steepGuardedStretches`）は 15 枚で、§8 の数の基準からは除く。

## 2. 結果

| 指標 | 基準（§8） | 高地 | 山岳 | 判定 |
| --- | --- | --- | --- | --- |
| 関門・小郭の数（急な区間を除く） | 山岳の 70% 以上で 2 以上、高地の 50% 以上で 1 以上 | 12 / 13（92%） | 10 / 11（91%） | 満たす |
| `routeGatesPassed` の中央値 | 山岳で 4 以上 | 4 | 6 | 満たす |
| `outpostClimbShare` の中央値 | 山岳で 0.5 以上 | 0.78 | 0.91 | 満たす |
| `steepGuardedStretches` | 記録する | 8 / 21 | 7 / 18 | （N4-0 と同じ 15 / 39） |
| 関門・小郭・物見塔 | — | 12・11・5 | 15・16・3 | — |

| 指標 | 基準 | 結果 |
| --- | --- | --- |
| `outpostFloorMismatch` | 0 | 0 |
| `outpostBypassable` | 0 | 0 |
| `outpostWaterViolations` | 0 | 0 |
| 袖壁の組み直しで水域・道・城に掛かる関門（`outpostWingClash`、本計測で追加） | — | 0 |
| 文書の検証（`validateVectorDocument`） | 0 | 0 |
| 城門アプローチの違反（`checkFortApproach`） | 0 | 0 |
| `wallWaterViolations`（`detectWallWaterViolations`、2.0 m） | 0 | 0 |
| 生成時間（N4-0 の同じ seed との比の中央値） | 増加 15% 以内 | 全体 1.07、出郭のある 23 枚 1.11、無い城 1.04 |
| 人口 5,000 の砦（`fortCompound.test.ts`、3 回） | 増加 15% 以内 | 2,904〜2,985 ms（N4-2 の前 2,935〜2,971 ms。この城は対象外） |

## 3. 分かったこと

1. **海岸の整形で床が下がる**: 地形は土工の後に海岸の整形（`coast.shape`）を掛けるので、岬の上の小郭の床が 0.6 m ほど下がった（`n4-coastal-headland-upland-1`、`outpostFloorMismatch` 77）。床を置いて路盤整形をやり直した後に、仕上がりの地面で床が水平のままかを確かめ（`castleOutpostFloorHolds`、0.3 m）、保てない出郭を除いて置き直すようにした。この城は出郭が 0 になった。
2. **探索の時間**: N4-0 の候補探索は、仕上がった文書で 0.5〜1 s かかっていた。原因は、他の道・障害物との距離を全部の線分について測っていたことと、障害物に森林の大きな多角形が入っていたことだった。線分を 8 m の格子に入れ、障害物を城の構え・地物の外形・配置に限り、小郭の床の高さを道の測点に沿って読むようにして、35〜50 ms になった。
3. **城の作り直し**: 段状の城で城の型を変えると、`restyleVectorCastle` が区画を内側へずらす所（`offsetRing`）で `offset-split` を投げて止まっていた（N4 の前からの不具合）。ずらせない時は区画の外形をそのまま使うようにし、作り直しで同じ出郭になることを確かめた（`fortSiteRedesign.test.ts`）。
