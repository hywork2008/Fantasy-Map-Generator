# 国の造船所の材料を船体ごとにまとめて発注する

| 項目 | 内容 |
| :--- | :--- |
| Status | 設計（2026-12-06）。H0（計測）・H1・H1b・H2・H3 済み。H4 は保留（D2） |
| 関係 | [shipbuilding-industrial-policy.md](shipbuilding-industrial-policy.md) §4.2（戦略調達の需要と注文）、[shipbuilding-material-consumption.md](shipbuilding-material-consumption.md)（材料の消費）、[simulation-debug-commands.md](simulation-debug-commands.md) §16（川の区間のある経路の調査） |
| 範囲 | 国の造船所（`owner: "state"`）の材料の戦略調達。船の型を起工した時に決める直し方（§2 の1）だけは、同じ処理を通る商会の造船所（`owner: "market"`）自身の列にも効かせる（D4）。商会の造船所の材料の調達は扱わない |

## 1. 問題

国の造船所は、毎日、造船所ごとに材料の需要を Economy に知らせている（`notifyStrategicProcurementDemand`、`shipbuilding.tick` は `cadence: { every: 1 }`）。Economy はそのたびに、行き先の市場の在庫と発注済みの量を1年分の需要から引き、足りない分を全ての市場への経路で探して、その場で発注する（`StrategicProcurement.handleShipbuildingDemand()` → `procureToReserve()`）。

- **1回の量が小さい。** golden の地図で、帆布の発注は1回0.01〜0.14単位だった。毎日の消費の分だけ不足が生まれ、それを毎日埋めにいくためである。
- **試みが多い。** 隊商が出ない時も毎日やり直す。golden の地図では、造船用の発注が1年に1047回試みられ、全て隊商が出なかった（川船が無い。[simulation-debug-commands.md](simulation-debug-commands.md) §16）。1回ごとに全ての市場への経路で候補を作り、取引を作り、経路の移動を計算する。
- **川の経路の荷の下限に届かない。** 蒸気以前の川の経路は、運賃が川船1隻を組む大工の賃金に届くまで発注しない（`belowRiverCargoMinimum`）。下限は帆布で約0.5〜1単位なので、毎日の小さな不足は下限に届かない。
- **同じ市場の造船所の需要を足していない。** 目標の蓄えは、知らせてきた造船所1つの1年分の需要で決まる。同じ市場に造船所が3つあっても1つ分しか備えない。
- **未充足の回数が日で数えられる。** 未充足の発注の `priorityCycles` は、生産の優先を1回ごとに0.1上げる（上限あり、`strategicProductionDemand.ts`）。冶金職は月に1回数えるが、造船は毎日数えるので、数日で上限に届く。

一方、造船は大仕事である。1つの造船所の仕事は年に2点（`SHIPYARD_BUILD_POINTS_PER_YEAR`）で、スループ（10点）は5年、キャラベル（25点）は12.5年、ガレオン（60点）は30年かかる。1隻の材料は船の型で決まり（`getMaterialsForWork()`、10点あたり Wood 15・Sails 2・Ropes 2・Tar 1。1点あたりの量は型によらない）、作っている途中でロスは無いので、起工した時に全量が分かるはずである。造船所も材料を毎日は使わず、0.5点（約3か月）ごとにまとめて市場から使う（`MATERIAL_REQUEST_WORK_POINTS`）。毎日発注する理由は無い。

ただし、今は**作っている途中で船の型が変わる**。`runShipyardTick()` は毎日の最後に、その日に選べる型を列に書く（`entry.shipClassId = targetClass.id`。コメントは「次の船体の型」だが、進んだ点 `progress` は0に戻さない）。技術が進むと、途中まで作ったスループがキャラベルになり、要る点が10から25に増え、残りの材料も増える。これでは起工した時に全量が分からない。

## 2. 方針

