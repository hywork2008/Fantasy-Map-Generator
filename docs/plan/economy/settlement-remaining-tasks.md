# 決済パイプラインのブランチ: 残る課題のタスクリスト

- 作成日: 2026-12-03
- 対象: ブランチ `feature/economy-settlement-2`、`90d20de43` の時点
- 元の計画: [advance-time-economy-pipeline.md](advance-time-economy-pipeline.md)（以下「計画書」）。Phase 0〜6 と §9 の月合わせは完了している。
- この文書は、別のセッションが前の会話を読まずに続けられるように書いた。「分かっていること」は測った値かコードで確かめた事実、「見込み」は確かめていない推測。

## 0. 進め方

- 1 項目ずつ直して止まる。**コミットはユーザーが行う**。報告の終わりに、コミット文の案、対象のファイル、確かめていないこと、次の作業を書く。ユーザーが「次へ」と言ったら次へ進む。
- 会話と設計書は日本語、ソースコードの中は英語（`src/i18n` を除く）。
- 提案の前に [settled-questions.md](../settled-questions.md) と過去の計測を探す。
- 数値が変わる直しは、直す前にユーザーへ知らせ、前後と対照（`FMG_NUDGE=±30`）を比べる。
- **今の地図で起きないことは、起きる地図を作って確かめる**（2026-12-03、ユーザーの方針）。「この地図には無いので確かめていない」で終わらせない。生成の設定で条件をそろえる。
- **確かめるための地図は小さくする**（同上）。陸地が広く人口の多い地図で処理が重くなる時は、Map scope で小さな地図を選ぶ。合うものが無ければ Map scope を新設する。作り方は §6。
- 計測の間は `src` を編集しない。一時のテストやスクリプトは終わったら消す。

**検査**

```sh
NODE_OPTIONS=--max-old-space-size=1536 npx vitest run src/extensions/economy   # 2,799 件通過、1 件スキップ（90d20de43 と同じコード）
NODE_OPTIONS=--max-old-space-size=1536 npx vitest run src/simulation/settlementReport.node.test.ts
npx tsc --noEmit            # メモリの上限を付けない（1536 では落ちる）
npx biome check --write <files>
npm run -s lint:money-writes && npm run -s lint:architecture && npm run -s lint:sim-boundary
```

**ブラウザでの確認**: [check.mts](../../analytics/settlement-browser-check-20261203/check.mts)（約 1 分、リポジトリの根で動かす）。地図の準備、再生成、履歴の消去、保存と読み込みの後の決済報告を出す。`90d20de43` では、報告のお金の残差はすべてほぼ 0、宣言外の動きは 0 件。

```sh
npx tsx docs/analytics/settlement-browser-check-20261203/check.mts <出力先のフォルダ>
```

**進める順（おすすめ）**: T1〜T6・T11・T14〜T18・T25 は済み。次は T26（T16 で見つけた）。数値が変わるので、進める前にユーザーが決める。

マージの前にどこまで済ませるかは、ユーザーの判断。T13〜T18・T25・T26 は後続タスク（候補）、T7・T8 は次の校正フェーズ、T10 は別の作業にできる。

## 1. 市場の再生成

`regenerate` の `markets` と、市場一覧ダイアログの「市場を再生成」は、[marketRegeneration.ts](../../../src/extensions/economy/generators/marketRegeneration.ts) の `regenerateMarketNetwork()` を通る。`economy` は `replaceMarkets()` だけを使う。2026-12-04 から、`regenerateMarketNetwork()` は組み替え（`repartitionMarkets()`）で、古い中心を含む市場は番号と記録を残し、無くなる市場は吸収する（[regeneration-balance.md](regeneration-balance.md) §11）。`replaceMarkets()` では今も番号が振り直され、同じ番号が別の町を指す。隊商、輸出倉庫の荷、輸送の予約、海外遠征は `readdressTrade`（[marketDissolution.ts](../../../src/extensions/economy/generators/marketDissolution.ts)）で付け替える。

- [x] **T1 採石場・建設の市場番号が古いまま残る**（2026-12-03 に修正）
    - 直し方: `reanchorBurgWorks()`（[burgWorksMarkets.ts](../../../src/extensions/economy/generators/burgWorksMarkets.ts)）が、採石場・火山の採取・建設の `marketId` を、町の今の市場に書き直す。労働者や在庫は変えない。呼ぶのは、毎月の生産（`quarryAshConstruction` の初め）、市場の統合の後、町の創設の後、`replaceMarkets()` の中。
    - 普段の遊びでも残っていた。`sim-golden` を 28 か月進めると、24 か月目に市場が新設され（5 → 6）、採石場 50 のうち 1、建設 91 のうち 1 が古い番号のままだった。修正後は 0。市場の中身は 23 か月目まで修正の前後で同じで、24 か月目から変わる。
    - 続けて市場を再生成すると、修正前は採石場 46、建設 85 がずれて翌月も同じ、修正後は直後から 0（再生成は乱数を使うので、数は回ごとに変わる）。
    - 火山の採取はこの地図に 0 件で、単体テストだけで確かめた。残りの確認は T15〜T17（§6）。

- [x] **T2 再生成の直後に着いた荷が消える**（2026-12-04 に修正）
    - 直し方: 隊商の到着（[caravans.ts](../../../src/extensions/economy/generators/caravans.ts) の `tick`）で、市場に商品の行が無ければ `getMarketGood` で行を作って足す。値段は商品の `value` から始まる。食料の相乗り（`isFoodCoLoad`）は別の処理で、変えていない。
    - 普段の地図では起きていなかった: `sim-golden` の 28 か月（410 件。市場の新設を含む）、2201 の 13 か月（7,334 件）、2203 の 13 か月（5,480 件）で、行の無い到着は 0 件。`sim-golden` の 28 か月目の市場の中身は、修正の前後で同じ。
    - 再生成の後 30 日は、ほとんどが消えていた（下の表）。31 日目以降は 0 件。修正後の `sim-golden` では、次の決済報告の到着の流れ（`caravan.arrival`）が 0 → 17 行になった。

    | 地図 | 着いた件数 | 消えた件数 | 消えた量（単位） | 価値（`value` で数えて） |
    | --- | ---: | ---: | ---: | ---: |
    | `sim-golden` | 17 | 17 | 13.93 | 300 |
    | 2201 | 308 | 278 | 5,310 | 6,922 |
    | 2203 | 207 | 181 | 1,988 | 4,130 |

