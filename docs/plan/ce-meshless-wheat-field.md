# メッシュなしCEの3D表示に小麦畑を立てる（試作）

状態: 試作（2026-12-26）。計測と画像は `temp/wheat-field/REPORT.md`（Git管理外）。

## 1. 対象

`耕作地を表示`（`Show farmland`、`fmg-city-editor:land-use-view` の `visible`、既定 `true`）で出る三圃制の畑のうち、冬作の耕区だけを3Dで小麦として描く。

- 元データは `environment.landUse.furlongs` の `course: "winter"`。短冊（`strips`、selion）をそのまま使う。`FarmPlot`（`farm-plot`・`farm-row`）は別の経路で、対象ではない。
- 春作・休閑・畑のデータ・生成・2D・GLB出力は変えない。メッシュありCE（`farmMeshes.ts`）も変えない。
- 表示月に関わらず、実った小麦を描く。
- 三圃制の畑は時代の条件なしで作られ、20世紀の町にも出る。草丈だけを町の時代（`context.historicalPeriod`）に合わせ、畑のデータと2Dは時代で変えない。

## 2. 史料と仮定

| 項目 | 採用値 | 根拠 |
| --- | --- | --- |
| 草丈 | 時代で変える（下の表） | 下の表 |
| 芒（のぎ） | 4割の穂に付ける | リベット小麦（*T. turgidum*）は中世イングランドの複数の遺跡で出る。芒の有無と割合は仮定 |
| 播種 | 列を作らない | 手まきが普通で、すじまき機は1701年頃以降 |
| 畝 | 高さ0.38 m、幅は短冊の幅 | 残る畝は高さ0.5〜0.6 m、間隔3〜20 m。高さは控えめにした仮定 |
| 密度・雑草（ポピー・ヤグルマギク・ムギセンノウ） | 見た目で決めた | 仮定 |

草丈（土から穂の上端までの平均。`wheatPeriod.ts` の `WHEAT_BY_PERIOD`）:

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
- 花（雑草）は、除草剤が広まる1950年以降は出さない（仮定）。

出典: [Sustainable Food Trust「A brief history of wheat」](https://sustainablefoodtrust.org/news-views/a-brief-history-of-wheat/)、[Pujol-Andreu 2011「Wheat varieties and technological change in Europe」](https://www.researchgate.net/publication/273430491_Wheat_varieties_and_technological_change_in_Europe_19th_and_20th_centuries_New_issues_in_economic_history)、[Wikipedia「Norin 10 wheat」](https://en.wikipedia.org/wiki/Norin_10_wheat)、[The Land「Continuous Grain Cropping」](https://thelandmagazine.org.uk/articles/continuous-grain-cropping)、[Met Museum「Corne Fields」](https://www.metmuseum.org/pt/perspectives/corne-fields)、[リベット小麦の研究（2025）](https://ideas.repec.org/a/taf/yenvxx/v30y2025i4p323-340.html)、[Historic England Burton Dassett](https://historicengland.org.uk/research/results/reports/4184/PLANTECONOMYATBURTONBASSETTADESERTEDMEDIEVALVILLAGEINSOUTHWARICKSHIRE)、[ASME「Jethro Tull」](https://www.asme.org/topics-resources/content/jethro-tull)、[Wikipedia「Ridge and furrow」](https://en.wikipedia.org/wiki/Ridge_and_furrow)。検索結果の要約で確かめたものが多く、本文を読んだのは Sustainable Food Trust・Norin 10・The Land・Ridge and furrow の4件である。

## 3. 描き方

| 距離 | 描く物 |
| --- | --- |
| 11 m未満 | 形を作った茎（`stand`、1株1,065三角形）を板の株に足す |
| 60 m未満 | 切り抜きの板の株（`cards`、1株24三角形、1 m²に約1.6株） |
| 全距離 | 畝の起伏が付いた作物の面（`canopy`）と、縁の側面（`sides`） |

- 素材は最も高い1.6 mで1つだけ作る。低い時代は、拡大縮小せず、藁の根元を切り落とす（`wheatMaterials.ts` の `cut`）。穂・芒・葉の大きさは変わらず、短い草丈用の素材は要らない。
- 時代の草丈が変わると、小麦の層だけを作り直す（`addWheat` の `habit`）。
- 畑の内側の板は、面の下に隠れる部分を描かない。面を先に描き、隠れた画素の計算も省く。
- 面は手元で最大0.5 m沈んで暗くなり、株の隙間をふさぐ。土から0.35 mより下へは沈めない（地面の色が透けるため）。34〜60 mで穂の高さまで上がり、株は面の中へ沈む。消える瞬間は見えない。カメラが高い時は、手元でも面を上げる。
- 畝は地面を動かさず、作物の高さで表す。畝間は作物も低い。
- 株は区画（16 m、茎は4 m）ごとに、短冊の多角形から決まった乱数で置く。カメラが動いた時だけ作り、使い回す。数の上限は `wheatTileLimit`。
- 起伏のある地面では、下の耕地の面と同じ `polygonOffset` を付ける。無いと、遠くで耕地の色に隠れる。
- 小麦は影を受けるが、落とさない（`userData.castsNoShadow`）。
- 読み込み中と失敗時は今の平らな短冊を描く。小麦が出た後も、短冊は選択の対象として残す。

## 4. ファイル

- 素材: `assets-src/crops/`、`npm run assets:crops`（`--pieces-only` で形だけを数秒で作り直す）→ `public/models/crops/wheat/`、`cropAssetManifest.json`
- 描画: `wheatPeriod.ts`（時代別の草丈）、`wheatFieldPlan.ts`（配置の計算）、`wheatFields.ts`（区画の出し入れ）、`wheatMaterials.ts`、`wheatAssets.ts`、`landscapeLayers.ts` の `addWheat`

## 5. 残る点

- 高解像度（DPR 2）では、畑の中でGPUが約3.4 ms増える（草丈を直す前は約5 ms）。
- 20世紀後半の小麦も穂の形・芒の割合・密度は昔と同じで、草丈と花の有無だけが違う。実際の現代品種は株が密で、上から見た隙間が少ない。
- 畑の間の枕地と、春作・休閑の畑は平らな単色のままで、小麦との差が目立つ。
- 春作（大麦・エンドウ等）は、株とテクスチャを足せば同じ仕組みで描ける。休閑は低い草と土の面、月ごとの姿は緑・刈り株の素材と、`SeasonSettings` による切り替えが要る。
