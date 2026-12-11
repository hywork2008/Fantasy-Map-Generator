# 運び賃を km あたりにする

状態: 完了（2026-12-07）。既定値は陸0.25%/km・海0.05・川0.2。次は造船の採算の V3。

- きっかけ: [shipbuilding-viability.md](shipbuilding-viability.md) §8.3。造船の採算の V2 で、船の値に対する海の運び賃が史料の約1/5だった。
- 関わる設計: [goods-physical-units.md](goods-physical-units.md) §15（運賃を枠に比例させる）・§16（陸・川・海の運賃の差）、[grain-price-integration.md](grain-price-integration.md) §10、[settled-questions.md](settled-questions.md)（商人の穀物の運びの行）

## 1. 今の決まり

照合の運び賃（`getTransportCost()`、`tradeOpportunityEstimator.ts`）:

```
運び賃（1単位） = 経路の長さ ÷ 地図の対角線 × DISTANCE_COST_FACTOR 0.5 × 荷の重み × 区間の係数
```

- 荷の重みは、枠を量から出す品は「経路での枠 × 2.56」（Grain 1 wain の3.13枠で8）、ほかの品は交易の性格の weight + bulk。
- 区間の係数（`FREIGHT_MODE_FACTOR`）は陸1・川0.5・海0.1で、経路の区間の長さで重みを付けた平均（`getRouteFreightModeFactor()`）。
- 経路の長さを地図の対角線で割るので、1 km あたりの運び賃は地図の大きさに反比例する。world の地図（1920×1080、`distanceScale` 2.69 km、対角線 5,931 km）では、穀物を陸で運ぶと 1 km で値の約0.067%。対角線600 km の地図なら10倍になる。
- `DISTANCE_COST_FACTOR` 0.5 は経済の拡張機能を入れた時（2026-07）からの値で、史料で合わせた記録は無い。
- 日数から出す費用は隊商の維持費（`CARAVAN_DAILY_MAINTENANCE_COST`、1日0.5）だけ。取引をするかの判定に使うだけで、誰にも払われない。この設計では変えない。

運び賃を使う所:

| 所 | 使い方 |
| --- | --- |
| `markets-generator.ts` の照合（`runGlobalTrade()`）と見込み（`addSpeculativeGlobalTradeOpportunities()`、`estimateSpeculativeTrade()`） | 荷の着く値段に足す。積んだ時に積み出す市場の中心の町の家に払う（`payFreight()`） |
| 商人の注文（`merchantProductionOrders`、markets-generator.ts） | 作る市場から買う市場への着く値段 |
| 商人の穀物の運び（`getGrainTradeQuote()`、`grainArbitrage.ts`） | 値段の差が運び賃などを超えれば運ぶ |
| 国の調達（`strategicProcurement.ts`） | 運び賃を見込みに入れる |
| 塩の卸（`saltFreightPerBag()`、`saltFinance.ts`） | 中心の町どうしの直線の距離 |
| 市場の画面の交易の機会（`marketTradeOpportunities.ts`） | 道の網の陸・川・海の長さ |
| 運べる日数の上限（`getGoodMaxTradeDurationDays()`） | 値の密度の上限を、経路の区間の係数で割る（海だけなら陸の10倍の日数） |

## 2. 史料

