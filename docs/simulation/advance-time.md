# Advance Time: 時間経過シミュレーション仕様

本ドキュメントは、Tools タブの Advance Time ボタン（年/月/日）と `window.fmg.actions.advanceTime()` を起点とする
ゲーム内時間経過の仕組みと、それにフックする各拡張機能のティック処理をまとめた仕様書です。
基盤は `docs/plan/shipbuilding.md` の Phase 0 で年単位の仕組みとして導入され、`docs/plan/military-movement.md` と
`docs/plan/military-time-advance-review-findings.md` の作業で日/月単位の粒度に拡張されました。

## 0. 全体像

時間を進める経路は2つあります。

**UIボタン経由（日次ループ、`runTimeSimulation`）**

```
ユーザーが Tools タブの Advance Time（年/月/日いずれかのボタン）をクリック
  → CustomEvent "react-tool-action"（detail: { action: "advanceTimeButton", years, months, days }）
  → src/controllers/tools.ts のディスパッチャ → runTimeSimulation(years, months, days)
  → src/generators/timeEngine.ts の runTimeSimulation()
      1. 年/月/日の合計を「経過日数」に換算（うるう年考慮）
      2. requestAnimationFrame ループで advanceTime(0, 0, 1) を1日ずつ繰り返し呼ぶ
      3. useTimeSimulationState（Zustand）に進捗を反映、stopRequested で中断可能
```

**プログラム経由（一括、`window.fmg.actions.advanceTime`）**

```
window.fmg.actions.advanceTime(deltaYears, deltaMonths?, deltaDays?)  // app.ts で advanceTime を直接バインド
  → advanceTime() を1回だけ呼ぶ（日次ループを経由しない）
```

E2E テストやスクリプトからの一括操作はこちらを使う想定。UIボタンは日次ループを通すため、日単位で解決される
tick フック（森林回復・造船・軍事シミュレーション等）が「1年分を1回で処理する」のではなく「365回、1日分ずつ処理する」
点が一括呼び出しと異なる（§6参照）。

`advanceTime(deltaYears, deltaMonths, deltaDays)`（`src/generators/timeEngine.ts`）本体の処理:

1. 全国家の連隊の `actionStatus` を `"waiting"` にリセット
2. `simulationContext.currentYear`/`currentMonth`/`currentDay` を更新（月末繰り上げ・うるう年を考慮した日付演算）
3. `simulationContext.tickCount` をインクリメント（**options への mirror はしない** — ライブ時計の正は simulationContext のみ）
4. `simulateDemographics()` を実行（人口動態）。Economy 有効時は都市妊娠の birth-floor provider（`src/generators/birthModifiers.ts`）が due を下限として出生に反映する — **demography が economy.tick より先**なので mutation はここで行う
5. 登録済み simulation systems を実行（`economy.tick` 等）
6. `fmg:time-advanced` / `fmg:simulation-updated` を dispatch
7. 開発ビルドでは `useDebugSnapshotState` にスナップショットを追加（デバッグ用）
8. （UIボタン経由の場合はループ完了時に1回だけ、プログラム経由の場合は `advanceTime()` 呼び出し完了時に1回だけ）`fmg:time-advance-completed` を dispatch — §3参照

## 1. State層: `SimulationContext`

- 定義: `src/context/simulationContext.ts`
- フィールド: `currentYear: number`, `currentMonth: number`（1-12）, `currentDay: number`（1-31）, `era: string`,
  `tickCount: number`, `intelligence: Record<number, Record<number, IntelligenceReport>>`（Nobility拡張のespionage-generator.tsが書く諜報推定値）,
  `strategicGoals: Record<number, StrategicGoal[]>`（Nobility拡張のstrategic-planner.tsが書く国家ごとの戦略目標）
- `WorldContext` の4つ目のカテゴリとして独立している理由（`AGENTS.md` にも明記）:
  `worldContext.options.year`/`era` はマップ生成パラメータの静的な値であり、`SimulationContext` は
  セッション中に `advanceTime()` の呼び出しごとに反復して変化する「生きた時計」である。P2-10 以降は
  両者を advance ごとに mirror せず、ライブ日付の唯一の正は `simulationContext` である。
- `intelligence`/`strategicGoals` はNobility拡張のドメインデータだが、`advanceTime()`と同じ「tickごとに変化する生きた状態」という性質からここに同居している（AGENTS.mdの定義通り）。

## 2. Generator層: `src/generators/timeEngine.ts`

