# 全商品の需給・在庫・流通監査と皮革・獣脂の史料用途・時代別畜産方針（作業指針）

## 状態

- 2026-11-30 作成（調査完了・作業指針化）。
- 2026-12-01 更新: §4.2 の設計方式を **案3: ハイブリッド方式** で確定し、Phase 1 の詳細設計および実装・25 か月検証を完了した（[livestock-era-and-tech-hybrid.md](livestock-era-and-tech-hybrid.md) §11）。1300 年基準で獣脂供給が `123.4k→84.9k` / `125.5k→86.1k`（−31%）、腐敗が半減（−49〜−54%）、価格比が `0.32→0.49` / `0.28→0.39` へ改善した（需給はほぼ均衡したが目標帯 `0.6〜1.0` は下流の蝋燭工房資金制約により未達）。
- 2026-12-01 更新（Phase 2 実装・レビュー対応完了）: **Phase 2（農村自家留保による市場流入圧縮・高原料比率加工品の赤字デッドロック緩和・史料用途の追加）** の実装、レビュー修正、単体テスト、および 25 か月計測を完了した。農村の自家製ディップ蝋燭（`ruralTallowCandles: "homeDip"` 既定）、高原料比率加工品の在庫不足時限定スプレッド下限、および史料用途（成牛荷車油 `oxCartGreaseTallowKg`、成牛・成馬の農耕牽引具革 `farmHarnessLeatherPerHead`、造船グリージング `shipbuildingTallowPerTar`、縮絨石鹸 `fullingSoapBarrelsPerLot`、鞴革 `bellowsLeatherPerLot`）を導入し、留保分は `farmRetention` として商品収支台帳へ記録した。`world-2201` / `world-2203` の 25 か月計測では、農村留保により市場流入が縮んだことで獣脂腐敗量が `17.0k→5.4k` / `30.7k→8.6k`（−68〜−72%）・在庫が `54.0k→13.9k` / `61.0k→15.9k` へ減少した一方、市場供給に対する腐敗率は横ばい（20%→22% / 36%→36%）、`2203` の獣脂価格比は `0.39→0.32`、m25 の金庫 0 町比率は `8.97%→10.96%` / `5.34%→8.51%` へ悪化しており、工房側の資金・支出枠制約による `Boots`・`Leather Goods` 未充足は残課題として切り分けた。
- 2026-12-01 更新（Phase 3 実装・レビュー対応・残課題整理完了）: **Phase 3（全 5 項目）** の実装・レビュー修正・単体テスト追加（6 件）・25 か月計測（rev3）に加え、残課題のうち正本および長期整合を満たす 4 点（① `husbandry.ts` の `Camels` 文化タイプ判定、② `craftCredit.ts`・`production-generator.ts` の非食料カテゴリ運転資金リザーブ保護［`food` 除外］、③ `production-generator.ts` の `openRuralTownBudget` 市場内比例配分、④ `production-utils.ts` の森林・湿地採集品 `Resin`/`Medicinal herbs`/`Reeds` における価格連動採集努力）と単体テスト（3 件: `husbandry.test.ts`, `craftCredit.test.ts`, `production-utils.test.ts`）を追加し、`tsc --noEmit` および関連テスト全通過を確認した。なお、`Resin.value`・`TAR_CHARCOAL_PER_LOT`（正本 `goods-unit-scale.md` / `goods-physical-units.md` との整合維持）および `getEffectiveAnnualBreedingRate`（既存 §4.5 との二重管理・長期群れ縮退リスク回避）はレビュー指摘を受け取り消した。
- 前提: [sheep-target-setting.md](../sheep-target-setting.md) で 1300 年イングランド基準の羊頭数・羊毛輸出（`woolExport: "barterAndCoin"` 既定採用）まで完了。
- 次の作業: 変更をレビュー・コミットする。今後の発展課題としては、① 需要側の `openRuralTownBudget` 総枠（`ruralTownPaymentShare`）の史料再校正、② 非食用役畜の §4.5 需要上限（`getNonFoodDemandAbsorptionCapacity` / `MIN_NON_FOOD_DEMAND_CAPACITY_FRACTION`）の本質調査、③ 正本文書更新を伴う `Tar`/`Resin` 収率・価格の再設計、および ④ §6 の未確定事項を扱う。

---

## 1. 背景と計測条件

- [sheep-target-setting.md](../sheep-target-setting.md) §23 の3者比較（`barter` / `barterAndCoin` / `coin`）で、`coin` モード時に皮革（2.5〜3.7 倍）・獣脂（4.4〜19 倍）の輸出が大きく増加した。
- 羊毛流通の校正に用いた同一地図 2 枚で、全 228 商品について「過剰生産による在庫堆積」「需要不足・低流通」「逆ボトルネック（需要過多・供給不足）」を横断監査し、あわせて皮革・獣脂の史料上の適切な用途と、1300 年代と 1500 年代以降の家畜体格・脂肪歩留まりの時代差の扱いを整理する。

### 1.1 対象地図・条件

- 地図: `s2201-k2.8-opt2/world-2201.fmg`（実人口 752.7 万人、うち都市 103.3 万人 13.7%・農村 649.4 万人）、`s2203-k2.8-opt2/world-2203.fmg`（実人口 766.5 万人）。いずれも 25 市場すべて港市場。
- 設定: `harvestVariability: 0`, `sheepPerRuralPerson: 2.8`, `sheepTargetRange: "province"`, `horsePastureFeedShare: 0.6`, `woolExport: "barterAndCoin"`, `byproductExport: "staple"`（雨の揺れ・戦争・隊商襲撃オフ）。
- 参照データ:
  - 25 か月計測: `docs/analytics/raw/sheep-birth-20261130/basket-{2201,2203}-{barterV2,barterAndCoinV2,coinV2}.json`（2年目 = m13〜m24 の `annualBalance`・`prices`・`values`・`sinks`・`householdFlows`）。
  - 初期在庫（m0）および都市工房診断（m3 `productionDiagnostics`）: `world-2201.fmg` に対する 3 か月プローブで確認。

---

## 2. 全 228 商品の需給・在庫・流通監査結果（2年目: m13〜m24、seed 2201 / 2203）

