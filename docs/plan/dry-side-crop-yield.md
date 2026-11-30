# 雨の少ない側の作物の収穫

## 0. 決定記録

- 2026-11-25、ユーザーの依頼。[dry-pastoral-diet.md](dry-pastoral-diet.md) の案E（雨の少ない側の収穫を史料で確かめる）を進め、Crop climate guide のコードと照らして、適切な収穫を設計し直す。
- 2026-11-25、設計。ECOCROP の雨の`min`から`idealMin`までの直線をそのまま収穫の割合に掛けるのをやめ、昔の少ない手入れの畑が満作に届く雨を`min + (idealMin − min) / 3`とする（§4）。
- 2026-11-25、ユーザーの決定（§6）。
  - 技術で満作の雨を動かす案は、最初の段では入れない。
  - 小麦の下限250 mm を中世にも使う。
  - 凶作と干ばつの二重の数えは、計測の結果を待って決める。
  - ほかの作物は作物ごとの史料で確かめない（3で割る決まりを使う）。
  - 休閑は水の量ではなく、土の栄養か pH によると思われるので、この設計では扱わない。
- 2026-11-25、ユーザーの許可。FMG の雨の少ない土地の降水量を、100 mm 刻みから50 mm 刻みにしてよい（§4.5）。
- 2026-11-25、ユーザーの決定。50 mm の刻みは全てのセルに使う（§6の6）。
- 2026-11-26、実装と計測。§7の1〜5を終えた。地図2103の24か月で、300 mm 台の収穫は作付け1 ha に約140 → 約390 kg、畑の大人は住む大人の119% → 59%。人・値段・食べ物に困る市場はほぼ変わらず、町の人は約1.3%多い（[dry-yield-20261125.md](../analytics/dry-yield-20261125.md)）。

## 1. 問題

- 地図2103の収穫の低い乾いた所（雨約310〜350 mm）は、作付け1 ha に約160 kg しか取れない（[dry-pastoral-diet.md](dry-pastoral-diet.md) §3）。新しい1人の穀物の量では、1人に2.4〜3.2 ha の畑が要り、畑の大人が住む大人の110〜130%になる。
- 史料では、同じくらいの雨の土地で中世の人は穀物を主に食べ、乾いた畑から作付け1 ha に約400〜900 kg 取れた（[dry-pastoral-diet.md](dry-pastoral-diet.md) §4）。
- シムは史料の2.5〜5倍低い。

## 2. 今の仕組み（コード）

- 作物の雨の範囲は [stapleCrops.ts](../../src/data/stapleCrops.ts) の`STAPLE_CROP_PROFILES`の`precipitation`（`min`・`idealMin`・`idealMax`・`max`、100 mm 単位）。値は FAO ECOCROP の絶対の範囲と最適の範囲（[staple-crop-climate.md](staple-crop-climate.md)）。
- Crop climate guide（[CropClimateDialog.tsx](../../src/extensions/economy/ui/dialogs/CropClimateDialog.tsx)）は、同じ`precipitation`を描く。薄い帯が`min`〜`max`、濃い帯が`idealMin`〜`idealMax`。表の幅は0〜作物の`max`の最大 × 1.1。
- 適性（`getStapleCropSuitability`）は、気温の適性 × 雨の適性 × 土の割合（合わない土0.55）。雨の適性（`precipitationSuitability`）は、雨の少ない側で`min`の0から`idealMin`の1まで直線で上がる。
- 収穫（`calculateYieldKgPerHectare`、agriculturalLandUse.ts）は、450 kg × Σ（作付けの割合 × 適性 × 作物の倍率 × 年の作付けの回数）× 土・塩・洪水・干ばつ・技術の倍率。雨の適性が、そのまま収穫の割合になる。
- 灌漑は、`idealMin`まで雨を足すように水を求める（`calculateRiverIrrigationResults`）。
- 雨の多い側は、史料で直した（`WET_TOLERANCE_AT_MAX`、[staple-crop-climate.md](staple-crop-climate.md)）。雨の少ない側は ECOCROP のまま。

ガイドの300 mm（添付のスクリーンショット）で、コードの雨の適性は次のとおり。小麦・スペルト小麦・ライ麦・えんどう豆・ひよこ豆は0、大麦とキビは0.33、燕麦0.17、そら豆0.13、レンズ豆0.14、カブ0.2。