| 関数 | 説明 |
| :--- | :--- |
| `registerTimeTickHook(fn)` | `advanceTime()` 呼び出しごとに `fn(deltaYears, deltaMonths, deltaDays)` を実行するフックを登録する。セッション中永続（unregister なし）。拡張は `api.isExtensionEnabled()` でガードすること。 |
| `initSimulationClock()` | `worldContext.options.year`/`month`/`day`/`era` から `simulationContext` を再構築し、`tickCount` を 0 にリセットする。**マップ生成完了時**（`src/main.ts`）と**マップ読込完了時**（`src/io/load.ts`、`fmg:reinitialize-map-layers` 処理後）に呼ばれる。 |
| `syncSimulationClockFromOptions()` | `tickCount` はそのままに `currentYear`/`currentMonth`/`currentDay`/`era` だけを `worldContext.options` から再同期する。Options の Generation タブで Year/Era をユーザーが編集した際に呼ばれる。 |
| `advanceTime(deltaYears, deltaMonths=0, deltaDays=0)` | §0参照。3引数とも0以下ならno-op。 |
| `runTimeSimulation(targetDeltaYears, targetDeltaMonths, targetDeltaDays)` | 3つの引数を合計日数に換算し、`requestAnimationFrame` ループで `advanceTime(0, 0, 1)` を1日ずつ呼ぶ。`useTimeSimulationState`（Zustand）で多重起動を防止し進捗・中断を管理する。 |
| `isLeapYear(year)` / `getDaysInMonth(year, month)` | 日付演算のユーティリティ。 |

## 3. イベント契約

| イベント名 | detail | 発火元 | 用途 |
| :--- | :--- | :--- | :--- |
| `fmg:time-advanced` | `{ deltaYears, deltaMonths, deltaDays, currentYear }` | `advanceTime()` | 差分ベースの購読者向け。日単位（`runTimeSimulation()`のUIループでは1フレームで処理した日数チャンク単位）で発火するため、1回の Advance Day/Month/Year 操作中に複数回発火しうる。 |
| `fmg:time-advance-completed` | `{ currentYear, currentMonth, currentDay, era }` | `advanceTime()` / `runTimeSimulation()` | **1回のトップレベル advance 操作**（Advance Day/Month/Year ボタン1クリック、または `window.fmg.actions.advanceTime()` の1呼び出し）につき正確に1回だけ発火する完了シグナル。内部で何日に展開されたか・何回 `fmg:time-advanced` が発火したかに関わらず1回。失敗（例外）で終わったバッチでは発火しない。「ユーザー操作1回につき1レコード」が欲しい購読者（例: Economy拡張の Balance History スナップショット、`src/extensions/economy/controllers/balance-history.ts`）向け。 |
| `fmg:simulation-updated` | `{ currentYear, currentMonth, currentDay, era }` | `advanceTime()` / `initSimulationClock()` / `syncSimulationClockFromOptions()` | UI（カレンダーオーバーレイ、ToolsTab 表示）の再描画トリガー。currentYear/era が変わりうる**全ての**経路で発火する。 |
| `fmg:generate-post-core` | なし | `src/main.ts`（コア生成完了後） | 拡張機能がマップ生成データを元に自身のデータを生成するタイミング。Shipbuilding/Economy/Nobility が購読。 |
| `fmg:shipbuilding-ship-completed` | `{ burgId, stateId, owner, shipClassId }` | `src/extensions/shipbuilding/generators/shipyardQueue.ts` | Military 側の `navalTechBonus.ts` が購読し、国家所有の完成船数に応じた海軍技術ボーナスを蓄積する（拡張間の直接 import を避けるイベント経由連携の例）。 |
| `fmg:shipbuilding-log-harvested` | `{ cellId, burgId, amount, deltaYears }` | `src/extensions/shipbuilding/generators/logging.ts` | Economy拡張がWood産出係数を減衰させるトリガー。 |

## 4. UI表示

- **常時表示カレンダーオーバーレイ**（マップ右上固定）: `src/renderers/draw-calendar.ts` の `drawCalendar()`。`fmg:simulation-updated` 受信時に再描画。
- **Tools タブ Simulation セクション**（`src/ui/components/tabs/ToolsTab.tsx`）: 年/月/日それぞれ個別に数量を指定して進める3つのボタンがあり、いずれも `react-tool-action`（`advanceTimeButton`）経由で `runTimeSimulation()` を呼ぶ。実行中は `useTimeSimulationState` の進捗・中断ボタンを表示する。