228 品のうち、60〜63 品は近代工業品や非対象作物（`Aluminum`, `Steamship`, `LNG`, `Potatoes`, `Maize` 等）で活動 0（想定どおり）。残り 165〜168 品から異常・要検討項目を分類した。

### 2.1 腐敗設定があるが、2年目時点で在庫も大きく堆積し大量廃棄されている商品

`byproductKeepMonths = 12`・`byproductExcessSpoil = 0.1`（皮革は夏損耗 `summerHideLoss = 0.1` も併用）により長期的には定常上限で止まる設計だが、**羊・牛の頭数拡大（羊 8.1M→23.1〜23.7M 頭、牛 2.45M→4.05〜4.14M 頭）後の 2 年目時点では、まだ上限に達しておらず在庫が急増し続け、供給の 17〜48% が腐敗廃棄**されている。

| 商品 | 2年目供給 | 国内消費・加工 | 地図外輸出 | 腐敗廃棄 (`lost`) | 年間在庫増 (`stockChange`) | m12 → m24 市場在庫 | 価格比 (`P/V`) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| **Tallow（獣脂）** | 130.9k / 133.3k | 45.9k / 36.0k (35% / 27%) | 13.6k / 3.0k | **40.6k / 63.7k (31% / 48%)** | +31.0k / +30.7k | 54.6k→**81.1k** / 63.8k→**89.1k** | **0.30 / 0.27** |
| **Leather（皮革）** | 1,159k / 1,187k | 605k / 512k (52% / 43%) | 85.9k / 88.3k | **191k / 274k (16.5% / 23.1%)** | +275k / +309k | 351k→**589k** / 428k→**693k** | 0.62 / 0.56 |

- **`coin` モードで輸出が急増した理由**: `barter` / `barterAndCoin` では羊毛が返礼品 11 品（`STAPLE_RETURN_GOODS`）の受け入れ枠の 75〜94% を占有するため皮革・獣脂の輸出枠が狭い。`coin` では羊毛が返礼品枠を使わずに銀決済されるため、返礼品枠のすべてが皮革・獣脂へ開放され、余って腐敗していた分が一気に輸出へ流れた（皮革 `86k→212k` / `88k→325k`、獣脂 `13.6k→60.2k` / `3.0k→56.2k`）。

### 2.2 腐敗がなく、毎年在庫が積み上がっている商品

| 分類 | 商品 | 2年目供給 | 2年目消費 | m12 → m24 市場在庫 | 価格比 | 確認された原因 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| **豆類** | **Peas / Broad Beans** | 各 105k〜128k | 各 58k〜62k | 22k〜34k → **42k〜47k** (`stockChange` +37k〜65k) | 0.99 | 小麦・大麦・燕麦・ライ麦が均衡する中、豆類だけ収穫の約半分が余り毎年堆積 |
| **初期在庫滞留** | **Chicken（鶏）** | 2.5k〜4.8k | 1.4k〜1.5k | 160k〜179k → **159k〜179k**（消費の **111〜122 年分**） | 0.29〜0.32 | m0 時点で `167k` 配置され、[slaughter.ts](../../../src/extensions/economy/generators/slaughter.ts) が屠畜対象外としているため減らない |
| **採掘・林産・製粉** | **Stone（石材）** | 13.8k〜15.0k | 2.9k〜3.4k | 11.1k〜13.1k → **21.7k〜25.4k**（供給の 75〜81% 堆積） | 0.27 | 建設・治水消費に対し採掘が過大 |
| | **Charcoal（木炭）** | 2.6k〜7.4k | 1.0k〜1.4k | 2.1k〜8.1k → **4.1k〜13.9k**（供給の 62〜81% 堆積） | 0.28〜0.45 | 製鉄・鍛冶消費に対し生産が過大 |
| | **Flour（小麦粉）** | 8.5k〜8.7k | 0.45k〜1.1k | 8.0k〜8.5k → **15.9k〜16.0k**（供給の 87〜95% 堆積） | 0.56 | 製粉されるが `Bread` 生産が 0 で消費口が細い |
| **消費 0 / 極小の加工品** | **Spinning Wheel（糸車）** | 38〜329 | **0.0** | 364〜650 → **393〜940** | **0.25**（床） | 町工房が作るが通常消費ステップなし |
| | **Paper（紙）** | 214〜271 | **0.0** | 298〜358 → **515〜623** | **0.27** | 実験工房・技術指導のみで通常消費なし（`Books` 生産も年 33〜39 ロット） |
| | **Vinegar（酢）** | 22〜82 | **0.0** | 197〜212 → **214〜258** | 0.35〜0.38 | 病院・薬局の副資材のみで通常消費 0 |
| | **Pomace Wine（搾りかす酒）** | 324〜1,656 | 14〜58 | 388〜1,649 → **685〜3,246**（96〜97% 堆積） | 1.50 | 葡萄搾りかす副産物に対し需要極小 |
| | **Lime / Slaked Lime / Slag** | 9〜160 | 0〜28 | Lime **258〜262** / Slag **286〜288** / Slaked Lime **17〜29** | 0.28〜2.36 | 建設・製鉄消費に対し副産・焼成過多 |
| | **Preserved food（保存食）** | 837〜980（大半未売） | 2〜45 | **2,796〜3,091**（消費の 69 年分超） | 0.29〜0.30 | m0 初期在庫 906＋農村出荷に対し需要極小 |
| | **Dried Fruits（干し果物）** | 29〜50 | **0.0** | 32〜42 → **47〜89** | 1.47〜1.73 | 消費 0 のまま積み上がる |
| **造幣滞留** | **Silver Ingot（2203 のみ）** | 9,700 | 6,315（造幣） | 4,477 → **6,989** (+3,385) | 0.98 | `barterAndCoin` で流入した銀地金が造幣速度を上回り一時滞留 |

### 2.3 需要が薄く農村で 80〜99% が売れ残る商品（`ruralUnsold`）