- [x] **T4 付け替えていない、市場番号を持つほかの記録**（2026-12-04 に調査と修正）
    - 測り方: `sim-golden` を進めて `markets` を再生成し、直後と 1〜3 か月後に、町や国の今の市場と比べた。この地図に無いもの（鉄道、植民地）と、測っていない記録は、コードを読んで決めた。

    | 記録 | 直す前 | 今 |
    | --- | --- | --- |
    | 金工の注文（町の分） | ずれたまま残る。再生成の後 169 件中 98 件、3 か月後も同じ。普段の遊びでも、市場の新設の後に 2 件残る | 毎月の `MetallurgWork.settleMonthly` と再生成の時に合わせる（`realignOrders`）。どちらも 0 |
    | 植民地の港、鉄道、戦略物資の注文 | ずれたまま残る（読んで判断。注文は終わるまで） | `readdressStandingRecords` で付け替える。市場の統合の時も同じ。両端が 1 つの市場になった鉄道は外す |
    | 造幣所の市場 | 次の決済の 1 か月だけ古い番号の市場から銀を取る（読んで判断） | 再生成の時に選び直す |
    | 商人の支店・噂・値段の記録 | 別の町の記録を使い続ける | 再生成の時に消す。次の月に作り直される |
    | 流れの履歴（12 か月、荷車の数を決める） | 別の町の輸出を数える | 再生成の時に消す。3 か月たまるまでは町の数で決まる |
    | 町の小売・卸の棚、町内の配送 | 直後は 95 行中 76、388 件中 331 がずれ、翌月に 0 | 変えていない（自分で直る） |
    | 軍の補給の市場、金工の注文（国の分） | 次の月に選び直される（読んで判断） | 変えていない |
    | 商人の持ち分、町の手工業の能力、織物の委託、家畜の荷 | 毎月の同期で作り直すか、古い行を読まない（読んで判断。織物の委託と家畜の荷は細かく追っていない） | 変えていない |
    | 商人の船の持ち主 | 画面の表示にだけ使う | 変えていない |
    | **商会** | 同じ番号の新しい市場に引き継がれ、本拠の町・市場は書き直されるので食い違いは無い。ただし、会長や市場の支配人が、別の町の商会へ移って見える | **変えていない**（下） |

    - 商会を直さない理由: お金や商品のずれは見つかっていない。会長と市場の支配人は、人物の名簿の席（`market:<番号>`、[build.ts](../../../src/extensions/characters/roster/build.ts)）でも番号で結ばれているので、商会だけを町で引き継ぐと名簿と食い違う。直すなら名簿と一緒に設計する。
    - 普段の地図への影響: `sim-golden` の市場の中身は 24 か月目まで前と同じで、市場の新設の翌月（25 か月目）から変わる。大きさは測っていない。
    - 残る見込み: 国の金工の注文は、完了済みの記録を合わせない（前から）。補給の市場が変わった後に開き直されると、1 か月だけ古い市場のままになる。
    - （2026-12-04 に段 2 で解決。[regeneration-balance.md](regeneration-balance.md) §11）遠距離交易（`fmg-long-distance-trade`）が `on` の地図で、再生成した新しい市場が、荷に固定した資金（`tradeCapitalLocked`、`tradeCapitalPaid`）と取り置き（`tradeEscrow`）を**引き継がない**（2026-12-04 に地図 2101 で計測。荷の側だけに残る）。直し方は [regeneration-balance.md](regeneration-balance.md) の段 2。新しい地図の既定は `on` なので、普通の地図に関わる。上の計測の `sim-golden` は、このキーが無くオフ。2201・2203（`k2.8-opt2`）は `on`。海外遠征の付け替えも、遠征のある地図で試していない（小さな地図で確かめる、T14）。

- [x] **T9 再生成を繰り返すと市場の現金が増える**（2026-12-04 に「組み替え」で修正。[regeneration-balance.md](regeneration-balance.md) §11）
    - 直した後: `sim-golden` と 2101 で、1 か月ずつ空けた 3 回の再生成のどれでも、お金の総額・商品・債権が直前と直後で同じ。
    - 分かっていること: ブラウザの地図（seed 424242）で、1 か月ずつ空けて 3 回再生成すると、市場 1 の現金が 24,444 → 38,299 → 68,331 → 108,349 と増えた。古い市場の現金は消え、新しい市場の現金は町の金庫の額に割合をかけて作られる（`seedFoodLedgerBootstrap`）。増えた分の内訳は調べていない。
    - 農村の備蓄も 1 年分に作り直される。
    - 決めたこと（ユーザー）: 市場の再生成は、お金・商品・債権・債務を新しい市場へ移す。

- [x] **T13 1 つの商品を直すだけで、経済全体が作り直される**（2026-12-04 に修正。[regeneration-balance.md](regeneration-balance.md) §12）
    - 分かっていること: Goods Editor で商品を追加するか、分布を編集すると、`regenerateEconomyForGood` → `regenerateMarketsAndProduction()` が全市場を作り直す。市場の現金・穀倉と、農村の備蓄 1 年分も作り直される（T9 と同じことが起きる）。
    - やること: 市場を作り直さず、その商品に関わる分（分布、市場の商品の行と値段、生産）だけを更新する形にする。
    - 場所: [goods-editor.ts](../../../src/extensions/economy/controllers/goods-editor.ts)
    - 直し方: 市場の組み替えを呼ばず、その商品の配置だけを作り直す。生産は時間が始まる前だけ作り直し、後は翌月の決済から出る（§7 の 2 の A）。商品の削除で残る在庫は残した（§12.4）。

### 普段の遊びでも起きるもの

2026-12-04 のレビューと口座外資産の確認で見つかった（[regeneration-balance.md](regeneration-balance.md) §9、帰属先の設計は [orphaned-asset-attribution.md](orphaned-asset-attribution.md)）。コードを読んで確かめただけで、まだ計測していない。再生成しなくても、月の中の市場の統合（`Markets.dissolveUnviableMarkets` → `dissolveMarket`）・領域変更・鉱山の移動・護衛や駆除の契約で起きる。T19〜T22 は [regeneration-balance.md](regeneration-balance.md) の段 2 の市場の組み替えも同じ関数を使うので、段 2 の前か一緒に直す。直すと普段の地図の数値が変わる。確かめる地図は T16 と同じ（市場が 2 つ以上あり、1 つが畳まれるもの）。

- [x] **T19 畳まれる市場の農村の家計が、最初の 1 市場に全部移る**（2026-12-04 に修正。`moveFarmHoldings`、[regeneration-balance.md](regeneration-balance.md) §11.1）
    - 分かっていること: `moveRuralPursesWithFarms` → `takeFromFormerMarkets` は、移す額を `wallet * points / (points + 残りの人口)` で決め、移し先ごとに順に引く。畳まれる市場は塗り直しの後の残りの人口が 0 なので、最初の移し先が全額を持っていき、2 つ目以降は 0 になる。お金の総額は変わらない（分け方だけが偏る）。
    - 受け取る市場に家計がまだ無い時は、移すのを翌月に延ばす（`pendingFarmMoves`、保存しない）。統合では受け取る側は既存の市場なので、この分かれ道は通らない見込み。
    - やること: 塗り直す前の市場ごとの農村の人口と家計の額を先に固定して、移った人口の割合で一度に分ける。
    - 場所: [householdWealth.ts](../../../src/extensions/economy/generators/householdWealth.ts)

- [x] **T20 市場の統合で、穀倉の中の記録・返す容器・家畜の来歴が引き継がれない**（2026-12-04 に修正。`absorbMarketHoldings`、`readdressMarketHoldings`。決済報告で消えた分が出るかは、統合の起きる地図で見ていない）
    - 分かっていること: `absorbMarketHoldings` は、吸収する側に `foodLedger` がある時、穀物を `transferStapleCropShare` で移すが、次を移さない。
        - 委託穀物（`FoodLedger.consignedGrain`。ほかの市場の商人が持つ穀物で、市場の番号で指す）。ほかの市場の `consignedGrain` のキーも付け替えず、同じ市場になった分も相殺しない。
        - 教区の十分の一税の穀物（`parishGrainStore`）、教区の施し金（`parishAlms`、`parishAlmsPending`）、領主の取り分の累計（`lordsDuesAccrual`）。
        - 返す容器の台帳（`Market.returnableContainerLedger`。市場の棚の外で、貸し出し中・運搬中の樽などを数える）。
        - 家畜の来歴ロットと枝肉（`slice.livestockLots`、`slaughter.portions`。物理在庫ではないが、`marketId` と `locationId: "market:<番号>"` を付け替えないと個別屠畜の来歴検査で落ちる）。
    - 移らなかった分は、畳まれた市場と一緒に消える。委託穀物の代金と、樽の数に影響する見込み（T7 の樽切れとの関係は見ていない）。
    - やること: 上を移す。委託穀物のキーと家畜の来歴の市場番号を付け替える。決済報告で消えた分が出るかも確かめる。
    - 場所: [marketDissolution.ts](../../../src/extensions/economy/generators/marketDissolution.ts)（`absorbMarketHoldings`）、[returnableContainers.ts](../../../src/extensions/economy/generators/returnableContainers.ts)、[livestockLots.ts](../../../src/extensions/economy/generators/livestockLots.ts)

