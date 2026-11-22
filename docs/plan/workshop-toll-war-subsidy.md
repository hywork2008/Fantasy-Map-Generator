# 町の工房の売上の通行税と、戦の年の動産税 (Workshop Toll and War Subsidy) 設計

2026-11-22 設計（ユーザーの決定：平時の動産税は足さず、戦の時の動産税を史料に基づいて足す）。[economy-calibration-standard.md](economy-calibration-standard.md) §4の4「税の大きさ」。調べは [town-money-20261122.md](../analytics/town-money-20261122.md) §10・§11。

## 状態

- 実装済み。平時の計測は [workshop-toll-20261122.md](../analytics/workshop-toll-20261122.md)（国の入りはGDPの2.78%→1.18%。工房の利益は町の金庫に積み上がる）。戦の地図の計測は後。
- 通行税: `getCraftSaleToll`（production-generator.ts・markets-generator.ts、`min(craftSaleToll, salesTax)`）を `sellInventoryToMarket`・`hasViableFoodProcessingMargin` の判定・`settleCraftConsignments` で使う。
- 動産税: revenueMix.ts の `isWarSubsidyLevied`・`getWarSubsidyDemand`。taxes-generator.ts で国の町と農村の財布の和（householdWealth.ts の `getStateUrbanHouseholdWealth`・`getStateRuralHouseholdWealth`、人頭税を取った後）に率 ÷ 12 をかけて取る。`MONARCHY_WARTIME_INCOME_MULTIPLIER` と `getWartimeIncomeMultiplier` は除いた。国の財政の報告の `wartimeSubsidy` は、この動産税の額。

## 1. 問題

1. 平時の国の入りは、品の付加価値・主食・サービスの和の2.7%。1290〜1320年の平時の王の入り（通常の入り年約4万ポンド、GDP約400万〜580万ポンドの0.7〜1%）の約3倍で、幅（0.5〜2倍）の外。
2. 国の入りの約3分の2は、町の工房が市場に売る時の国の売上税（王国で0.15、売上の約16%）。1300年ごろのイングランドに、職人の売上に毎回かかる国の税は無く、市場の通行税は1つで品の値の約1%を超えることは少ない（[wool-domestic-trade.md](wool-domestic-trade.md) §2）。
3. この税のために、町の工房の利益は町の金庫の側でほぼ0になる（税の前は売上の約13%）。
4. 戦の時の臨時の税（王国の `MONARCHY_WARTIME_INCOME_MULTIPLIER` 1.15。人頭税の入りの15%を家の財布から足す）は、全ての王国が戦でも年約1.1万、GDPの約0.13%。1294〜97年の動産税（4回で計20万ポンド超、年約5万ポンド、GDPの約1%）の約8分の1。

## 2. 決まり

### 2.1 町の工房の売上の通行税

1. 町の工房が自分の市場に売る時（`sellInventoryToMarket`、委託の精算 `settleCraftConsignments`）、国の売上税の代わりに、設定 `craftSaleToll`（既定0.01、0〜0.25、0.005刻み）を払う。国の売上税より高くはしない（min）。払い先は今の売上税と同じく国の金庫。
2. 食料の加工の利幅の判定（`hasViableFoodProcessingMargin`）も、同じ率を使う。
3. 市場の間の交易は今どおり（同じ国の中は `domesticTradeToll`、国境を越えると売り手の国の売上税と買い手の国の関税）。人物の売買（`playerCommerce`）と国の調達は今どおり国の売上税。
4. 国の売上税の率（`state.salesTax`）は残る。国境を越える交易、人物の売買、町の不満（`burgDiscontent`）に使う。国や領主ごとの税率は後の仕組みで扱う。

### 2.2 戦の年の動産税

1. 敵のある王国（今の `getWartimeIncomeMultiplier` と同じ条件。会議の承認 `councilApprovals.extraordinaryTax` が無ければ取らない）は、毎月、町の家の財布の `warSubsidyUrbanShare` ÷ 12（既定0.1、1/10）と、農村の家の財布の `warSubsidyRuralShare` ÷ 12（既定0.067、1/15）を取る（`drawStateUrbanHouseholdWealth` / `drawStateRuralHouseholdWealth`）。
2. 取った額は国の金庫に入り、今の戦の時の税と同じく、この月の国内の入り（`adjustedDomesticIncome`）に足す。
3. 人頭税の1.15倍（`MONARCHY_WARTIME_INCOME_MULTIPLIER`）は除く。
4. 0は戦の時の動産税を取らない。

### 2.3 史料の率

- 動産税は、町（と王領）で動産の1/10、農村で1/15が、1290年から使われた形（1334年に額が固められた「15分の1と10分の1」）。1294〜97年は1/10と1/6、1/11と1/7、1/12と1/8、1/9と重く、1301年からは1/15〜1/30（記憶による。J. F. Willard, *Parliamentary Taxes on Personal Property 1290 to 1334*（1934）で確かめる）。
- 史料の基準は、穀物・家畜・家財を含む動産で、評価は実際より低い。モデルの家の財布は現金だけなので、率を家の財布にかけた額は史料の額と同じにならない。§4でGDPに対する比で確かめる。
- 戦の年に1回の承認として、年の率を12か月に分ける。

## 3. 見込み

- 平時の国の入り: 売上税 約14.1万 → 約1.8万（通行税）。国の入りは約21.9万 → 約9.6万、GDPの約1.2%（平時の史料の約1.4倍、幅の中）。
- 町の工房の利益が売上の約13%に戻る。町の金庫が厚くなり、工房の利益が出ない止まり（毛布・毛の布など）が減りうる。
- 国の払いが減る: 人物の暮らしの払い（町の家へ、3年目約8.2万）・役所の払い・公共の払い。町の家の入りが減りうる。
- 戦の年: 今の財布の和（町約47万、農村約33万）で年約6.9万（GDPの約0.86%）。1294〜97年の年約5万ポンド（GDPの約1%）の約0.86倍で幅の中。

## 4. 計測

1. 平時（地図2103、36か月、平和、略奪なし）。比べる先は buyer-room-20261122 の after-2103.json（買い手の掛けの後）。国の入りとその中身、町の工房の売上と利益、町の金庫、町の家の入り（人物の暮らしの払い・役所・公共）、町の食料の予算の不足、品の付加価値。
2. 戦の年: 単体テストで、敵のある王国の月の動産税が財布 × 率 ÷ 12 であること、承認が無ければ0であることを確かめる。戦の地図の計測は後に回す。

## 5. 未確定事項

1. `craftSaleToll` の0.01の根拠（1つの市場の通行税・露店料の率の史料）。
2. 動産税の率を、家の財布（現金）でなく動産（家畜・穀物・家財）にかける形にするか。
3. 王国以外の形（共和国の強制公債など）の戦の時の入り。
4. 国や領主ごとの税率（後の仕組み）。
