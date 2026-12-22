# 海軍の賃金で生まれるお金をなくす（設計書）

- 作成日: 2026-12-03
- 状態: **実装済み（2026-12-03）。** ユーザーの判断は、端数を繰り越す（案 C）、国庫が払えない賃金は未払いとして残す（§7）。計測は §6。
- 関連: [advance-time-economy-pipeline.md](advance-time-economy-pipeline.md)（Phase 3 の口座の関数、Phase 6 の時の数え方）、[settlement-phase6-20261203](../../analytics/settlement-phase6-20261203.md) §6（見つけた計測）、[initial-wealth-calibration.md](../initial-wealth-calibration.md) §8.1（乗員給与の決め方）

## 1. 問題

国の軍艦の乗員の賃金は、毎日 1 隻ずつ、国庫から母港の町の家計へ払われる（[navyTrade.ts](../../../src/extensions/economy/generators/navyTrade.ts) の `payNavyCrew`）。払う側と受け取る側で丸めの桁が違う。

| 側 | 関数 | 桁 |
| --- | --- | ---: |
| 賃金の計算 | `rn(乗員 × 0.25 × deltaYears, 4)` | 4 |
| 国庫 | `postStateCash(state, -wage, "navy.wages", 4)` | 4 |
| 母港の家計 | `spendInBurg` → `creditHouseholdWealth` → `rn(wealth + amount, 2)` | 2 |

1 隻の日給は 1 コインより小さいので、家計の側の丸めが毎日同じ向きに出る。

| 乗員 | 日給（国が払う） | 家計が受け取る | 差 |
| ---: | ---: | ---: | ---: |
| 100 | 0.0684 | 0.07 | +2.3% |
| 200 | 0.1369 | 0.14 | +2.3% |
| 300 | 0.2053 | 0.21 | +2.3% |
| 700 | 0.4791 | 0.48 | +0.2% |
| 800 | 0.5476 | 0.55 | +0.4% |

今ある船の種類の乗員（100〜800 人）では、どれも家計の受け取りが多い。賃金の率や乗員の数を変えれば、逆にお金が消える向きにもなる（例: 20 人なら −27%）。2201・2203 の国の船は 300 人と 800 人だけだった。

### 1.1 大きさ

10 日進めて数えると、2201 は 300 人の船 137 隻と 800 人の船 13 隻、2203 は 111 隻と 12 隻。船の数と上の表から計算すると、1 日に 0.675 と 0.55 コイン生まれる。25 か月の決済報告（`phase6-reports-$N.ndjson`、造船の段）の値もこれに合う。

| 25 か月 | 国庫の支払い `navy.wages` | 家計の受け取り `household.spendInBurg` | 生まれたお金 | 計算（0.675・0.55 × 約 760 日） |
| --- | ---: | ---: | ---: | ---: |
| 2201 | 25,674.08 | 26,166.12 | **+492.04** | 513 |
| 2203 | 22,153.16 | 22,568.54 | **+415.38** | 418 |

お金の総額（約 103〜115 万）の 0.04%、造幣（25 か月で約 2.9 万・5.1 万）の 1〜2%。小さいが、毎日同じ向きに積もり、船が増えるほど増える。

### 1.2 なぜ保存のテストで見つからないか

お金の保存のテスト（`moneyAccounts.node.test.ts`）と決済報告の残差は、「残高の変化 = 台帳に出た額」を見る。両側とも実際に動いた額を台帳に出しているので、残差は 0。払った額と受け取った額が同じかは見ていない。チャネル名も両側で違う（`navy.wages` と `household.spendInBurg`）。

## 2. 目標

1. 国庫から出た額と家計に入った額を、毎回同じにする。
2. 長い期間の賃金の合計を `乗員 × 0.25 / 年` に合わせる（今の家計の受け取りは 2% ほど多い）。
3. 1 日ずつ進めても 1 か月まとめて進めても同じ結果になる（今と同じ）。
4. 国庫が払えない賃金は、未払いとして残し、お金が入ったら払う。
5. 賃金の率（`NAVY_CREW_WAGE_PER_YEAR`）、払う相手、戦時・整備中も払う決まりは変えない。

## 3. 案

