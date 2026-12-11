# MV モデル使用頻度ランキング（CE meshless 3D）

生成: 2026-12-10T15:01:52.451Z ・ コマンド: `npm run mv:rank -- --seeds 8`（スクリプト: scripts/ce-mv-model-ranking.ts）

- 都市: 48/48 件成功（時代ごと 8 件、seed 接頭辞 `mvrank`、settlement group: なし（町エンジン）、品質 `high`）
- 時代別成功数: classicalAntiquity 8, lateAntiquity 8, earlyMedieval 8, highMedieval 8, lateMedieval 8, ageOfExploration 8
- 数え方: meshless の 3D 表示（`createVectorScene`）を全 LOD 最大詳細で組み、採用された MV バリアント（`userData.modelVariants`）のインスタンスを数える。同じ位置の近景・遠景 LOD は 1 回。城壁・橋・船・修道院などの結合モデルは 1 都市 1 回。
- 住宅: 区画 32175 件のうち MV の詳細住宅（regional house）で描かれたのは 32173 件（100.0%）。残りは MV モデルの無い量塊（massing）。

## 建物・構造物・小物（樹木を除く）

合計 45788 インスタンス。「累積」は上位からの累積シェア。🧱 は城壁系（別スレッドで Blender 化中）。「形」は CE が焼いた別形状のプロトタイプ数で、数に近いほど区画に合わせて形が変わる（📐 = 可変形状: 固定メッシュの差し替えでは済まず、Blender ではキット部品や寸法パラメータ化が要る）。