## 3. 史料

ECOCROP の最適の範囲は、今の多くの肥料を使う畑で、水が収穫を止めない雨の目安。昔の畑は肥料（窒素）が少なく、水より先に地力で収穫が止まった。そのため、昔の満作は今の満作より少ない雨で届く。

| 土地 | 年の雨 | 作物 | 収穫 | 出典 |
|---|---:|---|---|---|
| アッティカ（古典期のモデル） | 約400 mm | 大麦が主、小麦 | 播いた畑1 ha に小麦約625 kg・大麦約770 kg（1911〜50年の平均 629・794 kg に基づく） | Garnsey 1988（Moreno の要約から） |
| カスティーリャの高原 | 約350〜430 mm | 小麦（1年おきの休閑） | 1 ha に500〜1,000 kg、種を引いて約400〜900 kg（16世紀） | [dry-pastoral-diet.md](dry-pastoral-diet.md) §4 |
| シリアの安定区分2 | 250〜350 mm（3年に2年以上） | 小麦と大麦がほぼ同じ広さ | — | FAO（1997〜99年、小麦48.2万 ha・大麦51.7万 ha） |
| シリアの安定区分3 | 250 mm 以上が2年に1年 | 大麦が主、小麦は少し | — | FAO（大麦46.7万 ha・小麦6.8万 ha） |
| シリアの安定区分4 | 200〜250 mm | 大麦か放牧のみ | — | FAO（大麦47.7万 ha・小麦1.1万 ha） |
| シリア全体の大麦 | 主に200〜350 mm | 大麦 | 1 ha に約500 kg（1983年の調べ） | FAO（Mazid と Hallajian 1983） |
| メソポタミア北部（昔の天水の畑） | 200〜300 mm の不確かな帯とその周り | 大麦 | 1 ha に300〜600 kg 超、乾いた所の平均400〜500 kg | Wilkinson 1994・1997、van Driel 2000（考古のモデル論文の要約から） |
| 同 | 200 mm（冬の雨） | 大麦 | 実る最低の雨。大きな村は300 mm の線より南に無い | Jursa |
| イングランド（物差し） | 約600〜900 mm | 小麦・ライ麦・大麦・燕麦 | 作付け1 ha に種を引いて432 kg（小麦537・大麦519） | Broadberry ほか 2010 |

雨と収穫の形:

- 今の小麦の水の使い方の物差し（French と Schultz 1984）は、収穫 = 20 kg/ha/mm ×（使った水 − 110 mm）。最初の約110 mm は土から蒸発し、それより上で収穫は水に比例して上がり、地力などほかの限りで止まる。少ない手入れの畑では、比例の後に早く平らになる。
- 雨の少ない側の形は「下限から直線で上がり、満作で平ら」のままでよい。直すのは平らになる所。

分かったこと:

1. 約400 mm で、中世の水準の満作に届いていた。アッティカの小麦は種を引いて約495 kg、イングランドの小麦の約0.92倍。大麦は約640 kg で、イングランドの大麦より多い。カスティーリャ（約350〜430 mm）も、イングランドと同じか多い。
2. 小麦は約250〜300 mm で育てられた。シリアの区分2の雨（1989〜99年の平均274 mm）で、小麦は大麦と同じ広さ。ECOCROP の小麦の下限300 mm は、これより高い。
3. 大麦は200 mm が下限。200〜300 mm で、平均は1 ha に約400〜500 kg（種を引いて約300〜400 kg、イングランドの大麦の約0.6〜0.8倍）。
4. シムで大麦が満作に届くのは500 mm、小麦は750 mm。史料より大麦は約200 mm、小麦は約350 mm 多い。

確かめられていないこと:

- アッティカとメソポタミアの値は、原典ではなく要約から。カスティーリャは16世紀の値。
- シリアの区分の値は今の畑（品種・少しの肥料）。小麦の下限250 mm に、今の硬い小麦の分が入っている恐れがある。
- 史料の平均の収穫には、凶作の年が入っている。シムの干ばつ（`climateFoodStressByCell`）と二重に数えるかは、§6の3。

## 4. 設計

### 4.1 満作に届く雨

