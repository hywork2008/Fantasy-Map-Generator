# Advance Time の経済処理を一本の決済パイプラインにまとめる（リファクタリング計画）

- 作成日: 2026-12-02
- 対象ブランチの時点: `feature/goods-balance-2`（`5e9b6e580`）
- 関連: [economy-coupling-audit.md](../economy-coupling-audit.md)（T1〜T3 実装済み）、[advance-time-loop-reduction.md](../advance-time-loop-reduction.md)、[market-goods-settlement.md](../market-goods-settlement.md)、[20261201-balance.md](20261201-balance.md)

## 状態

**完了（Phase 0〜6、2026-12-03）。** Phase 6 の数値の変化は、同日ユーザーが受け入れた（§8 の 2）。 2026-12-02 に §2.4 の A・B を確かめた（[settlement-audit-20261202](../../analytics/settlement-audit-20261202.md)）。A は今は起きない（Phase 2 で塞ぐ）。B は起きている（ブラウザでの読み込みのたびに市場の作り直し・生産・国の財政が余計に回る）。B は同日に直した（読み込みの処理から `refreshEconomyForGunpowderEra` と `Taxes.collectTaxes()` を外し、読み込みで動くお金と在庫は 0 になった）。

**残る課題（2026-12-03）。** マージ前の確認で見つかったものと、原因の分からない数値の変化は [settlement-remaining-tasks.md](settlement-remaining-tasks.md) にまとめた。

**Phase 0 完了（2026-12-02）。** 基準値（コード `725547e35`、2201・2203 の 25 か月、決定的であることを確認）と比較スクリプト、お金の保存の確認を [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) に置いた。取引の税は時間差で取りこぼしはほぼ無い。誰にも払わずに消える支払い（施設の費用、輸送資産の注文の材料費、港の整備費の可能性）は二重計上ではなく、数値が変わる修正なので校正の課題として分ける。

