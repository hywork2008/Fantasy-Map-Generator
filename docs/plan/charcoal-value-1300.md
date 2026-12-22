# 木炭の値と、製錬・鍛冶の木炭の量（Charcoal Value 1300）

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-20 |
| 状態 | 判断 14・15 を案 A で実施（2026-12-20、[charcoal-iron-20261220.md](../analytics/charcoal-iron-20261220.md)）。ほかの金属と鍛冶・火薬の史料と案（§2.3・§2.4・§4.3）、判断 16〜20 を追加し、案 A で実施・計測（2026-12-21、[metal-charcoal-20261221.md](../analytics/metal-charcoal-20261221.md)）。判断 21・22 を案 A で実施・計測（[price-basis-20261221.md](../analytics/price-basis-20261221.md)） |
| きっかけ | [castle-valuation-from-materials.md](castle-valuation-from-materials.md) §9.4 の判断 10（案 A：史料から外れた品を `Charcoal` から1品ずつ直す） |
| 関連 | [lime-fuel-prices-1300-20261220.md](../analytics/lime-fuel-prices-1300-20261220.md) §2.4、[farm-labour-calibration.md](farm-labour-calibration.md) §14〜§15（製錬の木炭と `SMELTED_METAL_REPRICING`）、[iron-uses-1300.md](iron-uses-1300.md)、[tools-iron-1300.md](tools-iron-1300.md) |

## 1. 問題

- 木炭（`Charcoal`、50 kg の袋）の値は3で、1300年ごろのイングランドの値段の約50〜90倍である。材料の Wood（1袋に 0.0385 pile ≒ 0.04 SP、`CHARCOAL_WOOD_PER_LOT`）の約78倍で、ゲームの中でも合わない。
- 一方、製錬・鍛冶が使う木炭の**量**は史料の1〜2桁少ない。製錬は鉱石1 t に1袋（`smelterOperations.ts` の `CHARCOAL_PER_ORE_TON = 1`）で、史料では鉄1 t に木炭約5.3 t（106袋）。値の高さが量の少なさを埋めている。
- このため、値だけを下げると製錬の燃料がほぼただになり、延べ棒の値（`SMELTED_METAL_REPRICING`：1.25 ×（鉱石 + 木炭）÷ 0.8）の前提も崩れる。量を直すと、木炭を焼く Wood（森の木）の消費が大きく増える。

## 2. 史料

確かさの印: 【直読】本文を読んだ、【二次】他の著者の引用・検索の要約、【推計】ここで計算した。1 SP ≒ 123 d（小麦換算、[prices-1300-20261119.md](../analytics/prices-1300-20261119.md)）。

### 2.1 値段

- 木炭1クォーター 5½ d（1291〜1300年）、6 d（1301〜10年）。Rogers, *A History of Agriculture and Prices* 第1巻 表 VII【直読】。
- 1クォーター ≒ 282 L（Winchester の bushel 35.2 L × 8）【二次】。木炭のかさ密度 200〜300 kg/m³（FAO）【二次】で、1クォーター 56〜85 kg、中心 約70 kg【推計】。
- 0.08 d/kg、50 kg の袋で約4 d ≒ **0.033 SP**（0.026〜0.044）【推計】。
- 炭焼きの手間: Byrkeknott（ダラム、1408〜09年）で木炭1 dozen（12 seam、1 seam ≒ 50 kg）に手間賃2 s、運び6 d（Arribet-Deroin 2010）【直読】。1袋に約2 d（0.016 SP）【推計】。木は領主の林から出し、代は払っていない。

### 2.2 製錬の木炭

| 場所・年 | 木炭 ÷ 鉄 | 出典 |
| --- | --- | --- |
| Byrkeknott 1408〜09 | 約5.3（週に木炭4 dozen ≒ 2.4 t、ブルーム約5.9個・約520 kg の鉄で約4.6） | Arribet-Deroin, *Archéologie médiévale* 40（2010）【直読】 |
| Tudeley（ケント）1329〜54 | 約7.8。木炭は支出の48〜49% | *Archaeologia* の Tudeley の会計【直読・要約】 |
| 実験（Tylecote、Sim & Ridge） | 7〜15 | 【二次】 |

- 鉄の値段: エドワード3世の時に Leeds 城の修理で1 cwt 約7 s（約1.65 d/kg）（Salzman）【直読・要約】。[meat-salt-iron-wood-1300-20261120.md](../analytics/meat-salt-iron-wood-1300-20261120.md) の108 lb 3 s 10¾ d〜4 s ½ d（約0.96 d/kg）とあわせ、鉄1 t ≒ 7.8〜13.4 SP。ゲームの `Iron Ingot` は8。
- 木炭5〜8 kg × 0.08 d = 0.4〜0.65 d で、鉄の値段の25〜40%。Tudeley で木炭が支出の約半分だったことと合う【推計】。

### 2.3 そのほかの金属と鍛冶