| 商品 | 2年目供給 (2201 / 2203) | 国内消費 | 農家売れ残り | 備考 |
| --- | ---: | ---: | ---: | --- |
| **Horses / Camels** | 馬 11.4k〜11.5k / 駱駝 8.8k〜14.3k | 馬 40〜142 / 駱駝 9〜121 | **99%** | 役畜繁殖余剰の受け皿が軍・隊商・領主家計のみ（ブリテン地図の乾燥セルに駱駝が出現） |
| **Resin（樹脂）** | 1,916 / 2,055 | 7 / 18 | **98%** | 造船・防水等での消費接続が細い |
| **Madder / Woad（茜・大青）** | 茜 1,460〜1,899 / 大青 2,289〜2,360 | 茜 25〜62 / 大青 226〜319 | **80〜99%** | 染色布の生産規模に対し農村収穫が過大 |
| **Medicinal herbs / Reeds** | 薬草 1.7k〜1.9k / 葦 1.7k〜1.8k | 薬草 181〜183 / 葦 173〜225 | **86〜88%** | 薬局・葺き替え需要が小さい |
| **Chestnuts / Dates / Olives** | 栗 667〜1,045 / 棗 9〜94 / オリーブ 947〜1,321 | 栗・棗 **0** / オリーブ 48〜51 | **80〜100%** | 市場在庫にも滞留（オリーブ 617〜1,210、栗 279〜294） |
| **Alum / Slaves / Whales** | ミョウバン 74〜163 / 奴隷 59〜100 / 鯨 83〜142 | ミョウバン 0〜6 / 奴隷 **0** / 鯨 5〜18 | **52〜99%** | 需要・加工経路がほぼ未接続 |

### 2.4 1300 年に活動するが消費 0 の近代鉱産物

- **Crude Oil**（在庫 55.8）、**Natural Gas**（在庫 10.1）、**Silicon Ingot**（在庫 28〜36）、**Nickel Ingot**（在庫 11〜19）、**Cinnabar**（在庫 7.5）。
- [goods-generator.ts](../../../src/extensions/economy/generators/goods-generator.ts) の raw mineral 未ゲート方針（`"never gated"`）により採掘・製錬される一方、下流の精製所・合金鋼・水銀プラントが時代ロックされているため消費 0 で堆積。

### 2.5 需要はあるのに供給 0・極少で流通しない商品（逆ボトルネック）

- **Perry（洋梨酒）**: 需要 14.7k〜15.0k に対し供給 **0**（原料 `Pears` が地図上で 0）。
- **Clay（粘土）・Brick（煉瓦）**: 粘土は需要 **139k〜153k** に対し供給 **686〜875（充足率 0.5〜0.7%、価格比 3.00 天井）**、煉瓦は需要 194〜214 に対し供給 **0**。
- **Castile Soap（カスティーリャ石鹸）**: 需要 722〜818 に対し供給 **0**（オリーブ油供給が年 17〜24 と極小）。
- **Pewter / Copper Ingot / Tin Ingot**: 銅・錫の供給極少により白鑞は 0〜6 ロットのみ。
- **Galleon / Caravel / Sloop / Elephants / Volcanic Ash / Rubber / Stockfish**: 需要値が付いているが時代・地理上 0 供給。

---

## 3. 皮革と獣脂の構造診断と史料に基づく用途

### 3.1 現行モデル内の2つの構造要因

1. **屠畜時の獣脂歩留まりが 1300 年の生体重設定と乖離（+43% 過大）**
   - [sheep-target-setting.md](../sheep-target-setting.md) §11 で 1300 年の家畜生体重を牛 `177 kg`・羊 `20 kg` に引き下げたが、[slaughter.ts](../../../src/extensions/economy/generators/slaughter.ts) の `LIVE_KG_PER_HEAD` はこれを参照せず、[winterSlaughterPolicy.ts](../../../src/extensions/economy/generators/winterSlaughterPolicy.ts) のスコットランド基準（牛 `255.7 kg`・羊 `27.2 kg`）を固定使用している。
   - この不一致だけで獣脂の総産出が **142.5k 樽 → 本来 99.6k 樽（+43%）**、市場流入が **131k 樽 → 本来 ~86k 樽（+45k 樽）** へ膨張しており、現在の腐敗量（41k〜64k 樽）の大半を説明できる。

2. **既存の下流製品（靴・革の品・獣脂蝋燭・石鹸）の需要は十分だが、生産が半分で止まっている**
   - 2年目（2201 / 2203）の需要充足率:
     - `Boots`: 需要 378k〜385k に対し生産 226k / 197k（**60% / 51%**、在庫は 12 日分のみ）
     - `Leather Goods`: 需要 378k〜385k に対し生産 186k / 140k（**49% / 36%**）
     - `Tallow Candles`: 需要 75.5k〜77.0k に対し生産 34.4k / 26.4k（**46% / 34%**）
     - `Soap`: 需要 880 / 814 に対し生産 678 / 436（**77% / 54%**）
   - 皮革の既存国内需要（`Boots` 755k + `Leather Goods` 378k + 馬具等 6k ＝ **約 1,140k 枚**）はすでに供給（1,159k〜1,187k 枚）の **98%** に達する。獣脂も 1300 年体重へ直せば、既存需要（蝋燭 76k + 革仕上げ 21k + 石鹸 1k ＝ **約 98k 樽**）が市場供給（~86k 樽）を上回る。
   - m3 工房診断では原料不足・職人不足ではなく、町の運転資金不足（`execution | funds`: 137〜151 町）、採算・優先順位落ち（`profitability` / `ranking`）、および農村の町支出枠（`openRuralTownBudget`）の競合が主因だった。

### 3.2 史料（1300 年前後の中世イングランド・北西欧）に基づく用途対比