雨の少ない側の満作の点を、作物ごとに次の値にする。

> 満作の雨 = `min` + (`idealMin` − `min`) ÷ 3

- 雨の適性は、`min`の0から満作の雨の1まで直線で上がり、そこから`idealMax`まで1。雨の多い側は変えない。
- 3で割るのは、§3の小麦と大麦に合わせた1つの決まり。小麦（下限250 mm）は約417 mm、大麦は300 mm で満作になる。
  - 小麦: アッティカの約400 mm で0.89（史料0.92）、カスティーリャのトレド（約350 mm）で0.6、バリャドリード（約430 mm）で1。
  - 大麦: 250 mm で0.5、275 mm で0.75（史料0.6〜0.8）。300 mm の線（大きな村の南の端）で満作。
- ほかの作物は、作物ごとの史料が無いため、同じ決まりを使う。ECOCROP の最適の範囲の幅が作物の乾きへの強さを表すので、順は ECOCROP のまま残る。
- 値は stapleCrops.ts に1つの定数（`LOW_INPUT_DRY_FULL_YIELD_SHARE = 1/3`）で持ち、関数`getDryFullYieldPrecipitation(range)`で読む。地図の設定にはしない。直した値は史料に合わせた1つの値で、選べる別の正しい値が無いため。今の直線（`idealMin`で満作）は史料に合わない形なので、比べるための選択肢としても残さない。

### 4.2 小麦の下限

- 小麦の`min`を300 mm から250 mm に下げる（§3の分かったこと2）。根拠は staple-crop-climate.md の表に書き足す。
- スペルト小麦（300 mm）・ライ麦（400 mm）・ひよこ豆（300 mm）など、ほかの作物の下限は変えない。史料が無いため。

### 4.3 灌漑の目標

- 灌漑は`idealMin`ではなく、満作の雨まで水を足すように求める。今のままでは、満作に足りている畑にも水を引く。
- 古い呼び方の`irrigationSupplement = true`（`idealMin × 0.8`まで）は、満作の雨までにする。

### 4.4 Crop climate guide

- ガイドは、シムが満作にする範囲を見せる。濃い帯を「満作の雨」〜`idealMax`で描く。
- 説明の吹き出しに、ECOCROP の最適の範囲（`idealMin`〜`idealMax`）を並べて出す。英語と日本語の文言を足す。

### 4.5 降水量の50 mm の刻み

今の刻み:

- 降水量は`grid.cells.prec`（`Uint8Array`、1単位100 mm）。生成（precipitationModel.ts の`generateAnnualPrecipitation`）は小数で雨を積み、最後に`saturatePrecipitation`で切り捨てる。
- そのため乾いた所は200・300・400 mm の3段しか無い。新しい形では、大麦が200 mm で0、300 mm で満作と、1段で0から1に跳ぶ。小麦（250〜417 mm）は300 mm と400 mm の2点しか使わない。
- `grid.cells.prec`を直接読む所は33ファイル（川の流量、湖、バイオーム、道、町の大きさ、洪水、海流、気候の月の値、農業など）。

設計:

1. `grid.cells.prec`（100 mm の整数）はそのまま残す。川・湖・バイオーム・道・町の大きさ・洪水・海流など、今の読み手と、その校正は変えない。
2. 生成で、切り捨てた残りが0.5以上のセルに印を付ける新しい欄`grid.cells.precHalf`（`Uint8Array`、0か1）を足す。上限255のセルは0。
3. precipitationUnits.ts に`getAnnualPrecipitationProxy(gridCells, cellId)`（`prec + 0.5 × precHalf`）を足す。次の読み手だけを、これに替える。
   - 作物の適性・収穫・灌漑（agriculturalLandUse.ts の`cells.prec`の読み）。
   - 初めの人口の食べ物の見積もり（estimatedFoodProduction.ts）。地図の生成の人口が、経済の収穫と同じ雨を見るため。
   - 気候の月の値（cellClimateNormals.ts）。季節の作付け（`getSeasonalCropPlan`）がこの月の雨を読むため。キャッシュの鍵に`precHalf`も入れる。
   - 降水量を見せる所（Crop climate guide、経済の吹き出し、セルの情報）。350 mm のように出す。