- [x] **T21 鉱山が別の市場へ移ると、精錬所の売れていない地金が消える**（2026-12-04 に修正。`SmelterOperations.generate()` が `heldIngots` を残す）
    - 分かっていること: `SmelterOperations.generate()` は精錬所を作り直す時、前の精錬所の市場か町が変わっていれば（`relocated`）、未販売の地金（`heldIngots`）を引き継がない。毎月の決済と生産で `MineOperations.reanchorOperations()` が鉱山を移すと、続けてこれが呼ばれる。
    - やること: 精錬所に残したまま新しい `marketId` へ引き継ぐ（[orphaned-asset-attribution.md](orphaned-asset-attribution.md) §3.2）。
    - 場所: [smelterOperations.ts](../../../src/extensions/economy/generators/smelterOperations.ts)、[monthlySettlement.ts](../../../src/extensions/economy/monthlySettlement.ts)

- [x] **T22 市場の領域が変わっても、農家の自家亜麻・自家羊毛が元の市場に残る**（2026-12-04 に修正。`moveFarmHoldings` が農村の家計と一緒に移す）
    - 分かっていること: 農家の自家用の亜麻（`Market.gardenFlaxStock`）と羊毛（`Market.homeWoolStock`）はセル配列ではなく市場の数値として持つ。統合（`absorbMarketHoldings`）では移るが、市場の新設などで領域を塗り直す時（`expandTerritories`）には移動処理が無い。
    - やること: 農村の家計（T19）と同じく、移った農村人口の割合で移動先の市場へ分ける（[orphaned-asset-attribution.md](orphaned-asset-attribution.md) §3.1）。
    - 場所: [markets-generator.ts](../../../src/extensions/economy/generators/markets-generator.ts)、[newMarketProvisions.ts](../../../src/extensions/economy/generators/newMarketProvisions.ts)

- [x] **T23 護衛・駆除の契約の預け金と負傷出費（および編集で消えた国の交易遠征の元手）が消える**（2026-12-04 に修正）
    - 分かっていること: 口座（`readMoneyBalances()`）の外に一時的に置かれるお金などの戻り先が欠けている（[orphaned-asset-attribution.md](orphaned-asset-attribution.md) §3.3）。
        - 護衛（`EscortActiveContract.escrow`）と駆除（`CullActiveContract.escrow`）の契約の預け金は、①受託者の辞退と事前検査の死亡・不在（`forfeit`）、②任務解決時の戦死（`outcome === "dead"`）と任務失敗（`outcome === "fail"`、こちらは `forfeit` も通らない）のどちらでも国庫へ戻らず消える。③掲示の失効（`refund_half`）でも半額しか国庫へ戻らず、残り半額が消える。
        - 護衛（`escort.injury`）と駆除（`cull.injury`）の両方の負傷（`applyInjury`）で、人物から引いたお金の受け取り先が無い。
        - 交易の海外遠征（`OverseasExpedition.buyCost`、`purpose === "trade"` のみ。植民は出航時の使い切り費用）は、編集操作で航海中に発注元の国が消えると、帰港時に船だけ返して元手と利益が消える。
    - やること: ①・②・③（掲示失効）とも発注元の国庫へ全額戻し、負傷出費は無くす（[orphaned-asset-attribution.md](orphaned-asset-attribution.md) §4 の 1、2026-12-04 決定）。消えた国の交易遠征の帰港分は港町を治める国（無所属なら港町の領主口座）へ入れる。独立しているので先に直せる。
    - 場所: [escortHire.ts](../../../src/extensions/economy/generators/escortHire.ts)、[threatCullHire.ts](../../../src/extensions/economy/generators/threatCullHire.ts)、[overseasRelations.ts](../../../src/extensions/economy/generators/overseasRelations.ts)
    - 直し方:
        - 戻し先は新しい `returnPublicFunds`（[publicFundReturn.ts](../../../src/extensions/economy/generators/publicFundReturn.ts)）に一本化した。発注元の国が生きていればその国庫へ、消えていれば掲示の町（遠征は母港の市場の中心町）を今治める国の国庫へ、無所属の町ならその町の金庫（`burg.treasury`）へ入れる。どれも無ければ同じチャネルで `external` に出す。承継国（§3.4）の決め方は T24 で入れるので、それまでは町を今治める国で代える（T24 でも記録は足していない。統合では町を今治める国が統合先になる）。
        - 護衛（`escort.refund`）・駆除（`threatCull.refund`）とも、報酬を払わずに終わる名前付きの契約（辞退・事前検査の死亡と不在・戦死・任務失敗・掲示失効）は預け金を全額戻す。
        - 負傷は出費を無くし、クールダウンだけにした（`ESCORT_INJURY_WEALTH_LOSS`・`CULL_INJURY_WEALTH_LOSS` を削除）。
        - 交易の遠征（`purpose === "trade"`）で航海中に発注元の国が消えた時は、損失の判定をせず帰港させ、遠い国が残っていれば元手と利益（倍率は受け取る国の国力で決める。無所属の港は国力 0）、残っていなければ元手だけを戻す。
    - 計測はしていない（普段の地図の数値は、預け金が戻り負傷の出費が無くなる分だけ変わる）。

### 編集操作（削除・統合）で起きるもの

普段の進行では起きず、エディタの削除・統合で起きる。

