# MV モデル使用頻度ランキング（CE meshless 3D）

生成: 2026-12-10T22:52:28.251Z ・ コマンド: `npm run mv:rank -- --seeds 8 --periods lateMedieval --out-dir temp/mv-ranking/era/lateMedieval --out-md docs/analytics/mv-model-ranking-lateMedieval.md`（スクリプト: scripts/ce-mv-model-ranking.ts）

- 都市: 8/8 件成功（時代ごと 8 件、seed 接頭辞 `mvrank`、settlement group: なし（町エンジン）、品質 `high`）
- 時代別成功数: lateMedieval 8
- 数え方: meshless の 3D 表示（`createVectorScene`）を全 LOD 最大詳細で組み、採用された MV バリアント（`userData.modelVariants`）のインスタンスを数える。同じ位置の近景・遠景 LOD は 1 回。城壁・橋・船・修道院などの結合モデルは 1 都市 1 回。
- 住宅: 区画 5247 件のうち MV の詳細住宅（regional house）で描かれたのは 5247 件（100.0%）。残りは MV モデルの無い量塊（massing）。

## 建物・構造物・小物（樹木を除く）

合計 7546 インスタンス。「累積」は上位からの累積シェア。🧱 は城壁系（別スレッドで Blender 化中）。「形」は CE が焼いた別形状のプロトタイプ数で、数に近いほど区画に合わせて形が変わる（📐 = 可変形状: 固定メッシュの差し替えでは済まず、Blender ではキット部品や寸法パラメータ化が要る）。