1. **型は起工した時に決める。** 船の型を選び直すのは、その船体の材料をまだ1度も市場から使っていない時（`progress === 0`）だけにする。`runShipyardTick()` の最後の `entry.shipClassId = targetClass.id` をこの条件の中に入れる。作っている途中で技術が進んでも、その船体は起工した時の型で仕上げる。国の造船所だけでなく商会の造船所自身の列も同じ扱いとする（D4）。
   - `pendingWorkPoints === 0` を条件にしてはならない。溜めた点は0.5点に届くまで毎日増え、船体を作り終えた tick に余った点も次の船体へ持ち越される（`advanceQueueWithMaterials()`）ので、ほとんど0にならない。
   - `progress === 0` の間に型が変わっても、溜めた点はそのまま使える。1点あたりの材料は型によらない（`getMaterialsForWork()`）ためである。`onComplete` の中で型を切り替える案は、ループの途中で `shipClass` を差し替える必要があり、採らない。
2. **船体ごとの材料の表。** 起工した時に、その船体の材料の全量が決まる。残りの量は「全量 − 進んだ点の分」で、いつでも計算できる（溜めた点 `pendingWorkPoints` の分は、まだ市場から使っていないので残りに入る）。
3. **月に1回、市場ごとにまとめて発注する。** 国・行き先の市場・品ごとに、そこで作っている国の造船所の分を足して、カレンダー月が変わる時（`context.calendarMonthsCrossed > 0`）に1回だけ発注する。冶金職（`requestMetallurgMaterials()`）と同じ月次の周期になる。
4. **先の期間の分をまとめて買う。** 発注する量は、これからの一定の日数（先の期間）の仕事に要る材料から、行き先の市場の在庫と発注済みの量を引いた分とする。
5. **川の経路の下限は、まとめる量を増やして満たす。** 先の期間の分では運賃が川船の賃金に届かない時は、今の船体の残りの量（在庫と発注済みを引いた分）までまとめる量を増やす。それでも届かなければ `belowRiverCargoMinimum` とする。
6. **止まった発注は次の月までやり直さない。** やり直しは月に1回の発注の時だけにし、不要になった `blocked` 発注もその時に掃除する。

## 3. 設計

### 3.1 Shipbuilding から Economy へ知らせること

毎日の `fmg:shipbuilding-strategic-procurement-demand`（1年分の需要）をやめ、月に1回、新しいイベント `fmg:shipbuilding-hull-material-outlook` で国の造船所の船体の材料の見通しをまとめて知らせる。

```ts
// Shipbuilding -> Economy。Good id は Economy が解決する（今の契約と同じ）。
interface ShipbuildingHullMaterialOutlook {
  source: "shipbuilding";
  hulls: Array<{
    burgId: number;
    stateId: number;
    destinationMarketId: number;
    shipClassId: string;
    /** 今の船体の残りの点（buildPointsRequired - progress。溜めた点 pendingWorkPoints は未消費なので引かない）。 */
    remainingWorkPoints: number;
    /** 1隻の点（buildPointsRequired）。Economy は Shipbuilding の船型定義を直接読めないため一緒に渡す。 */
    hullWorkPoints: number;
    /** 今の船体の残りの材料（溜めた点の分を含めて、まだ市場から使っていない量）。 */
    remainingMaterials: ShipbuildingMaterials;
    /** 1隻分の材料。今の船体を作り終えた後も同じ型を作り続けるとみなす時に使う。 */
    hullMaterials: ShipbuildingMaterials;
    /** 1年に進む点（今は SHIPYARD_BUILD_POINTS_PER_YEAR）。 */
    workPointsPerYear: number;
  }>;
}
```

