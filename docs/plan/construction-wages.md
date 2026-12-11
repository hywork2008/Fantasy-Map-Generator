# 石工・大工の賃金を払う

状態: 完了（2026-12-08）。計測は §6

[economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した「石工・大工の賃金」を払う形にする。町の建築（`ConstructionOperations`）は町の大人を石工・大工に雇うが、賃金を誰も払っていなかった。

## 1. 今の決まり（変える前）

- 石工・大工は、町の大人から年に1回割り当てる（`reconcileAnnualBasicEmploymentWorkers()`、`masonWorkers`・`carpenterWorkers`）。雇い板の名のある人物（`ConstructionNamedSeat`）も人手に数える。町に仕える仕事なので、町の外から稼ぐ仕事（`exportEmployment`）には数えない。
- 毎月の建築（`ConstructionOperations.produceMonth()`）は、人手の係数（`masonFactor`・`carpenterFactor`）と材料の係数（`woodFactor` など）の小さい方で家（`dwellingStock`）を増やす。
- 材料は 2026-12-08 から町の家（`householdWealth`）が買う（[market-stock-draw-payments.md](market-stock-draw-payments.md) §3.1）。賃金の流れは無い。
- [farm-labour-calibration.md](farm-labour-calibration.md) §13.6 の3 は、家を建てる費用を「町の中のお金の移動」として入れなかった。町の家は町ごとに財布が1つなので、町の家が払って町の家が受け取ると、お金は動かない。

## 2. ユーザーの決定（2026-12-08）

1. 払い手は町の金庫（`burg.treasury`）。町の家が余りで払う家賃・繕いなど（`household.urbanSpend`）は、家主と町の手仕事の代わりとして町の金庫に入る（[rent-and-services-1300.md](rent-and-services-1300.md) §3 の3）。家主が家を建て、手入れする職人に払う形にする。町の工事（`payTownWorks()`）と同じく、町の金庫から町の家へ払う。
2. 町の金庫が足りない時は、払えた割合で人手の係数を下げる。払われない職人は働かない（エドワード1世のウェールズの城で、支払いの遅れで工事が止まった。farm-labour-calibration.md §13.1）。未払いとして持ち越さない。

## 3. 設計（実装したもの）

- `payConstructionWages(burg, marketId, people)`（constructionEmployment.ts）が、その月に働く石工・大工の実人数 × 生活賃金を町の金庫から町の家へ払う（`construction.wages`、両側とも同じチャネル名）。払えた割合を返す。
  - 賃金の率は町の工房・採掘と同じ `getSubsistenceWage()`（市場の主食の値段 × `wageSubsistenceMultiple`、1人点 = 1,000人月あたり）。
  - 働く人数は、割り当てた人数（名のある人物を含む）を、要る人数（較正ありは `getConstructionRequiredPeople()`、無しは `getConstructionRequiredWorkers()` を実人数に直したもの）までに抑えた数。要る人数を超えて割り当てた分は仕事が無いので払わない。
  - 金庫が負の時は払わない。
- `produceMonth()` は、人手の係数に払えた割合を掛ける。材料は今までどおり町の家が買う。賃金を材料より先に払う。
- 宿屋の建築（`InnFacilities`）は材料だけで、職人の数を持たないので払わない。
- 名のある人物の賃金も町の家に入る（人物の財布 `personalCash` には入れない）。
- 決算の段の宣言（`ConstructionOperations.produceMonth` の `moves`）に `burg` を足した。

## 4. 影響

- 町の金庫の余りは年に1回、市場と国庫へ回る。賃金の分だけ町の家に残り、回る額が減る。
- 町の金庫は、建築の後の段で町の工房の賃金（`craft.wages`）と材料、町の工事にも使う。建築が先に払うので、金庫の少ない町では工房の払いが減りうる（§6 で見る）。
- GDP の比べ（`gdp.py`・`sectors.py`、rent-and-services-1300.md）は今は建築の手間を数えていない（[gdp-sectors-20261120.md](../analytics/gdp-sectors-20261120.md) §3）。`construction.wages` を工業の建築の手間に数えるかは、別に決める。

## 5. テスト

- constructionEmployment.test.ts: 金庫から町の家へ賃金が入ること、金庫が賃金の半分なら家の増え方が半分になること、金庫が0なら建たないこと。テストの町には金庫を持たせた。
- golden（browser・node）を更新した。

## 6. 計測

world-2101・2103・2104・2113 の36か月で、前（a40ca70b2）と後を比べた（[construction-wages-20261208](../analytics/construction-wages-20261208.md)）。scripts/auditStockDrawPayments.mts に `construction.wages`・`household.urbanSpend`・`town.works` のチャネルを足した。

- 建築の賃金は1か月3,663〜4,996で、町の工房の賃金の約半分。
- 賃金で町の家が豊かになり、町の家が払えずに引けなかった材料が戻って、建築の引き出しは11〜26%増えた。建築の進み（`buildingStock` 0.99）は変わらなかった。
- 町の工事は3〜4割、町の工房の賃金は3〜4%減った。36か月目の財布は、町の家 +2.3〜+4.4%、町の金庫 −2.3〜−3.5%。
- 金庫が足りずに遅れた町の数は記録していない。

## 7. 残したことの扱い（2026-12-08）

### 7.1 GDP に建築の手間を数える

- 建築の賃金を、工業の建築の手間として GDP に数える（`getConstructionLabourIncome()`、gdpAccounts.ts）。Broadberry の部門分けでは建築は工業に入る。[gdp-sectors-20261120.md](../analytics/gdp-sectors-20261120.md) §3 で工業の不足として挙げた「大工・屋根葺きの手間」にあたる。
- サービス（`getServiceIncome()`）とは別に数える。町の家が金庫に払う家賃（`householdSpending`）は家の勤め（サービス）で、金庫が払う職人の手間は別の産物である。rent-and-services-1300.md §3 の3 で、金庫が払う町の工事の賃金を家賃と別に数えたのと同じ。材料は品の付加価値に入っているので数えない。
- 計測のお金の流れは段（tick）ごとに数える（`createMoneyFlowRecorder()`）。建築は採石場・火山灰と同じ段 `production:quarryAshConstruction` にあり、家計の入りに採石の賃金と材料の払いが混ざるので、建築に段 `production:construction` を付けた（`CONSTRUCTION_STEP`）。この段で町の金庫から出るお金は建築の賃金だけなので、その額を数える。段の名は状態を変えない（golden は同じ）。
- 今の GDP の比べのスクリプト（docs/analytics の `gdp.py`・`sectors.py`・`basket.mts`）は過去の回の写しなので直していない。次に GDP を計る時に、`getConstructionLabourIncome()` を工業に足す。

### 7.2 町の工房の賃金が減った理由

world-2101 の36か月で、支払いの片側だけを止めた回を作って分けた（[construction-wages-20261208](../analytics/construction-wages-20261208.md) §4）。

- 町の金庫から引かずに、町の家にだけ入れた回は、町の工房の賃金（`craft.wages`）が前より +2.1% になった。
- 町の金庫から引いて、町の家に入れなかった回は、前より −7.4% になった。
- 両方とも行う今の形は −2.9% である。

工房の賃金を下げたのは、建築が工房より先に金庫から払う分である。町の工房は金庫で払える分だけ作る（`affordableYield`、production-generator.ts）。町の家に入った賃金は、余りの支出（`household.urbanSpend`）として金庫に戻り、下げを一部打ち消す。

建築も工房も町の金庫から職人に払うので、金庫が少ない町で工房が減るのは決まりどおりの結果と見る。直さない。
