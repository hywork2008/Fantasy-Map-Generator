# CE meshless 砦の段状の城 P1 の記録（2026-12-15）

- 日付: 2026-12-15
- 設計: [ce-meshless-fort-stepped-castle.md](../plan/ce-meshless-fort-stepped-castle.md) §4・§5・§15（段階 P1）
- 全量データ: [ce-meshless-fort-stepped-castle-p1-20261215.json](ce-meshless-fort-stepped-castle-p1-20261215.json)（163 KB、SHA-256 `bbef5f978a17f41ac088ceb698104498fd55bf7abb4ae1e0f87063b3ba5c7144`）
- 計測したコード: `feature/stepped-castle` の `5c42fe192` の上の P1 の作業ツリー
- 比較の元: [ce-meshless-fort-stepped-castle-p0-20261215.md](ce-meshless-fort-stepped-castle-p0-20261215.md)

## 入れたもの

| 対象 | 内容 |
| --- | --- |
| `generation/castleTiers.ts`（新設） | 段の型 `CastleTier`（`n`・`role`・`outline`・`levelMeters`・`bed`）。§4.2・§5.2 の値（`TIER_STEP_METERS`・`TIER_CORRIDOR_RISE_METERS`・`TIER_MAX_CUT_METERS`・`TIER_MAX_FILL_METERS`・`CASTLE_INNER_CLIMB_MAX_METERS`・`TIER_MIN_AREA_M2` など） |
| 　床の高さ | `tierFloor`（切り土・盛り土の上限の中で地面の高低の中ほど）、`tierBed`（`rock-cut`・`levelled`・`podium`） |
| 　段の分割 | `splitTierRange`（1 つの床で収まらない高低を、12 m 以下の等しい帯に分ける）、`tierStepKind`（`merge`・`retaining-wall`・`corridor`・`too-high`） |
| 　土台の高さ | `foundationHeightMeters`（部品の床から足元の地面の最も低い所まで） |
| 　保存と読込 | 段の id `feature:castle:tier:<n>:<role>`（`castleTierId`・`parseCastleTierId`）、`castleTierEarthwork`・`withCastleTierEarthworks`（下の段から入れる）、`castleTiersFromEarthworks` |
| `types/vector/relief.ts` | `platform` に任意の `face?: "masonry" \| "rock" \| "earth"`（型 `VectorEarthworkFace`）。`bed` と 1 対 1 に対応し（`podium` ↔ `masonry`、`rock-cut` ↔ `rock`、`levelled` ↔ `earth`）、読込で `bed` を戻す |
| `validation/environment.ts` | `face` の値と、段の検査 `castleTierProblems`（id・`ownerId`・段の数 7 まで・`n` の連番・下の段から入れた順・役割の並び・0.5 m² を超える重なり・0.05 m を超え 1 m 未満の隙間）。違反は `environment-relief` |
| `generation/castle.ts` | 城の作り直し（`layVectorCastleWorks`）が段の土工を残し、段がある時は `raiseCastlePlatform` を呼ばない。`laidCastlePlanCacheKey` に段の id と `levelMeters` を足した |
| 監査 `fortReliefH6Audit.cli.test.ts` | `maxFoundationMeters` を、部品の足元の地面から数える形に変えた（下の「土台の高さの数え方」） |

段を作る処理（背骨・段の外形）はまだ無いので、生成される城は今までと同じである。

## 土台の高さの数え方

P0 の計測では、`maxFoundationMeters` を 3D の部品の裾（`skirtMeters`）から読み、上限 14 m を超えた 48 本はすべて裾が原因だった。裾は城壁の外面から 3 m 先まで地面を読み、地面へ 2.5 m 埋めるので、崖縁に立つ城壁では崖下まで届く（上限 36 m）。

P1 では、土台の高さを「部品の床から、部品の足元の土工の前の地面（`naturalHeightFunction`）の最も低い所まで」と決めた（設計書 §5.2）。足元は、城壁の線の上（4 m おき）、塔の外周の 8 点、門の位置、建物の外形の頂点である。裾は、地中に埋まるか岩の崖面に沿う物で、見える石積みではないので数えない。

同じ 114 本を測り直した結果は次のとおり（ほかの指標は P0 と同じ値）。

| 段階 | 本数 | 14 m 以下（P0 → P1） | `maxFoundationMeters` の中央値 | 最大 |
| --- | --- | --- | --- | --- |
| 丘 | 35 | 22 → 33 | 0 m | 42.3 m |
| 高地 | 42 | 24 → 39 | 0 m | 71.4 m |
| 山岳 | 37 | 20 → 36 | 0 m | 78.6 m |

残る 6 本は、すべて FMG の地形（平ら 4 本、起伏 2 本）である。最大の `h6-fmg-flat-auto-1`（山岳、78.6 m）は城が岩体から外れた例で、城の床の下の盛り土（`courtFillMeters`）が 76.3 m ある。P0 の記録の「読み取れること」4 と同じく、城の床が岩体の頂部と合っていない。

## テスト

- 新設の [castleTiers.test.ts](../../src/city-editor/generators/vector/generation/castleTiers.test.ts)（6 件）: 床の高さと種類（§5.2）、段の分割と段の差、土台の高さ、id の読み、保存と読込（下の段から入る順、`face`、JSON を通した読込で同じ段に戻る、地面の高さが接する辺の両側で各段の床になる、順・隙間・重なり・役割・`face` の違反を検査が見つける、通路でつなぐ離れた段は通る）。
- 関連テスト: `castleTiers.test.ts`・`castle.test.ts`・`rockMass.test.ts`・`validation/` の 73 件が成功（9 件は監査で、環境変数が無い時は飛ばす）。
- 再現コマンド（約 3 分）:

  ```sh
  CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/ce-meshless-fort-stepped-castle-p1-20261215.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
  ```

## 次の作業

設計書 §15 の **P2**（背骨と段の外形、構成要素の段への割り当て）。その前に、川・海・FMG の地形で城の床と岩体の頂部の高さがずれる原因を調べる。
