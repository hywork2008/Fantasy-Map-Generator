# 町の区分購入と工房の需要を校正済みの被覆にそろえる

日付: 2026-12-06
関連: [craft-demand-calibration.md](craft-demand-calibration.md)（§5 の品ごとの行、PR 2）、[shipyard-hull-material-orders.md](shipyard-hull-material-orders.md)（H0〜H3）、計測の記録 [town-demand-coverage-20261206.md](../analytics/town-demand-coverage-20261206.md)

## 1. 問題

大航海時代（`historicalPeriod: "ageOfExploration"`）に始めた golden の地図では、造船所が始めから帆（`Sails`）を待ち続けていた（[shipyard-hull-orders-20261206.md](../analytics/shipyard-hull-orders-20261206.md) の H0〜H3、国の造船所の待ち `missingMaterialDays` の `state:Sails` 90日）。造船所が動き出した時からある不足である。

決済報告（`--settlement-reports`）で帆の流れを追うと、次の通りだった。

- 生成の時に造船所のある市場3へ置いた帆 1.92（`shipbuildingInitialStock.ts`）を、最初の月に町の区分購入（段 `production:fillDemand`、経路 `burg.purchase`）が 2.06 買った。
- 帆の材料の布（`Cloth`）と亜麻布（`Linen`）は始めほぼ0で、ほかの市場の帆は約0.3しかない。

町の区分購入が帆を買うのは、品の目録の `demandCoverage: { military: 1 }` を読むためである。[craft-demand-calibration.md](craft-demand-calibration.md) は「Sails の `military: 1` は 0 にし、造船注文を正本にする」と決め（§5 Textiles）、Arms・Harnesses の military、Tools・Boots の utilities も台帳を正本として0にした（§5 Leather・Metallurgy）。PR 2 はこれを市場の値段の需要（`collectConsumerDemand`、`consumerCoverageForCategory`）にだけ入れ、町の区分購入と工房の需要の効果（`ProductionGenerator.buildDemandCoverageByGood`）は目録の被覆のまま残っていた。

## 2. 校正で被覆の変わる品

校正の行（`GOOD_DEMAND_CALIBRATION`）の `residualWeight` が0の品は区分から外れる。golden の地図で被覆が変わるのは14品である。

| 品 | 区分 | 目録 → 校正 | 正本の台帳 |
| --- | --- | ---: | --- |
| Sails | military | 1 → 0 | 造船の注文（`strategicOrder`） |
| Arms | military | 1 → 0 | 軍の台帳 |
| Harnesses | military | 1 → 0 | 軍の台帳 |
| Arrows | military | 0.5 → 0 | 軍の台帳 |
| Boots | utilities | 1 → 0 | 家計の下限（`householdPurchase`）。今は区分でも買い二重 |
| Leather Goods | utilities | 1 → 0 | 家計の下限（`householdPurchase`） |
| Tools | utilities | 1 → 0 | 1人あたりの更新 |
| Ropes | utilities | 1 → 0 | 1人あたり・造船の注文 |
| Barrels | utilities | 1 → 0 | 材料（ワインなど） |
| Ceramics | utilities | 1 → 0 | 1人あたり |
| Linen | utilities | 0.2 → 0 | 材料 |
| Roman Concrete | construction | 1 → 0 | 建設 |
| Liquor | luxury | 1 → 0 | 贅沢品の段 |
| Scarlet Cloth | luxury | 1 → 0 | 贅沢品の段 |

## 3. 変更

`src/extensions/economy/generators/production-generator.ts` に3つ入れる。

1. **被覆**: `buildDemandCoverageByGood` を `consumerCoverageForCategory(good, category, applyCalibration)` で作る。市場の値段の需要と同じ被覆である。校正を切る（`applyCalibration` が false）と目録の被覆のまま。
2. **区分の目標量**: 1だけでは、外れた品の分の目標量（`getDemandTargets`）が区分に残り、残った少ない品にかかる（§4）。区分ごとに「校正の被覆の合計 ÷ 目録の被覆の合計」（`buildDemandTargetScale`、1を上限）を目標量にかける。町の区分購入と工房の需要の効果（`getDemandFocus`）の両方。
3. **1人あたりの品の上限**: 校正の行が `householdPerCapita` を持つ品（Tar など）は、区分購入で町が1か月に買う量を、校正の月の量（`getCalibratedMonthlyLots`）までにする。