## 5. Year/Era 初期値とロック機構

- Options > Generation タブの「Year and era」は `useOptionsState`（Zustand）の `year`/`era` フィールド
- 入力すると `updateOptionAndLock()`（`GenerationSettingsTab.tsx`）が自動的に `lock(id)` を呼び、`localStorage[id]` に値を保存する
- マップ再生成時、`generateEra()`（`src/controllers/options.ts`）が `stored("year")`/`stored("era")` を見て、ロックされていなければ乱数で再生成する
- ロックされている Year/Era は再生成後もそのまま維持され、`initSimulationClock()` がそれを読むことで
  シミュレーションの開始年がロックされた値になる

## 5.1 パフォーマンス調査（Advance Year）

1 年進行時の周期別コストとホットスポットは  
[`docs/analytics/advance-year-performance.md`](../analytics/advance-year-performance.md) を参照。  
再現: `npm run perf:advance-year`（`scripts/benchmarkAdvanceYear.ts`）。

## 6. 各拡張機能の tick フック一覧

すべて `registerTimeTickHook(fn)` で `(deltaYears, deltaMonths, deltaDays)` の3引数を受け取る。UIボタン経由の
日次ループは `advanceTime(0, 0, 1)` を繰り返すため、**`deltaYears` は常に `0`** になる — 年ベースの処理だけを
見るフックはこれで実質的に無効化されてしまう既知の落とし穴があった（`docs/plan/military-time-advance-review-findings.md` §1.3）。
現在は全てのフックが `effectiveDeltaYears = deltaYears + deltaMonths / 12 + deltaDays / 365.2425` を自前で
計算し、どの経路（一括呼び出しでも日次ループでも）でも正しく進行するようになっている。

| 拡張 | フック内容 | ファイル |
| :--- | :--- | :--- |
| Shipbuilding | `runLoggingTick`（伐採量計上） → `runShipyardTick`（造船キュー進行・技術ポイント蓄積） → `checkForeignInterference`（外国干渉フレーバーログ） → `refreshShipyardsOverviewIfOpen()`。マップ再描画は tick 内の `draw*` ではなく `writer.markChanged(extension.*)` → RenderCoordinator → `registerDrawLayerHook`（P2-12）。全て `effectiveDeltaYears` を使用。 | `src/extensions/shipbuilding/index.ts` |
| Economy | `registerSimulationSystem("economy.tick")`: 森林回復、農業・技術投資、キャラバン、年次雇用、暦月をまたいだ数の記録（`economy.foodCalendar`）。月の食料・生産・税は tick でなく月次決済 `production.settle` の段（[monthlySettlement.ts](../../src/extensions/economy/monthlySettlement.ts)、§6.1）、**妊娠ストックは demography 側 birth-floor provider が所有**（economy.tick は provider 有効時 mutation しない）。詳細は [urban-housing-system.md](../plan/urban-housing-system.md)。 | `src/extensions/economy/index.tsx` |
| Nobility | `Characters.advanceAge` → `assignOfficers`/`assignProvinceLords` → （月初）`Mobilization.conscript` → `Espionage.generate()` → `Military.updateDynamic()` → `advanceAllRegimentMovement()` → `refreshCharactersOverviewIfOpen()`。`autonomous` では月初の `StrategicPlanner.evaluatePlans()`、戦略目標の生成・緊張進行・包囲、小競り合い、戦略目標への進軍、進軍中の占領・略奪も実行する。`playerDirected` では `State.conflictAuthorizations` に保存されたユーザー認可済みの国家ペアに限って同じ紛争経路を実行する。認可のない国家間では経済・人口・人物・徴募の時間進行だけが進む。 | `src/extensions/nobility/index.tsx` |
| Military | 直接の tick フックは**持たない**（core generatorのため、代わりにNobility拡張のtick hookから `Military.updateDynamic()`/`advanceAllRegimentMovement()` が呼ばれる）。`fmg:shipbuilding-ship-completed` イベント経由で `navalTechBonus.ts` にボーナスが蓄積されるのみで、実際に艦隊数へ反映するには `Military.generate()` の**手動**再実行（`bordersChanged`時にNobility拡張が呼ぶか、Toolsの regenerate ボタン）が必要。 |

### 6.1 経済の新しい処理を足す時の決まり（時の数え方）

経済の処理は、周期ごとに置き場所と数え方が決まっている
（[advance-time-economy-pipeline.md](../plan/economy/advance-time-economy-pipeline.md) Phase 6）。

