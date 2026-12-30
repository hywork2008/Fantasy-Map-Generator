# MV モデル使用頻度ランキング（CE meshless 3D）

生成: 2026-12-30T03:34:06.881Z ・ コマンド: `npm run mv:rank -- --top 150`（スクリプト: scripts/ce-mv-model-ranking.ts）

- 都市: 30/30 件成功（時代ごと 5 件、seed 接頭辞 `mvrank`、settlement group: なし（町エンジン）、品質 `high`）
- 時代別成功数: classicalAntiquity 5, lateAntiquity 5, earlyMedieval 5, highMedieval 5, lateMedieval 5, ageOfExploration 5
- 数え方: meshless の 3D 表示（`createVectorScene`）を全 LOD 最大詳細で組み、採用された MV バリアント（`userData.modelVariants`）のインスタンスを数える。同じ位置の近景・遠景 LOD は 1 回。城壁・橋・船・修道院などの結合モデルは 1 都市 1 回。
- 住宅: 区画 20890 件のうち MV の詳細住宅（regional house）で描かれたのは 20889 件（100.0%）。残りは MV モデルの無い量塊（massing）。

## 建物・構造物・小物（樹木を除く）

合計 30538 インスタンス。「累積」は上位からの累積シェア。🧱 は城壁系（別スレッドで Blender 化中）。「形」は CE が焼いた別形状のプロトタイプ数で、数に近いほど区画に合わせて形が変わる（📐 = 可変形状: 固定メッシュの差し替えでは済まず、Blender ではキット部品や寸法パラメータ化が要る）。

