# CE meshless 砦の段状の城 P3 の記録（2026-12-15）

- 日付: 2026-12-15
- 設計: [ce-meshless-fort-stepped-castle.md](../plan/ce-meshless-fort-stepped-castle.md) §5.4・§6.3・§7・§10.1・§15（段階 P3）
- 全量データ: [ce-meshless-fort-stepped-castle-p3-20261215.json](ce-meshless-fort-stepped-castle-p3-20261215.json)（212 KB、SHA-256 `6ad0203b3a025f4c62210c5355d7c90e185e55aab0e84c0a9c603dc6d8d3fa33`）
- 計測したコード: `feature/stepped-castle` の P2 の上の P3 の作業ツリー
- 比較の元: [ce-meshless-fort-stepped-castle-p2-20261215.md](ce-meshless-fort-stepped-castle-p2-20261215.md)（今の平面の城）

## 入れたもの

P3 で、段の計画を生成に組み込んだ。岩体（`rock-mass`）のある砦は、条件が合えば段の上に建つ。

| 対象 | 内容 |
| --- | --- |
| 区画の選定（`reserveVectorCastle`） | 設計図の岩体の候補ごとに、段のある区画（`steppedFortSites`）を先に試す。条件に合わなければ、今の平面の区画を試す |
| 段のある区画（`steppedFortSites`） | 主郭の床は区画を城壁の内側へ縮めた形。その下に `planCastleTiers` で段を足す。設定は、通路なし（`corridors: false`）、最小の半幅は城壁の厚さの半分＋6 m、塔の張り出し 5 m の地面も読む（`edgeMarginMeters`）。区画は、主郭の区画と、各段を城壁の内側への距離だけ広げた形の和。段の多い順に候補を返す |
| 区画の条件 | 今の条件（町の範囲、非河川水域からの離隔、街道の交点からの離隔）をそのまま使う。ただし城門前の空き地（`roadGapOk`）は 0 m で判定する。下の段は登り口に沿って街道へ近づくためで、区画が道に重ならないことは別の判定（`blocked`）で守る |
| 段の保存（`setCastleTiers`） | 採った区画の段を、城の土工（`platform`、`feature:castle:tier:<n>:<role>`、`face`）として保存する。平面の区画を採った時は段を消す。`relief` は置き換え、元の物を書き換えない |
| 外周の城壁（`steppedCastleCurtain`） | 段の床の外形の和を 1 本の閉じた線にする。<br>・接する段の境は 5 cm の継ぎ目で結ぶ。境の点は計算誤差で両方の辺にちょうど乗らないため。<br>・帯の短い辺・鋭い角・一直線上の点は除く（`curtainCourse`）。城壁の帯が折れないようにするため。<br>・`buildVectorFeature` には、城壁の線を直接渡す（新設 `curtainRing`）。凹んだ区画は内側への縮小（`offsetRing`）に失敗するため |
| 城門 | 最も低い段の、主郭から最も遠い点の近くに開く（`lowestTierEnd`）。登城路は、区画を出た所から登り口に戻る（`wayUpBeyond`） |
| 城門の段の坂 | 城門の段の `platform` に、登城路に沿う坂（`ramp`）を付ける（`rampCastleGateTier`）。坂の線は、下りきる長さ＋10 m で切り、1 m の精度に間引く |
| 高さ（`castleCurtainBaseLevel`・`vectorCastleAssembly`） | 城の基準の高さを、城門のある段の床にする。部品ごとに、自分の段の高さとの差を持つ（`castleTierLevelAt`）。平らな土台の柱体（`terrace`）は作らない |
| 3D の部品（`castleAssemblyInput`） | 新しい選択肢 `tiers`（`levelAt` と `works`）。<br>・**段違いの城壁**: 外周の城壁を、段が変わる所で区切る（`splitAtTiers`・`tierRuns`）。区間ごとの `KitWall` に、その段の高さを持たせる。<br>・**境の塔**: 区切りの位置に塔を置く。塔は低い段から立ち、段の差だけ高くする。<br>・**段の境の胸壁と石段**（`castleTierWorks`）: 上の段の縁に、厚さ 1.2 m・高さ 3 m の胸壁を立てる。中ほどの 5 m を開け、そこから下の段へ勾配 70% の石段（`KitBridge` の `kind: "stair"`）を下ろす |
| 施設（`facilitiesOnTiers`） | 段のある城では、内郭（`buildFortMultiWardPlan`）を作らない。今の施設の配置が選んだ施設を、`placeCastleComponents` で段の床に置き直す。石段と城門の内側 10 m 四方は空ける。<br>・置けなかった施設は `unplacedOnTiers` に記録する。その収容人数は城外の軍営に回す（`overflowPopulation`）。<br>・城内の通路（`circulation`）と練兵場（`trainingYard`）は、平面の城のための物なので持たない |
| 再試行（`castleSiteToAvoid`） | 城が町の道を塞いで次の試行に回る時（`CastleBlockedError`）、避ける範囲を主郭より下の段だけにする。次の試行で、同じ岩体の頂部に平面の城を建てられるようにするため |
| 地面の計算（`relief.ts` の `platformHeight`） | 土工の縁のどの幅よりも遠い点では、坂の線を読まない。坂の線の外接矩形の外でも読まない。長い坂の線が描画を遅くしていたため |