2026-12-21 に調べ足した。ゲームの1袋は Wood 0.0385 pile（`CHARCOAL_WOOD_PER_LOT`）で、1 pile ≒ 6.5 t（§4.2 の 4.1 pile ＝ 26.5 t）なので、木炭1袋 ≒ 木 250 kg とみる（木炭の重さの5倍）。

#### 2.3.1 銅

| 場所・年 | 木炭 ÷ 銅 | 出典 |
| --- | --- | --- |
| Mansfeld 1510 | 約39（粗銅約1,150 t に木炭 62,500 車、1車約3 m³ として約45,000 t） | harz-saale.de の郷土史【二次・推計】。Kupferschiefer は銅が2〜3% の貧しい鉱石 |
| ファールン 1640〜80 | 約20〜30（工程の全体） | 【二次・推計】 |
| 実験（Merkel） | 20〜50 | 修士論文の引用【二次】 |

- 硫化鉱は焙焼・鈹（マット）の溶錬・精錬と何度も焼くので、鉄（約5）の4〜8倍の木炭を使う。1300年のイングランドは銅をほとんど掘っていない（Harz・ボヘミアなどから買った）。

#### 2.3.2 錫

- Pryce（1778年）の吹き炉（blowing house）: 12時間で錫 8〜12 cwt を 60ガロンの袋 18〜24 個の木炭で焼く【二次（VCH Cornwall・Worth の引用）】。1袋 273 L × 200〜300 kg/m³ ＝ 55〜82 kg として、錫1 t に木炭約1.6〜4.8 t、中心 約3 t【推計】。
- 中世の Dartmoor・Cornwall では泥炭の炭（peat charcoal）を多く使い、木炭が足りなくなって15世紀から Dartmoor の木炭を使った（Fox 1994、NAMHO の評価書）【二次】。中世の量は見つからない。

#### 2.3.3 鉛と銀

- 鉛の bole（野焼き炉）の燃料は柴（brushwood）、炉（hearth）は木炭と泥炭、鉛の溶かし直しは石炭（Salzman）【直読】。
- Totley の bole（16世紀）: 1回の焼きで鉱石約40 t から鉛 16 fother（約18 t）、木 30 t【二次（Wikipedia）】。鉛1 t に木 約1.7 t【推計】。木炭に換えると約 0.34 t ＝ 約7袋【推計】。
- 1560年ごろの炉（ore hearth）は乾かした木（white coal）を鉛1 fother に馬12荷（healeyhero.co.uk、出典の書き無し）【二次】。馬1荷の重さが分からず、t には直さない。
- Devon の王の銀山（1297年の定め）: 鉛1ポンド（25 s の重さ ＝ 300 dwt）から銀 2〜3 dwt（Salzman）【直読】。銀は鉛の約0.7〜1.0%、銀1 kg に鉛 100〜150 kg【推計】。
- 鉛の製錬の木（1.7 kg/kg）だけで、銀1 kg に木 170〜255 kg（木炭に換えて 0.7〜1.0袋）【推計】。灰吹き（cupellation）の木は、Agricola が数 t の鉛の1回に長い薪 40〜60 本と書く（Guirado ほか 2010 の引用）だけで、量は分からない。
- Bere Ferrers の銀山は1292〜1300年に修道院の林約300エーカーを荒らした（Claughton・Smart 2010）【直読】。量の記録は論文に無い。

#### 2.3.4 鍛冶と青銅の鋳造

- 町の鍛冶（棒鉄から製品）の木炭: 中世の帳簿の値は見つからない。荘園の会計（Cuxham 1316〜17年、East Meon）は鉄と鍛冶の手間賃を載せるが、木炭の行が無い（鍛冶が燃料を持ったとみられる）【直読（Cuxham の抄）・二次】。
- 実験（ブルームから製品・棒鉄）: 斧を作るのにブルーム 1.5 kg に木炭約20 kg（13 kg/kg）、Crew 1991 でブルームから棒鉄に約33 kg、Sauder・Williams 2002 で73 kg【二次】。少量の手打ちで、ブルームの締め固めを含む。
- 19世紀の米国の鍛造所（ブルームから棒鉄）: 鉄1 t に木炭 200〜270 bushel（1 bushel 約 9 kg で 2〜2.7 kg/kg）【二次】。これもブルームの締め固めを含み、町の鍛冶が棒鉄を熱し直す量より多いとみる。
- Byrkeknott の約5.3（§2.2）は、ブルームを string hearth で売れる鉄に鍛えるまでの木炭を含む【直読・要約】。
- 1300年のイングランドの鍛冶は石炭（sea coal）も使った（Newminster の修道士が1236年ごろ鍛冶場に石炭を取る許し、Salzman）【直読】。
- 青銅（鐘など）の鋳造: Theophilus の方法の実験で、1回の溶かしに木炭 36 kg（青銅の量は要約に無い）【二次】。中世の鐘の鋳造の契約では、燃料（石炭と薪、30 車まで）は頼んだ側が出した（ブリュッセル楽器博物館）【二次】。青銅1 t の量は見つからない。