| 順位 | MV ファミリー | 数 | シェア | 累積 | 出現都市 | 形 | 時代別の数 | 採用バリアント (level/author) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `house.regional` | 18764 | 41.0% | 41.0% | 48/48 | 📐 18761 | classicalAntiquity 3074, lateAntiquity 3195, earlyMedieval 3041, highMedieval 2733, lateMedieval 3001, ageOfExploration 3720 | high/Claude Opus 5.5 |
| 2 | `house.polygon` | 13409 | 29.3% | 70.3% | 48/48 | 📐 13409 | classicalAntiquity 2457, lateAntiquity 1904, earlyMedieval 2179, highMedieval 1788, lateMedieval 2246, ageOfExploration 2835 | high/Codex GPT-6.1 Sol |
| 3 | `medieval.plain-stone-grave-marker` | 5026 | 11.0% | 81.2% | 48/48 | 1 | classicalAntiquity 728, lateAntiquity 932, earlyMedieval 904, highMedieval 728, lateMedieval 802, ageOfExploration 932 | default/Codex GPT-6.1 Sol |
| 4 | `medieval.trade-workhome.workhome-standard.tailoring` | 1620 | 3.5% | 84.8% | 43/48 | 📐 577 | classicalAntiquity 212, lateAntiquity 340, earlyMedieval 280, highMedieval 198, lateMedieval 324, ageOfExploration 266 | high/Claude Opus 5.5 |
| 5 | `medieval.trade-workhome.workhome-standard.shoemaking` | 922 | 2.0% | 86.8% | 45/48 | 📐 367 | classicalAntiquity 133, lateAntiquity 170, earlyMedieval 163, highMedieval 124, lateMedieval 163, ageOfExploration 169 | high/Claude Opus 5.5 |
| 6 | `medieval.trade-workhome.workhome-wide.weaving` | 630 | 1.4% | 88.2% | 47/48 | 📐 246 | classicalAntiquity 93, lateAntiquity 111, earlyMedieval 109, highMedieval 98, lateMedieval 106, ageOfExploration 113 | high/Claude Opus 5.5 |
| 7 | `medieval.trade-workhome.workhome-standard.furriery` | 423 | 0.9% | 89.1% | 46/48 | 📐 190 | classicalAntiquity 64, lateAntiquity 75, earlyMedieval 75, highMedieval 59, lateMedieval 73, ageOfExploration 77 | high/Claude Opus 5.5 |
| 8 | `medieval.trade-workhome.workhome-standard.leatherGoods` | 420 | 0.9% | 90.0% | 45/48 | 📐 188 | classicalAntiquity 61, lateAntiquity 75, earlyMedieval 75, highMedieval 59, lateMedieval 73, ageOfExploration 77 | high/Claude Opus 5.5 |
| 9 | `well.medieval` | 376 | 0.8% | 90.8% | 48/48 | 1 | classicalAntiquity 44, lateAntiquity 53, earlyMedieval 70, highMedieval 61, lateMedieval 67, ageOfExploration 81 | default/Codex GPT-6.1 Sol |
| 10 | `medieval.ale-brewhouse` | 328 | 0.7% | 91.5% | 47/48 | 1 | classicalAntiquity 50, lateAntiquity 56, earlyMedieval 57, highMedieval 51, lateMedieval 55, ageOfExploration 59 | low/Codex GPT-6.1 Sol |
| 11 | `medieval.trade-workshop.dedicated-bakehouse` | 301 | 0.7% | 92.2% | 34/48 | 1 | classicalAntiquity 55, lateAntiquity 35, earlyMedieval 57, highMedieval 42, lateMedieval 50, ageOfExploration 62 | high/Codex GPT-6.1 Sol |
| 12 | `medieval.trade-workshop.dedicated-wet-tannery` | 242 | 0.5% | 92.7% | 26/48 | 2 | classicalAntiquity 35, lateAntiquity 66, earlyMedieval 24, highMedieval 44, lateMedieval 48, ageOfExploration 25 | high/Codex GPT-6.1 Sol |
| 13 | `cemetery.high_stone_wall` | 240 | 0.5% | 93.3% | 48/48 | 1 | classicalAntiquity 40, lateAntiquity 40, earlyMedieval 40, highMedieval 40, lateMedieval 40, ageOfExploration 40 | default/Codex GPT-6.1 Sol |
| 14 | `medieval.trade-workshop.dedicated-metalwares` | 185 | 0.4% | 93.7% | 34/48 | 1 | classicalAntiquity 34, lateAntiquity 22, earlyMedieval 35, highMedieval 26, lateMedieval 30, ageOfExploration 38 | high/Claude Opus 5.5 |
| 15 | `medieval.trade-workhome.workhome-wide.joinery` | 171 | 0.4% | 94.0% | 46/48 | 📐 79 | classicalAntiquity 26, lateAntiquity 30, earlyMedieval 30, highMedieval 25, lateMedieval 28, ageOfExploration 32 | high/Claude Opus 5.5 |
| 16 | `medieval.trade-workhome.workhome-wide.saddlery` | 171 | 0.4% | 94.4% | 46/48 | 📐 84 | classicalAntiquity 26, lateAntiquity 30, earlyMedieval 30, highMedieval 25, lateMedieval 28, ageOfExploration 32 | high/Claude Opus 5.5 |
| 17 | `medieval.trade-workshop.dedicated-smithy` | 168 | 0.4% | 94.8% | 45/48 | 1 | classicalAntiquity 28, lateAntiquity 30, earlyMedieval 30, highMedieval 25, lateMedieval 23, ageOfExploration 32 | high/Claude Opus 5.5 |
| 18 | `medieval.trade-workshop.dedicated-cooperage` | 151 | 0.3% | 95.1% | 43/48 | 1 | classicalAntiquity 28, lateAntiquity 23, earlyMedieval 25, highMedieval 21, lateMedieval 21, ageOfExploration 33 | high/Codex GPT-6.1 Sol |
| 19 | `medieval.trade-workshop.dedicated-fishmongery` | 111 | 0.2% | 95.3% | 32/48 | 1 | classicalAntiquity 24, lateAntiquity 13, earlyMedieval 21, highMedieval 13, lateMedieval 16, ageOfExploration 24 | high/Claude Opus 5.5 |
| 20 | `medieval.trade-workshop.dedicated-lime-tile-yard` | 104 | 0.2% | 95.6% | 43/48 | 1 | classicalAntiquity 18, lateAntiquity 19, earlyMedieval 18, highMedieval 17, lateMedieval 13, ageOfExploration 19 | high/Claude Opus 5.5 |
| 21 | `medieval.trade-workshop.dedicated-horse-mill` | 96 | 0.2% | 95.8% | 40/48 | 1 | classicalAntiquity 13, lateAntiquity 18, earlyMedieval 17, highMedieval 14, lateMedieval 16, ageOfExploration 18 | high/Claude Opus 5.5 |
| 22 | `medieval.trade-workhome.shop-house.baking` | 89 | 0.2% | 96.0% | 13/48 | 📐 74 | classicalAntiquity 5, lateAntiquity 33, earlyMedieval 9, highMedieval 18, lateMedieval 17, ageOfExploration 7 | high/Claude Opus 5.5 |
| 23 | `medieval.trade-workshop.rear-works.baking` | 89 | 0.2% | 96.2% | 13/48 | 📐 48 | classicalAntiquity 5, lateAntiquity 33, earlyMedieval 9, highMedieval 18, lateMedieval 17, ageOfExploration 7 | high/Claude Opus 5.5 |
| 24 | `medieval.trade-workshop.dedicated-chandlery` | 87 | 0.2% | 96.4% | 37/48 | 1 | classicalAntiquity 18, lateAntiquity 12, earlyMedieval 16, highMedieval 14, lateMedieval 10, ageOfExploration 17 | high/Claude Opus 5.5 |
| 25 | `medieval.market-produce-stall` | 86 | 0.2% | 96.6% | 44/48 | 1 | classicalAntiquity 14, lateAntiquity 16, earlyMedieval 13, highMedieval 14, lateMedieval 15, ageOfExploration 14 | high/Codex GPT-6.1 Sol |
| 26 | `medieval.market-bread-stall` | 73 | 0.2% | 96.7% | 43/48 | 1 | classicalAntiquity 11, lateAntiquity 14, earlyMedieval 12, highMedieval 10, lateMedieval 13, ageOfExploration 13 | high/Codex GPT-6.1 Sol |
| 27 | `medieval.trade-workhome.shop-house.butchery` | 72 | 0.2% | 96.9% | 13/48 | 📐 51 | classicalAntiquity 4, lateAntiquity 26, earlyMedieval 7, highMedieval 15, lateMedieval 14, ageOfExploration 6 | high/Claude Opus 5.5 |
| 28 | `medieval.trade-workshop.rear-works.butchery` | 72 | 0.2% | 97.0% | 13/48 | 📐 35 | classicalAntiquity 4, lateAntiquity 26, earlyMedieval 7, highMedieval 15, lateMedieval 14, ageOfExploration 6 | high/Claude Opus 5.5 |
| 29 | `medieval.trade-workshop.dedicated-cutlery` | 58 | 0.1% | 97.2% | 29/48 | 1 | classicalAntiquity 11, lateAntiquity 7, earlyMedieval 11, highMedieval 8, lateMedieval 9, ageOfExploration 12 | high/Claude Opus 5.5 |
| 30 | `medieval.trade-workshop.dedicated-butchery` | 53 | 0.1% | 97.3% | 34/48 | 1 | classicalAntiquity 10, lateAntiquity 5, earlyMedieval 11, highMedieval 7, lateMedieval 9, ageOfExploration 11 | high/Claude Opus 5.5 |
| 31 | `medieval.trade-workhome.shop-house.metalwares` | 52 | 0.1% | 97.4% | 13/48 | 📐 40 | classicalAntiquity 3, lateAntiquity 20, earlyMedieval 5, highMedieval 10, lateMedieval 10, ageOfExploration 4 | high/Claude Opus 5.5 |
| 32 | `medieval.trade-workshop.rear-works.metalwares` | 52 | 0.1% | 97.5% | 13/48 | 📐 29 | classicalAntiquity 3, lateAntiquity 20, earlyMedieval 5, highMedieval 10, lateMedieval 10, ageOfExploration 4 | high/Claude Opus 5.5 |
| 33 | `medieval.village-chapel` | 50 | 0.1% | 97.6% | 48/48 | 2 | classicalAntiquity 8, lateAntiquity 8, earlyMedieval 9, highMedieval 8, lateMedieval 9, ageOfExploration 8 | default/Codex GPT-6.1 Sol 48; high/Codex GPT-6.1 Sol 2 |
| 34 | `cemetery.mourning_cloister` | 48 | 0.1% | 97.7% | 48/48 | 1 | classicalAntiquity 8, lateAntiquity 8, earlyMedieval 8, highMedieval 8, lateMedieval 8, ageOfExploration 8 | default/Codex GPT-6.1 Sol |
| 35 | `medieval.stone-cottage` | 48 | 0.1% | 97.8% | 48/48 | 1 | classicalAntiquity 8, lateAntiquity 8, earlyMedieval 8, highMedieval 8, lateMedieval 8, ageOfExploration 8 | default/Codex GPT-6.1 Sol |
| 36 | `medieval.lych-gate` | 48 | 0.1% | 97.9% | 48/48 | 1 | classicalAntiquity 8, lateAntiquity 8, earlyMedieval 8, highMedieval 8, lateMedieval 8, ageOfExploration 8 | high/Claude Sonnet 5.5 |
| 37 | `medieval.churchyard-cross` | 48 | 0.1% | 98.0% | 48/48 | 1 | classicalAntiquity 8, lateAntiquity 8, earlyMedieval 8, highMedieval 8, lateMedieval 8, ageOfExploration 8 | high/Claude Sonnet 5.5 |
| 38 | `medieval.trade-workhome.workhome-wide.bowyery` | 43 | 0.1% | 98.1% | 35/48 | 📐 21 | classicalAntiquity 6, lateAntiquity 9, earlyMedieval 7, highMedieval 7, lateMedieval 6, ageOfExploration 8 | high/Claude Opus 5.5 |
| 39 | `medieval.market-grain-table` | 42 | 0.1% | 98.2% | 42/48 | 1 | classicalAntiquity 7, lateAntiquity 8, earlyMedieval 6, highMedieval 7, lateMedieval 7, ageOfExploration 7 | high/Codex GPT-6.1 Sol |
| 40 | `medieval.trade-workhome.workhome-standard.goldsmithing` | 42 | 0.1% | 98.3% | 34/48 | 📐 21 | classicalAntiquity 6, lateAntiquity 9, earlyMedieval 7, highMedieval 6, lateMedieval 6, ageOfExploration 8 | high/Claude Opus 5.5 |
| 41 | 🧱 `town-wall-part.wall` | 41 | 0.1% | 98.4% | 41/48 | 1 | classicalAntiquity 7, lateAntiquity 7, earlyMedieval 7, highMedieval 7, lateMedieval 6, ageOfExploration 7 | default/Codex GPT-6.1 Sol |
| 42 | 🧱 `town-wall-part.gate` | 41 | 0.1% | 98.5% | 41/48 | 1 | classicalAntiquity 7, lateAntiquity 7, earlyMedieval 7, highMedieval 7, lateMedieval 6, ageOfExploration 7 | default/Codex GPT-6.1 Sol |
| 43 | `bridge.modular` | 40 | 0.1% | 98.6% | 22/48 | 1 | classicalAntiquity 1, lateAntiquity 2, earlyMedieval 1, highMedieval 12, lateMedieval 13, ageOfExploration 11 | high/Codex GPT-6.1 Sol |
| 44 | `medieval.trade-workshop.dedicated-ropewalk-180` | 38 | 0.1% | 98.7% | 30/48 | 1 | classicalAntiquity 10, lateAntiquity 8, earlyMedieval 5, highMedieval 5, lateMedieval 5, ageOfExploration 5 | high/Claude Opus 5.5 |
| 45 | `medieval.permanent-town-gallows` | 37 | 0.1% | 98.7% | 37/48 | 1 | classicalAntiquity 8, lateAntiquity 6, earlyMedieval 6, highMedieval 6, lateMedieval 5, ageOfExploration 6 | default/Codex GPT-6.1 Sol |
| 46 | `medieval.market-fish-table` | 37 | 0.1% | 98.8% | 15/48 | 1 | classicalAntiquity 9, lateAntiquity 3, earlyMedieval 5, highMedieval 7, lateMedieval 2, ageOfExploration 11 | high/Codex GPT-6.1 Sol |
| 47 | `medieval.town-church-large` | 31 | 0.1% | 98.9% | 31/48 | 1 | classicalAntiquity 4, lateAntiquity 6, earlyMedieval 6, highMedieval 4, lateMedieval 5, ageOfExploration 6 | high/Claude Sonnet 5.5 |
| 48 | `medieval.market-goods-booth` | 30 | 0.1% | 98.9% | 30/48 | 1 | classicalAntiquity 4, lateAntiquity 6, earlyMedieval 6, highMedieval 3, lateMedieval 5, ageOfExploration 6 | high/Codex GPT-6.1 Sol |
| 49 | `object.waterMillLowBankDeepReverse` | 29 | 0.1% | 99.0% | 14/48 | 📐 29 | classicalAntiquity 5, lateAntiquity 2, earlyMedieval 2, highMedieval 7, lateMedieval 7, ageOfExploration 6 | default/Codex GPT-6.1 Sol |
| 50 | `medieval.trade-workhome.shop-house.fishmongery` | 29 | 0.1% | 99.1% | 12/48 | 📐 23 | classicalAntiquity 1, lateAntiquity 9, earlyMedieval 2, highMedieval 9, lateMedieval 4, ageOfExploration 4 | high/Claude Opus 5.5 |
| 51 | `medieval.trade-workshop.rear-works.fishmongery` | 29 | 0.1% | 99.1% | 12/48 | 📐 20 | classicalAntiquity 1, lateAntiquity 9, earlyMedieval 2, highMedieval 9, lateMedieval 4, ageOfExploration 4 | high/Claude Opus 5.5 |
| 52 | `medieval.trade-hall.guild-market-arcade.leather` | 27 | 0.1% | 99.2% | 27/48 | 1 | classicalAntiquity 3, lateAntiquity 5, earlyMedieval 5, highMedieval 4, lateMedieval 5, ageOfExploration 5 | high/Codex GPT-6.1 Sol |
| 53 | `medieval.market-cross-canopied` | 27 | 0.1% | 99.3% | 27/48 | 1 | lateAntiquity 6, earlyMedieval 6, highMedieval 4, lateMedieval 5, ageOfExploration 6 | high/Claude Sonnet 5.5 |
| 54 | `object.waterMillLowBankDeepForward` | 25 | 0.1% | 99.3% | 12/48 | 📐 25 | classicalAntiquity 3, lateAntiquity 3, earlyMedieval 3, highMedieval 8, lateMedieval 6, ageOfExploration 2 | default/Codex GPT-6.1 Sol |
| 55 | `object.postMill` | 21 | 0.0% | 99.4% | 16/48 | 📐 21 | highMedieval 10, lateMedieval 5, ageOfExploration 6 | default/Codex GPT-6.1 Sol |
| 56 | `ship.caravel` | 21 | 0.0% | 99.4% | 12/48 | 1 | classicalAntiquity 6, lateAntiquity 1, earlyMedieval 3, highMedieval 6, lateMedieval 2, ageOfExploration 3 | default/Codex GPT-6.1 Sol |
| 57 | `medieval.early-printing-workshop` | 20 | 0.0% | 99.4% | 8/48 | 1 | ageOfExploration 20 | low/Codex GPT-6.1 Sol |
| 58 | `container.barrel-closed` | 20 | 0.0% | 99.5% | 3/48 | 1 | ageOfExploration 20 | default/Codex GPT-6.1 Sol |
| 59 | `medieval.trade-workhome.shop-house.chandlery` | 17 | 0.0% | 99.5% | 9/48 | 📐 16 | lateAntiquity 7, earlyMedieval 2, highMedieval 3, lateMedieval 3, ageOfExploration 2 | high/Claude Opus 5.5 |
| 60 | `medieval.trade-workshop.rear-works.chandlery` | 17 | 0.0% | 99.6% | 9/48 | 📐 12 | lateAntiquity 7, earlyMedieval 2, highMedieval 3, lateMedieval 3, ageOfExploration 2 | high/Claude Opus 5.5 |