## 結果（114 本）

| 基準 | 平面の城（P2） | 段状の城（P3） |
| --- | --- | --- |
| 生成エラー | 0 | 0 |
| 文書の検証の違反（`validateVectorDocument`） | 0 | 0 |
| 城門アプローチの違反（`checkFortApproach`） | 0 | 0（`fortApproachAudit.cli.test.ts` の 105 本も 0） |
| 水中の城壁（`wallWaterViolations`） | 0 | 0 |
| 段の検査の違反（`castleTierProblems`） | — | 0 |
| 段の上に建った城 | 0 | **66 本**（丘 7、高地 34、山岳 25） |
| 段の床に置けなかった施設 | — | 0 |
| 城が岩体から外れた本数（`castleOffRock`。段のある城は主郭の床で判定） | 4 | 5（`h6-standalone-pinnacle-0` の `Relief scale` 3 が増えた） |
| `frameScale` 1・2 の一致 | 43 / 43、ずれ 0 m | 43 / 43、ずれ 0 m |
| 生成時間 | 中央値 336 ms、最大 3.2 s | 中央値 417 ms、最大 4.6 s |
| 描画時間 | 中央値 651 ms、最大 2.2 s | 中央値 789 ms、最大 3.0 s |
| 3D の地面の floats の最大 | 1,331,403 | 1,331,403 |
| 城の部品の floats の最大（上限 164,208） | 82,104 | 88,170 |
| `VectorRelief` の JSON の最大 | 28.4 KB | 31.8 KB |
| 登城路の崖のある本数 | 27 | 31 |

段の数は次のとおり。

| 段階 | 1 段 | 2 段 | 3 段 | §11 の段の数の基準を満たす | 城の中で登る高さの最大 | 接する段の差の最大 |
| --- | --- | --- | --- | --- | --- | --- |
| 丘 | 24 | 11 | — | 35 / 35 | 7.6 m | 7.6 m |
| 高地 | 5 | 37 | — | 37 / 42 | 12.0 m | 12.0 m |
| 山岳 | 11 | 16 | 10 | **10 / 37** | 19.4 m | 12.0 m 以下 |

基壇・擁壁の上限（14 m）を満たす本数は、丘 33・高地 37・山岳 33 本だった（P2 は 33・39・36）。超えた 11 本のうち 8 本は FMG の地形である（7 本は P2 でも超えていた）。残りの 3 本は、段のある `escarpment-edge`・`river-bend` の高地と、岩体から外れた `pinnacle` である。

城門の診断は少し増えた。

| 診断 | P2 | P3 |
| --- | --- | --- |
| `castle-approach-fallback` | 38 | 47 |
| `castle-approach-barbican-unplaced` | 31 | 42 |
| `castle-approach-ditch-unplaced` | 1 | 11 |

城門の段は細いので、外バービカンや堀の置き場が減ったためである。