4. 保存は、地図データの並びの最後に`precHalf`の欄を足す。読み込みで欄が無い古い地図は0にする（今と同じ100 mm の刻み）。地図の作り直し（resample.ts）も欄を写す。
5. 範囲は全てのセル（ユーザーの決定）。1つの印で費用は変わらず、境目の段差も作らないため。

計測への影響:

- 計測の地図（world-2103.fmg など）は古い地図なので、`precHalf`が無く100 mm の刻みのまま。§4.1〜4.4の効果は、この地図で前と比べられる。
- 50 mm の刻みの効果は、新しいコードで作った地図でしか見られない。同じ開始コードの前の地図が無いので、前と比べず、乾いた所の雨の段ごとの収穫と畑の大人を確かめる。

### 4.6 変えないもの

- 1 ha の基準（450 kg）と作物の倍率。イングランドの雨（600〜900 mm）で、作物の組み合わせの平均を1に合わせた値。
- 気温の適性と土の割合。雨の多い側（`WET_TOLERANCE_AT_MAX`）。

## 5. 見積もり（地図2103、読み込み直後）

スクリプト: [estimate.mts](../analytics/dry-yield-20261125/estimate.mts)、出力: [estimate-2103.json](../analytics/dry-yield-20261125/estimate-2103.json)。セルごとに今の作物の組み合わせを変えず、雨の適性だけを§4.1・4.2の形に置き換えた比で収穫を直した。組み合わせは本当は収穫の増える作物へ動くので、増え方は少なめの見積もり。今の適性が0の作物（300 mm 未満の小麦など）は増やしていない。

収穫の低い乾いた所（作付け1 ha に250 kg 未満）:

| 植生 | 住む人 | 雨 | 作付け1 ha の収穫（今 → 後） | 畑の大人 / 大人（今 → 後） |
|---|---:|---:|---:|---:|
| 草原 | 約39.7万 | 329 mm | 164 → 403 kg | 130% → 71% |
| 乾いた低木 | 約17.9万 | 344 mm | 161 → 394 kg | 110% → 60% |
| 温帯の落葉樹林 | 約14.9万 | 351 mm | 184 → 387 kg | 101% → 59% |
| 寒い草原・森林草原 | 約8.2万 | 432 mm | 199 → 361 kg | 89% → 58% |
| 地中海の林と低木 | 約7.9万 | 317 mm | 164 → 440 kg | 111% → 58% |

- 畑の大人は、畑の広さ（収穫に反比例）の分を直した。脱穀の4分の1は収穫に比例するので、比 ×（0.75 ÷ 収穫の比 + 0.25）。
- 雨の多い低い収穫のセル（湿地・氾濫原の林・温帯雨林など）は変わらない。

耕す全てのセルを雨の帯で（人で重み）:

| 雨 | 住む人 | 作付け1 ha の収穫（今 → 後） |
|---|---:|---:|
| 300 mm 台 | 約63.6万 | 140 → 421 kg |
| 400 mm 台 | 約58.5万 | 245 → 394 kg |
| 500 mm 台 | 約67.6万 | 365 → 412 kg |
| 600 mm 台 | 約80.4万 | 401 → 447 kg |
| 700 mm 台 | 約59.0万 | 450 → 474 kg |
| 800 mm 以上 | — | 変わらない |

分かったこと:

1. 乾いた所の収穫は、カスティーリャの下の端とイングランド（約400〜430 kg）に近づく。畑の大人は住む大人の約60〜70%になり、人手の足りなさは穀物の割合を下げずに解ける。
2. 500〜700 mm の帯も4〜12%上がる。イングランドで一番乾いた東部（約550〜650 mm）が穀物の一番良い土地だったことと合う。全体の収穫が上がるので、町の上限・人口・値段への影響を計測で確かめる（§7）。
3. 300 mm 台が400 mm 台より少し高いのは、大麦（倍率1.2）が多いため。

## 6. 未決事項