市場の値段の需要（`collectConsumerDemand`）は変えない。外れた品の分を残った品で分け合う作りだが、校正の行（rows.py の比べ）はこの値段で合わせてあるため、変えると校正を全てやり直す計測が要る。

### 範囲外

目録の `good.demandCoverage` を直に読む次の所は変えない。

- `marketFlowBudget.ts`（市場の流れの予算）
- `marketFlowDiagnostics.ts`
- `priceElasticity.ts`
- `tradeOpportunityEstimator.ts`（交易の見込み）
- `luxuryTiers.ts`
- `goods-editor.ts`（編集画面の表示）

## 4. 副作用: 区分に残った品が買い尽くされる

変更1だけを入れた golden の12か月では、町が区分購入で Tar を 1.1 → 22.5、Wood を 2.2 → 43 買い、Tar の在庫が0になった。

- military 区分の候補は、Sails・Arms・Harnesses・Arrows が外れて、ほぼ Tar（目録 `military: 0.1`）だけになる。
- utilities 区分も Ropes・Barrels・Tools・Ceramics・Boots が外れて、Tar（`utilities: 0.4`）と Wood が安い順の先に来る。

造船所の2年の監査では、国の造船所の待ちが183日から1644日（全て Tar）になり、建造の進み（`progressAtEnd`）は3.5から0.5に下がった。

変更2で区分の目標量を縮めても Tar の購入は変わらなかった。utilities の不足が Tar の供給（月約4樽）よりずっと大きく、作った分を全て買う。そこで変更3を足したが、効果は小さかった（Tar 17.6）。校正の Tar の家計の量（1人年0.5 kg、144 kg の樽で1人年0.0035樽）は地図全体で年数百樽になり、golden の地図の生産（年7〜20樽）では上限に届く前に在庫が尽きる。

変更1〜3を入れた2年の監査では、次の通りになった。

- 帆の不足は無くなった。市場3の帆は1.3〜1.9を保つ。
- 国の造船所は進み3（H3 は 3.5）、待ちは122日（H3 は 61日）。待ちの理由は全て Tar。

Tar の供給が校正の家計の量に比べて少ないことは、この変更の前から H3 の Tar の待ち183日として出ていた。§7 の未確定事項とする。

## 5. 計測

[craft-demand-calibration.md](craft-demand-calibration.md) の校正の比べ方で、次の条件で変更の前（b02a40003）と後を比べる。

- 地図: world-2101〜2104（`docs/analytics/raw/normal-weather-20261128/maps/`）
- 期間: 36か月
- 設定: `FMG_SETTINGS='{"harvestVariability":0}' FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off`

見るもの:

- rows.py の行の比べ（校正の行が崩れないか）
- §2 の14品と Tar・Wood の生産・町の区分購入・在庫
- golden の造船所の監査（`scripts/auditShipyardHullOrders.mts`、730日）

## 6. 結果

詳しくは計測の記録 [town-demand-coverage-20261206.md](../analytics/town-demand-coverage-20261206.md) にある。

- **校正の行**: GDP、お金、主食と家畜の値段は変わらない。Fodder は4枚とも下がった（0.53→0.43 など）。Wine・Boots・Wool Garments は地図によって上下した（±0.1〜0.2）。
- **Sails**: 町の購入は0になり、作る量は造船所が使う量に近づいた（3年目、2102〜2104 で約1/6〜1/9）。造船所が使う量はほぼ変わらない。
- **Tar**: 町の購入は1.5〜2.5倍になり、値段は値打ちの約0.9〜1.06倍まで上がった（§7 の1）。
- **Arms・Harnesses**: 町の購入は0になり、値段は値打ちの0.5〜0.7倍に下がった。
- **golden の造船所**: 帆の不足は無くなり、止まる理由は Tar だけになった（§4）。

## 7. 未確定事項

