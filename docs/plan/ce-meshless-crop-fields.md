# メッシュなしCEの3D表示に畑の作物・休閑地・枕地を立てる（試作）

状態: 試作（2026-12-26）。小麦が先で、同じ日に残りの畑を足した。計測と画像は `temp/wheat-field/REPORT.md` と `temp/crop-fields/REPORT.md`（Git管理外）。

## 1. 対象

`耕作地を表示`（`Show farmland`、`fmg-city-editor:land-use-view` の `visible`、既定 `true`）で出る耕地（`environment.landUse`）を、3D表示だけで立体にする。

| データ | 3Dで描く物 |
| --- | --- |
| `furlongs` の `course: "winter"` | 小麦 |
| 〃 `course: "spring"` | 大麦・オーツ麦・ソラマメ。短冊（`strips`、selion）ごとに決める |
| 〃 `course: "fallow"` | 犂で起こした畝のある土、土くれ、雑草 |
| `zones` の `kind: "arable"` のうち、短冊でない所（枕地・畑の道・端切れ） | 踏まれて食まれた草地 |

- 二圃制の土地（`landClass` が `steppe`・`desert`）には春作が無く、小麦と休閑だけになる。
- `meadow`・`pasture`・`wild` は草地や林で、畑ではない。今も平らな単色のまま。
- `FarmPlot`（`farm-plot`・`farm-row`、`VectorLandscape.farms`）は、メッシュなしの都市生成では作られない（`civic.ts` が空の配列を入れる）。メッシュありの都市を変換した時（`legacyLandscape.ts`）だけに入るので、対象にしていない。
- 畑のデータ・生成・2D・GLB出力は変えない。春作の種類はデータに無く、表示の時に決める。メッシュありCE（`farmMeshes.ts`）も変えない。
- 表示月に関わらず、小麦が実った頃（7月末〜8月）の姿を描く。
- 三圃制の畑は時代の条件なしで作られ、20世紀の町にも出る。草丈だけを町の時代（`context.historicalPeriod`）に合わせ、畑のデータと2Dは時代で変えない。

## 2. 史料と仮定

### 小麦

| 項目 | 採用値 | 根拠 |
| --- | --- | --- |
| 草丈 | 時代で変える（下の表） | 下の表 |
| 芒（のぎ） | 4割の穂に付ける | リベット小麦（*T. turgidum*）は中世イングランドの複数の遺跡で出る。芒の有無と割合は仮定 |
| 播種 | 列を作らない | 手まきが普通で、すじまき機は1701年頃以降 |
| 畝 | 高さ0.38 m、幅は短冊の幅 | 残る畝は高さ0.5〜0.6 m、間隔3〜20 m。高さは控えめにした仮定 |
| 小麦の密度 | 見た目で決めた | 仮定 |
| 雑草の花（ポピー・ヤグルマギク・ムギセンノウ） | 下の「雑草の花」 | 形と寸法は植物誌、量は仮定 |

草丈（土から穂の上端までの平均。`cropPeriod.ts` の `WHEAT_BY_PERIOD`）:

| 時代 | 草丈 | 根拠 |
| --- | --- | --- |
| `classicalAntiquity`〜`maritimeEra`（〜1750年） | 1.6 m | 在来種の小麦は普通1.6 mに達した（Sustainable Food Trust）。中世の作物は平均約1.6 m（The Land。作物名の明記なし）。古代は中世と同じとする仮定 |
| `preIndustrialEra`（1750〜1830年） | 1.5 m | 1800年頃もまだ在来種（1.6 m）だが、18世紀半ばから背の高い弱い系統が除かれ始めた。1.5 mは仮定 |
| `steamEra`（1830〜1880年） | 1.3 m | 1860年代の Squareheads Master が約1.3 m |
| `industrialChemistryEra`（1880〜1910年） | 1.2 m | 前後の値の間を取った仮定 |
| `petroleumEra`（1910〜1950年） | 1.1 m | 1916年の Yeoman が約1.1 m |
| `rocketryEra`（1950〜2000年） | 0.9 m | 矮性遺伝子を持つ品種が1970年代から普及し、0.80〜0.85 m（Pujol-Andreu 2011。検索の要約で確認し、本文は未読）。普及前の背の高い品種も含む時代なので少し高く取った |