#### 2.3.5 火薬

- ゲームのレシピは重さの割合 75 : 10 : 15（硝石・硫黄・木炭、corned powder）と書いている（`goods-generator.ts` の `Gunpowder` の注記）。ゲームの1樽は 120 L × 0.9 ＝ 108 kg（`goodMeasureCatalog.ts` の `barrelOf(0.9)`）なので、木炭は 16.2 kg ＝ **0.324袋**。今のレシピの 0.15袋（7.5 kg）は約半分である。
- 同じ割合を当てると、硝石（`Saltpeter`、1単位 1 t）は 0.081、硫黄（`Sulfur`、1単位 1 t）は 0.0108 になる。今の 0.75・0.1 は樽の重さの約7倍・約10倍で、割合を単位に直さずに書いた誤りとみる（2026-08-14 の `fc0ce2553`）。

### 2.4 金属の値段

1 SP ≒ 123 d（§2）。15世紀の値は黒死病の後の名目で、1300年より高めに出る。

| 金属 | 史料 | ゲームの1 t | ゲームの値 |
| --- | --- | --- | --- |
| 鉄 | §2.2 | 7.8〜13.4 | 9.75 |
| 銅 | 真鍮・銅の中世の平均 112ポンドで 26 s 3 d（Rogers、NBER w13930 の引用）【二次】 | 約50 | 8.5 |
| 錫 | 15世紀に1トン £20〜30、鉛の5倍以上（Hatcher 1974）【二次】 | 約38〜58 | 9.5 |
| 鉛 | 鉱山で1 fother £2〜3（Salzman 1952 の引用）【二次】、中世の平均 112ポンドで 5 s 4½ d（Rogers、NBER）【二次】 | 約3.9〜5.9（鉱山）、約10（平均） | 7 |
| 銀 | 1 kg ≒ 5（`money-supply-mint.md` §10.7.2） | — | 5（kg） |

- 銅と錫は史料の約5分の1である。錫の差は木炭でなく鉱石の値（`Tin Ore` 3）から来る。

## 3. 今のゲーム

| 使い道 | 今の量 | 史料の量（見当） |
| --- | --- | --- |
| 製錬（全ての鉱石） | 鉱石1 t に1袋（`CHARCOAL_PER_ORE_TON`） | 鉄: 延べ棒1 t に約106袋（5.3 t）。鉱石1 t（延べ棒 0.8 t）なら約85袋 |
| 製錬（銅） | 同上（鉱石1 t に1袋） | 銅1 t に木炭 20〜39 t（400〜780袋）（§2.3.1） |
| 製錬（錫） | 同上 | 錫1 t に木炭 約3 t（60袋、1.6〜4.8 t）（§2.3.2、1778年） |
| 製錬（鉛） | 同上 | 鉛1 t に木 約1.7 t、木炭に換えて約7袋（§2.3.3） |
| 製錬（銀、鉱石は銀の kg） | 同上（銀の鉱石1 kg に1袋） | 銀1 kg に、鉛の製錬だけで木炭に換えて 0.7〜1.0袋。灰吹きは不明（§2.3.3） |
| Tools（500 kg） | Iron 0.5・木炭1袋 | 見つからない（§2.3.4） |
| Horseshoes・Nails・Cauldrons（100 kg） | Iron 0.1・木炭0.2袋 | 見つからない |
| Arms（500 kg）・鎧 | Iron 0.5・木炭1袋 など | 見つからない |
| Bronze（1 t） | Copper 0.5（または Tin 0.5）・木炭1袋 | 見つからない |
| Gunpowder（108 kg） | 硝石 0.75 t・硫黄 0.1 t・木炭0.15袋 | 割合 75 : 10 : 15 で 硝石 0.081 t・硫黄 0.0108 t・木炭0.324袋（§2.3.5） |

- 鍛冶の品の木炭は、どれも鉄・青銅1 kg に木炭 0.1 kg でそろっている（鎧も `medievalArmourContracts.ts` の `CHARCOAL_KG_PER_BAR_KG` 0.1）。

- 町の木炭の下限（`forgeCharcoalFloor.ts`）と、製錬所の木炭の蓄え（`ensureCharcoalReserve`）は、これらの量から出ている。

## 4. 直し方の案

### 4.1 木炭の値

材料の Wood（0.0385）と炭焼きの手間を、材料と手間を値の85%とする決まり（[wage-multiple-1300.md](wage-multiple-1300.md) §4）で割る。手間はゲームの値（`craftDemandCalibration.ts` の Charcoal、1袋 0.6人日）× 1300年の日当（0.0069 SP/人日）＝ 0.004 で、値は **約0.05**（実施した値）。史料（0.026〜0.044）の約1.1〜1.9倍で、残りの差は Wood の値（史料の0.17〜2.4倍、幅が広い）から来る。