| 史料 | 値 |
| --- | --- |
| Masschaele, "Transport Costs in Medieval England", EcHR 46 (1993) p. 273（[Söderberg の引用](https://www.diva-portal.org/smash/get/diva2:346017/FULLTEXT01.pdf)、[Langdon と Claridge](https://static1.squarespace.com/static/5a4d52ff7131a5845cdd5162/t/5a503b02652dea46dba01c55/1515207426683/Claridge+Transport+Medieval+England.pdf)） | 陸:川:海 ≒ 8:4:1（1トン1マイルあたり）。陸で10マイル運ぶと小麦の値段が約4%上がる（1クォーター6シリングとして）。1 km あたり約0.25% |
| Clark（Campbell ほか 1993 による、[Markets and Economic Growth](https://faculty.econ.ucdavis.edu/faculty/gclark/210a/readings/market2000.pdf)） | 1300年ごろ、陸の小麦は1クォーター10マイル約0.2シリング（約3.3%） |
| ボルドー → イングランドのワイン（Sargent、[British History Online](https://www.british-history.ac.uk/manchester-uni/london-lay-subsidy/1332/pp256-311)、Jones、[Bristol PhD 1998](https://www.bristol.ac.uk/Depts/History/Maritime/Sources/1998phdjones.pdf)） | 14世紀は1トゥン10シリング〜1ポンド。1540年代は1トゥン18〜20シリングで、ワインの値の約12〜20%（約1,100 km） |
| ダンツィヒ → アムステルダムの穀物（van Tielhof、[EH.net の書評](https://eh.net/book_reviews/the-mother-of-all-trades-the-baltic-grain-trade-in-amsterdam-from-the-late-sixteenth-to-the-early-nineteenth-century/)、Mączak、[SEHR 1970](https://www.tandfonline.com/doi/pdf/10.1080/03585522.1970.10415601)） | 運び賃は値の差の33〜42%、値の差はダンツィヒの値の20〜50%。運び賃はダンツィヒの値の約7〜20%（掛け合わせた概算、約1,400 km） |

- Masschaele の8:4:1 は、王の買い上げの短い沿岸の荷を含む。遠い海の荷は、1 km あたりもっと安い（上の2つの遠い海の荷は、1 km あたり陸の約1/15〜1/50）。
- 原典（Masschaele の表、van Tielhof の表、Carus-Wilson）は読んでいない。

## 3. 案

```
運び賃（1単位） = Σ 区間（長さ km × 区間の係数）× 荷の重み × 1 km・重み1 あたりの陸の運び賃
```

- km は経済の経路と同じく、地図の単位 × `distanceScale`（`getRouteDistanceKm()`、FMG の道案内 `travelDirectionsCore.ts` と同じ換算）。地図の対角線は使わない。
- 1 km・重み1 あたりの陸の運び賃は、Grain 1 wain（値1、重み8）を陸で1 km 運ぶ運び賃が値の0.25% になるように 0.0025 ÷ 8 ≒ 0.000313 とする。world の地図の今の値（0.5 ÷ 5,931 ≒ 0.0000843）の約3.7倍。
- 海の係数を0.1 から 0.05 にする。穀物を海で1,000 km 運ぶと値の約12.5% で、遠い海の荷の史料の幅に入る。川は0.5のまま（Masschaele の比と同じ）。
- 運べる日数の上限は今のまま区間の係数で割る。海だけの経路では陸の20倍の日数まで運べる（Wood は約106日）。安い嵩物ほど水で遠くへ行く形を保つ。
- 前の式（地図の対角線で割る）は、地図の大きさで運び賃が変わる誤りなので、設定の選択肢として残さない。

### 3.1 設定

シミュレーションの設定（市場の設定）に足す。

| 設定 | 既定値 | 範囲 | 意味 |
| --- | --- | --- | --- |
| 陸の運び賃（`landFreightPercentPerKm`） | 0.25 | 0.02〜1、0.01刻み | 穀物を陸で1 km 運ぶ運び賃の、穀物の値に対する%。ほかの品は荷の重みに比例する |
| 海の運び賃の係数（`seaFreightFactor`） | 0.05 | 0.01〜0.5、0.01刻み | 同じ荷を同じ距離運ぶ時の、陸に対する海の運び賃 |

川の係数（0.5）は、この時は決めていなかったので定数のまま残した。F3 で設定 `riverFreightFactor`（既定0.2）にした（下の「F3 川の係数」）。

## 4. 決めたこと（2026-12-07、ユーザー）

1. 運び賃を km あたりにする。地図の対角線で割る形はやめる。
2. 陸の水準は史料（穀物で1 km 値の0.25%）に合わせる。
3. 海の係数は0.05 にする（遠い海の荷の史料に合わせる）。
4. 運び賃を直し、経済全体の変化を計測してから、造船の採算の V3 に進む。

## 5. 影響の見込み

- world の地図では陸の運び賃が約3.7倍、海は約1.85倍（3.7 × 0.5）、川は約3.7倍になる。陸の遠い荷は減り、海の荷の運び賃は上がる。
- 商人の穀物の運び（`getGrainTradeQuote()`）も同じ運び賃を使う。[settled-questions.md](settled-questions.md) の「商人の穀物の運び（案B2）が少ないのは、何に止められているか」の行（2026-11-26〜27）は、運び賃・通行税などを合わせた費用が陸の史料（1日に値の6〜8%）より「低いか同じ」なので運び賃は変えない、とした。比べたのは費用の合計の1日あたりで、運び賃の式そのものは史料で合わせていない。この設計で陸の運び賃が史料に合うと、穀物の運びは減る見込みで、F2 で確かめる。
- 運び賃は積み出す市場の中心の町の家に入る（`payFreight()`）。町の家のお金の流れも変わる。
- 運べる日数の上限は海で倍になる。遠い海の嵩物の候補が増える。

## 6. 進め方

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| F1（済み） | 運び賃を km あたりにし、設定2つを足す。使う所すべてで km を渡す | 単体テスト。Grain 1 wain の陸1 km が値の0.25%、海が0.0125%。下の「F1 の結果」 |
| F2（済み） | world の4枚（2101・2103・2104・2106）の36か月で、変更の前（d2fadcc18、V2 のコード）と後を比べる | 取引の数と運んだ量（陸・川・海）、運び賃の総額、値段の市場の間の開き、商人の穀物の運び、食料の不足、人口、町の家のお金、海の荷が船を待った量、船の稼ぎ（`scripts/auditShipEarnings.mts`） |
| F2b（済み） | 塩の流通と照合の運び賃に、経路の区間の長さを使う。world の4枚で測り直す | 下の「F2b」 |
| F3（済み） | 結果を見て、既定値を直すか決める。造船の採算の V3 へ | — |

### F1 の結果（2026-12-07）

- `getTransportCost(distanceKm, good, routeSegments)` に変えた。km は地図の単位に `world.distanceScale` を掛けて求める。照合・商人の注文・穀物の見積もり（`getGrainTradeQuote`）は `MarketTradeRoute.distanceKm` を渡す。国の買い付け（`strategicProcurement.ts`）・塩の卸（`saltFinance.ts`）・交易の機会の表（`marketTradeOpportunities.ts`）は地図の単位に `distanceScale` を掛けて渡す。
- 投機の見積もり（`estimateSpeculativeTrade`）の距離の上乗せは今まで通り地図の単位と対角線で求め、運び賃だけ km にした（`SpeculativeTradeInput.distanceKm`）。
- テストの直し:
  - `tradeOpportunityEstimator.test.ts`: 期待値を km の式にした。
  - `strategicProcurement.test.ts`: 国庫の期待値を 93.83 から 95.81 にした（`distanceScale` 1 の10 km）。川の荷を艀の最低量まで増やすテストは、10 km では荷の運び賃が艀の賃金に届かないので、そのテストだけ `distanceScale` を10にした。
  - `marketTradeOpportunities.test.ts`: 運び賃の期待値を 0.28 から 0.24 にした。遠い市場（900 km）は、運び賃が下がって利の出る行に入ったので、値段を 8 から 7 にして「遠くて利が薄い」という場面を保った。
  - シミュレーションの golden（`src/simulation/__golden__/browser.json`・`node.json`）は、意図した経済の変化として更新した。browser と node の day-0・day-30 の経済の差は、更新の前の golden にもあった。

### F2 の結果（2026-12-07）

記録: [docs/analytics/freight-per-km-20261207.md](../analytics/freight-per-km-20261207.md)

- 取引の数・値・距離、人口、物価はほとんど変わらなかった。海の出発は1〜2割増えた。船の稼ぎは2〜3倍になった。
- 商人の穀物の運びは半分以下に減り、主穀の値段の開きは1〜3割広がった（平年の天気）。
- 塩の卸の運び賃が約3.3倍になり、家の塩の出費は約2.5倍になった。塩の流通（`saltFreightPerBag`・`marketTravelDays`、`saltLogistics.ts`）は町と町の直線の距離を使い、海や川の道を見ない。陸を約3.7倍にした分が、船で運べる塩にも掛かった。
- F3 の前に決めること: 塩の流通にも照合と同じ経路（km と、陸・川・海の区間）を使うか。

### F2b 塩の経路と照合の距離（2026-12-07、ユーザーの決定: 推奨案）

- 塩の流通: `getSaltRoute()`（`saltFinance.ts`）を足した。市場の中心の町の間の経路は、照合と同じ道の網（`TradeRoutePlanner.findRoutePath()`）で探す。道の網に経路が無い時は、町と町を結ぶ陸の直線にする。
  - 運び賃（`saltFreightPerBag()`）は、区間の長さ（km）と陸・川・海の係数で求める。
  - 日数（`marketTravelDays()`、`saltLogistics.ts`）は、隊商の日数（`calculateRouteDurationDays()`）を丸めたものにした。前は「地図の単位20で1日」という独自の速さだった。
  - 海の区間は月の風で日数が変わるので、経路は同じ地図の同じ月の間だけ覚えておく。
- 照合の運び賃: F1 で渡した `MarketTradeRoute.distanceKm` は、区間の長さではなく、市場の中心どうしの近似の直線距離（`getMarketDistanceMapUnits()`）だった。§3 の「Σ 区間の長さ」と違うので、運び賃用の `freightKm`（`getRouteDistanceKm()`）を足した。
  - `freightKm` を使うのは、照合・見込み・商人の注文・穀物の見積もり。
  - `distanceKm` は、投機の距離の上乗せ・近場の陸の出発・積み待ちの日数に使うので、そのままにした。
- テスト: `saltLogistics.test.ts` に「塩は通る道の運び賃を払い、海は陸の1/20」を足した。golden を更新した。
- 結果（[記録](../analytics/freight-per-km-20261207.md) の F2b）:
  - 海を通る塩の多い 2101 では、塩の卸の運び賃が前の1.2倍まで戻った。陸の長い道を通る塩の多いほかの3枚では、前の2.7〜3.1倍のままで、家の塩の出費は前の1.4〜2.0倍になった。
  - 照合の運び賃は経路の長さの分だけ F1 より上がり、商人の穀物の運びは前の1/3〜1/20に減った。
- F3 で決めること: 内陸の塩が陸の運び賃で高くなるのを史料どおりとして受け入れるか（内陸の塩の値段の史料と比べる）。陸の水準（`landFreightPercentPerKm` 0.25）をそのままにするか。

### F3 内陸の塩の値段の史料（2026-12-07）

史料: 1665年のフランスの塩倉（grenier à sel）249か所の表と所在地（Sanson, *Atlas des gabelles*, 1665。Davoine, Enguehard, Gay, Kolesnikov 2026 のデータ、[doi:10.57745/DO39SH](https://doi.org/10.57745/DO39SH)、CC BY 4.0。論文は [working paper](https://www.enguehard.tf/uploads/research/gabelles.pdf)）。

- 使った値は、塩倉が払った塩の原価（`salt_cost`、税を除く、1ミノ約49 kg あたりのリーヴル）である。論文は「原価の大半は運び賃」と書く。大ガベル（grandes gabelles）の塩は大西洋岸（ブルアージュとブルヌフ湾）から来た。
- 産地（ブルアージュかブルヌフの近い方）からの直線距離ごとの原価（中央値、221か所）は次の表のとおり。直線に当てはめると、100 km あたり0.82リーヴル上がる。

| 距離 | 0〜100 km | 100〜200 | 200〜300 | 300〜400 | 400〜500 | 500〜600 |
| --- | --- | --- | --- | --- | --- | --- |
| 原価（リーヴル/ミノ） | 1.76 | 2.40 | 3.21 | 3.08 | 4.48 | 5.83 |

- 道ごとの例:
  - 海: 海で約900 km 運ばれた海港（ル・アーヴル1.13、オンフルール1.40、サン＝ヴァレリー1.25）が最も安い。
  - 川: ロワール（アンジェ2.02 → トゥール2.29 → オルレアン2.54）は川を約220 km 上って0.5上がる。セーヌ（ル・アーヴル1.13 → パリ3.04）は約360 km で1.9上がり、通行税を含む。
  - 陸: 内陸のブルゴーニュ（ディジョン8.17、ボーヌ8.42、ニュイ8.38）は、ヨンヌ川の港オセール（4.65）から陸で約130〜150 km 先で、3.5ほど高い。海港の原価の5.5〜7倍になる。
- 1 km あたりの上がり方を、海港の原価（1.1〜1.5）に対する割合で比べた。
  - 陸: 約2〜2.5%。
  - 川: 約0.2〜0.4%で、陸の1/10〜1/5。
  - 海: 陸の1/20 より安い。
- モデル: 塩（60 kg の袋、値0.04）を陸で1 km 運ぶ運び賃は塩の値の0.81% で、陸300 km で産地の値の3.4倍、500 km で5倍になる。
- 判断:
  - モデルの陸の塩は、史料の陸の上がり方（約2〜2.5%/km）より安く、高すぎることは無い。内陸の塩が前の約3倍になったのは、史料の内陸の塩倉（海港の4〜7倍）と同じ向きで、同じ桁である。
  - 陸の水準（`landFreightPercentPerKm` 0.25）と海（`seaFreightFactor` 0.05）は変えない（推奨）。
- 分かったが今回は変えないこと: 川の係数（0.5）は、この史料では陸の1/10〜1/5 で、Masschaele の 1/2 より安い。川の係数は今回の決定の範囲外なので、記録だけにする。
- 確かめていないこと:
  - 塩倉ごとの実際の運びの道。ブルゴーニュの一部は地中海（ペッカイス）の塩をソーヌ川で受けた可能性がある。
  - 産地での塩の値。
  - 距離はすべて直線である。
- 生の出力: docs/analytics/raw/freight-per-km-20261207/gabelles/（下の表）

| ファイル | SHA-256 |
| --- | --- |
| GABELLES_1665_SANSON_TABLES.txt | 81c95f91a317523ee40e945a7ce98184a36d336311d9e3fc799005f86130e627 |
| GABELLES_1665_SANSON_CL.txt | 33190f6ee76f68e301469c8584e6605c40427356411c6b8143e8eb742dcb2e5f |
| gabelles_cost_distance.py | a9288d780cfd5a074d8fc1f1199a3eadc9864726457aa0faaed5349dba5facea |
| result.txt | 76f6eeaafb798fa033c4d084ff106128365f4f07816306b88d7e7c77f1062c89 |

### F3 川の係数（2026-12-07、ユーザーの決定: 史料に合わせる）

- 川の係数を設定 `riverFreightFactor` にした（新しい地図の既定値0.2、範囲0.05〜1、0.01刻み）。前の定数0.5（Masschaele）は、設定で選べる。
- 0.2 にした根拠: 1665年の塩倉では、セーヌを上る塩が陸の約1/5、ロワールを上る塩が約1/10だった（上の節）。セーヌの値は通行税を含む。モデルには川の通行税が別に無いので、通行税を含む1/5 を既定にした。
- 影響の見込み:
  - 川の区間の運び賃が前の2/5 になる。
  - 運べる日数の上限（`getGoodMaxTradeDurationDays()`）は区間の係数で割るので、川だけの経路では陸の5倍の日数まで運べる（前は2倍）。
  - 艀の賃金に届く荷の最低量（国の調達の `getRiverCargoMinimumUnits()`）は2.5倍になる。
- テスト: `tradeOpportunityEstimator.test.ts` の混ぜた経路の期待値を直した。golden を更新した。- 結果（[記録](../analytics/freight-per-km-20261207.md) の F3）: 川を使う3枚で、川の出発が5〜11%、川で運んだ枠が7〜20%増えた。塩・人口・物価はほとんど変わらない。
- 既定値は、陸 `landFreightPercentPerKm` 0.25・海 `seaFreightFactor` 0.05・川 `riverFreightFactor` 0.2 で確定した。
