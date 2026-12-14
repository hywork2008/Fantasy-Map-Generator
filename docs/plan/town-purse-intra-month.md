# 町の金庫の月の途中の不足

状態: 2026-12-14 設計。[iron-distribution.md](iron-distribution.md) §5 J-1.11 から切り出した（ユーザーの決定）。§5 P1 の町ごとの調べを終えた（I43）。§6 の候補1（毎月の剰余の移し）を入れて計測し（P2、I44）、既定を毎月にした。P3（空になる町の稼ぎ）を調べ、原因が家計の品の代金の既定と分かった（I45）。§6 の決めることを待つ。

## 1. 背景

[iron-distribution.md](iron-distribution.md) §5 J-1.11 で、鍛冶が Tools を町と農家の求める量の半分ほどしか作らない理由を調べ、町の金庫（`burg.treasury`）の不足と分かった（記録 [smith-tools-20261214.md](../analytics/smith-tools-20261214.md)）。

- 町の生産は、町の金庫で払える材料と賃金の分しか作らない（`executeManufacture()`、production-generator.ts）。
- 3年目に鍛冶が作り残した Tools の目標（1,174〜2,048 組、目標の 36〜48%）は、ほとんどが町の金庫で削られた分で、材料（延べ棒）で削られた分は0組だった。
- 町の金庫は月末にはほとんど空でない（378〜687 町のうち 3〜7）。月の途中で、生産が材料と賃金を払った後、売りの入り（委託の精算 `craft.consignmentSettle`、町の家の支出 `household.urbanSpend`）が来る前に空になる。生産の後に金庫が空で目標を残した町・月は約3割。
- その町が作り残した目標の 91〜93% は Leather Goods・Boots・Barrels で、Tools は 0.3〜0.4%。鉄の品だけでなく、町の職人の品の全体にかかる。

ユーザーの決定（2026-12-14）: この不足を鉄の届き方の計画から切り出し、この設計書で先に調べる。鉄の計画（[iron-distribution.md](iron-distribution.md)）は、その結果を待って校正を続ける。

## 2. 今の仕組み

- 町の金庫の入り: 職人の品の売り（`craft.sales`）と委託の精算、町の家の支出、農家の町への払い（`household.ruralTownDues`）、救貧の戻り（`guild.poorRelief`）など。
- 町の金庫の出: 職人の材料（`craft.ingredients`）と賃金（`craft.wages`）、町の需要の買い物（`burg.demandPurchase`）、職人の掛けの返し（`craftCredit.repay`）、町の荷の運び賃（`freight.townCargo`）、町の Tools・Nails の購入（`ironware.townPurchase`）など。
- 年の締めの剰余の移し（`GuildTreasury.settleAnnual()`、guildTreasury.ts）: 町の金庫のうち快適な水準（`getComfortableTreasuryLevel()`、人口 × `burgTreasuryPerPopulation` と、町の産出 × `comfortableTreasuryMultiplier` の大きい方）を超える分を、市場（97%）と国（3%）へ移す。区分の名は `guild.surplusShare` だが、ギルドへの払いではない。
- 職人の掛け（[craft-book-credit.md](craft-book-credit.md)、craftCredit.ts）: 生産の前に、町の金庫が最近の払い（`monthlySpend`、最新の月の重み1/6 でならす）の1か月分より少なければ、その差を市場から借りる。借りの合計は `fmg-craft-credit-months`（既定3）か月分まで、市場の貸せる金（`getMarketLendableCash()`）の分だけ。月の入りの後、金庫が最近の払いの2か月分を超えた分を返す。
- 工房の利益（[town-workshop-profit.md](town-workshop-profit.md)）: 町の金庫が工房の払いの2か月分を超えて持つ分を、毎月町の家に払う（`townWorkshopProfitShare`、既定1）。

## 3. 分かっていること（I42、2026-12-14）

記録 [smith-tools-20261214.md](../analytics/smith-tools-20261214.md) §3.1。地図全体の町の金庫の出入りを区分ごとに数えた。

| 地図 | 生産の後に金庫が空で目標を残した町・月（3年目） | 月末の町の金庫の合計（36か月目） | 市場の貸せる金の月平均（1年目 → 3年目） |
| --- | --- | --- | --- |
| 2101 | 1,342 / 4,633（29%） | 222,589 | 50,521 → 1,772 |
| 2103 | 2,665 / 8,354（32%） | 271,692 | 52,828 → 1,624 |
| 2104 | 2,289 / 7,873（29%） | 287,462 | 63,850 → 3,505 |
| 2113 | 1,948 / 6,817（29%） | 275,044 | 63,870 → 14,276 |