- [x] **T24 市場・国・州の削除で資産が消え、国の統合と町の削除でお金が死蔵される**（2026-12-04 に修正）
    - 分かっていること:
        - `Markets.removeMarket` は隣に市場があっても現金・運転資金・在庫・穀倉・農村の家計を `market.removed` で捨てる。
        - `removeState` は国の記録を `{ i, removed: true }` に置き換えるため、家政・部門の財布と国債が台帳を通らず消え、国庫も参照が外れる。州の削除（`removeState` と `removeEntity("province")`）も同じく置き換わり、州の領主の財布（`lordPurse["province:<id>"]`）が持ち主のいないキーになる。
        - `mergeStates` と `removeBurg` は元の記録に `removed = true` を立てるだけで、お金と債務が誰にも移らず死蔵される（`readMoneyBalances()` は `removed` も数えるので決済報告の残差には出ない）。
    - やること: [orphaned-asset-attribution.md](orphaned-asset-attribution.md) §4 の 2〜4（2026-12-04 決定）と同 §2.2・§3.1・§3.4 の統治形態（`state.form`）別の復帰規則に従い、引き継ぐ市場・承継先へ移す。[regeneration-balance.md](regeneration-balance.md) の段 4 と合わせて進める。
    - 場所: [markets-generator.ts](../../../src/extensions/economy/generators/markets-generator.ts)（`removeMarket`）、[rightsOwnership.ts](../../../src/extensions/economy/generators/rightsOwnership.ts)、[worldRuntime.ts](../../../src/runtime/worldRuntime.ts)
    - 直し方:
        - **削除の前の受け手**: worldRuntime に `registerCoreRemovalHandler`（拡張の API にも同名で足した）を足した。町・国・州の削除と国の統合は、検査の後、記録を変える前に、同じコミットの中で受け手（`CoreRemovalHandler`）を呼ぶ。経済は [orphanedAssets.ts](../../../src/extensions/economy/generators/orphanedAssets.ts) の `handleCoreRemoval` で引き継ぐ（経済が有効な時だけ）。
        - **町の削除**（`removeBurg`）:
            1. 町の家計（`householdWealth`）は、町のセルの市場の農村の家計へ移す。市場が無ければ同じ国の残る町の家計へ人口比で、それも無ければ `external`。
            2. 作業場の掛け（`craftCredit.owed`）は、町の金庫から所属市場の現金へ返せるだけ返し、残りは貸し倒れ。
            3. 町の金庫の残りと町のギルドの金庫は、§2.2 の ②（`removedTownAccount`）へ移す。
            4. 市場が後で払う委託品の売上（`claims.craft`）は、これまで「消えた町には払わない」として捨てていた。今は払う時に同じ ② の受け皿へ払う（`payRemovedTown`）。
        - **国の統合**（`mergeStates`）: 統合される国の国庫・部門の財布・家政の財布（神権制は承継国の教会庁 `ecclesiastica` へ、ほかは国庫へ）・国内の貸付の枠（`creditPoolBalance`）・国債（`publicDebt`）・借りている外債（`foreignLoans`）を統合先へ移す。他国へ貸している外債は貸し手を統合先へ書き換える。統合先との間の貸し借りは相殺する。海軍の未払い賃金は、母港を今治める国へ付け替え、母港が無所属なら旧国庫から払えるだけ払って残りを貸し倒れにする。
        - **国の削除**（`removeState`、承継国なし）:
            1. 海軍の未払い賃金を国庫から払えるだけ払い、残りは貸し倒れ。
            2. 州の領主の財布は、その州の町の金庫へ人口比で移す（無ければ国のすべての町へ）。
            3. 君主制・無政府の家政の財布は、生きている為政者の `Character.wealth` へ移す。
            4. 残りの公金（国庫・部門・ほかの形態の家政の財布）は、国の町の金庫へ人口比で移す。町が無ければ国のセルの農村の家計へ、それも無ければ `external`。
            5. 国債・外債、他国が借りている外債は貸し倒れにして 0 にする。
        - **州の削除**（`removeEntity("province")`）: 州の領主の財布を、州の国の国庫へ移す（国が無ければ州の町→州の農村の家計→`external`）。
        - **市場の削除**（`removeMarket`）: ほかに市場が残れば、月の中の統合（`dissolveMarket`）と同じく、中心を取った市場（無ければ領域を最も多く取った市場）が吸収する。途中の荷も引き継ぐ（`handOverCargo`）。受け取る市場が無ければ、§3.1 の「最後の 1 市場を消す時の手順」で清算する（[marketLiquidation.ts](../../../src/extensions/economy/generators/marketLiquidation.ts)）。
            - 清算の現金の行き先: 中心町の領主の口座（`getTownLordAccount`）。持ち主が消えていれば（統合で国が変わった町など）、§2.2 の ② の受け皿へ。
            - 農村の家計と教区の財布: 町の家計へ人口比で移す。そのあと市場を持たなくなった町の家計は、町の国の預かり口座（`custody:<stateId>`、個人現金の口座）へ移す。`syncBurgMarketLedgers` が市場の無い町の家計の台帳を捨てるため（`releaseMarketlessTowns`）。
        - 貸し倒れは、お金を動かさない（貸した時に現金は動いている）。種類ごとの額を知らせ `fmg:economy-claims-written-off` と `getLastWriteOffs()` で読める。
        - 設計に無かった変更:
            - 経済の町の生産の記録（`productionByBurg`）の削除の扱いを `restrict` から `orphan` にした。経済が町のお金を引き継ぐようになったため。これまでは、経済が 1 月でも動いた地図では、町の削除が runtime に拒まれていた。
            - `getTownLordAccount` は、無所属の町（`burg.state === 0`）には町の金庫を返す（§2.2 の注）。普段の進行でも、無所属の町のギルド会館が衰えて消えた時の金庫は、消えずに町の金庫へ入る。
            - `dissolveMarket` の領域の塗り直しを `expandMarkets` にした（国で市場の領域を区切る設定でも正しく塗る）。区切らない設定では今と同じ。
    - テスト: [orphanedAssets.node.test.ts](../../../src/simulation/orphanedAssets.node.test.ts)。`sim-golden` を 1 か月進め、町・州の削除、国の統合、市場を 1 つまで削除する操作と、別の読み込みで国の削除を行う。どの操作もお金の総額が変わらず（`external` 0）、口座の変化がすべて台帳に出て、翌月の決済報告の残差が 0。最後の市場の清算は、預かり口座の 1 銭未満の端数だけが `external` に出る。
    - 確かめていないこと・残したこと:
        - **君主のいる国は消せず、統合もできない**: Nobility が君主の席（`rulerIdByState`）と紛争の許可（`conflictAuthorizationsByState`）を「消させない参照」（`restrict`）として持つ。そのため、ブラウザの States Editor でも、君主のいる国の削除と統合は runtime が拒む。今回より前からある。テストでは対象の国の君主と許可を外してから測った。Nobility の側で、統合・削除の時に君主と所領をどうするかを決める必要がある（新しい課題の候補）。
        - **市場の無い月の町の家計**: 市場が 0 の世界で 1 か月進めると、決済報告に町の家計の残差（`sim-golden` で −1,457.87）が出る。賃金などの入りが、市場の無い町の家計の台帳を初期額（`household.seed`）付きで作り直し、同じ月の `syncBurgMarketLedgers` がそれを台帳を通さず捨てる。今回より前からある。月の中の統合（`dissolveMarket`）で市場から外れた町も同じ。
        - 統治形態ごとの受け皿（`removedTownAccount` の君主制・連合・無政府、為政者への家政の財布）と、外債の付け替え・相殺は、`sim-golden`（国 2 つ、外債なし）では通っていない。形態と外債のある地図では確かめていない。
        - 所領（`NobleHolding`）の領主の財布（`lordPurse["holding:<id>"]`）は、消えた国の所領のものも動かしていない（Nobility が所領を手放す時の扱い）。
        - ほかに市場が残るのに受け取る市場が無い場合（孤島など）の清算では、その市場を指す途中の荷・海外遠征・商人の輸送手段の記録を片付けていない。
        - `returnPublicFunds`（T23）は、消えた国の代わりに町を今治める国へ払う。統合では統合先と同じになるので、承継国の記録は足していない。
        - ブラウザでは測っていない。

## 2. 輸出倉庫

