# 戦の最中の判定の見直し

状態: W1 実装済み（2026-12-09、§10）。決めること1〜3はユーザーの決定（§6）。計測の道具と戦のデバッグ命令を足した（§12）。W2 の計測は済み（§11）。終わりの条件は一部だけ満たした。一斉の周期と待つ間の戦時を W3 で直した（§13、決めたこと4・5）。W3 の計測で終わりの条件を満たした（§14）。次は famine-relief-and-discontent.md の P5 に戻る。

関連: [famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P5、[burg-defection.md](burg-defection.md) §12.3、[calibration-peace-mode.md](calibration-peace-mode.md)、[economy-war.md](economy-war.md)。

## 1. 目的

国が「戦の最中」かの判定を、実際に戦が進んでいるかに合わせる。今は、地図の生成で作られた敵対（`Enemy`）の関係と、兵が届かないまま残る戦の目標だけで、地図の国の多くが何年も戦時になる。そのため次のことが起きている。

- 経済の校正は、戦を止める平和モード（`conflictAutonomy` = `peace`）で測らないと、戦時体制と戦の時の税で物価と国庫が狂う。
- 一揆の設定（`fmg-burg-uprisings`）をオンにすると、凶作が無くても、戦の最中とされた国の町が2〜3年で一揆になる（P5 の計測、§3）。

## 2. 今の決まり

### 2.1 2つの判定

| 判定 | 決まり | 効く所 |
| --- | --- | --- |
| `stateHasEnemy()`（[manpower.ts](../../src/generators/manpower.ts)） | 外交に `Enemy` が1つでもある。平和モードでは偽 | 戦時体制（`warFooting`）、王国の戦の時の動産税（`isWarSubsidyLevied()`）、軍の予算の我慢の下限（`getMilitaryFundingCeiling()`）、議会の票と予算、戦の借金、大図書館の着工 |
| 同じ形の写し | 外交に `Enemy` が1つでもある | 造船所の `isStateAtWar()`（[shipyardQueue.ts](../../src/extensions/shipbuilding/generators/shipyardQueue.ts)）、技術の進み方の `atWar`（[technologyProgress.ts](../../src/generators/technologyProgress.ts)）、開拓の `isAtWar()`（[frontierExpansion.ts](../../src/generators/frontierExpansion.ts)） |
| `isStateInActiveConflict()`（[activeConflict.ts](../../src/generators/activeConflict.ts)） | `playerDirected` では遊ぶ人の宣戦の承認、`autonomous` では緊張100の戦の目標（攻める側でも狙われる側でも） | 町の戦の強さ（`BurgMarketLedger.warIntensity`）を通して、町の不満、市場の取り置き（物価）、隊商の襲われやすさ、食べ物の輸入の危険、兵の集めやすさ（`supplyStrain`） |

2国の間の関係として `Enemy` を見る所（小競り合い、兵の動き、動員の敵の兵力、借金の貸し手、寝返りの先）は、本書では変えない。

### 2.2 戦の目標

- 戦の目標（`StrategicGoal`）の緊張が100になると、両国の外交を `Enemy` にし、兵の半分（`requiredAttackForce` × 0.5）が着くまで待つ（[strategic-planner.ts](../../src/extensions/nobility/generators/strategic-planner.ts) `advanceTension()`）。着けば包囲し、目標は終わる。
- 待つのに期限は無い。兵が届かない目標は、毎月1日の見直し（`evaluatePlans()`）で兵の力が要る力の8割を下回らない限り、何年も残る。

### 2.3 町の戦の強さ

- 時の刻みの系 `economy.warIntensity` が、戦の最中の国のすべての町の戦の強さを1刻みに0.1ずつ上げ、上限2.5まで上げる。戦の最中でなくなると0.1ずつ下げる。
- 町の不満は、戦の強さ2.5で月に5増える（`WAR_DISCONTENT_GAIN_MAX`）。減る量は月に0.5〜4である。

## 3. 計測で分かったこと（2026-12-09）

world-2101・2103・2104・2113 を、普段の天気、一揆と離反をオン、`autonomous` で流した（出力は Git 管理外の `docs/analytics/raw/famine-p5-20261209/war`。2103 は19か月、2104 は16か月で止めた）。

| 地図 | 戦の最中の国（町） | 包囲（ログ） | `Enemy` を持つ国 / 戦時体制の国 | 町の不満の平均・一揆の町 |
| --- | --- | --- | --- | --- |
| 2101（36か月） | 26国中2（124町）、36か月ずっと | 4 | 19 / 18 | 26.8・104町 |
| 2113（36か月） | 19国中4（203町）、36か月ずっと | 10 | 11 / 9 | 27.2・136町 |
| 2103（19か月） | 20国中8（439町） | 7 | 14 / 13 | 30.2・18町 |
| 2104（16か月） | 24国中6（272町） | 5 | 17 / 17 | 10.7・0町 |

- 戦の最中とされた国は、最初の月から最後まで変わらなかった。包囲は4枚・36か月で計26回、撤退で消えた目標は4つだった。
- 戦時体制の国は国の5〜7割で、ほとんどが地図の生成で作られた `Enemy` による。これは `playerDirected` でも同じである。
- 同じ4枚を `playerDirected`（地図の保存のまま）で流すと（`docs/analytics/raw/famine-p5-20261209/normal`）、町の戦の強さは0で、36か月に強訴も一揆も無かった。ただし戦時体制は `Enemy` で入っていた。

## 4. 史実の目安

- 戦の負担は、軍が通る・宿営する・包囲する土地と、戦費の税に掛かった。カタルーニャの反乱（1640年）は、兵の宿営の負担が続いた後に起き、イングランドの農民反乱（1381年）は、戦費の人頭税が引き金だった。戦をしている国の町が一律に怒ったのではない。
- 中世の遠征は季節に縛られ、1回の遠征は数か月だった。目的の城に兵が届かない遠征は、その季節のうちに引き上げた。

## 5. 設計

### 5.1 国の戦の時（決めること1）

`stateHasEnemy()` と、同じ形の写し3つ（§2.1）を、`isStateInActiveConflict()` に合わせる。

- `Enemy` は敵意の関係として残すが、それだけでは戦時にしない。
- `playerDirected` の地図では、遊ぶ人が宣戦しない限り、どの国も戦時にならない。経済の校正は、平和モードでなくても戦時体制に入らない。
- `stateHasEnemy()` は無くし、呼ぶ所はすでにある `stateHasActiveConflict()`（中身は `isStateInActiveConflict()`）を使う。同じ意味の名前を2つ持たない。
- `autonomous` の地図では、緊張100の目標に兵が向かっているか着いている時だけ戦の最中にする（§13、決めたこと5）。
- 戦時体制は、戦が終われば今の決まり（`syncWarFootingFromDiplomacy()`）で解ける。大胆な為政者が `Rival` に備える平時の戦時体制は、今のまま残す。

### 5.2 戦の目標の期限（決めること2）

- 緊張が100になった月を目標に残す（`StrategicGoal.committedMonth`、年 × 12 + 月）。
- 包囲に入らないまま、目標の兵が戦った月（`actionStatus` が `battled`）があれば、その月から数え直す。
- 包囲も戦闘も無い月が、待つ月数（設定 `fmg-war-goal-patience`、既定12か月）に達したら、目標を諦め、その目標に向かう兵の命令を解く（`evaluatePlans()` の撤退と同じ形）。
- 諦めた目標は、一覧から消さずに、同じ月数のあいだ休ませる（`StrategicGoal.restingUntilMonth`）。休みの間は緊張0で伸びず、戦の最中に数えず、同じ町への目標も作り直さない。消すだけだと、次の刻みで同じ町への目標が作り直され、数か月でまた緊張100になる。
- 休みが明けたら、新しい目標と同じく緊張10〜30から伸び直す。
- 休みの長さは、待つ月数の0.5〜1.5倍に散らす（§13、決めたこと4）。
- 外交の `Enemy` は書き換えない。

### 5.3 町の戦の強さ（決めること3）

戦の最中の国の町の戦の強さの上限を、前線の町と後ろの町で分ける。

- 前線の町: 町から100（地図の座標の単位。兵の加勢の半径 `REINFORCEMENT_RADIUS` の2倍）以内に、戦の相手の兵がいる町。戦の相手は、`Enemy` の関係にあり、戦の最中の国とする。上限は今のまま2.5。
- 後ろの町: それ以外。上限は2.5 × 後ろの負担（設定 `fmg-war-rear-burden`、既定0.3）＝0.75。不満は戦の項で月に最大1.5増える。
- 上げ下げの速さ（1刻みに0.1）は今のまま。前線から後ろに変わった町は、新しい上限まで0.1ずつ下がる。
- 後ろの町の戦の負担の多くは、すでにある戦の時の税と徴兵（不満の税の項）で表す。

### 5.4 Economy がオフの時

5.1・5.2 は Economy の外でも働く。5.3 は町の戦の強さが Economy の市場の帳簿にあるので、Economy の中だけで働く。

## 6. 決めたこと

2026-12-09、ユーザーの決定。

| # | 項目 | 決定 | 反映した節 |
| --- | --- | --- | --- |
| 1 | 経済の「戦の時」を何で決めるか | 実際の戦の最中（`isStateInActiveConflict()`）に合わせる。`Enemy` だけでは戦時にしない | §5.1 |
| 2 | 兵が届かない戦の目標の終わり方 | 包囲も戦闘も無い月が続いたら諦める。既定12か月、Simulation settings で変えられる | §5.2 |
| 3 | 町の戦の強さ | 前線の町に重く、後ろの町に軽く（後ろは上限の0.3倍、設定で変えられる） | §5.3 |
| 4 | 地図全体で一斉に付いたり消えたりする戦（§11.2 の1） | 諦めた目標の休みの長さを、待つ月数の0.5〜1.5倍に散らす | §13 |
| 5 | 兵を待つ間の戦時（§11.2 の2） | `autonomous` では、目標に兵が向かっているか、着いている時だけ戦の最中にする | §13 |

## 7. 設定

| 設定 | キー | 新しい地図での既定値 | 中身 |
| --- | --- | --- | --- |
| 戦の目標を待つ月数 | `fmg-war-goal-patience` | 12（1〜60） | §5.2 |
| 後ろの町の戦の負担 | `fmg-war-rear-burden` | 0.3（0〜1） | §5.3。1で今までと同じく国の町すべてが上限まで上がる |

`Enemy` だけで戦時にする今の決まりは、地図の生成の関係で国の多くを戦時にする壊れた動きなので、設定の選択肢に残さない。

## 8. 保存データ

| 値 | 中身 | 古い保存データ |
| --- | --- | --- |
| `StrategicGoal.committedMonth` | 緊張が100になった月（年 × 12 + 月）。戦闘があれば数え直す | 無ければ、読み込んだ後の最初の刻みの月から数える |
| `StrategicGoal.restingUntilMonth` | 諦めた目標を再び取り上げてよい月（年 × 12 + 月） | 無ければ休んでいない |

## 9. 進め方

| Phase | 中身 | 終わりの条件 |
| --- | --- | --- |
| W1 | §5.1〜§5.3 の実装、設定、観測のスクリプトの値 | 関連するテストが通る |
| W2 | world の4枚を `autonomous` で36か月流し、§3 と比べる | 戦の最中の国が入れ替わり、後ろの町の不満が戦だけで一揆の線を越えない |
| W3 | §11.2 の1・2の直し（§13）、前線と後ろの町の一揆を分けて出す観測、W2 と同じ計測 | W2 の終わりの条件 |

W2 の後に、[famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P5（一揆の設定の既定値）に戻る。

## 10. W1 の実装（2026-12-09）

| ファイル | 中身 |
| --- | --- |
| [manpower.ts](../../src/generators/manpower.ts)・[hostCore.ts](../../src/extensions/hostCore.ts) | `stateHasEnemy()` を無くし、`stateHasActiveConflict()` に説明を足した |
| economy の councilBudget.ts・councilVotes.ts・fiscalAuthority.ts・fiscalEvents.ts・greatLibrary.ts・revenueMix.ts・treasuryAllocation.ts・warFooting.ts | 戦の時の判定を `stateHasActiveConflict()` にした。王国の戦の時の動産税（`isWarSubsidyLevied()`）は国の `i` を受け取る |
| [shipyardQueue.ts](../../src/extensions/shipbuilding/generators/shipyardQueue.ts)・[technologyProgress.ts](../../src/generators/technologyProgress.ts)・[frontierExpansion.ts](../../src/generators/frontierExpansion.ts) | 造船所の `isStateAtWar()`、技術の `atWar`、開拓の戦の判定を `isStateInActiveConflict()` にした |
| [strategic-planner.ts](../../src/extensions/nobility/generators/strategic-planner.ts)・[simulationContext.ts](../../src/context/simulationContext.ts) | §5.2 の期限と休み（`committedMonth`・`restingUntilMonth`、`releaseGoalRegiments()`） |
| [warFront.ts](../../src/extensions/economy/generators/warFront.ts)（新）・[simulation.ts](../../src/extensions/economy/simulation.ts) | §5.3 の前線の町（`enemyArmyPositions()`・`warIntensityCap()`・`stepWarIntensity()`、`WAR_FRONT_RADIUS` 100） |
| [warStatusSettings.ts](../../src/simulation/warStatusSettings.ts)（新）と Simulation settings | 設定 `fmg-war-goal-patience`・`fmg-war-rear-burden` |
| [auditFamineRelief.mts](../../scripts/auditFamineRelief.mts) | 国ごとの `activeConflict`・`hasEnemy`（外交に `Enemy` があるか）・`warFooting`・町の戦の強さの平均。`FMG_CONFLICT_AUTONOMY=peace` を読む |

- テスト: [warFront.test.ts](../../src/extensions/economy/generators/warFront.test.ts)（新）、strategic-planner.test.ts（諦めて休み、明けて取り上げ直す、戦闘で数え直す）、warFooting.test.ts（`Enemy` だけでは平時）。戦の時を外交の `Enemy` で作っていたテストは、本当の戦の最中を作る [test-support/war.ts](../../src/test-support/war.ts) の `startTestWar()` に直した。
- シミュレーションの golden（`src/simulation/__golden__`）を書き直した。固定の地図の国が `Enemy` だけでは戦時でなくなり、30日目から国・経済・造船の値が変わるため。365日目のブラウザと Node は同じだった（0日目・30日目の経済の差は前からある）。

## 11. W2 の計測（2026-12-09）

world の4枚（2101・2103・2104・2113）を、`conflictAutonomy` = `autonomous`、一揆（`fmg-burg-uprisings`）と離反（`fmg-burg-defection`）をオンにして36か月流した。天候は普段の通りで、凶作はほとんど起きない。W1 の前の同じ条件の計測（§3、2103 は19か月、2104 は16か月で止めた）と比べた。出力は `docs/analytics/raw/famine-p5-20261209/war-w2`（W1 の前は `war`）。

### 11.1 結果

| 地図 | 戦時体制の国（W1 前 → W2） | 戦の最中の国の町の戦の強さの平均 | 戦の最中の国の不満の平均（36か月目） | 一揆になった町（36か月で） | 諦めた目標 | 包囲 |
| --- | --- | --- | --- | --- | --- | --- |
| 2101 | 18 → 2 | 2.50 → 1.07 | 82.1 → 6.1 | 104 → 0 | 5 | 4 → 4 |
| 2113 | 9〜10 → 3 | 2.50 → 1.39 | 70.5 → 5.5 | 136 → 0 | 12 | 10 → 30 |
| 2103 | 13 → 7 | 2.50 → 1.50 | 44.9（18か月目）→ 16.9 | 18（18か月まで）→ 8 | 9 | 7 → 8 |
| 2104 | 17 → 5 | 2.49 → 1.33 | 17.9（12か月目）→ 8.6 | 0（16か月まで）→ 6 | 9 | 5 → 6 |

- 戦時体制（`isWarFootingActive()`）は、外交の `Enemy` だけの国では立たなくなった（§5.1）。`Enemy` の国の数は変わらない（2101 で19）。
- 町の戦の強さは、前線の町と後ろの町に分かれ、国の平均が上限の2.5から1.1〜1.5に下がった（§5.3）。
- 包囲も戦闘も無い目標は12か月で諦められた（§5.2）。2101 では国3・4の目標が包囲に至らず、同じ町（Hartal）を2度諦めた。

### 11.2 分かったこと

1. **戦の最中の国が、地図全体で一斉に入れ替わる。** 4枚とも、13〜18か月目に戦の最中の国が0になり、25〜30か月目に同じ国が一斉に戻った（2101 は国3・4、2103 は8国、2113 は4国）。始まりの戦の目標が地図の読み込みの時にそろって緊張度100になり、12か月で一斉に諦め、12か月休んで、緊張度10〜30からすぐに100へ戻るためである。国が入れ替わったのではなく、同じ組が12か月ごとに付いたり消えたりしている。
2. **包囲に至らない目標でも、待つ12か月は戦の最中に数える。** 2101 の国3・4は36か月で包囲が無いのに、24か月は戦時体制だった。§5.2 の期限は、待ちを無限から12か月に縮めただけで、待つ間の戦時は残る。
3. **一揆は戦の最中の国にまだ出る。** 2103 の国2・14と、2104 の国22で、凶作の無い（`stage` calm）町が一揆になった（2103 の8町、2104 の6町）。その国の町の戦の強さの平均は1.5〜2.2で、後ろの町の上限0.75（2.5 × 0.3）を大きく超えるので、町の半分から8割が前線（相手の兵が100以内）に入っている。今の出力には町ごとの前線・後ろが無く、一揆の町が後ろの町かは確かめられない。

### 11.3 W2 の終わりの条件（§9）

- 「戦の最中の国が入れ替わる」: 一部だけ満たす。止まりはしないが、地図全体で同じ組が一斉に付いたり消えたりする（11.2 の1）。
- 「後ろの町の不満が戦だけで一揆の線を越えない」: 2101・2113 では越えない。2103・2104 は、一揆の町が前線か後ろかを出力で分けられないので未確認（11.2 の3）。

## 12. 計測の道具（2026-12-09）

W2 の計測の途中で、道具の足りない所と遅い所が分かったので直した。

### 12.1 地図の状態を作る道具

| 足りなかったこと | 直したこと |
| --- | --- |
| 決まった2国を戦わせる手段が無く、`autonomous` で戦が起きるのを待つしかなかった（どの地図で、いくつ、いつ起きるかがばらつく） | デバッグ命令 `debug.war.start`・`debug.war.end`（[warDebugCommands.ts](../../src/extensions/nobility/debug/warDebugCommands.ts)、[simulation-debug-commands.md](simulation-debug-commands.md) §5.10）。始めた戦は経済の戦の最中（§5.1）に数えられ、目標は §5.2 の期限で普段の通りに進む |
| 計測の道具の `--setting` が知らないキーを黙って無視し、世界の設定（`worldSettings`）に `as any` で直に書いていた。同じ書き方が33本の道具にある | 共通の部品 [worldRunOptions.mts](../../scripts/lib/worldRunOptions.mts)。`--setting` は `WORLD_SETTING_KEYS` に無いキーで止める |
| `--option` がキーも値も確かめずに地図の設定へ書いていた。`conflictAutonomy` は環境変数 `FMG_CONFLICT_AUTONOMY` でも変えられ、値を確かめるのはそちらだけだった | 同じ部品で、`conflictAutonomy` は `autonomous`・`playerDirected`・`peace` だけを受け、ほかのキーは読み込んだ地図に有るものだけを、その型（数・true/false・文字）で受ける。環境変数も同じ検査を通す（[conflictAutonomyFromEnv.mts](../../scripts/lib/conflictAutonomyFromEnv.mts) も同じ検査を使う） |
| 隊商の襲撃（`fmg-caravan-raids`）を切ったことが出力の先頭行に残らなかった | 先頭行の `settings` に、道具が既定で入れた値も書く。`mapOptions` には効いている `conflictAutonomy` も書く |

- [auditFamineRelief.mts](../../scripts/auditFamineRelief.mts) は新しい部品に移した。ほかの32本は、使う時に1本ずつ移す。
- 前線の町と後ろの町の分け方（`fmg-war-rear-burden`）を直に試す、町の近くに敵の軍を置く命令は、まだ無い。`debug.war.start` で戦を起こして分け方が見えなければ足す。

### 12.2 大きい地図の遅さ

2103・2104 の計測が何時間もかかる理由を、動いている計測の CPU プロファイルで調べた。CPU の81%が、毎月の決済の中で権利の持ち主の口座を引く処理（`getRightOwnerAccount()`）に使われていた。持ち主が領地（`holding`）の時に呼ぶ `getHoldingsLedger()` が、呼ばれるたびに全部の領地について、役職の配置（`roster.appointments`）と席（`roster.slots`）を頭から探していた。任期の終わった配置は消さずに残るので、月を追うごとに遅くなる。

- 直し: `getHoldingsLedger()`（[nobilityContext.ts](../../src/extensions/nobility/nobilityContext.ts)）で、開いている配置を役職ごとに、席を ID ごとに一度だけ索引にしてから領地を回す。前と同じく、条件に合う最初の配置と席を使う。
- 結果は変わらない。シミュレーションの golden は書き直さずに通った。
- 2103 の3か月: 直す前は起動から100秒で0か月、直した後は107秒（地図の読み込みを含む）で3か月。この処理は CPU の2%を下回った。

## 13. W3: 一斉の周期と待つ間の戦時（2026-12-09）

§11.2 の1・2への直し。決めたこと4・5（ユーザーの決定）。

### 13.1 休みの長さを散らす（決めたこと4）

- 諦めた目標の休み（`restingUntilMonth`）を、待つ月数（`fmg-war-goal-patience`）× 0.5〜1.5（シミュレーションの乱数、最短1か月）にする。既定の12か月なら6〜18か月。
- 地図の読み込みで一斉に緊張100になった目標も、休みの後は国ごとにばらけて戻る。

### 13.2 兵が動いてから戦時（決めたこと5）

- `autonomous` の地図で、国が戦の最中（`isStateInActiveConflict()`）になるのは、緊張100の目標があり、その攻める国の生きている兵のどれかが、目標の町に着いている（`goalTargetBurg` の印。着いた、囲んでいる、戦った兵）か、目標の町に向かっている（`destinationCell` が目標の町のセル）時だけにする（`isGoalUnderWay()`、[activeConflict.ts](../../src/generators/activeConflict.ts)）。守る国も同じ目標で戦の最中になる。
- 緊張100になっても兵を出していない間は、戦時体制・戦の時の税・町の戦の強さの上がりが起きない。
- `playerDirected` は今のまま、プレイヤーの承認で戦の最中にする（遊ぶ人が宣戦した時点で戦時）。
- §5.2 の期限は今のまま。兵が着いて包囲も戦闘も無いまま12か月たてば諦める。

### 13.3 観測とテスト

- [auditFamineRelief.mts](../../scripts/auditFamineRelief.mts) は、国ごとに前線の町の数（`frontTowns`）、前線の町と後ろの町の一揆（`frontUprising`・`rearUprising`）を、町の段の変化に前線か（`front`）を出す。前線の判定は経済と同じ `enemyArmyPositions()`・`warIntensityCap()` を使う。
- テストの戦を作る [test-support/war.ts](../../src/test-support/war.ts) の `startTestWar()` は、兵の要らないプレイヤーの承認で戦を作るようにした。
- `debug.war.start` は、`autonomous` では兵が向かった時から戦の最中になる。golden の地図では1日で兵が向かった（[warDebugCommands.node.test.ts](../../src/extensions/nobility/debug/warDebugCommands.node.test.ts)）。
- シミュレーションの golden は書き直さずに通った（golden の地図は `autonomous` ではない）。

## 14. W3 の計測（2026-12-09）

W2 と同じ条件（world の4枚、`autonomous`、一揆と離反オン、36か月、普段の天候）で、§13 の直しの後に流した。出力は `docs/analytics/raw/famine-p5-20261209/war-w3`。

| 地図 | 戦の最中の国 × 月（W2 → W3） | 戦の無い月 | 戦の最中になった国（36か月で） | 戦の最中の国の町のうち前線の割合 | 一揆になった町（W2 → W3） | 請願（W2 → W3） | 包囲（W2 → W3） | 諦めた目標 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 2101 | 48 → 38 | 12 → 17 | 2 → 2 | 0.19 | 0 → 0 | 0 → 0 | 4 → 4 | 4 |
| 2103 | 193 → 71 | 7 → 10 | 8 → 7 | 0.39 | 8 → 0 | 18 → 0 | 8 → 10 | 10 |
| 2104 | 98 → 56 | 11 → 15 | 7 → 4 | 0.27 | 6 → 0 | 9 → 3 | 6 → 10 | 10 |
| 2113 | 124 → 59 | 2 → 13 | 7 → 7 | 0.23 | 0 → 0 | 1 → 0 | 30 → 40 | 11 |

- **待つ間の戦時が消えた。** 戦の最中の国 × 月は W2 の4〜6割になった。包囲は減らずに少し増えた（兵を出した戦は残り、出さない待ちだけが落ちた）。
- **戦の最中の国が入れ替わる。** 2103 は戦の最中の国が [3, 9] → [7, 14] → [6, 9] と変わり、月ごとの出入りは W2 の22回から52回になった。2113 も [8, 12] → [2, 4, 14] → [14, 19] → [8, 12] と変わる。2101 は戦える組が国3・4の1組しか無い。
- **一揆は4枚とも0。** 凶作の無い普段の天候で、戦だけで一揆になる町は無くなった。戦の最中の国の町の不満の平均は36か月目で1.4〜7.2。前線の町は戦の最中の国の町の2〜4割で、W2 で懸念した「町の半分から8割が前線」は、待つだけの国が外れた後には起きていない。
- **残ること。** 4枚とも18〜24か月目のどこかで戦の無い月が続く。地図の読み込みで始まった最初の戦が、同じ頃に諦められるためである。2回目からは休みが散らばり、戻る時期と国がばらける。最初の戦の揃いは読み込みの時の状態から来るので、直さない。

### 14.1 W2 の終わりの条件（§9）

- 「戦の最中の国が入れ替わる」: 満たす。
- 「後ろの町の不満が戦だけで一揆の線を越えない」: 満たす（後ろの町の一揆 `rearUprising` は4枚とも0。前線の町も0）。

W1〜W3 を終え、[famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P5 に戻る。