| 案 | 中身 | 良い点 | 悪い点 |
| --- | --- | --- | --- |
| A. 家計も 4 桁で受ける | `creditHouseholdWealth` に桁を渡す | 一番小さい変更 | 家計の財布が 4 桁になる。財布を書く他の処理は `rn(…, 2)` なので、次の書き込みで端数が生まれたり消えたりする。問題を別の場所へ移すだけ |
| B. 国庫も 2 桁で払う | `rn(wage, 2)` を両側に使う | 状態が増えない | お金は保存するが、賃金が乗員の数で +0.2〜+2.3% に歪んだまま。率や乗員を変えると歪みも変わる |
| **C. 端数を繰り越す（採用）** | 国と母港ごとに未払いの端数を持ち、1/100 コイン単位になった分だけを両側で同じ額動かす | お金が保存し、合計も正しい。支払いの時期は今とほぼ同じ | 保存する小さな欄が 1 つ増える |
| D. 月末にまとめて払う | 日ごとに賃金を記録し、月次決済の段で払う | 払いの回数が減る。月次の報告で読みやすい | 払いの時期が変わり、町の家計の動きも変わる。月の途中で国庫が空になった時の扱いを決め直す必要がある。保存する欄は C と同じく要る |

**C を採った（2026-12-03、ユーザーの決定）。** 直したいのは丸めだけで、D は支払いの時期というゲームの中身まで変える。日次の処理で端数を保存する欄に持つのは、[advance-time.md](../../simulation/advance-time.md) §6.1 の日次の決まりと同じ考え方。

## 4. 設計（実装したもの）

### 4.1 未払いの賃金の置き場

経済のスライスの `navyWagesOwed` に、国と母港の組（`"国:町"`）ごとの未払いの賃金をコインで持つ（[navyWages.ts](../../../src/extensions/economy/context/navyWages.ts)）。0.01 コインに満たない端数と、国庫が払えなかった賃金を、同じ 1 つの額にする。

- 船ごとでなく国と母港の組ごとに持つ。経済へ来る通知（`fmg:shipbuilding-navy-payroll`）には船の ID が無い。組の数は 2201 で 28、2203 で 23。
- 国が町の家計に負う債権で、現金ではない。お金の保存には入れず、決済報告の債権に `navyWages` として期首・期末を出す。
- 利子は付けない。

### 4.2 支払い（毎日）

[navyTrade.ts](../../../src/extensions/economy/generators/navyTrade.ts) の `payNavyCrew` は、その日の賃金を丸めずに未払いへ足し、国庫にある額までを 0.01 コイン単位で払う。国庫と家計を同じ額だけ動かし、両側ともチャネル `navy.wages` で台帳に出す。残りは未払いのまま残る。前からの未払いも、お金が入れば翌日の支払いでまとめて払う。

### 4.3 支払い（月次）

月次決済の `Taxes.collectTaxes` の直後に段 `settleNavyWageArrears` を足した。船がいなくなった母港には毎日の通知が来ないので、この段が残りを払う。国か町が無くなった組は、ここで消す（お金は動いていないので保存は崩れない。勝った国は引き継がない）。

Fast-Forward はこの段を回さない。毎日の支払いは回るので、船がいる母港の未払いは払われる。

### 4.4 セーブ互換

- 欄が無い古い保存は「未払い 0」として読む。移行（load repair）は要らない。
- [extensionStateSlices.ts](../../../src/runtime/extensionStateSlices.ts) の検査: キーは `国:町`、値は有限で 0 以上。
- 経済を作り直す時と消す時は空にする。既に生まれたお金は回収しない。

## 5. テスト

- `navyTrade.test.ts`: 乗員 5・100・200・300・700・800 を 365 日、1 日ずつ払う（国庫の減り = 家計の増え、支払い + 未払い = 賃金の率どおり）。国庫が足りない時に残り、お金が入ると月次の段で払われる。無い町には何も残らず、消えた国の未払いは消える。
- `moneyAccounts.node.test.ts`（sim-golden の 2 か月）: `navy.wages` の国庫と家計の合計が 0。
- 関連するテスト（経済・人物・造船・貴族・simulation・runtime）の失敗一覧は、変更前と同じ 22 件。

## 6. 計測（2201・2203、25 か月）