- 2026-12-20 の初めの案では、手間を Byrkeknott の手間賃（1袋 2 d、1408年の名目）から 0.016 とし、値を約0.064 とした。名目の賃金を1300年の小麦換算にそのまま当てた誤りで、実施の前に直した。

### 4.2 製錬の量と延べ棒の値（鉄の場合）

| | 今 | 案（Byrkeknott） |
| --- | --- | --- |
| 鉱石1 t の木炭 | 1袋 × 3 = 3 SP | 84.8袋 × 0.05 = 4.2 SP |
| 延べ棒1 t の材料（（鉱石2 + 木炭）÷ 0.8） | 6.25 SP | 7.8 SP |
| `SMELTED_METAL_REPRICING`（× 1.25） | 7.8 → 値8 | **9.75**（実施した値。初めの案は約11.6） |
| 延べ棒1 t の Wood | 0.05 pile | 約4.1 pile（26.5 t） |

- 延べ棒の値は史料の幅（7.8〜13.4）に入る。鍛冶の品（Tools・Arms・Horseshoes・Nails・鎧）の材料費が上がる。
- 森の木の消費は、鉄1 t あたり約85倍になる。森の蓄え（`forestStock`）と木の値段への効きは、計測で確かめる。

### 4.3 そのほか（2026-12-21）

#### 4.3.1 製錬の量と延べ棒の値

鉄と同じく、ゲームの鉱石は選鉱した後の鉱石（延べ棒 0.8、`DEFAULT_SMELTING_YIELD`）とみなし、木炭は金属の量に比べて決める。延べ棒の値は `SMELTED_METAL_REPRICING` の決まり（1.25 ×（鉱石 ＋ 木炭）÷ 0.8）で出した場合を並べる。

| 金属 | 案の木炭（金属1 t） | 鉱石1 t | 鉱石1 t の木炭の値 | 決まりの値 | 今の値 | 史料の値段（§2.4） | 金属1 t の Wood |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 鉄（実施） | 5.3 t（106袋） | 84.8袋 | 4.24 | 9.75 | 9.75 | 7.8〜13.4 | 4.1 pile |
| 銅 | 25 t（500袋） | 400袋 | 20 | **35.2** | 8.5 | 約50 | 19.3 pile |
| 錫 | 3 t（60袋） | 48袋 | 2.4 | 8.4 | 9.5 | 約38〜58 | 2.3 pile |
| 鉛 | 木炭に換えて 0.35 t（7袋） | 5.6袋 | 0.28 | 2.8 | 7 | 約3.9〜10 | 0.27 pile |
| 銀（kg） | 銀1 kg に 1.25袋 | 鉱石1 kg に1袋（今のまま） | 0.05 | — | 5 | — | — |

- **銅**: 25 t は史料（20〜39 t）の中で、Mansfeld（貧しい鉱石）より低い側に取った。量を直すと、今の値（8.5）では炉の1 t の損得が 0.8 × 8.5 − 2.5 − 20 ＝ −15.7 になり、炉が止まる。値は決まりの 35.2 にする要がある。史料（約50）に近づく。
- 銅の値を上げると、銅を使う品の材料費が上がる。Bronze（1 t に Copper 0.5 ＝ 17.6 で、値10を超える）、`Leather` の鎧の銅の組（Copper 0.25）、木の品（`woodRecipeContracts.ts` の Copper）、工業の品（Copper 0.4〜1）、試作の工房（`experimentalWorkshops.ts`）、銅貨（`minting.ts`）。Bronze のレシピは「Copper 0.5 か Tin 0.5」で、銅と錫を混ぜておらず、0.5 t の金属から 1 t の青銅ができる。銅を直す時は Bronze のレシピと値も直す要がある（判断 17）。
- **錫**: 量を直しても、炉の損得は 0.8 × 9.5 − 3 − 2.4 ＝ +2.2 で続く。決まりの値（8.4）は今（9.5）より史料から遠い。史料との差は鉱石の値（`Tin Ore` 3）から来るので、値は今のまま据え置き、鉱石の値は別に調べる。
- **鉛**: bole は柴、炉は乾かした木を燃やし、木炭は使わない。ゲームの炉は木炭しか使えないので、木の量を木炭の袋に換えて数える（案）。炉の木炭は炉が Wood から焼いて足す（`ensureCharcoalReserve`）ので、森から引く Wood は同じになる。炭焼きの手間の分（1袋 0.6人日）だけ多く数えるが、1 t で 4人日ほどで小さい。決まりの値（2.8）は鉱山の値段（3.9〜5.9）より低いので、値は今の7のまま据え置く。
- **銀**: 今の1袋（銀1 kg に 1.25袋）は、鉛の製錬の木だけの見当（0.7〜1.0袋）と灰吹きの分を足した辺りで、変えない。
- **金**: 史料を探していない。今のまま（金は砂金を溶かして分けるので、銀より少ないとみる）。
- **クロム・ニッケルなど**（近代の合金の鉱石）: 1300年の対象でないので、今のまま。

