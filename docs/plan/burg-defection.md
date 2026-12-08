# 町の離反（自治と寝返り）

状態: D1 実装済み（2026-12-09、§9・§10）。決めること1〜6は決めた（§8。1・2・4・6はユーザーの決定、3・5は案のまま）。町どうしの紐帯・あてられる・誘い（§4.1.1）と町の同盟（§4.2）はユーザーの追加（2026-12-09）。次は D2

## 1. 目的

- [famine-relief-and-discontent.md](famine-relief-and-discontent.md) §4.8 の一揆（`burg.unrestStage` = `uprising`）は、為政者が施しか減免（決めること17）で応えないと収まらない。不満が長引いた町が、国から離れる道を作る（ユーザーの決定、2026-12-09）。
- 離れ方は2つとする。
  - **自治:** 町と近郊が国から外れ、国を持たない町になる。国へ税を納めないので、為政者の減免と同じ状態に自分たちで至る。
  - **寝返り:** 元の国と敵対し、食べ物に余裕のある隣の国を引き込み、その国の領土として編入してもらう。
- 離反は、元の国が取り戻そうとすることで、内乱・戦争・領土の変更へ広がる。広がりは、今ある戦争と征服の仕組みに乗せる。
- 町が一つずつばらばらに動くと国とは戦えない。町どうしの紐帯で、一揆が周りの町に広がり、共に離れ、自治の町は同盟を組んで守り合う（ユーザーの追加、2026-12-09。§4.1.1、§4.2）。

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

実装では、税の期の後の次の時の刻み（tick）の最初に、Economy の時の刻みの系 `economy.burgDefection` が判定する。市場の領域の同期（`economy.marketTerritorySync`）の前に置き、新しい国境に市場が同じ時の刻みで付いて行く。

#### 4.1.1 町の紐帯（ユーザーの追加）

町どうしの紐帯（`getBurgBonds()`、[burgHinterlands.ts](../../src/extensions/economy/generators/burgHinterlands.ts)）は、同じ国の町の組ごとに0〜1の強さを持つ。

| 出会い方 | 重み |
| --- | --- |
| 近郊が接する | 1 |
| 同じ市場で商う | 0.6 |

出会い方の重み（大きい方）に、共有するものの重み（基本0.5、同じ文化で+0.25、同じ信仰で+0.25）を掛ける。年に1回作り直す（仮値。`BURG_BOND_WEIGHT`）。

紐帯は一揆を3つの形で広げる（[burgUnrest.ts](../../src/extensions/economy/generators/burgUnrest.ts)）。

- **あてられる:** 一揆の町と紐帯のある町は、強訴・一揆に入る不満の線と収まる線が、最も強い紐帯 × 15（`contagionShift`）だけ下がる。周りが一揆の中では、不満が溜まりきらなくても一揆に入り、なかなか収まらない。
- **誘い:** 一揆に入って1か月以上の町は、紐帯のある町を誘う。誘われた町は、不満が 80 − 30 × 紐帯（`inviteJoin`・`inviteReach`）以上なら、その月に一揆に加わる。紐帯1の町は不満50で加わる。誘った町を `burg.unrestInvitedBy` に残す。誘いは月の初めの一揆の町からだけ出るので、一揆は1か月に紐帯1段ずつ広がる。
- **共に離れる:** 離反に入る町は、紐帯でつながる同じ国の一揆の町（何か月目でもよい、首都を除く）を連れて離れる。

### 4.2 自治

- 町と近郊（[burgHinterlands.ts](../../src/extensions/economy/generators/burgHinterlands.ts) §4.4 の近郊）のセルを `cells.state` = 0 にし、`burg.state` = 0 にする。`burg.stateHistory` に元の国を残す。
- `burg.independentGovernance` を作る。
  - `form`: `free_commune`（仮）
  - `autonomyStatus`: `full_independent`
  - 派閥: 元の国へ戻る派と独立派
  - 元の国への姿勢: `hostile`