設定は [settlement-baseline-20261202](../../analytics/settlement-baseline-20261202.md) と同じ。結果は `navywage-$N.json` と `navywage-reports-$N.ndjson`、比較元は `phase6-$N.json`。

| | 2201 | 2203 |
| --- | ---: | ---: |
| 国庫の支払い（25 か月） | 25,716.11 | 22,345.92 |
| 家計の受け取り | 25,716.11 | 22,345.92 |
| 1 か月の両側の差の最大 | 6e-11 | 8e-11 |
| 期末の未払い | 1,109.56 | 0.12 |
| 支払い + 未払い | 26,825.67 | 22,346.04 |
| 賃金の率 × 船 × 761 日 | 26,826 | 22,346 |
| 残差の最大（お金 / 品物） | 1.5e-9 / 5.4e-10 | 1.5e-9 / 6.8e-10 |

- 2201 は 8 か月目から未払いが残り、23 か月目に 1,367、期末に 1,110（25 か月の賃金の 4%）。期末に国庫が 0 の国が 3 つある（2・4・10）。どの国がいくら負うかは見ていない。2203 は端数だけ。
- 1 か月目のお金の総額の差は 2201 −20.92、2203 −17.05 で、今まで生まれていた額（月 17〜20）に合う。
- 25 か月目のお金の総額の差は 2201 −1,874（−0.2%）、2203 +6,983（+0.7%）。口座ごとの差も数 % まで開く。Phase 6 の計測で見た揺れと同じ形で、生まれなくなった額（25 か月で約 490・415）の影響だけを 25 か月目の差から読み取ることはできない。
- ここから先の数値同値の確認は `navywage-$N.json` と比べる。

## 7. ユーザーの判断

1. 端数を繰り越す（案 C）か、月末にまとめて払う（案 D）か → 繰り越す（2026-12-03 決定）。
2. 国庫が空の時の賃金 → 未払いとして残す（2026-12-03 決定）。

実装で決めたこと（変えたい時は言ってほしい点）: 利子なし。お金が入れば古い未払いも含めて国庫にある分を全部払う。消えた国・町の分は消す。未払いを軍の不満や破産の判定につなげない。国庫の画面には出していない（決済報告だけ）。

## 8. 扱わないこと

行き先の辿れない支払いは、[advance-time-economy-pipeline.md](advance-time-economy-pipeline.md) のような作り直しを何回か繰り返して、全部洗い出す（2026-12-03、ユーザーの方針）。この作業で見えたもの:

- **造船の戦略調達 `procurement.strategic`。** 国庫の支払いより町の受け取りが少ない（25 か月で 2201 は 123.39 と 106.28、2203 は 114.49 と 95.96）。残りの行き先は調べていない。 → 差は運び賃と売上税だった。2026-12-08 に、運び賃を運び手に払い、品の代金を売る市場の財布に入れるようにした（[unpaid-payments.md](../unpaid-payments.md) §3.2）。
- **民政費（`taxes:civilAdministration`）。** 段全体の合計が 2201 +44、2203 +2.7。丸めかどうかは調べていない。
- **町と自分の市場の間の海の荷の運び賃。** 町が市場に売った品（`receiveBurgGoods()`）と市場から町へ渡す品は、交易の予約（`runGlobalTrade()`）を通らずに商会の船の枠で海を渡り、誰も運び賃を払わない。world の4枚で、船の積んだ枠の約9割がこの荷だった（[ship-earnings-20261207](../../analytics/ship-earnings-20261207.md)）。行き先の辿れない支払いではなく、払われていない支払いである。造船の採算（[shipbuilding-viability.md](../shipbuilding-viability.md) §8.5 の1）では、運び賃に当たる額を船の稼ぎの見込みに数えるだけで、お金は動かさない。払う側（市場か町か）と船の持ち主に入れる形は、運び賃を船の持ち主に入れる設計（同 §7.2）で決める。 → 2026-12-08 に、陸・川・海の運び賃を町が運び手に払うようにした（[carrier-freight-payment.md](../carrier-freight-payment.md) F2）。
- **穀物の相乗りの主食の代金。** 交易の荷の空いた枠に乗る主食（`isFoodCoLoad`、`foodCoLoad.ts`）は、輸入する市場の穀倉に原価（`unitCost`）付きで入るだけで、主食の代金は誰も払わない。運び賃は 2026-12-08 から輸入する市場が払う（carrier-freight-payment.md §8.3）。world の4枚で、相乗りの運び賃は1か月に約1,700〜2,900（[carrier-freight-20261208](../../analytics/carrier-freight-20261208.md)）。 → 2026-12-08 に、着いた時に輸入する市場が原価で払うようにした（unpaid-payments.md §3.1）。
- **国の調達の荷と家畜の群れの運び賃。** 国の調達の荷（`spawnStrategicProcurementWithReason()`）は予約を通らず、運び賃を誰にも払わない。歩いて運ぶ家畜（`departDrove()`）は車も船も使わないので、運び賃を払わない。 → 2026-12-08 に、国の調達の運び賃は国庫が、群れの運び賃は町の荷なら町が払うようにした。群れの運び賃は出る町の家に入る（unpaid-payments.md §3.2、§3.3）。
- **余りの船と国の船の材料。** 2026-12-08 から商会の船の材料は母港の町の家が払うが、余りの船（`owner: "shipyard"`）と国の船の材料は、今も市場の在庫から減るだけで誰も払わない。 → 2026-12-08 に、国の船の材料は国庫が、余りの船の材料は造船所の町の家が払い、余りの船は市場が町の家から買うようにした（unpaid-payments.md §3.4、§3.5）。
- **市場の在庫から代金無しで引く使い手。** 冶金（`consumeForMetallurg()`）・軍・建築・造幣・製錬の引き出しは、市場の在庫から減るだけで誰も払わない。国が冶金の調達で届けた分と市場の品が同じ在庫に混ざる（unpaid-payments.md §5）。 → 2026-12-08 に、建築・葬式・冶金・軍・樽・造船の獣脂を使い手が買い値で払うようにした。造幣は貨幣の量で払われ、製錬は賃加工だった（[market-stock-draw-payments.md](../market-stock-draw-payments.md)）。
- **石工・大工の賃金。** 町の建築（`ConstructionOperations`）は働き手を雇うが、賃金を誰も払っていない（market-stock-draw-payments.md §3.1）。 → 2026-12-08 に、町の金庫が働く石工・大工の生活賃金を町の家に払い、払えない分だけ建築が遅れるようにした（[construction-wages.md](../construction-wages.md)）。
- **農場が市場に渡す食べない家畜。** 馬・駱駝は代金無しで市場に入り（`takeUneatenLiveAnimals()`）、余りは代金無しで農場に戻る（`rural.farmReturn`、world-2101 で1か月約1,476）。市場が売る時の代金は市場に入る（market-stock-draw-payments.md §1.2）。 → 2026-12-08 に、市場が受け取る時に農場の売り値で払い、売れる月数分を超えて戻す分は農場がその時の売り値で買い戻すようにした（[uneaten-live-animal-payment.md](../uneaten-live-animal-payment.md)）。
- **国の施設の費用の行き先。** 堤防・ダム・化学などの施設を作る時に国庫から引く費用（`debitTreasury()`、`chemMed.spend`）はどこにも入らず、材料も代金無しで引く（market-stock-draw-payments.md §3.8）。 → 2026-12-08 に、費用は施設の町の家に賃金として入れ、材料は引く時に国庫が市場に払うようにした（[state-facility-payments.md](../state-facility-payments.md)）。
- **干ばつの救済（`climate.disasterRelief`）。** 国庫から引くだけで行き先が無い（state-facility-payments.md §7）。→ famine-relief-and-discontent.md の P1 で、施し（`relief.alms`）と穀物の買い付け（`relief.grainPurchase`）に替えて無くした（済み）。
- **国の施設でない代金無しの引き出し。** 技術の教え（technologyInstruct.ts の本・紙）、水銀の療法（mercurialTherapySupply.ts）、蒸気の産業と設備（steamIndustry.ts・steamInstallations.ts）は、市場の在庫から代金無しで引く（state-facility-payments.md §7）。
- 隊商の支払いと人物の小さな支払いの差は 0.05 コイン以下。海軍の交易（`navy.export`・`navy.import`）は 0.01 コインまで合う。
- 保存則の残差は「払った額 = 受け取った額」を見ない（§1.2）。洗い出しには、払う側と受け取る側を 1 つの関数で動かす振替（計画書 §4.3 の `transfer`）か、両側を同じチャネル名にして合計を見る検査が要る。`navy.wages` はその最初の例。

