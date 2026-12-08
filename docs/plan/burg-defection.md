# 町の離反（自治と寝返り）

状態: 設計中（2026-12-09）。決めること1〜6は決めた（§8。1・2・4・6はユーザーの決定、3・5は案のまま）。次は D1 の実装

## 1. 目的

- [famine-relief-and-discontent.md](famine-relief-and-discontent.md) §4.8 の一揆（`burg.unrestStage` = `uprising`）は、為政者が施しか減免（決めること17）で応えないと収まらない。不満が長引いた町が、国から離れる道を作る（ユーザーの決定、2026-12-09）。
- 離れ方は2つとする。
  - **自治:** 町と近郊が国から外れ、国を持たない町になる。国へ税を納めないので、為政者の減免と同じ状態に自分たちで至る。
  - **寝返り:** 元の国と敵対し、食べ物に余裕のある隣の国を引き込み、その国の領土として編入してもらう。
- 離反は、元の国が取り戻そうとすることで、内乱・戦争・領土の変更へ広がる。広がりは、今ある戦争と征服の仕組みに乗せる。

### 非目的

- シミュレーションの中で新しい国を作ること（§2.2）。自治の町は国を持たない町として扱う。
- 反乱軍を地図の軍勢（regiment）として出すこと。
- 首都の離反。首都の一揆は続くだけとする。

## 2. 今ある仕組み

### 2.1 町と土地の持ち主が変わる道

| 道 | 場所 | 中身 |
| --- | --- | --- |
| 征服 | [localDefense.ts](../../src/extensions/nobility/generators/localDefense.ts) `captureBurg()` | `burg.state` と町のセルの `cells.state` を勝った国に変え、`burg.stateHistory` に足す。初めての征服では `applyConquestDisruption()`。近郊のセル・州・国の集計は変えない |
| 国を持たない町の編入 | [independentBurgIncorporation.ts](../../src/generators/independentBurgIncorporation.ts) `advanceIndependentBurgDiplomacy()` | 毎年1月、隣の国が国を持たない町（`burg.state === 0`）に編入を持ちかける。可決すると `applyBurgIncorporation()` が町のセルと `burg.state` を変え、自治の様子（`independentGovernance.autonomyStatus` = `protectorate`・`tributary`）を残す（[neutral-burg-incorporation.md](neutral-burg-incorporation.md)） |
| 辺境の編入 | [frontierIncorporation.ts](../../src/generators/frontierIncorporation.ts) | 持ち主の無いセルを国に入れ、`recomputePoliticalAggregates()` で国と州の集計を作り直す。集計を作り直すシミュレーションの道はこれだけ |

### 2.2 国を作る道

シミュレーションの中には無い。国と州の編集画面（`addState()`、`declareProvinceIndependence()`）だけが国を足し、外交の行・名前・色・紋章・集計を作る。Economy・Nobility・Characters の国の値（国庫・為政者など）は作らない。

### 2.3 戦争

- 外交の表（`state.diplomacy[other]`）が `Enemy` の国どうしが戦う。宣戦の関数は無い。
- 戦略の計画（[strategic-planner.ts](../../src/extensions/nobility/generators/strategic-planner.ts)）が、国ごとに目標の町と緊張（`strategicGoals[stateId]`）を持ち、緊張が100で両国を `Enemy` にして包囲へ進む。目標の町の `stateHistory` に自国があると、もともと自国の町として戦争の動機が強まる（`historicallyOwn`）。
- 講和と領土の返還は無い。外交の関係が時間で和らぐだけである。

## 3. 史実の目安

- 中世・近世の都市や村が、領主に背いて隣の君主に付く（寝返る）ことは多い。フランドルの都市は百年戦争でイングランドに付いた。国境の村や城が凶作や重税で隣の領主に付く例も多い。
- 自治: 都市が領主から自治を勝ち取る（コミューン運動）、または事実上の自治になる。後に王や領主に特権を認めさせて戻ることもある（保護・朝貢に近い）。
- 日本の一揆が国を持つ例として、加賀の一向一揆（1488〜1580年）は守護を倒して約90年自治を続けた。
- 元の領主は取り戻そうとし、隣の君主はそれを口実に戦う。

（文献の確かめは P5 の仮値の確認と一緒に行う。）

## 4. 設計（案）

### 4.1 流れ

税の期ごと（`taxes:burgUnrest` の後）に、一揆の町ごとに次を見る。

1. 一揆の段に `DEFECTION_MONTHS`（12か月、決めること1）以上いる。
2. 町が国の首都でない。
3. 為政者がこの12か月に施しも減免もしていない（慈悲で折れる為政者の町は離れない）。

満たせば、寝返り先（§4.3）を探す。あれば寝返り、無ければ自治（§4.2）。毎月ではなく、満たした月に1回だけ決める。

### 4.2 自治

- 町と近郊（[burgHinterlands.ts](../../src/extensions/economy/generators/burgHinterlands.ts) §4.4 の近郊）のセルを `cells.state` = 0 にし、`burg.state` = 0 にする。`burg.stateHistory` に元の国を残す。
- `burg.independentGovernance` を作る。
  - `form`: `free_commune`（仮）
  - `autonomyStatus`: `full_independent`
  - 派閥: 元の国へ戻る派と独立派
  - 元の国への姿勢: `hostile`
- 国を持たない町は国の税の外にあるので、税は自然に払わなくなる。
- 元の国は、今の国を持たない町の編入（毎年1月）で、保護国・朝貢として取り戻せる。自治の様子は「税の減免や自治が保証される」形で戻る（neutral-burg-incorporation.md §4 のルートA）。
- 元の国の戦略の計画は、`stateHistory` から、この町を取り戻す目標にできる（武力で取り戻す道。ルートB の最後通牒は今は呼ばれていない。決めること4）。