- 知らせる時:
  - `shipbuilding.tick` で、カレンダー月が変わった時（`context.calendarMonthsCrossed > 0`）に1回（Fast-Forward で複数月進んだ時も1回）。
  - **新しい地図の開始時には知らせない。** 新しい地図の材料は初期在庫（`requestNewMapStock()`、[shipbuilding-industrial-policy.md](shipbuilding-industrial-policy.md) §4.6）が、国庫を使わず隊商も出さずに備える。生成の途中で発注すると、国庫の支出と隊商の出発が地図の生成に入り込む。最初の発注は、最初にカレンダー月が変わった時でよい。
  - **ロード直後（`fmg:world-loaded`）には知らせない。** セーブデータに既存の `ProcurementOrder` が保存されているため、ロードのたびに発注・国庫消費・`priorityCycles` の増加が起きるのを防ぐ。
- Shipbuilding は状態を増やさない。残りの点と残りの量は造船所の列（`ShipyardQueueEntry` の `progress`・`pendingWorkPoints`）から毎回計算する。
- 型を起工した時に決める（§2 の1）ので、今の船体の残りの量は作っている途中で増えない。

### 3.2 Economy が発注する量

国 `s`・行き先の市場 `m`・品 `g` ごとに、先の期間 `W` 日の量を次のように決める。

```
仕事の量(y, W)     = workPointsPerYear(y) × W / 365                       // 造船所 y の先の期間の点
今の船体の分(y, g) = remainingWorkPoints(y) > 0
                   ? remainingMaterials(y, g) × min(1, 仕事の量(y, W) / remainingWorkPoints(y))
                   : 0
次の船体の分(y, g) = max(0, 仕事の量(y, W) − remainingWorkPoints(y))
                   × hullMaterials(y, g) / hullWorkPoints(y)             // 次の船体を同じ型とみなす（D3）
要る量(W)          = Σ_y (今の船体の分(y, g) ＋ 次の船体の分(y, g))
発注する量         = 要る量(W) − 行き先の市場の在庫(g) − 発注済みの量(open・assigned・inTransit)
```

- `W`（先の期間）は、国ごとの方針の `targetReserveDays`（既定値 365日、`DEFAULT_POLICY.targetReserveDays`）を「何日分の仕事の材料を先に揃えるか」と読み替えて使う。新しい設定は作らない（D1）。
- `(stateId, destinationMarketId, goodId)` ごとにまとめて 1 回だけ `refreshOpenOrderPriority()` と調達を実行する。
- 発注する量が0以下なら発注しない。需要が満たされた組（発注する量が0以下）および見通し `hulls` に含まれなくなった組の古い `blocked` 発注（`purpose: "shipbuilding"`）は、冶金職の `pruneBlockedMetallurgOrders()` と同様に掃除する。
- 量が決まった後の候補の選び方・支払い・隊商は今と同じ（`procureUnits()`）。

### 3.3 川の経路の下限とまとめる量

蒸気以前（`isOneWayRiverCraftEra()`）の川の区間のある候補で、`運賃 × 発注する量 < 川船1隻の賃金`（`getRiverBargeWages()`）の時は、発注する量を次の順に増やす。

1. 運賃が賃金に届く量（`Math.ceil((川船1隻の賃金 / 1単位の運賃) * 100) / 100`。市場在庫の 2 桁丸め `rn(..., 2)` で下限を割らないよう切り上げる）。
2. ただし、上限は `max(0, 行き先の造船所の今の船体の残りの量の合計 − 行き先の市場の在庫 − 発注済みの量)` を超えない。出どころの使える量（`availableUnits`）も超えない。

増やした量でも届かなければ、その候補は飛ばして `belowRiverCargoMinimum` とする（今と同じ）。今の船体の残りまでしか増やさないのは、次の船体の型がまだ決まっていないためである。

golden の地図の例: スループを作る造船所1つの帆布の残りは最大2単位、下限は約0.5〜1単位なので、1隻の途中まではまとめて運べる。

### 3.4 やり直しと周期

