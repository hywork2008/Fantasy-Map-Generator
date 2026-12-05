# 新しい地図で、全都市をCE meshlessで生成した成否（2026-12-05）

CEのFMG連携（meshless）の都市生成の精度を上げるため、新しいseedで世界地図を作り、全都市の成否と所要時間を測って改善の対象を洗い出した。川をまたぐ都市の失敗は、[メッシュなしCEの川岸の市壁](../plan/ce-meshless-river-bank-walls.md)（R6）で直した。農地の範囲の失敗（改善の対象 A）と枝道の切れ端（B）も直し、r3 で全578都市を生成できた。小さな港の港の計画の時間（C）と市壁の向きの探索の時間（D）も、出力を変えずに縮めた（r4、r5）。

## 入力

| 地図 | 作り方 | 都市 |
| --- | --- | --- |
| world-20261205.fmg | `npm run fmg:small -- <dir> --scope world --start-seed 20261205 --tries 5 --require burg,river-burg,river-port,road,sea-port --local-storage settings.json`（settings.json は `{"initialSettlementPattern":"standard","culturesSet":"european"}`） | 578（川182本） |

計測: `npm run ce:perf -- <map.fmg> <out.jsonl> --warm --warmup 1 --jobs 6`（Apple M4, Node v26.12.1）。

## 結果（r0）

| | r0 |
| --- | --- |
| 生成成功 | 568 / 578（98.3%） |
| 文書検証の違反（`invalid`） | 0 |
| 斜角の上限を超える橋（`overSkewedBridges`） | 0 |
| 未収容人口（生成できた全都市） | 189 / 904,628（0.02%） |
| 未収容が10%を超える都市 | 0 |
| 生成時間 中央値 / p95 / 最大 | 280 / 1,366 / 3,794 ms |

### 失敗（10件）

| 件数 | 段階: エラー | 都市 | 原因 | 扱い |
| --- | --- | --- | --- | --- |
| 1 | skeleton: `bridge-wall` | 190 Buchefenb（city、人口10,354、市壁、川港） | 2本の川の合流点の町。円い市壁がどの向き・大きさでも、町の岸から出る橋44・45の床と重なった。川岸で開く市壁（`riverBankWall`）は川1本だけを前提にし、最寄りの川から遠い側の弧がもう1本の川に入ると開かなかった | **直した**（下記） |
| 8 | urban: `region-budget` | 178, 382, 386, 396, 414, 495, 509, 513 | 農地の範囲（`landUse.ts` の `reach`）で、川に沿う帯（`r = 30 m`）を作る時、FMGの川の線が描画枠の外まで数十km続き、15 m毎の円が1,500〜1,900個（30,600〜37,680頂点）になって、図形演算の頂点数の上限（30,000）を超えた | **直した**（下記 A） |
| 1 | input: `width-fold` | 2 Norum（capital、人口13,946、川と海の港） | 共有渡河の枝道（`fmg-branch:3:1:0`）が描画枠の端で0.47 m折れて終わり（重複点つき）、道の帯（`buildPathSurface`）が裏返った | **直した**（下記 B） |

### 生成時間

| 種別 | 都市 | 中央値 | 最大 |
| --- | --- | --- | --- |
| capital | 24 | 1,429 ms | 3,716 ms |
| city | 33 | 762 ms | 2,633 ms |
| town | 71 | 281 ms | 2,409 ms |
| village | 291 | 299 ms | 3,794 ms |
| trading_post | 21 | 309 ms | 3,433 ms |

全都市の生成時間の合計247秒のうち、工程別の上位は次のとおり。

| 工程 | 合計 | 割合 |
| --- | --- | --- |
| urban: `land-use` | 75.9 s | 30.7% |
| skeleton: `connections-and-validation/harbor` | 39.8 s | 16.1% |
| urban: `ce-perimeter-plan-and-native-connections` | 29.6 s | 12.0% |
| skeleton: `walls-gates-bridges` | 16.3 s | 6.6% |
| urban: `housing-placement` | 15.7 s | 6.3% |

遅い都市の例: 304 Lintoma（trading_post、人口379）は港の計画に2,778 ms、477 Borolyso（village、人口158）は2,560 ms、491 Eskyryvas（village、人口1,045）は2,123 ms。433 Dmitlitsk（town、市壁）は壁・門・橋に2,064 ms。

### 警告の多いもの（生成できた568都市のうち、その警告が出た都市の数）

| 診断 | 都市 |
| --- | --- |
| `castle-bastion-inner` | 68 |
| `landmark-unplaced` | 50 |
| `watermill-unplaced` | 39 |
| `land-without-frontage` | 37 |
| `castle-unplaced` | 35 |
| `market-unplaced` | 33 |
| `monastery-unplaced` | 32 |
| `ribbon-extent` | 26 |
| `harbor-market-unplaced` | 25 |
| `bridge-unavailable` | 13 |
| `harbor-unplaced` | 5 |

## 川沿いの市壁の町（45都市）

市壁を持ち、descriptor に川がある45都市の骨格を作り、市壁が閉じているか・壁の長さのうち水の上にある割合を測った（`wall-survey-r0.jsonl`）。

- 生成できた市壁の町で、閉じた壁が川を横切るものは無かった（水上の割合は全て0）。開いた壁は14都市。
- 例外は 3 Senilo（海と川の角、海側で開いた壁）の16.7%。壁の西端が川岸に沿って約220 m走る。失敗ではない。
- 失敗は 190（上記）だけ。2 Norum と 396 Berton は壁の前の段階で失敗した。

## 直したこと: 2本の川に挟まれた町の市壁（R6）

[riverBankWall.ts](../../src/city-editor/generators/vector/generation/riverBankWall.ts) の `riverBankWall` は、最寄りの川から遠い側の弧が水に入る時、閉じた円に戻らずに `forkWall` を試す。

- 輪郭のうち乾いた区間で、町の中心から水を渡らずに見える最長の区間を残す。
- 区間の両端は、それぞれ自分が当たる川で測る。その川と平行な向きの最大幅の点まで弧を戻し、その川岸へ直角に下ろす（R2・R3と同じ脚 `riverLeg`）。

190 の結果: 壁は北西の弧と2本の脚で、川21・川52のくさびを閉じる。

| 町 | 壁の長さ | 水上の壁 | 住めなかった人口 | 生成時間 |
| --- | --- | --- | --- | --- |
| Buchefenb (190) | 生成に失敗（`bridge-wall`）→ 555 m（開いた壁） | — → 0% | 失敗 → 0 / 10,354 | 2,608 ms |

市壁のある川沿いの45都市を測り直し（r1-walls）、出力（`fingerprint`）が変わったのは 190 だけだった。

テスト:
- [riverBankWall.test.ts](../../src/city-editor/generators/vector/generation/riverBankWall.test.ts) に1件: 2本の川のくさびを1本の弧で閉じ、両端がそれぞれの川へ直角に入る。
- [fmgRiverSites.test.ts](../../src/city-editor/generators/vector/generation/fmgRiverSites.test.ts) に1件: 190 を固定入力（`buchefenb-river-fork-wall-20261205.json`）にし、壁が開いて2本の橋が残る。修正前のコードでは `bridge-wall` で失敗する。

## 直したこと: 農地の範囲の円を田園の近くだけにする（A）

[landUse.ts](../../src/city-editor/generators/vector/generation/landUse.ts) の `reach` は、田園（`open`、町の中心から門と橋を通って行ける土地）の外接矩形から `r` より遠い点には円を作らない。`reach` の結果は必ず `claim` で `open` と交わるので、省いた円は結果に残らない。

全都市の計測し直し（r2、R6 と A の後）:

| | r0 | r2 |
| --- | --- | --- |
| 生成成功 | 568 / 578 | **577 / 578**（残りは 2 Norum の `width-fold`） |
| 直った都市の未収容人口 | — | 9都市とも0 |
| `land-use` の合計 / 中央値 / p95 / 最大（両方で生成できた568都市） | 75.9 s / 100 / 371 / 691 ms | 69.8 s / 91 / 353 / 639 ms |
| 生成時間の合計 / 中央値 / p95（同） | 247.3 s / 280 / 1,366 ms | 240.0 s / 265 / 1,301 ms |