- 国を持たない町は国の税の外にあるので、税は自然に払わなくなる。
- 共に離れた自治の町が2つ以上なら、同盟（`independentGovernance.leagueId`、町の id の最も小さいもの）を組む（ユーザーの追加）。
  - 守り: 同盟の町が攻められると、150（地図の単位）以内のほかの同盟の町の民兵の半分が加わる（`LEAGUE_MILITIA_SUPPORT`。`estimateLocalDefendingForce()`、`resolveSiege()`）。抵抗の意思（`defenseResolve`）は単独70、同盟80。
  - 編入: 隣の国の編入は、同盟の町すべてが受け入れた時だけ、同盟ごとまとめて行う。編入された町は同盟を離れる。
- 独立派の重みは離れた時の不満（50〜100）、残りは元の国へ戻る派とする。不満が高いうちは元の国の平和的な編入は通らない。
- 元の国は、今の国を持たない町の編入（毎年1月）で、保護国・朝貢として取り戻せる。自治の様子は「税の減免や自治が保証される」形で戻る（neutral-burg-incorporation.md §4 のルートA）。
- 元の国の戦略の計画は、`stateHistory` から、この町を取り戻す目標にできる（武力で取り戻す道。ルートB の最後通牒は今は呼ばれていない。決めること4）。

### 4.3 寝返り

- 候補は、町の近郊が接するか、町から3セル以内に陸がある国（P3 の国境の道、`getForeignViews()` の重み0.6以上）。
- 次を満たす国だけを選ぶ。
  - 元の国との外交が `Enemy`・`Rival`・`Suspicion` のどれか（決めること2。同盟・友好・中立の国には寝返らない）。
  - 食べ物に余裕がある: 凶作の段が `calm`・`watch`、かつ町の市場か国の市場に売れる穀物（`sellableGrain()`）がある（決めること3）。
- 候補が複数なら、重み × 食べ物の余裕の大きい国を選ぶ。
- 売れる穀物は、その国の町が商う市場と、その国の町が中心の市場の和とする（市場は国境をまたぎ、市場の中心を持たない国も多い）。
- 売れる穀物は季節で変わり、多くの市場は収穫の後の数か月にしか持たない（world-2101 の隣の国は1月に6,201・8,490、2月に0）。敵対し凶作でない国はあるが売れる穀物が無い月は、組は一揆のまま最長12か月（`waitForGrain`）その国の収穫を待ち、それでも無ければ自治になる（実装で足した。§10）。
- 町と近郊のセルをその国へ移す（`captureBurg()` と同じく `stateHistory` に残す）。征服ではないので `applyConquestDisruption()` は呼ばない。
- 共に離れる町（§4.1.1）のうち、寝返り先を重み0.6以上で知る町だけが寝返り、残りは自治になる。寝返り先は、町ごとの重み × log(1 + 売れる穀物) の和が最も大きい国とする。
- 元の国と寝返り先の外交を直ちに `Enemy` にする（決めること4）。寝返りの受け入れを敵対の行いとみなす。元の国の戦略の計画は、`historicallyOwn` の動機でこの町を取り戻しに行く。

### 4.4 離反の後

- 段（`unrestStage`）と救済の不足（`reliefGrievance`）を消す。不満は、寝返り先では半分にする（仮）。自治では、そのままにして今の決まりで減らす。
- 国と州の集計（`state.urban`・`state.rural`・`state.burgs`・面積）を、辺境の編入と同じ `recomputePoliticalAggregates()` で作り直す。国を持たない町の編入（`independent-burgs.tick`）でも、編入があった年は作り直す（今までは作り直していなかった）。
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
| 町の離反 | `fmg-burg-defection` | オフ | 強訴と一揆（`fmg-burg-uprisings`、オフ）がオンの時だけ働く。オフでは一揆は続くだけ。町の紐帯（§4.1.1）は一揆の一部なので、`fmg-burg-uprisings` がオンなら離反がオフでも働く |

## 6. 保存データ