- カレンダー月が変わった時の発注で、止まった発注（`blocked`）も含めてやり直し、不要になった `blocked` 発注は掃除する。日の途中ではやり直さない。
- その時に川船が無ければ、不足を記録して（`recordStrategicRiverShortfall()`）`noRiverBarge` とする。`shipbuilding.tick` は `economy` phase で `economy.foodCalendar` の後、月次決済マイクロタスク（`MONTHLY_SETTLEMENT_STEPS` → `Production.produce()` → `TransportAssetOrders.beginProductionCycle()` → `queueSimulationReplenishment()` → `takeRiverBargeTarget()`）の前に走るため、同じ月替わりの周期内で自然に輸送手段の補充より前になる。川船が注文され組み上がれば、次の月の発注で運べる。
- `priorityCycles` は月に1回だけ増える。冶金職と同じ「月次の生産の周期の数」になる。

### 3.5 隊商の側の無駄（全ての用途）

[simulation-debug-commands.md](simulation-debug-commands.md) §16 の提案の1と2はこの設計と別に入れる。

- `spawnStrategicProcurementWithReason()` は、輸送手段の容量の検査を経路の移動の計算（`bakeCaravanTravelLegs()`）より前に置く。
- `procureUnits()` は、川の区間のある候補で、出す市場に空いた川船が無ければ、取引と発注を作らずに不足を記録して `noRiverBarge` とする。ただし、本来 `notDomestic` や `notPermitted` で運べない経路のために川船を建造させないよう、取引可否の判定（`isDomesticTradePair()`・`isGoodTradePermitted()`）より後に置く（または `caravans.ts` 側に純粋な出発可否チェックを切り出して共通化する）。

## 4. 今の作りから変わること

| 項目 | 今 | この設計 |
| :--- | :--- | :--- |
| 船の型を選ぶ時 | 毎日（作っている途中でも変わる） | 起工する時だけ |
| 知らせる周期 | 毎日、造船所ごと | 月に1回、全ての国の造船所をまとめて |
| 知らせる量 | 1年分の需要（`annualMaterials`） | 今の船体の残りの点・残り材料、1隻の点・1隻分、1年の点 |
| 目標 | 造船所1つの1年分 × `targetReserveDays / 365` | 同じ市場の全ての造船所の、先の `W` 日の仕事の分 |
| やり直し | 毎日（不要な `blocked` が残る） | カレンダー月に1回（不要な `blocked` を掃除） |
| `priorityCycles` | 日の数 | 月次の生産の周期の数 |
| 川の経路の下限 | 量を増やさない | 今の船体の残り（在庫・発注済み除く）まで増やす |

- 型を起工した時に決めると、技術が進んでから大きな船が出るまでが遅くなる（作りかけの船体を仕上げてから）。今は、途中まで作った船体が大きな型に変わるので、大きな船が早く出る。商会の注文の船（`advanceMerchantHullOrder()`）はいつもスループで、余力の船（`advanceSurplusQueue()`）は作りかけの船体の型を変えない（コード中のコメントのとおり）。毎日選び直しているのは造船所自身の列（`ShipyardQueueEntry`）で、国の造船所と商会の造船所が同じ処理を通る。
- 初期在庫（`fmg:shipbuilding-initial-stock-request`、[shipbuilding-industrial-policy.md](shipbuilding-industrial-policy.md) §4.6）は変えない。
- 造船所の表示（Shipyards Overview の調達の状態、`getShipbuildingProcurementStatus()`）は今の問い合わせのまま使える。
- 保存: Economy・Shipbuilding とも新しい保存項目は要らない。毎月計算し直す。

## 5. 決めたこと