- 出力（`fingerprint`）が変わったのは、直った9都市のほかに 331 と 454 だけだった。どちらも `quality` の全項目と、農地の種類ごとの面積（1 m²単位）が同じで、454 の牧草地（meadow）の頂点が1つ違う。遠くの円が無くなり、図形演算の頂点の並びが変わっただけである。
- `land-use` の短縮は8%にとどまった。全生成時間の約3割という重さの大半は、枠の外の円とは別の所にある（改善の対象 F）。
- 直った 396 Berton は 3,726 ms で、r2 で最も遅い都市になった。

テスト: [landUse.test.ts](../../src/city-editor/generators/vector/generation/landUse.test.ts) に1件。414 Mauvaa を固定入力（`mauvaa-river-beyond-frame-20261205.json`）にし、市街化まで生成して牧草地ができる。修正前のコードでは `region-budget` で失敗する。

## 直したこと: 描画枠の端の道の切れ端（B）

2 Norum の枝道は、橋の対岸の取り付け点（`approachA`、[791.31, 349.43]）で描画枠の端に達し、そこから0.47 m先へ約80°折れて終わっていた。取り込み（`input.ts` の `importedRoad`）は、折れて道幅に収まらない道を「重複点と折り返しの頂点を落とす」「角を丸める」の順で直すが、80°の折れは折り返しと見なされず、0.47 mでは丸めも収まらず、元の道が残った。

`importedRoad` の3番目の試行に `withoutShortEnds` を足した。遠い側の端の区間が道幅より短い間、その端の点を落とす（町の側の始点は残す）。前の2つの試行で直る道は変わらない。

- 最初は「端の点を残し、手前の頂点を落とす」形にしたが、落とした頂点が橋の取り付け点だったので `fixed-route-disconnected` になった。折れているのは取り付け点から先の切れ端なので、切れ端の方を落とす。
- 結果: 2 Norum は生成でき（2,403 ms、未収容0 / 13,946、橋1本）、対岸の道は枠の端まで届く。

全都市の計測し直し（r3、R6・A・B の後）: **578 / 578**。r2から出力が変わったのは 2 だけ。生成時間 中央値 275 / p95 1,307 / 最大 3,652 ms、未収容人口 189 / 938,442（0.02%）。

テスト: [pipeline.test.ts](../../src/city-editor/generators/vector/generation/pipeline.test.ts) に1件。Norum の折れ方を縮めた道で、端の切れ端が落ち、道が最後の曲がり角で終わる。修正前のコードでは失敗する。

## 直したこと: 小さな港の港の計画の時間（C）

CPUプロファイル（`node --cpu-prof`、304・477・491 の骨格を2回ずつ）では、骨格の時間の85%が港の土地（`portLand.ts` の `raiseVectorPortLand`）で、その大半が港道路の試行（`layQuayside` の `roadThrough`）だった。

- 集村の港は、岸の候補（`VILLAGE_QUAYSIDE_TRIES` = 24）ごとに、道の起点（`VILLAGE_ROAD_STARTS` = 200）を順に試す。1都市で `roadThrough` が4,572〜5,027回呼ばれた。
- 1回ごとに、港道路の帯と水域全体（646〜790頂点）の交わりを図形演算で求めていた（約1.5 ms）。
- 岸の候補ごとに、道のすべての点（`densified`）を水中判定（`containsRegion`）し直していた。

変更（試す順番と判定の答えは変えない）:

1. `waterAround`: 水域を帯の外接矩形（1 m広げたもの）で先に切ってから交わりを取る（`convexIntersection`）。帯は矩形の中にあるので、交わりの面積は同じ。穴のある水域と、矩形で複数の片に分かれる水域はそのまま使う。水域ごとの外接矩形は一度だけ求め、離れた水域を除く。
2. 道の点の水中判定を、同じ答えを返す索引つきの `regionContains` にした。

結果（r4、全都市）:

| | r3 | r4 |
| --- | --- | --- |
| 出力（`fingerprint`） | — | **全578都市で r3 と同一** |
| 港の工程の合計 / p95 / 最大 | 42.9 s / 342 / 2,594 ms | 34.8 s / 327 / 1,120 ms |
| 生成時間の合計 / 中央値 / p95 / 最大 | 251.4 s / 275 / 1,307 / 3,652 ms | 241.6 s / 274 / 1,242 / 3,530 ms |
| 304 Lintoma（港の工程） | 3,129 ms（2,564） | 1,198 ms（634） |
| 477 Borolyso（同） | 2,958 ms（2,594） | 997 ms（681） |
| 491 Eskyryvas（同） | 3,652 ms（2,034） | 2,072 ms（533） |

テスト: 出力が変わらないので、テストは足さず、全都市の `fingerprint` の一致で確かめた。港の関連テスト（`fmgRiverSites`・`riverQuays`・`seaHarbor`・`villagePlan`・`harbor`、36件）は成功。

r4 で遅い都市の上位は、3 Senilo（3,530 ms、`housing-placement` 865 ms）、2 Norum（2,933 ms、`walls-gates-bridges` 1,743 ms）、15 Lubechin（2,566 ms、同 1,333 ms）、190 Buchefenb（2,475 ms、同 1,182 ms）で、市壁の向きの探索（D）が多い。

## 直したこと: 市壁の向きの探索の時間（D）

市壁は、48向き×3つの大きさ（と、合わなければ5つの大きさ）の輪郭を作って検査する。CPUプロファイル（2・15・190・433の骨格）では、5.5秒のうち3.9秒が輪郭を作る処理（`pipeline.ts` の `outerSource`）で、次の2つが大半だった。

- 川岸で開く壁（`riverBankWall`、2.9秒）: 弧の各点・脚の先の川幅（0.5 m刻みで最大400 m）・`forkWall` の1 m刻みの道を、素の `containsRegion` で水中判定していた。
- 起伏のある敷地で壁を地形に合わせる処理（`fitWallToGround`）: 試す場所ごとに、敷地の中かを素の `containsRegion` で判定していた。

変更（判定の答えは変えない）:

1. [riverBankWall.ts](../../src/city-editor/generators/vector/generation/riverBankWall.ts) の `inRiver`: 水中判定を索引つきの `regionContains` にし、同じ川の配列には同じ判定を使い回す（`WeakMap`）。
2. 同じく `riverLeg`: 川幅は、壁の端が川に入る長さ `min(foot, 幅×1/4)` が `foot` に決まる所（幅 ≥ 4×foot）で測るのをやめる。それより先を測っても長さは変わらない。
3. [pipeline.ts](../../src/city-editor/generators/vector/generation/pipeline.ts) の `onSite`: `fitWallToGround` に渡す敷地の判定を `regionContains` にした。

結果（r5、全都市）:

| | r4 | r5 |
| --- | --- | --- |
| 出力（`fingerprint`） | — | **全578都市で r4 と同一** |
| 壁・門・橋の工程（`walls-gates-bridges`）の合計 / p95 / 最大 | 19.0 s / 118 / 2,097 ms | 11.9 s / 105 / 1,534 ms |
| 生成時間の合計 / p95 / 最大 | 241.6 s / 1,242 / 3,530 ms | 236.5 s / 1,164 / 3,528 ms |
| 433 Dmitlitsk（壁の工程） | 2,414 ms（2,097） | 412 ms（99） |
| 15 Lubechin（同） | 2,566 ms（1,333） | 1,470 ms（249） |
| 190 Buchefenb（同） | 2,475 ms（1,182） | 1,671 ms（377） |
| 2 Norum（同） | 2,933 ms（1,743） | 2,795 ms（1,534） |

- 2 Norum の残りは、壁を地形に合わせる計算（`fitWallToGround` の動的計画法）そのものである。向きごとに別の輪郭を合わせるので、縮めるには向きの数を減らすなど探索を変える必要がある（単独で測ると壁の工程は約0.8秒、6並列の計測では1.5秒）。
- テスト: 出力が変わらないので足さず、全都市の `fingerprint` の一致で確かめた。壁の関連テスト（`riverBankWall`・`fmgRiverSites`・`wallTerrain`・`wallShape`・`curvedRivers`・`doubleWalls`、30件）は成功。

r5 で遅い都市の上位は、3 Senilo（3,528 ms、`housing-placement` 873 ms）、2 Norum（2,795 ms、壁 1,534 ms）、539 Cediovia（2,408 ms、`housing-placement` 705 ms）、49 Syrolispon（2,321 ms、港 690 ms）。

## 警告の理由の記録（E の1段目）