| 値 | 中身 | 古い保存データ |
| --- | --- | --- |
| `burg.stateHistory` | 今のまま。離反の前の国を足す | 今のまま |
| `burg.defection` | `{ year, month, fromStateId, toStateId, kind: "autonomy" \| "defection", cells }`。最後の離反。`cells` は共に離れた近郊のセルで、編入で一緒に戻る | 無ければ離反無し |
| `burg.uprisingSince` | 一揆に入った月（年 × 12 + 月） | 無ければ、その月から数える |
| `burg.unrestInvitedBy` | 誘いを受けて一揆に加えた町 | 無し |
| `burg.lastConcessionMonth` | 為政者が施しか減免で応えた最後の月 | 無ければ応えていない |
| `state.defectionLog` | 過去12か月に離れた町（月と町の id）。内乱の判定に使う | 無し |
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

## 9. D1 の実装

2026-12-09。

| ファイル | 中身 |
| --- | --- |
| [burgHinterlands.ts](../../src/extensions/economy/generators/burgHinterlands.ts) | 町の紐帯 `getBurgBonds()` と重み `BURG_BOND_WEIGHT`（§4.1.1）。年に1回作り直す |
| [burgUnrest.ts](../../src/extensions/economy/generators/burgUnrest.ts) | あてられる（`contagionShift`）と誘い（`inviteJoin`・`inviteReach`、`burg.unrestInvitedBy`）。一揆に入った月 `burg.uprisingSince`、為政者が折れた月 `burg.lastConcessionMonth` |
| [burgDefection.ts](../../src/extensions/economy/generators/burgDefection.ts)（新） | `settleBurgDefections()`: 離反に入る町（§4.1）、紐帯で共に離れる組、寝返り先（§4.3。売れる穀物は、国の町が商う市場と国の町が中心の市場の和）、近郊のセルと州の移し替え、自治の統治と同盟（§4.2）、外交を `Enemy` に、議会の記録と出来事 `fmg:burg-defection`、集計の作り直し、内乱へのつなぎ（§4.5、`state.defectionLog`）。仮値は `DEFECTION_RULES` |
| [coupAftermath.ts](../../src/extensions/economy/generators/coupAftermath.ts) | `applyDefectionCivilUnrest()`: 正統性を40まで下げ、軍の不満を20上げ、内乱を始める。僭称者は作らない |
| [tickSystemIds.ts](../../src/extensions/economy/tickSystemIds.ts)・[simulation.ts](../../src/extensions/economy/simulation.ts) | 時の刻みの系 `economy.burgDefection`（`economy.marketTerritorySync` の前）。離反があった時に `map.politics`・`map.settlements`・`simulation.burgs`・`simulation.cells` を出す |
| [frontierIncorporation.ts](../../src/generators/frontierIncorporation.ts)・[hostCore.ts](../../src/extensions/hostCore.ts) | `recomputePoliticalAggregates()` を公開 |
| [independentBurgIncorporation.ts](../../src/generators/independentBurgIncorporation.ts)・[timeEngine.ts](../../src/generators/timeEngine.ts) | 国を持たない町の隣の国を、離れた近郊のセルからも探す。同盟は全員が受け入れた時だけまとめて編入。編入で近郊のセルも戻し、同盟を離れる。編入があれば集計を作り直す |
| [localDefense.ts](../../src/extensions/nobility/generators/localDefense.ts)・[battle-resolution.ts](../../src/extensions/nobility/generators/battle-resolution.ts) | 同盟の民兵の加勢 `leagueSupportPopulation()`・`LEAGUE_MILITIA_SUPPORT` |
| [famineReliefSettings.ts](../../src/simulation/famineReliefSettings.ts) ほか | 設定 `fmg-burg-defection`（既定オフ）、世界の設定のキー、シミュレーションの設定の画面（一揆がオフの時は選べない）、英語と日本語の説明 |
| [models.ts](../../src/types/models.ts) | §6 の値 |
| [auditFamineRelief.mts](../../scripts/auditFamineRelief.mts) | 国ごとの誘いで加わった町・`defectionLog`・内乱・正統性・軍の不満・集計の町とセルの数と今のセルの数、月ごとの離反、自治の町と同盟の数 |