- 職人の掛けの貸し手の市場の貸せる金は、3年目にはほとんど無い。
- 借りられる額は「最近の払い − 金庫」なので、月の始めに金庫が最近の払いの1か月分あれば借りない。その月に作る量が最近の払いより多いと、月の途中で空になって止まる。
- 訂正（P1）: 上の2つ目は町の全体の話で、空になる町には当てはまらない。空になる町は月末の金庫も少なく、借りられない理由の多くは市場に貸せる金が無いことである（§5 P1）。

## 4. 調べること

1. 町ごとに、生産を始める時の金庫、借りた掛け、生産の後の金庫、作り残した目標、作った品を記録し、空になる町の形（町の大きさ、作る品、市場）と、その月の払いが最近の払いの1か月分を超えるかを確かめる。
2. 市場の貸せる金が1年目から3年目に尽きる理由（[craft-book-credit.md](craft-book-credit.md) §5 の5 で、市場が収穫を買い取る前に蓄えを超えるお金を商人へ払い出す、と見ていた）。

## 5. 作業

### P1: 町ごとの調べ（2026-12-14）

- 観測のつなぎ口: 町ごとの月の生産の終わり（`setBurgProductionEndObserver()`、production-generator.ts）に、生産を始める時の金庫（`treasuryAtStart`、掛けを借りた後）と借りた掛け（`creditDrawn`）を足した。計算は変えない。
- プローブ: [townPurseByTownProbe.mts](../analytics/town-purse-20261214/townPurseByTownProbe.mts)（町ごと）と [moneyChannelsProbe.mts](../analytics/town-purse-20261214/moneyChannelsProbe.mts)（帳簿の区分ごとの出入りと、市場の借り）。計測の4枚（world-2101・2103・2104・2113）、36か月、[iron-distribution.md](iron-distribution.md) の計測と同じ設定。
- 記録: [town-purse-20261214.md](../analytics/town-purse-20261214.md)。

結果（3年目）:

1. 空になる町は、ほぼ同じ町が続けて空になる。主に中くらいの町（人の数で5つに分けた3〜4番目の組）で、月の41〜65%で空になる。月末の金庫も快適な水準の6〜7%しかない（ほかの町は0.96〜1.06倍）。作る品の値打ちの73〜83%は Beer である。
2. 空の月の73〜76%は、市場に貸せる金が無くて掛けを借りられなかった。
3. 空の町・月の74〜84%は、市場がまだ払っていない委託の代金（市場の claim `craft`）を受け取っていれば、その月の払いに足りた。代金の中央値は月の払いの1.2〜2.1倍ある。
4. 代金を足しても、空になる町は快適な水準の26〜38%にとどまる（ほかの町は1.9〜2.1倍）。稼ぎも小さい。
5. 市場の現金は、1〜3か月目に町の品を現金で買う分（`market.burgSale`、33.7万〜47.2万）で尽きる。1年目に市場が失った現金（21〜34万）は、主に町の家と領主へ移り、市場へは戻らない。6か月目からの市場の現金は1〜9kで、払えない借り（委託の代金、農家の羊毛などの代金）は毎月積み上がる。借りが減るのは年の締めの剰余の移し（`guild.surplusShare`）の時だけである。
6. 帳簿の区分の誤り: 工房の利益で町の金庫から出る分が `craftCredit.repay` で記帳されている（craftCredit.ts の `payWorkshopProfit()`）。計算は変わらない。直していない。

### P2: 毎月の剰余の移し（2026-12-14）

ユーザーの決定（2026-12-14）: 旧 §6 の候補1（剰余の移しを毎月にする）で進める。

- 設定: 町の剰余の市場への移し（`townSurplusSweep`、marketSettings.ts）。新しい地図での既定は `monthly`（毎月、ユーザーの決定 2026-12-14）。`annual`（年1回）は以前の決まり。`monthly`（毎月）では、`GuildTreasury.settleMonthly()`（guildTreasury.ts）が月の精算の `spendRuralHouseholdsInTowns` の後、`Markets.settleCraftConsignments` の前（monthlySettlement.ts の `GuildTreasury.settleMonthly`）に、`settleAnnual()` と同じ割合で移す。年の締めの移しはしない。早送り（`applyFastForwardEconomySettlement()`）には入れていない。
- Simulation settings に選択を足した（en・ja）。
- 計測: P1 と同じ4枚・設定・36か月。記録 [town-purse-20261214.md](../analytics/town-purse-20261214.md) §6。

結果（3年目、年1回 → 毎月）:

1. 市場の現金は 4〜14 倍、貸せる金は 4〜25 倍になった。年末の払えない借りは、委託の代金で 32〜59%、羊毛などの代金で 62〜80% 減った。空になる町の未払いの代金は、月の払いの 1.2〜2.1 倍から 0.1〜0.35 倍に減った。代金の遅れはほぼ消えた。
2. それでも、空になって目標を残した町・月は 4〜6% しか減らない（2101 で 1,342 → 1,288）。続けて空になる町の数も変わらない。鍛冶の Tools の作り残しも変わらない（−7%〜+13%）。
3. 空になる町の月末の金庫と未払いの代金の合計は、快適な水準の 6〜12% しかない。P1 の3（代金を受け取っていればその月の払いに足りた）は、その月だけの話で、受け取った代金は次の生産の払いで尽きる。空になる町は、作る品の払い（材料と賃金）が売りの入りより大きく、代金の遅れでなく稼ぎの不足で空になる。
4. 町の金庫の月平均の合計は半分ほどになった（快適な水準を超える分が毎月移るため）。

ユーザーの決定（2026-12-14）: `townSurplusSweep` の既定を `monthly` にする。golden（`src/simulation/__golden__/`）を書き直した。

### P3: 空になる町の稼ぎ（2026-12-14）

- 観測: 町の工房の品ごとのお金（`setCraftMoneyObserver()`、craftMoneyObserver.ts）と、月の精算の手順ごとの観測（`setSettlementStepObserver()`、settlementSteps.ts）を足した。計算は変えない。
- プローブ: [craftMoneyProbe.mts](../analytics/town-earnings-20261214/craftMoneyProbe.mts)、[beerTraceProbe.mts](../analytics/town-earnings-20261214/beerTraceProbe.mts)。P1 と同じ4枚・設定・36か月。
- 記録: [town-earnings-20261214.md](../analytics/town-earnings-20261214.md)。

結果（3年目）:

1. 続けて空になる町（87〜175町）は、職人の品で年に8,700〜20,100の赤字で、その分はほかの出入り（家の支出、救貧の戻りなど）で埋まっている。
2. 赤字は Beer の分である。Beer は払いの68〜79%を占め、1樽あたり約1.13を払って作る。現金で売れれば1.85〜2.32が入るが、作った量の85〜90%は委託になり、その代金はほとんど払われない（0.0〜0.2%）。Beer の入りは払いの20〜26%しかない。
3. 委託の Beer は、家計の食べ物の手順（`settleFoodProcessingHouseholds`）で、家計が代金を払わずに飲む（`householdGoodsPayment` free、新しい地図での既定）。そのとき委託から外され（`releaseConsignedUnpaid()`）、町には払われない。この形は [market-goods-settlement.md](market-goods-settlement.md) §3.1 の決定（2026-11-06）による。
4. ほかの町も Beer では損をしている（入りは払いの8〜16%）が、Boots などで稼ぐ。Beer の払いの割合が大きい中くらいの町が、続けて空になる。
5. `householdGoodsPayment` pay では、空になる町・月が77〜85%減り、作り残した目標は42〜64%減った。続けて空になる町は4〜21町になる。町の人の数は0.5〜1.1%多い。代わりに、飲まれたエールは需要の79〜84%から26〜37%に減った（11月の計測の11〜21%よりは多い）。

## 6. 次に進める作業

決めること: 家計が代金を払わずに飲むエールの費用を、誰が持つか。候補:

1. `householdGoodsPayment` の既定を `pay` に戻す: 空になる町はほとんど無くなる。飲まれるエールは需要の3割前後に減る。[market-goods-settlement.md](market-goods-settlement.md) §3.1 の決定（2026-11-06）を開き直すことになる。
2. `free` のまま、家計が飲んだ委託の Beer の代金を、飲んだ家計の町の金庫が市場に払う: 今の `free` では、町の家の支出（`household.urbanSpend`）はその家の町の金庫にまとめて入り、エールを作った町には入らない。飲んだ町の金庫から作った町へ代金を移せば、エールの量は今のまま、Beer を作る町の赤字が消える。町の金庫の払える額を超える時の扱いを決める必要がある。
3. 町の家計の収入とエールの値段の釣り合いを、史料と比べて見直す（market-goods-settlement.md §4 の未確定事項）。エールの値段（今は市場で1.85〜2.13）は主食と比べて史料の約1.7倍で、エールの需要（成人300 L）は余裕のある家の量である（[household-income-20261106.md](../analytics/household-income-20261106.md)）。釣り合えば、1の `pay` でエールが飲まれる。

勧め: 3を先に調べ、その間は2で町の赤字を止める。1は、11月の決定の理由（エールが飲まれない）が今も残るので、勧めない。決まれば、4枚で計測し、空になる町・月と、鍛冶の Tools の作り残し（[iron-distribution.md](iron-distribution.md)）を比べる。