施設を置けなかった警告に、断った理由を残すようにした（出力の図形は変えない）。

- 生成の診断（`VectorGeneration["diagnostics"]`）に任意の `reason` を足した。城（`castle-unplaced`）と市場（`market-unplaced`）が記録する。
  - 城（`reserveVectorCastle` の `why`）: 候補の位置・大きさごとに最初に断った理由を数え、最も多いものを残す。`outside-site`（敷地の外）、`outside-wall`（市壁の外）、重なった相手の `water`・`reserved`・`wall`・`road`・`avoid`、候補が無い `no-candidate`、それ以外の `other`。道を塞ぐ時は従来どおり `blocks-streets`。
  - 市場（`raiseVectorPlazaMarket`・`layoutMarketStalls` の `why`）: `not-a-market`、`no-kernel`、`too-many-entrances`、`no-hub`、`aisle-blocked`、`no-stall`（屋台が1つも置けない）。
- ce:perf の品質に `quality.diagnosticReasons`（`"警告:理由"` ごとの件数）を足し、`ce:perf:query` に `warnings` を足した（警告ごとの都市数・burg種別・理由）。

r6（全578都市、生成できた578都市）: 図形が変わった都市は無い（指紋の違いは理由の付いた警告の66都市だけ）。

| 警告 | 都市 | 主な burg種別（その種別の都市数） | 理由 |
| --- | --- | --- | --- |
| `castle-unplaced` | 36 | fort 24/40、village 8/294 | `outside-site` 34、`blocks-streets` 1（13）、`road` 1（112） |
| `market-unplaced` | 34 | village 17/294、trading_post 13/23、caravanserai 3/5 | `no-stall` 34 |
| `civic-centre-unplaced` | 19 | trading_post 10/23、village 5/294 | 未記録（一時的な計測で調べた。下記） |

分かったこと:

- **砦（`fort`）の城**: 40都市のうち24都市で城が立たない。FMG連携の設定（`vectorHandoffSettings`、P9k-1、2026-11-30）は壁の無い砦を街道沿いの村（`plotFabric: "burgage-village"`）で開く。砦の判定（`vectorFortChoice`）は村を最初に除くため、[城の作り直し](../plan/ce-meshless-castle-overhaul.md) C2（2026-11-27）の砦の扱い（城を中央に置き、守備隊の大きさにする）が、FMGの砦では使われていない。r6 では砦40都市すべてが村で開かれている（16都市は城が立ち、24都市は立たない）。普通の城の置き方では、城の候補（一辺 95・63・42 m）が細い村の敷地（`site.domain`）からはみ出る（`outside-site`）。
- **市場**: `no-stall` 34都市はどれも、広場が最も小さい段（18×18 m）である。屋台の区画（半幅 3.5 m × 3.0 m）が広場の外にはみ出るか（12区画）、予約地に重なる（2区画）。
- **市の中心（`civic-centre-unplaced`）**: 一時的な計測で、村の敷地が中心から 45〜71 m しか無く、候補が道か敷地の外で断られていた。交易所（`trading_post`）23都市はすべて市場が無い（`market-unplaced` 13、`civic-centre-unplaced` 10）。
- `castle-bastion-inner`（69都市）は、城の作り直し C3 で決めた振る舞いである。直す対象としない。

## 直したこと: 砦の城・村の市の中心・小さな広場の市場（E の2段目）

利用者の判断（2026-12-05）: 1 砦は城の作り直しの C2 で作る、2 交易所は市の中心と市場を確保する、3 小さな広場は屋台を減らして市場を置く。

| | 直したこと | 設計書 |
| --- | --- | --- |
| 砦の城 | FMGの `fort` を街道沿いの村でなく砦の町（`settlement: "fort"`、`compact-medium`）で開く。敷地を城の外の人口と城の面積で見積もり、城の遠い角まで広げる。渡河点も港も無い砦は自分の岸に留まる（`fortKeepsToItsBank`） | [城の作り直し](../plan/ce-meshless-castle-overhaul.md)「2026-12-05: FMGの砦の町」 |
| 村の市の中心 | FMGの村で市の中心が置けない時、敷地の半径を1.3倍にして作り直す（3回まで） | [街道沿いの村](../plan/ce-meshless-roadside-burgage-village.md) §21 |
| 小さな広場の市場 | 短い辺が約20 m未満の広場は、中央の十字の通路を作らず、屋台を縁に背を付けて通路の空けた所に置く | [中世の市場](../plan/ce-medieval-market-scene.md) §15 |

途中の計測: 砦40都市（r7-forts）、r6 で市の中心の無い19都市（r8-civic）、r6・r8-civic で市場の無い48都市（r8-market）。

結果（r9、全578都市、r6 との比較）:

| | r6 | r9 |
| --- | --- | --- |
| 生成できた都市 | 578 | 578 |
| 全生成時間の合計 | 256.0 s | 254.9 s |
| `castle-unplaced` | 36 | 12 |
| `market-unplaced` | 34 | 0 |
| `civic-centre-unplaced` | 19 | 2 |
| `castle-bastion-inner` | 69 | 53 |
| `landmark-unplaced` | 50 | 57 |
| `land-without-frontage` | 40 | 41 |
| `watermill-unplaced` | 39 | 40 |

- 出力が変わったのは、狙った91都市だけ（砦40、市の中心17、市場48。重なりあり）。
- 砦40都市すべてに城が立った（r6 は16都市）。砦の町は稜堡式の城塞を許すので `castle-bastion-inner` が16都市減った。
- 市場を置けなかった48都市の広場の屋台は、8都市で1店、40都市で2店。
- 増えた警告: `landmark-unplaced` の7都市は砦の風車で、`compact-medium` の町（r6 で73都市中46都市）と同じ問題である。`land-without-frontage` と `watermill-unplaced` は1都市ずつ。
- 残る `castle-unplaced` 12都市: 城のある村8・小村2（`outside-site`）、交易所1（224、`outside-site`）、首都1（13、`blocks-streets`）。

## 直したこと: 大きな都市の住宅の配置の時間（G）

3 Senilo と 539 Cediovia の市街化をCPUプロファイルで測った。住宅の配置（`urban/housing-placement`）の9割は家の採用（`perimeter.ts` の `adoptHouse`）で、その7割は起伏の上で建てられるかの判定（`vectorTerrain` の `buildable` → `floorAt` → `groundRange`）だった。家1軒につき外周と内側の格子で数十点の地面の高さ（`heightAt`）を引く。高さの下で、次のものが繰り返されていた。

- 海岸の高さ（`coast.ts` の `shape`）が、点ごとに港の敷地（pad）すべてと水域を `pointInPolygon` で調べていた（`onPad`、`bodyAt`）。
- 水面の判定（`waterAt`）と海岸の高さが、同じ点の水域（`bodyAt`）を2回求めていた。
- 川の水面（`corridor.ts` の `corridorWaterAt`）が、呼ばれるたびに川の幅の最大（`Math.max(...widthsMeters)`）を全区間で求めていた。

直したこと（どれも答えは同じ）:

- `coast.ts`: 水域と港の敷地の内外判定を、答えが同一の索引つきの判定（`regionContains`）にした。港の敷地は外接矩形で先に切る。直前の点の水域を覚える。
- `corridor.ts`: 川の幅の最大を、川ごとの候補セルの記録（`candidateEntry`）に一度だけ求めて持つ。

結果（r10、全578都市、r9 との比較）: 全都市の `fingerprint` が一致した。

| | r9 | r10 |
| --- | --- | --- |
| `urban/housing-placement` の合計 | 16.4 s | 14.4 s |
| 全生成時間の合計 | 254.9 s | 254.1 s |
| 3 Senilo（住宅の配置 / 全体） | 940 / 3,742 ms | 397 / 3,031 ms |
| 539 Cediovia | 620 / 2,419 ms | 423 / 2,123 ms |
| 1 Yolte | 579 / 2,054 ms | 424 / 1,833 ms |
| 8 Mordur | 565 / 2,398 ms | 412 / 2,141 ms |
| 49 Syrolispon | 401 / 2,534 ms | 193 / 2,102 ms |

遅い都市の住宅の配置は3〜6割縮んだ。全体の合計がほとんど変わらないのは、住宅の配置の時間の多くが起伏のある海辺の大きな都市に限られていたためである。残りは、水域の判定そのもの（海岸から450 m以内の点は毎回調べる）と、敷地の重なりの切り取り（`fittedLot`、住宅の配置の約3割）である。