| 順位 | MV ファミリー | 数 | シェア | 累積 | 出現都市 | 形 | 時代別の数 | 採用バリアント (level/author) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | `house.polygon` | 4701 | 62.3% | 62.3% | 8/8 | 📐 4701 | lateMedieval 4701 | high/Claude Opus 5.5 |
| 2 | `medieval.plain-stone-grave-marker` | 802 | 10.6% | 72.9% | 8/8 | 1 | lateMedieval 802 | default/Claude Opus 5.5 |
| 3 | `house.regional` | 546 | 7.2% | 80.2% | 1/8 | 📐 546 | lateMedieval 546 | high/Claude Opus 5.5 |
| 4 | `medieval.trade-workhome.workhome-standard.tailoring` | 324 | 4.3% | 84.5% | 8/8 | 📐 203 | lateMedieval 324 | high/Claude Opus 5.5 |
| 5 | `medieval.trade-workhome.workhome-standard.shoemaking` | 163 | 2.2% | 86.6% | 8/8 | 📐 123 | lateMedieval 163 | high/Claude Opus 5.5 |
| 6 | `medieval.trade-workhome.workhome-wide.weaving` | 106 | 1.4% | 88.0% | 8/8 | 📐 67 | lateMedieval 106 | high/Claude Opus 5.5 |
| 7 | `medieval.trade-workhome.workhome-standard.furriery` | 73 | 1.0% | 89.0% | 8/8 | 📐 56 | lateMedieval 73 | high/Claude Opus 5.5 |
| 8 | `medieval.trade-workhome.workhome-standard.leatherGoods` | 73 | 1.0% | 90.0% | 8/8 | 📐 62 | lateMedieval 73 | high/Claude Opus 5.5 |
| 9 | `well.medieval` | 67 | 0.9% | 90.8% | 8/8 | 1 | lateMedieval 67 | default/Codex GPT-6.1 Sol |
| 10 | `medieval.ale-brewhouse` | 55 | 0.7% | 91.6% | 8/8 | 1 | lateMedieval 55 | low/Codex GPT-6.1 Sol |
| 11 | `medieval.trade-workshop.dedicated-bakehouse` | 50 | 0.7% | 92.2% | 5/8 | 1 | lateMedieval 50 | high/Claude Opus 5.5 |
| 12 | `medieval.trade-workshop.dedicated-wet-tannery` | 48 | 0.6% | 92.9% | 5/8 | 1 | lateMedieval 48 | high/Codex GPT-6.1 Sol |
| 13 | `cemetery.high_stone_wall` | 40 | 0.5% | 93.4% | 8/8 | 1 | lateMedieval 40 | default/Codex GPT-6.1 Sol |
| 14 | `medieval.trade-workshop.dedicated-metalwares` | 30 | 0.4% | 93.8% | 5/8 | 1 | lateMedieval 30 | high/Claude Opus 5.5 |
| 15 | `medieval.trade-workhome.workhome-wide.joinery` | 28 | 0.4% | 94.2% | 8/8 | 📐 19 | lateMedieval 28 | high/Claude Opus 5.5 |
| 16 | `medieval.trade-workhome.workhome-wide.saddlery` | 28 | 0.4% | 94.5% | 8/8 | 📐 23 | lateMedieval 28 | high/Claude Opus 5.5 |
| 17 | `medieval.trade-workshop.dedicated-smithy` | 23 | 0.3% | 94.8% | 6/8 | 1 | lateMedieval 23 | high/Claude Opus 5.5 |
| 18 | `medieval.trade-workshop.dedicated-cooperage` | 21 | 0.3% | 95.1% | 6/8 | 1 | lateMedieval 21 | high/Codex GPT-6.1 Sol |
| 19 | `medieval.trade-workhome.shop-house.baking` | 17 | 0.2% | 95.3% | 3/8 | 📐 16 | lateMedieval 17 | high/Claude Opus 5.5 |
| 20 | `medieval.trade-workshop.rear-works.baking` | 17 | 0.2% | 95.6% | 3/8 | 📐 14 | lateMedieval 17 | high/Claude Opus 5.5 |
| 21 | `medieval.trade-workshop.dedicated-horse-mill` | 16 | 0.2% | 95.8% | 6/8 | 1 | lateMedieval 16 | high/Claude Opus 5.5 |
| 22 | `medieval.trade-workshop.dedicated-fishmongery` | 16 | 0.2% | 96.0% | 4/8 | 1 | lateMedieval 16 | high/Claude Opus 5.5 |
| 23 | `medieval.market-produce-stall` | 15 | 0.2% | 96.2% | 8/8 | 1 | lateMedieval 15 | high/Codex GPT-6.1 Sol |
| 24 | `medieval.trade-workhome.shop-house.butchery` | 14 | 0.2% | 96.4% | 3/8 | 📐 12 | lateMedieval 14 | high/Claude Opus 5.5 |
| 25 | `medieval.trade-workshop.rear-works.butchery` | 14 | 0.2% | 96.6% | 3/8 | 📐 10 | lateMedieval 14 | high/Claude Opus 5.5 |
| 26 | `medieval.market-bread-stall` | 13 | 0.2% | 96.7% | 8/8 | 1 | lateMedieval 13 | high/Codex GPT-6.1 Sol |
| 27 | `bridge.modular` | 13 | 0.2% | 96.9% | 6/8 | 1 | lateMedieval 13 | high/Codex GPT-6.1 Sol |
| 28 | `medieval.trade-workshop.dedicated-lime-tile-yard` | 13 | 0.2% | 97.1% | 4/8 | 1 | lateMedieval 13 | high/Claude Opus 5.5 |
| 29 | `medieval.trade-workshop.dedicated-chandlery` | 10 | 0.1% | 97.2% | 3/8 | 1 | lateMedieval 10 | high/Claude Opus 5.5 |
| 30 | `medieval.trade-workhome.shop-house.metalwares` | 10 | 0.1% | 97.3% | 3/8 | 📐 10 | lateMedieval 10 | high/Claude Opus 5.5 |
| 31 | `medieval.trade-workshop.rear-works.metalwares` | 10 | 0.1% | 97.5% | 3/8 | 📐 8 | lateMedieval 10 | high/Claude Opus 5.5 |
| 32 | `medieval.village-chapel` | 9 | 0.1% | 97.6% | 8/8 | 2 | lateMedieval 9 | default/Codex GPT-6.1 Sol 8; high/Codex GPT-6.1 Sol 1 |
| 33 | `medieval.trade-workshop.dedicated-butchery` | 9 | 0.1% | 97.7% | 5/8 | 1 | lateMedieval 9 | high/Claude Opus 5.5 |
| 34 | `medieval.trade-workshop.dedicated-cutlery` | 9 | 0.1% | 97.8% | 4/8 | 1 | lateMedieval 9 | high/Claude Opus 5.5 |
| 35 | `cemetery.mourning_cloister` | 8 | 0.1% | 97.9% | 8/8 | 1 | lateMedieval 8 | default/Codex GPT-6.1 Sol |
| 36 | `medieval.stone-cottage` | 8 | 0.1% | 98.1% | 8/8 | 1 | lateMedieval 8 | default/Codex GPT-6.1 Sol |
| 37 | `medieval.lych-gate` | 8 | 0.1% | 98.2% | 8/8 | 1 | lateMedieval 8 | high/Claude Sonnet 5.5 |
| 38 | `medieval.churchyard-cross` | 8 | 0.1% | 98.3% | 8/8 | 1 | lateMedieval 8 | high/Claude Sonnet 5.5 |
| 39 | `object.towerMill` | 8 | 0.1% | 98.4% | 5/8 | 📐 8 | lateMedieval 8 | default/Codex GPT-6.1 Sol |
| 40 | `medieval.market-grain-table` | 7 | 0.1% | 98.5% | 7/8 | 1 | lateMedieval 7 | high/Codex GPT-6.1 Sol |
| 41 | `object.waterMillLowBankDeepReverse` | 7 | 0.1% | 98.6% | 3/8 | 📐 7 | lateMedieval 7 | default/Codex GPT-6.1 Sol |
| 42 | 🧱 `town-wall-part.wall` | 6 | 0.1% | 98.6% | 6/8 | 1 | lateMedieval 6 | default/Codex GPT-6.1 Sol |
| 43 | 🧱 `town-wall-part.gate` | 6 | 0.1% | 98.7% | 6/8 | 1 | lateMedieval 6 | default/Codex GPT-6.1 Sol |
| 44 | `medieval.trade-workhome.workhome-wide.bowyery` | 6 | 0.1% | 98.8% | 5/8 | 📐 5 | lateMedieval 6 | high/Claude Opus 5.5 |
| 45 | `medieval.trade-workhome.workhome-standard.goldsmithing` | 6 | 0.1% | 98.9% | 5/8 | 📐 5 | lateMedieval 6 | high/Claude Opus 5.5 |
| 46 | `object.waterMillLowBankDeepForward` | 6 | 0.1% | 99.0% | 2/8 | 📐 6 | lateMedieval 6 | default/Codex GPT-6.1 Sol |
| 47 | `monastery.friary` | 5 | 0.1% | 99.0% | 5/8 | 1 | lateMedieval 5 | high/Codex GPT-6.1 Sol |
| 48 | `medieval.permanent-town-gallows` | 5 | 0.1% | 99.1% | 5/8 | 1 | lateMedieval 5 | default/Codex GPT-6.1 Sol |
| 49 | `medieval.town-church-large` | 5 | 0.1% | 99.2% | 5/8 | 1 | lateMedieval 5 | high/Claude Sonnet 5.5 |
| 50 | `medieval.trade-hall.guild-market-arcade.leather` | 5 | 0.1% | 99.2% | 5/8 | 1 | lateMedieval 5 | high/Codex GPT-6.1 Sol |
| 51 | `medieval.market-cross-canopied` | 5 | 0.1% | 99.3% | 5/8 | 1 | lateMedieval 5 | high/Claude Sonnet 5.5 |
| 52 | `medieval.market-goods-booth` | 5 | 0.1% | 99.4% | 5/8 | 1 | lateMedieval 5 | high/Codex GPT-6.1 Sol |
| 53 | `object.postMill` | 5 | 0.1% | 99.4% | 4/8 | 📐 5 | lateMedieval 5 | default/Codex GPT-6.1 Sol |
| 54 | `medieval.trade-workshop.dedicated-ropewalk-180` | 5 | 0.1% | 99.5% | 4/8 | 1 | lateMedieval 5 | high/Claude Opus 5.5 |
| 55 | `medieval.trade-workhome.shop-house.fishmongery` | 4 | 0.1% | 99.5% | 2/8 | 📐 4 | lateMedieval 4 | high/Claude Opus 5.5 |
| 56 | `medieval.trade-workshop.rear-works.fishmongery` | 4 | 0.1% | 99.6% | 2/8 | 📐 4 | lateMedieval 4 | high/Claude Opus 5.5 |
| 57 | `medieval.trade-workhome.shop-house.chandlery` | 3 | 0.0% | 99.6% | 1/8 | 3 | lateMedieval 3 | high/Claude Opus 5.5 |
| 58 | `medieval.trade-workshop.rear-works.chandlery` | 3 | 0.0% | 99.7% | 1/8 | 3 | lateMedieval 3 | high/Claude Opus 5.5 |
| 59 | `monastery.abbey` | 2 | 0.0% | 99.7% | 2/8 | 1 | lateMedieval 2 | high/Codex GPT-6.1 Sol |
| 60 | `medieval.town-church-parish` | 2 | 0.0% | 99.7% | 2/8 | 1 | lateMedieval 2 | high/Claude Sonnet 5.5 |