- [x] **T3 輸出倉庫の荷が動かない**（2026-12-04 に調査。古い地図の残りで、直さない）
    - 分かっていること: `sim-golden` を 3 か月と 5 日進めた時点の 7 荷（44.53 単位）が、その後の 40 日で 1 つも、1 単位も減らなかった。再生成しなくても同じ。長く待つ荷を取り消す `cancelStaleLots` は、遠距離交易（`fmg-long-distance-trade`、新しい地図の既定は `on`）が `on` の時しか働かない（`sim-golden` はキーが無くオフ）。
    - やること: 先に、なぜ積まれないのかを調べる（道、輸送手段、採算、最小の積み荷、`awaitingTransport` の印）。荷の番号・元・行き先・商品は、その時点で 1→2 が 3 荷、2→5、3→1 が 2 荷、4→5 だった。`on` の 2201・2203 の地図でも起きるかを測る。
    - 関連: [port-freight-remaining-tasks.md](../port-freight-remaining-tasks.md)。既に扱った課題と重ならないかを先に確かめる。
    - 場所: [exportStaging.ts](../../../src/extensions/economy/generators/exportStaging.ts)、`caravans.ts`（`retryLotsAwaitingTransport`、`spawnCaravansForBundle`）
    - **調べた結果（2026-12-04）**: 原因は古い地図の初期在庫で、新しい地図では起きない。既に [long-distance-merchant-reach-capital.md](../long-distance-merchant-reach-capital.md) の「開始時の在庫の荷」（2026-10-19、`3bb869f50`）で扱った課題の残り。
        - `sim-golden` の 7 荷は、どれも開始時に積まれた初期在庫（荷の番号 1〜7。`durationDays`・`distance` が空）。荷の出荷判定（`LotDispatchObserver`）を毎日取ると、毎月の積み込みで 7 荷とも `shipmentRule`（`selectRouteCargo` → `isGoodTradePermittedForShipment` が選ばない）。140 日で 4 回とも同じ。道・輸送手段・採算・最小の積み荷・`awaitingTransport` までは進んでいない。
        - 道の日数が、その商品の運べる日数の上限（`getGoodMaxTradeDurationDays`）を大きく超える。どの組も `Markets.getShippableTradeRoute` は `null`。

        | 荷 | 組 | 商品 | 道（日） | 上限（日） |
        | --- | --- | --- | ---: | ---: |
        | 1 | 1→2 | Fodder | 40 | 1.0 |
        | 2 | 1→2 | Horses | 40 | 10.0 |
        | 3 | 1→2 | Cotton | 40 | 13.7 |
        | 4 | 2→5 | Honey | 62 | 12.0 |
        | 5 | 3→1 | Flax | 66 | 2.1 |
        | 6 | 3→1 | Honey | 66 | 12.0 |
        | 7 | 4→5 | Clay | 28 | 4.8 |

        - `sim-golden.fmg` は 2026-10-16 に作られ、初期在庫の行き先を運べる組に限る直し（`seedInheritedExportWarehouseIfNeeded` の `shippableRoute`、10-19）より前に積まれた。`fmg-long-distance-trade` のキーが無く `off` なので、`cancelStaleLots` も働かず、永久に残る。開始時にあった 11 荷のうち、交易で結んだ荷（8・11・13・14）は 40 日目までに積まれた。
        - 新しい地図（`on`）: 2201・2203 を 13 か月（隊商の襲撃 `fmg-caravan-raids=off`）。消えた荷は 77 件・96 件で、すべて積まれて消えた（取り消しは 0 件）。月末に残る荷は 0〜11 件で、どれも 1 か月以内。2 か月を超えて残った荷は 2201 の 1 件だけ（2〜3 か月目に `shipmentRule`、その後に積まれた）。月末の残りはほとんどが 0.1 単位未満の端数で、翌月に積まれる。
        - 決めたこと（2026-12-04、ユーザー）: 直さず、記録だけにする。`off` は古い保存データを今のまま動かすためのもので、新しい地図では起きない。退けた案は、`off` でも運べる行き先を持たない荷（`getShippableTradeRoute` が `null`）を取り消す案と、`cancelStaleLots` を `off` でも働かせる案。どちらも `sim-golden` の数値と golden の digest が変わる。
        - `sim-golden` の決済報告や計測では、この 7 荷（44.53 単位）が倉庫に残り続けることを前提に読む。

## 3. 月を合わせた前後で変わった数値の原因調べ

前後の比較は [settlement-month-summary-20261203.md](../../analytics/settlement-month-summary-20261203.md)、測り方の手本は [settlement-wine-20261203.md](../../analytics/settlement-wine-20261203.md)。[flows.mts](../../analytics/settlement-wine-20261203/flows.mts) と [compare.py](../../analytics/settlement-wine-20261203/compare.py) が使える（`FMG_MARKET_GOODS` で商品を選ぶ。1 組は 4 本並列で約 12 分）。

**注意**: 商品ごとの `sources` の合計は、造った量ではない。市場間の荷の到着（`importArrival`）と、海外からの受け取り（`stapleImport`）を含む。ワインはこれを読み違えて 1 度訂正した。

- [x] **T5 干し草とチーズの減り**（2026-12-04 に調査。12 月の飼料の取り違えを修正）
    - 分かっていること（13〜24 か月目、％）:

    | | 2201 | 対照 | 2203 | 対照 |
    | --- | ---: | ---: | ---: | ---: |
    | 干し草（農村から市場へ） | −3.8 | +1.5 / +0.4 | −5.0 | −2.6 / 0.0 |
    | チーズ（農村から） | −1.8 | −0.1 / −0.1 | −1.6 | 0.0 / −0.2 |

    - やること: 2 枚とも対照の外で減った。月の取り違えが残っているのか、正しい月になった結果なのかを分ける。
    - **調べた結果（2026-12-04、[settlement-t5-20261204](../../analytics/settlement-t5-20261204.md)）**:
        - チーズは正しい月になった結果。前は搾乳期（3〜10 月）を暦の月で判定し、実際は 2〜9 月分を搾っていた。頭数の多い 2 月が抜けて少ない 10 月が入り、牛乳が −1.6%。直すものは無い。
        - 干し草には月の取り違えが 1 つ残っている。家畜の年次の更新（`updateAnnualFaunaCohorts`）が 1 月 1 日の日次処理で 12 月分の決済より先に走るので、12 月分の飼料を更新後の群れが食べる（12 月の必要量 +34%、納屋の干し草が年に +4.1%）。刈る前の納屋が少なくなり、農家が刈り入れ（+3.4%・+3.6% 増えた）を自分の備えに多く残すので、市場へ売る残り（刈り入れの約 1.6%）が減った。
        - 直した（ユーザーの判断で案 A、記録 §5）: 年次の更新の前の頭数を写し（`recordPreRenewalHerds`）、12 月分の飼料の必要量はそれで数える（`getFedHerdHeads`）。納屋から食べる干し草は年に −6.7%・−6.6%、刈り入れは −5.8%。
        - 市場へ売る干し草は、直した前後で +0.35%・−10.0%（2203 は対照の外）で、元の減りは戻らなかった。市場の欲しい量（年の使用量 − 在庫）が、農家が冬に市場から買う量に引きずられて動く形で、月の取り違えではない。
        - 残る（確かめていない）: 12 月分の決済で頭数を読むほかの処理（羊毛・肉の売り）と、12 月の世話の労働（新しい年の割り振りの 12 月の欄）。