#### 獣脂（Tallow）
- **実装済み**: 獣脂蝋燭（町＋農村 `1 kg/人・年`、[candle-demand.md](../candle-demand.md)）、革の仕上げ（`curryingTallowKgPerHide = 2 kg/枚`、[currying-tallow.md](../currying-tallow.md)）、町の軟石鹸（`Soap`）、農家の自家留保（羊の疥癬塗り薬 `0.03 kg/頭`・馬の荷車油 `1 kg/頭`、[tallow-supply-and-farm-uses.md](../tallow-supply-and-farm-uses.md)）。
- **未実装・過小な史料用途**:
  1. **造船・船底の塗装・保守（Graving / Tallowing）**: 14 世紀イングランド財務府会計（Exchequer K.R. Particular Accounts: サウサンプトン・ニューカッスル・ロンドンの王立ガレー船・コグ船建造記録）では、船底の防水・フナクイムシ対策としてタール・ピッチ・樹脂に獣脂を混ぜて塗布し、進水台の滑剤や麻縄の防水にも獣脂を大量購入。現行の造船は獣脂消費 0。
  2. **農村の自家製ディップ蝋燭（農家による直接留保）**: 史料では農村世帯は屠畜時の獣脂から自宅で蝋燭を浸して作っていた（[byproduct-history.md](../byproduct-history.md) §2.2）。現行では農村分も都市工房と町の資金を経由するため半分しか作られず余剰が腐敗している。自家羊毛・羊の塗り薬と同じ自家留保経路にすれば都市資金ボトルネックを回避できる。
  3. **毛織物の縮絨・羊毛洗浄用石鹸（Fulling / Wool Scouring）**: 中世イングランドでは獣脂と木灰（カリ）から煮出した軟石鹸が羊毛の脱脂・縮絨・染色前処理に使われた（14 世紀都市ギルド規約で蝋燭屋と石鹸屋の獣脂競合が規定）。現行の `Soap` 需要は町の個人衛生のみ（年 814〜880 樽）で、毛織物工程の消費は 0。
  4. **役牛の荷車・水車／風車の軸受潤滑（*Unctum*）**: 荘園会計簿（ウィンチェスター司教領、ウェストミンスター修道院 Morden 等）では、馬だけでなく役牛の荷車・鋤や水車・風車の木製歯車・軸受に獣脂を定期計上。現行の `getFarmTallowNeed()` は成馬のみを数え、牛（410 万頭）や水車分が未計上。

#### 皮革（Leather / Hides）
- **実装済み**: 靴（`Boots`、町＋農村 `1 足/人・年`、[leather-uses.md](../leather-uses.md)）、日用革製品（`Leather Goods`、靴革の 0.5 倍）、軍・隊商・領主の馬具（`Harnesses`）、武具（`Arms`）、製本（`Books`）、夏損耗（肥料・膠の代替）。
- **未実装・過小な史料用途**:
  1. **農耕・荷役用の牛具・馬具（Agricultural Draft Harnesses）**: 現行 `Harnesses` は年 269〜272 ロット（皮革約 5,400 枚、総供給の 0.5% 未満）で軍・隊商・領主のみ。農村の役牛（410 万頭）・農耕馬（120 万頭）の牽引具（首輪・引き革・手綱・荷鞍）が未計上。
  2. **鍛冶・製鉄・造幣局の鞴（Bellows）**: 塊鉄炉（bloomery）・鍛冶場・武具工房・王立造幣局の大型送風鞴は厚い牛革・子牛革の消耗品だったが、現行の製鉄・鍛冶・造幣は皮革消費 0。
  3. **羊皮紙・ヴェラム（Parchment / Vellum）と行政・教会・製本需要**: エドワード 1 世期（1300 年頃）は王室財務府・特許状・荘園裁判記録・修道院書写室の急拡大期で、羊・山羊・子牛皮の羊皮紙と木板装丁用牛革を大量消費（現行 `Leather` は牛皮のみ生成し、`Books` の革消費も年 0.8 枚未満）。
  4. **中世ターンシューズの実消耗と修繕革（Cobbling）**: ヨーク（Coppergate）・ロンドン河岸の発掘（Grew & de Neergaard 1988, Mould et al. 2003）では薄底ターンシューズの摩耗が早く、成人年 1.5〜2 足相当＋張り替え底革を消費。現行は保守的な `1 足/人・年` のうえ資金制約で実質 `0.5〜0.6 足/人・年` に留まる。
  5. **鞣し工程の仕掛在庫（15〜18 か月）**: オーク樹皮による植物鞣しは 15〜18 か月を要するため、市場在庫が半年〜1 年分あること自体は史料的に自然。問題なのは靴・革の品の需要が半分未充足のまま年 19〜27 万枚が腐敗廃棄されている点。

---

## 4. 家畜体重・脂肪歩留まりの時代差の扱い（プリセット vs 畜産・肥育研究）

### 4.1 史料時代の混在

現行の獣脂・枝肉関連の定数は、**1500〜1800 年代のイングランド・スコットランド史料**（近世の大型化・肥育後）を基準に校正されている一方、[sheep-target-setting.md](../sheep-target-setting.md) §11 で導入した牧草必要量の体重設定は **1300 年代の中世イングランド史料**（小型・痩身）を基準にしている。

| 項目 | 1300 年代（中世盛期） | 1500〜1700 年代（近世・肥育後） | 現行コードの状態 |
| --- | --- | --- | --- |
| 羊の生体重 | 約 20 kg（La Poutré 2017 / Thomas ほか骨計測） | 約 32 kg（1600 年頃は 1300 年より +60%、Broadberry ほか） | 牧草は `20 kg`、屠畜獣脂は `27.2 kg` 固定 |
| 牛の生体重 | 約 177 kg（同上、雄牛約 390 lb） | 約 255〜350+ kg（スコットランド基準〜18 世紀） | 牧草は `177 kg`、屠畜獣脂は `255.7 kg` 固定 |
| 獣脂率 (`tallowLiveWeightShare`) | 冬の根菜なく痩身（Rogers: 脂は高価な希少品） | 肥育牛 4.6%・肥育羊 6.0〜7.5%（Lawes & Gilbert 1859）→ 煮出し後 `0.029`〜`0.05` | 既定 `0.029`（近世痩せ〜肥育の中間） |
| 履物消費 (`footwearPairsPerPerson`) | 中世 `1` 足/人・年 | 近世 `2` 足/人・年（Gregory King 1690 年代） | すでに時代連動あり（中世 1 / 近世 2） |
| 獣脂蝋燭 (`candleKgPerPerson`) | 中世 `1` kg/人・年（仮値） | 1711 年イングランド課税 `2.6` kg/人・年 | 既定 `1` kg 固定 |