- 時代が不明な時は1.6 m。The Land の「19世紀初めに約1.2 m」は作物一般の値なので、小麦に絞った上の値を優先した。
- 大きく低くなったのは20世紀後半で、18〜20世紀前半はゆるやかに低くなった。
- 倒伏: 1.3 m以上の時代だけ、株の約1%を数 mのまとまりで倒す。割合は見た目で決めた仮定。

### 雑草の花

麦と一緒に生える雑草で、作物ではない。寸法は植物誌の範囲から取った。

| 花 | 作った形 | 植物誌の値 |
| --- | --- | --- |
| ポピー（*Papaver rhoeas*） | 花びら4枚が重なる椀形（長さ約35〜41 mm）、根元に黒い斑、青黒い雄しべ、うつむく毛の生えたつぼみ、平らなふたの付いた実（約16 mm） | 花びら30〜45 mm、根元に暗い斑、実10〜20 mm、草丈は約80 cmまで |
| ヤグルマギク（*Centaurea cyanus*） | うろこ状の卵形の台（約14 mm）、先が裂けた筒の外花（約22 mm）、中央は濃い紫 | 台10〜16 mm、外花20〜25 mm、草丈20〜100 cm |
| ムギセンノウ（*Agrostemma githago*） | 花びら5枚のラッパ形（径約45 mm）、桃紫、喉は淡い。花びらより長い細い萼片5本 | 径は5 cmまで、萼片は花びらより長い、草丈は約1 mまで |

- 収穫期なので、ポピーの株の35%は実だけにした（割合は仮定）。つぼみがうつむくことは、出典では確かめていない。
- 花の高さは麦の草丈の約0.6〜0.95倍で、上限は1.35〜1.45 m。大半は穂より下、一部は穂の高さで咲く。背の高い麦の中で茎が伸びたと見なした仮定で、植物誌の草丈（約1 mまで）を超える株がある。
- 量は1 m²に約0.8株。数 m〜十数 mのまとまりで濃淡を付け、畑の縁では多くする。量は見た目で決めた仮定である。

時代ごとの量（`cropPeriod.ts` の `weeds`。中世を1とする割合）:

| 時代 | ポピー | ヤグルマギク | ムギセンノウ |
| --- | --- | --- | --- |
| `industrialChemistryEra` まで（〜1910年） | 1 | 1 | 1 |
| `petroleumEra`（1910〜1950年） | 0.9 | 0.7 | 0.25 |
| `rocketryEra`（1950〜2000年） | 0.03 | 0.01 | 0 |

19世紀末からの種の選別の改良で減り始め、ムギセンノウへの影響が大きかった。その後、除草剤・肥料・新品種で大きく減った。減る順序は出典によるが、数値はすべて仮定である。

