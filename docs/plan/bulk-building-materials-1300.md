# 嵩張る建材の値を産地の値段へ下げ、重さで運賃を出す（Bulk Building Materials 1300）

[castle-valuation-from-materials.md](castle-valuation-from-materials.md) の判断 9（案 B ＋ 重さで運賃を出す、2026-12-20 確定）を進める設計書である。同書 §9.4 の順の2番目に当たり、この後に同書の判断 13（Brick の換算を重さに）・判断 11（現地の調達の手間）、段階 V3 が続く。

- 状態: 判断 1〜7 を案 A で確定し、段階 B1 を実装、B2 で計測した（2026-12-22）。判断 8〜10 も案 A で実装し、計測した（同日）。判断 11（粘土の量）も案 A で実装し、計測した（同日）。判断 12（石の値段と切る量）も案 A で実装し、計測した（同日）。段階 B3 も済んだ（同日）。進み具合は §8。
- 前の記録: [lime-fuel-prices-1300-20261220.md](../analytics/lime-fuel-prices-1300-20261220.md)（以下「記録」。§2.3 建材の値段、§2.5 値と運賃）。
- 似た進め方: [charcoal-value-1300.md](charcoal-value-1300.md)（値だけを下げると燃料がただになるので、値と量を一緒に直した）。
- [settled-questions.md](settled-questions.md) に、建材・石・煉瓦・運賃について決めたことは無い（2026-12-22 に確かめた）。

## 1. 問題

1. **値が1300年ごろの6〜30倍。** 値は運賃を含まない産地の値段である（記録 §2.5）。Stone の値1（1 t）は荒石の産地の値段の6〜10倍、Brick 2（465 kg）は約18倍、Lime 0.15（50 kg）は12〜32倍、Clay 1（465 kg）は掘る手間の約100倍である。
2. **量が史料の1〜2桁少ない。** 値を下げるだけでは、Charcoal と同じく建材がほぼただになる。今の量は値1の前提で決まっている（§3）。
   - 町の石積みの需要は、町の人1人・年 約0.7 kg。史料の見当は10〜100 kg（§2.4）。
   - 石切りは1人・年 12 t。Vale Royal の採石は約230 t（§2.1）。
3. **重さで運賃を出していない。** Lime・Brick・Clay・Ceramics・Reeds は、重さから荷の枠を出す品（`goodCargoMeasure.ts` の `MEASURED_SLOT_GOODS`）に無い。そのため点数（`trade.weight + trade.bulk`）で運賃が決まり、1 t あたり Lime は Stone の約7倍、Reeds は約16倍の運賃になる（§3.3）。

## 2. 史料

換算は記録 §2.1 と同じく、**1 SP ≒ 123 d** とする。確かさの印は【直読】（本文を読んだ）、【二次】（ほかの著者の引用や検索の要約）、【推計】（ここで計算した）。石の1荷（load）は1 t とする。Louth の会計（1505/6年）の「1 load = 1 ton」による（Alexander 1995）【直読】。

### 2.1 石