ほか 23 ファミリーは JSON（temp/mv-ranking/mv-model-ranking.json）を参照。

## 系統別（ファミリー名の先頭 2 段でまとめた合計）

同じ部品キットを共有する系統（職住併用の町家 `medieval.trade-workhome` など）を Blender でまとめて作る時の目安。

| 順位 | 系統 | 数 | シェア | ファミリー数 |
| ---: | --- | ---: | ---: | ---: |
| 1 | `house.regional` | 18764 | 41.0% | 1 |
| 2 | `house.polygon` | 13409 | 29.3% | 1 |
| 3 | `medieval.plain-stone-grave-marker` | 5026 | 11.0% | 1 |
| 4 | `medieval.trade-workhome` | 4722 | 10.3% | 16 |
| 5 | `medieval.trade-workshop` | 1868 | 4.1% | 19 |
| 6 | `well.medieval` | 376 | 0.8% | 1 |
| 7 | `medieval.ale-brewhouse` | 328 | 0.7% | 1 |
| 8 | `cemetery.high_stone_wall` | 240 | 0.5% | 1 |
| 9 | `medieval.market-produce-stall` | 86 | 0.2% | 1 |
| 10 | `medieval.market-bread-stall` | 73 | 0.2% | 1 |
| 11 | `medieval.village-chapel` | 50 | 0.1% | 1 |
| 12 | `medieval.trade-hall` | 50 | 0.1% | 5 |
| 13 | `cemetery.mourning_cloister` | 48 | 0.1% | 1 |
| 14 | `medieval.stone-cottage` | 48 | 0.1% | 1 |
| 15 | `medieval.lych-gate` | 48 | 0.1% | 1 |
| 16 | `medieval.churchyard-cross` | 48 | 0.1% | 1 |
| 17 | `medieval.market-grain-table` | 42 | 0.1% | 1 |
| 18 | `town-wall-part.wall` | 41 | 0.1% | 1 |
| 19 | `town-wall-part.gate` | 41 | 0.1% | 1 |
| 20 | `bridge.modular` | 40 | 0.1% | 1 |
| 21 | `medieval.permanent-town-gallows` | 37 | 0.1% | 1 |
| 22 | `medieval.market-fish-table` | 37 | 0.1% | 1 |
| 23 | `medieval.town-church-large` | 31 | 0.1% | 1 |
| 24 | `medieval.market-goods-booth` | 30 | 0.1% | 1 |
| 25 | `object.waterMillLowBankDeepReverse` | 29 | 0.1% | 1 |