ほか 13 ファミリーは JSON（temp/mv-ranking/era/lateMedieval/mv-model-ranking.json）を参照。

## 系統別（ファミリー名の先頭 2 段でまとめた合計）

同じ部品キットを共有する系統（職住併用の町家 `medieval.trade-workhome` など）を Blender でまとめて作る時の目安。

| 順位 | 系統 | 数 | シェア | ファミリー数 |
| ---: | --- | ---: | ---: | ---: |
| 1 | `house.polygon` | 4701 | 62.3% | 1 |
| 2 | `medieval.trade-workhome` | 858 | 11.4% | 16 |
| 3 | `medieval.plain-stone-grave-marker` | 802 | 10.6% | 1 |
| 4 | `house.regional` | 546 | 7.2% | 1 |
| 5 | `medieval.trade-workshop` | 300 | 4.0% | 18 |
| 6 | `well.medieval` | 67 | 0.9% | 1 |
| 7 | `medieval.ale-brewhouse` | 55 | 0.7% | 1 |
| 8 | `cemetery.high_stone_wall` | 40 | 0.5% | 1 |
| 9 | `medieval.market-produce-stall` | 15 | 0.2% | 1 |
| 10 | `medieval.market-bread-stall` | 13 | 0.2% | 1 |
| 11 | `bridge.modular` | 13 | 0.2% | 1 |
| 12 | `medieval.village-chapel` | 9 | 0.1% | 1 |
| 13 | `cemetery.mourning_cloister` | 8 | 0.1% | 1 |
| 14 | `medieval.stone-cottage` | 8 | 0.1% | 1 |
| 15 | `medieval.lych-gate` | 8 | 0.1% | 1 |
| 16 | `medieval.churchyard-cross` | 8 | 0.1% | 1 |
| 17 | `object.towerMill` | 8 | 0.1% | 1 |
| 18 | `medieval.market-grain-table` | 7 | 0.1% | 1 |
| 19 | `object.waterMillLowBankDeepReverse` | 7 | 0.1% | 1 |
| 20 | `medieval.trade-hall` | 7 | 0.1% | 2 |
| 21 | `town-wall-part.wall` | 6 | 0.1% | 1 |
| 22 | `town-wall-part.gate` | 6 | 0.1% | 1 |
| 23 | `object.waterMillLowBankDeepForward` | 6 | 0.1% | 1 |
| 24 | `monastery.friary` | 5 | 0.1% | 1 |
| 25 | `medieval.permanent-town-gallows` | 5 | 0.1% | 1 |