### 4.3 寝返り

- 候補は、町の近郊が接するか、町から3セル以内に陸がある国（P3 の国境の道、`getForeignViews()` の重み0.6以上）。
- 次を満たす国だけを選ぶ。
  - 元の国との外交が `Enemy`・`Rival`・`Suspicion` のどれか（決めること2。同盟・友好・中立の国には寝返らない）。
  - 食べ物に余裕がある: 凶作の段が `calm`・`watch`、かつ町の市場か国の市場に売れる穀物（`sellableGrain()`）がある（決めること3）。
- 候補が複数なら、重み × 食べ物の余裕の大きい国を選ぶ。
- 町と近郊のセルをその国へ移す（`captureBurg()` と同じく `stateHistory` に残す）。征服ではないので `applyConquestDisruption()` は呼ばない。
- 元の国と寝返り先の外交を直ちに `Enemy` にする（決めること4）。寝返りの受け入れを敵対の行いとみなす。元の国の戦略の計画は、`historicallyOwn` の動機でこの町を取り戻しに行く。

### 4.4 離反の後

- 段（`unrestStage`）と救済の不足（`reliefGrievance`）を消す。不満は、寝返り先では半分にする（仮）。自治では、そのままにして今の決まりで減らす。
- 国と州の集計（`state.urban`・`state.rural`・`state.burgs`・面積）を、辺境の編入と同じ `recomputePoliticalAggregates()` で作り直す。
- 州（`cells.province`）は、寝返りでは寝返り先の最も近い州に、自治では0にする（決めること5）。
- 町の金庫・町の家の財布・市場は、町と一緒に移る（お金は動かさない）。
- 地図の描画: `map.politics`・`map.settlements` を出す。
- 記録: 議会の記録（`appendCouncilLog()`）を元の国と寝返り先に、出来事 `fmg:burg-defection`（`{ burgId, fromStateId, toStateId, kind }`）。

### 4.5 内乱・戦争への広がり

- 寝返りは、元の国と寝返り先の戦争になる（§4.3）。
- 自治は、元の国が平和的に取り戻すか、戦略の計画で武力で取り戻すかになる。
- 一つの国で離反が続く時を内乱とみなし、今の内乱の仕組み（[coupAftermath.ts](../../src/extensions/economy/generators/coupAftermath.ts)）につなぐ（決めること6、D1 で入れる）。
  - 入る条件: 過去12か月に離反した町が、12か月前の国の町の3割以上（仮）。町が3つ未満の国は数えない。
  - 入った時: `state.civilUnrest` を真にし、正統性（`coupLegitimacy`）を40（仮）まで下げ、国の軍の不満（`militaryDiscontent`）を20（仮）上げる。議会の記録と出来事 `fmg:coup-civil-unrest` は今の形に合わせる。
  - その後は今の決まりで進む。正統性が低く軍の不満が高ければ内乱が深まり（`tickCoupLegitimacyAndUnrest()`）、軍の不満は債務のクーデター（`debtCoup.ts`）の元になる。正統性の戦争（`legitimacyWar.ts`）は、今の条件のとおり、僭称者（前のクーデターで退いた為政者）がいる時だけ起きる。離反から新しい僭称者は作らない。
  - 正統性が戻れば（65以上）、今の決まりで内乱は収まる。

## 5. 設定

| 設定 | キー | 新しい地図での既定値 | 中身 |
| --- | --- | --- | --- |
| 町の離反 | `fmg-burg-defection` | オフ | 強訴と一揆（`fmg-burg-uprisings`）がオンの時だけ働く。オフでは一揆は続くだけ |

## 6. 保存データ

| 値 | 中身 | 古い保存データ |
| --- | --- | --- |
| `burg.stateHistory` | 今のまま。離反の前の国を足す | 今のまま |
| `burg.defection` | `{ year, fromStateId, kind: "autonomy" \| "defection" }`。最後の離反 | 無ければ離反無し |
| `burg.independentGovernance` | 今のまま。自治で作る | 今のまま |

## 7. 進め方

| Phase | 中身 | 終わりの条件 |
| --- | --- | --- |
| D1 | §4.1〜§4.5 の自治と寝返り、内乱へのつなぎ、設定、集計の作り直し | 場面の地図で、一揆の町が自治か寝返りで国を離れ、税と集計が合う。離反の多い国が内乱に入る |
| D2 | §4.5 の戦争への広がりの確認（元の国が取り戻しに行くか） | 場面の地図で、元の国が寝返った町を取り戻す目標を持つ |

D1 は [famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P5（計測と一揆の設定の既定値）の前に行う。

## 8. 決めること

2026-12-09 に決めた。

| # | 項目 | 決定 | 反映した節 |
| --- | --- | --- | --- |
| 1 | 離反に入る条件 | 一揆の段に12か月。首都を除き、為政者がこの12か月に施しも減免もしていない町（ユーザーの決定） | §4.1 |
| 2 | 寝返り先の敵対の度合い | `Enemy`・`Rival`・`Suspicion`（ユーザーの決定） | §4.3 |
| 3 | 寝返り先の食べ物の余裕 | 凶作の段が `calm`・`watch` で、売れる穀物がある（案のまま） | §4.3 |
| 4 | 寝返りの後の外交 | 直ちに `Enemy`（ユーザーの決定） | §4.3 |
| 5 | 寝返った近郊の州 | 寝返り先の最も近い州に入れ、自治では0にする（案のまま） | §4.4 |
| 6 | 内乱につなぐか | D1 でつなぐ（ユーザーの決定）。今の内乱・正統性・軍の不満の仕組みに乗せる | §4.5 |