### 4.2 設計方式の比較検討

地図を任意の西暦・時代からスタートし、かつ時間経過で技術が進展する FMG の構造を踏まえ、以下の 3 方式を比較する。

| 方式 | 仕組み | 長所 | 留意点・課題 |
| --- | --- | --- | --- |
| **案1: 西暦・時代別プリセット切替** | [economyPresets.ts](../../../src/simulation/economyPresets.ts) に `england_1300`（小型・低脂肪）と `england_1500` / `early_modern`（中型・肥育済み）等を用意し、地図開始西暦に応じて家畜体重・屠畜歩留まり・`tallowLiveWeightShare`・蝋燭/履物消費を一括切替する | 実装が簡潔で検証しやすい。1300 年と 1500 年代の史料校正をそれぞれ独立に再現できる | 1300 年スタートで数世紀プレイしても家畜が大型化・肥育しない |
| **案2: 畜産・肥育研究による動的成長** | 1300 年代基準を初期値とし、国家の農業・畜産技術（既存の `fourCourseRotation`［四輪作・冬根菜・クローバー、[technologyProgress.ts](../../../src/generators/technologyProgress.ts)］や新設の「選択的品種改良・肥育畜産」ノード）の習得段階（`demonstrated` / `adopted` / `diffused`）に応じて、生体重・枝肉・脂肪率を段階的に引き上げる | 歴史的な農業革命（冬飼料確保→越冬肥育→体重・脂・肉・羊毛の増大）がゲームプレイとして自然につながる | 開始時点で 1500 年代や近世を選ぶ場合に、技術初期状態と整合させる設計が必要 |
| **案3: ハイブリッド（開始西暦プリセット × 研究進展）【推奨候補】** | **開始西暦（Historical period / プリセット）を開始時の下限**とし（例: 1300 年代は牛 177 kg・羊 20 kg、1500〜1600 年代は中近世体重）、プレイ中の**畜産・肥育研究（四輪作・冬根菜・品種改良）の習得で上位段階へ引き上がる**。[bridge-skew-policy.md](../bridge-skew-policy.md) の「開始時代を下限とし技術習得で引き上がる」方針と一貫 | 1300 年スタートと 1500 年スタートの双方で史料どおりの校正を保ちつつ、長期プレイでの畜産発展も再現できる | プリセット値と技術補正の合成規則（乗算／下限保証）を1か所のポリシー関数へ一本化する必要がある |

### 4.3 体重・脂肪の増加に伴う必須の連動チェック

- **牧草・冬飼料との連動**: [livestockFeedPolicy.ts](../../../src/extensions/economy/generators/livestockFeedPolicy.ts) では 1 頭の年間必要乾物量が `体重 × 0.025 × 365` で決まる。体重が増えると必要牧草面積も比例して増えるため、**冬の根菜飼料・クローバー牧草（四輪作 `fourCourseRotation` の飼料生産増）や草地収量増とセットで引き上げないと、せっかく品種改良しても牧草地上限で頭数が減ってしまう**。
- **屠畜出力の一本化**: [slaughter.ts](../../../src/extensions/economy/generators/slaughter.ts) の獣脂（`LIVE_KG_PER_HEAD`）と肉（`MEAT_KG_PER_HEAD`）、および [herdDiet.ts](../../../src/extensions/economy/generators/herdDiet.ts) の食用肉量が、共通の「時代＋技術で決まる家畜生体重・歩留まりポリシー」を読む形へ統一する。

---

## 5. 作業指針（フェーズ別の優先順位）

### Phase 1: 家畜生体重・屠畜歩留まりの一本化と時代／研究設計（完了・2026-12-01）

1. **方式決定（完了）**: §4.2 の **案3（ハイブリッド方式）** を採用し、詳細設計を [livestock-era-and-tech-hybrid.md](livestock-era-and-tech-hybrid.md) に確定した。
2. **屠畜モデルの体重連動（完了）**: `slaughter.ts`・`herdDiet.ts`・`winterSlaughter.ts` の 18 世紀固定値を廃止し、`livestockBodyPolicy.ts` へ一本化した。
3. **時代別プリセット／畜産・肥育研究の実装（完了）**: `livestockHusbandryPolicy.ts`・`fourCourseRotation` 待機年数・`selectiveLivestockBreeding`（Era 4）・市場施肥ストック連動（Tier 2→3）・世代交代レート上限・`england_1600` プリセット・牧草倍率/四輪作冬根菜/干草労働補正・羊毛・時代別履物/蝋燭需要を実装。
4. **検証（完了）**: `world-2201` / `world-2203` で 25 か月計測し、Tier 0 で獣脂供給 −31%（需要とほぼ均衡）・腐敗 −49〜−54%・価格比 `0.39〜0.49` へ改善（目標帯 0.6〜1.0 は未達）、`england_1600`（Tier 1）での安定稼働、および四輪作・世代交代平滑化・化学肥料の実経路検証を確認した（詳細: [livestock-era-and-tech-hybrid.md](livestock-era-and-tech-hybrid.md) §11）。

### Phase 2: 皮革・獣脂の農村留保経路・採算デッドロック緩和・史料用途の追加（実装済み・2026-12-01、工房側制約は残課題）

1. **農村留保経路の分離と高原料比率加工品のデッドロック緩和（実装済み）**:
   - 3 か月・2 か月診断プローブにより、`Tallow Candles`（452 件）・`Leather Goods`（257 件）で往復スプレッド（`MARKET_MARGIN = 0.1`）と販売税により在庫 0 でも赤字判定（`planning|profitability`）になる現象と、農村の獣脂蝋燭代（月 ~23k）が農村町支出枠上限（70%）を圧迫していた原因を確認した。
   - **農村の自家製ディップ蝋燭**（`ruralTallowCandles: "homeDip" | "townWorkshop"`、既定 `"homeDip"`）を `marketSettings.ts`・`economyPresets.ts`・`footwearDemand.ts`・`craftDemandCalibration.ts`・`slaughter.ts`・UI/i18n に実装。農村分の獣脂蝋燭を都市資金・農村町支出枠から分離し、農家の自家留保経路へ移行した（なお、`homeDip` の留保はその月の屠畜獣脂が上限であり、繰り越しや家畜の少ない市場での町工房フォールバックは未実装）。
   - **高原料比率加工品の採算デッドロック緩和**: `marketPricing.ts`・`markets-generator.ts` で、原料比率が `NARROW_MARGIN_MATERIAL_SHARE = 0.65` 以上かつ在庫不足（`stock < demand`）の加工品に限り、標準の天井（`baseValue * PRICE_CEILING_FACTOR`）と `relaxMarketPrice` 平滑化を維持したまま往復スプレッド＋税バッファ（`NARROW_MARGIN_TOLL_BUFFER = 1.1`）を下限とした。