- [x] **T6 ギルドの金庫の増え**（2026-12-04 に調査。直すものは無い）
    - 分かっていること: 2201 は +20.9%（対照 +4.5 / +2.8）、2203 は +12.6%（対照 −4.1 / −2.9）。平均で約 2 千・1 千コイン。
    - やること: 決済報告の `guild` の流れを、前後で比べる。
    - **調べた結果（2026-12-04、[settlement-t6-20261204](../../analytics/settlement-t6-20261204.md)）**:
        - 月の取り違えではなく、チーズを正しい月で搾るようになった結果（T5 と同じ根）。季節の段（`5a882bea1`）から、2 月分の決済で市場が農村からチーズを買わなくなり（4,928 → 0 単位）、農村への支払い（`rural.goodsPurchase`）が 82,430 → 12,272 コインに減った。
        - 1 年目は市場の金庫に開始時の現金が残る時期で、浮いた分で職人の品が約 2 倍売れ、ギルドの分け前（`guild.profitShare`）が 2〜3 月分の合計で 2201 +6.1 千・2203 +4.5 千増えた。
        - 2 年目は市場の金庫が 1〜2 千コインしかなく、差はほとんど出ない。13〜24 か月目の平均の差は、1 年目に積んだ分がゆっくり減る残り（2201: 3 か月目 +5,294 → 25 か月目 +718）。

- [x] **T11 2203 のワインの減りが、偶然か直しの影響か**（2026-12-05 に調査。直すものは T7・T8 に入る）
    - 分かっていること: 2 年目の農村の造りが 10,122 → 4,329 ロット（−57%、対照 −19% / −26%）。減りの約 6 割は市場 15 の樽切れ。月の取り違えは見つかっていない。
    - やること: 地図か対照を増やさないと決められない。T7・T8 を直した後に測り直す方が安い。
    - **調べた結果（2026-12-05、[settlement-t11-20261204](../../analytics/settlement-t11-20261204.md)）**: 前のコードの揺らしを 6 本に増やし、後のコードも 4 本揺らした。
        - −57% の大きさは偶然。後のコードを数コイン揺らすだけで 2 年目は 4,329〜16,663（−57%〜+65%）に散らばる。動かすのは市場 15 だけ（40〜11,068）。
        - 小さな偏りはある。市場 15 を除くと後の 5 本はすべて前の 7 本の最小より少ない（中央値 −14%）。1 年目の市場 11 の採算の判定（T8、1 年目は中央値 −11%）と、2 年目の市場 18 で樽 1 つあたりのワインが少ないこと（T7、0.106 → 0.121〜0.145 樽/ロット。空き樽の戻りは見ていない）。どちらも収穫・決済の月が 1 か月ずれて、T7・T8 の弱い所に別の値が入った結果で、月の取り違えではない。
        - 家計の飲む量は中央値 −4.5%。地図を増やす計測（2202・2204）はしていない。

## 4. 次の校正フェーズ

どちらも、月を合わせる直しより前からある。出典は `settlement-wine-20261203.md` §6。先に設計書を書く。

- [ ] **T7 桶屋が収穫に備えて樽を積まない**: 収穫の月の樽が市場ごとに足りず、ぶどうがあってもワインが造れない。ビールが同じ樽を毎月使う。
    - T11 で見たこと: 同じ月初の樽（2203 市場 18、約 540）を使い切っても、造れるワインは 3,659〜5,096 ロットと違う（樽 1 つあたり 0.106〜0.145）。空き樽の戻りの台帳（`Market.returnableContainerLedger`）で確かめる。
- [ ] **T8 農家が自分のぶどうを市場の値段で数える**: 品薄で上がった値段を費用に入れ、採算が合わないとして造らない（`hasViableFoodProcessingMargin`）。造らなかったぶどうは、町が食べる分のほかは使われない。
- 造れない分は `stapleImport` が補うので、T7・T8 の影響は家計の飲む量に出にくい。

## 5. テストの失敗と基準

- [ ] **T10 経済の外のテストの失敗（125 件の見込み）**
    - 分かっていること: 最初は 128 件で、ブランチの元・作業の前・後で一覧が同じだった。そのうち `goodsNames` 1 件と `masterReference` 2 件を直した。残りは回し直していない。多くは建物の 3D モデルと都市エディタ、ほかに `lichRealms` 4 件など。
    - このブランチが原因ではないので、別の作業がよい。

- [ ] **T12 `goldenParity` の基準の更新（校正が落ち着いてから）**
    - 対象: [goldenParity.node.test.ts](../../../src/simulation/goldenParity.node.test.ts)、[goldenParity.jsdom.test.ts](../../../src/simulation/goldenParity.jsdom.test.ts) の 2 件が失敗する。
    - 今は更新しないと決めている（[wool-closed-market.md](../wool-closed-market.md) §9.4）。最後に調べた時は、Node と jsdom の結果は 0・30・365 日で完全に一致した。ブランチの元とは 0・30 日が一致し、365 日が違う（月を合わせた変更で想定内）。この後の直しの後には比べ直していない。

## 6. 小さな地図での確認（後続タスクの候補）

T1 の修正（`164093559`）で確かめていないことを、条件のそろう小さな地図で確かめる。進める順は T14 → T15 → T16 → T17。T14 で作った地図を、ほかの 3 つで使う。

**今ある道具**

- `npm run fmg:small`（[map-scope-small-worlds.md](../map-scope-small-worlds.md) §4）。Map scope は `world`、`province`（100〜2,500 セル、既定 500。国は 2 つまで）、`islet`（49 セル、陸地は最大 6 セル、国は 1 つ）。1 枚の生成は数秒（`province` の実測で 2〜5 秒、経済の準備は含まない）。
- 生成の設定は `--local-storage` の JSON で渡す。経済を含めるには `fmg-extensions` が要る。経済の準備が終わるまで待つには `--wait-extensions` を付ける。
- 火山: 「Volcanism chance %」は `volcanismChance`（既定 30）、「Active volcano chance %」は `volcanoActiveChance`（既定 25）。候補の山が無いテンプレートでも、一番高い陸地のセルが候補になる。
    - Precreated（校正に使う `britain` などの地球の地域と、画像の地図）では、`volcanismChance` を指定した（錠がある）時だけ効く。既定の 30 のままでは火山は 0（T18）。`--local-storage` で渡した値は指定した扱いになる。`islet` では今も火山は 0。

- [x] **T14 確認用の小さな地図をそろえる**（2026-12-05。記録: [small-check-maps-20261205.md](../../analytics/small-check-maps-20261205.md)）
    - 結果: Map scope の新設も、条件を指定する設定の追加も要らなかった。`province` で次の 2 枚を使う。作り方は記録の §1。

    | 名前 | 使う所 | 設定 | セル数 | シード | 町 | 市場（畳まれうる） | 火山の採取場 | 1 か月 |
    | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
    | A | T15・T16・T17 | `pangea`、火山 100・活火山 100 | 700 | 9 | 47 | 3（1） | 1（硫黄・黒曜石あり） | 1.0 秒 |
    | B | T15（休火山） | `pangea`、火山 100・活火山 0 | 500 | 3 | 11 | 1（0） | 2（火山灰だけ） | 0.7 秒 |

    - 地図 A を 13 か月進めると（統合を早める設定）、650-8 に市場が 1 つ畳まれ、651-1-1 に町が 1 つできた。採石場・火山・建設の番号のずれは毎月 0、決済報告の残差は 1e-10 未満。
    - `fmg:small` に条件を足した: `--require volcanic-works`・`dissolvable-market`・`promotion` と `--min-markets N`（[map-scope-small-worlds.md](../map-scope-small-worlds.md) §4）。
    - 分かったこと: 市場の間隔（`getMarketGenerationSpacing()`）のため、500 セル前後では市場が 1 つになりやすい。首都が中心の市場と、商船を持つ市場（造船が有効な時）は畳まれないので、海岸の多い `highIsland` では統合が起きにくい（記録の §3.2）。