#### 4.3.2 鍛冶と青銅の鋳造

- 町の鍛冶の木炭は、中世の値が見つからない。実験の値（13〜33 kg/kg）と19世紀の鍛造所（2〜2.7 kg/kg）はブルームの締め固めを含み、町の鍛冶が棒鉄を熱し直す量より多い。今の 0.1 kg/kg は少なすぎるとみるが、どこまで上げるかの根拠が無い。
- 上げると、町の木炭の下限（`forgeCharcoalFloor.ts`）も同じ倍で上がる。製錬所の無い市場では、町の炭焼きが下限の約3割しか焼かず、鍛冶が木炭の無さで落ちている（[smith-charcoal-20261220.md](../analytics/smith-charcoal-20261220.md)）。量を上げる前に、この炭焼きの儲けの判定を直す要がある。
- 値への効きは小さい。1 kg/kg に上げても Tools 1組（500 kg）の木炭は 10袋 × 0.05 ＝ 0.5（値14の4%）。
- 青銅の鋳造の量も見つからない。判断 17 で Bronze のレシピを直す時に、鍛冶と同じ扱いにする。

#### 4.3.3 火薬

- 割合（75 : 10 : 15）を重さに直す。1樽 108 kg に 硝石 0.081 t・硫黄 0.0108 t・木炭0.324袋。
- 材料費は 0.75 × 4 ＋ 0.1 × 5 ＋ 0.15 × 0.05 ＝ 3.51 から 0.081 × 4 ＋ 0.0108 × 5 ＋ 0.324 × 0.05 ＝ 0.39 に下がる。火薬の値（12）は手間と火薬の時代の上乗せ（`GUNPOWDER_ERA_PRICE_MULTIPLIER`）で決まるので、値は別に見る。硝石を作る量・買う量は約9分の1になる。
- `militaryResources.ts` に同じ割合の写し（`demand.saltpeter`・`demand.sulfur`・`demand.coal`、火薬1樽に 0.75・0.1・0.15）がある。直す時に合わせる。

#### 4.3.4 保存した地図

- 品の値とレシピは地図に保存される。鉄と同じく、新しい値・レシピは新しい地図だけに効く（`SMELTED_METAL_REPRICING` は古い値のままの品だけを動かす）。製錬の量（`getCharcoalPerOreTon`）はコードにあるので、保存した地図にも効く。保存した地図の銅の炉は、値 8.5 のまま木炭が400袋になり赤字になる。銅の量は、地図の Copper Ingot の値が新しい値の時だけ使う、などの手当てが要る。

## 5. 決めること（案）