2. **史料に基づく新規用途の追加と台帳整備（実装済み）**:
   - **農家自家留保と台帳記録**: `slaughter.ts` に成牛（雌牛含む繁殖・老牛）の荷車・鋤潤滑（`oxCartGreaseTallowKg`、既定 `0.15 kg/頭・年`）および成牛・成馬の農耕牽引具・修繕革（`farmHarnessLeatherPerHead`、既定 `0.02 枚/頭・年`）を追加。留保分は `farmRetention` カテゴリ（`source` / `sink` 対）として `goodsBalanceLedger` / `goodsAnnualBalance` へ記録し、`leatherByMarket` も留保分を含めた全屠畜牛皮を計上して鞣し職人雇用を維持した。
   - **市場・工房側の任意補助消費（すべて Simulation settings 露出）**: ① 造船の船底塗装獣脂（`shipbuildingTallowPerTar`、既定 `0.5×Tar`、`markets-generator.ts`）、② 毛織物縮絨・洗浄用軟石鹸（`fullingSoapBarrelsPerLot`、既定 `0.02 樽/ロット`、`byproductAuxUses.ts` + `production-generator.ts` + `townSoap.ts` の床連動）、③ 製鉄・鍛冶の鞴革（`bellowsLeatherPerLot`、既定 `0.05 枚/ロット`・`Iron Ingot`/`Steel` は `0.4×`、`byproductAuxUses.ts` + `production-generator.ts`）。
   - ※羊皮紙・ヴェラム（羊・山羊皮の産出追加）は将来検討として据え置き。
3. **検証結果（`world-2201` / `world-2203`, 25 か月・2 年目計、rev2）**:
   - **獣脂**: 市場流入 `84.9k→24.6k` / `86.1k→23.8k`（`farmRetention` `72.0k` / `74.2k` 樽を農家直接消化）、腐敗量は `17.0k→5.4k` / `30.7k→8.6k`（−68〜−72%）、m24 在庫は `54.0k→13.9k` / `61.0k→15.9k` へ減少。ただし**市場供給に対する腐敗率は 20%→22% / 36%→36% と横ばい**（減少の主因は農村留保による市場流入圧縮）、価格比は `2201` で `0.49→0.55` だが `2203` で **`0.39→0.32` へ低下**した（都市 `Tallow Candles` は在庫 26〜32・価格比 `0.95〜1.18`）。
   - **皮革**: 市場流入 `1,059k→993k` / `1,081k→1,014k`（`farmRetention` `60.0k` / `61.1k` 枚）、腐敗 `182k→155.8k` / `258k→241.2k`、価格比 `0.69→0.96` / `0.56→0.69`。ただし年間在庫増（`+212k` / `+256k`）は継続しており、加工投入 `recipeInput`（`552.6k` / `470.6k`）や `Boots`（`209.2k` / `180.9k`）・`Leather Goods`（`165.1k` / `132.4k`）の工房生産は監査時比で増加しておらず、**工房側の資金・農村町支出枠ボトルネックは未解消**。
   - **追加史料用途の実消費（2 年目）**: 造船グリージング `2` / `2` 樽、縮絨石鹸 `3` / `2` 樽、鞴皮革 `110.6` / `75.7` 枚（いずれも補助用途として小規模に稼働）。
   - **マクロ副作用・全商品確認**: 羊毛輸出（`4,318` / `4,372`、価格比 `0.65` / `0.64`）および全 247 商品の価格上限（`P/V > 3.01` は 0 件、過剰在庫品の値下がり阻害なし）は維持された一方、**m25 の金庫 0 の町比率（`emptyTownShare`）は Phase 1 Step 2 の `8.97%` / `5.34%` から `10.96%` / `8.51%` へ +2.0〜+3.2 ポイント悪化**した（農村蝋燭が町工房を通らなくなったことによる町収入減の影響）。
   - 全量出力（Git 管理外 `docs/analytics/raw/phase2-20261201/`）の SHA-256:
     - `phase2-rev2-2201.json`: `043107420a535465f443973807ed2ce2f88990add1ca73e9b9da1bb3d6b41dcc`
     - `phase2-rev2-2203.json`: `06855692e9d839fe7ddea6be9d8bd25f639aede59ef6d0c7b21021191defa993`

### Phase 3: その他過剰堆積・低流通商品の整理（実装・レビュー対応・検証完了・2026-12-01）

全 5 項目の原因を特定し、実装・レビュー修正・単体テスト追加および `world-2201` / `world-2203` の 25 か月計測（rev3）で検証を完了した。

1. **豆類（`Peas` / `Broad Beans`）の毎年 +50% 堆積（実装済み）**:
   - **原因**: `foodProduction.ts` が醸造穀物分（`annualBrewingGrain`）を含む買付枠を全作物一律に適用し、さらに豆類の収穫月が遅れるため非醸造の豆類が穀物専用消費（醸造・製粉・飼料・輸出）で空いた穀倉枠を埋め戻していた。また `livestockFeed.ts` の `feedGrain()` が `Oats` → `Barley` → `Peas` → `Broad Beans` の固定順で消化していた。
   - **対策**: `foodProduction.ts` で市場の年間作付シェア（`annualCropWeightByGood`）を用い、食料・流出枠は全作物へ、醸造枠は `BREWING_GRAINS` のみへ配分した作物別目標在庫との差分で買い付けるよう修正。`livestockFeed.ts` の `feedGrain()` を在庫比例消費へ変更。
   - **結果（rev3）**: `Peas` `11.4k→10.9k` / `13.7k→12.3k`、`Broad Beans` `11.2k→10.7k` / `13.3k→11.6k`（旧 `22k〜34k → 42k〜47k` から完全定常化、価格比 `1.20` / `1.29`）。