- [x] **T15 火山の採取を実際の地図で確かめる**（2026-12-05。記録: [small-check-maps-20261205.md](../../analytics/small-check-maps-20261205.md) §5）
    - 地図: T14 の A（活火山）と B（休火山）。計測は [works-probe.mts](../../analytics/small-check-maps-20261205/works-probe.mts)。
    - 結果: 問題は見つからなかった。`src` は変えていない。
        - 火山灰・硫黄・黒曜石は、毎月その時の町の市場へ納まった（A は 3 品、B は火山灰だけ）。納め先の誤り 0。
        - 決済報告の残差は 1e-10 未満、`undeclaredMoves` は 0（A は 17 か月、B は 6 か月）。
        - `regenerate` の `markets`・`minerals`・`economy` の直後、採石場・火山・建設のずれは 0。A で町 42 に市場を足してから `markets` を再生成すると、市場が吸収されて採取場の番号がその場で 4 → 1 に変わった。
    - 分かったこと: 市場の一覧ダイアログの追加・削除（`markets.add`・`markets.remove`）は `reanchorBurgWorks()` を呼ばず、翌月の生産の初めまで番号がずれる。火山の採取場はその段の後でしか番号を読まないので影響しない。採石場の 1 月の雇用の見直しへの影響は T16 で見る。
    - `134643ffc`（`moves` の漏れ）と `164093559`（市場番号）を、実際の地図で確かめたことになる。

- [x] **T16 市場の統合の後の番号を確かめる**（2026-12-05。記録: [small-check-maps-20261205.md](../../analytics/small-check-maps-20261205.md) §6）
    - 地図: T14 の A。計測は [reanchor-probe.mts](../../analytics/small-check-maps-20261205/reanchor-probe.mts)。
    - 直したこと:
        - 統合の段（`Markets.dissolveUnviableMarkets`、[monthlySettlement.ts](../../../src/extensions/economy/monthlySettlement.ts)）の `moves` に `lordPurse` を足した。畳む市場の教区の財布を吸収先へ移す分。A の 650-8 の宣言外 1 件（3,005.42）が 0 になった。
        - 市場の一覧ダイアログの追加・削除・セルの塗り替え（`markets.add`・`markets.remove`・`markets.assignCells`、[simulation.ts](../../../src/extensions/economy/simulation.ts)）の後に、採石場・火山・建設と鉱山を今の市場へ付け替える（`reanchorWorksToCatchments()`。町の創設と同じ処理をまとめた）。直す前は、12 月 31 日に市場を消すと、1 月 1 日の雇用の見直しと宿屋の建設が消えた市場を読んでいた（採石場 3・建設 9・鉱山 1）。雇用の見直しは 12 月分の決済より先に走る。創設のある年は、創設の付け替えが覆い隠していた。
    - 確かめたこと: 統合した月の終わりのずれは `handOver`・`windDown` とも 0。直した後、12 月 31 日の追加・削除の後の 1 月 1 日のずれは 0。`handOver` の 13 か月の残差は 1e-10 未満、宣言外 0。
    - テスト: [marketWorksReanchor.node.test.ts](../../../src/simulation/marketWorksReanchor.node.test.ts)（`sim-golden` で、統合の月の終わり、削除と追加の直後のずれ 0。直す前のコードでは削除の後に 49 件で落ちる）、[monthlySettlement.test.ts](../../../src/extensions/economy/monthlySettlement.test.ts)（統合の段が `lordPurse` を宣言する）。
    - 残り: `windDown` で畳まれない市場（T25、済み）と、統合で 0.01 増える農村の財布（T26、済み）。

- [x] **T17 町の創設の後の番号を確かめる**（2026-12-05。記録: [small-check-maps-20261205.md](../../analytics/small-check-maps-20261205.md) §7）
    - 地図: T14 の A と `sim-golden`。計測は [promotion-probe.mts](../../analytics/small-check-maps-20261205/promotion-probe.mts)。
    - 結果: 問題は見つからなかった。`src` は変えていない（テストだけ足した）。
        - A の 651-1-1 の創設（町 48、市場 4 を新設）では、新しい領域に既存の町が入らず、採石場・建設の付け替えは空振りだった。領域の引き直しで鉱山 5 件がずれ、処理の中で 0 になった。
        - `sim-golden` の 1066-1-1 の創設（町 99、市場 6 を新設）で、町 34 が市場 4 → 5 へ移り、採石場 1・建設 1・鉱山 1 がずれた。`fmg:settlement-promoted` の処理の中の `reanchorBurgWorks()` と `MineOperations.reanchorOperations()` が、その場で 0 にした。1 月の雇用の見直しは創設の後に走り、その時のずれは 0。
        - 月の終わりのずれは、どちらも毎月 0。
    - テスト: [marketWorksReanchor.node.test.ts](../../../src/simulation/marketWorksReanchor.node.test.ts) に、`sim-golden` の開始日にセル 1388 へ町を置いて創設のイベントを出す場合を足した。処理の中の付け替え（`reanchorWorksToCatchments()`）を外すと落ちる。

- [x] **T18 Precreated の地図（`britain` など）にも火山を置けるようにする**（2026-12-05）
    - 分かっていたこと: 火山の候補を登録して書き込む `registerFallbackVolcanoCandidate()` と `finalizeVolcanoes()` は、`fromTemplate()` だけが呼んでいた。`fromEarthRegion()`・`fromPrecreated()`・`fromIslet()` は、高さを作るだけで終わる。
    - 決めたこと（2026-12-03、ユーザー）:
        - Precreated では、`volcanismChance` を**指定した時だけ**効かせる。既定の 30 は効かせない（新しく作る校正用の `britain` の約 3 割に火山ができ、前の地図と比べられなくなるため）。保存済みの地図は変わらない。
        - 置き場所は今の仕組みのまま（一番高い陸地のセル。火口湖に削られる）。高い山は元から人口が少なく、影響は大きくないと見る。
        - 実際の火山の位置で作るのは、いずれ行う。今は不要。
    - 直したこと: `HeightmapGenerator.generate()` が、テンプレートでも `islet` でもない時に `addPrecreatedVolcano()` を呼ぶ（[heightmap-generator.ts](../../../src/generators/heightmap-generator.ts)）。「指定した」は、オプションの錠（`locked("volcanismChance")`、設定の保存先に値がある状態）で見分ける。錠が無ければ何もせず、乱数も引かない。
        - `fromEarthRegion()`・`fromPrecreated()` の中に置かなかったのは、高さマップの選択画面のプレビュー（`buildPrecreatedPreview()`）がこの 2 つを直接呼び、`grid.volcanoes` を書き換えてはいけないため。プレビューには火山は出ない。
        - 錠があると、0 を指定しても乱数を 2 回引く。高さは変わらず、次の `Features.markupGrid()` が乱数を作り直すので、ほかの地形には影響しない。
    - 確かめたこと:
        - `britain`（points 4）で、錠が無い時は `volcanismChance` 30 でも 100 でも、直す前と高さの SHA-256 が同じで、その後の乱数の値も同じ。錠を付けた 100 では火山が 1 つでき、変わるのは山頂のセル（高さ 19 の火口）だけ。錠を付けた 0 では高さは同じで、火山は 0。
        - `npm run fmg:small -- <出力先> --scope world --seed 1 --local-storage <JSON>`（`{"template":"britain","volcanismChance":"100","volcanoActiveChance":"100"}`）で、保存した地図に活火山が 1 つ（`peakCell` 3518）と溶岩の湖（`lava`）が 1 つできた。`--local-storage` の値は錠と同じ扱いになる。
    - テスト: [earthRegionHeightmap.test.ts](../../../src/generators/earthRegionHeightmap.test.ts)（錠が無い 100 では火山 0、錠を付けた 100 では火山 1 つで、変わるのは火口の 1 セルだけ。直す前のコードでは落ちる）。
    - 残り: `islet` には置かない（陸地が最大 6 セルで、置く理由が無い）。