| # | 判断事項 | 推す案（A） | ほかの案（B） | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| **14** | 木炭の直し方 | **A**: 値を約0.05（Wood ＋ 炭焼きの手間。初めの案は約0.064、§4.1）にし、**鉄の製錬**の量を Byrkeknott の値（延べ棒1 t に約106袋）に直す。ほかの金属と鍛冶は、史料をそろえてから1つずつ直す。森の木の消費と鉄の生産量を4枚の地図・36か月で計測する | **B**: 値だけ下げ、量は今のまま（製錬の燃料がほぼただになり、延べ棒の値の前提が崩れるので推さない） | 確定（A、2026-12-20） |
| **15** | 延べ棒の値 | **A**: `SMELTED_METAL_REPRICING` の決まり（1.25 ×（鉱石 + 木炭）÷ 0.8）で出し直す（鉄 9.75。史料 7.8〜13.4 の中） | **B**: 鉄8のまま | 確定（A、2026-12-20） |
| **16** | 銅・錫・鉛の製錬の木炭の量（§4.3.1） | **A**: 金属1 t に 銅 25 t（鉱石1 t に400袋）・錫 3 t（48袋）・鉛 木に見合う木炭 7袋（5.6袋）にする。銀・金・近代の合金の鉱石は今の1袋のまま。銅は判断 17 と一緒に入れる | **B**: 錫と鉛だけ先に直し、銅は判断 17 が決まってから | 確定（A、2026-12-21） |
| **17** | 銅の延べ棒と Bronze の値・レシピ（§4.3.1） | **A**: `Copper Ingot` を決まりで 35.2（史料 約50 に近づく）にする。Bronze のレシピを1つにし、1 t に Copper 0.9・Tin 0.1・木炭（判断 19 の鍛冶の割合）、値は 1.25 × 材料（約41）。Tools・Cauldrons の青銅の組は材料費が値を超え、鉄の組が選ばれる。保存した地図の銅の炉の手当て（§4.3.4）を入れる | **B**: 銅の量と値は今のまま（銅の製錬の木炭が史料の約400分の1のまま） | 確定（A、2026-12-21） |
| **18** | 錫・鉛の延べ棒の値（§4.3.1） | **A**: 今の値（錫 9.5・鉛 7）のまま。決まりの値（8.4・2.8）は史料から遠ざかる。錫の史料（約38〜58）との差は鉱石の値から来るので、鉱石の値は別に調べる | **B**: 決まりで出し直す（錫 8.4・鉛 2.8） | 確定（A、2026-12-21） |
| **19** | 鍛冶・青銅の鋳造の木炭（§4.3.2） | **A**: 史料が見つかるまで今の 0.1 kg/kg のまま。先に、製錬所の無い市場の町の炭焼きが「儲からない」で焼かないこと（[smith-charcoal-20261220.md](../analytics/smith-charcoal-20261220.md)）を直す | **B**: 仮に 1 kg/kg（10倍）に上げる（根拠は実験・19世紀の値より少ない側という見当だけ） | 確定（A、2026-12-21） |
| **20** | 火薬のレシピ（§4.3.3） | **A**: 割合 75 : 10 : 15 を重さに直す（硝石 0.081・硫黄 0.0108・木炭0.324袋）。`militaryResources.ts` の写しも合わせる。火薬の値は別に見る | **B**: 木炭だけ 0.324袋にし、硝石・硫黄は今のまま | 確定（A、2026-12-21） |
| **21** | 使わない組が値段を引き上げること（[metal-charcoal-20261221.md](../analytics/metal-charcoal-20261221.md) §4.3） | **A**: 作った品の値段の元（`getRecipeCostBasis`）を、全ての品で「その市場で作れる組（材料が在庫にある組）の安い方」にし、どの組も作れない時は今の平均にする。Glass・Soap の決まりを全ての品に広げる形で、作る人が選ぶ組と値段の元がそろう | **B**: Tools・Cauldrons・Sculptures・Arms だけを Glass・Soap と同じ決まり（`STOCKED_RECIPE_PRICED_GOODS`）に足す。**C**: Tools・Arms の青銅の組を消す（1300年は鉄。Cauldrons の青銅の鍋は残す） | 確定（A、2026-12-21） |
| **22** | 青銅をほとんど作れないこと（§4.2） | **A**: 今のまま。銅は地図の鉱床が少なく、前も値の約2倍で足りなかった。前の青銅の多くは錫だけで作っていた誤り。銅の鉱山と炉が少ない理由は別に調べる | **B**: 青銅の町の下限（`craftDemandCalibration.ts` の Bronze 0.0027 lots/人・年）を銅の量に合わせて下げる | 確定（A、2026-12-21） |

## 6. 確かめていないこと

- 鍛冶・青銅の鋳造の木炭の量（中世の値が見つからない、§2.3.4）。
- 銅の量は16世紀（Mansfeld）・17世紀（ファールン）と実験、錫は1778年の値で、1300年の値ではない。
- 鉛の木の量は16世紀の bole 1回の値（Wikipedia）で、元の史料を読んでいない。灰吹きの木の量。
- 金の製錬の木炭。
- 錫・鉛の鉱石の値（`Tin Ore` 3・`Lead Ore` 1.5）が史料の値段に合うか（§2.4）。
- ゲームの銅・錫・鉛の延べ棒を作る量と、銅の量を直した時の森の減り（銅1 t に Wood 19 pile）。
- Byrkeknott は1408〜09年で、1300年より約100年後。
- 鉱石1 t から延べ棒 0.8 t（`DEFAULT_SMELTING_YIELD`）は、史料の鉱石からの歩留まり（約33%、Tylecote）より高い。ゲームの鉱石は選鉱した後の鉱石とみなし、木炭の量は鉄の量に比べて決める。

## 出典