## 直したこと: 耕作地を町の後に作る（F）

耕作地（農地の範囲、`environment.landUse`）は町の主要な要素を描いた後の飾りなので、町とは別に後から作ることにした（利用者の判断 2026-12-05、設計は [ce-meshless-deferred-land-use.md](../plan/ce-meshless-deferred-land-use.md)）。耕作地そのものは速くしていない。CEの画面では、町ができた時点で操作を戻し、耕作地はワーカーで作って、できたら足す。

ce:perf は、市街化を耕作地なし（`VectorUrbanRun.landUse: false`）で測り、その後で耕作地（`vectorUrbanLandUse`）を同じ工程名 `urban/land-use` で測るようにした。

結果（r11、全578都市、r10 との比較）: 全都市の `fingerprint` が一致した。後から作った耕作地は、市街化の中で作ったものと同じである。全生成時間の合計は 250.3 s（耕作地を含む）。

CEの画面（ブラウザー、合成の町）: 町は 1.7 s で表示され、耕作地はその 0.5 s 後に足された。Undo の段は町の1段だけだった。

## 直したこと: 枠の外の風車・絞首台（E の3段目）

風車・絞首台を置けなかった警告（`landmark-unplaced`、r11 で57都市。町 46/73、砦 7/40、都市 3/34、首都 1/25）は、ほぼすべて描画枠が狭いためだった。FMGの地域の引き渡し（`regionalDisplayExtent`）は、枠を町のメッシュの1.3倍に縮める。人口3,000ほどの町では枠が390 m、町の半径が約140 mで、町の縁から枠の端まで約55 m（角で約135 m）しか無い。絞首台（`placeGallowsOnApproach`）は町の縁から130〜520 m、町の風下の風車は風を遮られないよう220 m以上離れて立つ。

| 足りない物（57都市） | 都市 | うち枠の余地が162 m未満 |
| --- | --- | --- |
| 絞首台 | 48 | 43 |
| 風車 | 28 | 19 |

枠の余地は、枠の中で町の縁から最も遠い点までの距離（162 m は絞首台の最短130 mに塚の半径と枠の余白を足した値）。余地のある都市でも、道が枠の端で切れて絞首台の距離に届かない物、風の規則を満たす距離が枠の外になる風車がある。

利用者の判断（2026-12-05）: 枠を広げず、枠の外に立つはずの物は「枠の外」として警告から外す。史料でも絞首台は町から0.5〜1 kmに立ち、390 mの地図に無いのは自然である。窯場の地図の外の扱い（`offMap`、ce-outskirts-workshop-sizes.md §8.15）と同じく、診断は出さない。

直したこと（置く物は変えない）:

- `placeWindmillsAroundTown`・`placeGallowsOnApproach`（`aerialLandmarks.ts`、メッシュありと共通）に、断った理由を数える任意の `why` を足した。風車は候補ごとに最初に落ちた判定（`frame` 枠の外、`wind` 風の規則、`water`、`routes`、`blocked`、`buildings`、`farms`、`gate`、`spacing`）。枠の判定を風の判定の前に移したが、どちらも乱数を引かないので置く物は同じである。絞首台は、道が絞首台の距離に届く前に枠で切れている時に `frame`、町から出る道が無い時に `no-approach`、ほかは最も多かった判定。
- `raiseVectorOpenLandmarks` は、理由が `frame` の物を `beyondFrame` として数える（風車は `spacing` を除いて最も多い理由）。パイプラインは、欲しい数から置いた数と `beyondFrame` を引いた数だけを `landmark-unplaced` とし、残りの理由（`windmill:<理由>`・`gallows:<理由>`）を記録する。

結果（r12-marks、r11 で警告の出た57都市）: `landmark-unplaced` は57都市から1都市（13 Norum の首都、枠1,500 m、`windmill:blocked`）になった。SVGの大きさと品質の数（診断を除く）は57都市すべてで r11 と同じだった。

テスト: `landmarks.test.ts` に、町の縁から60 mで終わる枠では絞首台を置かず警告も出さない例を足した（変更前は落ちる）。

## 直したこと: 城のある村の城（E の4段目）

r11 で城の立たなかった12都市（`castle-unplaced`）のうち、11都市はFMGの城のある村・小村・交易所（街道沿いの村 `burgage-village`）で、理由は `outside-site` だった。城の立った村17都市では城が中心の円の中に立つが、立たなかった村は中心で3〜4本の道が交わり、城の入る所が無かった。

直したこと: 市壁の無い集落で敷地の中に城が入らない時、城を中心の脇の道の間の空き地に立て、敷地をその分広げる（`reserveVectorCastle`、[城の作り直し](../plan/ce-meshless-castle-overhaul.md)「2026-12-05: 城のある村の城」）。

結果（r13-castle、12都市）:

| | r11 | r13-castle |
| --- | --- | --- |
| `castle-unplaced` | 12 | 1（13 Seras、`blocks-streets`） |
| `castle-bastion-inner` | 0 | 10 |
| `land-without-frontage` | 0 | 3（88・179・239、各1区画） |
| 住宅不足の都市 | 0 | 0 |

- 出力が変わるのは、城の入る所が無かった都市だけである（敷地の中に城が入る都市は、今までと同じ候補で決まる）。
- `castle-bastion-inner` は城の作り直し C3 で決めた振る舞いで、直す対象としない。

## 直したこと: 水車と、渡る所の無い川の川筋（E の5段目）

水車を置けなかった警告（`watermill-unplaced`、r11 で40都市）に理由を付けて数えると（r14-mills-why）、`bank`（川岸の敷地が取れない）24、`frame`（枠の外）15、`unreachable` 1 だった。

- `layoutWatermills`（`watermillFabric.ts`、メッシュありと共通）に、断った理由を数える任意の `why` を足した。メッシュありの振る舞いは変えていない。
- 理由が枠の外（`frame`）だけの5都市は、E の3段目と同じく「枠の外」として警告から外す。

`bank` の大半の原因は、町の中に渡る所（`fixedCrossings` の橋・浅瀬）の無い川（経路 `fmg-river:<id>:segment:<i>`）の川筋にあった。

- この川筋はFMGのセルの中心の点（2〜3点）をつないでおり、測った水面（`fixedCrossings.rivers[].rings`）から離れていた。63都市で、川筋から水面までの中央値が10 mを超えていた（例: 203 Skipleford の幅2 mの小川は中央値125 m、最大701 m）。
- そのため水車は、水の無い所の川岸を探していた。

利用者の判断（2026-12-05）: 川筋を測った水面から作り直す。

直したこと（`input.ts` の `surveyedCourse`）:

- 1本の流れで描く川に測った水面がある時は、川筋をその水面の両岸の中央線にする。両岸は、FMGが枠で切った端（`artificialCaps`）の間の輪郭である。切った端が1つの時は、川の源か河口で両岸が合う。
- 作った川筋は、描いた川と同じく、岸が折り重ならないよう滑らかにする（22 の `width-fold` の失敗を直した）。
- 水車の川岸の探索（`bankOffsetIn`）は、川幅の2倍＋10 mに加えて60 m（`BANK_SEARCH_METERS`）まで岸を探す。

直した後も川筋が水面から離れている都市は2つ（87・218、中央値55 m・84 m）。原因は調べていない。

結果（r16、全578都市）:

| | r11 | r16 |
| --- | --- | --- |
| 生成できた都市 | 578 | 578 |
| `watermill-unplaced` | 40 | 16（`bank` 11、`wheel` 3、`reserved` 1、`spacing` 1） |
| `bridge-unavailable` | 13 | 6 |
| `landmark-unplaced` | 57 | 2（E の3段目） |
| `castle-unplaced` | 12 | 1（E の4段目） |
| `castle-bastion-inner` | 53 | 63 |
| `land-without-frontage` | 41 | 46 |
| 生成時間の合計 | 230.3 s | 236.0 s |

- 指紋の変わった都市は201。E の3段目・4段目と、川筋の作り直しによる。
- `bridge-unavailable` が減ったのは、道が川筋ではなく本当の水面で川を渡るようになったためである。
- 残った `bank` の都市は、主に場所が足りない。
  - 枠の中の川が短く、欲しい水車の数が入らない。
  - 向こう岸に道が届かない（84・104）。
  - 幅2 mの小川では、13 mの間口の判定や、水車の輪が水に届くかの判定（`wheel`）に落ちる。