| 値 | 換算 | 年・場所 | 出典 | 確かさ |
| --- | --- | --- | --- | --- |
| Maidstone の ragstone（荒石）1,850 t を100 t あたり 40 s。切り石は Fairlight 3 s 4 d/t、Reigate 6 s/t、Stapleton 8 s/t、Caen 9 s/t、Beer 9〜10 s/t | 荒石 約4.8 d/t = **0.039 SP/t**。切り石 40〜120 d/t = 0.33〜0.98 SP/t | Rochester 1366〜68 | Salzman, *English Industries of the Middle Ages* 第5章（[Gutenberg](https://www.gutenberg.org/ebooks/48588)） | 【直読】 |
| Taynton の加工石が石切場で1立方フィート約1 d。運賃は別 | 約15 d/t = 0.12 SP/t | 15世紀 | Rogers, *A History of Agriculture and Prices* 第1巻 p.487 | 【直読】 |
| 石切場の石1荷 12〜20 d | 0.10〜0.16 SP/t | Eton、15世紀中ごろ | Knoop & Jones, *The Mediaeval Mason*（記録 §2.3） | 【二次】 |
| 3年で35,448荷を運んだ。石切り平均15人、掘り手36人。石切りの賃金は3年で約 £104 | 掘り手を含めて **約230 t/人・年**（約0.8 t/人日）、石切りだけなら約2.6 t/人日。賃金は約0.7 d/荷 | Vale Royal 1278〜80 | Knoop & Jones／Brown, Colvin & Taylor, *The History of the King's Works*（[Wikipedia「Vale Royal Abbey」](https://en.wikipedia.org/wiki/Vale_Royal_Abbey) 経由） | 【二次】 |
| Bisham の石切りは日給 3½ d | — | Windsor 1368 | Salzman 第5章 | 【直読】 |
| Martinstow の石を割る男 日給 1½〜2 d、運ぶ女 1 d | — | 1296 | Salzman 第5章 | 【直読】 |

- 荒石の産地の値段は 5〜20 d/t（0.04〜0.16 SP/t）、切り石は 40〜120 d/t である。黒死病の後（1360年代以降）の値段は1300年より高い。
- Vale Royal の石切りの賃金（約0.7 d/荷）を見ると、荒石の値段の大半は切り出す手間で説明できる。

### 2.2 運賃

| 値 | 年・場所 | 出典 | 確かさ |
| --- | --- | --- | --- |
| 陸路12マイル（約19 km）の運賃が石の代金とほぼ同じ | — | Gimpel, *The Medieval Machine*（1976） | 【二次】 |
| 陸路 0.3〜0.8 d/t・マイル（Wilsford から約24 km で1荷 12 d など）。川舟は19 km で 8 d | Louth 1500〜06 | Alexander, "Building Stone from the East Midlands Quarries", *Medieval Archaeology* 39（1995） | 【直読】 |
| Merstham の石が石切場で1荷 20 d、Southwark までの運賃が 3 s（180% 増し） | 1461 | Harding & Wright 1995（Croydon Caving Club の記事経由） | 【二次】 |
| Vale Royal の運ぶ支払いは石切りの賃金の約3.3倍 | 1278〜80 | Knoop & Jones | 【二次】 |
| 約 2 d/t・マイル | 1514 | Salzman（記録 §2.5） | 【二次】 |

ゲームの道の運賃は Stone 1 t・1マイルで約1.06 d で、史料の 0.3〜2 d の中にある（記録 §2.5）。運賃の率は変えない。

### 2.3 煉瓦・瓦・粘土・石灰・葦

| 品 | 値 | 換算 | 年・場所 | 出典 | 確かさ |
| --- | --- | --- | --- | --- | --- |
| 煉瓦 | 54,350個で煉瓦場の収入 £8、翌年 92,000個で £14 | 1,000個 約2.9〜3.0 s。1,000個 約2.3 t として約15.6 d/t、**465 kg に約0.059 SP** | Hull 1303〜05 | [VCH East Riding vol. 1, Medieval Hull](https://www.british-history.ac.uk/vch/yorks/east/vol1/pp11-85) | 【直読】 |
| 煉瓦 | 壁の煉瓦 18,000個を1,000個 12 d で作らせた | 作る費用（主に手間）約5 d/t | Ely 1335 | Salzman 第7章 | 【直読】 |
| 煉瓦 | フランドルの煉瓦 1,000個 3 s 2 d | 買った値段 | Westminster 1357 | Salzman 第7章 | 【直読】 |
| 煉瓦 | 1週に10万個を焼き、柴 78荷 | 1,000個に柴 約0.78荷 | Kirby Muxloe 1483 | Peers, *Kirby Muxloe Castle*（[Wikisource](https://en.wikisource.org/wiki/Kirby_Muxloe_Castle_near_Leicester)） | 【直読】 |
| 煉瓦 | 型詰めの1日のノルマ 壁の煉瓦 1,000個（瓦 700枚） | 型詰めだけで、掘る・練る・焼くは含まない | Lüneburg 1411 | Rümelin 1998（[PDF](https://www.stadtarchaeologie-lueneburg.de/pdf/rue1998.pdf)） | 【直読】 |
| 瓦 | 約10万枚（10窯）に柴 1,000束（45 s）。掘りと焼きの請負は1窯 11 s。売値は1,000枚 2 s 6 d | 費用は1,000枚 約1.65 s | Wye 1355 | Salzman 第7章 | 【直読】 |
| 粘土 | 1窯（約12,900枚）の粘土を掘るのに 14 d、練るのに 18 d、運ぶのに 8 d、下ごしらえに 14 d | 1窯の粘土を約15 t とすると、掘るだけで約1 d/t、運びと下ごしらえまで含めて約3.6 d/t。**465 kg に 0.004〜0.014 SP** | Wye 1370 | Salzman 第7章 | 【直読】（t への換算は【推計】） |
| 粘土 | 粘土と砂を掘る権利は入会権で、ただ | Penn | Penn の瓦場の記事 | 【二次】 |
| 石灰 | 1クォーター 3〜8 d | 50 kg に 0.005〜0.012 SP | Cardiff 1316、Aber 1303・06 | 記録 §2.3 | 【直読】・【二次】 |
| 葦・茅 | 屋根に葺く刈り株 500束で 3 s 4 d | 1束を5〜10 kg とすると約8〜16 d/t | Dover 城 1283 | thatchinginfo.com「Thatching in Kent & Surrey」 | 【二次】 |
| 葦・茅 | 藺草 17荷で £1 10 s 8 d | 1荷 約21.6 d | Pevensey 城 1300ごろ | thatchinginfo.com「Thatching in the Later Middle Ages」（Salzman による） | 【二次】 |

- 煉瓦を作る手間は、Ely の作る費用（約5 d/t）から、465 kg に約1人日と見る【推計】。ローマの小さい煉瓦は1,000個に約4.7人日（DeLaine 1997）【二次】で、同じ桁である。
- 瓦（1,000枚 2 s 6 d〜3 s、1枚約1.1 kg）は約27〜33 d/t で、煉瓦（約15.6 d/t）の約2倍である。

### 2.4 町が使う石積みの量

| 値 | 出典 | 確かさ |
| --- | --- | --- |
| Salisbury 大聖堂: Chilmark の石 約6万 t、Purbeck の石 約1万 t、1220〜58年。年約1,800 t | Bath Geological Society Journal 31（2012）／Wikipedia | 【二次】 |
| Norwich の市壁: 約4万 m³（約9万 t）、1294〜1343年 | [Wikipedia「Norwich city walls」](https://en.wikipedia.org/wiki/Norwich_city_walls) | 【二次】 |
| イングランドの大きな町の教会（床1,000 m² 以上）は、13世紀に内容積1.5百万 m³/世紀 | Buringh, Campbell, Rijpma & van Zanden, "Church building and the economy during Europe's 'Age of the Cathedrals'", *Explorations in Economic History*（2020）Table 2（[PDF](https://aukerijpma.nl/papers/churchbuilding.pdf)） | 【直読】 |

- Salisbury の石の重さは、内容積1 m³ あたり0.35〜0.45 t になる。これを Buringh らの値に当てると、大きな町の教会だけで年約6,000 t、町の人約80万で1人・年 **約7.5 kg** になる【推計】。
- この数には、教区の教会（約9,500）、城、市壁、修道院、橋、岸壁、家の石の土台・炉・煙突が入らない。Norwich の市壁だけでも、建てた50年の間は年約1,800 t、町の人約2.5万で1人・年 約70 kg になる【推計】。
- 町の人1人・年の石積み（石と煉瓦）は、**10〜100 kg** と見る。建てる年に大きく跳ね上がる。

### 2.5 石工の積む速さ

| 値 | 換算 | 出典 | 確かさ |
| --- | --- | --- | --- |
| Langeais の塔 992〜994年: 石灰岩 約1,050 m³。延べ83,000人日のうち石工 12,700 | 全体で約79人日/m³、石工だけで約12人日/m³ | Bachrach, "The Cost of Castle Building: the case of the tower at Langeais"（Reyerson & Powe 編 *The Medieval Castle*、1984） | 【二次】 |
| ハーレック城: 石積み1 m³ に約26人日、うち石工は人数の約24% | 石工 約6人日/m³ | [castle-valuation-from-materials.md](castle-valuation-from-materials.md) §3.3・§9.2 | 【二次】 |

石工1人は年に約50〜100 t を積む【推計】。中世の煉瓦積みの1日の量は見つからなかった。

## 3. 今のゲーム

### 3.1 値とレシピ（`goods-generator.ts`、`woodRecipeContracts.ts`）

| 品 | 1単位 | 値 | レシピ | 史料の産地の値段（SP） | 比 |
| --- | --- | ---: | --- | --- | ---: |
| Stone | 1 t | 1 | —（石切場 `quarryOperations.ts`、田舎の `biomeOutput`） | 荒石 0.04〜0.16 | 6〜25 |
| Brick | 465 kg | 2 | Clay 1.05・Wood 0.0306 pile（`BRICK_WOOD_PER_LOT`） | 約0.059 | 約34 |
| Clay | 465 kg | 1 | —（田舎の採集） | 0.004〜0.014 | 70〜250 |
| Lime | 50 kg | 0.15 | Stone 0.09・Wood 0.0084 pile | 0.005〜0.012 | 12〜32 |
| Slaked Lime | 50 kg | 0.25 | Lime 1 | — | — |
| Reeds | 25 kg | 0.05 | —（田舎の採集） | 茅として 0.002〜0.004 | 12〜25 |
| Ceramics | 465 kg | 3 | Clay 1.05・Wood 0.0306 pile | 家庭の陶器 2.5〜5.4 | 合う（判断 8 で直した） |

- 値の決め方は、材料と手間の費用が値の85%になる形である（[labor-per-good.md](labor-per-good.md) §10.19、`migrateCostShareValues`）。
- Brick の手間（`craftDemandCalibration.ts` の `laborPointsPerLotAtDefaultRate` 0.0003）は、465 kg に約6.25人日になる。コメントは「1.6 t wain」と書いているが、Brick の1単位は465 kg（`goodMeasureCatalog.ts` の `wain(1.6, …)` の1.6は密度）である。史料の見当（約1人日、§2.3）の約6倍になる。

### 3.2 量

| どこ | 今の量 | 史料の見当 | 比 |
| --- | --- | --- | ---: |
| 町の建設の石と煉瓦（`constructionEmployment.ts` の `STONE_PER_MASON_WORKER_ANNUAL`） | 資材の式の人数の点（`requiredPoints` ＝ 1 ＋ バックログ × 大人の点 × 0.05）1点に年8単位。町の大きさにほぼよらず、1町に年4〜6単位 | 町の人1人・年 10〜100 kg（§2.4） | — |
| 地図全体の町の石と煉瓦（記録の計測の後のコード、3年目） | Stone の町の買い 226〜572 t、Brick を作った量 760〜960単位（350〜450 t）。町の人（鉛の需要からの逆算で約90万〜140万）1人・年 **約0.7 kg**【推計】 | 10〜100 kg | 1/15〜1/140 |
| 石切場（`quarryOperations.ts` の `BASE_ANNUAL_STONE_TONS_PER_WORKER`） | 1人・年 12 t | 約230 t（Vale Royal、掘り手を含む） | 1/19 |
| 住宅の評価（`settlementValuation.ts`） | 1軒に Stone 1.6 t・Brick 1.6単位・Wood 2 pile（掛ける割合は文化の住宅のレシピ） | 石の家の壁 数十〜200 t【推計】 | — |

- 町の建設の賃金（`payConstructionWages`）は生存賃金から出しており、建材の値によらない。
- 石切場の支払いは、産出の値 × 0.8（`MINE_HEAD_PRICE_SHARE`）を市場が払う（`settleExtractionPayment`）。値を下げれば、量を直さない限り同じ割合で減る。雇う割合は値段 ÷ 値の比（`getHiringShareAtPrices`）で、値の水準によらない。
- 田舎の Clay の売上（`rural.goodsPurchase`）は地図で年 1,450〜1,800 SP で、値を下げれば同じ割合で減る。
- 住宅の評価は、町の画面の表示（`burgEconomySummary.ts`）だけに使い、経済の動きには効かない。
- そのほかの Stone の使い道（堤防 `levees.ts` 年1 t、堰 `dams.ts` 年3 t、墓石 `funeralGoodsConsumption.ts`、上水の工事 `urbanWaterSystem.ts` の予算で買う量）は、本書では量を変えない（§7）。

### 3.3 運賃

運賃 ＝ 距離 × 0.25%/km（`landFreightPercentPerKm`）÷ 8 × 荷の重み（`getFreightLoad`）。荷の重みは、重さで数える品なら枠 × 2.55（`FREIGHT_LOAD_PER_SLOT`）、そうでなければ `trade.weight + trade.bulk` である。

| 品 | 今の荷の重み | 重さで数えた荷の重み | 比 | 道の運賃（SP/t・km）今 → 重さ |
| --- | ---: | ---: | ---: | --- |
| Stone（既に重さ） | 17.0 | 17.0 | 1 | 0.0053 |
| Brick | 9 | 7.92 | 0.88 | 0.0060 → 0.0053 |
| Clay | 10 | 7.92 | 0.79 | 0.0067 → 0.0053 |
| Lime | 6 | 0.86 | 0.14 | 0.0375 → 0.0054 |
| Slaked Lime | 6 | 1.17 | 0.20 | 0.0375 → 0.0073 |
| Reeds | 7 | 2.81 | 0.40 | 0.0875 → 0.0351（かさで決まる） |
| Ceramics | 8 | 14.85 | 1.86 | 0.0054 → 0.0100（木箱のかさで決まる） |
| Roman Concrete | 4 | 17.2 | 4.3 | 0.0013 → 0.0054 |

（`packedCargoSlotsPerUnit` で量った。2026-12-22）

## 4. 直し方の案

### 4.1 値（判断 1）

値は、材料と手間の費用が値の85%になる今の決め方に合わせ、史料の産地の値段の近くに置く。手間の日当は 0.018 SP/人日（城の判断 6 の `laborDailyWageSp`）で見積もる。

| 品 | 今 | 案 | 中身 | 史料との比 | 運賃で値が倍になる距離 |
| --- | ---: | ---: | --- | ---: | ---: |
| Stone | 1 | **0.08** | 荒石と切り石の間（約10 d/t）。採集品なので値は手間の見当 | 荒石の0.5〜2、切り石の0.1〜0.25 | 15 km |
| Clay | 1 | **0.01** | 掘りと運び 約1〜3.6 d/t | 0.7〜2.5 | 4 km |
| Brick | 2 | **0.07** | (Clay 1.05 × 0.01 ＋ Wood 0.031 ＋ 手間1人日 0.018) ÷ 0.85 ≒ 0.069 | Hull 1303〜05 の約1.2倍 | 28 km |
| Lime | 0.15 | **0.02** | (Stone 0.09 × 0.08 ＋ Wood 0.0084 ＋ 手間 0.1人日 0.0018) ÷ 0.85 ≒ 0.020 | 1.7〜4 | 74 km |
| Slaked Lime | 0.25 | **0.035** | (Lime 0.02 ＋ 消和の手間 0.5人日 0.009) ÷ 0.85 ≒ 0.034 | — | 95 km |
| Reeds | 0.05 | **0.01** | 茅・藺草の約2〜5倍（葦の値段は見つからない） | 2.5〜5 | 11 km |

- 屋根瓦（城の評価の `roofTile`）は判断 8 で Brick の重さあたりの値から出すので、約15.6 d/t になる。史料の瓦（27〜33 d/t）の約半分で、2倍の中にある。
- Ceramics（3）は変えない。材料の Clay が 1.05 → 0.01 になるので、陶器の工房の利幅が大きくなる。
- Lime の値は、材料の Wood（0.0084）が半分近くを占める。史料の石灰の値段（0.005〜0.012）に届かないのは、窯の燃料の量（石灰1 kg に木約1.1 kg）と Wood の値で決まるからで、ここでは直さない。
- 案 B: Stone を切り石の値段（0.3）にする。運賃で倍になる距離は 57 km になり、「12マイルで倍」（§2.2）より遠くまで運ばれる。

### 4.2 石切りの量（判断 2）

石切場の1人・年の量（`BASE_ANNUAL_STONE_TONS_PER_WORKER`）を **12 t → 150 t** にする。

- Vale Royal の約230 t（掘り手を含む）の約3分の2とする。王の大きな石切場より、町の近くの小さな石切場を表すためである。
- 1人・年の産出の値は 12 t × 1 ＝ 12 SP から 150 t × 0.08 ＝ 12 SP で変わらず、石切りの稼ぎを保つ（Charcoal の判断 14・15 と同じく、値と量を一緒に直す）。
- 大理石（`BASE_ANNUAL_MARBLE_TONS_PER_WORKER`、Marble 8）は変えない（§7）。

### 4.3 煉瓦の手間（判断 3）

Brick の手間を **465 kg に約6.25人日 → 1人日**（`laborPointsPerLotAtDefaultRate` 0.0003 → 0.000048）にし、コメントの「1.6 t wain」を直す。煉瓦の工房の人数は、作る量が増えた分（§4.4）だけ増える。

### 4.4 町の石積みの需要（判断 4）

町の建設の石と煉瓦を、資材の式の人数の点に掛ける定数（`STONE_PER_MASON_WORKER_ANNUAL` 8）から、**町の人1人・年の量**に変える。

- 設定 `townMasonryKgPerPerson`（Simulation settings の町の建物の鉛の近く、範囲 0〜200）。新しい地図での既定は **25 kg** とする。§2.4 の 10〜100 kg のうち、大きな教会（約7.5 kg）に教区の教会・市壁・家の石を足した見当である【推計】。
- 量 ＝ 町の人 × `townMasonryKgPerPerson` × バックログの係数。石と煉瓦の割合は今と同じく文化の住宅のレシピ（`recipe.stone`・`recipe.brick`）で分ける。Stone は t、Brick は465 kg で数える。
- バックログの係数は、今の資材の式（`requiredPoints`）の比を、人の数によらない形にして使う。式の形は実装の時に決める。
- 石工の人数（建設の雇い）は今の式のままとする。需要から人数を出す形（1人あたりの必要量 × 人 × 1単位の手間）へ移すのは本書の範囲外とし、§7 に残す。
- 見込み: 地図の石と煉瓦は年 約640〜1,020 t から 約2.2万〜3.5万 t（約35倍）になる。町の払う額は、石 25 kg × 0.65 × 0.08 SP/t ＋ 煉瓦 25 kg × 0.35 ÷ 465 kg × 0.07 ≒ 町の人1人・年 0.003 SP で、今（約0.002 SP）と同じ桁である【推計】。
- 危うい点: 石切場と煉瓦の工房が追いつかないと、建設の資材の係数（`masonMaterialFactor`）が下がり、住宅の伸び（`deltaDwellings`）と町の収容が下がる。石切りの量を12.5倍にしても、地図の石の需要は約35倍になるので、雇う割合が値段で上がることを当てにしている。計測で確かめる（§5）。

### 4.5 重さで運賃を出す品（判断 5）

城の判断 9 で決めた Lime・Brick・Clay・Ceramics・Reeds に、同じ建材の **Slaked Lime・Roman Concrete** を足して、`MEASURED_SLOT_GOODS` に入れる。単位の中身（`GOOD_MEASURES`）は既に記入してある。

- Ceramics は運賃が約1.9倍になる（かさで決まる）。値3で運賃で倍になる距離は約650 km で、遠くへの交易は残る。
- Roman Concrete は運賃が約4.3倍になる。値14で約2,600 km で、影響は小さい。
- 案 B: 城の判断 9 の5品だけ。
- White sand（465 kg、値1）・Firebrick（465 kg、値6）も同じく点数の運賃で、White sand の値も高い見込みである。本書では扱わず、§7 に残す。

### 4.6 住宅の評価（判断 6）

値を下げると、石の家1軒（Stone 1.6 t）が 1.6 SP → 0.13 SP になり、木の家（Wood 2 pile、2 SP）より安くなる。

- 案 A: 段階 V3 で城の評価の層 1（`valuation.ts`）に寄せるまで、値 × 量を保つ。`STONE_PER_DWELLING` 1.6 → **20 t**、`BRICK_PER_DWELLING` 1.6 → **46単位**（約21 t）とする。量は石の家の壁の見当（数十 t）に近づく。
- 案 B: 今、石の家の壁の体積から物理量を出し、労務も足す（V3 の作業を前倒しする）。

### 4.7 保存した地図（判断 7）

値は地図を作る時に決まり、地図に保存される。一方、量（判断 2〜4）はコードの定数なので、保存した地図にも効く。値が古いまま量だけ変わると、石切りの稼ぎが12.5倍になる。

- 案 A: 品の一覧の版（`economy.goodsCatalog`）を7にし、版 7 の段（`GOODS_CATALOG_STEPS_V7`）で、値が今の既定（Stone 1、Brick 2、Clay 1、Lime 0.15、Slaked Lime 0.25、Reeds 0.05）と同じ品だけを案の値にする。Goods エディタで変えた値は変えない（`migrateCopperCharcoalValues` と同じ）。
- 案 B: 値が古い地図では量も古いままにする（`hasLegacyCharcoalValue` と同じく、Stone の値が1以上なら古い量）。

### 4.8 城の評価への効き（見込み）

城の評価（`castle-site-sourced`）の石積み1 m³ は、労務 約0.468、買う石（2.2 t の1割）× 1 ＝ 0.22、石灰 約0.02、鉄 0.016 ほかで約0.73である。案の値では、買う石が 0.018（2.2 t の1割 × 0.08）、石灰が 0.003 になり、**約0.51（約−30%）** になる【推計】。労務の割合は約92%で、史料（60〜70%）より高い。

- 史料の残りの30〜40%の大半は、石と石灰の運び（Vale Royal では石切りの賃金の3.3倍）と、買った資材と見られる。城の判断 11（現地の調達の手間を分け、買う分は値＋運賃で数える）で確かめる。
- 煉瓦積みの1 m³ は、今の換算（1.5 m³/単位）のまま Brick 0.07 で約0.05 SP になる。城の判断 13（換算を重さに、約3.1単位/m³）で約0.22 SP になる。

## 5. 段階と計測

| 段階 | 内容 | 完了条件 |
| --- | --- | --- |
| B1 | 判断 1〜7 の実装。値・レシピのコメント、石切りの量、煉瓦の手間、町の石積みの需要と設定、`MEASURED_SLOT_GOODS`、住宅の評価、保存した地図の段。golden（browser・node）を更新 | 関連テストと `npm run lint` が通る |
| B2 | 4枚・36か月の計測（[economy-calibration-loop.md](../tools/economy-calibration-loop.md)）。値は地図を作る時に決まるので、前後とも地図を作り直す（標準の組 world-2101・2103・2104・2113、`--scope world`、隊商の襲撃なし `fmg-caravan-raids` = off） | 記録を docs/analytics に置く |
| B3 | 城の判断 13・11。その後に段階 V3 | [castle-valuation-from-materials.md](castle-valuation-from-materials.md) §8 |

B2 で見る品と値:

- Stone・Brick・Clay・Lime・Reeds: 値段 ÷ 値、作った量・採った量、市場の間で運んだ量と距離。
- 石切場: 雇った割合、産出、山元の支払い。煉瓦の工房: 人数、損得。
- 町の建設: 資材の係数（`masonMaterialFactor`）、住宅の伸び、町の人口。前より下がらないこと。
- 田舎: Clay・Reeds の売上の減り。
- Ropes・Paper の葦の組と麻の組の作る量（§7）。Ceramics の工房の損得と、交易の量。
- 物価の水準とお金（[coinage-price-level-20261222.md](../analytics/coinage-price-level-20261222.md) と同じ量り方）。

## 6. 決めること

| # | 判断事項 | 推す案（A） | ほかの案（B） | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| **1** | 建材の値（§4.1） | **A**: Stone 0.08、Clay 0.01、Brick 0.07、Lime 0.02、Slaked Lime 0.035、Reeds 0.01 | **B**: Stone を切り石の値段 0.3 にし、ほかは A | 確定（A、2026-12-22） |
| **2** | 石切りの量（§4.2） | **A**: 1人・年 12 t → 150 t（1人・年の産出の値を保つ） | **B**: Vale Royal の 230 t（石切りの稼ぎが約1.5倍） | 確定（A、2026-12-22） |
| **3** | 煉瓦の手間（§4.3） | **A**: 465 kg に約6.25人日 → 1人日 | **B**: 今のまま（Brick の値が手間で約0.18になる） | 確定（A、2026-12-22） |
| **4** | 町の石積みの需要（§4.4） | **A**: 町の人1人・年の量（設定 `townMasonryKgPerPerson`、新しい地図の既定 25 kg）にする。石工の人数は今の式のまま | **B**: `STONE_PER_MASON_WORKER_ANNUAL` を約35倍にする（町の大きさによらない式のまま） | 確定（A、2026-12-22） |
| **5** | 重さで運賃を出す品（§4.5） | **A**: 城の判断 9 の5品に Slaked Lime・Roman Concrete を足す | **B**: 5品だけ | 確定（A、2026-12-22） |
| **6** | 住宅の評価（§4.6） | **A**: V3 まで値 × 量を保つ（Stone 20 t、Brick 46単位） | **B**: 今、物理量と労務で数える | 確定（A、2026-12-22） |
| **7** | 保存した地図（§4.7） | **A**: 版 7 の段で、値が今の既定のままの品だけ案の値にする | **B**: 値が古い地図では量も古いままにする | 確定（A、2026-12-22） |

## 7. 確かめていないこと・残すこと

- **町の石積みの量（25 kg）:** 大きな教会と市壁の2つの例から見当を付けた。教区の教会・家の石の量の史料はまだ無い。
- **石工の人数:** 町の建設の雇いの式（人の 22/1000 × 住宅のレシピの割合）は、需要から人数を出す形になっていない。石工1人・年 50〜100 t（§2.5）で需要 25 kg を割ると、町の人1,000人に石工 0.25〜0.5人になり、今の式（約12人）よりずっと少ない。石工の多くは家の修理・木の仕事もしていたので、今の式の人数を直すかは別に調べる。
- **田舎の建設:** 村の教会・荘園の館の石は数えていない（田舎の建設の需要が無い）。
- **Ropes・Paper の葦の組:** Reeds 0.01 では葦の綱（Reeds 14.9束 0.15 ＋ Tar）が麻の綱よりさらに安くなる。葦の綱・紙が中世のヨーロッパで作られたかを確かめていない。今（0.05）でも葦の組の方が安い。
- **Marble（8）・White sand（1）・Firebrick（6）:** 値の水準を史料と比べていない。
- **堤防・堰・墓石・上水の工事の石:** 量が単位の決め打ちで、史料と比べていない。
- **煉瓦の値段の時代:** Hull 1303〜05 の値は煉瓦場の収入で、売上か純益かが分からない。
- **中世の煉瓦積みの1日の量:** 見つからなかった。
- Knoop & Jones の論文 "The English Medieval Quarry"（*Economic History Review* 9、1938）は読めていない。

## 8. 進み具合

- 2026-12-22: ユーザーが判断 1〜7 を全て案 A に決め、段階 B1 を実装した。
  - 値（判断 1）: `goods-generator.ts` の Stone 0.08・Clay 0.01・Brick 0.07・Lime 0.02・Slaked Lime 0.035・Reeds 0.01。城の評価の既定の値段（`valuation.ts` の `DEFAULT_FMG_BUILDING_PRICES`）も同じにし、屋根瓦（`roofTile`）は Brick と同じ 0.07 にした。
  - 石切りの量（判断 2）: `quarryOperations.ts` の `BASE_ANNUAL_STONE_TONS_PER_WORKER` 150。
  - 煉瓦の手間（判断 3）: `craftDemandCalibration.ts` の Brick を1単位1人日（`1 / CRAFT_WORK_DAYS_PER_MONTH / 1000`）にした。
  - 町の石積みの需要（判断 4）: 石と煉瓦の年の量を、建設の石工の必要人数（`getConstructionRequiredPeople` の `mason`、人）× 石工1人・年の t（`getMasonryTonnesPerMasonYear`）にした。石工1人・年の t は、設定 `townMasonryKgPerPerson`（新しい地図の既定 25、0〜200。Simulation settings の村の教会の鉛の次）を、Generic の町の1,000人あたりの石工（22 × 0.55 ＝ 12.1人、`GENERIC_MASONS_PER_THOUSAND`）で割ったもの（25 kg で約2.07 t）。伸びていない Generic の町では町の人1人・年がちょうど設定の値になり、バックログのある町、石・煉瓦の割合の大きい文化の町は多くなる。Brick は465 kg（`WAIN_KG`）で数える。必要量の表（`PER_PERSON_NEEDS.townMasonry`）にも足した。木（`WOOD_PER_MASON_WORKER_ANNUAL`）は今の点の式のまま。ローマン・コンクリートで覆った残りが年 10 kg 未満なら Stone を買わない（`STONE_REMAINDER_TONNES`。コンクリートの引き出しが月に小数4桁へ丸まるため）。
  - 重さで運賃（判断 5）: `MEASURED_SLOT_GOODS` に Clay・Brick・Ceramics・Lime・Slaked Lime・Roman Concrete・Reeds を足した。
  - 住宅の評価（判断 6）: `STONE_PER_DWELLING` 20、`BRICK_PER_DWELLING` 46。
  - 保存した地図（判断 7）: 品の一覧の版を7にし、版 7 の段（`GOODS_CATALOG_STEPS_V7`）で `migrateBulkBuildingValues`（値が前の既定のままの品だけ）と `migrateMeasuredCargoSlots`（荷の枠）を走らせる。
  - テスト: `constructionEmployment.test.ts`・`settlementValuation.test.ts` の品の値を新しい値にした。前の値のままでは、テストの町（人口5点に大人400点）の石工が約2万人になり、煉瓦の支払いで家の金が尽きて木を買えなかった。
  - golden（browser・node）を更新した。
- 2026-12-22: 段階 B2 の計測（[bulk-building-materials-20261222.md](../analytics/bulk-building-materials-20261222.md)）。
  - 計測で、値の小さい品の客の値段が小数2桁の丸めで0になり、売る時の `budget / price`（0/0）で市場の金が NaN になる不具合を見つけた（前からある弱さで、Reeds 0.01 で表に出た）。売る（`Markets.sell`）・買う（`buyMarketGoods`）で、客の値段が0なら取引しないようにした。golden を更新した。
  - 町の人と住宅（家が要る家の約99%）は変わらない。石は市場の間で運ばれなくなった。
  - 町の要る石と煉瓦は町の人1人・年 12〜17 kg で、その8〜9割が Brick（石切場の無い町が町の人の77〜93%で、住宅のレシピの石が煉瓦へ移る）。石は要る量をほぼ満たすが、**煉瓦は要る量の2〜3%しか作られない**。煉瓦の工房は前と同じ人口あたりの決め打ちの需要（`DEMAND_TARGET_FACTORS.construction`）で作り、使った石と煉瓦は1人・年 0.4 → 1.3〜3.6 kg にとどまった。
  - **石が余る。** 石切場の年の能力は約3〜11倍になり、3年で在庫が3万〜24万 t に積もって、3枚で値段が値の約0.35 になった。
  - 田舎の Clay の売上は年 1,000〜1,600 SP から 20〜30 SP に、煉瓦の工房の損得は 180〜380 SP からほぼ0になった。Ceramics の値段は値の 0.4〜0.5 に下がった。
  - 判断 8〜10 を書いた（§9）。
- 2026-12-22: ユーザーが判断 8〜10 を全て案 A に決め、実装して計測した（[brick-stone-demand-20261222.md](../analytics/brick-stone-demand-20261222.md)）。
  - 判断 8: `craftDemandCalibration.ts` に Brick の行を足し、市場ごとの床を町の建設の要る量（`getAnnualMasonryNeedByMarket`、`townBrickFloor.ts`）にした。職業の表では抑えない。煉瓦と粘土の値段・交易の需要にも同じ量を足した。
  - 判断 9: `hasQuarryAccess` を、同じ市場に動いている石切場があることにし、毎月見直す。
  - 判断 10: 客の値段を小数4桁（`CUSTOMER_PRICE_DIGITS`）にした。プレイヤーの店の値段（`retailBuyPrice`・`retailSellPrice`）は2桁のまま。
  - 結果: 石は要る量の89〜100%を使えた。煉瓦は2.3〜3.9倍になったが、**粘土が足りず**要る量の7〜11%。粘土を取られて**陶器を作る量が約半分**になった。石の在庫は3枚で20万 t を超えたまま。町の人と住宅は変わらない。
- 2026-12-22: ユーザーが判断 11 を案 A に決め、実装して計測した（[clay-pits-20261222.md](../analytics/clay-pits-20261222.md)）。
  - 農家が、粘土の採れるセルのある市場で、煉瓦と陶器に要る分を掘る（`clayPits.ts`、1単位 0.5人日、農作業の余りが上限）。
  - 粘土だけでは煉瓦が要る量の約3分の1で止まったので、煉瓦と粘土の値段を売り買いで動かないようにした（`isPricedByHouseholdDemand`）。
  - 結果: 煉瓦は要る量の81〜94%。陶器は判断 8〜10 の前を上回った。町の石積みは町の人1人・年 13〜19 kg で、史料の見当（10〜100 kg）に入った。
  - 残った問題: 石切場が1年目に大量に切り、2年目からほぼ止まる。石の値段が町の建設の要る量を見ていない。
- 2026-12-22: ユーザーが判断 12 を案 A に決め、実装して計測した（[stone-orders-20261222.md](../analytics/stone-orders-20261222.md)）。
  - 町の建設の石の要る量を値段の需要に足し、石切場は在庫が要る量の4か月分（`QUARRY_STOCK_MONTHS`）に足りない分だけ切る。人数も切る量から決める（最低の人数 0.25 は残る）。
  - 結果: 1年目の切り過ぎと2年目からの止まりが無くなった。石は要る量の90〜101%、煉瓦は82〜94%。石の在庫は 1万〜9.5万 t から 600〜8,200 t に減った。町の人と住宅は変わらない。
- 2026-12-22: 段階 B3（[castle-valuation-from-materials.md](castle-valuation-from-materials.md) の判断 13・11）を実装した（[castle-site-sourcing-20261222.md](../analytics/castle-site-sourcing-20261222.md)）。
- 次: 同書の段階 V3 へ進む（史料の建築費との約3割の差は、同書の判断 23 で扱った）。本書の段階は全て済んだ。

## 9. 計測の後に決めること（2026-12-22）

| # | 判断事項 | 推す案（A） | ほかの案 | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| **8** | 煉瓦の工房が建設の要る量を見ていないこと（要る量の2〜3%しか作られない） | **A**: 町の建設の煉瓦の要る量（判断 4 の式）を煉瓦の工房の需要とし、人口あたりの決め打ちの需要（`DEMAND_TARGET_FACTORS.construction`）を Brick には使わない。煉瓦の工房の人数は、要る量 × 1単位の手間（判断 3、1人日）から出る | **B**: 今のまま（煉瓦が足りない分、石切場の無い町の石積みが進まない。住宅のバックログが小さい間は住宅に効かない）。**C**: `townMasonryKgPerPerson` の既定を下げて、作られる量に合わせる | 確定（A、2026-12-22） |
| **9** | 石切場の無い町が石を使わず、石が余ること | **A**: 町が石を使える条件を、町の近くの石切場（`hasQuarryAccess`）から、同じ市場に石切場があることへ広げる。石の余る市場の町は石を使い、煉瓦の要る量が減る | **B**: 今のまま（石の値段が値の約0.35 で止まる。石切りの雇いが値段で減る） | 確定（A、2026-12-22） |
| **10** | 値の小さい品の客の値段の丸め（Reeds・Clay は値段が値の半分を割ると0になり、売り買いできない） | **A**: 客の値段（`customerBuyPrice`・`customerSellPrice`）を、市場の値段と同じ小数4桁で持つ。払う額は今どおり小数2桁 | **B**: 今のまま（0なら取引しない） | 確定（A、2026-12-22） |
| **11** | 田舎の粘土の量が需要で増えないこと（煉瓦が要る量の7〜11%で止まり、陶器が約半分に減った） | **A**: 粘土の採れるセル（今の配置の条件、海岸か川）のある市場では、農家が市場の要る量（煉瓦と陶器）まで粘土を掘る。掘る手間は、1単位の値（0.01 SP、日当 0.018 SP で約0.5人日）から数える | **B**: 粘土の量は今のまま、陶器の要る量を先に取り置き、残りを煉瓦に回す（陶器は戻るが、煉瓦は今より減る）。**C**: 今のまま | 確定（A、2026-12-22） |
| **12** | 石の値段が町の建設の要る量を見ていないこと（石切場が1年目に切り過ぎて2年目からほぼ止まり、在庫が尽きた市場でも値段が値の約0.6 にとどまる） | **A**: 煉瓦と同じく、町の建設の石の要る量（`getAnnualMasonryNeedByMarket`）を石の値段の需要に足し、石切場は在庫が要る量の数か月分に足りない分だけ切る | **B**: 値段の需要に足すだけ（切り過ぎと止まりの波は残る見込み）。**C**: 今のまま（在庫が減るにつれて、石の足りない市場が増えるおそれ） | 確定（A、2026-12-22） |

- 判断 8 と 9 は一緒に効く。9 で石を使う町が増えれば、8 で作る煉瓦は少なくて済む。
- 判断 10 の案 A は全ての品の客の値段に効く（丸めの差の分）。golden が変わる。

## 出典

- Alexander, J. S. "Building Stone from the East Midlands Quarries: Sources, Transportation and Usage." *Medieval Archaeology* 39（1995）: 107–135.【直読】
- Bachrach, B. S. "The Cost of Castle Building: the case of the tower at Langeais, 992–994." In Reyerson & Powe (eds), *The Medieval Castle: Romance and Reality*（1984）.【二次】
- Buringh, E., Campbell, B. M. S., Rijpma, A. & van Zanden, J. L. "Church building and the economy during Europe's 'Age of the Cathedrals', 700–1500 CE." *Explorations in Economic History*（2020）. https://aukerijpma.nl/papers/churchbuilding.pdf【直読】
- DeLaine, J. *The Baths of Caracalla*（1997）, 表9.【二次】
- Gimpel, J. *The Medieval Machine*（1976）.【二次】
- Knoop, D. & Jones, G. P. *The Mediaeval Mason*（1933）.【二次】
- Peers, C. R. *Kirby Muxloe Castle, near Leicester*（HMSO, 1917）. https://en.wikisource.org/wiki/Kirby_Muxloe_Castle_near_Leicester【直読】
- Rogers, J. E. T. *A History of Agriculture and Prices in England*, vol. 1（1866）.【直読】
- Rümelin, H. "Zur Geschichte der Ziegelproduktion in Lüneburg." In *Ton – in Form gebracht*（Celle, 1998）. https://www.stadtarchaeologie-lueneburg.de/pdf/rue1998.pdf【直読】
- Salzman, L. F. *English Industries of the Middle Ages*（1923）, 第5・7章. https://www.gutenberg.org/ebooks/48588【直読】
- *Victoria County History, East Riding* vol. 1, "Medieval Hull." https://www.british-history.ac.uk/vch/yorks/east/vol1/pp11-85【直読】
- Wikipedia: "Vale Royal Abbey"、"Norwich city walls"、Salisbury Cathedral.【二次】
- thatchinginfo.com: "Thatching in Kent & Surrey"、"Thatching in the Later Middle Ages."【二次】
