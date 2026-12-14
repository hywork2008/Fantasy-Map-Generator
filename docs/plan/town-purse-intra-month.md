# 町の金庫の月の途中の不足

状態: 2026-12-14 設計。[iron-distribution.md](iron-distribution.md) §5 J-1.11 から切り出した（ユーザーの決定）。§5 P1 の町ごとの調べを終えた（I43）。§6 の候補1（毎月の剰余の移し）を入れて計測し（P2、I44）、既定を毎月にした。P3（空になる町の稼ぎ）を調べ、原因が家計の品の代金の既定と分かった（I45）。家計がただで取った委託の品の代金を町の金庫が払う形を入れて既定にし（P4、I46）、エールの需要の史料を調べた（§6）。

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

ユーザーの決定（2026-12-14）: 勧めのとおり、候補3を調べ、その間は候補2で町の赤字を止める。

### P4: 家計がただで取った品の代金を町の金庫が払う（2026-12-14）

- 設定: 家計がただで取った品の町の払い（`freeGoodsTownPayment`、marketSettings.ts）。
  - `townTreasury`（新しい地図での既定）: `householdGoodsPayment` free の時、家計が市場の在庫から代金を払わずに取った品のうち委託の分を、市場の町の金庫が市場の値段で払う。
    - 町の人の数で分ける。エール・ミード・石鹸は町の人だけで分け、ほかの品の農村の人の分は払わない。
    - 町ごとに金庫にある分だけ払う（`settleFreeConsignedTaken()`、foodProcessingLedger.ts、区分 `household.freeGoodsTown`）。
    - 払われた分は、市場が委託した町に負う代金（`craft` の claim、`claimConsignedSold()`、craftConsignment.ts）にし、その月の委託の精算で払う。払えなかった分は、今までどおり払わずに委託から外す。
  - `none`: 以前の決まり。
- 根拠: free では、町の家の支出（`spendUrbanHouseholdSurplus`）は自分の町の金庫にまとめて入る。ほかの町の家が飲んだエールの代金は、醸造した町に入らなかった（P3）。
- 月の精算の手順 `settleFoodProcessingHouseholds` の moves に町の金庫（`burg`）を足した。
- golden を書き直した。browser と node の比較は、以前から0日目と30日目の `simulation.extensions.economy` で食い違っている。この既定では、365日目にも `simulation.military` で食い違う（以前は一致していた）。各環境の golden とは一致する。原因は調べていない。
- 計測: 記録 [town-earnings-20261214.md](../analytics/town-earnings-20261214.md) §5。

結果（3年目、free の今までの形 → townTreasury）:

1. 空になって目標を残した町・月は 34〜58%、作り残した目標は 30〜54% 減った。続けて空になる町は 87〜175 町から 8〜62 町になった。
2. 飲まれたエールは需要の 79〜84% から 83〜91% に増えた。醸造する町に代金が入り、Beer を作り続けられる。
3. 町の人の数は 0.5〜0.8% 多い。
4. 残る続けて空になる町は、職人の品では黒字で、ほかの出入りで赤字になる。町の家が飲んだエールの代金を払う分と見られる（町ごとに区分を分けて数えていない）。

### 候補3: 町のエールの需要の史料（2026-12-14）

今の町のエールの需要は、町の全員に成人1人・年300 L（`ALE_TARGETS.urbanLitersPerAdultYear`、foodLots.ts）である。根拠は、15〜16世紀の低地地方（Unger 2004）と、醸造する家の1日2パイント（Bennett 1996）である。1300年前後のイングランドの町の史料は、この量が町の一部の家の量であることを示す。