- `castle-bastion-inner` と `land-without-frontage` は、城の立つ村が増えたこと（E の4段目）と、川筋が変わって区画が変わったことによる。

テスト: `fmgRiverSites.test.ts` に、203 Skipleford の共有（`skipleford-stream-off-its-water-20261205.json`）で、枠の中の川筋が水面から3 m以内にあり、水車が立つ例を足した（変更前は落ちる）。

## 直したこと: 修道院（E の6段目）

修道院を置けなかった警告（`monastery-unplaced`、r16 で33都市）に、理由を付けて数えた（r17-monks-why）。理由は、街区のどの判定まで進んだ候補があったかの、いちばん先の判定である。

- 境内にできる街区が無い（`no-block`）: 16都市
- 位置の条件に合わない（`place`）: 12都市
- ほか: 5都市

原因は2つあった。

1. **城の囲壁を市壁と取り違えていた。**
   - `raiseVectorMonasteries`（`monasteries.ts`）は、閉じた壁の線の最初のものを町の市壁としていた。
   - そのため市壁の無い町では、城の囲壁（`feature:castle:curtain`）がそれに当たった。
   - 修道院を城の中（2,000〜6,000 m²）に置こうとし、`place` で落ちていた。
   - 川に開いた市壁の町（3・15）でも同じことが起きていた。
   - ギルド（`guilds.ts`）は城の作り直しの C2 で町の市壁（`townWallPaths`）を見るよう直してあったが、修道院は直していなかった。
2. **境内を街区まるごとに限っていた。**
   - メッシュありのセルの規則で、凸に近い（凸包に対して0.82以上）街区を1つまるごと使う。
   - メッシュなしの街区は少なく大きく、通りに沿って曲がる。そのため条件に合う街区が無かった。

直したこと:

- 町の市壁を `townWallPaths` で求める。城は町を市壁のある町にしない（C2）。
- 街区まるごとで見つからない時だけ、街区の通りに面した所から区画を切り出して試す（`BLOCK_PIECES`。124×92 m・100×78 m・84×64 m）。
  - 区画は、輪郭に沿って20 mおきに区画の長さだけ離れた2点を結ぶ弦を表にし、内側へ奥行きを取る。街区の穴は避ける。
  - 街区の残りは家に使う。境内は `featureReservations` を通して後の配置から外れる。
- 輪郭が自分と交わる境内（174・231）は、保存時の検査で落ちて、町のすべての修道院を捨てていた。
  - 候補を選ぶ時にこれを除く。
  - この判定は候補の点数の乱数を引いた後に置き、ほかの候補の乱数を変えない。

結果（r23、全578都市）:

| | r16 | r23 |
| --- | --- | --- |
| 生成できた都市 | 578 | 578 |
| `monastery-unplaced` | 33 | 8 |
| 指紋の変わった都市 | | 33（r16 で警告の出た都市だけ） |
| 生成時間の合計 | 236.0 s | 234.8 s |

- 残った8都市の理由:
  - 敷地が約26,000 m²の小さな村の大修道院（`abbey:no-block` 4、`orthodoxMonastery:no-block` 1）
  - `abbey:reserved`（108）
  - `abbey:fit`（174）
  - `abbey:road`（553）
- 市壁の無い集落の大修道院は、敷地の中に置く。置けない時の扱いは「E の9段目」で決めた。
- ほかの警告の数は r16 と同じだった。

テスト: `fmgRiverSites.test.ts` に例を足した（変更前は落ちる）。

- 固定入力: 73 Grandate（城があり市壁の無い町）の共有（`grandate-castle-no-town-wall-20261205.json`）
- 確かめること: 修道院が立ち、境内が城と重ならず、警告が出ない。

## 直したこと: 港の市場（E の7段目）

港の市場を置けなかった警告（`harbor-market-unplaced`、r23 で26都市）に、理由を付けて数えた（r25-hmarket-why）。港の市場は、港のある町すべてに置く（P9f-3）。理由は、試した地面のうちいちばん先の判定まで進んだもので、その判定の中で最も多いものとする（`HARBOR_MARKET_CHECKS`: 敷地 `site` → 水 `water` → 塞ぐ物 `blocked` → 通り `street` → 屋台 `stalls`）。最も多い理由をそのまま数えると、どの都市でも敷地の外（`site`）になり、役に立たなかった（r24）。

| 理由（26都市） | 都市 |
| --- | --- |
| 道路に当たる（`blocked:road`） | 15 |
| 24 m以内に通りが無い（`street`） | 6 |
| 予約済みの土地に当たる（`blocked:reserved`） | 5 |

原因: メッシュありの規則では、1つの岸壁の後ろに30×24 mの地面を20か所（奥行き4段×横のずれ5段）しか試さない。メッシュなしの港町では岸沿いの道が岸壁のすぐ後ろを通るため、20か所すべてが道に当たっていた。

直したこと（`raiseVectorHarborMarket`、`market.ts`）:

- メッシュありの20か所で見つからない時だけ、細かい候補を試す。
  - 奥行き24〜70 mを4 mおき、横のずれ±64 mを8 mおき。
  - 地面を90°回した向きも試す。
  - 岸壁から100 m以内で、岸壁と荷さばきの帯（12 m）より奥に限る。
- 今まで置けていた都市は、同じ20か所で決まるので変わらない。
- 置けない理由を記録する（パイプラインの検査で戻した時は `invalid`）。

結果（r27、全578都市）:

| | r23 | r27 |
| --- | --- | --- |
| 生成できた都市 | 578 | 578 |
| `harbor-market-unplaced` | 26 | 7（`blocked:reserved` 3、`street` 3、`blocked:road` 1） |
| 指紋の変わった都市 | | 26（r23 で警告の出た都市だけ。置けなかった7都市は警告の理由が増えたため） |
| 生成時間の合計 | 234.8 s | 236.9 s |

- ほかの警告の数は r23 と同じだった。
- 52 Escueganes では、市場が桟橋の根元の奥で、岸沿いの道と通りの間の空き地に入った（図で確かめた）。

テスト: `fmgRiverSites.test.ts` に例を足した（変更前は落ちる）。

- 固定入力: 52 Escueganes（岸沿いの道が岸壁のすぐ後ろを通る交易所）の共有（`escueganes-harbor-market-behind-shore-road-20261205.json`）
- 確かめること: 港の市場が立ち、屋台が並び、警告が出ない。

## 直したこと: 定期市（E の8段目）

定期市を置けなかった警告（`fair-unplaced`、r27 で7都市。首都4・都市3）に理由を付けて数えると（r28-fair-why）、予約済みの土地に当たる（`reserved`）4、水に当たる（`water`）3だった。

原因: 定期市の地面（24×22 m）は、成長計画（`vectorGrowthPlan`）が決めた1か所しかない。最も重い主要な入口の道の左、町の外へ30%（最大100 m）の所である。そこが森・宿・水などで塞がれていると置かなかった。

直したこと（`raiseVectorFair`、`growthPlan.ts`）:

- 成長計画の地面が塞がれている時だけ、入口の道に沿う別の地面を試す。
  - 主要な入口の道を重い順に、町の外へ30〜160 mの6か所。
  - 道の左右の両側、道から31 m・40 m。
  - 描画枠の内側10 mまで。
- 主要な入口の道の両側がすべて水の都市（6・15。道が堤か水際を通る）では、ほかの入口の道も重い順に試す。
- 今まで置けていた都市は成長計画の地面で決まるので変わらない。
- 置けない時は、成長計画の地面の理由を記録する（`water`・`road`・`placement`・`reserved`・`no-road`・`site`）。

結果（r31、全578都市）:

| | r27 | r31 |
| --- | --- | --- |
| 生成できた都市 | 578 | 578 |
| `fair-unplaced` | 7 | 0 |
| 指紋の変わった都市 | | 7（r27 で警告の出た都市だけ） |
| 生成時間の合計 | 236.9 s | 237.0 s |

- ほかの警告の数は r27 と同じだった。
- 15 Lubechin では、定期市が市壁の外の入口の道沿いで、道沿いの家並みの隣に入った（図で確かめた）。

テスト: `fmgRiverSites.test.ts` に例を足した（変更前は落ちる）。