1. 決定: 3で割る決まりを技術で動かす案は、最初の段では入れない。昔の満作が少ない雨で届くのは、地力で先に止まるため。肥料・四圃式・農業技術で収穫が上がると水がまた限りになり、満作の雨は`idealMin`へ戻るはず（満作の雨 = `min` + (`idealMin` − `min`) × min(1, 1/3 × 技術の収穫の倍率) とする案）。
2. 決定: 小麦の下限250 mm を中世にも使う。
3. 史料の平均の収穫に凶作が入っていることと、シムの干ばつの二重の数え。計測の結果を待って決める。2026-11-26の調べ（[drought-20261126.md](../analytics/drought-20261126.md)）: 二重に数えている。干ばつは雨1,000 mm 未満の国で収穫を毎年平均3〜8%下げ、その大半は前触れの「注意」の段階から来る。案B（年ごとのばらつきを史料に合わせる）で設計した: [harvest-weather-variability.md](harvest-weather-variability.md)。
4. 決定: ほかの作物（キビ・豆・カブなど）は作物ごとの史料で確かめず、3で割る決まりを使う。
5. 決定: 1年おきの休閑はこの設計で扱わない。休閑は水の量ではなく、土の栄養か pH によると思われる。
6. 決定: 50 mm の刻みは全てのセルに使う（§4.5の5）。

## 7. 進め方

1. stapleCrops.ts に§4.1・4.2を入れ、灌漑の目標（§4.3）とガイド（§4.4）を直す。staple-crop-climate.md に根拠を足す。
2. 降水量の50 mm の刻み（§4.5）を入れる。生成・保存・読み込み・地図の作り直しと、農業・初めの人口・気候の月の値・表示の読み手。
3. 関わるテスト（stapleCrops・agriculturalLandUse・foodClimateCalibration・seasonalCropClimate・viticulture・goods-generator・precipitationModel・cellClimateNormals・save/load）を直して流す。
4. ゴールデンを更新する。
5. 地図2103の24か月で、乾いた所の畑の大人・収穫・農村と町の人・値段を今と比べる（比べは作業ツリーの写しで、前の形を設定に残さない）。新しく作った地図で、50 mm の段ごとの収穫を確かめる。
6. 結果で§6の3（干ばつ）と、[dry-pastoral-diet.md](dry-pastoral-diet.md) の案A・Bを見直す。

進み具合（2026-11-26）: 1〜5を終えた（[dry-yield-20261125.md](../analytics/dry-yield-20261125.md)）。
- 初めの人口の表（foodClimateCalibration.json）を作り直し、雨の軸に250 mm を足した。
- 灌漑の要る水が減ったため、estimatedFoodProduction.test の畑の雨を800 → 600 mm にした（少ない川で2つの畑を満たせない前提を保つため）。
- 次は6。

## 8. 参考

- [FAO ECOCROP: Triticum aestivum](https://ecocrop.apps.fao.org/ecocrop/srv/en/dataSheet?id=2114)、[Hordeum vulgare](https://ecocrop.apps.fao.org/ecocrop/srv/en/dataSheet?id=1232)
- [FAO: Fertilizer use by crop in the Syrian Arab Republic](https://www.fao.org/4/Y4732E/y4732e06.htm)（区分の雨と作物の広さ、大麦約500 kg/ha）
- [Investigating agricultural sustainability and strategies in northern Mesopotamia（J. Archaeological Science）](https://www.sciencedirect.com/science/article/abs/pii/S0305440307001197)（Wilkinson 1994・1997、van Driel 2000 の収穫の要約）
- [Jursa, Agriculture, ancient Near East](https://onlinelibrary.wiley.com/doi/abs/10.1002/9781444338386.wbeah01003)
- [Moreno, Feeding the Democracy](https://dokumen.pub/feeding-the-democracy-the-athenian-grain-supply-in-the-fifth-and-fourth-centuries-bc-1nbsped-019922840x-9780199228409.html)（Garnsey のアッティカのモデル）
- [French and Schultz insight and legacy](https://www.researchgate.net/publication/341108000_On_water-use_efficiency_boundary_functions_and_yield_gaps_French_and_Schultz_insight_and_legacy)、[GRDC: Water use efficiency of grain crops in Australia](https://grdc.com.au/__data/assets/pdf_file/0030/159186/grdcpublicationwateruseefficiencyofgraincropsinaustraliapdf.pdf.pdf)
- [dry-pastoral-diet.md](dry-pastoral-diet.md)、[staple-crop-climate.md](staple-crop-climate.md)、[grain-ration-1300.md](grain-ration-1300.md)