## 出現都市数の多い順（1 都市に 1 棟でも目立つ建物の拾い上げ）

| 順位 | MV ファミリー | 出現都市 | 数 | 時代別の出現都市 |
| ---: | --- | ---: | ---: | --- |
| 1 | `house.polygon` | 8/8 | 4701 | lateMedieval 8/8 |
| 2 | `medieval.plain-stone-grave-marker` | 8/8 | 802 | lateMedieval 8/8 |
| 3 | `medieval.trade-workhome.workhome-standard.tailoring` | 8/8 | 324 | lateMedieval 8/8 |
| 4 | `medieval.trade-workhome.workhome-standard.shoemaking` | 8/8 | 163 | lateMedieval 8/8 |
| 5 | `medieval.trade-workhome.workhome-wide.weaving` | 8/8 | 106 | lateMedieval 8/8 |
| 6 | `medieval.trade-workhome.workhome-standard.furriery` | 8/8 | 73 | lateMedieval 8/8 |
| 7 | `medieval.trade-workhome.workhome-standard.leatherGoods` | 8/8 | 73 | lateMedieval 8/8 |
| 8 | `well.medieval` | 8/8 | 67 | lateMedieval 8/8 |
| 9 | `medieval.ale-brewhouse` | 8/8 | 55 | lateMedieval 8/8 |
| 10 | `cemetery.high_stone_wall` | 8/8 | 40 | lateMedieval 8/8 |
| 11 | `medieval.trade-workhome.workhome-wide.joinery` | 8/8 | 28 | lateMedieval 8/8 |
| 12 | `medieval.trade-workhome.workhome-wide.saddlery` | 8/8 | 28 | lateMedieval 8/8 |
| 13 | `medieval.market-produce-stall` | 8/8 | 15 | lateMedieval 8/8 |
| 14 | `medieval.market-bread-stall` | 8/8 | 13 | lateMedieval 8/8 |
| 15 | `medieval.village-chapel` | 8/8 | 9 | lateMedieval 8/8 |
| 16 | `cemetery.mourning_cloister` | 8/8 | 8 | lateMedieval 8/8 |
| 17 | `medieval.stone-cottage` | 8/8 | 8 | lateMedieval 8/8 |
| 18 | `medieval.lych-gate` | 8/8 | 8 | lateMedieval 8/8 |
| 19 | `medieval.churchyard-cross` | 8/8 | 8 | lateMedieval 8/8 |
| 20 | `medieval.market-grain-table` | 7/8 | 7 | lateMedieval 7/8 |
| 21 | `medieval.trade-workshop.dedicated-smithy` | 6/8 | 23 | lateMedieval 6/8 |
| 22 | `medieval.trade-workshop.dedicated-cooperage` | 6/8 | 21 | lateMedieval 6/8 |
| 23 | `medieval.trade-workshop.dedicated-horse-mill` | 6/8 | 16 | lateMedieval 6/8 |
| 24 | `bridge.modular` | 6/8 | 13 | lateMedieval 6/8 |
| 25 | `town-wall-part.wall` | 6/8 | 6 | lateMedieval 6/8 |
| 26 | `town-wall-part.gate` | 6/8 | 6 | lateMedieval 6/8 |
| 27 | `medieval.trade-workshop.dedicated-bakehouse` | 5/8 | 50 | lateMedieval 5/8 |
| 28 | `medieval.trade-workshop.dedicated-wet-tannery` | 5/8 | 48 | lateMedieval 5/8 |
| 29 | `medieval.trade-workshop.dedicated-metalwares` | 5/8 | 30 | lateMedieval 5/8 |
| 30 | `medieval.trade-workshop.dedicated-butchery` | 5/8 | 9 | lateMedieval 5/8 |

## 樹木

合計 281 インスタンス。

| 順位 | MV ファミリー | 数 | シェア | 出現都市 |
| ---: | --- | ---: | ---: | ---: |
| 1 | `tree.domestic-apple` | 195 | 69.4% | 3/8 |
| 2 | `tree.garden-parkland` | 55 | 19.6% | 8/8 |
| 3 | `tree.sacred-yew` | 30 | 10.7% | 8/8 |
| 4 | `tree.european-pear` | 1 | 0.4% | 1/8 |

## MV バリアント名の無いインスタンス

MV の採用表を通らずに描かれた部品（橋の繰り返し部材など）。

- `bridge-repeated-supports`: 440
- `pier-piles`: 36
- `bridge-repeated-bays`: 27
- `pier-bollards`: 20
- `ship-barge`: 16
- `ship-medium`: 14
- `ship-small`: 7