## 出現都市数の多い順（1 都市に 1 棟でも目立つ建物の拾い上げ）

| 順位 | MV ファミリー | 出現都市 | 数 | 時代別の出現都市 |
| ---: | --- | ---: | ---: | --- |
| 1 | `house.regional` | 48/48 | 18764 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 2 | `house.polygon` | 48/48 | 13409 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 3 | `medieval.plain-stone-grave-marker` | 48/48 | 5026 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 4 | `well.medieval` | 48/48 | 376 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 5 | `cemetery.high_stone_wall` | 48/48 | 240 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 6 | `medieval.village-chapel` | 48/48 | 50 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 7 | `cemetery.mourning_cloister` | 48/48 | 48 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 8 | `medieval.stone-cottage` | 48/48 | 48 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 9 | `medieval.lych-gate` | 48/48 | 48 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 10 | `medieval.churchyard-cross` | 48/48 | 48 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 11 | `medieval.trade-workhome.workhome-wide.weaving` | 47/48 | 630 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 12 | `medieval.ale-brewhouse` | 47/48 | 328 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 13 | `medieval.trade-workhome.workhome-standard.furriery` | 46/48 | 423 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 7/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 14 | `medieval.trade-workhome.workhome-wide.joinery` | 46/48 | 171 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 15 | `medieval.trade-workhome.workhome-wide.saddlery` | 46/48 | 171 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 8/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 16 | `medieval.trade-workhome.workhome-standard.shoemaking` | 45/48 | 922 | classicalAntiquity 6/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 7/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 17 | `medieval.trade-workhome.workhome-standard.leatherGoods` | 45/48 | 420 | classicalAntiquity 6/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 7/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 18 | `medieval.trade-workshop.dedicated-smithy` | 45/48 | 168 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 8/8, lateMedieval 6/8, ageOfExploration 8/8 |
| 19 | `medieval.market-produce-stall` | 44/48 | 86 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 7/8, lateMedieval 8/8, ageOfExploration 7/8 |
| 20 | `medieval.trade-workhome.workhome-standard.tailoring` | 43/48 | 1620 | classicalAntiquity 6/8, lateAntiquity 8/8, earlyMedieval 8/8, highMedieval 5/8, lateMedieval 8/8, ageOfExploration 8/8 |
| 21 | `medieval.trade-workshop.dedicated-cooperage` | 43/48 | 151 | classicalAntiquity 6/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 8/8, lateMedieval 6/8, ageOfExploration 8/8 |
| 22 | `medieval.trade-workshop.dedicated-lime-tile-yard` | 43/48 | 104 | classicalAntiquity 8/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 8/8, lateMedieval 4/8, ageOfExploration 8/8 |
| 23 | `medieval.market-bread-stall` | 43/48 | 73 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 6/8, highMedieval 7/8, lateMedieval 8/8, ageOfExploration 7/8 |
| 24 | `medieval.market-grain-table` | 42/48 | 42 | classicalAntiquity 7/8, lateAntiquity 8/8, earlyMedieval 6/8, highMedieval 7/8, lateMedieval 7/8, ageOfExploration 7/8 |
| 25 | `town-wall-part.wall` | 41/48 | 41 | classicalAntiquity 7/8, lateAntiquity 7/8, earlyMedieval 7/8, highMedieval 7/8, lateMedieval 6/8, ageOfExploration 7/8 |
| 26 | `town-wall-part.gate` | 41/48 | 41 | classicalAntiquity 7/8, lateAntiquity 7/8, earlyMedieval 7/8, highMedieval 7/8, lateMedieval 6/8, ageOfExploration 7/8 |
| 27 | `medieval.trade-workshop.dedicated-horse-mill` | 40/48 | 96 | classicalAntiquity 6/8, lateAntiquity 8/8, earlyMedieval 7/8, highMedieval 6/8, lateMedieval 6/8, ageOfExploration 7/8 |
| 28 | `medieval.trade-workshop.dedicated-chandlery` | 37/48 | 87 | classicalAntiquity 8/8, lateAntiquity 6/8, earlyMedieval 6/8, highMedieval 7/8, lateMedieval 3/8, ageOfExploration 7/8 |
| 29 | `medieval.permanent-town-gallows` | 37/48 | 37 | classicalAntiquity 8/8, lateAntiquity 6/8, earlyMedieval 6/8, highMedieval 6/8, lateMedieval 5/8, ageOfExploration 6/8 |
| 30 | `medieval.trade-workhome.workhome-wide.bowyery` | 35/48 | 43 | classicalAntiquity 5/8, lateAntiquity 7/8, earlyMedieval 6/8, highMedieval 5/8, lateMedieval 5/8, ageOfExploration 7/8 |

## 樹木

合計 1785 インスタンス。

| 順位 | MV ファミリー | 数 | シェア | 出現都市 |
| ---: | --- | ---: | ---: | ---: |
| 1 | `tree.domestic-apple` | 1328 | 74.4% | 13/48 |
| 2 | `tree.garden-parkland` | 246 | 13.8% | 36/48 |
| 3 | `tree.sacred-yew` | 188 | 10.5% | 48/48 |
| 4 | `tree.european-pear` | 23 | 1.3% | 8/48 |

## MV バリアント名の無いインスタンス

MV の採用表を通らずに描かれた部品（橋の繰り返し部材など）。

- `bridge-repeated-supports`: 1397
- `pier-piles`: 638
- `pier-bollards`: 392
- `ship-medium`: 147
- `bridge-repeated-bays`: 87
- `ship-barge`: 72
- `ship-small`: 42
- `ship-large`: 11