- 固定入力: 51 Aytayla（成長計画の地面が予約済みの土地に当たる都市）の共有（`aytayla-fairground-taken-20261205.json`）
- 確かめること: 定期市が立ち、水に掛からず、警告が出ない。

## 直したこと: 市壁の無い集落の脇の大修道院（E の9段目）

残った8都市（r31）は、どれも町の市壁の無い集落だった（108・210 は城があるが、城の囲壁は町の市壁ではない）。修道院の境内（大修道院で縮尺1の時に約62×48 m）が、約26,000 m²の村の敷地の街区に入らなかった。

利用者の判断（2026-12-05、案A）: 敷地の中に置けない時だけ、敷地の外の街道沿いに置き、敷地を広げる。

- 史実でも、大修道院は村の規模に比例して建つものではない。寄進で村の脇や村の外に建ち、門前に村が育った。
- 市壁を広げて修道院を囲む形（Cluny・Vézelay など）は、市壁を作る段で修道院を考えに入れる必要があり、この範囲の外とした。

比べた案と、出力が変わる都市の数（r31）:

| 案 | 出力が変わる都市 |
| --- | --- |
| A. 敷地の中に置けない時だけ、敷地の外の街道沿いに置く（採用） | 8 |
| B. 市壁の無い集落の大修道院を、いつも集落の外に置く | 48（今置けている41と、置けない7） |
| C. 市壁を広げて大修道院を囲む | 残りの8都市には当てはまらない（市壁が無い） |

直したこと（`raiseVectorMonasteries`、`monasteries.ts`）:

- 対象は、市壁の無い集落の大修道院と正教の修道院。托鉢修道会は町の中の修道会なので含めない。
- 街区まるごと、街区の切り出しのどちらでも見つからない時だけ、最後に試す候補を足した。
  - 敷地の外で、入口の道の脇の区画（市壁のある町の大修道院と同じ `ROADSIDE_PIECES`）。
  - 集落から280 m以内で、近いほどよい。
- 境内の分だけ敷地を広げる仕組み（境内と、門から道までの地面）は、市壁のある町の大修道院と同じものを使う。
- 今まで置けていた都市は、同じ候補と乱数で決まるので変わらない。

結果（r33、全578都市）:

| | r31 | r33 |
| --- | --- | --- |
| 生成できた都市 | 578 | 578 |
| `monastery-unplaced` | 8 | 0 |
| `land-without-frontage` | 46 | 47（84 Cifuen の2区画。境内と村の間に残った細い土地） |
| 指紋の変わった都市 | | 8（r31 で警告の出た都市だけ） |
| 住宅に入れなかった人口の合計 | 967 | 967 |
| 生成時間の合計 | 237.0 s | 236.9 s |

- 84 Cifuen では、大修道院が村の端の街道沿いに、道に面して立った（図で確かめた）。

テスト: `fmgRiverSites.test.ts` に例を足した（変更前は落ちる）。

- 固定入力: 84 Cifuen の共有（`cifuen-abbey-beside-village-20261205.json`）
- 確かめること: 大修道院が立ち、境内が広げた敷地に収まり、警告が出ない。

## 直したこと: 施設モードの生成の失敗と住宅の無い町（H）

ここまでの計測は、FMGから開いた都市の既定（施設なしの `medieval`）だけを測っていた。人口に応じた施設を置く建物の生成（設定 `facilityLayout: "population"`、市街化の `medieval-facilities`。FMGから開いた都市の既定は未指定＝`medieval`）も測れるよう、ce:perf の `--setting` に `facilityLayout=population` を足した（meshless で使える設定は `walledVillagePlots` と `facilityLayout`。docs/tools/ce-performance.md）。

r34-fac（施設モード、全578都市）では17都市が失敗し、148 Felheimsey は町に家が1軒も無かった（住めない人口 2,535）。

| 原因 | 都市 | 直したこと |
| --- | --- | --- |
| 施設の建物の外形が合わせた敷地からはみ出す（`urban-footprint`、約2e-5 m²） | 1・3・4・25（首都） | 敷地の格子に合わせた後も建物の外形が敷地に収まるかの確かめを、区画様式によらず行う（`facilityLots.ts`。今まで compact-v2 だけ） |
| 敷地の正面に直角に突き当たる道の端が、記録の 1 cm の丸めで敷地に 5 mm 入る（`dependency-protected-placement`） | 82・84・87・105・152・289・318・402・525・537（村） | 施設の線の判定（`facilityLines` の `surfaceOf`）で、線の幅だけでなく両端も余白（`LINE_MARGIN_METERS` の半分）だけ延ばす |
| 皮なめしの列・町外れの作業場の戸口の道や小路の持ち主が、家の無い区画として記録から落ちる（`dependency-protected-access`） | 38・565 | 記録（`doc.fabric`）を作る時、施設の戸口が開く道・小路を持つ区画と街区を、家が無くても残す（`placeVectorPerimeterHouses`） |
| 外形を 1 cm に丸められない街区（記録に残らない）の小路に戸口を付ける（同） | 95 | 記録に残らない街区の小路を、施設の線の候補から外す（`recordableCellRing`） |
| 町の唯一の大きな街区（61,840 m²）の外形が、予約した作業場の脇で 2 mm まで自分に近づき、どの単純化でも 1 cm に丸められず、街区ごと捨てられる | 148 | 丸められない外形を、丸めた後の和（`regionBoolean` の union）で単純な部分に分け、それぞれを街区として計画する（`perimeterJobs` の `pinchedPieces`）。148 は 31,061 m² と 30,777 m² の2つに分かれた |

結果（r33・r37 は施設なし、r34〜r36 は施設モード。全578都市）:

| | r34-fac | r35-fac（はみ出し・道の端・戸口の後） | r36-fac（丸められない街区の後） | r33 | r37 |
| --- | --- | --- | --- | --- | --- |
| 生成できた都市 | 561 | 578 | 578 | 578 | 578 |
| 住めない人口の合計 | 3,673（生成できた都市） | 3,673 | 1,138 | 967 | 967 |
| 置けた施設 / 要る施設 | 33,506 / 35,969 | 38,146 / 40,895 | 38,254 / 40,895 | | |
| 生成時間の中央値 / 合計 | 439 ms / 549.6 s | 537 ms / 747.5 s | 498 ms / 630.4 s | | 269 ms / 237.4 s |
| 指紋の変わった都市 | | | 4（19・148・232・396） | | 2（19・232。r33 と比べて） |

- 施設なし（r37）では、警告・住めない人口・生成できた都市は r33 と同じ。指紋が変わったのは、丸められずに捨てていた街区を計画するようになった 19 Parnalo（区画 141→144）と 232 Rouvre（106→114）だけである。
- 施設モードの残りの住めない人口は 190（985）と 559（153）で、施設なしでも住めない人口がある（778・189）。
- 施設モードの生成時間は、施設なしのおよそ2.7倍（合計）。r35 と r36 の合計の差（747.5 s → 630.4 s）は、148 の家の分を足した後も縮んでおり、計測の揺れを含む。
- 施設モードの警告は施設なしより `land-without-frontage`（57、施設なし47）と `harbor-market-unplaced`（12、同7）が多い。

テスト: `fmgFacilityMode.test.ts` を足した（4例とも変更前は落ちる）。首都4都市（はみ出し）は1都市6〜26秒かかるので例にしていない。

- 固定入力: 289 Brorough（`brorough-workshop-at-street-end-20261205.json`）・565 Altahar（`altahar-tannery-lane-beyond-houses-20261205.json`）・95 Certe（`certe-smithy-lane-unrecorded-20261205.json`）・148 Felheimsey（`felheimsey-pinched-block-20261205.json`）
- 確かめること: 施設モードで生成でき、施設の戸口の線が記録にある。148 は区画が2つ以上でき、住めない人口が0。
- `parks.test.ts` の木のある公園の例は、合成の町 p7c-d で丸められない外形の街区（1,915 m²）を計画するようになって公園に木が無くなったので、種を p7c-j に替えた。

## 調べたこと: 空き地の多い街区（I）

H の後の次の候補 1（施設モードで川沿いの街区が空いたまま残る理由）を調べた。