1. **Tar の供給**: 校正の家計の量に対して作る量が少なく、家計と造船所が同じ在庫を取り合う。窯の木炭と `Resin` の課題（[20261201-balance.md](economy/20261201-balance.md)）とあわせて、作り手の数か、家計の量（0.5 kg は仮の値）を見直す。
   - **0.5 kg の出どころ**: caa09a5cc（[urban-craft-staffing.md](urban-craft-staffing.md) §10.2、[medieval-urban-calibration-targets.md](medieval-urban-calibration-targets.md) の表）で入った。労働量を実際の値にした時にタールが月8から約5,500ロット作られたので、それを止める上限として置いた仮の値で、史料は無い。
   - **史料（2026-12-06 調べ）**:
     - 18世紀の初めのイングランドのピッチとタールの輸入は、年約3万樽だった（Kirby 1974, *Scandinavian Economic History Review* 22(2)）。スペイン継承戦争の間、海軍の需要は年1.2万〜1.4万樽で、輸入の1/4〜1/3にあたる。商船と漁船も多く使った。
     - 1樽を約130 kg、人口を約530万人とすると、輸入の全てで1人年約0.7 kg、海軍だけで約0.3 kgになる。0.5 kg は、この「船の用途が大半の全量を人口で割った値」と同じ大きさである。
     - 船の外の用途は少ない。建物では、中世は普通の建物に使ったかどうか分からず、近世も記録はまばらである（Historic England, *The architectural use of wood and coal tar in England*）。羊の疥癬の塗り薬では、1318年の Winchester の司教領の買い物がタール4ガロンだった（[tallow-supply-and-farm-uses.md](tallow-supply-and-farm-uses.md)）。北欧の農家は、舟・屋根・桶に塗るタールを自分で作った。
     - 1300年頃の量は見つからない。スウェーデンの輸出は1615年でも年1.3万樽で、18世紀のイングランドの輸入より少ない。
   - **ゲームの中の用途**: 造船（`shipbuilding`）、川船の注文（`river-barge` の `optionalMaterialNames`）、町の家計（この行）の3つ。綱（`Ropes`）のレシピに Tar は無い。
   - **決めたこと（2026-12-06）**: 綱のレシピにタールを足し、Tar の家計の行は外す。
     - 綱: 450 kg の1巻を、麻360 kg（`Hemp` 0.8）とタール90 kg（`Tar` 0.6、糸の重さの約1/4、1902年版 Britannica "Rope"）にした（`ROPE_HEMP_PER_COIL`・`ROPE_TAR_PER_COIL`）。
     - 葦の綱（`Reeds` 1）にも同じタールを足した。足さないと葦の綱の方が安く、golden の町は綱を全て葦で作り、タールを使わなかった。
     - 綱の値打ちは 3 から 6 にした（`TARRED_ROPE_VALUE`。材料 0.8 + 3 と、今までの紡ぐ手間の分 2）。保存した地図は `migrateTarredRopes` で、手を入れていないレシピと値打ち3だけを変える。
     - Tar の校正の行は `residualWeight` を 0 にし、由来を `recipeDerived`・`strategicOrder` に改めた。1人あたりの量は、綱の下限（1人年0.002巻）のタールの 0.002 × 0.6 樽にした。
   - **入れた後の golden（12か月）**: 町の Tar の区分購入は0になった。ところが綱は 149 → 12 巻に減った。Tar がほとんど作られないためである。
     - Tar は町の職人の枠（`OCCUPATIONAL_CALIBRATION`）を持たないので、町の自分の分を先に作る段（local stage）に入らず、利益の順位（`ranking`）でほかの品に負け続ける。工房の計画の診断では、4か月の間 Tar の出来高は0だった。
     - 前に Tar が作られていたのは、家計の区分の需要が工房の需要の効果（`getDemandEffect`）で順位を押し上げていたためである。
     - Tar の作り手をどう置くか（町の職人の枠か、森の窯の農村の仕事か）が次に決めることである。
2. **大航海時代の始めの帆**: 区分購入に食われなくなっても、材料の布と亜麻布は始めほぼ0のまま。帆が足りるかは、造船所の先の期間の注文（H2）が帆の作り手を動かすかで決まる。足りなければ、始めの帆と材料と帆を縫う人をそろえる設計を別に立てる。
3. **1人あたりの品の家計の行き先**: Ceramics・Tools・Ropes は `householdPerCapita` だが `householdPurchase` を持たず、区分から外れると家計が買う道が無い。golden の地図でも区分ではほぼ買われていなかった。 → Ceramics は2026-12-29に `householdPurchase` を付けた（[ceramics-buyers-20261229.md](../analytics/ceramics-buyers-20261229.md)）。
4. **市場の値段の需要**: 外れた品の分を残った品で分け合う作りのまま（§3）。変えるなら校正の行をやり直す。