| 順位 | MV ファミリー | 数 | シェア | 累積 | 出現都市 | 形 | 時代別の数 | 採用バリアント (level/author) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `house.polygon` | 12756 | 41.8% | 41.8% | 30/30 | 📐 12756 | classicalAntiquity 1513, lateAntiquity 842, earlyMedieval 2947, highMedieval 2377, lateMedieval 3491, ageOfExploration 1586 | high/Claude Opus 5.5 |
| 2 | `house.regional` | 8133 | 26.6% | 68.4% | 16/30 | 📐 8131 | classicalAntiquity 2537, lateAntiquity 2251, highMedieval 195, ageOfExploration 3150 | high/Claude Opus 5.5 |
| 3 | `medieval.plain-stone-grave-marker` | 3191 | 10.4% | 78.9% | 30/30 | 1 | classicalAntiquity 523, lateAntiquity 604, earlyMedieval 392, highMedieval 500, lateMedieval 556, ageOfExploration 616 | default/Claude Opus 5.5 |
| 4 | `medieval.trade-workhome.workhome-standard.tailoring` | 1112 | 3.6% | 82.5% | 27/30 | 📐 453 | classicalAntiquity 198, lateAntiquity 199, earlyMedieval 121, highMedieval 117, lateMedieval 230, ageOfExploration 247 | high/Claude Opus 5.5 |
| 5 | `cemetery.high_stone_wall` | 1000 | 3.3% | 85.8% | 30/30 | 1 | classicalAntiquity 166, lateAntiquity 173, earlyMedieval 153, highMedieval 163, lateMedieval 166, ageOfExploration 179 | default/Claude Opus 5.5 |
| 6 | `medieval.trade-workhome.workhome-standard.shoemaking` | 608 | 2.0% | 87.8% | 28/30 | 📐 293 | classicalAntiquity 98, lateAntiquity 107, earlyMedieval 84, highMedieval 72, lateMedieval 123, ageOfExploration 124 | high/Claude Opus 5.5 |
| 7 | `medieval.trade-workhome.workhome-wide.weaving` | 404 | 1.3% | 89.1% | 29/30 | 📐 190 | classicalAntiquity 65, lateAntiquity 69, earlyMedieval 57, highMedieval 51, lateMedieval 80, ageOfExploration 82 | high/Claude Opus 5.5 |
| 8 | `medieval.trade-workhome.workhome-standard.furriery` | 280 | 0.9% | 90.0% | 30/30 | 📐 156 | classicalAntiquity 48, lateAntiquity 47, earlyMedieval 38, highMedieval 35, lateMedieval 55, ageOfExploration 57 | high/Claude Opus 5.5 |
| 9 | `medieval.trade-workhome.workhome-standard.leatherGoods` | 275 | 0.9% | 90.9% | 28/30 | 📐 153 | classicalAntiquity 45, lateAntiquity 47, earlyMedieval 38, highMedieval 33, lateMedieval 55, ageOfExploration 57 | high/Claude Opus 5.5 |
| 10 | `well.medieval` | 247 | 0.8% | 91.7% | 29/30 | 1 | classicalAntiquity 29, lateAntiquity 33, earlyMedieval 39, highMedieval 37, lateMedieval 50, ageOfExploration 59 | default/Claude Opus 5.5 |
| 11 | `medieval.ale-brewhouse` | 213 | 0.7% | 92.4% | 30/30 | 1 | classicalAntiquity 37, lateAntiquity 35, earlyMedieval 30, highMedieval 28, lateMedieval 41, ageOfExploration 42 | low/Claude Opus 5.5 |
| 12 | `medieval.trade-workshop.dedicated-bakehouse` | 195 | 0.6% | 93.0% | 22/30 | 1 | classicalAntiquity 40, lateAntiquity 14, earlyMedieval 34, highMedieval 22, lateMedieval 35, ageOfExploration 50 | high/Claude Opus 5.5 |
| 13 | `medieval.trade-workshop.dedicated-wet-tannery` | 173 | 0.6% | 93.6% | 18/30 | 2 | classicalAntiquity 29, lateAntiquity 41, earlyMedieval 14, highMedieval 25, lateMedieval 44, ageOfExploration 20 | high/Claude Opus 5.5 |
| 14 | `medieval.trade-workshop.dedicated-metalwares` | 121 | 0.4% | 94.0% | 22/30 | 1 | classicalAntiquity 25, lateAntiquity 9, earlyMedieval 21, highMedieval 14, lateMedieval 22, ageOfExploration 30 | high/Claude Opus 5.5 |
| 15 | `medieval.trade-workshop.dedicated-smithy` | 112 | 0.4% | 94.4% | 29/30 | 1 | classicalAntiquity 20, lateAntiquity 19, earlyMedieval 15, highMedieval 13, lateMedieval 21, ageOfExploration 24 | high/Claude Opus 5.5 |
| 16 | `medieval.trade-workhome.workhome-wide.joinery` | 111 | 0.4% | 94.7% | 29/30 | 📐 53 | classicalAntiquity 19, lateAntiquity 19, earlyMedieval 15, highMedieval 13, lateMedieval 21, ageOfExploration 24 | high/Claude Opus 5.5 |
| 17 | `medieval.trade-workhome.workhome-wide.saddlery` | 110 | 0.4% | 95.1% | 28/30 | 📐 63 | classicalAntiquity 18, lateAntiquity 19, earlyMedieval 15, highMedieval 13, lateMedieval 21, ageOfExploration 24 | high/Claude Opus 5.5 |
| 18 | `medieval.trade-workshop.dedicated-cooperage` | 96 | 0.3% | 95.4% | 27/30 | 1 | classicalAntiquity 17, lateAntiquity 16, earlyMedieval 10, highMedieval 12, lateMedieval 18, ageOfExploration 23 | high/Claude Opus 5.5 |
| 19 | `medieval.trade-workshop.dedicated-fishmongery` | 72 | 0.2% | 95.6% | 22/30 | 1 | classicalAntiquity 16, lateAntiquity 7, earlyMedieval 10, highMedieval 7, lateMedieval 13, ageOfExploration 19 | high/Claude Opus 5.5 |
| 20 | `medieval.trade-workshop.dedicated-lime-tile-yard` | 71 | 0.2% | 95.9% | 29/30 | 1 | classicalAntiquity 13, lateAntiquity 12, earlyMedieval 9, highMedieval 9, lateMedieval 14, ageOfExploration 14 | high/Claude Opus 5.5 |
| 21 | `medieval.trade-workshop.dedicated-horse-mill` | 65 | 0.2% | 96.1% | 27/30 | 1 | classicalAntiquity 10, lateAntiquity 11, earlyMedieval 9, highMedieval 8, lateMedieval 13, ageOfExploration 14 | high/Claude Opus 5.5 |
| 22 | `medieval.trade-workshop.dedicated-chandlery` | 58 | 0.2% | 96.3% | 24/30 | 1 | classicalAntiquity 13, lateAntiquity 6, earlyMedieval 9, highMedieval 7, lateMedieval 10, ageOfExploration 13 | high/Claude Opus 5.5 |
| 23 | `medieval.trade-workhome.shop-house.baking` | 55 | 0.2% | 96.5% | 7/30 | 📐 47 | lateAntiquity 29, highMedieval 11, lateMedieval 15 | high/Claude Opus 5.5 |
| 24 | `medieval.trade-workshop.rear-works.baking` | 55 | 0.2% | 96.6% | 7/30 | 📐 37 | lateAntiquity 29, highMedieval 11, lateMedieval 15 | high/Claude Opus 5.5 |
| 25 | `medieval.market-produce-stall` | 50 | 0.2% | 96.8% | 25/30 | 1 | classicalAntiquity 10, lateAntiquity 10, earlyMedieval 4, highMedieval 8, lateMedieval 10, ageOfExploration 8 | high/Claude Opus 5.5 |
| 26 | `medieval.market-bread-stall` | 44 | 0.1% | 97.0% | 25/30 | 1 | classicalAntiquity 8, lateAntiquity 9, earlyMedieval 4, highMedieval 6, lateMedieval 9, ageOfExploration 8 | high/Claude Opus 5.5 |
| 27 | `medieval.trade-workhome.shop-house.butchery` | 44 | 0.1% | 97.1% | 7/30 | 📐 40 | lateAntiquity 23, highMedieval 9, lateMedieval 12 | high/Claude Opus 5.5 |
| 28 | `medieval.trade-workshop.rear-works.butchery` | 44 | 0.1% | 97.2% | 7/30 | 📐 30 | lateAntiquity 23, highMedieval 9, lateMedieval 12 | high/Claude Opus 5.5 |
| 29 | `medieval.trade-workshop.dedicated-cutlery` | 39 | 0.1% | 97.4% | 20/30 | 1 | classicalAntiquity 9, lateAntiquity 3, earlyMedieval 6, highMedieval 4, lateMedieval 7, ageOfExploration 10 | high/Claude Opus 5.6 |
| 30 | `medieval.trade-workshop.dedicated-butchery` | 35 | 0.1% | 97.5% | 23/30 | 1 | classicalAntiquity 8, lateAntiquity 2, earlyMedieval 7, highMedieval 4, lateMedieval 6, ageOfExploration 8 | high/Claude Opus 5.6 |
| 31 | `medieval.trade-workhome.shop-house.metalwares` | 33 | 0.1% | 97.6% | 7/30 | 📐 28 | lateAntiquity 18, highMedieval 6, lateMedieval 9 | high/Claude Opus 5.5 |
| 32 | `medieval.trade-workshop.rear-works.metalwares` | 33 | 0.1% | 97.7% | 7/30 | 📐 19 | lateAntiquity 18, highMedieval 6, lateMedieval 9 | high/Claude Opus 5.5 |
| 33 | `medieval.trade-workshop.dedicated-ropewalk-180` | 32 | 0.1% | 97.8% | 23/30 | 1 | classicalAntiquity 7, lateAntiquity 7, earlyMedieval 3, highMedieval 3, lateMedieval 7, ageOfExploration 5 | high/Claude Opus 5.5 |
| 34 | `medieval.village-chapel` | 31 | 0.1% | 97.9% | 30/30 | 2 | classicalAntiquity 5, lateAntiquity 5, earlyMedieval 6, highMedieval 5, lateMedieval 5, ageOfExploration 5 | default/Claude Opus 5.5 30; high/Claude Opus 5.5 1 |
| 35 | `cemetery.mourning_cloister` | 30 | 0.1% | 98.0% | 30/30 | 1 | classicalAntiquity 5, lateAntiquity 5, earlyMedieval 5, highMedieval 5, lateMedieval 5, ageOfExploration 5 | default/Claude Opus 5.6 |
| 36 | `medieval.lych-gate` | 30 | 0.1% | 98.1% | 30/30 | 1 | classicalAntiquity 5, lateAntiquity 5, earlyMedieval 5, highMedieval 5, lateMedieval 5, ageOfExploration 5 | high/Claude Opus 5.6 |
| 37 | `medieval.churchyard-cross` | 30 | 0.1% | 98.2% | 30/30 | 1 | classicalAntiquity 5, lateAntiquity 5, earlyMedieval 5, highMedieval 5, lateMedieval 5, ageOfExploration 5 | high/Claude Opus 5.6 |
| 38 | `medieval.stone-cottage` | 28 | 0.1% | 98.3% | 28/30 | 1 | classicalAntiquity 5, lateAntiquity 5, earlyMedieval 4, highMedieval 5, lateMedieval 4, ageOfExploration 5 | default/Claude Opus 5.6 |
| 39 | `medieval.trade-workhome.workhome-wide.bowyery` | 28 | 0.1% | 98.4% | 23/30 | 📐 15 | classicalAntiquity 5, lateAntiquity 6, earlyMedieval 3, highMedieval 3, lateMedieval 5, ageOfExploration 6 | high/Claude Opus 5.5 |
| 40 | `medieval.trade-workhome.workhome-standard.goldsmithing` | 28 | 0.1% | 98.5% | 23/30 | 📐 15 | classicalAntiquity 5, lateAntiquity 6, earlyMedieval 3, highMedieval 3, lateMedieval 5, ageOfExploration 6 | high/Claude Opus 5.5 |
| 41 | `bridge.modular` | 26 | 0.1% | 98.6% | 15/30 | 1 | classicalAntiquity 1, lateAntiquity 2, highMedieval 5, lateMedieval 10, ageOfExploration 8 | high/Claude Opus 5.5 |
| 42 | `medieval.market-grain-table` | 25 | 0.1% | 98.6% | 25/30 | 1 | classicalAntiquity 5, lateAntiquity 5, earlyMedieval 2, highMedieval 4, lateMedieval 5, ageOfExploration 4 | high/Claude Opus 5.6 |
| 43 | 🧱 `town-wall-part.wall` | 24 | 0.1% | 98.7% | 24/30 | 1 | classicalAntiquity 4, lateAntiquity 5, earlyMedieval 4, highMedieval 4, lateMedieval 3, ageOfExploration 4 | default/Codex GPT-6.1 Sol |
| 44 | 🧱 `town-wall-part.gate` | 24 | 0.1% | 98.8% | 24/30 | 1 | classicalAntiquity 4, lateAntiquity 5, earlyMedieval 4, highMedieval 4, lateMedieval 3, ageOfExploration 4 | default/Codex GPT-6.1 Sol |
| 45 | `medieval.permanent-town-gallows` | 22 | 0.1% | 98.9% | 22/30 | 1 | classicalAntiquity 5, lateAntiquity 4, earlyMedieval 3, highMedieval 2, lateMedieval 4, ageOfExploration 4 | default/Claude Opus 5.5 |
| 46 | `object.waterMillLowBankDeepReverse` | 22 | 0.1% | 98.9% | 11/30 | 📐 22 | classicalAntiquity 1, lateAntiquity 2, earlyMedieval 2, highMedieval 5, lateMedieval 7, ageOfExploration 5 | default/Claude Opus 5.5 |
| 47 | `medieval.town-church-large` | 21 | 0.1% | 99.0% | 21/30 | 1 | classicalAntiquity 3, lateAntiquity 4, earlyMedieval 3, highMedieval 2, lateMedieval 4, ageOfExploration 5 | high/Claude Opus 5.6 |
| 48 | `medieval.market-fish-table` | 21 | 0.1% | 99.1% | 8/30 | 1 | classicalAntiquity 4, lateAntiquity 3, earlyMedieval 3, highMedieval 5, ageOfExploration 6 | high/Claude Opus 5.5 |
| 49 | `medieval.market-goods-booth` | 19 | 0.1% | 99.1% | 19/30 | 1 | classicalAntiquity 3, lateAntiquity 4, earlyMedieval 2, highMedieval 2, lateMedieval 4, ageOfExploration 4 | high/Claude Opus 5.6 |
| 50 | `medieval.trade-hall.guild-market-arcade.leather` | 19 | 0.1% | 99.2% | 19/30 | 1 | classicalAntiquity 2, lateAntiquity 3, earlyMedieval 3, highMedieval 2, lateMedieval 4, ageOfExploration 5 | high/Claude Opus 5.5 |
| 51 | `medieval.market-cross-canopied` | 18 | 0.1% | 99.3% | 18/30 | 1 | lateAntiquity 4, earlyMedieval 3, highMedieval 2, lateMedieval 4, ageOfExploration 5 | high/Claude Opus 5.6 |
| 52 | `object.waterMillLowBankDeepForward` | 18 | 0.1% | 99.3% | 8/30 | 📐 18 | classicalAntiquity 3, lateAntiquity 3, highMedieval 5, lateMedieval 6, ageOfExploration 1 | default/Claude Opus 5.5 |
| 53 | `medieval.trade-workhome.shop-house.fishmongery` | 17 | 0.1% | 99.4% | 7/30 | 📐 14 | lateAntiquity 8, highMedieval 5, lateMedieval 4 | high/Claude Opus 5.5 |
| 54 | `medieval.trade-workshop.rear-works.fishmongery` | 17 | 0.1% | 99.4% | 7/30 | 📐 13 | lateAntiquity 8, highMedieval 5, lateMedieval 4 | high/Claude Opus 5.5 |
| 55 | `object.postMill` | 14 | 0.0% | 99.5% | 11/30 | 📐 14 | highMedieval 6, lateMedieval 3, ageOfExploration 5 | default/Claude Opus 5.5 |
| 56 | `medieval.early-printing-workshop` | 14 | 0.0% | 99.5% | 5/30 | 1 | ageOfExploration 14 | low/Claude Opus 5.5 |
| 57 | `medieval.trade-workhome.shop-house.chandlery` | 12 | 0.0% | 99.6% | 6/30 | 📐 12 | lateAntiquity 6, highMedieval 2, lateMedieval 4 | high/Claude Opus 5.5 |
| 58 | `medieval.trade-workshop.rear-works.chandlery` | 12 | 0.0% | 99.6% | 6/30 | 📐 9 | lateAntiquity 6, highMedieval 2, lateMedieval 4 | high/Claude Opus 5.5 |
| 59 | `object.towerMill` | 10 | 0.0% | 99.6% | 7/30 | 📐 10 | lateMedieval 6, ageOfExploration 4 | default/Claude Opus 5.5 |
| 60 | `monastery.friary` | 9 | 0.0% | 99.7% | 9/30 | 1 | highMedieval 3, lateMedieval 3, ageOfExploration 3 | high/Claude Opus 5.5 |
| 61 | `medieval.town-church-parish` | 8 | 0.0% | 99.7% | 8/30 | 1 | classicalAntiquity 2, lateAntiquity 1, earlyMedieval 1, highMedieval 3, lateMedieval 1 | high/Claude Opus 5.5 |
| 62 | `medieval.trade-hall.guild-enclosed.leather` | 8 | 0.0% | 99.7% | 8/30 | 1 | classicalAntiquity 2, lateAntiquity 1, earlyMedieval 2, highMedieval 2, lateMedieval 1 | low/Claude Opus 5.5 |
| 63 | `medieval.market-fish-booth` | 8 | 0.0% | 99.7% | 8/30 | 1 | classicalAntiquity 2, lateAntiquity 1, earlyMedieval 1, highMedieval 2, ageOfExploration 2 | high/Claude Opus 5.5 |
| 64 | `monastery.abbey` | 8 | 0.0% | 99.8% | 8/30 | 1 | earlyMedieval 4, highMedieval 1, lateMedieval 2, ageOfExploration 1 | high/Claude Opus 5.5 |
| 65 | `medieval.trade-workhome.shop-house.cutlery` | 8 | 0.0% | 99.8% | 5/30 | 📐 7 | lateAntiquity 5, highMedieval 1, lateMedieval 2 | high/Claude Opus 5.5 |
| 66 | `medieval.trade-workshop.rear-works.cutlery` | 8 | 0.0% | 99.8% | 5/30 | 📐 7 | lateAntiquity 5, highMedieval 1, lateMedieval 2 | high/Claude Opus 5.5 |
| 67 | `ship.caravel` | 7 | 0.0% | 99.8% | 5/30 | 1 | classicalAntiquity 1, lateAntiquity 1, earlyMedieval 1, highMedieval 4 | default/Claude Opus 5.5 |
| 68 | `well.publicBasin` | 6 | 0.0% | 99.9% | 6/30 | 1 | classicalAntiquity 5, earlyMedieval 1 | default/Claude Opus 5.5 |
| 69 | `medieval.market-cross-stepped` | 6 | 0.0% | 99.9% | 6/30 | 1 | lateAntiquity 1, earlyMedieval 1, highMedieval 3, lateMedieval 1 | high/Claude Opus 5.5 |
| 70 | `medieval.trade-workhome.workhome-standard.bookTrades` | 5 | 0.0% | 99.9% | 5/30 | 📐 3 | classicalAntiquity 1, lateAntiquity 1, highMedieval 1, lateMedieval 1, ageOfExploration 1 | high/Claude Opus 5.5 |
| 71 | `container.barrel-closed` | 5 | 0.0% | 99.9% | 1/30 | 1 | ageOfExploration 5 | default/Claude Opus 5.5 |
| 72 | `ship.barge` | 4 | 0.0% | 99.9% | 4/30 | 1 | lateAntiquity 1, earlyMedieval 1, highMedieval 1, ageOfExploration 1 | default/Claude Opus 5.5 |
| 73 | `medieval.harbor-winch-crane` | 4 | 0.0% | 99.9% | 3/30 | 1 | classicalAntiquity 2, lateAntiquity 1, earlyMedieval 1 | default/Codex GPT-6.1 Sol 2; high/Claude Opus 5.5 2 |
| 74 | `medieval.harbor-treadwheel-crane` | 4 | 0.0% | 100.0% | 3/30 | 1 | highMedieval 2, ageOfExploration 2 | high/Claude Opus 5.5 |
| 75 | `ship.sloop` | 3 | 0.0% | 100.0% | 2/30 | 1 | classicalAntiquity 2, earlyMedieval 1 | default/Claude Opus 5.5 |
| 76 | `medieval.trade-hall.guild-house.leather` | 2 | 0.0% | 100.0% | 2/30 | 2 | classicalAntiquity 1, lateAntiquity 1 | high/Claude Opus 5.5 |
| 77 | `medieval.trade-hall.guild-house.textiles` | 2 | 0.0% | 100.0% | 2/30 | 2 | classicalAntiquity 1, lateAntiquity 1 | high/Claude Opus 5.5 |
| 78 | `container.crate-closed` | 2 | 0.0% | 100.0% | 1/30 | 1 | ageOfExploration 2 | default/Claude Opus 5.5 |
| 79 | `medieval.trade-workshop.dedicated-ropewalk-300` | 2 | 0.0% | 100.0% | 1/30 | 1 | ageOfExploration 2 | high/Claude Opus 5.5 |
| 80 | `medieval.trade-hall.guild-house.baking` | 1 | 0.0% | 100.0% | 1/30 | 1 | classicalAntiquity 1 | high/Claude Opus 5.5 |
| 81 | `medieval.pillory-and-stocks` | 1 | 0.0% | 100.0% | 1/30 | 1 | earlyMedieval 1 | high/Claude Opus 5.5 |