テスト: [burgDefection.test.ts](../../src/extensions/economy/generators/burgDefection.test.ts)（新、寝返り・同盟の自治と内乱・離れない条件）、[burgUnrest.test.ts](../../src/extensions/economy/generators/burgUnrest.test.ts)（誘いが1か月に1段ずつ広がる、弱い紐帯では誘いに要る不満が高い、あてられて収まる線が下がる）、[independentBurgIncorporation.test.ts](../../src/generators/independentBurgIncorporation.test.ts)（同盟はまとめて編入、近郊のセルが戻る）。

## 10. D1 の結果

[auditFamineRelief.mts](../../scripts/auditFamineRelief.mts) と [famine-uprising.json](../analytics/inputs/scenarios/famine-uprising.json)（町が3つ以上ある共和制の国の国庫を0、凶作を `severe`・不足0.4に固定し、外さない）で、world-2101・2103・2104 を流した。設定は `fmg-burg-uprisings=on`・`fmg-burg-defection=on`・`fmg-caravan-raids=off`。2103・2104 は36か月、2101 は寝返り先の判定を直した後に40か月。出力は Git 管理外の `docs/analytics/raw/burg-defection-20261209`（2.5 MB）。

| 地図（国） | 一揆 | 誘いで加わった町 | 離反 | 集計 | 内乱 |
| --- | --- | --- | --- | --- | --- |
| 2101（15、町23） | 15か月目から、18か月目に23町すべて | 3 | 30か月目（1302年6月）。7町が `Suspicion` の隣の国24へ寝返り（不満は約50に）、15町が自治の同盟1つ。27か月目に離反に入れたが、24の市場に売れる穀物が無く3か月待った | 町とセルの数は今の国境と合う（15: 1町・4セル、24: 24→31町・95→139セル） | 30か月目から。正統性は40から30前後、軍の不満は上下を繰り返す |
| 2103（20、町9） | 17か月目から9町すべて | 3 | 29か月目。8町が自治の同盟1つ（隣の国は臣下 `Vassal` の1国だけで、寝返り先にならない） | 合う（1町・6セル） | 29か月目から |
| 2104（5、町65） | 19か月目から、21か月目に65町すべて | 42 | 無し。為政者が12か月ごとに減免で応え、離反の条件（12か月に施しも減免も無い）を満たさない | ― | 36か月目に入ったが、離反によらない（`defectionLog` は0） |

分かったこと:

- 誘いと、あてられて下がる線で、一揆は国の町のほぼすべてに広がった（2104 は65町のうち42町が誘いで加わった）。凶作を固定した国では、町の不満は100近くまで上がる。
- 紐帯は同じ国の町をほとんどつなぐので、離反は国の首都以外の町がまとめて離れる形になった（2101 は22町、2103 は8町）。一つの国が首都だけになる。組の大きさに上限を置くかは、D2 と本書の計測（[famine-relief-and-discontent.md](famine-relief-and-discontent.md) P5）で見る。
- 売れる穀物（`sellableGrain()`）は季節で変わる。初めの実装では、市場の中心の町が国に無い国（2101 の22・24）の穀物が0で、寝返りが起きなかった。国の町が商う市場も数え、収穫を待つ12か月（`waitForGrain`）を足して直した。
- 2101 の初めの計測（直す前、36か月）では、22町が27か月目に自治になり、内乱の正統性は9か月で40から80に戻った。寝返りで戦争（`Enemy`）がある直した後の計測では30前後にとどまった。

### 10.1 残したこと（D2 へ）

- 元の国が、寝返った町と自治の町を取り戻しに行くか（戦略の計画の目標、`historicallyOwn`）。国を持たない町（`state 0`）は今の戦略の計画の目標にならないので、自治の町を武力で取り戻す道は無い。
- 自治の町の元の国への姿勢と派閥は離れた時のまま変わらない。不満が下がっても、元の国の平和的な編入は通らない。
- 国を持たない町の不満と一揆は、国の税の期の外にあり、どう扱うかを決める。