- [x] **T25 `windDown` で、自分の町と荷をやり取りする市場が畳まれない**（2026-12-05 に修正。記録: [small-check-maps-20261205.md](../../analytics/small-check-maps-20261205.md) §6.4）
    - 分かっていたこと: T14 の A を `{"dissolveWealthShare":1,"dissolveMonths":1,"dissolveCargo":"windDown"}` で進めると、市場 2 は 650-8 から 2 年近く畳む途中（`dissolving`）のまま。`marketTrafficInFlight()`（[marketDissolution.ts](../../../src/extensions/economy/generators/marketDissolution.ts)）が、町が売り手・買い手の隊商も数えていた。設計（[market-founding-viability.md](../market-founding-viability.md) §4.2）では、待つのは市場どうしの荷で、自分の町への荷は付け替える。
    - 測って分かったこと: 650-11 からは市場どうしの荷は 0 件で、待たせていたのは町との隊商（34〜49 件）と、その隊商が借りた市場の荷車の予約（31〜49 件）・帳簿の使用中の数（26）だった。隊商の判定だけ直しても、予約と使用中の判定で止まる。
    - 直したこと:
        - `marketTrafficInFlight()` は、隊商は両端が市場のものだけ数える。運送の予約（`transportReservation`）は、町との隊商のものを数えない。帳簿の使用中の数（`transportInUse`）は、生きている予約が 1 つも無い時だけ数える（予約で説明できない使用中の数）。
        - 統合（`dissolveMarket()`、[markets-generator.ts](../../../src/extensions/economy/generators/markets-generator.ts)）は、`windDown` でも `handOverTrade()` を呼び、残った町との隊商・予約・運送の手配元を取り込み先へ付け替える。運送の帳簿は前から両方式で取り込み先へ合算していたので、それとそろう。輸出の待ち荷の戻し（`returnSelfAddressedLots()`）は `handOver` だけのまま。
    - 確かめたこと（A、同じ設定で 30 か月）: 市場 2 は 650-10 の終わり（市場どうしの荷が無くなった月）に、651-1-1 に創設された市場 4 は 651-3 の終わりに畳まれた。畳んだ直後、消えた市場を指す隊商・予約は 0（町との隊商 69 件・37 件を付け替えた）。30 か月を通して決済報告の残差は 1e-10 未満、宣言外 0。
    - 数値への影響: 変わるのは、畳む途中の市場がある地図だけ。既定の設定（`dissolveWealthShare` 0.2・`dissolveMonths` 12・`dissolveCargo` `windDown`）で `sim-golden` 28 か月、2201・2203（`s2*-k2.8-opt2`）25 か月を進めると、財布の少ない月の連続は最大 6・10・5 か月で、畳む途中の市場は一度も出なかった。このため、校正用の地図では前後の数値は同じで、対照（`FMG_NUDGE`）の比較は行っていない。2201 の市場 23 は 10 か月まで続いたので、もっと長く進めると畳まれうる。
    - テスト: [marketDissolution.test.ts](../../../src/extensions/economy/generators/marketDissolution.test.ts)（町との隊商と予約では待たない）、[markets-generator.test.ts](../../../src/extensions/economy/generators/markets-generator.test.ts)（既定の `windDown` で、町との隊商があっても畳み、隊商と予約を取り込み先へ付け替える）。直す前のコードでは、どちらも落ちる。
- [x] **T26 市場の統合で、農村の財布が 0.01 増える**（2026-12-05 に修正。記録: [small-check-maps-20261205.md](../../analytics/small-check-maps-20261205.md) §6.5）
    - 分かっていたこと: A の `windDown` の 651-3（市場 4）と、`sim-golden` の `handOver` の 2 か月目（市場 4）で、決済報告の `ruralHousehold` の残差 0.01。統合の前後で全市場の合計が 0.01 増え、記帳されていない。
    - 原因: `moveFarmHoldings()`（[householdWealth.ts](../../../src/extensions/economy/generators/householdWealth.ts)）は行き先ごとに `rn(財布 × 割合, 2)` を移すので、全部のセルが動くと合計が財布を超え、畳む市場に負の端数が残る。`absorbMarketHoldings()` は財布が正の時だけ移すので、負の端数が市場ごと消える。市場の再生成で無くなる市場も同じ道を通る。
    - 直したこと: 行き先ごとに移す額を、元の額のうちまだ移していない残りで頭打ちにする。財布（2 桁）に加えて、同じ形の亜麻（`gardenFlaxStock`）・羊毛（`homeWoolStock`、4 桁）も同じにした。割合を掛ける元は、移す前の額のまま。
    - 確かめたこと: `sim-golden` を `{"dissolveWealthShare":1,"dissolveMonths":1,"dissolveCargo":"handOver"}` で 3 か月進めた（[reanchor-probe.mts](../../analytics/small-check-maps-20261205/reanchor-probe.mts)）。1064-3-1 に市場 4 を畳む前後で、農村の財布の合計は 25,284.53 で同じ。残差は毎月 1e-10 未満、宣言外 0。A の `windDown` は地図を作り直す必要があるので、流していない（同じ関数を通る）。
    - 数値への影響: 端数の切り上げが重なって元の額を超える時だけ、最後の行き先が 1 セント（亜麻・羊毛は 0.0001）少なく受け取る。それ以外は前と同じ。
    - テスト: [householdWealth.test.ts](../../../src/extensions/economy/generators/householdWealth.test.ts)（0.01 の財布を半分ずつ分けても、元の市場が負にならず、合計が保たれる。直す前のコードでは落ちる）。

## 7. まだ確かめていないこと

必要になった時に確かめる。問題が見つかっているわけではない。地図の条件がそろわないものは、T14 の小さな地図で確かめる。

- World 規模の地図での、再生成と決済報告。
- 日本語の画面での「履歴を消去」と、Flow Attribution CSV の中身。
- 再生成の確認ダイアログのボタン（ボタンが呼ぶ処理は確かめた）。
- `moves` を宣言していない段のうち、条件がそろった時だけ動くもの。書き込みの検索はしたが、実測していない。火山の採取と輸出倉庫の初期在庫で、この種の漏れが 2 件見つかった。
- 輸出倉庫の「初期在庫は済み」の印が無い、実際の古い保存データ。印を外して再現しただけ。
- ブラウザの記録に出る `Failed to acquire … units of Wheat … for production of Liquor` の原因。T14 の地図 A でも、`npm run sim` で Rye について 3 回出た（650-8、650-12）。

## 8. この確認で直したもの（参考）

| コミット | 内容 |
| --- | --- |
| `134643ffc` | 火山の採取の段の `moves` の漏れ |
| `713af6d97` | 市場だけの再生成で、現金と穀倉をその場で作り、報告の期間を始め直す |
| `29cfe7d23` | 輸出倉庫の初期在庫の段の `moves` の漏れ |
| `6f71cfe6d` | 再生成の時に Goods Balance の台帳も始め直す |
| `028581971` | 「履歴を消去」の後も Goods Balance の台帳が続く |
| `90d20de43` | 再生成の時に、途中の荷の市場番号を付け替える |