- 町の人の過半は、貧しくて動産税（lay subsidy）を払わなかった（Rigby。Hull では1332年に家の約半分、Warwick も多くが課税されない）。課税の基準があるので、国の全体でも家の3分の2〜4分の3は課税されない（Briggs、Campbell と Bartley による）。
- 黒死病の前の人の多い時代、エールは貧しい者にはまれなぜいたくで、中くらいの農民にも時々の楽しみだった（A. Lynn Martin）。1日1ガロン前後は、黒死病の後の時代と、裕福な家・修道院・働き手への支給の量である。
- 1300年のイングランドの麦芽の量からは、町と農村を合わせて成人1人・年約70 Lになる（Cornell 2022、Slavin による。`baselineLitersPerAdultYear` の根拠）。
- 11月の調べ（[household-income-20261106.md](../analytics/household-income-20261106.md) §3.2）では、成人300 L を史料の値段で買うと、日雇いの家族の収入の55%、職人の家族の26%になる。

案: 町のエールの需要を、課税される層（町の人のおよそ3分の1〜半分）と貧しい層に分ける。

- 課税される層は 300 L のままとする。貧しい層は、農村と同じ程度（48〜70 L）とする。
- 町の全体では、成人1人・年 130〜185 L になり、今の 43〜62% になる。
- 需要が減ると、`householdGoodsPayment` pay でも飲まれる割合が上がる見込みである。11月と今回の pay では、飲まれた量は成人1人・年約 80〜110 L にあたる。
- 割合と量は史料の幅で、確かな値ではない。

出典:

- Rigby, S. H., "Urban Society in Early Fourteenth-Century England: The Evidence of the Lay Subsidies" — https://www.academia.edu/39715808/Urban_Society_in_Early_Fourteenth_Century_England_The_Evidence_of_the_Lay_Subsidies
- Briggs, C., "Material inequalities in England, c.1290–c.1340" — https://library.oapen.org/bitstream/handle/20.500.12657/104769/1/44809.pdf
- Victoria County History, "The borough of Warwick: Economic and social history to 1545" — https://www.british-history.ac.uk/vch/warks/vol8/pp480-489
- Hull（1332年の課税） — http://www.augnet.org/en/history/places/4213-england/4209-england-hull/
- Martin, A. L., *Alcohol, Sex, and Gender in Late Medieval and Early Modern Europe* — https://eclass.uoa.gr/modules/document/file.php/ARCH1064/Martin%20A.%20Lynn,%20Alcohol,%20Sex%20and%20Gender%20in%20Late%20Medieval%20and%20Early%20Modern%20Europe.pdf
- Cornell, M., "So how much ale did a medieval peasant actually drink?"（2022） — https://zythophile.co.uk/2022/07/12/so-how-much-ale-did-a-medieval-peasant-actually-drink-much-much-less-than-you-think/

ユーザーの決定（2026-12-15）: 候補3を入れる。Tools の作り残しの校正は、エールの校正が終わるまで待つ。エールの生産を需要に合わせて落とし、減った分の人手と穀物が経済にどう効くかを見る。

### P5: 町のエールの需要を税を払う家と貧しい家に分ける（2026-12-15）

- 設定（ワールドの設定、Simulation 設定の画面）:
  - 満額を飲む町の家の割合（`fmg-town-ale-taxed-share`、新しい地図での既定 0.4、0〜1）。この割合の家は、`ALE_TARGETS.urbanLitersPerAdultYear`（300 L）を飲む。1 は以前の決まりである。
  - 貧しい町の家のエール（`fmg-town-ale-poor-liters`、既定 60 L、0〜300）。
  - 町の大人1人・年の量は 0.4 × 300 + 0.6 × 60 = 156 L で、今の52%になる（`getBlendedTownAleLiters()`、townAleSettings.ts）。ワインの産地と木の無い土地では、この量から農村の 48 L へ寄せる（`getTownAleLitersPerAdultYear()`）。
- 醸造の量、醸造用の穀物の買い（`brewingGrainDemand`）、樽の下限（`floorFromHouseholdDrinks`）は前からエールの需要に従う。新しい仕組みは足していない。
- golden を書き直した。browser と node の比較は、以前からの0日目・30日目の `simulation.extensions.economy` だけが食い違う。365日目は一致する（P4 で出た `simulation.military` の食い違いは出ない）。
- 計測: 記録 [town-ale-20261215.md](../analytics/town-ale-20261215.md)。4枚・36か月。`townTreasury` と `pay` のそれぞれで、以前の 300 L と比べた。