## 読み取れること

1. **P3 の完了の基準は満たした**: 段の上に建った 66 本を含めて、`checkFortApproach` の違反、`wallWaterViolations`、文書の検証の違反は、どれも 0 件だった。
2. **山岳の段の数が足りない**: 3 段は 10 本だけで、ほかは 2 段か平面である。
   - 原因は 2 つある。今の主郭が面積の目標をすべて持つこと（主郭の割合は 2 段以上の城で中央値 80%）と、塔の張り出し 5 m の地面も読むので痩せ尾根の段が狭くなることである。
   - P2 の計測（通路あり・幅の制限なし）では、山岳 37 本のうち 28 本が 3 段だった。
   - P4 で崖縁を主郭の大きさにし（§6.2、§9.1）、門郭を下げる（§8.3）と、段が足される。
3. **主郭の広さの割合（`summitAreaShare`、25〜45%）はほとんど満たさない**: 2 と同じ理由で、P4 で直す。
4. **岩体から外れた城が 1 本増えた**: `h6-standalone-pinnacle-0`（`Relief scale` 3）は、最初の試行の段のある城が道を塞いだ。次の試行では、主郭より下の段を避けたが、平面の区画の形がその範囲に掛かり、岩体を離れた。

## テスト

- 新設の [steppedCastle.test.ts](../../src/city-editor/generators/vector/generation/steppedCastle.test.ts) で、山岳の `summit-crag` を確かめた。
  - 段が 2 つ以上保存される。
  - 城門は最も低い段にあり、城門アプローチの違反と水中の城壁がない。
  - 城壁の区間が段ごとに違う高さに立つ。
  - 石段が上へ登る。
  - 施設はすべて自分の段の床の上に、その高さで建ち、全員が収容される。
- 既存のテストの直し:
  - [fortCompound.test.ts](../../src/city-editor/generators/vector/compound/fortCompound.test.ts) の複郭（Phase F2）と城内の施設（Phase F4）のテストは、平面の城の仕組みを確かめるものである。岩体の砦は段状になったので、`fortTerrain: "off"` を指定した。
  - [fortStrongholdSite.test.ts](../../src/city-editor/generators/vector/terrain/fortStrongholdSite.test.ts) は、段のある城では主郭の床の重心で、岩体の上にあることを確かめる。
- 関連テストは 61 ファイル・352 件が成功した（監査 9 件は環境変数が無い時は飛ばす）。
  - 対象: `castle`・`castleCourt`・`castleTierPlan`・`castleTiers`・`steppedCastle`・`fortApproach`・`fortApproachStronghold`・`fortCurtain`・`fortFacilities`・`fortress`・`settlementGroup`・`settlementGroupLooks`・`features`・`relief`・`terrain`、`terrain/`・`compound/`・`validation/`・`renderers/vector/` の全件、`castleKit`。
- 再現コマンド（約 4 分）:

  ```sh
  CE_FORT_RELIEF_H6_OUT=$PWD/docs/analytics/ce-meshless-fort-stepped-castle-p3-20261215.json \
    npx vitest run src/city-editor/generators/vector/validation/fortReliefH6Audit.cli.test.ts
  ```

## 残る課題

1. 山岳の段の数と主郭の割合: P4（設計図の崖縁を主郭の大きさにする、門郭を下げる、背骨を曲げる）。
2. 通路（`corridor`）でつなぐ離れた段と、翼壁: 生成では使っていない（`corridors: false`）。翼壁で囲む通路と一緒に、P4 で入れる。
3. 段ごとの城内の通路と練兵場: 段のある城は持たない。石段と城門の内側は空けてある。
4. 2D の描き分け（段の色・擁壁のけば・石段の記号）と、胸壁の向き（`outward`）: P5。
5. `h6-standalone-pinnacle-0` の再試行で、城が岩体から外れること。
6. 生成時間の最大が 4.6 s に延びたこと（`h6-river-river-bend-0` の `Relief scale` 3）。

## 次の作業

設計書 §15 の **P4**（設計図の背骨の向きの規則と、城を斜面の下へ延ばす処理）。