- **D1 先の期間 `W` の既定値 → 365日（現行の `DEFAULT_POLICY.targetReserveDays` を維持）。** 造船所1箇所の年間需要は Sails 0.4・Ropes 0.4・Tar 0.2 単位と小さく、365日分でも川の経路の下限（約0.5〜1.0単位）を下回る水準である。90日では輸送日数（最大 `maxProcurementDays = 90` 日）や川船建造待ちを吸収できない。既存の既定値を維持することで H0→H2→H3 の変化を純粋に比較でき、市場への滞留が問題になれば H2/H3 計測後に 180日へ縮める。
- **D2 届いた材料の置き場所 → 今は作らない（市場在庫のまま据え置き、Phase H4 は保留）。** 専用置き場は永続化・在庫台帳（`stockMoves.node`）・消費優先順・領土変更時の移管など設計コストが大きい一方、木材は自家伐採（`timberCellId`）が優先され他の材料も年間需要が小さい。H0〜H3 完了後の計測で、他者への流出による造船停止や市場価格の崩れが確認された場合のみ別設計として進める。
- **D3 次の船体の材料 → 次の船体を同じ型として数える（§3.2）。** 国の造船所は完成すれば即座に次を起工するため、今の船体の残りまでで止めると船体の変わり目で材料待ちが生じる。現行のレシピ（`MATERIALS_PER_TEN_BUILD_POINTS`）は1点あたりの材料比が船型によらないため、次の船体が上位の型に変わっても必要量の見込み違いは起きない（川の経路の下限による引き上げ上限だけを §3.3 のとおり今の船体の残りに抑える）。
- **D4 商会の造船所自身の列 → 商会の造船所も含める。** 余力の船（`advanceSurplusQueue()`）はすでに作りかけの型を変えない仕様であり、商会の造船所自身の列も同じ扱いにする方が自然で、`owner` ごとの分岐も増えずに済む。

## 6. 進める順

| Phase | 中身 |
| :--- | :--- |
| H0 | 計測: golden の地図で2年、試みの数・発注の量・届いた量・造船所の進み（完成した船体の数、材料待ちの日数）を記録する（今の作りの基準） |
| H1 | §3.5（隊商の側の無駄）。振る舞いは変わらず、`noRiverBarge` の時に取引を作らない |
| H1b | 造船所の型を起工した時に決める（§2 の1、D4: 国の造船所と商会の造船所の両方）。造船所の進みと完成した船体の型を H0 と比べる |
| H2 | §3.1・§3.2・§3.4（カレンダー月に1回、市場ごとにまとめた発注と不要な `blocked` の掃除）。`priorityCycles` の数え方の変化を生産の優先で確かめる |
| H3 | §3.3（川の経路の下限でまとめる量を増やす） |
| H4 | 保留（D2: 材料置き場は H0〜H3 の計測で実害が出た場合のみ別設計として進める） |

確かめること: H0 と同じ計測で、試みの数が減り、造船所の進みが落ちないこと（材料待ちの日数が増えないこと）。物とお金の収支の検査（`stockMoves.node`・`moneyAccounts.node`）が通ること。

## 7. Phase H0 の結果（2026-12-06）

記録: [shipyard-hull-orders-20261206.md](../analytics/shipyard-hull-orders-20261206.md)（計測のスクリプト [auditShipyardHullOrders.mts](/scripts/auditShipyardHullOrders.mts)、golden の地図を1日ずつ730日）。

- 国の造船所は3つ（国1・市場3、ガレオン）。2年で需要の知らせ2,190回、試み（`procureUnits()`）906回、1回の量0.05〜0.4単位。**隊商を出そうとした回数は0**で、試みは全て隊商の前で止まった（帆布 `belowRiverCargoMinimum` 450、タール `foreignPolicy` 456）。発注・届いた量とも0。
- 造船所の進みは各3.5点（4点まで進めるはず）。材料待ちは国の造船所で各61日（タール。市場3でタールが作られるまで）。完成した船体と、作っている途中の型の変化は0。
- 止まった発注の `priorityCycles` は2年で2,097。

§1 の数との違い:

- 1回の量は日々の消費ではなく「造船所1つの1年分 − 在庫 − 発注済み」で、在庫0の時に0.4単位（帆布）。§1 の「0.01〜0.14単位」「1047回全て隊商が出なかった」は荷の下限（`belowRiverCargoMinimum`）を入れる前の数である。今の問題は「1つ分の目標が下限に届かない」ことで、§3.2 の同じ市場の造船所を足すこと（3つで1.2単位）がまず効く見込み。
- この地図では H1（§3.5）と H1b の効き目は測れない（隊商の試みが無く、型も変わらない）。H1 は振る舞いが変わらないことの確認に使い、H1b は技術が進んで型が変わる地図を別に用意して確かめる。

## 8. Phase H1 の結果（2026-12-06）

| ファイル | 中身 |
| --- | --- |
| [caravans.ts](/src/extensions/economy/generators/caravans.ts) | 出発できるかを世界を変えずに判定する `checkStrategicDispatch()` を切り出した。判定の順は今までと同じで、取引可否（`isDomesticTradePair()`・`isGoodTradePermitted()`）の後に輸送手段の容量を見る。`spawnStrategicProcurementWithReason()` はこの判定を通してから経路の移動を計算する（`bakeCaravanTravelLegs()`） |
| [strategicProcurement.ts](/src/extensions/economy/generators/strategicProcurement.ts) | `procureUnits()` は取引を作る前に `checkStrategicDispatch()` を呼ぶ。出られなければ取引を作らず、川船が無い時は不足を記録して `noRiverBarge`、それ以外は今までどおり `noRoute` とする |
| [strategicProcurement.test.ts](/src/extensions/economy/generators/strategicProcurement.test.ts) | 川の経路で川船が無い時、取引も隊商も作らず、隊商の出発処理を呼ばずに、川船の不足を記録して `noRiverBarge` になること |

設計（§3.5）から変えたこと:

- **発注は作ってから捨てる。** §3.5 は「取引と発注を作らずに」としたが、発注は今までどおり作ってから捨てる（`discardOrder()`）。国庫の不足（`insufficientTreasury`）や出どころの在庫不足と同じ扱いで、発注の番号（`nextStrategicProcurementOrderId`）の進み方が変わらず、セーブの中身が H1 の前と同じになる。作らないのは取引（`Deal`）と隊商の出発処理である。

確かめたこと:

- `strategicProcurement`・`caravans`・`merchantTransportAssets` のテスト（60件）、物とお金の収支の検査（`stockMoves.node`・`moneyAccounts.node`）、`marketDebugCommands.node` が通った。
- golden の地図を730日進めた結果のハッシュ（`npm run sim -- --hash`）は H1 の前と同じだった。ただし H0 のとおり、この地図では隊商まで行く試みが無いので、効き目はこの地図では出ない。川船の無い経路を実際に通る確認は、発注の量が荷の下限を越える H2・H3 の計測で行う。
- `npm run test:sim-golden -- --env node` は day-0 から golden と違った。H1 の前のコミットでも同じで、golden ファイルが古いためである（この Phase では更新していない）。

## 9. Phase H1b の結果（2026-12-06）

| ファイル | 中身 |
| --- | --- |
| [shipyardQueue.ts](/src/extensions/shipbuilding/generators/shipyardQueue.ts) | `runShipyardTick()` の最後の `entry.shipClassId = targetClass.id` を、船体がまだ材料を使っていない時（`entry.progress` が0）だけにした。国の造船所・商会の造船所自身の列の両方（D4） |
| [shipyardQueue.test.ts](/src/extensions/shipbuilding/generators/shipyardQueue.test.ts) | 作りかけのスループは上の型が選べるようになってもスループのまま仕上がり、次の船体から新しい型になること |

- 船体を作り終えた tick に余った点は、次の船体の `pendingWorkPoints` に入り、`progress` は0のまま（材料は0.5点ごとにしか使わず、余りは0.5点に満たない）。そのため、完成した tick の終わりにも型を選び直せる。

確かめたこと（記録: [shipyard-hull-orders-20261206.md](../analytics/shipyard-hull-orders-20261206.md) §5）:

- golden の地図で、国1の外洋船体（`oceanGoingHulls`）を始めに `known` へ下げ、365日後に `adopted` へ上げて6年進めた。前は366日目に作りかけのスループ（1.5点）4隻分がガレオンに変わり、6年で完成した船体は0隻。後は型の変化が0回で、6年目にスループ4隻（国3・商会1）が完成し、続けてガレオンを起工した。
- 需要の知らせ、調達の試み（906回）、材料待ちの日数は前と同じだった（1点あたりの材料は型によらない）。
- 型の変わらない golden の地図（730日）の結果のハッシュは H1 の後と同じ。`shipbuilding` のテスト（98件）、物とお金の収支の検査（`stockMoves.node`・`moneyAccounts.node`）が通った。
- `shipbuilding` のテストには、変更前から未処理のエラーが出る（船体完成のイベントを軍事の `refreshFleetCapacity()` がテストの空の世界で受け取る。変更前19件、足したテストの分で20件）。この Phase では直していない。

## 10. Phase H2 の結果（2026-12-06）

| ファイル | 中身 |
| --- | --- |
| [shipbuildingMaterials.ts](/src/types/shipbuildingMaterials.ts)・[hostTypes.ts](/src/extensions/hostTypes.ts) | 見通しの型 `ShipbuildingHullMaterialOutlook`（船体ごとに `ShipbuildingHullOutlook`）と検査 `isShipbuildingHullMaterialOutlook()`。`ShipbuildingStrategicProcurementDemand` は初期在庫（`fmg:shipbuilding-initial-stock-request`）だけが使う |
| [shipyardQueue.ts](/src/extensions/shipbuilding/generators/shipyardQueue.ts) | `runShipyardTick()` から毎日の需要の知らせ（引数 `notifyStrategicProcurementDemand`）を外した。国の造船所の列から見通しを作る `getStateHullMaterialOutlook()` |
| [simulation.ts（Shipbuilding）](/src/extensions/shipbuilding/simulation.ts) | `shipbuilding.tick` は、造船所の1日を進めた後、`context.calendarMonthsCrossed > 0` の時に1回 `fmg:shipbuilding-hull-material-outlook` を送る。新しい地図の開始時とロード直後には送らない |
| [strategicProcurement.ts](/src/extensions/economy/generators/strategicProcurement.ts) | `handleShipbuildingHullOutlook()`（§3.2 の式で（国・市場・品）ごとに先の `targetReserveDays` 日の量を足し、在庫と発注済みを引いて1回だけ調達）。調達の後も不足が残らなかった組と、見通しに無くなった組の止まった造船用の発注を消す（`pruneBlockedShipbuildingOrders()`）。`procureUnits()` は満たせなかった量を返す。`handleShipbuildingDemand()`・`procureToReserve()` は外した |
| [simulation.ts（Economy）](/src/extensions/economy/simulation.ts) | 受け口を `fmg:shipbuilding-hull-material-outlook` に替えた |
| テスト | 見通しの中身（国の造船所だけ、残りの点と材料）、同じ市場の造船所を足して1回で買うこと、次の船体の分を数えること、満たされた組と無くなった組の止まった発注を消すこと |

設計から変えたこと・決めたこと:

- **止まった発注を残すのは、その月の調達の後もまだ足りない組だけ。** §3.2 の「発注する量が0以下の組」に加え、調達で全量を出せた組の古い止まった発注も消す。
- 見通しを送るのは、造船所の1日の仕事（材料を使う）の後。その日に使った分を引いた残りで数える。
- 計測のスクリプト（[auditShipyardHullOrders.mts](/scripts/auditShipyardHullOrders.mts)）は、無くなった関数を包まずに飛ばし、見通しの処理の回数を「知らせ」として数える。

確かめたこと（記録: [shipyard-hull-orders-20261206.md](../analytics/shipyard-hull-orders-20261206.md) §6）:

- golden の地図の2年で、試みは906回から20回、需要の処理の時間は47 msから2 msに減った。材料待ちの日数（国183）と造船所の進み（各3.5点）は H0 と同じ。
- `priorityCycles` は月に1回だけ増え、満たされた組の止まった発注が消える。そのため、H0 で上限に張り付いていたタールの生産の押し上げが無くなり、市場3のタールの在庫は4前後から0.2〜1に下がった。造船所の材料待ちは増えていない。
- 帆布は3つの造船所を足した1.2単位でも荷の下限（`belowRiverCargoMinimum`）に届かなかった。H3 で扱う。
- テスト: `strategicProcurement`・`strategicProduction`・`shipbuildingInitialStock`・`shipbuilding`・`extensionStateSlices`・`marketDebugCommands.node`・物とお金の収支の検査（`stockMoves.node`・`moneyAccounts.node`）、計147件が通った。

## 11. Phase H3 の結果（2026-12-06）

| ファイル | 中身 |
| --- | --- |
| [strategicProcurement.ts](/src/extensions/economy/generators/strategicProcurement.ts) | `procureUnits()` に `riverTopUpUnits`（その調達で買ってよい量の合計）。川の経路の候補が荷の下限に届かない時は、下限の量（`getRiverCargoMinimumUnits()`、川船1隻の賃金 ÷ 1単位の運賃を0.01単位に切り上げ）まで増やす。上限は候補の使える量と `riverTopUpUnits` の残り。届かなければ今までどおり `belowRiverCargoMinimum`。`handleShipbuildingHullOutlook()` は `riverTopUpUnits` に「今の船体の残りの材料の合計 − 在庫 − 発注済み」を渡す |
| [strategicProcurement.test.ts](/src/extensions/economy/generators/strategicProcurement.test.ts) | 今の船体の残りが下限より多ければ下限まで増やす（テストの世界に川船が無いので `noRiverBarge` で止まり、川船の不足を記録する）こと、少なければ増やさず `belowRiverCargoMinimum` のままのこと |

- 下限に届くかの判定は今までどおり「運賃 × 量 < 賃金」で行い、切り上げた量は増やす時だけに使う（切り上げた量で判定すると、下限ちょうどの量が止まる）。
- 冶金職の発注は `riverTopUpUnits` を渡さないので、今までどおり増やさない。

確かめたこと（記録: [shipyard-hull-orders-20261206.md](../analytics/shipyard-hull-orders-20261206.md) §7）:

- golden の地図（場面なし）は H2 と同じ数だった。帆布が下限に届かないのは量ではなく出どころの在庫のためで（どの市場も0.3単位ほど）、増やせる物が無い。
- 帆布の不足を下限より小さくし、市場4に帆布を置いた場面では、H2 は2年で0件、H3 は3件・2.79単位届いた。最初の月は増やした量で川船を求め（`noRiverBarge`）、川船ができた後に出た。国の造船所の材料待ちは増えていない（186 → 183）。商会の造船所の帆布待ちは21日増えた（理由の見立ては記録 §7.2）。
- テスト: `strategicProcurement`・`strategicProduction`・`caravans`・`merchantTransportAssets`・`marketDebugCommands.node`・物とお金の収支の検査（`stockMoves.node`・`moneyAccounts.node`）、計81件が通った。

残ったこと（この設計の外）:

- 止まった理由は、最後に見た候補の理由が残る。川船を待つ月が `belowRiverCargoMinimum` と記録されることがある。
- 輸送中の発注は行き先の市場の生産を押し上げないので、運んでいる間に行き先の在庫が減ることがある（§7.2 の商会の造船所の帆布待ち）。
- 商会の造船所（町35、市場2）は、どの Phase でもタールを待ち続けた（記録 §3 の6）。商会の造船所の材料は戦略調達の範囲外である。

次の作業: この設計の H0〜H3 は終わった。H4（材料の置き場所）は D2 のとおり保留し、上の「残ったこと」で実害が確かめられた時に別の設計とする。