結果（3年目。townTreasury、300 L → 156 L）:

1. Beer の需要は41〜48%、造った量は39〜47%減った。飲まれた割合は83〜91%から90〜96%に上がった。飲まれた量の目安は、大人1人・年約140〜150 L である。
2. 醸造の人手は職人の賃金の約4%しかない。町はもともと職人の人手の11〜13%しか使っていない。浮いた人手は経済にほとんど効かない。
3. 穀物の収穫は減らない。農村の作付けは地域の表（cropAcreageShares.ts）で決まり、需要に従わない。
   - 市場が村から買う量は、1年目に18〜20%、3年目に1〜10%減った。
   - 売れ残った収穫（`unsoldHarvest`）は7〜20%増えた。売れ残った分は、蓄えられずに無くなる。
   - Barley の値段は、1年目に約6%下がり、3年目はほぼ同じである。農家の入りは3年目に −3〜+1% である。
4. 空になった町・月は、1年目に42〜61%、3年目に8〜46%減った。人の数は変わらない。
5. pay では、飲まれた割合は26〜37%から29〜41%にしか上がらない。造った量と飲まれた量がほぼ等しく、飲まれる量は家が払える額で決まっていると見られる。目安は大人1人・年約46〜64 L である。
6. 2101 だけ、3年目に穀物の輸入が40%増え、町の食べ物の満たされた割合が 99.95% から 98.8% に下がった。醸造の分が市場の穀物の買いの上限（`brewingPurchaseCap`）から抜けたためと見られる。確かめていない。

ユーザーの決定（2026-12-15）:

1. 農村の作付けを市場の買いに応じて動かす仕組みは、今は作らない。後の課題とする（案A・B・C の記録は下の「後の課題」）。
2. pay で飲まれる量が家の払える額で決まる理由を調べる。
3. 2101 の町の食べ物の不足を確かめる。
4. 町の職人の人手の使われ方から失業率を求め、税を払わずエールを飲まない貧しい家の割合を出す仕組みを作る。計画は [town-employment-and-poor.md](town-employment-and-poor.md)。

### P6: pay の飲まれる量と、2101 の食べ物の不足（2026-12-15）

記録: [town-ale-20261215.md](../analytics/town-ale-20261215.md) §7・§8。

1. pay で飲まれる割合は、家計が買う手順の後に使える額が残った町の人の割合とほぼ等しい（相関0.93）。
   - 代金は町に人の数で割り当て、町は使える額の分だけ払う（`payForHouseholdGoods()`）。財布の残る町はほかの町の分を払わない。
   - Beer は、その手順で家計が買う品の終わり近くにある。
   - 財布は町ごとに1つなので、財布の尽きた町が丸ごと飲まない形になる。
2. 2101 の3年目の町の食べ物の不足は、すべて市場7の払えない分（`urbanBudgetGap`）で、在庫の不足ではない。
   - 市場7の町の家の財布は、エールを減らすと3年目に19〜45%少ない（地図の全体は −4%）。
   - 収入が何で減ったかは追っていない。
   - 収穫の後の数か月、市場7は村から買わず、輸入と穀物庫の上を超えた量が増えた。

## 6. 次に進める作業

次は [town-employment-and-poor.md](town-employment-and-poor.md) の E1（町の就業の帳簿）である。始める前に、同書 §6 の決めることを決める。

後の課題:

- 農村の作付けか人手を、市場が買う量に応じて動かす仕組み（P5）。
  - 案A: 醸造の穀物の作付けを、ほかの作物・牧草・休閑へ移す。
  - 案B: 売れ残った収穫を、農家の蓄え・家畜の餌・次の年の売りに回す。
  - 案C: 今のまま。
- 2101 の市場7の町の家の収入が、エールを減らすと何で減るか（P6-2）。
- Tools の作り残しの校正（[iron-distribution.md](iron-distribution.md)）は、エールの校正が終わるまで待つ。