花の出典（検索結果の要約で確認し、本文は未読）: [Flora of New Zealand（ポピー）](https://floraseries.landcareresearch.co.nz/taxa/a48b023f-2133-470e-bf22-9a0f73274e06)、[Flora Europaea（ポピー、Plazi）](https://publication.plazi.org/GgServer/html/1213417EFEE6FEE4CE3AFEBC4D7BC445)、[VicFlora（ポピー）](https://vicflora.rbg.vic.gov.au/flora/taxon/1d9d59f0-bdbd-4118-9bc0-51785bd44ea4)、[Flora of New Zealand（ヤグルマギク）](https://floraseries.landcareresearch.co.nz/taxa/57e9c98d-eb0c-477b-9e5b-7836fcf363cb)、[Plazi（ヤグルマギク）](https://publication.plazi.org/GgServer/html/90236A289C64F563F8B7F28C15FD4651)、[VicFlora（ムギセンノウ）](https://vicflora.rbg.vic.gov.au/flora/taxon/066368fd-17dc-4bca-945f-5db7d612fc9b)、[RHS（ムギセンノウ）](https://www.rhs.org.uk/Plants/47005/Agrostemma-githago/Details)、[Wildlife Trusts「Arable fields」](https://www.wildlifetrusts.org/node/1783)、[Cambridge University Botanic Garden「Arable weeds」](https://www.botanic.cam.ac.uk/the-garden/plant-list/arable-weeds/)。

草丈などの出典: [Sustainable Food Trust「A brief history of wheat」](https://sustainablefoodtrust.org/news-views/a-brief-history-of-wheat/)、[Pujol-Andreu 2011「Wheat varieties and technological change in Europe」](https://www.researchgate.net/publication/273430491_Wheat_varieties_and_technological_change_in_Europe_19th_and_20th_centuries_New_issues_in_economic_history)、[Wikipedia「Norin 10 wheat」](https://en.wikipedia.org/wiki/Norin_10_wheat)、[The Land「Continuous Grain Cropping」](https://thelandmagazine.org.uk/articles/continuous-grain-cropping)、[Met Museum「Corne Fields」](https://www.metmuseum.org/pt/perspectives/corne-fields)、[リベット小麦の研究（2025）](https://ideas.repec.org/a/taf/yenvxx/v30y2025i4p323-340.html)、[Historic England Burton Dassett](https://historicengland.org.uk/research/results/reports/4184/PLANTECONOMYATBURTONBASSETTADESERTEDMEDIEVALVILLAGEINSOUTHWARICKSHIRE)、[ASME「Jethro Tull」](https://www.asme.org/topics-resources/content/jethro-tull)、[Wikipedia「Ridge and furrow」](https://en.wikipedia.org/wiki/Ridge_and_furrow)。検索結果の要約で確かめたものが多く、本文を読んだのは Sustainable Food Trust・Norin 10・The Land・Ridge and furrow の4件である。

### 春作

| 項目 | 採用値 | 根拠 |
| --- | --- | --- |
| 作物 | 大麦・オーツ麦・豆 | 春の耕区には大麦・オーツ麦・エンドウ・豆・ベッチを手でばらまいた（Henham History、ノッティンガム大学の Laxton の解説） |
| 割合（`springCrops.ts` の `SPRING_SHARES`） | 大麦45%・オーツ麦35%・ソラマメ20% | 仮定。全国の作付面積の割合（Campbell）は、数値を確認できなかった |
| 並び | 隣り合う2短冊までを同じ作物にし、束の名前と番号から決める | 仮定。耕作者ごとに作物が違い得るため |
| 大麦の草丈 | 1.3 m（1880年〜1.15、1910年〜1.05、1950年〜0.8） | 1820年からの在来種 Chevallier は試験で1.20〜1.45 m、2004年の品種 Tipple は0.70〜0.91 m（Goddard ほか 2019）。1820年より前と途中の値は仮定 |
| 大麦の形 | 二条。穂7〜10 cm、芒10〜14.5 cm、実ると首が曲がって穂が垂れる | 穂は10 cmまで（SEINet）、芒は6〜17 cm、穂は直立か垂れる（SEINet・Flora of New Zealand） |
| オーツ麦の草丈 | 1.25 m（1910年〜1.15、1950年〜1.0） | 欧州の在来種約1,000点の平均1.237 m。後の値は仮定 |
| オーツ麦の形 | 垂れる小穂（23〜27 mm）が開いて付く円錐花序（20〜30 cm）。葉の幅は約15 mm、一部はまだ緑 | 小穂22〜27 mm・花序20〜40 cm・葉の幅5〜15 mm（Kew GrassBase） |
| ソラマメの草丈 | 1.2 m（全時代） | 0.5〜1.8 m（Wikipedia「Vicia faba」）。範囲の中の値は仮定 |
| ソラマメの形 | 太い茎、灰緑の葉（小葉2〜3対）、長さ5.5〜8.5 cmの莢が下から黒くなる。下の葉は黄色くなって落ちる | 茎は四角、小葉2〜7枚、莢5〜10 cmで黒褐色に熟す（Wikipedia）。熟すと葉が落ち、莢、茎の順に黒くなり、収穫は8月末〜9月末（Teagasc） |

- 小麦が実る頃のソラマメは収穫の前なので、上は緑、下は熟した姿にした。エンドウは、茎が弱く45〜60 cmで倒れて広がるので姿が大きく違い、今回は作っていない。
- 18世紀までの品種の草丈は資料が無く、すべて19世紀以降の在来種の値から推した。

### 休閑地と枕地

| 項目 | 採用値 | 根拠 |
| --- | --- | --- |
| 犂起こし | 起こした土の筋（幅約27 cm）と土くれ | 1回目は4〜5月、2回目は6月末から（雑草の根を出すため少し深い）、3回目は10月（Henham History）。筋の幅は仮定 |
| 雑草の戻り方 | 短冊の45%は起こしたばかり、35%は戻り始め、20%は草が多い（`fallowGreenness`） | 仮定 |
| 放牧 | 草を低くした。家畜は置いていない | 休閑地に羊や牛を放し、糞を入れた（Henham History） |
| 雑草 | イネ科の草・カミツレの仲間・ギシギシ・アザミ | アザミとギシギシは中世の畑の雑草（Henham History。休閑地に限った記述ではない）。残りの2つと量は仮定 |
| 枕地 | 踏まれた短い草に、土の見える所がまだらに混じる | 牛と犂が向きを変えた場所（Laxton の解説、Wikipedia「Ridge and furrow」）。草地か裸地かを述べた資料は確認できず、仮定 |

出典: [Henham History「Medieval Farming」](https://www.henhamhistory.org/medieval-farming/)、[University of Nottingham「Arable farming (Laxton)」](https://nottingham.ac.uk/manuscriptsandspecialcollections/learning/laxton/theme2/arablefarming.aspx)、[Goddard ほか 2019（Chevallier 大麦）](https://pmc.ncbi.nlm.nih.gov/articles/PMC6636724)、[Kew GrassBase「Avena sativa」](https://static1.kew.org/data/grasses-db/www/imp01113.htm)、[Wikipedia「Vicia faba」](https://en.wikipedia.org/wiki/Vicia_faba)、[Wikipedia「Pea」](https://en.wikipedia.org/wiki/Pea)。以上は本文を読んだ。次は検索結果の要約だけで確認した: [欧州のオーツ麦在来種](https://pmc.ncbi.nlm.nih.gov/articles/PMC4965477)（要約に出典の対応が無く、URLは候補）、[SEINet「Hordeum vulgare」](https://biokic3.rc.asu.edu/seinet/ecoflora/portal/taxa/index.php?tid=216979)、[Flora of New Zealand「Hordeum」](https://floraseries.landcareresearch.co.nz/taxa/ec5315a9-ae7a-403b-9af4-f39f1484c0c2)、[Teagasc「Beans: harvest」](https://teagasc.ie/crops/crops/break-crops/beans/harvest/)、[SARE「Field Peas」](https://sare.org/publications/managing-cover-crops-profitably/legume-cover-crops/field-peas)。Historic England の「Field Systems」は開けなかった。

## 3. 描き方

| 距離 | 描く物 |
| --- | --- |
| 11 m未満 | 形を作った茎（`stand`、1株1,065三角形）を板の株に足す |
| 60 m未満 | 切り抜きの板の株（`cards`、1株24三角形、1 m²に約1.6株） |
| 9 m未満 | 雑草の花の立体（8種類、1株448〜726三角形） |
| 9〜60 m | 同じ立体から焼いた花の絵（1株10三角形。横から2枚、急な角度では上から1枚） |
| 全距離 | 畝の起伏が付いた作物の面（`canopy`）と、縁の側面（`sides`） |

- 素材は最も高い1.6 mで1つだけ作る。低い時代は、拡大縮小せず、藁の根元を切り落とす（`cropMaterials.ts` の `cut`）。穂・芒・葉の大きさは変わらず、短い草丈用の素材は要らない。
- 時代の草丈が変わると、小麦の層だけを作り直す（`addWheat` の `habit`）。
- 畑の内側の板は、面の下に隠れる部分を描かない。面を先に描き、隠れた画素の計算も省く。これが成り立つのは、カメラが面より上か畑の外にある時だけである。
- カメラが穂の中へ下りると（草丈+0.1 mから草丈の0.6倍まで）、面はカメラより先に土の中へ沈み、板の足も同じ割合で土まで伸びる（`cropSunk`）。面は常にカメラより下にあるので、下から見て宙に浮くことがない。横から入る時は、縁の1.6 m手前から1 m手前までで切り替える（カメラは1 mより近い物を描かないため）。
- 株の根元は、土の面と同じ三角形の上に置き、足元だけ傾きに合わせる（`soilAt`、`clumpSlope`）。丸い畝の計算値に置くと、最大約5 cm浮く。
- 面は手元で最大0.5 m沈んで暗くなり、株の隙間をふさぐ。土から0.35 mより下へは沈めない（地面の色が透けるため）。34〜60 mで穂の高さまで上がり、株は面の中へ沈む。消える瞬間は見えない。カメラが高い時は、手元でも面を上げる。
- 雑草の花は麦の板に焼き込まず、1株ずつ置く。絵は `cards` の3番目の区画に入れたので、テクスチャは増えない。9 mの前後で、同じ株・同じ高さ・同じ傾きのまま立体と絵が入れ替わる。遠くの絵は全部で1回、近くの立体は種類ごとに1回の描画で済む。
- 60 mより遠くの面（`canopy`）と縁の側面（`edge`）には花を描かない。大半が穂より下で、遠くからは見えないため。
- 畝は地面を動かさず、作物の高さで表す。畝間は作物も低い。
- 株は区画（16 m、茎は4 m）ごとに、短冊の多角形から決まった乱数で置く。カメラが動いた時だけ作り、使い回す。数の上限は `cropTileLimit`。
- 起伏のある地面では、下の耕地の面と同じ `polygonOffset` を付ける。無いと、遠くで耕地の色に隠れる。畑全体も、ほかの地面の面と同じ0.12 m（`RELIEF_LIFT_METERS`）だけ上に置く。無いと、畝間に草地が出る。
- 作物の足元の土（`floor`）には `polygonOffset` を付けない。真横から見た面が茎の手前に線で出るためで、代わりに距離に応じて少し持ち上げる（`FLOOR_LIFT`）。
- 土の縁は、外側に短冊が無い所では側面の後ろまで引っ込める（`SOIL_INSET`）。
- 小麦は影を受けるが、落とさない（`userData.castsNoShadow`）。
- 読み込み中と失敗時は今の平らな短冊を描く。小麦が出た後も、短冊は選択の対象として残す。

### 小麦のほかの畑

- 春作3種は、小麦と同じ仕組み（`createCropFields`）を作物ごとに1層ずつ使う。素材・草丈・色合いだけが違う。小麦の花は春作には出さない。
- 隣の短冊が別の作物なら、境に両方の側面を置く。同じ線に重なるので、カメラを向く側だけを描く。小麦は今までどおり両面を描く。
- 休閑地（`fallow`）は、作物の面と同じ計算で草丈を0にした畝の面。絵の土の筋は短冊の向きに合わせる。11 m未満では土くれの立体、9 m未満では雑草の立体、9〜44 mでは立体から焼いた絵を置く。雑草は24〜44 mで1株ずつ消える。
- 枕地（`headland`）は、平らな耕地の面の形（`BufferGeometry`）を借り、草の絵を貼った面を重ねる。草の株は、耕地の中で短冊に入らない点だけに植える（`headlandPlan.ts`）。
- 土と草の絵は高さを持ち、近くでは光の当たり方に凹凸が出る。遠くでは絵の繰り返しを隠すため、向きと大きさを変えた2枚目を混ぜる。
- 作物の足元にも休閑地と同じ土を敷く（`floor`、カメラから60 m以内の束だけ）。低い視点で足元に単色が見える不具合は、これで無くなった。
- 鋭い角で作物の面が側面を突き抜けていたので、角の引っ込め方を直した（`inward`）。小麦で変わったのは、この値だけ。
- 畑は短冊や束ごとに小分けにし、1コマに約6 msずつ敷く（`planCropSteps`、`BUILD_BUDGET_MS`、2026-12-31）。町の中では1種類ずつ順に敷き（`fieldTurns`）、その種類が全部敷けるまで平らな畑も見せておく。
- 読み込みは作物ごとで、町に無い作物の素材は読まない。土と草の素材だけが読めない時は、作物は立ち、休閑地と枕地は平らなまま。

## 4. ファイル

- 素材: `assets-src/crops/`（共通の `crop_kit.py`、作物ごとの `wheat.py`・`barley.py`・`oats.py`・`beans.py`、休閑地と枕地の `ground.py`、麦の花の `weeds.py`）。`npm run assets:crops` で `public/models/crops/` と `cropAssetManifest.json` を作る。`-- --only=barley,ground` で一部だけ、`-- --pieces-only` で形だけを作り直す。
- 描画（`src/city3d/three/`）: `cropPeriod.ts`（時代別の草丈と雑草の量）、`cropFieldPlan.ts`（短冊の上の配置）、`headlandPlan.ts`（枕地の配置）、`springCrops.ts`（春作の割り当てと休閑地の草の量）、`cropFields.ts`（区画の出し入れ）、`cropWeeds.ts`・`cropWeedMaterials.ts`（雑草）、`cropMaterials.ts`（作物）、`groundMaterials.ts`（土と草）、`cropAssets.ts`（読み込み）
- CE側: `groundUseSurfaces.ts` の `openFields`、`landscapeLayers.ts` の `addOpenFields`

## 5. 残る点

- 高解像度（DPR 2）では、畑の中でGPUが約3.4 ms増える（草丈を直す前は約5 ms）。
- 20世紀後半の小麦も穂の形・芒の割合・密度は昔と同じで、草丈と花の量だけが違う。実際の現代品種は株が密で、上から見た隙間が少ない。
- 牧草地・放牧地・荒れ地（`meadow`・`pasture`・`wild`）は平らな単色のままで、枕地の草との境がはっきり見える。次に手を付けるなら、枕地の草の絵が使える。
- エンドウ・ライ麦・ベッチは無い。月ごとの姿は、緑・刈り株の素材と、`SeasonSettings` による切り替えが要る。
- 休閑地と枕地に家畜はいない。枕地に轍や踏み跡の筋は無い。
- 1830年以降の草丈と花は、今のCEの画面では見られない。メッシュなしCEの都市生成が `preIndustrialEra`（〜1830年）までしか対応していない（`supportsUrbanMorphology`）ため。
- カメラは1 mより近い物を描かないので、花も1 mより近くでは消える。
- 上から5 mほどで見ると、オーツ麦の株が丸い塊に見える。
- 目の高さが土から約0.4 mより低いと、画面の下端で1 mより近い土が切れ、単色の土色や草地が見える。直すにはCE全体のカメラの設定（`near`）を変える必要がある。
- 起伏のある町で、麦の面に細い線が1本見えることがある（`canopy` の `polygonOffset` が原因とみられる）。
