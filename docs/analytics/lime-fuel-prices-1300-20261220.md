# 建材の値の変更（a99e326aa）の影響と、1300年ごろの値段との比べ（2026-12-20）

[castle-valuation-from-materials.md](../plan/castle-valuation-from-materials.md) の段階 V2-2（判断 7・案 B）で、コミット a99e326aa が `goods-generator.ts` の建材4品の値を変えた（[castle-valuation-v2-2-20261220.md](castle-valuation-v2-2-20261220.md) §1）。手順は [economy-calibration-loop.md](../tools/economy-calibration-loop.md) §10 による。ここでは次の3つを確かめた。

1. 石灰（`Lime`）のレシピに燃料が無い。
2. 値を変えた品を材料にする品（建材以外）への影響。
3. 変えていない品も含め、1300年ごろのイングランドの値段から大きく外れた品が無いか。

## 1. 変えたこと

### 1.1 a99e326aa（前のコード 104d55fe6 との差）

| 品 | 値 前 → 後 | 材料 前 → 後 |
| --- | --- | --- |
| Ceramics（wain、465 kg） | 4 → 1.5 | Clay 1（変わらない） |
| Lime（袋、50 kg） | 2 → 0.15 | Stone 1 → Stone 0.09 |
| Slaked Lime（袋、50 kg） | 3 → 0.25 | Lime 1（変わらない） |
| Reeds（束、25 kg） | 1 → 0.05 | — |

### 1.2 今回の修正（このコミット）

| 品 | 前（a99e326aa） | 後 | 理由 |
| --- | --- | --- | --- |
| Lime | Stone 0.09 | Stone 0.09（`LIME_STONE_PER_LOT`）・Wood 0.0084 pile（`LIME_WOOD_PER_LOT`、約54 kg）、副産物の灰（Ash） | 窯の燃料が無かった（§2.2）。Brick と同じ形（`WOOD_RECIPE_CONTRACTS`）にした。値0.15は変えない |
| Ropes の葦のレシピ | Reeds 1（25 kg）・Tar 0.6 | Reeds 14.9（`ROPE_REEDS_PER_COIL`、372 kg）・Tar 0.6 | 450 kg の綱を25 kg の葦から作っていた。Reeds が0.05になって葦の綱（3.05）が麻の綱（3.8）より安くなり、町が綱を葦で作る前の不具合（[town-demand-coverage.md](../plan/town-demand-coverage.md) §7）に戻っていた |
| Paper の葦のレシピ | Reeds 1 | Reeds 18.6（465 kg、麻のレシピと同じ重さ） | 同じ理由。葦の紙（0.05）が麻の紙（1）の1/20になっていた |

- 値は変えていない。設定（`MarketSettings`）も変えていない。
- 保存した地図は変わらない（レシピと値は地図を作る時に決まる。`migrateWoodPhysicalRecipes` は Lime を扱わない）。a99e326aa の値も同じで、新しい地図だけに効く。
- golden（browser・node）を更新した。a99e326aa では更新されていなかった。

## 2. 史料

### 2.1 比べ方

[prices-1300-20261119.md](prices-1300-20261119.md) と同じく、小麦 0.265 d/kg（Clark、1300〜09年）と Grain 1 SP/465 kg から **1 SP ≒ 123 d** として、史料の値段を1単位あたりの SP に直した。比 = ゲームの値 ÷ 史料の SP。3倍を超えるか1/3を下回るものを外れとした。確かさの印は【直読】（本文を読んだ）、【二次】（他の著者の引用・検索の要約）、【推計】（ここで計算した）。

### 2.2 石灰の燃料