2. **初期在庫滞留（`Chicken` 167k・`Preserved food` 906→3,091）（実装済み）**:
   - **原因**: `Chicken` は実人口ベースで月 167k 羽供給される一方、消費が未スケール人口（~200/月）のみで価格も未校正（`value: 1`）。`Preserved food` は `craftDemandCalibration.ts` で生産枠のみ設定され `householdPurchase: true` が欠落し、農村側 `getCellPreservedFoodExportDemand` も下限 `0.25` で押し込み続けていた。
   - **対策**: `Chicken` の基準価格を 1300 年イングランド史料（~1.5d/羽 ≒ 肥育羊 `0.17` の 1/12）の `value: 0.015` へ校正し、`priceElasticity.ts` の `roundMarketPrice()` で低価格帯（`< 0.2`）を小数 4 桁丸めとして量子化固着を解消。`foodProcessingLedger.ts`（`drawTownYardBirdDemand`）と `markets-generator.ts`（`yardBirdDemand`）へ都市家計消費・需要を接続。`Preserved food` に `householdPurchase: true` を追加し、`getCellPreservedFoodExportDemand` の下限を `0` に変更。
   - **結果（rev3）**: `Chicken` は供給・消費 `1,604k/1,604k`・`1,474k/1,474k`、在庫 `5.2→10.9` / `9.9→9.9`（価格比 `1.27` / `1.29`）。`Preserved food` は供給・消費 `8.9k/8.9k`・`7.6k/7.6k`、在庫 `1.6k→1.6k` / `1.6k→1.5k`（価格比 `0.54` / `0.57`）。
3. **極端な逆ボトルネック（`Clay` 充足率 0.5%・`Brick` 0）と製粉滞留（`Flour` 90% 堆積・`Bread` 0）（実装済み）**:
   - **原因**: `Ceramics` の `annualLotsPerPerson: 0.15`（1 人年 60 kg 陶器＝240 kg 粘土）が過大で Phase 1a が全粘土を独占し、`Clay` 自体も散布セルのみ（~700/年）だった。`Flour` は `settleMilling()` が在庫上限なしで毎月フル製粉していた（`Bread` は `recordCarcassAndBreadWork` で合成サービス雇用とする設計）。
   - **対策**: `craftDemandCalibration.ts` の `Ceramics` を `0.005` wain/人・年（1 人年 2 kg・1 世帯年 10 kg）へ適正化、`goods-generator.ts` の `Clay` に湿地限定の自然採取（`biomeOutputByTag: { wetland: 0.15 }`）を追加（新町ボーナス割当 `assignBiomeProduct` からは除外して副作用を防止）。`millCapacity.ts` の `settleMilling()` に現地製粉能力 3 か月分の在庫上限（`mills * FLOUR_STOCK_CAP_MONTHS`）を導入。
   - **結果（rev3）**: `Clay` 価格比は `3.00` 天井から `2.58` / `2.18` へ低下し、`Brick` 生産が `0 → 38.6` / `21.2` へ回復（`Ceramics` は `1.8k/1.6k`・`1.5k/1.7k`）。`Flour` 在庫は `15.9k〜16.0k → 2.8k→2.9k` / `2.6k→2.7k` へ定常化（P/V `0.65` / `0.68`）。
4. **消費口 0 の加工品と過大採掘・林産（実装済み）**:
   - **対策**: ① `production-generator.ts` の `buildRemainingCalibratedLots` で `fixtureLotsPerMonth` 系（`Paper`, `Lime`）にも `calibratedReserveFactor` を適用、② Phase 2 で未較正の加工品かつ低価格（`P/V <= 0.5`）・在庫 `>= 2` の過剰生産を抑制、③ `settlePomaceWineMarketProcessing` の在庫上限を市場人口に応じた家計ピケット需要 3 か月分（`POMACE_WINE_ANNUAL_LOTS_PER_PERSON = 0.01`）とし、`foodProcessingLedger.ts`（`drawSecondaryPreservedFoodDemand`）へ `Pomace Wine`・`Dried Fruits` 家計消費を接続、④ `quarryOperations.ts`（`getQuarryHiringShare` は下限 `MINE_MIN_HIRING_SHARE = 0.25` のスケルトン雇用を維持して 1 年完全停止振動を防ぎつつ、月次 `produceMonth` で価格床停止）と `basicEmployment.ts` 連携による `Stone` 過大採掘抑制、⑤ `smelterOperations.ts` で価格床時の過剰 `Slag` を `smelterSupply` / `spoilage` の対で台帳記録しつつ廃棄。
   - **結果（rev3）**: `Stone` `153→189` / `642→253`（旧 `21.7k〜25.4k`、P/V `0.85` / `0.78`）、`Paper` `149→171` / `135→150`、`Lime` `60→66` / `70→67`、`Spinning Wheel` `277→282` / `192→199`、`Slag` `81→93` / `75→85`（供給/消費+廃棄 `155/143`・`146/136`）、`Pomace`・`Pomace Wine`（`1.2k/1.8k`・`413/413`）・`Dried Fruits`（`111/111`）はいずれも m24 在庫 `0.0`（全量消化）。`Charcoal` はタール副産物の直書き廃棄撤去により `6.2k→9.2k` / `3.4k→4.9k`（P/V `0.64` / `0.70`）と緩増（旧 `13.9k` よりは圧縮）。