- 川沿いの区画（`river`。施設モードで水から50 m以内の区画の色分け）は色分けの名前だけで、家の置き方は変えない。5 Anderoy の川沿いは市壁の外の363 m²の1区画だけで、6 Victre では工房の区画（`craft`）も同じくらい空いていた（川沿い 17,485 / 35,488 m²、工房 39,238 / 100,220 m²）。川沿いに限った問題ではなかった。
- 6 Victre の敷地は、施設なしで193,949 m²、施設モードで522,480 m²だった。施設モードは、施設の土地の見積もり（`vectorFacilityLand`、施設の最小敷地×1.6×1.3。6では84,679 m²）を足した広さに半径を合わせる。実際に施設が取った土地は54,899 m²だった。
- ただし首都・市・町の82都市（首都と市は全部、町は3つおき）で比べると、施設モードの方が空き地が多いわけではない（空き地の割合の中央値は、市壁のある首都が施設なし27%・施設モード22%、市は6%・4%、町は3%・4%）。施設の土地の見積もりを全体で下げる根拠にはならない。6 Victre は例外である。
- 空き地が多いのは、市壁のある首都の**市壁の外**だった。施設なしで、市壁の中はほぼ埋まり（0〜2%。小さい 5・13 を除く）、市壁の外の区画は50〜73%が空いていた（例: 9 Vatrea は市壁の中17,025 m²に393戸、市壁の外63,600 m²に94戸）。市壁の外は、門から街道沿いに延びる帯（`raiseVectorRibbonLand`）である。

原因は2つあった。

1. **市壁の外の家の順**: 家を建てる順（`placeVectorPerimeterHouses` の `rank`）は、区画の抽選値（`draw`）と中心からの距離を混ぜる（`CENTRE_WEIGHT` 0.6）。距離は市壁の半径で割って1で頭打ちにするので、市壁の外の区画はどれも1になり、抽選値だけの順になっていた。そのため街道沿いの帯の全長に家がまばらに散った。
2. **帯の長さ**: 帯の長さは骨格の段階の見積もり（市壁の中に入らない戸数、市壁の外の施設、バービカンの時代のバービカンの届く距離）で決まる。市壁の中が見積もりより多く住めると、帯は余る。

直したこと（1 だけ）: 市壁のある町の市壁の外の区画は、距離を市壁から外へ（市壁の半径を超えた分を描画枠の半分で割って）測る。門の近くから街道に沿って埋まる。市壁の中と、市壁の無い町は変えない。

結果（r38、施設なし、全578都市。r37 と比べて）:

- 生成できた都市・警告は同じ。指紋が変わったのは41都市（市壁の外に家のある市壁の町）。
- 描いた街区の合計は19,048から18,979。家の無くなった帯の先の街区が描かれなくなった。
- 住めない人口は967から985。もともと住宅の足りない 190（778→792）と 559（189→193）で、家の大きさの違いで1〜2軒減った。
- 9 Vatrea の図では、家が門の近くに集まった。ただし帯は1本の長い街区なので、家が1軒でもあれば帯の全長が描かれ、家の無い先の部分は空いたまま残る（2 は直していない）。

直したこと（2、利用者の判断 2026-12-05 で B: 帯の長さの見積もりを直す。家の後で帯を切る A はとらない）:

- 市壁の外に建てる戸数の見積もり（`vectorRibbonShortfall`）を、住宅の配置が実際に市壁の外に建てる戸数に合わせた。成長の計画のある町（`urbanMorphology`）は、成長の予算（`vectorGrowthBudget`）と、市壁の中に入らない分の和にする。市壁の中の見積もりは、混んだ町の階数（`vectorHousingHeights` の `pressureStoreys`）で上げた後の戸数で取る。市壁の無い町は予算だけにする。市壁の外の工房（鍛冶・蠟燭・石灰と瓦）の土地は別の分（`works`）として返す。
- 帯の長さ（`raiseVectorRibbonLand`）は、成長の帯（`vectorGrowthBands`）ごとに、その帯が持つ戸数の土地（区画の割り増し `burgageLandFactor` を含め、余裕2倍 `GROWTH_RIBBON_MARGIN`。工房の分は8倍）を、水・施設の予約・市壁の斜堤を除いた使える面積で満たす最も短い長さにする（二分探索。最低40 m `MIN_GROWTH_RIBBON_METERS`）。その後にバービカンの届く距離を足す。成長の計画の帯そのもの（`band.length`）は変えない。定期市の位置などがそれで決まるからである。
- 帯の届かない警告（`ribbon-extent`）は、成長の帯では使える面積の不足で判定する。市壁の無い町は5 m以上足りない時だけ。
- **地図は広げない**（利用者の注意: 風車のような遠くの施設のために広げない）。描画枠（`frame.extentMeters`）は帯の長さで決まらず、帯は短くなるだけである。施設なし・施設モードとも、全578都市で `extentMeters` が前と同じだった。

結果（r39、施設なし。r38 と比べて）:

- 住めない人口は985で同じ。指紋が変わったのは175都市。描いた街区の合計は18,979から18,813。警告の出た都市の数は、`ribbon-extent` が27から12、`land-without-frontage` が47から48、`landmark-unplaced` が2から3。ほかの警告は同じ。
- 首都・市・町の82都市（前と同じ選び方）の空き地の割合の中央値: 市壁のある首都 27%→15%、市壁の無い首都 14%→4%、市 6%→3%、町 3%→4%。

結果（r40-fac、施設モード。r36-fac と比べて）:

- 住めない人口は1,138から1,156。増えたのは、もともと住宅の足りない 190 Buchefenb（985→1,003）だけ。置いた施設は38,254から38,283。警告の出た都市の数は、`ribbon-extent` が27から21、`land-without-frontage` が57から59。ほかの上位の警告は同じ。

残ること: 22 Baynak は市壁の外の78%が空いている（市壁の中の見積もりが低く、実際は1.58倍住めた。混んだ町の階数が無い）。10 Subea（72%）・23 Brapino（59%）も多い。`land-without-frontage` と `landmark-unplaced` の増えた1〜2都市は見ていない。

## 改善の対象

| | 対象 | 件数・影響 | 見込み |
| --- | --- | --- | --- |
| A | 農地の範囲の川沿いの帯（`landUse.ts` の `reach`）が描画枠の外まで円を並べる | 失敗8件（`region-budget`） | **済**（上記） |
| B | 描画枠の端で折れて終わる枝道（descriptor の `sharedBranches`） | 失敗1件（2 Norum、首都） | **済**（上記）。FMG側で枠の端の切り取りを直す案は残る |
| C | 小さな港の港の計画（`connections-and-validation/harbor`）が2.5秒を超える | 304・477・491 | **済**（上記）。試行の数そのもの（最大4,800回）は減らしていない |
| D | 市壁の向きの探索（`walls-gates-bridges`）が2秒を超える | 433・15。r4 で 2・15・190 が1.1〜1.7秒（遅い都市の上位） | **済**（上記）。2 Norum の地形合わせ（`fitWallToGround`）は残る |
| G | 大きな都市の住宅の配置（`housing-placement`） | r5 の遅い都市の上位（3 Senilo 873 ms、539 Cediovia 705 ms） | **済**（上記）。遅い都市で3〜6割縮んだ。全体の合計は16.4 sから14.4 s |
| E | 警告の多い施設の未配置（`landmark-unplaced`、`watermill-unplaced`、`castle-unplaced`、`market-unplaced` など） | 各30〜70都市 | 理由の記録、砦の城・村の市の中心・小さな広場の市場、枠の外の風車・絞首台は**済**（上記）。城のある村の城、水車（40→16都市、渡る所の無い川の川筋の作り直し）、修道院（33→8→0都市。市壁の無い集落の脇の大修道院を含む）、港の市場（26→7都市）、定期市（7→0都市）も**済** |
| H | 施設モード（`facilityLayout: "population"`）の生成の失敗と、家の無い町 | r34-fac で失敗17件、148 は住めない人口 2,535 | **済**（上記）。施設モードの `land-without-frontage`・`harbor-market-unplaced` が施設なしより多い理由は見ていない |
| I | 市壁のある首都の市壁の外の帯が空き地だらけ | 市壁の外の50〜73%が空き地 | 家の順・帯の長さは**済**（上記）。22・10・23 は空き地が多いまま |
| F | 農地の範囲（`land-use`）が A の後も全生成時間の約3割（r2 で 69.8 s / 240.0 s） | 全都市 | **済**（上記）。町の後にバックグラウンドで作る。耕作地そのものの時間（`claim` の図形演算と区画の帯 `furlongs`）は縮めていない |

## 全量出力（Git管理外 `docs/analytics/raw/ce-meshless-20261205/`）