## 系統別（ファミリー名の先頭 2 段でまとめた合計）

同じ部品キットを共有する系統（職住併用の町家 `medieval.trade-workhome` など）を Blender でまとめて作る時の目安。

| 順位 | 系統 | 数 | シェア | ファミリー数 |
| ---: | --- | ---: | ---: | ---: |
| 1 | `house.polygon` | 12756 | 41.8% | 1 |
| 2 | `house.regional` | 8133 | 26.6% | 1 |
| 3 | `medieval.plain-stone-grave-marker` | 3191 | 10.4% | 1 |
| 4 | `medieval.trade-workhome` | 3130 | 10.2% | 16 |
| 5 | `medieval.trade-workshop` | 1240 | 4.1% | 19 |
| 6 | `cemetery.high_stone_wall` | 1000 | 3.3% | 1 |
| 7 | `well.medieval` | 247 | 0.8% | 1 |
| 8 | `medieval.ale-brewhouse` | 213 | 0.7% | 1 |
| 9 | `medieval.market-produce-stall` | 50 | 0.2% | 1 |
| 10 | `medieval.market-bread-stall` | 44 | 0.1% | 1 |
| 11 | `medieval.trade-hall` | 32 | 0.1% | 5 |
| 12 | `medieval.village-chapel` | 31 | 0.1% | 1 |
| 13 | `cemetery.mourning_cloister` | 30 | 0.1% | 1 |
| 14 | `medieval.lych-gate` | 30 | 0.1% | 1 |
| 15 | `medieval.churchyard-cross` | 30 | 0.1% | 1 |
| 16 | `medieval.stone-cottage` | 28 | 0.1% | 1 |
| 17 | `bridge.modular` | 26 | 0.1% | 1 |
| 18 | `medieval.market-grain-table` | 25 | 0.1% | 1 |
| 19 | `town-wall-part.wall` | 24 | 0.1% | 1 |
| 20 | `town-wall-part.gate` | 24 | 0.1% | 1 |
| 21 | `medieval.permanent-town-gallows` | 22 | 0.1% | 1 |
| 22 | `object.waterMillLowBankDeepReverse` | 22 | 0.1% | 1 |
| 23 | `medieval.town-church-large` | 21 | 0.1% | 1 |
| 24 | `medieval.market-fish-table` | 21 | 0.1% | 1 |
| 25 | `medieval.market-goods-booth` | 19 | 0.1% | 1 |