| 周期 | 置き場所 | 数え方 |
| :--- | :--- | :--- |
| 月次 | [monthlySettlement.ts](../../src/extensions/economy/monthlySettlement.ts) の `MONTHLY_SETTLEMENT_STEPS`（生産の中なら `PRODUCTION_CYCLE_STEPS`）に段を足し、[monthlySettlement.test.ts](../../src/extensions/economy/monthlySettlement.test.ts) の順序の一覧も直す | 1 回の決済 = 1 暦月。決済する月は段に渡る `month`（1〜12）を使う。生産の段では `getSettlementMonth()` が決済する年と月を返す（決済の外では null）。季節と支払いの月は `getEconomicMonth()` で読む。月に 1 回だけの仕事の鍵は `getSettlementRunMonth()`。`getSimulationMonth()` のまま残した箇所と理由は [計画書](../plan/economy/advance-time-economy-pipeline.md) §9。Advance の終わった日の `currentMonth` は使わない |
| 四半期 | 同じ一覧の段に `when`（`month % 3 === 0`）を付ける | 同上 |
| 年次 | [tickSystemIds.ts](../../src/extensions/economy/tickSystemIds.ts) の年次の system の中 | `settleAnnualOnce(ANNUAL_GATE.…)`（[annualGates.ts](../../src/extensions/economy/context/annualGates.ts)）。保存されるので、読み込み直しても年に 1 回 |
| 日次 | [tickSystemIds.ts](../../src/extensions/economy/tickSystemIds.ts) の日次の system の中 | 経過日数 `effectiveDays` に比例させる。途中の端数は `cadencePhase`（保存される）に持つ |

- 月次の段には、動かしてよいお金の口座と在庫を `moves` に書く（書かない段は何も動かせない）。宣言外の動きは決済報告の `undeclaredMoves` に出て、[settlementReport.node.test.ts](../../src/simulation/settlementReport.node.test.ts) が失敗する。テストを通すために宣言を足す前に、その段がその口座を動かしてよいかを確かめる。
- `cadence.every` を周期に使わない（登録に要る値は常に `{ every: 1 }`）。数えるのは暦日でなく `advanceTime()` の呼び出し回数で、1 回で何日進んだかによって年あたりの回数が変わる。
- `currentDay === 1` は使わない。まとめて進めて 1 日を通り過ぎると、その月の処理が抜ける。月をまたいだ数は `SimulationStepContext.calendarMonthsCrossed` で分かる。core の人口動態と Nobility には今もこの書き方が残っている（歴史モードの刻みは必ず 1 日に止まるようにして合わせている）。経済には増やさない。
- 月次の処理を tick system の中に直接書かない。決済（`production.settle`）は、月をまたいだ日の全 system（造船・政治・軍事・finalize）が終わった後に回る。
- 食料の段（群 `foodCalendar`）の乱数は `economy.foodCalendar` の系列、その後の段は `economy.productionSettlement` の系列を使う。
- Fast-Forward では食料の段だけを月ごとに本当に回し、残りの月次の段は `applyFastForwardEconomySettlement()` に替わる。月次の段を足したら、Fast-Forward で要るかを決める。

## 7. 決定性（シード再現性）

Nobility拡張のtickフック内の乱数（小競り合いの損耗率、諜報の誤差、包囲戦の奇襲判定など）は `AppServices.rng`
（`src/context/appServices.ts`）を使う。マップ生成時に呼ばれる `setSeed()`（`src/main.ts`）で `initRng(seed)` が
`appServices.rng` を専用の Alea ストリームで再シードし、これは**グローバルな `Math.random`（マップ生成そのものが
使う、こちらも同じタイミングで再シードされる）とは独立したストリーム**になる。分離している理由: UIのID生成や
オートセーブなど、シミュレーションと無関係な箇所でも `Math.random()` が呼ばれることがあり、それらがグローバル
ストリームの状態を消費してしまうと、同じシードで再読み込みしても tick フックの乱数列が再現されなくなる
（`docs/plan/military-time-advance-review-findings.md` §2.1）。tick フック内で新たに乱数が必要になった場合は
`Math.random()` ではなく `appServices.rng.rand()`/`.P()` 等を使うこと。

ストリーム位置そのものは `SimulationContext.rng`（algorithm / seed / Alea engine state）として simulation slice に
保存され、`.fmg` archive の round-trip と `world.replace` で復元される（`src/runtime/simulationRng.ts`）。
`simulation.advance` の commit ごとに live PRNG が slice へ同期され、変化時は `simulation.rng` topic が publish される。
旧 archive で `rng` が欠落している場合は map seed から初期位置を materialize する。