| ファイル | SHA-256 |
| --- | --- |
| world-20261205.fmg | e92c9d5fbee1d3c714049dbe731155deeac627e95e0229628deca6b1994fb652 |
| r0.jsonl | d45aced29a07a43c77ba3fa961ee21a23b9da1e19e44e30cc9d77dbcf7066faa |
| r0.jsonl.inputs.csv | c523e8947933dc4c43006d161eda06e2148e0e6f648c7dd52252b96ae412b015 |
| r0.jsonl.summary.json | 53e05ebb29666288e3820e5cd2f42959f7eab2c293ba2249f9a7f19506f00891 |
| r1-walls.jsonl（R6の後、市壁のある川沿いの45都市） | f338800db8a70f42ca140a58748395fce9f00174d9cf0e72b4c39c4e753c3e0c |
| wall-survey-r0.jsonl（R6の前の壁の調査） | fa89ab14f45e9b043db2897b29ed04152b0631ea9af769620c76bcfb022e2227 |
| r2.jsonl（R6 と A の後、全都市） | 6c838588548f099839989434bc5febf4a66bbb98b8cbef805c36435f12d446d6 |
| r3.jsonl（R6・A・B の後、全都市） | 1eb8e0048b7cc6ce8e3824696777483bda206317b20157b6898f2d47a78c7818 |
| r4.jsonl（C の後、全都市） | 8b0bc37462a33c2b03c2b4cfd18060f03670b8154cda517869981e779a3dbbff |
| r5.jsonl（D の後、全都市） | 910a0b8fc8776c6b99235586e38ef8a275ee958572f0d2e189db232e8e1b6601 |
| r6.jsonl（E の理由の記録の後、全都市） | e2d3bf62f749baaaf8cc8831d96b55510793df4794991bf0a21498f192cb3c16 |
| r7-forts.jsonl（砦の町の後、砦40都市） | c9fd7e61ad5809c6b6a9046d3043ddfb766166ec98b8e685586fd5f64e63c18b |
| r8-civic.jsonl（村の市の中心の後、19都市） | e2e970ba905cc79501480ab2e2aba7ff7b820fbcb31ff30c2a75f7f83d623d6a |
| r8-market.jsonl（小さな広場の市場の後、48都市） | fa5820118f5140ac72ad196d901e57df5a4680845e6e8d6038bbdc2fdcbebfb3 |
| r9.jsonl（E の2段目の後、全都市） | 9fae4d5ac1a8587c974900145a5858c88eab28d3765071e616dddeff4e512ef0 |
| r10.jsonl（G の後、全都市） | 169ac828a33c84ae7befe841f17ae6685ab6bbaadbb3ef748b93b78d14c6e504 |
| r11.jsonl（F の後、全都市。耕作地を町の後に測る） | 4acb3d0cbc9d02a4d07aee4f3ae44bc8866539a0a0bc612193187bf3fae5bcfb |
| r12-marks.jsonl（E の3段目の後、r11 で目印の警告の出た57都市） | f0abec6e39f647d4b9efc92f5d9152aef383f78f9a1ab60486cea16c971cf4a6 |
| r13-castle.jsonl（E の4段目の後、r11 で城の立たなかった12都市） | 41c39d018677eeccfb346325882b8f8f47380f630af0785e029ff5fb8ea4bd3e |
| r14-mills-why.jsonl（水車の理由の記録の後、r11 で水車の警告の出た40都市） | 33d63b00010307c38f7f41b7dd61035a5e65f6475e31e7e7ddbca703ff8e0294 |
| r15-mills.jsonl（川岸の探索を広げた後、同じ40都市） | ee3acb4186bf854cbf5236498062086e4a32e9f7fb7f3daed264c20613897c0a |
| r14.jsonl（川筋の作り直しの後、全都市。22 は失敗） | 003968ee2c31d9e3a7d31e6633ef6a1a7a27e66e760481f29377fdfcc1cbdc77 |
| r14-22.jsonl（22 の失敗を直した後の22） | 27157606e82495ad0f75c67e740861feda0867644b7745664af44ac0bc841797 |
| r16.jsonl（E の5段目の後、全都市） | 5213635a97188c18424e3add7403676e2ea7c8d0379a70f80f79c9a5db583f41 |
| r17-monks-why.jsonl（修道院の理由の記録の後、r16 で修道院の警告の出た33都市） | 84e2e7ed71480c36bacdf3017aead73a853cf977937ef388c157d4a2691e31ee |
| r22-monks.jsonl（E の6段目の後、同じ33都市） | c37fa284eed2d7312a5ce09c29395529c2a0728820baccd74aa34b8773a73c8f |
| r23.jsonl（E の6段目の後、全都市） | 58d207acc2a2ba7f3f4d665f60f43774069deeadffb413054cbf80ff536e7f94 |
| r25-hmarket-why.jsonl（港の市場の理由の記録の後、r23 で港の市場の警告の出た26都市） | ee68edf463921d4ab441a37fbf64f25fd308d674ce036120524bc1d1ee9d9b97 |
| r26-hmarket.jsonl（E の7段目の後、同じ26都市） | 6bd04099d145fa3223135853ab0f3136cae5877f5172363b13839b6186921f67 |
| r27.jsonl（E の7段目の後、全都市） | 9738aada31e05c5f3fd1abc3847a6ca4e435a2c6fc24345ad34c9efd05a401a3 |
| r28-fair-why.jsonl（定期市の理由の記録の後、r27 で定期市の警告の出た7都市） | 7ee0a0c72e1872234a33b0e56f4d9465fd17b22f46c27b6e55d4abf5fd45c0d3 |
| r30-fair.jsonl（E の8段目の後、同じ7都市） | ac70da1d947b65b6154705ee67705162517fdcc23402b6503b2af8f2f2a6bc60 |
| r31.jsonl（E の8段目の後、全都市） | 7abc30dd85b51dc379e4ac97da1f51ec289fe5ccbe3927abae4f49e87223933a |
| r32-abbey.jsonl（E の9段目の後、r31 で修道院の警告の出た8都市） | c29cff5b9dc34b87f860e8c8a698a6d006691ad48fd5eb504a970c07978761e2 |
| r33.jsonl（E の9段目の後、全都市） | 298be830f0d5015864882fd213f5e99eb282a82df17cead8d22b8b5ffbb0e2e5 |
| r34-fac.jsonl（施設モード、全都市。17都市失敗） | 847461d237895098d8748bf01f0e686bc739a5ebdc3347521dee9c582a48c2ca |
| r35-fac.jsonl（H のはみ出し・道の端・戸口の後、施設モード、全都市） | 0cd3b7a0784e93ccae35ebff6881c72980f7449b5a229169a14f024af2e5e417 |
| r36-fac.jsonl（H の後、施設モード、全都市） | 39b5817d03c66240eadef0c52843f137d8f431df8bdea531b827fdae7eac6f8a |
| r37.jsonl（H の後、全都市） | 82d2b4fc69110a8b843e97d9a47c10a61cee53fe539eb92019d7fc0ec853e87b |
| r38.jsonl（I の家の順の後、全都市） | dcabe8b281d591a56a75eabab2ca4a64e936b4b26b235a041213ffdd9aea179b |
| r39.jsonl（I の帯の長さの後、全都市） | 2a315c3704d0b1cbc39389419d8ddecfbfa36953e5bf865a51275d0349fbecd7 |
| r40-fac.jsonl（I の帯の長さの後、施設モード、全都市） | 9848ce64b4d496ee48c39fdd84e436ae6da96b35624b5391d9f60d873e0f0867 |

## 次の作業

失敗は無い（施設なし・施設モードとも）。E で挙げた施設の未配置の残りは、施設なしで `watermill-unplaced` 16・`harbor-market-unplaced` 7・`harbor-unplaced` 5。一つずつの都市でまだ確かめていないので、場所が足りないのか、置き方の制約で置けないのかは分からない。施設以外の警告では `land-without-frontage`（I の後で48）・`ribbon-extent`（I の後で12）が多く、理由はまだ記録していない。`castle-bastion-inner`（63）は城の作り直し C3 で決めた振る舞いで、直す対象としない。

次の候補:

1. 施設の未配置の残り（施設なしで28都市）を、一つずつ図で確かめる。
2. 市壁の中の見積もりの低い町（22 Baynak など）の市壁の外の空き地。