- [Arribet-Deroin 2010（Byrkeknott）](https://journals.openedition.org/archeomed/13587)
- [Byrkeknott（South Bedburn の郷土史）](https://www.fivenine.co.uk/local_history_notebook/South%20Bedburn/Byrkeknott/byrkeknott__english.html)
- [Some fourteenth-century accounts of ironworks at Tudeley, Kent（Archaeologia）](https://www.cambridge.org/core/journals/archaeologia/article/abs/iisome-fourteenthcentury-accounts-of-ironworks-at-tudeley-kent/2E94B0F3982B7E6CE0BE700B3CFF6F03)
- [Wealden Iron Bulletin 16](https://www.wealdeniron.org.uk/wp-content/uploads/2022/06/Vol2-16-orig.pdf)
- [Salzman, English Industries of the Middle Ages](https://www.gutenberg.org/files/48588/48588-h/48588-h.htm)
- [Rogers, A History of Agriculture and Prices vol. 1](https://archive.org/details/historyofagricul01rogeuoft)
- [FAO: charcoal bulk density](https://www.fao.org/4/x5555e/x5555e03.htm)
- [Winchester measure（Wikipedia）](https://en.wikipedia.org/wiki/Winchester_measure)
- [Köhlerei und Kupferschieferverhüttung im Unterharz（harz-saale.de、Mansfeld 1510）](https://harz-saale.de/kohlerei-und-kupferschieferverhuttung-im-unterharz/)
- [Eisen in der Eisenzeit（MA Thesis 2014、Merkel の実験の引用）](https://www.researchgate.net/publication/323701442_Eisen_in_der_Eisenzeit_Die_Metallurgie_Vorderasiens_in_der_Neuassyrischen_Zeit_MA_Thesis_2014)
- [VCH Cornwall 1（Pryce の吹き炉の引用）](https://en.m.wikisource.org/wiki/Page:VCH_Cornwall_1.djvu/655)
- [Worth, The Dartmoor Blowing-House](https://www.dartmoorwalks.org.uk/resource/docs/article223.pdf)
- [An Archaeological Assessment of Tinworking, Mining and Smelting in England（NAMHO）](http://www.namho.org/research/TIN_Assessment_20130115.pdf)
- [Bole hill（Wikipedia、Totley）](https://en.wikipedia.org/wiki/Bole_hill)
- [healeyhero.co.uk 1560（white coal）](http://www.healeyhero.co.uk/rescue/individual/Bob_Bradley/Bk-1/1560.html)
- [Claughton・Smart 2010, The Crown silver mines in Devon（Historical Metallurgy 44(2)）](https://www.hmsjournal.org/index.php/home/article/download/152/148)
- [Guirado ほか 2010, Experiments on silver refining（Historical Metallurgy 44(2)）](https://www.hmsjournal.org/index.php/home/article/download/153/149)
- [Crew 1991, The experimental production of prehistoric bar iron](https://www.hmsjournal.org/index.php/home/article/view/553)
- [Sauder・Williams 2002（Historical Metallurgy 36(2)）](https://d3zr9vspdnjxi.cloudfront.net/sites/eliz2406/sup/7044449-6-Sauder-Williams.pdf)
- [Památky archeologické 62（斧の実験）](https://www.arub.cz/wp-content/uploads/PV-62_2_01.pdf)
- [Vermont の鍛造所（200 Years, Chapter 2）](https://www.vtarchaeology.org/wp-content/uploads/200_years_ch2_optimized.pdf)
- [Account of the Manor of Cuxham, 1316-17](https://sites.uwm.edu/carlin/account-of-the-manor-of-cuxham-1316-17/)
- [Exploring Medieval Bell Casting by Experiment](https://www.researchgate.net/publication/386438800_Bridging_the_Past_and_Present_by_Skill_Exploring_Medieval_Bell_Casting_by_Experiment)
- [MIM Brussels: Bell（鋳造の契約）](https://www.mim.be/en/collection-piece/bell-0)
- [NBER w13930, Brand Names Before the Industrial Revolution（Rogers の値段の引用）](https://www.nber.org/system/files/working_papers/w13930/w13930.pdf)
- [Hatcher 1974, Myths, Miners, and Agricultural Communities（AgHR 22）](https://www.bahs.org.uk/AGHR/ARTICLES/22n1a5.pdf)
- [How Much Did It Cost to Build a Castle?（Salzman 1952 の鉛の値段の引用）](https://stonekeepatlas.com/articles/cost-to-build-a-medieval-castle/)

## 7. 進み具合（2026-12-20）

- 判断 14・15 を実施した: `Charcoal` 0.05、鉄の鉱石1 t に木炭84.8袋（`smelterOperations.ts` の `getCharcoalPerOreTon`）、`Iron Ingot` 9.75。ほかの鉱石は1袋のまま。
- 実施で見つけた不具合: 炉の木炭の不足の判定が丸めに負け、引いた鉱石を捨てていた（量が85倍になって表に出た）。許す幅を木炭の量に比べて広げた。
- 4枚・36か月の計測（[charcoal-iron-20261220.md](../analytics/charcoal-iron-20261220.md)）: 鉄の延べ棒は 1〜7% 減、森の減りはほぼ同じ。木炭の値段は 0.03（史料の中）。鍛冶の品の値段は Tools・Horseshoes・Arms で 7〜40% 上がり、Horseshoes を作る量は2枚で約3割減った。町の炭焼き（工房）は赤字になった。
- 町の炭焼きの赤字と Horseshoes の減りを調べた（[charcoal-iron-20261220.md](../analytics/charcoal-iron-20261220.md) §6）。炭焼きの赤字は、町の鍛冶が手元の木炭を材料費0で使うための数え方で、利幅がほぼ0になったのが実の変化。蹄鉄の減りは、国の農の予算（必要な量の3〜5割しか買えない、前から）が、上乗せの広がりで上がった値段の分だけ買う量を減らしたため。
- 2026-12-21: ほかの金属と鍛冶・青銅・火薬の史料を調べ（§2.3・§2.4）、案（§4.3）と判断 16〜20 を書いた。見つけたこと: 銅の木炭は史料の約400分の1で、直すと銅の値も上げないと炉が止まり、Bronze のレシピ（銅と錫を混ぜず、0.5 t から 1 t ができる）も直す要がある。銅・錫の延べ棒の値は史料の約5分の1。火薬のレシピは割合を単位に直しておらず、木炭が半分、硝石が約9倍。鍛冶の中世の値は見つからない。
- 2026-12-21: 判断 16〜20 を案 A で実施した。
  - 製錬の量: 金属1 t の木炭を表にした（`smelterOperations.ts` の `CHARCOAL_SACKS_PER_METAL_TON`：鉄 106・銅 500・錫 60・鉛 7袋）。鉱石1 t は × 0.8（鉄 84.8・銅 400・錫 48・鉛 5.6袋）。銀・金・近代の合金の鉱石は1袋のまま。
  - 保存した地図（§4.3.4）: 地図の `Charcoal` の値が3以上（判断 14 の前の地図）なら、どの鉱石も1袋にする（`goods-generator.ts` の `hasLegacyCharcoalValue`）。判断 14 の時に鉄で入れ忘れていた手当てで、鉄にも効く（保存した地図の鉄の炉は、木炭3で84.8袋を数えて大きな赤字だった）。判断 14 の後に作った地図（木炭 0.05）は、読む時に `Copper Ingot` 8.5 → 35.2、`Bronze` 10 → 40.9 にする（`migrateCopperCharcoalValues`、Goods エディタで変えた値は変えない）。
  - 値・レシピ: `Copper Ingot` 35.2。`Bronze` は1つのレシピ（Copper 0.9・Tin 0.1・木炭2袋）で 40.9。錫 9.5・鉛 7 は据え置き。鍛冶の 0.1 kg/kg は据え置き。`Gunpowder` は 硝石 0.081・硫黄 0.0108・木炭0.324（`gunpowderRecipe.ts`、`militaryResources.ts` の写しも同じ定数にした）。
  - 銅の値上げで材料費が値を超えた品: Tools・Cauldrons・Sculptures の青銅の組は、青銅が安い所だけで使う組とした（テスト `keeps default manufacturing viable` の例外。鉄・大理石の組が本筋）。工業の品は材料に対する倍率を保って値を上げた（`Copper Wire` 16 → 53、`Marine Steam Engine` 70 → 85）。
  - golden（browser・node）を更新した。
- 実施の後に見つけたこと: 読み込み時の移し替えは、版（`economy.goodsCatalog`）が古い地図にしか走らない。銅の移し替えを版 6 の段（`GOODS_CATALOG_STEPS_V6`）にした。
- 4枚・36か月の計測（[metal-charcoal-20261221.md](../analytics/metal-charcoal-20261221.md)）: 銅・錫・鉛の炉は木炭で止まらず、延べ棒は減らなかった。銅の木炭は年 2,100〜29,700袋で、森の減りはほぼ同じ。Bronze は 2103 のほかで作られなくなった（銅が足りない）。Tools・Cauldrons・Arms・Harnesses・Sculptures の値段が 34〜140% 上がった。作る組は鉄のままで、値段の元が全ての組の平均で、市場の高い Bronze を数えるため。火薬は4枚とも時代の前で量れなかった。
- 2026-12-21: 判断 21・22 を案 A で実施した。作った品の値段の元を、全ての品で材料が在庫にある組の安い方にし（`getRecipeCostChoice`）、値の上乗せも同じ組の材料の値から出す。判断 22 は今のまま。
- 4枚・36か月の計測（[price-basis-20261221.md](../analytics/price-basis-20261221.md)）: Tools・Arms・Harnesses・Cauldrons・Sculptures の値段は判断 16〜20 の前（c84de7ce8）の水準に戻り、判断 16〜20 だけの時に5〜20倍に増えていた剣・盾などの小さな武具の作る量も元に戻った。全ての品の値段の 82% は ±5% の中。Candles と Tar の値段は値に近づいた。Cauldrons と Sculptures は、青銅の組が使えなくなった分、作る量が元より 25〜51% 少ない。
- 2026-12-21: 銅の鉱山と炉が少ない理由（判断 22）を調べた（[copper-deposits-20261221.md](../analytics/copper-deposits-20261221.md)）。地図の銅は地球の比（鉄 : 銅 ＝ 88.8）より多く（6.5〜20）、銅の鉱床が道の無いセルにあって鉱山が開かないことが理由だった。続きは [mineral-earth-composition.md](mineral-earth-composition.md)。
- 判断 14〜22 の変更はコミットした（c58355066 ほか）。残る問い: 火薬の時代の地図での火薬のレシピの効き、国の農の予算で馬の蹄鉄・馬具が足りないこと（木炭とは別の問題）。