## 9. 小数2桁に丸めるお金の書き込み（修正の候補、2026-12-22）

村の教会の鉛（[mineral-earth-composition.md](../mineral-earth-composition.md) §13）で、教区の財布の引き落とし（`postLordPurseCash` の既定）を小数2桁に丸め、市場の受け取り（`buyMarketGoods` の `postMarketCash(…, null)`）は丸めなかったため、払った額と受け取った額がずれた。ほかの較正でも同じ形の不具合が出たので、ユーザーの指示で候補を洗い出した。まだ直していない。

### 9.1 形

- `accounts.ts` の `post*` 関数は全て、`digits` の既定が 2 で、**動かした後の残高**を丸める（`rn(before + delta, 2)`）。動いた額は delta から最大 ±0.005 ずれる。
- 振替の両側が丸めない（`null`）時だけ、払った額と受け取った額が合う。片側だけ丸める時はもちろん、両側とも丸める時も、両側のずれ方が違うのでお金が生まれたり消えたりする。
- 呼ぶ側で額を `rn(…, 2)` にしてから `set*Cash`・`debit*`・`credit*` に渡す所もある。`burgMarketLedgers.ts` の `debitHouseholdWealth`・`creditHouseholdWealth` と `householdWealth.ts` の `debitRuralHouseholdWealth` は、中で額と残高の両方を2桁に丸める。`foodProcessingLedger.ts` の `payForHouseholdGoods` も、町ごとの請求を2桁に丸める。

### 9.2 数（2026-12-22 の木、テストと accounts.ts を除く）

| 関数 | 呼び出し | うち2桁に丸める（`digits` が既定か数） |
| --- | ---: | ---: |
| `postMarketCash` | 89 | 79 |
| `postStateCash` | 65 | 53 |
| `postBurgCash` | 51 | 43 |
| `postCharacterCash` | 31 | 26 |
| `postTradeCapital` | 14 | 13 |
| `postGuildCash` | 9 | 8 |
| `postLordPurseCash` | 11 | 4 |
| `postTradeEscrow` | 5 | 4 |
| `postStatePurseCash` | 4 | 2 |
| `postDepartmentCash` | 8 | 2 |
| `postUrbanHouseholdCash`・`postRuralHouseholdCash` | 8 | 0 |
| 計 | 295 | 234 |

- 丸める呼び出しの多いファイル: `merchantTradeCapital.ts` 31、`guildTreasury.ts` 13、`characterStipends.ts` 10、`treasuryAllocation.ts` 7、`markets-generator.ts`・`payables.ts`・`production-generator.ts`・`governanceActions.ts` 各6。
- 呼ぶ側で `rn(…, 2)` にしてから渡す所: 123か所（多いのは `householdWealth.ts` 14、`treasuryAllocation.ts` 7、`regionalWaterAuthority.ts` 5）。
- 一覧: [post-calls.txt](../../analytics/money-rounding-20261222/post-calls.txt)（ファイル・行・関数・`digits`・チャネル）、[rounded-args.txt](../../analytics/money-rounding-20261222/rounded-args.txt)。作り直しは `node docs/analytics/money-rounding-20261222/list.mjs --calls`（[list.mjs](../../analytics/money-rounding-20261222/list.mjs)）。括弧の対応で最後の引数を見るだけなので、`digits` を変数で渡す所は「丸める」に数える。

### 9.3 直し方の案（まだ決めていない）

- (a) `post*` の `digits` の既定を `null` にし、丸めは表示の時だけにする。保存の値の小数が長くなる。golden が全て変わる。
- (b) 払う側と受け取る側を1つの関数で動かす振替（[advance-time-economy-pipeline.md](advance-time-economy-pipeline.md) の `transfer`）に寄せ、動かす額を先に1回だけ丸めて両側に同じ額を書く。
- (c) 見つけた振替から1つずつ `null` にそろえる（今までのやり方。村の教会の鉛は `null` にした）。