## 出現都市数の多い順（1 都市に 1 棟でも目立つ建物の拾い上げ）

| 順位 | MV ファミリー | 出現都市 | 数 | 時代別の出現都市 |
| ---: | --- | ---: | ---: | --- |
| 1 | `house.polygon` | 30/30 | 12756 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 2 | `medieval.plain-stone-grave-marker` | 30/30 | 3191 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 3 | `cemetery.high_stone_wall` | 30/30 | 1000 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 4 | `medieval.trade-workhome.workhome-standard.furriery` | 30/30 | 280 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 5 | `medieval.ale-brewhouse` | 30/30 | 213 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 6 | `medieval.village-chapel` | 30/30 | 31 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 7 | `cemetery.mourning_cloister` | 30/30 | 30 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 8 | `medieval.lych-gate` | 30/30 | 30 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 9 | `medieval.churchyard-cross` | 30/30 | 30 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 10 | `medieval.trade-workhome.workhome-wide.weaving` | 29/30 | 404 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 11 | `well.medieval` | 29/30 | 247 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 12 | `medieval.trade-workshop.dedicated-smithy` | 29/30 | 112 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 13 | `medieval.trade-workhome.workhome-wide.joinery` | 29/30 | 111 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 14 | `medieval.trade-workshop.dedicated-lime-tile-yard` | 29/30 | 71 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 15 | `medieval.trade-workhome.workhome-standard.shoemaking` | 28/30 | 608 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 16 | `medieval.trade-workhome.workhome-standard.leatherGoods` | 28/30 | 275 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 5/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 17 | `medieval.trade-workhome.workhome-wide.saddlery` | 28/30 | 110 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 5/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 18 | `medieval.stone-cottage` | 28/30 | 28 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 5/5, lateMedieval 4/5, ageOfExploration 5/5 |
| 19 | `medieval.trade-workhome.workhome-standard.tailoring` | 27/30 | 1112 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 20 | `medieval.trade-workshop.dedicated-cooperage` | 27/30 | 96 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 21 | `medieval.trade-workshop.dedicated-horse-mill` | 27/30 | 65 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 5/5 |
| 22 | `medieval.market-produce-stall` | 25/30 | 50 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 2/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 4/5 |
| 23 | `medieval.market-bread-stall` | 25/30 | 44 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 2/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 4/5 |
| 24 | `medieval.market-grain-table` | 25/30 | 25 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 2/5, highMedieval 4/5, lateMedieval 5/5, ageOfExploration 4/5 |
| 25 | `medieval.trade-workshop.dedicated-chandlery` | 24/30 | 58 | classicalAntiquity 5/5, lateAntiquity 3/5, earlyMedieval 4/5, highMedieval 4/5, lateMedieval 3/5, ageOfExploration 5/5 |
| 26 | `town-wall-part.wall` | 24/30 | 24 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 4/5, lateMedieval 3/5, ageOfExploration 4/5 |
| 27 | `town-wall-part.gate` | 24/30 | 24 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 4/5, highMedieval 4/5, lateMedieval 3/5, ageOfExploration 4/5 |
| 28 | `medieval.trade-workshop.dedicated-butchery` | 23/30 | 35 | classicalAntiquity 5/5, lateAntiquity 2/5, earlyMedieval 5/5, highMedieval 3/5, lateMedieval 3/5, ageOfExploration 5/5 |
| 29 | `medieval.trade-workshop.dedicated-ropewalk-180` | 23/30 | 32 | classicalAntiquity 5/5, lateAntiquity 5/5, earlyMedieval 3/5, highMedieval 2/5, lateMedieval 4/5, ageOfExploration 4/5 |
| 30 | `medieval.trade-workhome.workhome-wide.bowyery` | 23/30 | 28 | classicalAntiquity 4/5, lateAntiquity 5/5, earlyMedieval 3/5, highMedieval 2/5, lateMedieval 4/5, ageOfExploration 5/5 |

## 樹木

合計 1104 インスタンス。

| 順位 | MV ファミリー | 数 | シェア | 出現都市 |
| ---: | --- | ---: | ---: | ---: |
| 1 | `tree.domestic-apple` | 771 | 69.8% | 7/30 |
| 2 | `tree.garden-parkland` | 210 | 19.0% | 21/30 |
| 3 | `tree.sacred-yew` | 116 | 10.5% | 30/30 |
| 4 | `tree.european-pear` | 7 | 0.6% | 4/30 |

## MV バリアント名の無いインスタンス

MV の採用表を通らずに描かれた部品（橋の繰り返し部材など）。

- `pier-piles`: 308
- `pier-bollards`: 194
- `bridge-repeated-supports`: 104
- `bridge-repeated-bays`: 78
- `ship-medium`: 21
- `ship-barge`: 12
- `ship-small`: 9
