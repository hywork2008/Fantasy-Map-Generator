# 世界を差し替える時の後始末（U4 の詳しい設計）

## 状態

- 2026-12-05 立案。[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U4 の 5.（モジュールの状態の分類）を行い、その結果と後始末の登録口（`registerWorldTeardown`）の案を書いた。同日 §6 の5つを決め（§6）、**T1・T2 を終えた**（§7）。同日 **T3 を終えた**（§8）。同日 **T4 を終えた**（§9）。2026-12-06 **T5 を終えた**（§10）。同日 **T6 を終え**（§11）、本書の段は全部終わった。
- 数字は 2026-12-05 の `feature/upstream-docs-202612`（`2b8e0c6f2`）で数えた。

## 1. 目的

FMG のページの中で別の世界へ差し替える（生成・作り直し・`.fmg` と `.map` の読み込み）時に、前の世界の値をモジュールの変数に残さない。残すと次の2つが起きる。

- **別の世界の値が混ざる。** シミュレーションの結果が、そのページで前に何を開いていたかで変わる。
- **メモリを握り続ける。** 計測（[u4-world-heap-20261205.md](../analytics/u4-world-heap-20261205.md)）では積み上がりは無かったが、読み込みの後だけ 77〜81 MB 大きい。

逆に、保存されないまま日をまたいで持ち越す状態を後始末で捨てると、保存と再読み込みをはさんだ継続（[simulation-core-separation.md](simulation-core-separation.md) §22・§23）が変わる。そのため、登録の前に全部を分類した（U4 の 5.）。

## 2. 分かったこと（2026-12-05 の点検）

### 2.1 世界の入れ物は、差し替えても同じ物のまま

`WorldRuntime` の `world.replace`（[worldRuntime.ts](../../src/runtime/worldRuntime.ts) の `applyDocument()`）は、`worldContext`・`worldContext.pack`・`worldContext.grid`・`simulationContext` を作り直さず、中身のキーを全部消してから新しい値を入れる（`replaceRecordInPlace()`）。生成（`world.generate`）も同じ `worldContext.pack` の中身を書き換える。

| 物 | 差し替えの後 |
| --- | --- |
| `worldContext`・`pack`・`grid`・`simulationContext` | **同じ物**（中身だけ替わる） |
| `pack.cells`・`pack.burgs`・`pack.features`・`grid.cells`・`simulation.extensions.economy` など1段下の物 | 新しい物 |

そのため、次の2つは世界を差し替えても**古くならない**。

- `WeakMap` のキーが `worldContext`・`pack`・`grid` の物。世界を差し替えてもキーが生きているので、値は捨てられない。計測の記録の「`WeakMap` なので、世界を差し替えれば捨てられる」（分かったことの 3.）は誤りで、読み込みの後に残る約 30 MB の暦・気候のキャッシュは、次に同じキーで作り直すまで残る（作り直す時に上書きされるので積み上がりはしない）。
- `cachedPack !== world.pack` のように、`pack` などの同一性で作り直す物。コメントに「読み込んだ地図や新しい地図では作り直す」とある物（[portWarehouses.ts](../../src/extensions/economy/generators/portWarehouses.ts) の `portByMarketPack`）も、実際には作り直さない。

### 2.2 数え方と数

- 対象: FMG のページ（`src/app.ts`）から届くファイル。esbuild で `src/app.ts` から束ねた時の入力（動的 import を含む）で、2,324 ファイル。CE（`src/city-editor`）のうち 407 ファイルも届く。
- 数える物: 行頭の `let`（`export let` を含む）と、行頭の `const X = new Map/Set/WeakMap/WeakSet(...)` のうち、配列などの定数で初めから中身を入れていない物。テストのファイルを除く。
- 結果: **591**（うち `WeakMap`・`WeakSet` 90）。時間進行から届くモジュール（`npm run lint:sim-boundary -- --list` の 932 モジュール）にあるのが **310**（同 50）、それ以外が 281。
- 計画書の「93」は、この数え方より狭い範囲（拡張と CE を除き、`let` の一部だけ）で数えたと思われる。どう数えたかの記録が無いので、本書の数で置き換える。

| 場所 | 時間進行から届く | それ以外 |
| --- | ---: | ---: |
| `extensions`（拡張） | 214 | 34 |
| `generators`・`simulation`・`runtime` | 69 | 10 |
| `services`・`utils`・`data`・`debug` | 27 | 5 |
| `controllers` | 0 | 99 |
| `city-editor` | 0 | 54 |
| `renderers`・`buildings`・`city3d`・`io`・`store`・`ui`・`src` の直下 | 0 | 79 |

### 2.3 分類

U4 の 5. の3つ（作り直せるキャッシュ・保存すべき状態・地図ごとに初期化すべき状態）では足りなかったので、6つに分けた。

| 類 | 中身 | 後始末 | 例 |
| --- | --- | --- | --- |
| A 作り直せるキャッシュ（確かめてから使う） | 値・版数・鍵で確かめるか、差し替えで新しくなる物をキーにする | 要らない。メモリを早く返したい物だけ登録してよい | `landUseActivities.ts` の `forestPartitions`（種と値で確かめる）、`cellClimateNormals.ts` の `cache`（版数で確かめる）、`retailInventory.ts` の `cachedRetailArray`（配列の同一性） |
| B 作り直せるキャッシュ（確かめが足りない） | 差し替えても変わらない物（§2.1）か、年・月だけで確かめる | **要る**。§2.4 | `harvestCarriers.ts`、`seaRoutePorts.ts` |
| C 保存すべき状態 | 日をまたいで持ち越し、保存されない | 後始末ではなく保存へ回す | 見つからなかった（§2.6） |
| D 地図ごとに初期化すべき状態 | 前の地図についての判断・選択・印 | **要る**。§2.5 | `dungeonEcology.ts` の `lastEvaluatedYear` |
| E ページの寿命の物 | 登録表、購読の解除の関数、API の束縛、設定の写し（設定の文字列で確かめる）、静的なデータ（地形のラスタ・3D のモデル）、番号の計数器、計測 | 要らない | `extensionStateSliceRegistry.ts` の `registry`、`marketSettings.ts` の `cachedSettings`、`economy/simulation.ts` の `_unregister*` 36 個 |
| F 処理の途中だけの作業領域 | 入れ子の深さ、まとめて進める日の間、決済の中の値。処理の終わりに戻す | 要らない（差し替えのコマンドは処理の途中に入らない。`WorldRuntime` は入れ子の `dispatch` を拒む） | `timeEngine.ts` の `dayBatchDepth`、`slaughter.ts` の `prepaidStapleMonths`（「決済の外では 0」） |

時間進行から届く 310 は、宣言とそのコメントを全部読み、B・C・D の疑いがある物は使う所まで読んだ。§2.4・§2.5 に挙げた物のほかは A・E・F だった（1つずつの類の表は T2 で本書に足す）。届かない 281 は場所ごとにまとめて見た。多くは E（3D のモデル・アイコンの画像のキャッシュ）、A（CE の `WeakMap<CityDocument>`）、D（`controllers` の選択中の id）である。届かない物の1つずつの確認は T4 で行う。

### 2.4 B の一覧（別の世界の値を返しうるキャッシュ）

| 場所 | 確かめ方 | 起きること |
| --- | --- | --- |
| [harvestCarriers.ts](../../src/extensions/economy/generators/harvestCarriers.ts) `profiles` | 年と `pack` | 同じ年の別の世界で、前の世界の市場の収穫の月の重みを使う |
| [portWarehouses.ts](../../src/extensions/economy/generators/portWarehouses.ts) `portByMarket` | `pack` | 月の生産の初め（`beginPortProductionCycle`）までは、前の世界の市場ごとの港を返す |
| [seaRoutePorts.ts](../../src/extensions/economy/generators/seaRoutePorts.ts) `portIndex`・`nearestCache` | `pack` | ページを開いてから**一度も作り直さない**。前の世界の港の一覧を使い続ける。同じ世界でも、後から港になった町を見ない |
| [seaSeason.ts](../../src/extensions/economy/generators/seaSeason.ts) `seasons` | `pack` と年・月 | 同じ年・月の別の世界で、前の世界の港の季節を使う |
| [seasonalCropClimate.ts](../../src/extensions/economy/generators/seasonalCropClimate.ts) `readers` | `worldContext`・`grid`・`pack` と年 | 同じ年の別の世界で、前の世界の読み手（セルごとの気候を中に貯める）を使う |
| [operational.ts](../../src/extensions/characters/reference/operational.ts) | 計画・`pack`・`simulation` | 計画の同一性が替われば作り直す。計画が同じ物のまま残る場合だけ古い（T2 で確かめる） |
| [landUse.ts](../../src/generators/landUse.ts) `initialLandUseWorlds` | `worldContext` | 最初の土地利用を待つ印。生成が途中で止まると次の世界に残る（D に近い） |

### 2.5 D の一覧（地図ごとに初期化すべき状態）

時間進行から届く物:

| 場所 | 中身 | 今の初期化 |
| --- | --- | --- |
| [dungeonEcology.ts](../../src/generators/dungeonEcology.ts)・[undergroundEcology.ts](../../src/generators/undergroundEcology.ts) `lastEvaluatedYear` | 1月1日の年に一度の判定を済ませた年 | テスト用の `reset*Gate()` だけ。前の世界でその年を済ませると、同じ年の1月1日を迎える別の世界で判定を飛ばす |
| [battleLock.ts](../../src/generators/battleLock.ts) `lockedRegiments` | 攻撃の動きの間、連隊を消さない印 | 動きの終わりで外す。動きの途中で差し替えると前の世界の連隊を握る |
| 経済の `clearStateFiscalReports()`・`clearTreasuryAllocationSnapshots()` | 国庫の画面に出す前の決済の結果 | 拡張が `fmg:world-loaded` で個別に消す。生成の時に消すかは T2 で確かめる |
| 経済の `lastFoodFlows`・`lastFlows`・`lastSpending`・`lastDues`・`lastWriteOffs`・`lastWildCapture` | 診断と画面のための最後の結果。「選ぶことには使わない」とコメントにある | 次の決済で上書き。それまで前の世界の値を見せる |
| `goodsDisplaySelection.ts` の選んだ商品 | Goods Editor の表示の選択 | 経済の初期化の知らせで消す |

時間進行から届かない物: `controllers` の選択中の id（`selectedRiverId`・`selectedLakeId`・`_currentBurgId` など）、`heightmap-selection.ts` の `cachedGraph`、経済の画面（`activeMarketId`・`activeCaravan`・`marketsWorking` など）。ダイアログを開く時に入れ直す物が多いが、開いたまま差し替えた時の動きは T4 で確かめる（U4 の 3.）。

### 2.6 C（保存すべき状態）の点検

候補は、月の決済の間に貯める物（`taxes-generator.ts` の `_voyageIncomeByState`・`_strategicProcurementExpenseByState`、`householdWealth.ts` の `ruralCollectedThisCycleByMarket`、`lordsDues.ts` の `titheInKind`）と、日をまたぐ印（`livestockFeedState.ts` の `preRenewalHerds`）。読むと、どれも決済の中か同じ日のうちに使い切る（F）か、保存した値から作り直す物だった。

確かめるため、別々のプロセス（`npm run sim`、モジュールの状態が空）で継続した。

| 進め方 | 結果のハッシュ |
| --- | --- |
| `sim-golden.fmg` を 47日 | `1040eeae…` |
| 17日 → 保存 → 新しいプロセスで 30日 | `1040eeae…`（一致） |
| `sim-golden.fmg` を 200日 | `1c8a7914…` |
| 115日（4月25日）→ 保存 → 新しいプロセスで 85日 | `1c8a7914…`（一致） |

`reloadReproducibility.node.test.ts` の継続のテスト（17日 + 30日）は1つのプロセスの中で回すので、モジュールに残った値が次の読み込みに引き継がれ、C の物があっても一致してしまう。上の別々のプロセスの確かめのほうが C を見つけられる。

### 2.7 別の世界をはさんだ実験

Node（vitest）の1つのプロセスで、次を比べた。

1. `sim-golden.fmg`（1064年1月1日）を読み、N 日進めてハッシュを取る。
2. 別の世界 A を読み、M 日進める。
3. もう一度 `sim-golden.fmg` を読み、N 日進めてハッシュを取る。1. と比べる。

| A | M | N | 1. と 3. |
| --- | ---: | ---: | --- |
| `master-character-opening.fmg`（1000年、388 セル） | 60 | 37 | 一致 |
| `sim-golden.fmg` を 180日進めた物（1064年6月29日） | 120 | 300 | 一致 |
| `sim-golden.fmg` を 400日進めた物（1065年2月4日） | 120 | 300 | 一致 |
| 上と同じ物の日付を **1064年7月** に書き換えた物 | 120 | 300 | **不一致**（`simulation.burgs`・`cells`・`extensions.economy`・`states`・`world.pack.burgs`・`routes` など 10 区画） |
| 同上 | 0 | 37 | 一致 |
| 同上 | 1 | 37 | **不一致**（`simulation.extensions.economy`・`simulation.rng`・`world.pack.routes`） |

- 不一致は、A を**同じ年**で1日でも進めた時だけ起きる。2月1日の月の決済で、取り引き（deal）602 の隊商が出るかどうかが変わり、そこから広がる。
- 立案の時点では原因を特定できなかった。`harvestCarriers`・`seaRoutePorts`・`portWarehouses`・`seasonalCropClimate` の `readers`、税の積み立て、地下の生態の判定、海岸の経路のキャッシュ、小売の在庫の印を1つずつ捨てても不一致のままだった。T2 で原因が分かった（§7.2）。
- 日付を書き換えなくても起きる。T2 の調べで、**同じ `sim-golden.fmg` を同じプロセスで続けて読むだけで**、1回目を 366日（翌年の1月1日）まで進めると、2回目は 31日目（1月の決済）から1回目と変わることが分かった。後のセーブを遊んでから前のセーブを開き直す、普通の遊び方で起きる。

## 3. 案

### 3.1 登録口

`src/runtime/worldTeardown.ts`（新設、DOM を使わず、時間進行から届いてよい）に置く。

```ts
export function registerWorldTeardown(id: string, teardown: () => void): () => void;
export function runWorldTeardown(reason: "generate" | "replace"): void;
```

- **呼ぶ所**: `WorldRuntime` の中の1か所。`world.replace` は `applyDocument()` の前、`world.generate` は段を始める前に呼ぶ。ブラウザの読み込み（[io/load.ts](../../src/io/load.ts)、`.fmg` と `.map`）、Node の読み込み（[host.ts](../../src/simulation/host.ts)）、作り直しは、どれもこの2つのコマンドを通るので、呼ぶ所を足さなくてよい。高さの編集の確定（`heightmap.finalize`）・Submap・Transform がどちらを通るかは T2 で確かめる。
- **失敗した時**: `world.replace` に失敗すると、`replaceDocument()` が前の世界を同じ入れ物に戻す。捨てるのが A・B・D だけなら、戻った世界で作り直せばよいので、巻き戻しは要らない。
- **描画との関係**: 描画の層の中身は、U3 の L7 で入れた `eraseMapLayers()` が消す（[layer-registry.md](layer-registry.md) §8）。描画の部品のモジュールのキャッシュ（`draw-heightmap.ts` の等高線、`buildDeckLayers.ts` の `deckLayerDataCache` など）は、各層の `erase` から捨てる（U4 の 1.）。`worldTeardown.ts` は描画を import しない（`lint:sim-boundary`）。

### 3.2 何を登録するか

| 類 | 扱い |
| --- | --- |
| B | 2つのやり方がある（§6 の D2）。(a) 登録口で捨てる。(b) キーを差し替えで新しくなる物（`pack.burgs`・`pack.cells`・経済の slice）に替え、登録は要らなくする |
| D | 登録口で初期値に戻す。地下の生態の判定は、テスト用の `reset*Gate()` を登録する |
| 拡張の個別の後始末 | 経済の `fmg:world-loaded` の `clearStateFiscalReports()`・`clearTreasuryAllocationSnapshots()` と、`registerContextFallbackReset()` の物（テストのための代わりの値）を、登録口へ移すかを §6 の D3 で決める |
| A | 登録しない。メモリを早く返したい大きな物（暦・気候の `WeakMap<WorldContext>`、約 30 MB）だけ、§6 の D4 で決める |
| C・E・F | 登録しない |

### 3.3 拡張からの登録

拡張は `SimulationExtensionAPI` を通して本体を使う。登録口を `api.onWorldTeardown(teardown)` として足すか、拡張が `@/runtime/worldTeardown` を直接 import するかを §6 の D1 で決める。前者は拡張を無効にした時に登録を外せる（`register()` の返す後始末で外す）。

## 4. 段

| 段 | 中身 | 完了の条件 |
| --- | --- | --- |
| T1 | §2.7 の実験を回帰テストにする（Node、`sim-golden.fmg` を 31日 → 366日 → 31日） | 登録口が無いと失敗する（済み、§7） |
| T2 | 登録口を作り、`WorldRuntime` から呼ぶ。B・D の時間進行から届く物を登録する（済み、§7） | T1 のテストが通る。`npm run test:sim-golden -- --env all`、`reloadReproducibility.node.test.ts` が通る |
| T3 | 描画の部品のキャッシュを各層の `erase` で捨てる（U4 の 1.） | 開発サーバーで、作り直しと読み込みの後の `#map` の SVG が前のコードと同じ（済み、§8） |
| T4 | 時間進行から届かない 281 を1つずつ見て、D を登録する。ダイアログを開いたまま差し替えた時と、`addEventListener` の外し忘れ（U4 の 3.）を点検する | 点検の結果を本書に書く（済み、§9） |
| T5 | three.js の `dispose()` の点検（U4 の 4.） | 点検の結果を本書に書く（済み、§10） |
| T6 | ヒープを測り直す（[u4-world-heap-20261205.md](../analytics/u4-world-heap-20261205.md) の条件） | 計画書 §8 の 4. の目安以内（済み、§11） |

## 5. 確かめ方

- 別の世界をはさんだ一致（T1 のテスト）。
- 別々のプロセスでの継続の一致（§2.6 の手順。`npm run sim` を2回）。登録口で C を捨てていないことを確かめる。
- `npm run test:sim-golden -- --env all` がゴールデンと一致すること。
- `npm run lint:sim-boundary` の時間進行から届くモジュールが、登録口と経済の後始末の2つ（`src/runtime/worldTeardown.ts`・`src/extensions/economy/worldTeardown.ts`）だけ増えること。

## 6. 決めたこと（2026-12-05）

- **D1 拡張からの登録**: `SimulationExtensionAPI` に `onWorldTeardown(id, teardown)` を足す。拡張を無効にした時は、`register()` の返す後始末で外す。
- **D2 B の直し方**: 登録口で捨てる（§3.2 の (a)）。
- **D3 拡張の今の個別の後始末**: 登録口へ移す。
- **D4 A の大きなキャッシュ**: 暦・気候の `WeakMap<WorldContext>` を登録口で捨てる。
- **D5 進め方**: 原因を見つける前に T2 へ進み、T1 が通るかを見る。

## 7. T1・T2 の結果（2026-12-05）

### 7.1 入れた物

- 登録口 [src/runtime/worldTeardown.ts](../../src/runtime/worldTeardown.ts)（`registerWorldTeardown`・`runWorldTeardown`・`listWorldTeardowns`）。何も import しない。
- 呼ぶ所（[worldRuntime.ts](../../src/runtime/worldRuntime.ts)）: `world.generate` は巻き戻し用のスナップショットを取った後・生成の段の前、`world.replace` は `replaceDocument()` の検証の後・`applyDocument()` の前。
- 拡張の公開口: `SimulationExtensionAPI.onWorldTeardown(id, teardown)`（[extension-api.ts](../../src/types/extension-api.ts)、実体は [host.ts](../../src/simulation/host.ts)）。
- 登録した物:

| 登録の id | 中身 | 類 |
| --- | --- | --- |
| `cellClimateGeography`・`cellWindClimate`・`cellPrecipitationClimate`・`cellClimateNormals`・`seasonalClimate` | 世界をキーにした気候の `WeakMap` を作り直す | A（D4） |
| `battleLock` | 攻撃の動きの間の連隊の印 | D |
| `initialLandUse` | 最初の土地利用を待つ印 | B |
| `dungeonEcology`・`undergroundEcology` | 年に一度の判定を済ませた年 | D |
| `characters.playerFocus` | 操作する人物（`playerCharacterStore`）と、その旅の途中の日数 | D（§7.2） |
| `economy`（[economy/worldTeardown.ts](../../src/extensions/economy/worldTeardown.ts)） | 収穫の重み、市場の買い手の倍率（`footwearDemand.ts`、§7.2）、港の倉庫・海路の港・港の季節、市場どうしの経路（`Markets.clearTradeRouteCache()`）、経路探索（`TradeAnimation.clearRouteCache()`、§7.2）、作物の気候の読み手、家畜の体格の方針、小売の在庫の印と索引、税の積み立て、公共事業の決済、国の財政の報告と国庫の配分（`fmg:world-loaded` から移した）、`registerContextFallbackReset()` の代わりの値 | B・D・F |

どの後始末も、モジュールを新しいページの時の状態へ戻すだけで、保存する slice には触らない。そのため、同じページで続けて読んだ世界は、新しいページで読んだ世界と同じに進む。

### 7.2 T2 で分かったこと

§2.7 の不一致の原因は、§2.4 の表に無かった次の3つだった。どれも、モジュールの一番外の `let`・`const` ではなく、クラスの1つだけのインスタンスの欄か、zustand のストアにあるので、§2.2 の数え方では数えていなかった。

- **経路探索のキャッシュ**（[trade-animation.ts](../../src/extensions/economy/generators/trade-animation.ts) の `TradeAnimation.routePathCache`）: 出発と到着のセルと移動の設定だけをキーにしている。1回目に道が舗装された後の経路（舗装の割合 `pavedShare`）が、2回目の 1064年1月の決済で使われ、隊商の速さと日数が変わった。
- **市場の買い手の倍率**（`footwearDemand.ts` の `peopleFactor`）: キーが年・月・市場の数だけ。
- **操作する人物**（`playerCharacterStore`）: 1回目に選んだ人物の id が残り、2回目は人物を選び直す乱数を引かなかった（`nobility.finalize` の乱数の流れの終わりが変わる）。

`Markets` の `tradeRouteCache` も、キーに道の舗装を含まないので登録した。

### 7.3 後で扱うこと（今回は直していない）

- **同じ世界の中での古さ**: `routePathCache` と `tradeRouteCache` は、同じ世界で道が舗装されても作り直さない（`clearRouteCache()` は経路網の変更と設定の変更の時だけ）。新しいプロセスで読み直すと作り直すので、保存と読み込みをはさむと、はさまない時と結果が変わりうる。§2.6 の 47日と 115日 + 85日では一致したが、舗装が進む長い期間は確かめていない。直すとゴールデンが変わる。
- **保存されない旅**: 操作する人物の旅の途中の日数（`pendingTravel`）は保存されないので、保存と読み込みをはさむと旅が消える（C）。後始末では新しいページと同じに消すだけにした。
- **数えていない状態**: クラスのインスタンスの欄と zustand のストアは、T4 で数え方を足して点検する。
- 診断のための最後の結果（`lastFoodFlows` など、§2.5）は、スクリプトとテストしか読まないので登録していない。

### 7.4 確かめたこと

- 回帰テスト [worldTeardown.node.test.ts](../../src/simulation/worldTeardown.node.test.ts): `sim-golden.fmg` を 31日 → 366日 → 31日と続けて読み、1回目と3回目が一致する。`WorldRuntime` から呼ぶ所を外すと `simulation.extensions.economy` が合わずに失敗する。
- §2.7 の実験の全部（日付を書き換えた世界、400日進めた世界から読み直して 400日、同じ世界を 366日ずつ2回）が一致した。
- `npm run test:sim-golden -- --env all`: ブラウザと Node の両方で 0・30・365日がゴールデンと一致した。ブラウザと Node の 0日・30日の `simulation.extensions.economy` の違いは前と同じ。
- `reloadReproducibility.node.test.ts` と、変えたモジュールのテスト（気候4つ、季節の気候、地下の生態2つ、土地利用、港の季節、作物の気候、小売の在庫、港の倉庫、`worldRuntime.test.ts`）が通った。
- `tsc --noEmit`・biome・`scripts/lint-architecture.ts`・`npm run lint:sim-boundary` が通った（時間進行から届くモジュールは 932 → 934）。

## 8. T3 の結果（2026-12-05）

### 8.1 点検した描画の部品のキャッシュ

`src/renderers` の一番外の `let`・`Map`・`Set`・`WeakMap` と、クラスの欄を読んだ。

| 場所 | 中身 | 確かめ方 | 扱い |
| --- | --- | --- | --- |
| [draw-heightmap.ts](../../src/renderers/draw-heightmap.ts) `labeledContourCache`・`interpolatedContourGeometryCache`・`cachedMapId` | 等高線の形とラベルの候補（最大 8 と 4） | 地図の id と高さのハッシュ | A。Height の層の `erase` で捨てる（`discardHeightmapContourCaches()`） |
| [ocean-layers.ts](../../src/renderers/ocean-layers.ts) `cachedOceanPaths` | 海の深さの線。WebGL の海の絵と `.map` の保存が読む | 無い（次の `OceanLayers()` で書き換える） | 海の層の `erase` で空にする（`clearOceanLayerCache()`）。海の線の `<canvas>` は共通のセレクタが消すので、それに合わせる |
| [emblemIconCache.ts](../../src/renderers/webgl/emblemIconCache.ts) `iconUrlCache` | WebGL の紋章の画像 | id と紋章の中身 | A。世界ごとに増え続けるので、Emblems の層の `erase` で捨てる（`clearEmblemIconCache()`） |
| [buildDeckLayers.ts](../../src/renderers/webgl/buildDeckLayers.ts) `deckLayerDataCache`・`landTopologyCache`・`oceanDepthCanvasCache` | deck.gl の層の中身、陸の形、海の深さの絵 | 地図の id と話題ごとの版数（差し替えで全部の版数が進む） | A。層をまたいで使うので、`eraseMapLayers()` の横で捨てる（`DeckGlRenderer.discardWorldData()`）。`clearDeckLayerDataCache()` は海の深さの絵も捨てるようにした |
| `erosion-bake.ts` `cached`、`draw-satellite-texture.ts` の `renderTarget`・`flowTexture`、`three-d-renderer.ts` の欄 | 3D の表示 | 中身のハッシュなど | T5（three.js の `dispose()`）で扱う |
| `burgIconRasterCache.ts`・`emojiIconCache.ts`・`externalIconFailureCache.ts`・`emblem-renderer.ts` の `rawChargeCache`・`localTerrainSampler.ts` の `tuning`・`extensionWebglLayerRegistry.ts` | 静的な記号・絵文字・紋章の部品の画像、URL の設定、登録表 | — | E。登録しない |
| `draw-provinces.ts` の `provinceHighlightAnimations` | 要素をキーにした `WeakMap` | 要素が消えれば捨てられる | E。登録しない |
| `deckRenderer.ts` の `lastHoverPickId`・`activeDrag` など | 指している物・引きずっている物 | — | 画面の操作の状態。T4 で見る |
| 経済の [draw-trade-animation.ts](../../src/extensions/economy/renderers/draw-trade-animation.ts) `highlightedPoints` | 隊商の経路の強調 | — | ダイアログの状態（D）。WebGL では差し替えの後も前の世界の線を描きうる。T4 で見る |

### 8.2 入れた物

- 一覧（[renderers/layers.ts](../../src/renderers/layers.ts)）の `erase`: 海（`ocean`）に足し、Height（`terrs`）と Emblems に、`clear()` の後でキャッシュを捨てる処理を足した。トグルで消す時の `clear()` は変えていないので、層を消して点け直す時はキャッシュを使い続ける。
- deck.gl のキャッシュは一覧からは捨てない。`buildDeckLayers.ts` が読み込みの時に一覧（`WEBGL_MAP_LAYER_TOGGLE_IDS`）を読むので、一覧から import すると読み込みの順で壊れうる。代わりに `DeckGlRenderer.discardWorldData()` を足し、`eraseMapLayers()` を呼ぶ2か所（[main.ts](../../src/main.ts) の `undraw()` と [io/load.ts](../../src/io/load.ts) の `.fmg` の読み込み）から呼ぶ。`io` から `renderers` への import は `scripts/layer-allowlist.json` で減らすだけの決まりなので、新しいファイルは作らず、既に import している `deckRenderer.ts` に置いた。

### 8.3 確かめたこと

- 開発サーバーで、前のコードと後のコードの `#map` の SVG（`outerHTML`）を比べた。手順は layer-registry.md §8.6 と同じ（種 777 の地図で Ice と Relief を消して種 424242 へ作り直す → `sim-golden.fmg` を読む → Ice と Relief を点ける）。3つの時点のどれも**文字単位で同じ**だった（前のコードで2回回して、回すごとの揺れが無いことも確かめた）。ページのエラーは無かった。
- 同じ開発サーバーで、作り直しの後に `eraseMapLayers()` などを呼ぶと、アプリのモジュールの `cachedOceanPaths` が 1 → 0 になることを確かめた。deck.gl のキャッシュは、ヘッドレスのブラウザで WebGL を使えないので、ブラウザでは確かめていない。
- [layers.test.ts](../../src/renderers/layers.test.ts)・[svgSnapshot.test.ts](../../src/services/svgSnapshot.test.ts)・`src/renderers/webgl` のテスト（12 ファイル、97 件）が通った。
- `tsc --noEmit`・biome・`scripts/lint-architecture.ts`・`npm run lint:sim-boundary`（時間進行から届くモジュールは 934 のまま）が通った。描画だけの変更なので、ゴールデンは回していない。

## 9. T4 の結果（2026-12-05）

### 9.1 時間進行から届かないモジュールの変数

§2.2 と同じ数え方（esbuild で `src/app.ts` から束ねた 2,299 ファイル、`lint:sim-boundary -- --list` の 934 モジュールを除く）で **280**（§2.2 の 281 との差は、束ねたファイルの数の差と思われる）。全部の宣言を読み、類の疑いがある物は使う所まで読んだ。

| 場所 | 数 | 類 | 中身 |
| --- | ---: | --- | --- |
| `controllers` | 99 | D・E・F | 選んでいる物の id（`_currentBurgId`・`selectedRiverId`・`selectedLakeId`・`selectedCoastlineFeatureId`・`selectedProvinceIdForManual`・`_rcRoute` など）、層を強制的に点けた印（`cellsWasForced` など）は D。どれもエディターを開く時に入れ直し、閉じる時に戻す。`let worldContext`・`let appServices`（23）は同じ物を指す束縛で E。ドラッグの途中の値・`requestAnimationFrame` の番号・層の切り替えの途中の状態は F。`heightmap-selection.ts` の `cachedGraph` は種と大きさで確かめる A |
| `city-editor` | 53 | A・E・F | 文書（`CityDocument`）や中身の文字列をキーにしたキャッシュ（A）、3D の部品（E）、検証の数え上げ（F）。FMG の世界には触らない |
| `renderers` | 31 | A・E・F | §8.1 で扱った。`deckRenderer.ts` の `activeDrag`・`lastHoverPickId` は操作の途中の状態（F）。経済の `highlightedPoints` は §9.2 |
| `buildings`・`city3d` | 24 | E | 3D のモデルの定義と寸法のキャッシュ |
| `extensions` | 34 | D・E | 購読の解除の関数・イベントの受け手（E）。経済の画面の `activeMarketId`・`activeBurgId`・`activeCaravan`・`marketsWorking`（D、ダイアログを開く時と閉じる時に入れ直す）。`goodsDisplaySelection.ts` は §2.5 |
| `runtime`・`io`・`store`・`services`・`ui`・`main.ts` など | 39 | D・E・F | 表示の位置（`main.ts` の `scale`・`viewX`）、IndexedDB の接続、登録表、計数器（E）。地図の準備の仕事（`mapReadyTaskCoordinator.ts`）は読み込みの初めに `cancelMapReadyTasks()` で止める（F）。`main.ts` の `pendingInitialLandUse` は D（§9.3） |

分かったこと: D の物はモジュールの後始末ではなく、**ダイアログを閉じる時**に戻している。そのため、差し替えの時に全部のダイアログが閉じれば足り、閉じなければ前の世界の id が残る。点検の中心はダイアログ（§9.2）になった。

### 9.2 ダイアログを開いたまま差し替えた時

差し替えの前にダイアログを閉じる所は、生成（`regenerateMap()` の `closeDialogs("#worldConfigurator, #options3d")`）、`.map` の読み込み（`parseLoadedData()`）、Load ダイアログとドラッグ＆ドロップからの読み込みにあった。次の2つの穴があった。

1. **`.fmg` の読み込みが閉じない。** `loadChunkedWorldArchive()` は閉じていなかったので、F9（`quickLoad()`）、URL からの読み込み（`loadMapFromURL()`）、シミュレーションのチャンネルの最初の接続では、開いていたエディターが新しい世界に残った。
2. **閉じる命令が届かないダイアログ。** `closeAllDialogs()` はダイアログの store（`dialogStore`）に載った物だけを閉じ、`openDialog(id, { onClose })` で渡した後始末だけを呼ぶ。次のダイアログは store に載らない（自分の store の `isOpen` で開く）か、後始末が React の `onClose` にだけあり、生成でも閉じなかった。

| ダイアログ | 残っていた物 | 起きうること |
| --- | --- | --- |
| Marker Editor | 選んでいたマーカーの id、選択（`elSelected`）、ドラッグ | Remove が新しい世界の同じ番号のマーカーを消す |
| Ice Editor | 氷の id、ドラッグ | 新しい世界の同じ番号の氷を動かす・消す |
| Routes Editor（経路の編集・作成） | 経路、制御点、強制的に点けた Cells の層 | 前の世界の経路の点を新しい世界の経路へ書く |
| State・Province の名前の編集、合併、Diplomacy の関係の設定、経路の結合（Route Join） | 国・州・経路の id | Apply が新しい世界の同じ番号の物を書き換える |
| Goods の Stock・Producers（経済） | 前の世界の市場・町の一覧 | 前の世界の一覧を見せ、その座標へ移る |
| Trade Details（経済） | 隊商（`activeCaravan`）と経路の強調（`highlightedPoints`） | 前の世界の経路の線が残る（WebGL では描き直しても残る） |
| Battle Screen | 戦いの名前を変えると、開く時に渡した後始末（`cancelResults()`）が消えていた | 閉じても戦いが取り消されない |

開発サーバーで確かめた（Playwright、種 777 の地図、SVG 描画）: 前のコードでは、Marker Editor でマーカー 1（`volcanoes`）を開いて種 424242 へ作り直すと、エディターが開いたまま 1 を指し、新しい世界のマーカー 1 は `hot-springs` だった。`sim-golden.fmg` を `#mapToLoad` から読み込むと、Marker Editor と Burg Editor（町 1 `Mitford`、新しい世界の町 1 は `Onach`）が両方とも開いたままだった。

### 9.3 入れた物

- `.fmg` の読み込み（[io/load.ts](../../src/io/load.ts) `loadChunkedWorldArchive()`）: 検証の後・`world.replace` の前に、`.map` と同じ後始末（`leaveEditorsBeforeWorldReplace()`: 全部のダイアログを閉じ、編集の状態 `customization` を 0 にし、高さの編集と編集の終わりのボタンを抜ける）を行う。壊れた `.fmg` では何も閉じない。シミュレーションのチャンネルが**同じチャンネルの新しい版**を読み込む時だけ、ダイアログを保つ（`uploadMap(blob, undefined, { keepDialogs })`、[simulation-channel-server.md](simulation-channel-server.md) §6.1 の「開いているダイアログ・選択・表示位置は保つ」）。最初の接続は別の世界への差し替えなので閉じる。
- 自分の store で開くダイアログを `dialogStore` に載せる:
  - Marker Editor・Ice Editor・Routes Editor（経路の編集と作成）は、開く関数で `openDialog(id, { onClose })` を呼ぶ。閉じる関数は2度目の呼び出しで何もしない。経路の id は `routesEditorRoute`・`routesEditorCreator`（`routeEditor`・`routeCreator` は使われていない古いダイアログ `RouteEditorDialog`・`RouteCreatorDialog` の id）。
  - 名前の編集・合併・関係の設定・経路の結合・Goods の Stock と Producers は、新しいフック [useDialogStoreEntry.ts](../../src/ui/dialogs/useDialogStoreEntry.ts)（`useDialogStoreEntry(id, isOpen, close)`、拡張には `@/extensions/hostUi` から出す）で、開いている間だけ載せる。War Details・Relations history が前から行っていたことと同じ。
- Trade Details: 後始末（`closeTradeDetails()`）を `openDialog` の `onClose` へ移した。
- Battle Screen: 開き直す所（名前・種類の変更）でも後始末を渡す（`Battle.openScreen()`）。
- `main.ts` の `pendingInitialLandUse` をやめ、`isInitialLandUsePending(worldContext)`（§7.1 の `initialLandUse` の後始末で消える）を見る。生成の後の地図の準備が終わる前に別の地図を読み込むと、読み込んだ世界の準備の終わりで最初の土地利用の見積もりを走らせていた（`pack.landUse` があれば何も書かないので、害は小さかった）。

### 9.4 `addEventListener` の外し忘れ

開発サーバーで、`window`・`document`・`EventTarget` の物への `addEventListener` と `removeEventListener` を数え（ページの初めに差し込んだスクリプトで、呼んだ場所ごと）、次の前後で比べた。

| 手順 | 前 | 後 |
| --- | ---: | ---: |
| 作り直しの後 → さらに2回作り直す | 487 | 487 |
| `sim-golden.fmg` の読み込みの後 → さらに2回読み込む | 498 | 498（確かめのスクリプト自身の `once` の受け手 2 を除く） |

差し替えのたびに増える受け手は無かった。要素への受け手（d3 の `.on()`）は、要素と一緒に捨てられるので数えていない。

### 9.5 クラスの欄とストア（§7.3 の残り）

- 時間進行から届くモジュールのクラスの欄と、オブジェクトの欄の `new Map/Set/WeakMap`（130 行）を読んだ。§7.2 の3つのほかは、処理の初めに作り直す物（`production-generator.ts` の `householdContainerLots`、`transportAssetOrders.ts` の `plannedWorkByBurg`、`markets-generator.ts` の `woolDealerRoom`）、生成の途中だけのインスタンスの欄（`bankRouteGraph.ts`・`harbourLanes.ts`・`routes-generator.ts`・`burgs-generator.ts`）、値で確かめる物（`coastalRouteApproach.ts` は `coastalRouteGeometryKey()`、`worldRiverGeometry.ts`・`physicalWaterIndex.ts` は署名）だった。新しい B・D は無かった。
- zustand のストアは、ダイアログの状態（§9.2）のほかは、表示の設定と、ダイアログを開く時や `fmg:refresh-editors` で入れ直す一覧だった。

### 9.6 後で扱うこと（今回は直していない）

- **チャンネルの新しい版の読み込み**: ダイアログを保つので、物の同一性で覚えている画面（Trade Details の `activeCaravan`）は、前の版の物を指したまま、時間が進んでも更新されなくなる。同じ世界なので id は合っている。
- **後始末の置き場所が2つある**: ダイアログの後始末は `openDialog` の `onClose` と React の `onClose` のどちらにも書ける。後者だけに書くと、全部を閉じる時に呼ばれない。今回見つけた物は直したが、作りとして防いではいない。

### 9.7 確かめたこと

- 開発サーバー（Playwright）: 変えた後は、Marker Editor を開いて作り直すとエディターが閉じた。`.fmg` を読み込むと Marker Editor と Burg Editor が閉じた。Marker Editor は自分の閉じるボタンで閉じ、開き直せた。ページのエラーは無かった。
- 変えたモジュールに関わるテスト（`battle-screen.test.ts`、経済の `markets-overview`・`marketTradeOpportunities`・`goodsEditorRegeneration`、`mapMarkerApi.test.ts`、`dialogState.test.ts`、`Dialog.test.tsx` など 9 ファイル、48 件）が通った。
- `tsc --noEmit`・biome・`scripts/lint-architecture.ts`・`npm run lint:sim-boundary`（時間進行から届くモジュールは 934 のまま）が通った。時間進行のモジュールを変えていないので、ゴールデンは回していない。

## 10. T5 の結果（2026-12-06）

### 10.1 点検した範囲

FMG のページ（`src/app.ts`）から届くファイルのうち three.js を import する物は 204（esbuild で束ねた 2,331 ファイルとの重なり）。多くは町の 3D モデル（`buildings`・`city3d`）で、Burg Editor の町の下絵（`BurgCityPreview`）が SVG に投影するためだけに使う。描画器（`WebGLRenderer`・`WebGPURenderer`）に渡らない geometry・material・texture は GPU の物を持たず、参照が切れれば GC が捨てるので、`dispose()` は要らない。

FMG のページで描画器を作るのは 3D 表示（[three-d-renderer.ts](../../src/renderers/three-d-renderer.ts) の `ThreeDRenderer`、`viewMesh`・`viewGlobe`・高さの編集の 3D の下見）の1つだけで、それが使う [erosion-bake.ts](../../src/renderers/erosion-bake.ts)・[draw-satellite-texture.ts](../../src/renderers/draw-satellite-texture.ts)・[terrainTiles/terrainTileLayer.ts](../../src/renderers/terrainTiles/terrainTileLayer.ts) と合わせて、作る所と捨てる所を全部突き合わせた。

- **3D を出る時（`stop()`）**: three.js 0.187 の `Renderer.dispose()` は、描画器が覚えている geometry・属性・texture・pipeline を全部捨てる。`stop()` はそれを呼んで、場面・カメラなどの参照も切るので、3D を出れば前の世界の物は残らない（下の漏れも 3D を出るまでの物）。
- **3D を開いたままの作り直し**: 生成（`regenerateMap()`）は 3D を開いたまま `ThreeDRenderer.redraw()` で建て直す。建て直しでは、地形の texture・material・geometry、町の記号・経路・ラベル（ラベルは WebGPU が使い終わるのを 750 ms 待ってから）、作戦の窓（`campaignGroup`）、地形タイル、浸食と衛星の texture を、前の物を捨ててから作る。
- 世界の値を覚えている欄（T3 で T5 に回した物）:

| 欄 | 確かめ方 | 類 |
| --- | --- | --- |
| `erosion-bake.ts` の `cached` | 種・大きさ・高さ・川の中身のハッシュ（`makeKey()`） | A。3D を出る時に捨てる |
| `draw-satellite-texture.ts` の `renderTarget`・`flowTexture` | 無い（作るたびに前の物を捨てる） | 地形の建て直しで作り直す。3D を出る時に捨てる |
| `gridToPackCellMap` | 無い（地形を作るたびに作り直す） | F |
| `localTerrainSamplers` | 種・地域・大きさ | A。別の種で作る時に捨てる。3D を出ても残る（日本の地域の地図だけ） |
| `tileStateColorCache` | 大きさ・セルの数・国の色 | 同じ大きさで国の境が変わっても作り直さない（日本のタイルの `tiles.mapColors` だけ）。直していない |
| `campaignFocus` | — | 地図のメニューで選んだ点とセルの番号。3D を出ても残し、Layers の `viewMesh` で入る時に消す。3D を開いたまま差し替えると、前の世界のセルの番号を強調する。直していない |

### 10.2 見つかったこと

1. **`.fmg` と `.map` の読み込みは 3D を建て直さない。** 読み込みは 3D の表示を閉じず（`leaveEditorsBeforeWorldReplace()` は 3D の設定のダイアログを閉じるだけ）、生成と違って `redraw()` も呼ばない。開発サーバーで、種 777 の地図を `viewMesh` で開いたまま `sim-golden.fmg` を読み込むと、前の世界の高さと大きさ（1280×800）の地形に、新しい世界（1280×720）の画像が貼られた。層の切り替えが画像だけを作り直すため。
2. **「Smooth geometry」（`subdivide`）の geometry を捨てていなかった。** `LoopSubdivision.modify()` は写しを返し、描くのはその写しだが、建て直しは元の `this.geometry`（描画器に渡っていない）だけを捨てていた。開発サーバーで、`subdivide` を点けて同じ種を3回作り直すと、描画器の GPU のメモリ（`info.memory.total`）が 66.1 → 79.0 → 91.9 → 104.9 MB と 1回 12.9 MB ずつ増えた。
3. **小さな漏れ**:
   - 「Show sky and extend water」（`extendedWater`）を消して点け直すたびに、海の面の geometry と material を作り、前の物を捨てていなかった。
   - 浸食の焼き付けを保ったまま建て直す時（`preserveTerrainOverlays`）に、新しい建て直しが割り込むと、画面に出ていた material を捨てていなかった。
   - 浸食の焼き付け（`ErosionBake.bake()`）が失敗すると、入力の texture 3つと描画先（`RenderTarget`）・material・geometry を捨てず、描画先も元に戻していなかった。
4. **問題が無かった物**: 地球儀の星空の texture（`scene.background`）は `stop()` で個別には捨てないが、描画器を捨てる時に捨てられる。`terrainTileLayer.ts` は使わなくなったタイルの geometry を時間で捨て、`dispose()` で全部を捨てる。

### 10.3 入れた物

- 読み込みの後の 3D の建て直し（[viewMode.ts](../../src/controllers/viewMode.ts)）: `fmg:world-loaded` で、3D が開いていれば `ThreeDRenderer.redraw()` を呼ぶ。生成と同じく 3D は開いたままにする。`io/load.ts` から 3D を import すると層の決まり（`scripts/layer-allowlist.json`、減らすだけ）に反するので、知らせで受ける。シミュレーションのチャンネルが同じ世界の新しい版を読む時（ダイアログを保つ時）も建て直す。
- `removeTerrainMesh()`（[three-d-renderer.ts](../../src/renderers/three-d-renderer.ts)）: 地形の mesh を場面から外す時に、mesh だけが持つ物（細分した geometry の写し、割り込まれた建て直しが残した material）を捨てる。地形の建て直し（`createMesh()`）と作戦の窓への切り替え（`createCampaignMesh()`）で使う。
- `extendWater()` は前の海の面を外して捨ててから作る。
- `erosion-bake.ts`: 描画先・material・geometry と入力の texture を `finally` で捨て、描画先を戻す。

### 10.4 後で扱うこと（今回は直していない）

- **3D を開いたまま差し替えた時の作戦の窓**: `campaignFocus` のセルの番号は前の世界の物のまま残る（生成も読み込みも同じ）。カメラの位置も前の世界の物のまま。
- **衛星の texture の作り直し**: `generateSatelliteTexture()` は、作り始めに前の描画先を捨てる。新しい物ができるまでの描画では、material が捨てた texture を指す。
- CE（`cityView.ts` の `mountCity3d()`、`vector/view3d.ts` の `mountVector3d()`）と MV は別のページで、FMG の世界の差し替えには関わらない。どちらも閉じる時に部品ごとの `dispose()` と描画器の `dispose()` を呼ぶことだけを確かめ、部品の1つずつは点検していない。

### 10.5 確かめたこと

- 開発サーバー（Playwright の Chromium、ヘッドレスで WebGPU を使えた。種 777）:
  - `viewMesh` を開いたまま `sim-golden.fmg` を読み込むと、直した後は、3D を出て入り直した時と同じ新しい世界の地形になった。
  - `subdivide` を点けて同じ種を3回作り直すと、直した後は GPU のメモリが 66.1 → 66.1 → 66.2 → 66.2 MB で増えなかった（直す前は上の 2.）。ページのエラーは無かった。
- `threeDRenderer.test.ts`・`draw-satellite-texture.test.ts`・`campaignFocus.test.ts`（3 ファイル、14 件）が通った。
- `tsc --noEmit`・biome・`scripts/lint-architecture.ts` が通った。描画だけの変更なので、ゴールデンは回していない。

## 11. T6 の結果（2026-12-06）

記録: [u4-world-heap-20261206.md](../analytics/u4-world-heap-20261206.md)。前回の計測と同じ条件で、作り直しと読み込みの5つを測った。

- **T5 までのコード（`a8a0dc447`）では、読み込み・拡張4つが外れた。** 2回目の読み込みで 450 → 480 MB と1度だけ増え（傾き 2.08 MB/回、run 10 は 483.5 MB で前回の 457.7 MB の 2% 増しを超えた）、その後は増えなかった。スナップショットを比べると、作物の暦のキャッシュ（[seasonalCropClimate.ts](../../src/extensions/economy/generators/seasonalCropClimate.ts) の `caches`、作物の型ごとに 4096 件まで）が 約 30 MB 増えていた。値で確かめる A の物で、別の世界の値は返さないが、差し替えで捨てないので上限まで埋まった。
- **直したこと**: `clearAgriculturalClimateReaders()`（§7.1 の `economy` の後始末から呼ぶ）で `caches` も捨てる（§6 の D4 と同じ扱い）。
- **直した後は5つとも目安以内**: 傾きは 0.32〜0.66 MB/回、5万点は 0.62（1万点の 0.42 + 0.5 以内）、DOM ノードは run 1 と run 10 で同じ（読み込みの −3 は前回と同じ）、リスナーの差は 12 まで、run 10 は前回の値の 2% 以内。
- 読み込みの後の +77〜81 MB は変わらない（75.6・79.4 MB）。目安に含めないと決めた物で、減らすなら土地利用の区画（`landUse.cells[].patches`）と、読み込みの後の準備で作り直す暦・気候のキャッシュを見る（前回の記録の分かったことの 3.）。
- 確かめたこと: `seasonalCropClimate.test.ts`・`worldTeardown.node.test.ts`（8 件）、`npm run test:sim-golden -- --env node`（0・30・365日が一致）、`tsc --noEmit`・biome・`npm run lint:sim-boundary`（934 のまま）。ブラウザのゴールデンは回していない。