### 7.1 Headless day step（テスト / batch 用）

UI の `runTimeSimulation`（rAF + Zustand 進捗）とは別に、`src/runtime/simulationRunner.ts` が renderer 非依存の
test surface を提供する。

| API | 意味 |
| :--- | :--- |
| `stepDay()` | 1 暦日を 1 commit で進める |
| `runLegacyDaily(n)` | UI 日次経路と同じく `advance(0,0,1)` を n 回 |
| `advanceLegacyBulk({ years, months, days })` | public `advanceTime` と同じ 1 回 bulk commit |
| `notify: false` | DOM イベント無しで `simulation.advance` のみ実行 |

互換期間中は daily と bulk の `tickCount` / hook 回数 / RNG 消費が異なり得るため、両経路を characterization test で固定する。

## 8. 生存中データの UI 更新パターン（in-place mutation + refresh）

`pack.characters` や造船キューなどは tick のたびに**参照はそのまま**でオブジェクトの中身だけが変異する
（`AGENTS.md` の「Object In-place Mutation Constraint」に従うため）。React はオブジェクトの中身の変化を
検知できないため、開いたままのダイアログは何もしないと古い値を表示し続ける。本実装では 2 パターンを使い分けている。

- **パターン A（Shipyards 方式）**: 専用 Zustand ストア（`shipyardsOverviewState.ts`）に描画用の「行データ」を
  都度コピーして保持し、tick 後に再構築して `setState()` する。ダイアログはそのストアだけを購読する。
  行データの導出ロジックが複雑な場合や、フィルタ/ソート対象が複数ダイアログにまたがる場合に向く。
- **パターン B（Characters Overview 方式）**: 既存の UI 状態ストア（`nobilityUiState.ts`）に軽量な
  `refreshToken: number` カウンターを追加し、tick 後に `bumpRefreshToken()` するだけ。ダイアログ側は
  `useMemo` の依存配列に `refreshToken` を加えることで、`characters` 配列参照は同じでも再計算を強制する。
  既存のフィルタ/ソートロジックをそのまま使い回せる場合に向く、より低コストな選択。

どちらのパターンも、tick フック側で「ダイアログが開いているときだけ」処理するガード
（`refreshXxxIfOpen()`）を通す。閉じている間は無駄な再計算を行わない。

## 9. 既知の制約・today's scope 外

- **Military.generate()は毎tick再実行されない**: 艦隊数・部隊構成の完全な再計算は `bordersChanged`（都市陥落等）発生時、または Tools の Military regenerate ボタンでのみ走る。日常の移動・自然回復・死亡連隊の掃除は `advanceAllRegimentMovement()`/`Military.updateDynamic()` が毎tick処理するため、これは「Advance Timeに何も追従しない」という意味ではない点に注意（旧版の本ドキュメントの記述は誤り）。
- **連隊の攻撃アニメーション中のロック**: `regiment-editor.ts` の手動攻撃クリックは、d3トランジション（約1秒）完了後に `Battle` インスタンスを生成する。この間にAdvance Timeが割り込んで対象連隊が消えることを防ぐため、`src/generators/battleLock.ts` が該当連隊を一時的にクリーンアップ対象から除外するロックを提供する（`docs/plan/military-time-advance-review-findings.md` §1.6）。
- **Nobility の死亡・後継者システムと役職の「席替え」**:
  現在 `Characters.advanceAge()` は年齢加算と外見/武勇の漸減のみを行っていますが、今後は**健康状態・老衰・病気による死亡**判定が追加されます。
  役職者が死亡または辞任した場合、後任を選ぶ処理が走ります。この時、単に新規キャラクターを生成するだけでなく、政権中枢の**ベテラン役職者が空いた椅子の「旨味」を評価して鞍替えする（Musical Chairs）**ロジックが発動します。ベテランの鞍替えにより、新規生成されたキャラクターが排除されたり、連鎖的な役職交代が発生するダイナミックな政争がシミュレートされる予定です。また、血縁者への継承システムも導入されます（詳細は `docs/plan/characters.md` 参照）。
- **Economy を生成後にトグルで有効化するとクラッシュする既知のバグ**が別途あり、本仕様とは無関係だが
  Advance Time 周りの検証中にたびたび遭遇するため注記しておく（Economy 側の将来的な書き直しで対応予定）。