5. **農村売れ残り品と未ゲート近代鉱産物（実装済み）**:
   - **対策**: ① `src/data/perennialCrops.ts` と `viticulture.ts` に冬期最寒月気温チェック（`minWinterTemperatureC`: `Olives` 3℃ / `Dates` 8℃）を追加し、`Madder` 面積を `0.0004 → 0.0001` ha/人へ適正化、② `husbandry.ts` で `Camels` を砂漠・遊牧ステップ（フタコブラクダ維持）または温暖乾燥（`temp >= 14`℃）へ限定、③ `goods-generator.ts` の `Chestnuts` に `demandCoverage: { food: 0.5 }` を付与、④ `mineOperations.ts` の `getMarketPriceRatio()` を `priceLevel` 考慮へ修正（注: 貨幣供給モード下の既存鉱山雇用率・製錬所売れ残り判定にも共通適用される）し、`produceMonth()` に価格床停止と近代鉱産物（`Crude Oil`, `Natural Gas`, `Nickel`/`Silicon`/`Chromium`/`Molybdenum`；史料上中世用途のある `Cinnabar` は除外）の需要 0 時 1 単位サンプル上限を導入、⑤ `smelterOperations.ts` で共有定数 `MODERN_ALLOY_COMMODITIES` の需要 0 / 売れ残り共産製錬をスキップ。
   - **結果（rev3）**: `Olives`・`Dates` は `0.0` / `0.0`、`Madder` 売れ残り `344` / `441`、近代鉱産物在庫は `Crude Oil` `5.8` / `0.0`・`Natural Gas` `3.5` / `0.0`・`Silicon Ingot` `6.3` / `5.8`・`Nickel Ingot` `7.1` / `10.4`（中世用途を戻した `Cinnabar` は `7.4` / `0.0`）。なお `Camels` は `coldSteppe` バイオームが `nomadic` タグを持つためブリテン地図で売れ残り `13.5k` / `8.7k` が再出現しており、今後の農村売れ残り整理でバイオームタグではなく文化タイプ（`cultureType === "Nomadic"`）判定への見直し対象とする。
   - **単体テスト追加**: 豆類の醸造枠非埋め戻し（`foodProduction.test.ts`）、`feedGrain` の在庫比例消費（`livestockFeed.test.ts`）、`Flour` 在庫上限（`millCapacity.test.ts`）、近代鉱産物 1 単位サンプル上限（`mineOperations.test.ts`）、採石場雇用率・価格床停止（`quarryOperations.test.ts`）、最寒月気温による除外（`viticulture.test.ts`）を追加し、関連 13 ファイル（317 テスト）および `tsc --noEmit` の全通過を確認。
6. **残課題整理・マクロ副作用・全量出力（rev3 基準 + 追加修正）**:
   - **追加修正（レビュー反映済み）**: ① `husbandry.ts` の `Camels` 判定をセル文化タイプ（`Nomadic` / `Desert`）へ変更（単体テスト: `husbandry.test.ts` 1 件）、② `craftCredit.ts`（`getCraftMonthlySpend`）・`production-generator.ts`（`fillDemandFromMarket`）で非食料カテゴリから 1 か月分の工房運転資金リザーブを保護（`food` 除外、単体テスト: `craftCredit.test.ts` 1 件）、③ `production-generator.ts`（`fillBurgsDemand` / `fillDemandFromMarket`）で `openRuralTownBudget` を市場内の全町・全農村購入品目（`Boots`/`Candles`/`Leather Goods`）へ比例配分（購入側も `Math.min(stock, ruralUnits)` で事前集計と一致）、④ `production-utils.ts`（`getGatheredForageEffort`）で森林・湿地採集品（`Resin`/`Medicinal herbs`/`Reeds`）の採集努力を `PRICE_FLOOR_FACTOR = 0.25` 基準で価格連動（下限 5%、ライブ・プレビュー共通適用、単体テスト: `production-utils.test.ts` 1 件）。※採集努力が低下する市場では売れ残りだけでなく採集量・売上量も縮小する。
   - **取り消した試案（レビュー指摘により HEAD 復元）**: `Resin.value` 変更・`TAR_CHARCOAL_PER_LOT` 5% 化（正本 `goods-unit-scale.md` / `goods-physical-units.md` との整合優先）、`faunaPopulation.ts` の `getEffectiveAnnualBreedingRate`（既存 §4.5 との二重管理・長期群れ縮退リスク回避）。
   - **単体テスト追加内訳（計 9 件）**: Phase 3 本体 6 件（`foodProduction.test.ts`, `livestockFeed.test.ts`, `millCapacity.test.ts`, `mineOperations.test.ts`, `quarryOperations.test.ts`, `viticulture.test.ts`）＋残課題整理 3 件（`husbandry.test.ts`, `craftCredit.test.ts`, `production-utils.test.ts`）。
   - **参考計測（Git 管理外 `docs/analytics/raw/phase3-20261201/`）の SHA-256**:
     - `phase3-rev3-2201.json`（Phase 3 本体）: `05273cafc66d96e62235a1eb992f6bb927eef6cd5e0270b6aacf0dacd7d1324b`
     - `phase3-rev3-2203.json`（Phase 3 本体）: `6782566ae4e39446f5820b2380f38d35c3c9b39e7294299fb5d3edf6980e89df`

---

## 6. 未確定事項・確認すべき史料

1. **1300 年代 vs 1500〜1600 年代の家畜体格・脂肪率の史料**:
   - 1500 年代のイングランドにおける牛・羊の標準生体重と枝肉・獣脂率（Thomas ほかの動物考古学データ、Broadberry et al. 2010、Clark 1991、Rogers の 16 世紀価格との照合）。
2. **畜産・肥育研究のノード構成**:
   - 既存の `fourCourseRotation` に体重・脂肪補正を紐づけるか、中世後期〜16 世紀の「牧草囲い込み・肥育畜産」と 18 世紀の「選択的品種改良（Bakewell 等）」の 2 段階ノードを設けるか。
3. **造船獣脂・農耕牛馬具・鞴の定量史料**:
   - 船 1 隻あたり年間グリージング獣脂量、役牛・農耕馬 1 頭あたり年間革具消耗、鍛冶・製鉄炉 1 基あたり年間鞴革消耗の目安。
4. **羊・山羊皮の扱い**:
   - 現在 `Leather` は牛皮のみ（`Cattle: 1`）。羊皮（年間 840 万頭屠畜）を羊皮紙や手袋・裏革として扱うかどうかは、皮革の下流消化が整った後に判断する。