**Phase 1 完了（2026-12-02）。** 月次決済を [monthlySettlement.ts](../../../src/extensions/economy/monthlySettlement.ts) の `MONTHLY_SETTLEMENT_STEPS` に、生産の 1 サイクルを [production-generator.ts](../../../src/extensions/economy/generators/production-generator.ts) の `PRODUCTION_CYCLE_STEPS`（`startCycle`・`burgLoop`・`finishCycle`）に、今の順序と `measureTickStep` の段名のまま移した。段の一覧を回す仕組みは [settlementSteps.ts](../../../src/extensions/economy/generators/settlementSteps.ts)。同期の実行と Preparing economy の分けて回す実行は同じ一覧を歩く（手で写した `finishProductionCycleIncrementally` は無くした）。順序のテストは [monthlySettlement.test.ts](../../../src/extensions/economy/monthlySettlement.test.ts)。基準値とのビット一致: 2201・2203 とも初期状態と 25 か月の全ハッシュが一致（[settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §4）。Preparing economy（新しい地図の経済の生成）の生産では、手で写した版の書き漏れで鉄器の家計・買い手の 2 段が回っていなかった。ユーザーの判断（§8 の 4）で回すように揃えた（新しい地図の最初の状態だけが変わる。保存済みの地図から始める基準値には影響しない）。

**Phase 2 完了（2026-12-02）。** `production.settle` の payload を種類つきの要求 `{ kind: "calendarMonth", livestockFeedPeriod? }` / `{ kind: "fastForward", monthsElapsed }` にした（[monthlySettlement.ts](../../../src/extensions/economy/monthlySettlement.ts) の `SettlementRequest`・`parseSettlementRequest`。payload 無しは受け付けない）。`skipFoodConsumption` と `foodSettlementsAlreadyApplied` は消した（後者は `productionSettlementsDue` と常に同じ量だけ増減しており、期日の来た決済はすべて暦月だった）。`producerRefresh` はユーザーの判断（§8 の 1）で**無くした**。生産者の変更（町への昇格・市場領域の変化・森の再生）は自分の決済を回さず、次の暦月の決済で生産に入る。これに伴い `productionDirty` / `markProductionDirty` も消し、月次の段から `settleMonthlyFoodConsumption`（producerRefresh の時だけ回っていた）と、商会資本の精算・市場解散の `when: calendarMonth` を外した。昇格は今は 1 月 1 日にしか起きないので（§2.4 A）、計測の数値は変わらない。基準値とのビット一致は、2201・2203 とも初期状態と 25 か月の全ハッシュが一致した（[settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §5）。次は Phase 3。

**Phase 3 進行中（2026-12-02、1 束目）。** 口座の関数を [accounts.ts](../../../src/extensions/economy/generators/accounts.ts) に置いた。今あるのは市場の金庫だけで、`postMarketCash(t, delta, channel, digits = 2)`（`rn(balance + delta, digits)` を書く。`rn(b - x, d)` は `-x` を渡すと IEEE で同じ値になる）と、1 回の丸めた足し算でない書き込み用の `setMarketCash(t, next, channel)`。§4.3 の 2 口座の `transfer(from, to)` は、相手の口座（町の金庫・家計など）を移す束で足す（今の書き込みは相手の側が別の式・別の丸めで書いているため、片側ずつ移す）。台帳は付けた時だけ動く（`setMoneyLedger`、段×チャネル×口座種別で合計する `startMoneyFlowTotals`。段は `measureTickStep` の段名を `TickStepObserver` で追う）。付けていない普段の実行では足し算だけなので、性能は変わらない。直接書き込みの検査 `npm run lint:money-writes`（[lint-money-writes.ts](../../../scripts/lint-money-writes.ts)）を `npm run lint` に足した。`.balance` を直接書くファイルを行数つきの許可リストに載せ、減る方向にしか変えられない（全部移したら `MarketTreasury.balance` を readonly にして型検査に任せる）。1 束目で 10 ファイル（肥料・技術投資 5 本、採掘の支払い、公共事業の支払い、製粉所、市場の維持費、暖房）を移した。残りは 31 ファイル・87 行（`personalCash` など市場の金庫でない `.balance` を含む）。市場の維持費は、残高がマイナスの市場を 0 に戻している（誰からも来ないお金）。数値は変えず、チャネル `market.maintenance` で台帳に出るようにした。基準値とのビット一致は、2201・2203 とも初期状態と 25 か月の全ハッシュが一致した（[settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §6）。2 束目（同日）で 10 ファイル（副産物の輸出、食品加工、食料生産の農家への支払い、灰、町の買い付け、農村の織物、塩の資金、織物の注文、家計の織物、冬の屠畜）を移した。丸めない足し算のために `digits: null` を足した。残りは 21 ファイル・77 行。ビット一致は §7。3 束目（同日）で 10 ファイル（海軍の取引、森のガラス工房、屠畜、プレイヤーの売買、鋳造、工房の信用、人物の手当、ギルドの金庫、穀物の裁定取引、食料の輸入）を移した。2 つの市場の間の支払いには `transferMarketCash(from, to, amount, channel)` を足した（出す側を先に書く今の順のまま）。`rn(b + x - y, 2)` の形の 3 か所は、足す順で丸めの結果が変わり得るので `setMarketCash` に今の式のまま渡した。残りは 11 ファイル・57 行。ビット一致は §8。4 束目（同日）で市場の金庫の残り（家計の財産、市場の本体、家畜の餌、輸送資産の注文、食料の消費、塩の物流、市場の解散）を移した。許可リストで「市場の金庫でない」と見ていた `creditPool`（5 行）と `merchantTradeCapital`（15 行）も、実際は市場の金庫の書き込みだったので移した。これで市場の金庫の書き込みは全部 accounts.ts を通るので、`MarketTreasury.balance` を readonly にした。型検査が grep で見えなかった 2 か所（`personalCash` の市場の金庫から払う書き込み口、`startMoney` の開始時の倍率合わせ）を見つけ、`setMarketCash` に移した。テストは型検査の対象外なので、テストの中で金庫を用意する書き込みはそのまま。解散する市場の金庫は捨てられるので受け取る側だけを書き、台帳には受け取る側の入金だけが出る。直接書き込みの許可リストに残るのは人物の現金（`personalCash` 12 行、`personalCashLedger` 2 行）だけ。ビット一致は §9。性能は `npm run perf:advance-year` を Phase 2 のコミットと交互に 5 回ずつ回し、中央値で +0.14%（各回のばらつき約 ±1% の内、完了条件 5 の 5% 以内。§10）。5 束目（同日）で町の金庫（`burg.treasury`）の書き込みを全部移した（経済 25 ファイル・貴族の `marchCapture`・core の `historyStubFunding` で約 55 か所）。関数は市場と同じ形の `postBurgCash(burg, delta, channel, digits = 2)` と `setBurgCash(burg, next, channel)`。残高が無い町は `burg.treasury || 0` で 0 と数える。今の書き込みは `?? 0`・`|| 0`・何もなしが混ざっていて、違いが出るのは残高が NaN の時か、有ると仮定した残高が無い時だけ（どちらも既に壊れた状態で、今は 0 と読む）。町の残高を初めて決める 2 か所（`foodProduction`・`merchantTradeCapital` の人口から決める初期値）はチャネル `burg.seed` で台帳に出る（誰からも来ないお金）。直接書き込みの検査に `.treasury` の規則を足した（経済・貴族の拡張と core の `src/generators`・`src/io` が対象。残りは国庫・ギルド・外国の債権者で、grep では町と区別できないので行数で見張る。`technologyProgress` の 1 行はお金でない信号の値）。ビット一致は §11。6 束目（同日）で国庫（`state.treasury`）の書き込みを全部移した（経済 44 ファイル（UI の State エディタを含む）・貴族の `characterLifecycle`・core の 4 ファイル・読み込み時の修復 `auto-update` で約 100 行）。関数は `postStateCash(state, delta, channel, digits = 2)` と `setStateCash(state, next, channel)`（残高が無い国は町と同じく 0 と数える）。外国の債権者・債券の買い手・征服者・塩の輸入国も国なので同じ関数を通る。`{ i, treasury? }` で受ける呼び出し元があるので、引数は `Pick<State, "treasury">`。代入で `state.treasury` の型が絞られていた 4 か所（行政費・取り立ての戻し・塩の徴税請負・辺境の支出）は、関数の戻り値（書いた後の残高）を使う形にした（値は同じ）。人口から国庫を初めて決める `taxes-generator` の 1 か所はチャネル `state.seed`、読み込み時に 0 へ戻す 2 か所は `load.repair`、State エディタでの手入力は `ui.statesEditor` で台帳に出る。直接書き込みの許可リストに残るのはギルドの金庫（`guildTreasury`・`guildMasterAssets`・`characterStipends`・`personalCash` の 8 行）と人物の現金（14 行）と、お金でない信号の値 1 行。ビット一致は §12。7 束目（同日）でギルドの金庫（`GuildKnowledgeStock.treasury`、`postGuildCash` / `setGuildCash`）と人物の現金口座（`PersonalCashAccount.balance`）の書き込みを全部移した。人物の現金は整数のセント単位なので、`postPersonalCash(account, cents, channel)` は丸めずに足し、台帳にはセント / 100 のお金で出す。まだ任命されていない人の現金は役職の溜め（pool）に範囲の計算で入っているので、その増減は範囲の計算をした所で `postPersonalPoolCash` で台帳に出す（賃金の入金、暮らしの支払い、任命した人の口座への移し）。`initializeRosterCash` は写しで計算してから本物に移すので、写しの上の書き込みは台帳に出さず、移す時に口座の入金と溜めの増減を出す。`Character.wealth` の setter（口座に結び付いた人物）は `character.wealth` チャネルで出る。新しいギルドや口座を作る所（`creditGuildTreasury`・`preserveGuildPrivateEstate` ほか）は残高 0 で作ってから入金する形にした（値は同じ）。結び付いていない人物の `.wealth` への直接書き込み（約 50 行）と家計（`householdWealth`）は次の束。直接書き込みの許可リストに残るのは、お金でない信号の値 1 行だけ。ビット一致は §13。8 束目（同日）で、経済の中の人物のお金（`character.wealth`）の書き込みを全部移した（22 ファイル・約 43 行）。関数は町と同じ形の `postCharacterCash(character, delta, channel, digits = 2)` と `setCharacterCash(character, next, channel)`。個人の現金口座に結び付いた人物は `wealth` が口座への accessor なので、書き込みは口座にセントで入り（`writeBoundCharacterCash`）、台帳には呼び出し元のチャネルで 1 回だけ出る。人物の初めての財産（手当 × さかのぼり月数 + 長命な種族のため込み）はチャネル `character.seed` で台帳に出る（誰からも来ないお金）。characters 拡張は経済に依存しないので、横領と賄賂の書き込み（`characterSimulationHooks` の 4 行）はそのまま許可リストに残した。経済が on の時は accessor を通って口座に入り、`character.wealth` で台帳に出る。直接書き込みの検査に `.wealth` の規則を足した（`backstoryProfile` の 3 行は、お金でない wealth という名前の重み）。残るのは家計（町の `householdWealth`、農村の `ruralHouseholdWealth`）と、国の家政・部局の財布（`householdPurse`・`departmentBalances`）。ビット一致は §14。9 束目（同日）で家計を移した。町の家計（`BurgMarketLedger.householdWealth`）は `postUrbanHouseholdCash` / `setUrbanHouseholdCash`、農村の家計（`FoodLedger.ruralHouseholdWealth`）は `postRuralHouseholdCash` / `setRuralHouseholdCash`。ほとんどの書き込みは既にあった入金・引き落としの関数（`credit/debitHouseholdWealth`、`credit/debitRuralHouseholdWealth`）を通っていたので、この 4 つにチャネルの引数を足し、呼び出し元 約 65 か所がそれぞれのチャネルを渡すようにした（多くは相手側の口座と同じチャネル）。`payStateHouseholds`・`spendInBurg`・`drawStateUrbanHouseholdWealth` のような汎用の関数は、今は関数ごとの 1 チャネル（`household.statePay` など）で、呼び出し元までは分けていない。家計を初めて決める所は `household.seed`・`rural.seed`（誰からも来ないお金）、市場の縄張りが変わって農家の財布が移る所は `rural.farmMove`・`rural.newMarket` で台帳に出る。直接書き込みの検査が `*=`・`/=` を見ていなかったため、開始時の倍率合わせ（`startMoney`）の国庫・町の金庫・ギルドの金庫の `*=` が 5〜7 束目で漏れていた。これも移し、検査に `*=`・`/=` を足した（ギルド支部の金庫の 1 行は、他に書く所が無いので許可リストに残した）。残るお金の欄は、国の家政・部局の財布（`householdPurse`・`departmentBalances`）と、商家の運転資金・預かり金（`tradeWorkingCapital`・`tradeEscrow`）、ギルド支部の金庫。ビット一致は §15。10 束目（同日）で、君主の家政の財布（`state.householdPurse`、`postStatePurseCash` / `setStatePurseCash`）、部局の財布（`state.departmentBalances[key]`、`postDepartmentCash` / `setDepartmentCash`）、商家の運転資金（`MarketTreasury.tradeWorkingCapital`、`postTradeCapital` / `setTradeCapital`）と預かり金（`tradeEscrow`、`postTradeEscrow` / `setTradeEscrow`、残りかすを消す `dropTradeEscrow`）の書き込みを移した（10 ファイル・約 40 行）。台帳の口座種別に `statePurse`・`department`・`tradeCapital`・`tradeEscrow` を足した。新しい市場を開く所は、金庫と運転資金を 0 で作ってから町から集めた額を書く形にした（今まではオブジェクトの初期値で入っていて、台帳に出ていなかった。値は同じ）。積荷に入っている資本（`tradeCapitalLocked`）は現金でないので口座にしていない。部局の財布は `ensureDepartmentBalances` の戻り値を `balances` という名前の変数で受けて書くので、直接書き込みの検査は `balances.x =`・`balances[key] =` も見る（`ensureDepartmentBalances` が 0 の財布を作る 2 行は許可リストに残した）。これで、ギルド支部の金庫（開始時の倍率合わせの 1 行だけ）を除き、お金の欄の書き込みは全部 accounts.ts を通る。ビット一致は §16。保存則の検査（同日、Phase 3 の 5）。領主・州・教区の財布（`getLordPurses()[key]`、`postLordPurseCash` / `setLordPurseCash`、口座種別 `lordPurse`）も移した（3 ファイル・4 行）。国の信用プール（`creditPoolBalance`）は貸し手の貸出枠で、硬貨そのものは首都の市場の金庫（貸し借りのたびに同じ額を一緒に書いている）なので口座にしない（Phase 0 の計測では持ち主に数えていたが、それは硬貨の二重計上）。口座種別ごとの残高の合計を読む [moneyBalances.ts](../../../src/extensions/economy/generators/moneyBalances.ts) の `readMoneyBalances` を置き、[moneyAccounts.node.test.ts](../../../src/simulation/moneyAccounts.node.test.ts) で `tests/fixtures/sim-golden.fmg` を 2 か月回して、口座種別ごとに「残高の変化 ＝ 台帳が受け取った合計」を確かめる（12 種別とも差 0、約 20 秒）。accounts.ts を通らない書き込みがあればその種別の差として落ちる（町の家計の入金を直接書き込みに戻すと `urbanHousehold` が 31,928 ずれて落ちることを確かめた）。これは「全部の書き込みが台帳に出る」ことの検査で、§4.3 の「`external` 以外の口座の合計の変化 ＝ `external` との純振替」はまだ確かめられない。お金が生まれる・消える所（鋳造、摩耗、施設の費用、`*.seed` など）を `external` との振替として印を付けていないため。チャネルごとの合計も 0 にならない（同じ動きの両側が別のチャネル名のことが多い）。ビット一致は §17。 債権台帳の手順 1（同日、§4.4）。市場の債権の 9 つの欄（農家への穀物・干し草・農村の品の未払いと、その内の教区の十分の一税の穀物、町の委託品の代金、塩の工房への未払い、他の市場の商家への未払いと、その内の穀物の分、農家が市場に負う家畜の塩）の読み書きを、全部 [payables.ts](../../../src/extensions/economy/generators/payables.ts) に移した。保存の形はまだ変えていない（手順 2 で 1 つの構造にまとめ、読み込み時の修復を付ける）。読む関数は `readClaim`・`claimsBy`・`craftClaims` と、債権者ごとに 0 未満を 0 と数えて 0 から順に足す `sumClaims`。書く関数は `writeClaim`・`writeKeyedClaim`・`dropKeyedClaim`・`pruneKeyedClaims`・`addCraftClaim`、農家への支払いの残りを積む `accrueFarmgateCredit`、市場の解散で合流させる `mergeClaims`・`mergeCraftClaims`。弁済の順番と按分は `settlePayables(market, phase)` に置いた。段は 6 つで、余剰の払い出し（`surplusPayout`：四季の支払日の穀物、干し草、農村の品、商家の順）、主食の売上（`stapleSale`）、餌の売上（`fodderSale`）、町の委託品の精算（`craftConsignment`：払える額が足りない時は、町と今月期日の農家の債権とで按分）、塩の工房への返済（`salt`）、農家の塩の掛けの回収（`ruralSaltReceivable`）。商家への返済の本体（`repayPayables`・`repayGrainTradePayables`）は商会資本のモジュールに残し、そこからの書き込みも債権の関数を通す。呼び出し元の式は変えていない（足す順で丸めの結果が変わるため、入れ子の合計 1 か所は呼び出し元に残した）。直接書き込みの検査に債権の規則を足し、payables.ts 以外が債権の欄を書くと落ちる（`ruralGrainPayable: 0` で空の金庫を作るのは書き込みに数えない）。商家の預かり金の残りかすを消す 1 か所（`delete tradeEscrow`）は `dropTradeEscrow` に移した（値は同じで、消した額が台帳に出る）。移す途中で気づいたこと（手順 2 で扱う）：干し草の未払い（`ruralHayPayable`）はどこでも積まれず、返済と解散だけが読む。§4.4 の `openAccount` は保存されておらず、`getOpenAccountCommitments` が毎回計算している。「市場が負っている額」の合計は場所ごとに中身が違う（工房の信用の貸せる額は穀物・干し草・農村の品・塩・町、塩の資金の使える額は穀物（0 未満も数える）・商家・塩、余剰の払い出しは塩と町、穀物の裁定取引は商家だけ）。市場の解散は商家への未払いのうち穀物の分（`grainTradePayables`）を合流しない（今の振る舞いのまま残した）。ビット一致は §18。 債権台帳の手順 2（同日）。市場の債権を `MarketTreasury.claims`（型 `MarketClaims`）の 1 つの記録にまとめた。中身は種類の名前の欄（`ruralGrain`・`titheGrain`・`ruralHay`・`ruralGoods`・`craft`・`salt`・`trade`・`grainTrade`・`ruralSaltReceivable`）で、まだ持ったことのない債権の欄は無い。農家への穀物の未払いは、無ければ 0 と読む。これで空の金庫を作る約 35 か所の `ruralGrainPayable: 0` が要らなくなり、外した。旧い 9 つの欄は MarketTreasury の型から消した。読み込み時の修復 `migrateLegacyClaims` は、旧い欄があれば `claims` に移して消す（0 の穀物の未払いは移さない）。何度回しても同じ結果になるので、版の印（`world.options.loadRepairs`）は付けず、経済の `fmg:world-loaded` と `fmg:map-layers-reinitialized` のたびに回す。直接書き込みの検査の債権の規則は、`.claims` への書き込みと旧い欄の名前の両方を見る。観測スクリプト（`scripts/lib/observeViews.mts`・`auditMarketTreasuryFlows.mts`）と基準値の probe は payables.ts を通して読む（docs/analytics の過去の分析スクリプトは、その時のコードの記録なので直していない）。保存の形が変わるので世界のハッシュはそのままでは基準値と比べられない。probe はハッシュを取る直前だけ各市場の債権を旧い形に並べ直し（ハッシュはキーを並べ替えて作るので、欄の有無と値だけが効く）、取った後で金庫をキーの順番ごと元に戻す。ビット一致は §19。

**Phase 4 進行中（2026-12-02、1 束目）。** §8 の 3 はユーザーの判断で「全モジュールまで」に決めた。先に、どの段で在庫の記録漏れ（`recordGoodFlow` で説明できない市場在庫の変化）が出ているかを段ごとに測った（[gapprobe.mts](../../analytics/goods-gap-20261202/gapprobe.mts)、2201 の 2 か月）。漏れが出るのは 7 段だけで、ほとんどは主食（穀物・小麦などの作物）だった。主食の市場在庫は独立した在庫でなく、穀倉（`FoodLedger`）の売れる分の写しで、食料の段が毎回 `ledger.exportable` などで上書きする。穀倉そのものの出入りは `recordAnnualGranaryFlow` に記録され、`recordGoodFlow` には来ないので、写しの書き換えが全部「漏れ」に見えていた（2 か月で約 80 万単位）。写しでない本当の漏れは、塩の市場間の発送と到着（輸送中の塩が市場在庫から消える）と、造船のわずかな量。在庫の書き込みの関数は [stockMoves.ts](../../../src/extensions/economy/generators/stockMoves.ts) に置いた。`postStock(row, goodId, delta, channel, digits)` と `setStock(row, goodId, next, channel)` で、丸めは各箇所の今のまま（`digits` は省略できない。4 桁・2 桁・丸めなしが混ざっている）。台帳は付けた時だけ動き（`setStockLedger`、段×チャネル×品目で合計する `startStockMoveTotals`）、解散する市場の行のように書き込み無しで消える在庫は `reportStockGone` で台帳に出す。`recordGoodFlow` は置き換えない。これは年間の収支・家畜のロット・原材料の需要・灰とガラスと樽の回りも書くので、今記録していない箇所に足すと数値が変わる。在庫の台帳は別に持ち、記録のある箇所はその呼び出しを残す。1 束目で、記録の無い書き込みの多いファイル（塩の物流、穀物の相乗り、食料の生産と消費の写し、新しい市場への塩の分け、戦略調達、開始時の備え、植民地の産出、市場の解散、品目の単位の移行、早送り、薬品）13 ファイル・28 行を移した。主食の写しの書き換えはチャネル `food.granarySync`。直接書き込みの検査に `.stock` の規則を足した（残り 32 ファイル・72 行。ギルド・学院・技術の知識の `stock` は 0〜1 の割合で品物でないが、grep では区別できないので行数で見張る）。ビット一致は [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §20。

**Phase 4 の 2 束目（2026-12-02）。** 記録の付いている大きなファイル 5 つ（markets-generator・production-generator・foodProcessingLedger・byproductExport・slaughter）の 32 行を移した。チャネルは、例えば鉱山の産出 `mine.supply`、町の産物の受け入れ `burg.receive`、農村の産物の受け入れ `rural.harvest`、加工の原料 `processing.recipeInput`、生鮮の腐敗 `food.freshSpoilage`、羊毛の輸出 `export.wool`、屠畜の頭数 `slaughter.heads`。その途中で検査の穴を見つけた。`marketGood.stock =` で行が終わり、右辺が次の行に続く書き込みは、`=[^=]` の正規表現に一致しない。農村の産物を市場に入れる本線（`production:rural` の羊 +191 万頭の出どころ）がこの形だった。検査の全規則（お金・債権・在庫）の `=[^=]` を `=(?!=)` に直した。新しく引っかかった行はほかに無かった。もう一つ、`market.goods[id] = { stock: … }` と行ごと置き換える書き込みは `.stock` の規則にかからない（exportStaging・guildTreasury・shipbuildingInitialStock・merchantTransportAssets）。これは最後の束で移し、検査にもその形を足す。残りは 27 ファイル・40 行（知識の 5 行を含む）。2201 の 2 か月で在庫の台帳を通らない変化は 607 万 → 42 万単位、段は 25 → 19。ビット一致は [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §21。

**Phase 4 の 3 束目（2026-12-02）。** 残りの品物の書き込みを全部移した（22 ファイル・35 行。市場在庫の消費、暖房、隊商の到着、輸出の準備と小売への戻し、衣料の購入、農村の織物、飼い葉、武器の盗難、征服の没収、製粉、海軍の交易、森のガラス、炉の灰、冬の屠畜、葬儀、輸送具の注文など）。`.stock` の規則に残るのは、ギルド・学院・技術の知識の 5 行（品物でない）と、織物の委託の見積もりが写しの行に書く 1 行だけ。後者は見積もりの写しが市場在庫でないので台帳に出さず、清算のときだけ `setStock` を通す小さな関数にまとめた。行ごと置き換える書き込み（`goods[id] = { stock: x, … }`）は `.stock` の規則にかからないので、stockMoves.ts に `replaceStockRow`（古い行の在庫を引き、新しい行の在庫を足して台帳に出す）を足して、ギルドの開業の材料、造船の開始時の在庫、開始時の主食の写しの 3 か所に使った。輸出の小売への戻しと川船の解体の 2 か所は、0 の行を置いてから `postStock` する形にした。検査には「在庫の入った行を丸ごと置く」形の規則（`stock row`）を足した。`stock: 0` の新しい行は数えない。2201 の 2 か月で、在庫の台帳を通らない変化（`unposted`）は全段で 0 になった。`recordGoodFlow` で説明できない変化は、主食の写し（穀物・小麦）、輸送中の塩、丸めのくず（段あたり 2.4 単位以下）だけ。ビット一致は [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §22。残るのは在庫の保存則のテストと `accountingGap` の付け替え。主食（穀物と作物）の収支は、市場の行（売ってよい分 `exportable` の写し）でなく穀倉の在庫（年齢別とあふれ、`granaryStock`、年間の収支と同じ定義）で取る（2026-12-02 ユーザー決定）。写しの書き換え `food.granarySync` は台帳に残すが保存則には入れず、穀倉への書き込み（約 50 行）も台帳に通す。

**Phase 4 の 4 束目（2026-12-02）。** 在庫の保存則のテスト [stockMoves.node.test.ts](../../../src/simulation/stockMoves.node.test.ts) を足した（sim-golden を 2 か月。品目ごとの市場の行の在庫合計の変化が在庫の台帳に出た量と一致すること、期間の収支の `accountingGap` が主食以外で 0 であること）。暖房の書き込みを一時的に直接の書き込みに戻すと落ちる（薪 −4,763、泥炭 −45）ことも確かめた。§4.5 の当初案（`moveGoods` で在庫と `recordGoodFlow` を一体にし、`accountingGap` を常に 0 にする）は、1 束目で `recordGoodFlow` を在庫の台帳と別に持つと決めたので、次のように読み替えた。期間の収支（[goodsBalanceLedger.ts](../../../src/extensions/economy/generators/goodsBalanceLedger.ts)）の `accountingGap` は「在庫の台帳を通らなかった変化」（期首 + 台帳に出た量 − 期末）にし、`ACCOUNTING_GAP` の印もこれで付く。今までの意味の値（記録された出入りで説明できない変化。主食の写し、輸送中の塩、丸めのくず）は `unrecordedFlow` として残し、台帳に出た量 `postedChange` とともに収支履歴の CSV に列を足した。期間の収支は stockMoves.ts の `addStockLedger` で台帳を聞く（測定の台帳 `setStockLedger` と並んで付けられる）。主食の写しの書き換え `food.granarySync` は聞かない。期間の収支の在庫は、年間の収支と同じく主食と作物を穀倉の在庫（`granaryStock`、年齢別とあふれ）で数える。品物の編集画面と収支の記録の在庫合計（economyTotals.ts の `getAllStockData`）も、作物は穀倉の各作物の在庫、穀物（主食の要約）は穀倉全体の在庫にした。今までは売ってよい分（`exportable`）だけを出していて、穀倉が備蓄で満ちていても主食がほとんど無いように見えた。シミュレーションの判断（食べる量、食料の備え、州の食料在庫）はもとから穀倉で数えていて、売り買いは売ってよい分を上限にする（備蓄の取り置きは売らない）。どちらも変えていない。穀倉の書き込みはまだ台帳に通していないので、主食と作物の `accountingGap` は 0 でない（次の束）。ビット一致は [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §23。

**Phase 4 の 5 束目（2026-12-02、Phase 4 の終わり）。** 穀倉への書き込みを在庫の台帳に通した。書き込みは約 60 か所あり、作物ロットと、それを合計した集計欄（作物ロットを持つ穀倉では写し）の二重の帳簿、作物ロットが初めてできたときの数え方の切り替え（集計欄から作物へ）、年齢の繰り上げが絡む。1 行ずつ出すと主食として出すか作物として出すかを箇所ごとに決めることになるので、穀倉に書く関数ごとに中身を [granaryMoves.ts](../../../src/extensions/economy/generators/granaryMoves.ts) の `trackGranary(穀倉, チャネル, …)` で包んだ。台帳が付いているときだけ、前後の `granaryStock` を比べて差を「穀倉」の動きとして出す。収支の定義（負の欄を 0 として数える規則、作物への切り替え）と台帳が必ず一致し、関数の中身は変えない（元の関数は名前に `Now` を付けて残し、同じ名前と引数の包み関数を前に置いた）。包んだ関数の中から包んだ関数を呼ぶときは外側だけが数える。包んだのは 18 の関数（食べた量 `granary.eaten`、収穫 `granary.harvest`、四半期の繰り上げと腐敗 `granary.quarter`、貯蔵の上限 `granary.storageCap`、売る分の引き出し `granary.tradeableDraw`、製粉 `granary.milling`、相乗りの出荷と到着 `granary.export`・`granary.arrival`、市場の間の移し `granary.transfer`、集計欄の同期 `granary.mirror` など）と、作物ロットを初めて作るところ。開始時の穀倉の作り直しと市場の解散は `reportGranary` で「なくなった」「来た」を出す。台帳（stockMoves.ts の `StockLedger.post`）には市場の行か穀倉か（`store`）を足し、期間の収支は主食と作物に穀倉の動きを、それ以外に市場の行の動きを足す。保存則のテストは穀倉の側（品目ごとの `granaryStock` の合計の変化と穀倉の動きの一致）と、主食を含めた全品目の `accountingGap` = 0 を見る。食べた量を一時的に台帳から外すと落ちる（作物 −7,622）ことも確かめた。検査には穀倉の欄の規則（`granary`）を足し、今書いているファイルを件数つきで一覧にした（どの関数の中かは grep では分からないので、新しいファイルや行は確かめてから一覧に足す）。2201・2203 の 25 か月で、全品目の `accountingGap` がどの月も 0。ビット一致と、写しの行の調べで見つかった穀物の交易の問題は [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §24。

**穀物の一般の交易を外した（2026-12-02〜03）。** 5 束目の写しの行の調べで、一般の交易が主食の要約の穀物を、穀倉を動かさずに運んでいた（25 か月で 7〜9 万単位）。ユーザーの決定で、作物と同じく一般の交易の品目から外した（[grain-phantom-trade-20261202](../../analytics/grain-phantom-trade-20261202.md)、[settled-questions](../settled-questions.md)）。数値が変わる直しなので、Phase 5 から先の数値同値の確認は新しい基準値 `baseline2-$N.json` と比べる（[settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §25）。

**Phase 5 完了（2026-12-03）。** 決済報告 `MonthlySettlementReport` を [settlementReport.ts](../../../src/extensions/economy/generators/settlementReport.ts) に置いた。1 回の `production.settle` ごとに 1 本で、期間は前の決済の終わり（記録を始めた時点）から今回の決済の終わりまで（食料暦の tick と日々の段も入る）。中身は、口座種別ごとのお金の期首・期末・台帳に出た額・残差（期末 − 期首 − 台帳）、段×チャネル×口座種別の動き、債権の種類ごとの期首・期末（市場の債権と国の公債・外債）、品目ごとの在庫の期首・期末・台帳・残差（期間の収支と同じ数え方で、主食と作物は穀倉）、段×チャネル×品目×置き場（市場の行・穀倉）の動き、残差の最大値（`conservation`）。お金はコイン、品物は単位で、同じ欄に混ぜない。期間を閉じるのは `production.settle` の終わりの `closeSettlementPeriod(request)` で、記録していない時は何もしない。書き出しは `npm run sim -- <map> --settlement-reports f.ndjson`（1 行 1 本）と、Balance History の「決済報告（NDJSON）をダウンロード」（地図の準備ができた時点から記録）。§4.6 の「`npm run sim` が標準で書き出す」は、書き出す先のファイルを指定するオプションにした（記録の重さは sim-golden の 3 か月で約 11 秒のうちばらつきの内）。段名の観測（`tickProfiler`）とお金の台帳は 1 枠しかなかったので、在庫の台帳と同じ「追加の聞き手」（`addTickStepObserver`・`addMoneyLedger`）を足し、`--money-flows` や probe 自身の記録器と並べて付けられるようにした。記録してもビット一致は変わらない（2201・2203 の 25 か月、[settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §26）。本物の地図の 25 か月で、年明けの期間にだけギルドの金庫の残差（−190〜−350）が出た。年次のギルドの更新（[guildKnowledge.ts](../../../src/extensions/economy/generators/guildKnowledge.ts)）が、働き手のいなくなった会館を技術の衰えで一覧から外す時、金庫の残高ごと捨てていた（書き込みが無いので台帳に出なかった。Phase 3 の保存則のテストは 2 か月で年をまたがない）。数値は変えず、`reportGuildCashGone`（チャネル `guild.hallDecayed`）で消えた額を台帳に出すようにした。このお金の行き先は、同日のユーザーの決定で、同じ町のギルドへの合流か町の領主へ戻すことにした（§8 の 5）。新しい分析は報告を読む形で書く（下の Phase 5 の節）。古い `docs/analytics/*/probe.mts` は書き換えない（基準値の probe だけ、`FMG_SETTLEMENT_REPORTS` で報告を一緒に記録できるようにした）。

**Phase 6 完了（2026-12-03、数値の変化はユーザーが受け入れ）。** 食料消費・食料生産・穀物裁定・四半期の段・家畜ロットの整理を、`MONTHLY_SETTLEMENT_STEPS` の先頭の群 `foodCalendar` に移した。tick の `economy.foodCalendar` は、またいだ暦月を記録して決済を予約するだけ。食料の段の乱数は今までと同じ系列 `economy.foodCalendar`（群の `around`）。`production.settle` の要求に決済する月（`month`、Fast-Forward は `firstMonth`）を載せ、飼料の期間は食料の段の終わりに 1 か月ずつ進める（要求の `livestockFeedPeriod` は無くした）。Fast-Forward は食料の段だけを月ごとに本当に回し、残りを今の `applyFastForwardEconomySettlement` に替える。時の数え方の決まりは [advance-time.md](../../simulation/advance-time.md) §6.1。計測（[settlement-phase6-20261203](../../analytics/settlement-phase6-20261203.md)）: 変わるのは主に、海軍の賃金 1 日分（月に約 30〜36 コイン）が食料の支払いより先に町の家計へ届くこと。25 か月目の差は口座ごとに数 % だが、変更前のコードで家計 1 つに最初だけ 30 コインの差を付けた対照と同じ規模。ここから先の基準値は `phase6-$N.json`。計測で見つかった海軍の賃金の丸めは [navy-wage-rounding.md](navy-wage-rounding.md) で直した（2026-12-03。そこから先の基準値は `navywage-$N.json`）。

**次の作り直し（2026-12-03、ユーザーの方針）。** 行き先の辿れない支払いは、この計画のような作り直しを何回か繰り返して、全部洗い出す。今見えている候補は [navy-wage-rounding.md](navy-wage-rounding.md) §8 と [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §2.2。

---

## 1. 目的

校正のたびにレビューで二重計上・取りこぼしが見つかる。原因は個々の式ではなく、**「いつ・どこで・何回」お金と品が動くかがコードを読んでも一か所で分からない**ことにある。Advance Time で時間を進めた時の経済処理を次の形にする。

1. 1 か月の経済決済は**1 つの段の一覧**（順序・各段が動かす口座と在庫）として読める。
2. お金の移動は**振替関数 1 つ**を通り、品の移動は**在庫移動関数 1 つ**を通る。どちらも記録（台帳）と一体なので、記録漏れ・二重記録が構造的に起きない。
3. 決済の終わりに**保存則**（お金と品の出入りの合計＝残高の変化）を自動で確かめ、計測はその決済報告を読むだけにする。

**ゲームの数値は変えない**（§5 で「数値同値」と書いた段階）。数値が変わる段階は分けて、計測とユーザーの判断を通す。

---

## 2. 現状の問題（調査結果）

### 2.1 1 か月の決済が 3 層・3 ファイルに分かれている

Advance Time の 1 日 ＝ 1 tick（P2-5 の不変条件、[advance-time-loop-reduction.md](../advance-time-loop-reduction.md) §2.1）。経済の月次決済は、その tick の中と後に次の順で散らばる。

| 層 | 場所 | 中身 |
| --- | --- | --- |
| ① tick system | [simulation.ts:2724](../../../src/extensions/economy/simulation.ts#L2724) `economy.foodCalendar` | 暦月をまたいだ数だけ: 食料消費 → 主食代の記録 → 食料生産 → 穀物の裁定取引、四半期ごとに盗賊・非食用需要。最後に「生産決済が N 回分たまった」と記録して microtask を予約 |
| ② 予約の消化 | [simulation.ts:2092](../../../src/extensions/economy/simulation.ts#L2092) `drainProductionSettlement`（day finalizer または microtask） | たまった回数、`production.settle` コマンドを発行。食料消費を ① で済ませた回数を `foodSettlementsAlreadyApplied` で差し引く |
| ③ コマンド本体 | [simulation.ts:913](../../../src/extensions/economy/simulation.ts#L913) `production.settle` | `Production.produce()` → 暖房 → 金属工房 → 宿 → （食料消費）→ 家計支出 → 農村の町での支出 → 委託精算 → 工房信用 → 商会資本 → 市場余剰払出 → 町の公共事業 → 税 → 市場解散 → 集計 |
| ④ その中 | [production-generator.ts:468](../../../src/extensions/economy/generators/production-generator.ts#L468) `Production.produce()` | 開始処理（約 40 段: 農村生産・鉱山・塩・冬の屠畜・鋳造・価格・**委託精算**・購買予算・製粉・領主の取り分…）→ 町ごとのループ（売上・ギルド・工房利益）→ 終了処理 |

月次の順序を知るには `simulation.ts` の 2 か所と `production-generator.ts` の開始処理を並べて読む必要がある。年次処理は別の tick system 群（`economy.annual*`、`settleAnnualOnce` 44 か所）にある。

### 2.2 同じ精算を複数の場所から呼んでいる

| 処理 | 呼び出し位置 | 二重を防ぐ仕組み |
| --- | --- | --- |
| `settleMonthlyFoodConsumption` | ① [simulation.ts:2737](../../../src/extensions/economy/simulation.ts#L2737) と ③ [simulation.ts:951](../../../src/extensions/economy/simulation.ts#L951) | `skipFoodConsumption` フラグと `foodSettlementsAlreadyApplied` カウンタ |
| `Markets.settleCraftConsignments` | ④ 開始処理 [production-generator.ts:676](../../../src/extensions/economy/generators/production-generator.ts#L676) と ③ 需要の後 [simulation.ts:959](../../../src/extensions/economy/simulation.ts#L959) | 無し（月 2 回が仕様）。S1b の按分を両方に入れ忘れ、S1b-rev2 で直した（[20261201-balance.md](20261201-balance.md) §1.7） |
| `Taxes.collectTaxes` | ③、再生成、初期生成、**マップ読み込み時** [simulation.ts:2814](../../../src/extensions/economy/simulation.ts#L2814) | コメントは「冪等」だが、前サイクルの `deals` の税を国庫へ足す実装（§2.4 B） |
| `MetallurgWork.settleMonthly` | simulation.ts の 8 か所 | 呼び出し側の文脈任せ |

`skipFoodConsumption` は名前と違い「暦月の決済か、生産者の変更による臨時の決済か」も兼ねており、商会資本の精算と市場解散の有無もこのフラグで決まる（[simulation.ts:968-983](../../../src/extensions/economy/simulation.ts#L968-L983)）。1 つのフラグが 3 つの意味を持つ。

### 2.3 お金と品の書き込みが散らばり、記録が任意

| 対象 | 直接代入の数 |
| --- | ---: |
| `burg.treasury` / `state.treasury` など `.treasury` | 153 か所 / 56 ファイル |
| `marketTreasury.balance` | 77 か所 / 38 ファイル |
| `.wealth`（人物・家計） | 42 か所 / 21 ファイル |
| 市場の在庫 `.stock` | 100 か所 / 45 ファイル |
| 未払い（`craftPayables`・`ruralGrainPayable`・`ruralGoodsPayable`・`saltPayables` 等） | 35 ファイル |

- 品の方には `recordGoodFlow` と `accountingGap`（記録されなかった在庫変化）がある（[goodsBalanceLedger.ts](../../../src/extensions/economy/generators/goodsBalanceLedger.ts)）。しかし記録は書き込み側が自分で呼ぶ約束で、呼び忘れも二度呼びも防げない。
- お金の方には台帳が無い。[auditMarketTreasuryFlows.mts](../../../scripts/auditMarketTreasuryFlows.mts) は「市場の金庫には借方の関数が 1 つも無い」ので、`balance` にアクセサを被せてスタックトレースから呼び出し元を推定している。
- 未払いの弁済順位（委託・農村の穀物/干し草/品・塩・商会・掛け）が、`markets-generator.ts`・`payOutMarketSurplus`・`saltFinance.ts` などに分かれている。

### 2.4 二重決済の 2 つの疑い（2026-12-02 確認済み）

コードを読んで見つけた、二重計上になり得る経路。確認の結果は [settlement-audit-20261202](../../analytics/settlement-audit-20261202.md):

- **A は今は起きない。** 昇格を出す 2 か所（村の昇格・フロンティアの入植）がどちらも 1 月 1 日だけに動き、その日は必ず暦月の決済があるので 1 回にまとまる。月の途中に予約する処理が足されると起きる形は残る。
- **B は起きている（ブラウザでの読み込みだけ。ヘッドレス計測には影響なし）。** 税の再計上どころではなく、火薬時代 off の地図では `refreshEconomyForGunpowderEra` が読み込みのたびに市場を作り直し（金庫・在庫・未払いを捨てる）、生産を 1 か月分回す。`collectTaxes` は国の月の財政を丸ごと回す関数で、読み込みごとに国庫が通常の月の 2〜3 倍減る。

以下は確認前に書いた疑いの記述。

- **A. 月の途中の臨時決済が 1 か月分を丸ごと回す。** 村が町に昇格すると（`fmg:settlement-promoted`、[simulation.ts:2134](../../../src/extensions/economy/simulation.ts#L2134)）`markProductionDirty()` と `scheduleProductionSettlement()` が呼ばれる。その日に暦月の決済が無いと、`drainProductionSettlement` は `times = max(0, dirty ? 1 : 0) = 1` で payload 無しの `production.settle` を発行し、**生産・食料消費・家計支出・税・余剰払出を 1 か月分**余計に回す。昇格が Advance Time 中に起きる頻度と、月あたりの `production:settle` 回数を数える。
- **B. 読み込みのたびに前月分の税をもう一度取る。** `deals` は経済スライスとしてセーブされ（[extensionStateSlices.ts:45](../../../src/runtime/extensionStateSlices.ts#L45)）、次の生産サイクルの最初まで消えない。`fmg:map-layers-reinitialized` は `Taxes.collectTaxes()` を呼び、これは `deals` の `tax` を国庫と市場通行税口座へ足す（[taxes-generator.ts:203-232](../../../src/extensions/economy/generators/taxes-generator.ts#L203-L232)）。計測は読み込みから始まるので、全計測の 1 か月目の国庫に乗っている可能性がある。

### 2.5 計測が内部の値を直接読む

`docs/analytics/` の計測スクリプトは `.mts` 235 本・`.py` 80 本あり、少なくとも 74 本が `marketTreasury`・`craftPayables` などの内部の値を直接読む。単位（量か値打ちか。例: バスケットの `byGood` は値打ちで、`sinks` / `ruralIn` は［量, 値打ち］）と「どの時点の残高か」を毎回書き手が決めるため、計測側でも二重計上・取り違えが起きる。

### 2.6 時を数える方法が混在

暦月をまたいだ数（`calendarMonthsCrossed`）、経過日数の繰り越し（`cadencePhase` 9 種）、年の一度きり（`settleAnnualOnce` 44 か所）、`effectiveDays` 比例（12 モジュール）、Fast-Forward の粗いゲート。それぞれ正しいが、新しい処理を足す人がどれを使うべきかの決まりが無い。

---

## 3. 守る不変条件

1. **P2-5**: Advance Day×30 と Advance Month×1 が同じ状態・tickCount・RNG 消費・イベントを作る。日＝1 tick は変えない。
2. **RNG**: 生産決済は `runWithSimulationRandom("economy.productionSettlement", …)` の独立ストリームを使い続ける。段の並べ替えで RNG の消費順を変えない（変える段階は「数値が変わる」に分類）。
3. **数値同値**: 「数値同値」の段階は、`world-2201` / `world-2203` の 25 か月計測（キャラバン襲撃 off で決定的）で、月ごとの市場・町・国・家計の残高と商品収支台帳が**ビット一致**すること。丸め（`rn(…, 2)`）の位置と順序も変えない。
4. **セーブ互換**: 保存形式を変える段階は移行（load repair）を付ける。
5. **性能**: `npm run perf:advance-year` で悪化 5% 以内。振替関数は町ごとのループの中でも呼ばれるので、割り当てを増やさない形にする。

---

## 4. 目標の形

### 4.1 月次決済パイプライン（`monthlySettlement.ts`）

[tickSystemIds.ts](../../../src/extensions/economy/tickSystemIds.ts) と同じ考え方で、月次決済の段を一覧として 1 つのモジュールに置く。

```ts
export const MONTHLY_SETTLEMENT_STEPS = [
  { id: "food.consumption", run: settleMonthlyFoodConsumption, moves: ["granary", "householdWallet"] },
  { id: "food.production", … },
  { id: "rural.collect", … },
  …
  { id: "payables.midMonth", run: settlePayables("midMonth"), moves: ["marketTreasury", "burgTreasury", "ruralWallet"] },
  { id: "taxes", … }
] as const satisfies readonly SettlementStep[];
```

- 段の順序は今の実行順そのまま（Phase 1 は並べ直すだけ）。
- `moves` は各段が動かしてよい口座・在庫の宣言。テストで「宣言外の口座を動かしたら失敗」にできる（Phase 3 以降、振替関数が段 ID を知るので検査できる）。→ 実装した（2026-12-03、§10）。
- 決済の入口は 1 つ: `runMonthlySettlement({ month, kind })`。

### 4.2 決済の種類を型で分ける

| `kind` | いつ | 回す段 |
| --- | --- | --- |
| `calendarMonth` | 暦月をまたいだ時 | 全段 |
| `producerRefresh` | 町の昇格・市場領域の変化など | 価格・割り当て・指標の再計算だけ（**期間の量を動かす段は回さない**。§2.4 A の結果を見てユーザーが決める） |
| `regenerate` / `initial` | 生成・再生成 | 今の再生成手順（別一覧） |
| `fastForward` | Fast-Forward | 今の `applyFastForwardEconomySettlement` |

`skipFoodConsumption` と `foodSettlementsAlreadyApplied` は無くす。

### 4.3 振替関数と口座

```ts
type AccountRef =
  | { kind: "burg"; id: number } | { kind: "market"; id: number } | { kind: "state"; id: number }
  | { kind: "urbanHousehold"; burgId: number } | { kind: "ruralHousehold"; marketId: number }
  | { kind: "character"; id: number } | { kind: "guild"; id: number } | { kind: "external"; channel: string };

transfer(from: AccountRef, to: AccountRef, amount: Coin, channel: string): Coin; // 実際に動いた額を返す
```

- 残高を直接書くのは口座モジュールだけ。他は `transfer` を通る。
- 鋳造・輸出入・消滅は `external` 口座との振替として表す。これで「`external` 以外の口座の合計の変化 ＝ `external` との純振替」が月ごとに確かめられる（保存則）。
- 段 ID とチャネルごとの合計が自動で集まるので、`auditMarketTreasuryFlows.mts` のスタックトレース推定は不要になる。
- `Coin` と `Units` は branded type にし、量と値打ちの取り違えを型で止める。

### 4.4 未払い（債権）台帳

`craftPayables`・`ruralGrainPayable`・`ruralHayPayable`・`ruralGoodsPayable`・`saltPayables`・商会未払・`openAccount` を、市場ごとの 1 つの債権台帳にまとめ、弁済順位と按分の規則を 1 関数 `settlePayables(market, phase)` に置く。月初と月中で同じ規則を別々に書く必要が無くなる（S1b-rev2 の取りこぼしの型）。

### 4.5 在庫移動関数

`moveGoods(market, goodId, units, flow: GoodFlowCategory)` で在庫の変更と `recordGoodFlow` を一体にする。`accountingGap` は常に 0 になり、0 でなければテストが落ちる。

### 4.6 決済報告（計測の正本）

月次決済の終わりに `MonthlySettlementReport` を作る: 口座種別ごとの期首・期末残高、段×チャネルの振替合計、債権台帳の期首・期末、商品収支（既存の goods ledger）、保存則の残差。`npm run sim` がこれを標準で書き出し、分析スクリプトは報告を読むだけにする。

---

## 5. 段階

| 段階 | 内容 | 数値 | 規模の目安 |
| --- | --- | --- | --- |
| **0** | 計測の土台と疑いの確認 | 変えない | 小 |
| **1** | 月次決済を段の一覧へ移す | 同値 | 中 |
| **2** | 決済の種類を型で分ける | §2.4 A 次第 | 小〜中 |
| **3** | 振替関数・口座・債権台帳 | 同値 | 大（ファイル群ごとに分割） |
| **4** | 在庫移動関数 | 同値 | 大（同上） |
| **5** | 決済報告と計測スクリプトの移行 | 変えない | 中 |
| **6** | 食料暦をパイプラインへ入れる・時の数え方の決まり | 変わる | 中 |

### Phase 0: 計測の土台と疑いの確認（振る舞いは変えない）

1. **基準値の取得**: 今の HEAD で `world-2201` / `world-2203` を 25 か月、キャラバン襲撃 off で回し、月ごとの全口座残高・債権・商品収支を JSON で保存する（以後の「数値同値」の比較元）。2 枚は同時に走らせる。
2. **決済回数の数え上げ**: `production:settle` の月あたり回数と `kind`（暦月か臨時か）を数える計測を足す → §2.4 A の頻度。
3. **読み込み時の税**: 読み込み直後の `collectTaxes` の前後で国庫と通行税口座の差を記録 → §2.4 B の有無と大きさ。
4. **お金の保存則チェッカー（暫定）**: `auditMarketTreasuryFlows.mts` のアクセサ方式を町・国・家計にも広げ、テストから呼べる形にする。今の残差を記録する（0 でない箇所が既存の計上漏れの一覧になる）。
5. 2・3 が不具合と分かったら、このリファクタリングを待たずに個別の修正として直し、[settled-questions.md](../settled-questions.md) か本書に記録する。

完了条件: 基準値 JSON、回数と残差の表、A・B の結論。

### Phase 1: 月次決済を段の一覧へ移す（数値同値）

1. `production.settle` の本体（[simulation.ts:938-984](../../../src/extensions/economy/simulation.ts#L938-L984)）と `Production.startProductionCycle` / `finishProductionCycle` の段を、`monthlySettlement.ts` の一覧へ**今の順序のまま**移す。町ごとのループは 1 つの段として残す。
2. §2.2 の重複呼び出しを一覧上で並べ、各重複に「なぜ 2 回か」を段の注記として書く（委託精算の月初・月中など）。理由が無いものは Phase 2 の候補に回す。
3. 段の順序テスト（`tickSystemOrder.test.ts` と同じ形）を足す。
4. Phase 0 の基準値とビット一致を確認する。

### Phase 2: 決済の種類を型で分ける

1. `runMonthlySettlement({ kind })` を入口にし、`skipFoodConsumption` / `foodSettlementsAlreadyApplied` を消す。この時点では `calendarMonth` の段を今と同じにする（同値）。
2. `producerRefresh` で何を回すかは Phase 0 の A の結果を見て**ユーザーが決める**。期間の量を動かす段を外すなら数値が変わるので、25 か月計測で比べて記録する。

### Phase 3: 振替関数・口座・債権台帳（数値同値、分割して進める）

1. `accounts.ts`（口座の読み書き）と `transfer()` を作る。丸めは今と同じ `rn(…, 2)` を同じ側に掛ける。
2. 移す順: 市場金庫（77 か所）→ 町の金庫 → 国庫 → 家計・人物。1 PR あたり 5〜10 ファイル程度。各 PR で基準値とビット一致を確かめる。
3. 直接代入を禁じる検査（`npm run lint` に足す grep 検査、移行済みファイルの許可リスト方式）を最初の PR で入れ、許可リストを毎 PR で減らす。
4. 債権台帳（§4.4）は市場金庫の移行の後。保存形式が変わるので load repair を付ける。
5. 移行が終わったら保存則テストを `vitest` に入れる（短い期間・小さい地図）。

### Phase 4: 在庫移動関数（数値同値、分割して進める）

Phase 3 と同じやり方で `.stock` の 100 か所を `moveGoods` へ移す。最後に `accountingGap ≠ 0` をテストで失敗にする。

### Phase 5: 決済報告と計測スクリプトの移行

1. `MonthlySettlementReport`（§4.6）を作り、`npm run sim` と `balance-history` コントローラから書き出す。
2. 次の校正作業から、新しい分析は報告を読む形で書く。古い `docs/analytics/*/probe.mts` は書き換えない（記録として残す）。

報告の読み方（2026-12-03 実装）:

- 出し方: `npm run sim -- <map.fmg> --months N --settlement-reports out.ndjson`（`--sample-every-months` と一緒でもよい）。自前の probe では `startSettlementReports(report => …)` を地図の読み込みの後に呼ぶ。
- 1 行が 1 回の決済。`kind` は `calendarMonth`（`months` = 1）か `fastForward`（`months` = まとめて決済した月数）。`start` と `end` は前の行の `end` と次の行の `start` がつながる。
- お金: `money.opening` / `closing` / `posted` / `residual` は口座種別（`market`・`burg`・`state`・`urbanHousehold`・`ruralHousehold`・`character`・`guild`・`statePurse`・`department`・`tradeCapital`・`tradeEscrow`・`lordPurse`）ごとのコイン。`money.flows` の `{ step, channel, kind, amount }` は、`measureTickStep` の段名・チャネル・口座種別ごとの合計（負は払い出し）。同じ動きの両側は別のチャネル名のことが多いので、チャネルごとの合計は 0 にならない。
- 債権: `claims.opening` / `closing`。`titheGrain` は `ruralGrain` の内、`grainTrade` は `trade` の内、`ruralSaltReceivable` は農家が市場に負う額。`craft` は委託品の代金（値打ち）。
- 品物: `goods.stocks` の `{ goodId, good, store, opening, posted, closing, residual }` は単位。主食と作物は穀倉（`store: "granary"`）、他は市場の行。`goods.flows` の `{ step, channel, goodId, store, units }` は両方の置き場の動きを全部持ち、主食の市場の行の写しの書き換え（`food.granarySync`）も入る（`goods.stocks` の `posted` には数えない）。
- `conservation.money` / `goods` は残差の絶対値の最大。0 でなければ、台帳を通らない書き込みがある（直接書き込みの検査とテストが見張っているので、出たら不具合）。

### Phase 6: 食料暦をパイプラインへ入れる・時の数え方の決まり（数値が変わる）

1. ① の食料消費・食料生産・穀物裁定を月次決済の段にし、tick system は暦月の数を数えるだけにする。今は食料が tick の中、生産が tick の後なので、同じ日の他の system（造船・人口など）から見える順序が変わる。**数値が変わるので、25 か月計測で比べてユーザーの判断を通す。**
2. 新しい処理を足す時の決まりを本書と [advance-time.md](../../simulation/advance-time.md) に書く: 月次は段の一覧へ、年次は `settleAnnualOnce`、日次は `effectiveDays` 比例。`cadence.every` と `currentDay === 1` は使わない。

時の数え方の決まり（詳しくは [advance-time.md](../../simulation/advance-time.md) §6.1）:

| 周期 | 置き場所 | 数え方 |
| --- | --- | --- |
| 月次・四半期 | `MONTHLY_SETTLEMENT_STEPS`（生産の中は `PRODUCTION_CYCLE_STEPS`） | 1 回の決済 = 1 暦月。四半期は段の `when` |
| 年次 | 年次の tick system | `settleAnnualOnce` |
| 日次 | 日次の tick system | `effectiveDays` に比例。端数は `cadencePhase` |

`cadence.every` を周期に使わない。`currentDay === 1` も使わない。

---

## 6. やらないこと

- 日＝1 tick の廃止や、Advance Month を 1 回の呼び出しにまとめること（P2-5、[advance-time-loop-reduction.md](../advance-time-loop-reduction.md) §2）。
- 経済の式・係数・ゲームデザインの変更（Phase 2 と 6 の、計測を通した変更を除く）。
- Nobility・人口動態・軍事の tick。
- `economyContext` の可変グローバルの解消（coupling-audit T3）。振替関数が口座の書き込みを 1 か所に集めるので、T3 の一部はここで進むが、全体は扱わない。

## 7. 進め方

- 校正（[20261201-balance.md](20261201-balance.md) の課題）と同じブランチで混ぜない。今の作業をコミットした後、`feature/economy-settlement-pipeline` を切る。Phase 0 の A・B の修正だけは校正ブランチに先に入れてよい。
- 数値同値の段階は、基準値とのビット一致を PR ごとの完了条件にする。ずれたら、その PR の中で原因を特定してから進む（ずれを許容して先へ行かない）。
- 計測は 2 枚同時に走らせる（M4 専用機）。

## 8. ユーザーの判断が要る点

1. ~~§2.4 A が実在した場合、臨時の決済（`producerRefresh`）で回す段をどこまでにするか（Phase 2）~~ → 臨時の決済を無くす（2026-12-02 決定）。生産者の変更は次の暦月の決済を待つ。
2. ~~Phase 6 の食料暦の統合で数値が変わることを受け入れるか、やらないか。~~ → 受け入れる（2026-12-03 決定、[settlement-phase6-20261203](../../analytics/settlement-phase6-20261203.md)）。基準値は `phase6-$N.json`（海軍の賃金を直した後は `navywage-$N.json`）。
3. ~~Phase 3・4 を全モジュールまで進めるか、金庫と債権台帳（二重計上が実際に出ている所）までで止めるか。~~ → 全モジュールまで（2026-12-02 決定）。Phase 3 は既にお金の欄を全部移していた。Phase 4 は市場の在庫の書き込み 100 か所を全部 stockMoves.ts に移し、最後に在庫の保存則をテストで見張る。
4. ~~Preparing economy の `finishCycle` で `settleIronwareHouseholds`・`settleIronwareBuyers` を回すか~~ → 回す（2026-12-02 決定）。生成の生産の時点で町の家計・農村の財布・町の金庫・国庫は既にある（家計は最初に読んだ時に入る）。同じ財布の家計の食品・織物の段は元から回っていた。
5. ~~衰えて一覧から外れるギルドの会館の金庫（チャネル `guild.hallDecayed`、2201・2203 の 25 か月で年明けに 190〜350）を、今のように消すか、町の金庫など誰かに移すか。~~ → 同じ町で技術の値が一番大きいギルドに合流させ、無ければ町の領主（市場の権利の持ち主）に戻す（2026-12-03 決定）。[guildKnowledge.ts](../../../src/extensions/economy/generators/guildKnowledge.ts) の `passOnDecayedHallTreasury`。数値が変わったので、ここから先の数値同値の確認は `guildhall-$N.json` と比べる（[settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) §27）。

## 9. 次の校正フェーズへ持ち越すもの: 決済の中の `getSimulationMonth()`（2026-12-03 決定）

ブランチのレビューで見つかった。直すと数値が変わるので、このブランチでは直さず、次の校正フェーズで直す（ユーザーの判断）。

**問題。** 月次決済は月をまたいだ日に回るので、N 月分の決済の時点で `getSimulationMonth()` は N+1 を返す。[advance-time.md](../../simulation/advance-time.md) §6.1 の「決済する月は段に渡る `month` を使う」に合わない箇所が、移す前のコードのまま残っている。

**`livestockFeedMonth()` も決済する月を返さない。** sim-golden を 1 日ずつ 3 か月進めて、段の中で読んだ値（2026-12-03）:

| 決済する月（`month`） | `getSimulationMonth()` | 食料の段の最初の `livestockFeedMonth()` | `Production.produce` の `livestockFeedMonth()` |
| ---: | ---: | ---: | ---: |
| 1 | 2 | 1 | 2 |
| 2 | 3 | 2 | 3 |
| 3 | 4 | 3 | 4 |

飼料の期間は食料の段の終わりに 1 つ進むので、生産の段では翌月を指す。つまり今の生産は、飼料・牧草・農村の労働・作物の季節とも翌月で動き、食料の段の収穫だけが決済する月で動いている。レビューの修正案の「`livestockFeedPeriod()` に揃える」だけでは、1 か月のずれは直らない。

**お金の返済と給与（レビューの指摘）**

- [payables.ts](../../../src/extensions/economy/generators/payables.ts) の `settleSurplusPayout`・`settleStapleSale`・`settleCraftConsignment` の `isGrainRepaymentMonth(getSimulationMonth())`。1 日ずつ進めると、四半期の返済は 2・5・8・11 月分の決済（3・6・9・12 月 1 日）で起きる。数か月分の決済が 1 回で回る時（Fast-Forward の食料の段、まとめた `advanceTime`）は、どの月も終わった日の月で判定される。まとめて 1 年進めて 1 月に終わると、その間の `settleStapleSale` の四半期の返済は 1 度も起きない。
- [personalCash.ts](../../../src/extensions/economy/generators/personalCash.ts) の `settleRosterCash` の二重実行よけの鍵 `年:月`。数か月分の決済が 1 回で回ると、2 か月目から飛ばされる。

**同じ読み方をしている、ほかの候補（レビュー対応の時に検索で見つけた。決済の中から呼ばれるか、どの月を指すべきかは 1 つずつ確かめる）**

- 余剰の払い出しの収穫の備え: [householdWealth.ts](../../../src/extensions/economy/generators/householdWealth.ts) の `getHarvestCashReserve`。過去の農家からの買い入れを書く側の月の数え方と、一緒に直す。
- 季節: [production-utils.ts](../../../src/extensions/economy/generators/production-utils.ts)（作物）、[dairy.ts](../../../src/extensions/economy/generators/dairy.ts)（搾乳期）、[heating.ts](../../../src/extensions/economy/generators/heating.ts)（気温）、[slaughter.ts](../../../src/extensions/economy/generators/slaughter.ts)（夏の皮）、[saltProduction.ts](../../../src/extensions/economy/generators/saltProduction.ts)（天日塩）、[foodProcessingLedger.ts](../../../src/extensions/economy/generators/foodProcessingLedger.ts)（干しぶどう、倉の気候）、[millCapacity.ts](../../../src/extensions/economy/generators/millCapacity.ts)（風車）、[markets-generator.ts](../../../src/extensions/economy/generators/markets-generator.ts)（農村の産出）。
- 月の鍵: [goodsAnnualBalance.ts](../../../src/extensions/economy/generators/goodsAnnualBalance.ts)、[metallurgWork.ts](../../../src/extensions/economy/generators/metallurgWork.ts)、[innStays.ts](../../../src/extensions/economy/generators/innStays.ts)、[urbanCraftCapacity.ts](../../../src/extensions/economy/generators/urbanCraftCapacity.ts)。書く側と読む側が同じ数え方なら 1 か月ずつ進める限り害は無い。片側だけ変えない。

**進み（2026-12-03、上の候補は全部見終えた）**

- 飼料の期間は、決済する月に合わせる（ユーザーの判断）。実装した。上の表の右端の列は、今は決済する月（1・2・3）を返す。計測と、採用しなかった形は [settlement-feedmonth-20261203](../../analytics/settlement-feedmonth-20261203.md)。比較元は `feedmonth-$N.json` に替わる。
- 生産の段からは `getSettlementMonth()` で決済する年と月を読める。
- 穀物の掛けの返済も、決済する月で判定する。3・6・9・12 月分の決済で返す。計測は [settlement-repaymonth-20261203](../../analytics/settlement-repaymonth-20261203.md)。商家の資本が 13〜24 か月目の平均で 10〜20% 減り、原因は切り分けていない。比較元は `repaymonth-$N.json` に替わる。
- 給与（`settleRosterCash` の二重実行よけの鍵）は、決済する月の翌月を鍵にする。1 か月ずつの進行では前の鍵と同じ値で、2201・2203 の 13 か月は `repaymonth-$N.json` と世界のハッシュが全月一致。まとめて決済する時は月ごとに 1 回ずつ走る。決済する月そのものを鍵にしないのは、世界の準備が開始月の鍵で 1 回払っていて、開始月の決済が飛ぶため。
- 季節と支払いの月は `getEconomicMonth()`（決済の間は決済する月、外では現在の月）で読む。作物と農村の産出、搾乳・夏の皮・暖房・塩・干しぶどう・倉の気候・風車、収穫の備えが読む。計測は [settlement-seasonmonth-20261203](../../analytics/settlement-seasonmonth-20261203.md)。比較元は `reservemonth-$N.json` に替わる。
- 月に 1 回だけの仕事の鍵は `getSettlementRunMonth()`（決済の間は決済する月の翌月、外では現在の月）。給与と、金工の仕事（`metallurgWork.ts` の `lastSettledMonth`）が使う。金工も、まとめて決済すると 2 か月目から飛ばされていた。2201・2203 の 13 か月は `reservemonth-$N.json` と世界のハッシュが全月一致。
- `getSimulationMonth()` のまま残すもの:
    - `goodsAnnualBalance.ts` の月の欄: 1 日の日次処理が、決済より先に新しい月の欄を開く。決済だけ前の月に戻すと、同じ月の欄が 2 つできる。そのため N 月分の決済の動きは N+1 月の欄に入る。
    - 薪と泥炭の記録の鍵（`getWoodSupplyMonthKey`）: 同じ決済の中で書いて読む。
    - `innStays.ts`・`urbanCraftCapacity.ts`・塩の政策・靴と蹄鉄のキャッシュ: 書く側と読む側が同じ数え方。まとめて決済する時だけ、宿の期限の判定が終わった日の月になる。
    - 肉の売れた割合の年（`slaughter.ts` の `recordMeatSales`）: 12 月分の決済が翌年の欄に入る。1 年の区切りが 1 か月ずれるだけなので残した。
    - 農村の人口の写しの更新、旅の所要日数と海の季節: 季節の決済ではなく、その日のもの。
- 全体の前後の比較は [settlement-month-summary-20261203](../../analytics/settlement-month-summary-20261203.md)。返済の段で減った商家の資本は、全体では対照の幅の中か近くに戻った。残る課題（校正）は、2 枚とも同じ向きに動いたワイン（約 −7〜8%）、干し草（約 −4〜5%）、チーズ（約 −2〜3%）、ギルドの金庫（+13〜21%）。どれも原因は調べていない。 **訂正**: ワインは造った量の減りではなく、2 枚で同じ向きとも言えない（[settlement-wine-20261203](../../analytics/settlement-wine-20261203.md)）。
- 月を合わせる時は、世界の準備の生産が開始月で 1 回回っていることと、年次の処理が 1 月 1 日に 12 月分の決済より先に走ることを、箇所ごとに確かめる。
- （2026-12-04）飼料の必要量で、この確かめ漏れが見つかった。12 月分の飼料を、1 月 1 日の家畜の年次の更新の後の群れが食べていた（12 月の必要量 +34%）。更新の前の頭数を写して 12 月分はそれで数える形に直した。計測は [settlement-t5-20261204](../../analytics/settlement-t5-20261204.md) §5。

**直す時の手順**

1. 決済する月（段の `month`）と年を、生産の段からも読める関数を 1 つ作り、上の箇所が同じものを読むようにする。年の境（12 月分の決済は 1 月 1 日）で年も 1 つ戻す。飼料の期間（`livestockFeedPeriod()`）をこの月に合わせるか、今のまま翌月とするかを先に決める。合わせるなら、飼料・牧草・農村の労働の季節も 1 か月動く。
2. 返済、給与、季節を分けて直し、それぞれ 2201・2203 の 25 か月を `navywage-$N.json` と比べる。返済の月は [grain-quarter-day-payment.md](../grain-quarter-day-payment.md) の計測をやり直して確かめる。

## 10. 段ごとの `moves` 宣言（2026-12-03 実装）

§4.1 の `moves` を実装した。月次決済の各段は、動かしてよいお金の口座（`AccountKind`）と在庫（`goods` = 市場の在庫、`granary` = 穀倉）を宣言する。書かない段は何も動かせない。

**仕組み。** [settlementSteps.ts](../../../src/extensions/economy/generators/settlementSteps.ts) が実行中の段を覚え、[settlementReport.ts](../../../src/extensions/economy/generators/settlementReport.ts) がお金と在庫の台帳の 1 件ごとに、その段の宣言と比べる。宣言外の動きは報告の `undeclaredMoves`（段・対象・チャネル・量）に出る。違反が無ければこの欄自体が無い。決済の動き自体は止めない。記録していない時は照合もしない。

**照合しないもの**

- 初めて読んだ時に入る残高のチャネル（`household.seed`・`rural.seed`・`rural.newMarket`・`rural.farmMove`）。どの段が最初に読むかで決まり、段の仕事ではないため。
- 非同期の段（`runAsync`）、Fast-Forward の置き換え部分、日次・年次の tick。

**確かめたこと**

- 2201・2203 の 25 か月: 宣言外の動き 0 件。世界のハッシュは全月、決済報告はバイト単位で、`navywage-$N` と一致。
- sim-golden、既定以外の設定 76 通り（68 項目）を 1 つずつ 3 か月: 宣言外の動き 0 件、残差は 1e-6 以下。`livestockEraFloor` は含まない。
- sim-golden、同じ 76 通りを 3 組にまとめて 13 か月: 同じく 0 件。
- 対照: 宣言を一時的に削ると検出される。`settleFoodProcessingHouseholds` の家計の支払いは `householdGoodsPayment: "pay"` の時だけ起き、25 か月の計測では通らない経路だった（コードを読んで見つけ、宣言に足した）。

sim-golden は小さい地図で、起きない出来事（封鎖、市場の消滅など）の経路は、この総当たりでも通っていない可能性がある。

**書き方の決まり。** 違反が出たら、宣言を足す前に、その段がその口座を動かしてよいかを確かめる。設定しだいで動く口座も宣言に入れる。

## 11. 町の棚の流れの記録（2026-12-11）

町の生産の1サイクル（`produceForBurg`）は、作った品を町の棚（`BurgProductionState.inventory`）に置き、最後に市場へ売るか預ける（`sellInventoryToMarket`）。同じ町で作って材料に使った分（炭を焼いて同じ町の鍛冶が使う、など）は棚から出るので、品の流れ（`recordGoodFlow`）に残らなかった。市場へ売った分だけが「作った」（`burgCraft`）、市場から買った分だけが「材料」（`recipeInput`）に出る（[arms-stockpile.md](../arms-stockpile.md) §9.7 の6）。

**記録の仕方。** 棚の動きを、向き「移し」（`transfer`）の3つの分類で記録する（production-generator.ts の `recordBurgShelf()`）。

| 分類 | 中身 |
| --- | --- |
| `burgShelfMade` | 町の工房が作って棚に置いた量（`executeManufacture`）と、町の地元の資源の加算（`createBurgProductionState`） |
| `burgShelfUse` | 工房が棚から材料に使った量。`relatedGoodId` は作った品 |
| `burgShelfUnsold` | 市場が買わず、預かりもしなかった量。棚と一緒に消える。既定の預かり（`craftSalePayment` の `consignment`）ではほぼ0で、`cash` の時と、無効になった品で出る |

品ごとに、作った − 使った − 売れ残り ＝ 市場へ売った・預けた量（`burgCraft` のうち棚から出た分）になる。

**結果を変えないこと。** 「移し」は、期間の収支の在庫の式（`unrecordedFlow`・`accountingGap`）にも、年間の収支（`recordAnnualGoodFlow`）にも入らない。材料の流れから動く値付けや窯の量（原料の値段 `rawProcessingUse`、灰・ガラス・タールの保ち量など）は「出」（`sink`）だけを見るので、これも動かない。2101 の2か月目で、棚以外の流れ448項目が変える前と同じ値だった。

**見える所。** 期間の収支の列 `burgShelfMade`・`burgShelfUse`・`burgShelfUnsold`（収支履歴の CSV の Town Shelf Made / Used / Unsold）、出入りの内訳の CSV、観測の `setGoodFlowObserver`。2101 の2か月目で、棚から材料に使ったのは21品・月387。多いのは Barrels 169（醸造）、Charcoal 79、Pig 30、Shellfish 21、Furs 17、Sheep 16、Game 14、Clay 12。

注意: 期間の収支の分類ごとの列（`categoryTotal`）は向きを見ないので、国の鍛冶の注文の材料の移し（`metallurgWork.ts`、分類 `military`）は「軍」（`military`）の列に足されている。棚の分類は列を分けたので混ざらない。