- 中世の上の開いた石灰窯の復元で、石灰1 kg に 15.21 MJ（熱効率19〜21%）。1841年の窯で11.67 MJ（25%）。Válek ほか（2015）を [ScienceDirect の Lime Production の項](https://www.sciencedirect.com/topics/engineering/lime-production) が引いたもの【二次】。焼く反応に要る熱は 3.18 GJ/t（[EuLA](https://www.eula.eu/wp-content/uploads/2019/02/A-Competitive-and-Efficient-Lime-Industry-Summary_0.pdf)）【二次】。
- 木の正味の熱 14 MJ/kg（`WOOD_NET_MJ_PER_KG`）で直すと、石灰1 kg に木約1.1 kg、50 kg の袋に約54 kg（Wood 0.0084 pile、値0.008 SP）【推計】。「窯の木と石を1対1」という目安（同じ項）では袋に約90 kg になる。
- 1255年、王の石灰窯2つが樫500本を焼き尽くした。13世紀末からは石炭も使われた（Salzman, *English Industries of the Middle Ages*、[Gutenberg](https://www.gutenberg.org/cache/epub/48588/pg48588-images.html)）【二次】。今回は Brick と同じく Wood だけにした。

### 2.3 建材の値段

| 品 | 史料 | 出典・確かさ | 史料の SP／ゲームの1単位 | ゲームの値（前 → 後） | 比（後） |
| --- | --- | --- | ---: | --- | ---: |
| Lime（50 kg） | 1クォーター 6 d（Cardiff 1316）、8 d（Llantrisant 1316、運び込み）。1クォーター 3〜4 d（Aber 1303・1306） | [Cardiff Records, Ministers' Accounts 1316](https://www.british-history.ac.uk/cardiff-records/vol1/pp113-147)【直読】。Aber は [Llywelyn's Palace at Aber](https://www.academia.edu/9841761/Llywelyns_Palace_at_Aber_and_other_castles_and_llys)【二次】 | 0.005〜0.012（1クォーター約290 L・約260 kg とした） | 2 → 0.15 | **12〜32** |
| Stone（1 t） | 切り石を運び込んで1 t 6〜10 s（Rochester 1368）。石切場で1荷 12〜20 d（Eton、15世紀中ごろ） | [Rochester Castle の工事記録](https://static1.squarespace.com/static/65df7835178a9d2b20f8d501/t/6752cce4da60623b53032dbd/1733479655276/archaeologia_cantiana_002-11_fabric_roll_of_rochester_castle.pdf)【二次】。Knoop & Jones『The Mediaeval Mason』【二次】 | 切り石 0.6〜1.0、石切場の荒石 0.1〜0.16（1荷を約1 t とした） | 1（変えていない） | 切り石 1.0〜1.7、荒石 **6〜10** |
| Ceramics（465 kg）家庭の陶器 | 土の鍋1個 1 d（14世紀） | [Did Ordinary People Own Pottery?](https://www.academia.edu/8449181/Did_Ordinary_People_Own_Pottery_Some_Household_Belongings_of_the_Richest_and_Poorest_Echelons_of_Society)【二次】 | 2.5〜5.4（鍋1個0.7〜1.5 kg とした） | 4 → 1.5 | 0.28〜0.6 |
| Ceramics（465 kg）屋根瓦 | 1,000枚で平均3 s（13世紀）。Boxley 1253年は10 s まで | Historic England *Conservation Bulletin* 33【二次】、Salzman（Gutenberg）【二次】 | 0.12〜0.41（1枚約1.1 kg とした） | 4 → 1.5 | **3.7〜12** |
| Brick（465 kg） | 1,000個で5 s（Hull 1430年代） | [VCH East Riding vol. 1, Medieval Hull](https://www.british-history.ac.uk/vch/yorks/east/vol1/pp11-85)【二次】 | 約0.11（1個約2 kg とした。時代が130年遅い） | 2（変えていない） | **約18** |
| Reeds（25 kg） | 1300年ごろの葦の値段は見つからない。乾草は1 t 約5 s（Clark 1300〜09） | [prices-1300-20261119.md](prices-1300-20261119.md) | 乾草として約0.012 | 1 → 0.05 | 乾草の約4倍 |

- 石灰を Stone の値で見ると、ゲームは石灰1 t が Stone 1 t の3倍、史料は石灰1 t（約22〜30 d）が荒石1 t（約12〜20 d）の約1.5〜2.5倍で、Stone に対する比はほぼ合う。外れは Stone を含む嵩張る建材の値の水準から来る。
- Ceramics は家庭の陶器と屋根瓦を1つの品で表している。両者は重さあたりで20倍以上違う。1.5は瓦には3.7〜12倍高く、陶器には0.3〜0.6倍安い。前の4は陶器にほぼ合っていた。

### 2.4 建材以外の品

別の調べ（Rogers *A History of Agriculture and Prices* 第1巻の本文と10年平均の表を Internet Archive の2つの OCR で突き合わせたもの【直読】、Clark の Agprice、Salzman など）で、1300年ごろの値段と比べた。換算（1クォーター・1尾・1エルの重さなど）しだいで2〜5倍動く。

| 外れ | 品（比） |
| --- | --- |
| ゲームが高すぎる | Spinning Wheel 約150（史料は1457年の1台10 d）、Charcoal 49〜86（1クォーター5½〜6 d、1291〜1310年）、Vinegar 23〜46（1ガロン1 d 以下）、Egg 9〜13（120個 3½〜4½ d）、Stockfish 4〜13、Coal 4.5〜10、Tar 約5（樽買い）、Barrels 4〜5、Ink 4〜6（材料費だけ） |
| ゲームが安すぎる | Paper 0.06〜0.19（1355年。1300年は輸入品でもっと高い）、Hemp 0.16〜0.24（1 lb ½〜¾ d）、Copper・Tin 約0.2（1 lb 約2〜2½ d）、Leather 0.18〜0.33、Linen 0.16〜0.38（亜麻布として。粗い canvas ならほぼ合う） |
| 境目 | Glass、Flax、Furs、Peat、Marble、Books（1単位の冊数しだい） |
| ほぼ合う | Resin、Ropes、Honey、Beeswax、Tallow、Fish、Meat、Chicken、Flour、Bread、Oil、Spices、Silk、Lead、Iron、Horses、Raisins |
| 見つからない | Alum、Potash、Ash、Timber（1443年より前の値段が無い） |

- Charcoal は史料と比べなくても、材料の Wood（50 kg の木炭に Wood 0.0385 pile ≒ 0.04 SP）の約78倍で、内側でも合わない。

### 2.5 値と運賃の関係（Stone の値は産地の値段か、運んだ値段か）

城の石を現地で切り出して市場に出さない設計を考えるため、市場の値段に運賃が入っているかを読んだ。

- **値は運賃を含まない。** 原材料の値段は、どの市場でも「値 × 物価の水準 × (需要 + 5) ÷ (在庫 + 5)」で、値の0.25〜3倍に収まる（`marketPricing.ts` の `getRawGoodTargetPrice`）。産地の市場も、そうでない市場も同じ式である。
- **運賃は市場の間の取引の時だけ足される。** 隊商は「売る側の値段 + 運賃 + 税」より買う側の値段が高い時に運ぶ（`markets-generator.ts` の `landedCost`）。運賃は距離 × 1 km あたりの率（設定 `landFreightPercentPerKm`、新しい地図での既定 0.25%：主食1 wain の値の0.25%）× 品の荷の枠で、川は0.2倍、海は0.05倍（`tradeOpportunityEstimator.ts` の `getTransportCost`）。
- したがって、値は**産地の近くの値段**を表す。運んだ先の高い値段は、値の上に運賃が足されて出る。前のメッセージで「市場の Stone は運んだ石なので値1は運び込んだ切り石に合う」と述べたのは誤りで、この作りでは値を産地の値段と比べる必要がある。

| 品 | 値 | 道の運賃（SP/t・km） | 値が運賃で倍になる距離 |
| --- | ---: | ---: | ---: |
| Grain | 1（465 kg） | 0.0054 | 400 km |
| Stone | 1（1 t） | 0.0053 | 188 km |
| Wood | 1（6.5 t） | 0.0074 | 21 km |
| Brick | 2（465 kg） | 0.0061 | 711 km |
| Lime | 0.15（50 kg） | **0.0375** | 80 km |
| Reeds | 0.05（25 kg） | **0.0875** | 23 km |

- 道の運賃は Stone 1 t・1マイルで約1.06 d。Salzman の約2 d/t・マイル（1514年、[great English churches の引用](https://greatenglishchurches.co.uk/html/the_cost_of_it_all.html)【二次】）と同じ桁である。
- 史料の産地の値段（運賃を除く）: Rochester 1368年の切り石は1 t 6〜10 s で、運賃は別に水運1 t 14 d〜2 s（§2.3 の出典）。1360年代は黒死病の後で物価が高く、1300年ならこれより安い。石切場の荒石は1荷12〜20 d（Eton、15世紀）。Stone の値1（約10 s/t）は、切り石の産地の値段の1〜2倍、荒石の6〜10倍になる。
- 荒石が産地で0.1〜0.16 SP なら、今の運賃で値が倍になるのは20〜30 km である。「石の値段は十数マイルの運搬で倍になる」（同じ引用）とおおむね合う。値1では188 km 運んでも倍にならず、重い石が遠くまで安く運ばれる。
- 計測（後のコード、36か月目）: Stone の値段は市場ごとに0.25〜2.5で、値の0.25倍の下限に掛かる市場が0〜3。3年目に市場の間で運ばれた量は14〜177単位で、町の工房が買った量（226〜572）の数分の1。石はほとんど産地の市場で使われている。
- **重さで運賃を出していない品:** Lime・Reeds・Brick・Clay・Ceramics は、重さから荷の枠を出す品の一覧（`goodCargoMeasure.ts` の `MEASURED_SLOT_GOODS`）に無く、点数（`trade.weight + trade.bulk`）で運賃が決まる。Lime は1 t あたり Stone の約7倍の運賃になる。値を直す時は、この一覧に入れて重さで数えるのがよい（[goods-physical-units.md](../plan/goods-physical-units.md) §19〜§20 と同じ進め方）。

## 3. 走らせ方

- 観測: [probe.mts](lime-fuel-prices-1300-20261220/probe.mts)。品ごとに、市場ごとの在庫と値段、市場の在庫に入った量（`getOrCreateMarketGoodProductionTotals`）、工房の作る・売る（`setCraftMoneyObserver`：量・材料費・賃金・売上）、市場のお金（`setMarketGoodMoneyObserver`、道ごと）、市場の帳簿（`addMoneyLedger`）。
- 集計: [summary.mjs](lime-fuel-prices-1300-20261220/summary.mjs)。3年目（25〜36か月）。
- 条件: 隊商の襲撃なし（`fmg-caravan-raids` = off）、平和（`applyConflictAutonomyFromEnv`）、平年の天気（`harvestVariability: 0`）。36か月。
- 前: コミット 104d55fe6（a99e326aa の前）、地図 `docs/analytics/raw/measurement-maps-20261220/`（a6a8458f2 で作成）。
- 後: a99e326aa（実際は 9771838ac、経済のコードは同じ）＋今回の修正（§1.2）、地図を作り直した `docs/analytics/raw/measurement-maps-20261220-lime/`。
- a99e326aa だけ（今回の修正なし）は走らせていない。後の差は a99e326aa と今回の修正を合わせたもの。

### 3.1 地図

作り方は [economy-calibration-loop.md](../tools/economy-calibration-loop.md) §4.2 と同じ（`npm run fmg:small -- <out> --scope world --seed <s> --local-storage docs/analytics/barilla-20261108/storage-warm.json --wait-extensions`）。町の数は前の組と同じ（2101: 378、2103: 687、2104: 654、2113: 565）。

| 地図 | SHA-256（measurement-maps-20261220-lime） |
| --- | --- |
| world-2101.fmg | 88bb9d35a6e2e590cd774be140fa8251cad55203c2b58f123c04344eefdf464f |
| world-2103.fmg | 1094eff98426b165248317b9dc09c6e0a40ea497689c33f2453c8932d5c8b6b3 |
| world-2104.fmg | 13cef5ae4bb54320c7e184491f71da22bacaf7e0e19b0d65566ba3cb6eb79752 |
| world-2113.fmg | 9c5438cdbfed37dfd2ca9fe35d635a187e6b72dc56c8810cf52388a3aea4162b |

作り直しの差（地図を読んだ時の市場の在庫の合計、前 → 後）: Grain・Wood・Stone・Lime はほぼ同じ。Reeds 66〜103 → 0〜4、Ceramics 202〜289 → 136〜149、Clay 3〜30 → 81〜144。

## 4. 結果（3年目、地図ごと、前 → 後）

数える式: 作った量 = 工房の make の量。工房の損得 = 売上（通行税の後）＋委託の支払い − 材料費 − 賃金 − 器の手入れ。値段 = 36か月目の市場の値段の中央値（括弧は値との比）。

### 4.1 値を変えた品

| 品 | 地図 | 作った量 | 工房の損得 | 1ロットの材料費 | 値段（÷値） |
| --- | --- | --- | --- | --- | --- |
| Lime | 2101 | 37 → 31 | 42 → 2 | 0.525 → 0.046 | 2.41 (1.21) → 0.200 (1.33) |
| | 2103 | 102 → 77 | 16 → −1 | 0.322 → 0.040 | 1.68 (0.84) → 0.114 (0.76) |
| | 2104 | 48 → 32 | 35 → 1 | 0.456 → 0.044 | 1.43 (0.71) → 0.114 (0.76) |
| | 2113 | 147 → 147 | −9 → −3 | 0.355 → 0.043 | 1.72 (0.86) → 0.120 (0.80) |
| Slaked Lime | 2101〜2113 | 24〜38 → 21〜40 | 10〜17 → 0〜3 | 1.3〜1.8 → 0.10〜0.14 | 値の0.93〜1.28 → 1.08〜1.40 |
| Ceramics | 2101 | 537 → 966 | 1,501 → 840 | 0.73 → 0.80 | 1.15 (0.29) → 0.89 (0.59) |
| | 2103 | 804 → 1,047 | 1,612 → 691 | 0.82 → 0.75 | 1.88 (0.47) → 1.15 (0.77) |
| | 2104 | 357 → 1,012 | 357 → 441 | 0.69 → 0.73 | 1.14 (0.28) → 0.94 (0.63) |
| | 2113 | 570 → 1,084 | 1,355 → 764 | 0.96 → 0.83 | 1.49 (0.37) → 1.33 (0.89) |
| Reeds | 2101〜2113 | （採集） | — | — | 値の0.65〜0.78 → 0.74〜0.93 |

- Lime の材料費は Stone 0.09 t（値段0.6〜1.4）と Wood（約0.006）で、1袋0.04〜0.05。値段は0.11〜0.20 で、材料費の約2.5〜4倍が残る。それでも工房の損得は3年で −3〜2 SP。石灰の工房の賃金は0（`laborPointsPerLotAtDefaultRate` が1袋0.1人日で小さい）。作る量は 2113 で変わらず、ほかの3枚で2〜3割減った。
- Ceramics は、前のコードでも値段が1.1〜1.9（値4の0.28〜0.47）で、値1.5に近かった。後は作る量が1.3〜2.8倍になった。町の買う量（`market.burgPurchase` の量）は 954〜2,139 → 3,765〜4,211 に増え、払った額は 2104 を除いて減った（1単位あたり約3.5 → 約1.2 SP）。
- Reeds は、町の工房が買う量（`market.burgPurchase`）が 4〜39 → 112〜329 束に増えた。葦の綱・紙が、麻と同じ繊維の重さ（14.9・18.6束）を買うようになったため。

### 4.2 値を変えた品を材料にする品

| 品 | 作った量（4枚） | 工房の損得 | 値段（÷値） | 読み |
| --- | --- | --- | --- | --- |
| Roman Concrete | 2103: 82 → 62、2113: 124 → 117（2101・2104 は0） | 160 → 55、493 → 423 | 0.93〜1.00 → 0.94〜0.95 | 材料費は Volcanic Ash が大半で、1ロット 1.86〜2.20 → 1.80〜2.08 とほとんど変わらない |
| Saltpeter | 0（4枚とも） | — | 値の1.01〜1.10 → 0.94〜1.15 | 硝石床（`saltpeterProduction`）がまだ無く、石灰は使われていない |
| Slaked Lime を使う品（Bleaching Powder・Caustic Soda） | — | — | — | 化学工業の技術の品で、36か月では作られない |
| Ropes | 7 → 10、46 → 40、36 → 36、46 → 45 | −5 → 9、67 → 40、85 → 90、23 → 34 | 0.78〜0.88 → 0.82〜0.88 | 麻の買いは変わらない（2,327〜3,056 単位）。葦の綱が一部に入った |
| Paper | 0.2〜7 → 0.1〜8.5 | ±6 | 0.38〜0.41 → 0.40〜0.42 | 作る量がもともと小さい |
| Perfume | 28〜72 → 27〜79 | 200〜1,108 → 157〜880 | 1.01〜1.38 → 1.02〜1.43 | 揺れの範囲 |
| Wine・Beer・Mead・Liquor（器に Ceramics） | Beer 100k〜137k → 99k〜136k | Beer は ±7% | ±0.1 | 器の値が下がっても、Barrels（0.1）が最も安いままで、変化は揺れの範囲。Wine は 2101 で 0 → 487、2113 で 2,908 → 2,163 と揺れが大きい |
| Brick・Glass・Barrels | ±10% | ±15% | ±0.1 | 揺れの範囲。Barrels の値段は 2101・2104 で 0.04〜0.06 → 0.08 |

- Stone を町の工房が買う量は 273〜645 → 226〜573（7〜15%減）。石灰の石が1袋1 t → 0.09 t になったため。Wood の買いは ±10%。

## 5. 確かめていないこと

- **Ceramics を買う量が増えた理由:** 値段が下がって買う量が増え、払う額が保たれたので、町の陶器の需要が額で決まっているように見える。需要の式は読んでいない。
- **石灰の工房の損得が0近くになった理由:** 値段は材料費の2.5〜4倍あるのに、3年の損得が −3〜2 SP。売上の数え方（通行税・組合の取り分）の分けを見ていない。
- **a99e326aa だけの効き:** 今回の修正と分けて走らせていない。Ropes・Paper の葦の量は、修正しなければ葦の綱がもっと増えたはず（前の不具合の記録 [town-demand-coverage.md](../plan/town-demand-coverage.md) §7 による）。
- **史料の換算:** 石灰1クォーターの重さ（約260 kg とした）、瓦・煉瓦・鍋1個の重さ、「1荷」の重さはモデルの値。Reeds の1300年の値段は見つけていない。煉瓦は1430年代の値段。

## 6. 全量の出力

`docs/analytics/raw/lime-fuel-prices-1300-20261220/`（Git 管理外）。

| ファイル | SHA-256 |
| --- | --- |
| before-2101.jsonl | 7ba164af723ccdadd84304039e336160463334287da0a5bbdc079693e2ae5a08 |
| before-2103.jsonl | 2ef000da12ddd9d8ab566d6fd9603d77cfd93a5a5447cbdaa33d85274441dbd0 |
| before-2104.jsonl | 5a8c2f06e0094fd7d70f88533c65c42f8352d5f76f7b0572b441056bb4e2644b |
| before-2113.jsonl | 81ca015038c9b75cc82560122623634183f8456ba4f44780188d21a1ca8e35b5 |
| after-2101.jsonl | 955e24775795c95e30bdcd21df81a1cb8ff985ec2c94e34b7bc29a26bcf34a5a |
| after-2103.jsonl | 6333f8ef9b619f4970e4fb379f35f916d090aefe69cde3ead993a0ab91d3b1d2 |
| after-2104.jsonl | ccb83ca2ae90a8b4eb0343127bb765096a2abb453a242b31eef2431fc38fe39b |
| after-2113.jsonl | 72215ed214c5c7b759c709ab005f1fe0a2fa8a3fc65e7326ff204747f4e56760 |
