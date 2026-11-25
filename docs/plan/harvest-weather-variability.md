# 年ごとの収穫のばらつき（干ばつの二重の数えを直す）

## 0. 決定記録

- 2026-11-26、ユーザーの依頼。干ばつの調べ（[drought-20261126.md](../analytics/drought-20261126.md)）の案B（年ごとの収穫のばらつきを史料に合わせる）の設計書を書く。
- 2026-11-26、設計。干ばつを「国の乾きで毎年下げる」形から、「平年の収穫は変えず、その年の天気で収穫だけを上下させる」形にする（§4）。
- 2026-11-26、ユーザーの問い（§7の1）。乾いた土地の収穫のばらつきについて、現代の研究を調べた（§3.1）。乾いた側のゆれを 250 mm で0.40 → 0.60 にし、下限を0にして平均を保つ割り算を足す案に直した（§4.4）。
- 2026-11-26、ユーザーの決定（§7の1）。現代の研究の値（§3.1）を中世にも使う。
- 2026-11-26、ユーザーの決定（§7の2）。天気は国ではなく、地図を作る時に分けた気候のゾーンごとに決める。ゾーンは、気温と雨の近い隣り合うセルをまとめたもの（国の気候版）。雨は海と風で決まり、山がその拡がりを止めるので、ゾーンも高い山・風の帯・海で区切る（§4.2）。

## 1. 問題

[drought-20261126.md](../analytics/drought-20261126.md) の分かったこと:

1. 二重に数えている。乾いた側の収穫は、凶作の年を含む平均の史料に合わせた（[dry-side-crop-yield.md](dry-side-crop-yield.md) §3）。シムではその上に、干ばつが雨1,000 mm 未満の国の収穫を毎年平均3〜8%下げる。
2. 下げの大半は、前触れのはずの「注意」の段階から来る。地図全体の平均の下げ3.5%のうち2.6ポイント。
3. 干ばつの重さを国の平均の雨（乾き）で決める。雨の少なさは作物の雨の適性で既に収穫に入っている。
4. 年ごとのばらつきが史料より小さい。イングランドの雨に当たる国では、20%以上下がる年がほぼ無い（史料は6〜7年に1度）。
5. 下げるだけで豊作の年が無いので、長い年月の平均は必ず下がる。

もう1つ、コードを読んで分かったこと:

6. 干ばつの下げは、その年の収穫だけでなく平年の収穫（`yieldPerArea`）に入る。平年の収穫からは、畑の広さ（`requiredFieldAreaHectares`）と農村が養える人の上限（`ruralFoodCapacity`・`foodPotential`）も決まる。そのため干ばつの年には、畑を広げ、養える人の上限を下げる。史料の農家は平年の見込みで種を播き、天気で取れる量が変わった。

## 2. 今の仕組み

- climateDisasters.ts の`settleAnnual`が年に1度、国ごとに次を決める。
  - 乾き（`computeStateAridity`）。
  - 年のゆらぎ（`rollClimateAnomaly`、前の年 × 0.6 + 乱数）。
  - 重さと段階（`advanceDisasterStage`）。
  - 救済の支出（国庫から。下げを最大35%減らす）。
  - 下げの重み（`climateFoodStressForStage`）。
- 冷たい収穫の災害（`coldHarvest`）は、小氷期の冷え（`climateVariability`）がある年だけ、セルごとに決まる。干ばつと掛け合わせる（`combineFoodStress`）。
- 結果は`climateFoodStressByCell`として、`calculateClimateYield`で平年の収穫に掛かる（`DROUGHT_YIELD_DAMAGE_SEVERITY` 0.45、灌漑で最大80%軽く）。
- その年の収穫は foodProduction.ts で「平年の収穫から決めた量（`foodPotential`）× 畑の割合 × 人手の割合」。

## 3. 史料と目標

| 項目 | 史料 | 目標 |
|---|---|---|
| 年ごとのばらつき（イングランド、1270〜1475年） | 小麦の標準偏差22.6%、小麦・大麦・燕麦を合わせて17.8%（Campbell と Ó Gráda 2011） | 雨600 mm 以上で、収穫の標準偏差18% |
| ひどい凶作の頻度 | 1480〜1619年に140年で24回（Hoskins）、「7年に1度」（Hales、16世紀） | 20%以上下がる年が6〜8年に1度 |
| 凶作の続きやすさ | 凶作の次の年に凶作になる見込みが20〜30%上がる（The Persistence of Harvest Shocks in Medieval England） | 凶作の次の年の見込みが1.2〜1.3倍 |
| 2年続けて10%以上下がる年 | 小麦・大麦・燕麦を合わせて1/15（0.066）。小麦は見込みの1.14倍の頻度で起きた（Campbell と Ó Gráda） | 約0.07〜0.1 |
| 乾いた土地のばらつき | シリア北部の年の雨 323±103 mm・250±79 mm（変動係数約32%）。乾いた試験地ほど収穫のゆれが大きい（Jones と Singh）。区分3は250 mm 以上の年が2年に1度で、乾いた年は刈らずに羊に食べさせる（FAO、Ceccarelli ほか） | 雨が少ないほど標準偏差を大きくする。値はモデル値（§7の1） |
| 乾いた土地のばらつき（現代） | §3.1 | 雨約450〜500 mm で約25%、約350 mm で約40%、約250 mm で約60% |
| 長い年月の平均 | 史料の平均の収穫（イングランド432 kg、乾いた側の§3の値）は豊作と凶作を含む | 平年の収穫 = 長い年月の平均。天気は平均を動かさない |

### 3.1 現代の研究（乾いた土地の天水の麦の収穫の変動係数）

| 土地 | 雨 | 収穫の変動係数 | 出典 |
|---|---|---|---|
| モロッコ全国 1988〜2011年 | 穀物の土地で主に約300〜500 mm | 軟質小麦37%、硬質小麦41%、大麦47%（雨の変動係数32%） | Balaghi ほか |
| モロッコ全国 1929〜2020年 | 同 | 穀物46%（大麦41%、軟質小麦50%、硬質小麦52%） | Sustainability assessment of the main cereals market in Morocco |
| モロッコ 1988〜2008年 | 北と南 | 北30〜50%、乾いた南60〜70%。干ばつは2.6年に1度、ひどい干ばつは7年に1度 | CCAFS（Assessment of the severity and impact of drought spells on rainfed cereals in Morocco） |
| モロッコの小麦 | — | 1960〜80年の23%から、1981〜2004年に37%へ上がった | Balaghi の博士論文 |
| スペインの県（天水の多い上位15県）2013〜2023年 | 主に約350〜600 mm | 大麦28%、硬質小麦27%、軟質小麦25% | Province-level estimation of sustainable agricultural biomass energy potential in Spain |
| スペイン・エブロ谷の乾いた農場（Monegrillo） | 作期の雨251 mm | 雨1 mm あたり小麦5.9 kg/ha・大麦9.4 kg/ha 増える。作期の雨で小麦の収穫のばらつきの約65%が説明できる | Austin ほか 1998 |
| オーストラリア・マリー（Birchip、少雨の地帯、モデル） | 年約350 mm | 42% | Climate change impact on rainfed wheat in south-eastern Australia |
| オーストラリアの多雨の地帯（モデル） | — | 20%超（Kojonup）〜37%超（Young） | Optimising grain yield and grazing potential… high-rainfall zone |
| オーストラリアの郡 1975〜2000年 | 蒸発散106〜620 mm | 18〜92%。乾いた郡ほど高い | Quantification of wheat water-use efficiency at the shire-level in Australia |
| 世界 | — | 収穫のばらつきの約3分の1は気候で説明できる。西ヨーロッパの小麦で31〜51% | Ray ほか 2015 |

分かったこと:

1. 乾いた土地ほど、収穫のばらつきが大きい。約450〜600 mm で約25%、約350 mm で約40%、約250〜300 mm で約60〜70%。
2. 乾いた年の収穫はほぼ0になる（モロッコの乾いた年は、湿った年の約0〜5%）。
3. 湿った土地の今の収穫のばらつき（オーストラリアの多雨の地帯で20%超）は、中世のイングランド（18〜23%）と同じくらい。乾いた土地の中世の値は無いので、現代の値を使う。

確かめられていないこと:

- 現代の値は、肥料・品種・機械のある畑。肥料で収穫が上がると水が限りになりやすく、ばらつきが大きくなる恐れがある（モロッコの小麦の変動係数が23%から37%に上がった例）。
- 県・国の平均は、1つの村より小さくなる。中世のイングランドの値も荘園を合わせた値で、同じ粒度と見なした。
- 各研究の雨は、年の雨か作期の雨かが混ざっている。

## 4. 設計

### 4.1 平年の収穫とその年の収穫を分ける

- `calculateClimateYield`から干ばつの下げ（`droughtFactor`）を外す。`yieldPerArea`・`foodPotential`・`ruralFoodCapacity`・畑の広さは、天気に左右されない平年の値になる。
- その年の天気は、収穫の倍率 h として、foodProduction.ts の`annualHarvest`（畑の収穫・十分の一税・わら）だけに掛ける。
- 畑の人手（`cropLaborCoverage`）は平年の畑で決まり、天気では変わらない。脱穀の分が収穫に比例することは、初めの段では扱わない（§7の5）。

### 4.2 気候のゾーン

地図を作る時（と読み込む時）に、陸のセルを気候のゾーンに分ける。天気 z はゾーンごとに決める（§4.3）。

作り方（決まった手順で、乱数を使わない）:

1. 種: 番号の小さい順に、まだどのゾーンにも入っていない陸のセルを種にする。高い山（高さ85超）のセルは種にしない。
2. 拡げる: 種から隣のセルへ拡げる。次の全てを満たすセルだけを入れる。
   - 陸で、高さ85以下（precipitationModel.ts の`MAX_PASSABLE_ELEVATION`と同じ。雨の湿り気はここで止まる）。
   - 風の帯（緯度30°ごと、precipitationModel.ts の`windTier`）が種と同じ。
   - 気温の差が種と3 °C 以内。
   - 雨（50 mm の刻み）の比が種と1.4倍以内。
   - 種からの距離が250 km 以内。
   - 比べる相手は種のセル。拡げながら平均を取り直さないので、ゾーンの端の気候が少しずつずれていくことは無い。
   - 海は渡らない。島は別のゾーンになる。
3. 山: 高い山のセルは、隣のゾーンのうち、種の気温が最も近いゾーンに入れる。
4. まとめる: 面積が20,000 km² 未満のゾーンは、隣のゾーンのうち、気温と雨が最も近いゾーンに入れる（この時は風の帯を問わない）。隣の無い小さな島は、そのまま1つのゾーンにする。

試作（[zones.mts](../analytics/climate-zones-20261126/zones.mts)、作り直した地図2103、東西5,170 km・南北2,908 km、陸のセル3,546、国20）:

| 種からの距離の上限 | まとめる面積 | ゾーン | 面積の中央値 | 種からの距離の中央値 | 1つの国のゾーン（中央値・最大） | 隣のゾーンの天気の相関（α 0.2） |
|---:|---:|---:|---:|---:|---|---:|
| 200 km | 10,000 km² | 148 | 28,000 km² | 201 km | 7・37 | 0.39 |
| **250 km** | **20,000 km²** | **78** | **51,000 km²** | **316 km** | **5・20** | **0.39** |
| 300 km | 20,000 km² | 74 | 55,000 km² | 344 km | 5・19 | 0.39 |

- 出力: [zones-2103-r200.json](../analytics/climate-zones-20261126/zones-2103-r200.json)・[r250](../analytics/climate-zones-20261126/zones-2103-r250.json)・[r300](../analytics/climate-zones-20261126/zones-2103-r300.json)。
- 250 km の形を既定にする。ゾーンの中の気温の差は中央値4 °C、人の住むゾーンにかかる国は中央値2。
- 種からの距離が上限より長いのは、4のまとめで小さなゾーンが入るため。
- 大きさの根拠:
  - 毎日の雨のつながりが1/e に下がる距離は、陸で約260 km、西ヨーロッパで350 km 超（MSWEP V3）。
  - オリーブの収穫のつながりの長さは、県の中で67 km（タラゴナ）、地方で189 km（アンダルシア）、地中海全体で603 km。
  - 中世イングランドで、137 km 離れた Fareham と Taunton の小麦の収穫の相関は −0.13（1211〜1349年、Clark）。荘園ごとの天気の当たり方はまちまちだった（Pretty）。
  - イングランド（約13万 km²）は2〜3のゾーンになる。

天気の値をゾーンどうしでつなぐ:

- ゾーンごとの乱数 e を引き、z の新しい分 = (e + α × Σ隣のゾーンの e) ÷ √(1 + α² × 隣の数) とする（標準偏差1のまま）。α = 0.2。
- 試作では、隣のゾーンの相関が0.39になった。ゾーンの中心は約250〜350 km 離れているので、雨のつながり（260〜350 km で1/e、約0.37）に近い。
- α を0にすると、ゾーンの境で天気が急に変わる。ヨーロッパの干ばつは大きな気圧の形でまとめて起こる（J. Climate 2015）。
- 地図全体で1つの分は置かない。フランスと EU の小麦の生産の相関は、1980年代の終わりまで0.18と低かった（ERL 2017）。

持ち方:

- ゾーンの番号はセルごとに持つ（`cells.climateZone`、Uint16Array）。地図の高さ・気温・雨から決まった手順で作るので、保存しない。読み込む時に作り直す。古い地図にも同じゾーンができる。
- 高さ・気温・雨を地図の編集で変えた時は、ゾーンを作り直す。
- ゾーンごとの z（前の年の値）は保存する。古い地図と、作り直しでゾーンが変わった時は z = 0 から始める。

### 4.3 その年の天気

- ゾーンごとに、年に1度、天気の値 z を決める。z は平均0・標準偏差1で、正が悪い年（乾き・長雨・寒さを1つの値にまとめる）。
- z = 前の年の z × ρ + √(1 − ρ²) × 新しい分（§4.2の、隣とつないだ値）。ρ = 0.1。
- ゾーンの数は国の数と違うので、シムの`rng`からは引かない。地図の種・年・ゾーンの番号から作る別の乱数（landUseGeometry.ts の`hashSeed`のような形）を使う。ほかの乱数の流れは、今の干ばつの`rng.gauss`の分（国ごとに1回）が無くなる分だけ変わる。
- `state.climateAnomaly`は使わなくなる。古い地図の値は読み替えず、ゾーンの z は0から始める。
- 国の乾き（`computeStateAridity`）は使わなくなる。雨の少なさは作物の雨の適性で収穫に入っているため（§1の3）。

### 4.4 セルの収穫の倍率

> h = max(0, 1 − σ × z) ÷ m(σ)

- σ（セルの標準偏差）= σ₀(雨) × (1 − 0.8 × 灌漑の進み) × 設定`harvestVariability`。
- σ₀(雨)（雨は50 mm の刻み、[dry-side-crop-yield.md](dry-side-crop-yield.md) §4.5）:
  - 600 mm 以上は0.18（§3のイングランド）。
  - 600 mm から400 mm へ直線で0.30まで（450〜500 mm で0.24〜0.27、スペインの県の25〜28%）。
  - 400 mm から250 mm へ直線で0.60まで（350 mm で0.40、マリーの42%。250 mm で0.60、モロッコの乾いた南の60〜70%）。
  - 250 mm 未満は0.60。
- m(σ) = E[max(0, 1 − σz)] = 1 + σ(φ(1/σ) − (1/σ)(1 − Φ(1/σ)))。下限0で切ると平均が上がるので、その分を割って長い年月の平均を1に保つ。σ 0.40で1.0008、0.60で1.012。
- 天気はゾーンで1つ、ゆれの大きさはセルの雨で決まる。同じ悪い年でも、乾いた土地ほど大きく下がる。
- 灌漑の軽さ（0.8）は、今の`DROUGHT_IRRIGATION_YIELD_MITIGATION`と同じ値。
- 豊作の年の上限は置かない（h の最大は z の範囲で決まり、σ 0.60・z −3 で約2.8）。下限は0。乾いた年の畑は、刈らずに家畜に食べさせることがある（§3）。
- 冷たい収穫の災害は、今と同じくセルごとに決め、h に掛ける（h × (1 − 冷えの下げ)）。小氷期の冷えは平均を下げる長い気候の変化なので、平均を保つ決まりの外に置く。

### 4.5 段階・救済・記録

- 国の段階は、国の中のセル（ゾーンをまたぐ）の平年の収穫で重みをつけた不足 s = 1 − Σ(平年の収穫 × h) ÷ Σ平年の収穫 で決める。
  - 注意: s ≥ 0.1
  - 干ばつ: s ≥ 0.2
  - 大干ばつ: s ≥ 0.35、または干ばつが2年続いた時
  - 回復・平時へ戻る決まり（ヒステリシス）は今のまま。
- 段階は記録・画面・救済のためだけに使い、収穫を別に下げない。
- 国の一部のゾーンだけが凶作の年は、国の不足 s は小さくなる。その国の記録には出ず、収穫と値段・蓄えの道でだけ届く。
- 救済: 干ばつ・大干ばつの年に国庫から払い（予算は今と同じ8・18）、払えた割合に応じて各セルの不足（1 − h）を最大35%減らす。
- 記録の文（`summarizeStageChange`）は今のまま。重さの表示は不足 s にする。

### 4.6 設定

- `harvestVariability`（Simulation settings、既定1、0〜2、0.1刻み）。σ に掛ける。0は毎年平年どおり（天気の無い遊び方）。
- 1は §3 の史料の値。今の干ばつ（乾きで毎年下げる形）は史料と合わない形なので、選択肢として残さない。

### 4.7 変えないもの

- 蓄え・救いの仕組み（`stapleCropInventory.ts`、`cellFoodRescue.ts`、`foodImportNetwork.ts`）と、飢えの死（`demography-simulator.ts`）。凶作は、今と同じ道で値段・蓄え・飢えに届く。
- 冷たい収穫の災害の決め方。
- 洪水の下げ（`FLOOD_YIELD_DAMAGE_SEVERITY`）。毎年の背景の下げのまま。

## 5. 見積もり（純関数を40万年流した）

h = max(0, 1 − σ × z) ÷ m(σ)、ρ = 0.1:

| σ | 雨 | 平均 | 20%以上下がる年 | 凶作の次の年の見込み（倍） | 2年続けて10%以上下がる年 | 50%以上下がる年 | 90%以上下がる年 | 最も良い年 |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 0.18 | 600 mm 以上 | 1.000 | 13.3%（7.5年に1度） | 1.26 | 9.6% | 0.3% | 0% | 1.85 |
| 0.24 | 500 mm | 1.000 | 20.3% | 1.21 | 12.9% | 1.9% | 0% | 2.04 |
| 0.30 | 400 mm | 1.000 | 25.2% | 1.16 | 15.1% | 4.7% | 0.1% | 2.55 |
| 0.40 | 350 mm | 1.000 | 30.8% | 1.14 | 17.6% | 10.6% | 1.2% | 2.83 |
| 0.60 | 250 mm 以下 | 1.001 | 37.5% | 1.11 | 21.0% | 20.5% | 6.7% | 3.75 |
| 参考: 0.18、今の ρ 0.6 | — | 1.000 | 13.3% | 3.22 | 16.4% | 0.3% | 0% | — |

- 600 mm 以上の形は、§3の頻度（6〜7年に1度、続きやすさ1.2〜1.3倍）に合う。2年続けて10%以上下がる年（9.6%）は、史料（約0.07）より少し多い。
- 今の ρ 0.6 では、凶作が3倍続きやすくなりすぎる。
- 250 mm 以下の20%以上下がる年（37.5%）は、モロッコの干ばつの頻度（2.6年に1度、38%）に近い。
- 地図2103の平均の収穫は、今より約3.5%上がる（今の干ばつの平均の下げが無くなるため、[drought-20261126.md](../analytics/drought-20261126.md) §2）。

## 6. 計測

1. 地図2103の長い年月（[states.mts](../analytics/drought-20261126/states.mts) を新しい関数とゾーンに替える）で、ゾーンごと・国ごとの凶作の頻度と平均が §5 に合うか。隣のゾーンの収穫の相関が0.3〜0.4か。
2. 地図2103の36か月（`FMG_CARAVAN_RAIDS=off`、比べは作業ツリーの写しで、前の形を設定に残さない）で、穀物の値段の年ごとのゆれ、蓄え、農村と町の食べ物に困る市場、飢えの死を今と比べる。
3. 天気は乱数で決まるので、同じ地図・同じコードなら同じ結果になる。凶作の年を含む流れになるかは乱数の流れ次第なので、2で凶作が出ない時は、設定`harvestVariability` 2 の流れも見る。

## 7. 未決事項

1. ~~乾いた土地の σ~~ → 決定: 現代の研究の値（§3.1、400 mm で0.30、250 mm 以下で0.60）を中世にも使う。
2. ~~天気の粒度~~ → 決定: 気候のゾーンごと（§4.2）。ゾーンを地図に出す層（Climate zones）を作るかは後で。
3. 雨の多い土地（1,500 mm 以上）の長雨の凶作。0.18のままにした。
4. 豊作の年の行き先。豊作の年の余りは、今の蓄え・売れ残り・傷みの道に乗る。売れ残りが増えて値段が下がるのは史料の形に合うが、量は計測で見る。
5. 脱穀の人手（収穫の4分の1が収穫に比例する、`getYieldScaledLabourMultiplier`）を、その年の h で動かすか。初めの段では平年のまま。
6. 冷たい収穫の災害と、小氷期の冷えの重さの校正（wind-aspect-climate-variability.md の係数は未校正）。

## 8. 進め方

1. 気候のゾーン（§4.2）を新しいファイル（src/utils/climateZones.ts）に作り、読み込みと地図の作り直しで`cells.climateZone`を作る。
2. climateDisasters.ts: 天気 z・段階・救済を §4.3〜4.5 に替え、セルの h を`setHarvestWeatherFactor`（新しい欄）に入れる。冷たい収穫は今のまま、h に掛ける。
3. agriculturalLandUse.ts: `calculateClimateYield`から干ばつの下げを外す。
4. foodProduction.ts: `annualHarvest`に h を掛ける。
5. 設定`harvestVariability`（marketSettings.ts・Simulation settings・英語と日本語の文言）。
6. 保存と読み込み（h はその年の値なので保存する。古い地図は h = 1。ゾーンごとの z も保存する）。
7. 関わるテスト（climateDisasters・agriculturalLandUse・foodProduction・marketSettings）を直して流す。ゴールデンを更新する。
8. §6の計測。

## 9. 参考

- [drought-20261126.md](../analytics/drought-20261126.md): 今の干ばつの調べ。
- [climate-disaster-drought.md](climate-disaster-drought.md): 今の干ばつの設計。
- [wind-aspect-climate-variability.md](wind-aspect-climate-variability.md): 小氷期の冷えと冷たい収穫。
- [dry-side-crop-yield.md](dry-side-crop-yield.md): 乾いた側の収穫と50 mm の刻み。
- [Campbell & Ó Gráda, Harvest Shortfalls, Grain Prices, and Famines in Preindustrial England（作業論文）](https://www.pseweb.eu/ydepot/semin/texte0910/OGR2010HAR.pdf)
- [The Persistence of Harvest Shocks in Medieval England](https://www.cambridge.org/core/journals/journal-of-economic-history/article/abs/persistence-of-harvest-shocks-in-medieval-england/6FA43B18979CF1BFB857A9F91D1379AB)
- [Balaghi et al., Agrometeorological Cereal Yield Forecasting in Morocco](https://www.researchgate.net/publication/258807169_Agrometeorological_Cereal_Yield_Forecasting_in_Morocco)
- [CCAFS: Assessment of the severity and impact of drought spells on rainfed cereals in Morocco](https://ccafs.cgiar.org/resources/publications/assessment-severity-and-impact-drought-spells-rainfed-cereals-morocco)
- [Sustainability assessment of the main cereals market in Morocco](https://ecsdev.org/ojs/index.php/ejsd/article/download/1394/1377/2715)
- [Balaghi, PhD thesis](https://www.researchgate.net/publication/258808854_PhD_thesis_Riad_Balaghi)
- [Province-level estimation of sustainable agricultural biomass energy potential in Spain](https://www.sciencedirect.com/science/article/pii/S0961953426011931)
- [Austin et al., Yield–rainfall relationships in cereal cropping systems in the Ebro river valley of Spain](https://www.sciencedirect.com/science/article/abs/pii/S1161030197000634)
- [Vicente-Serrano et al., The impact of drought on the productivity of two rainfed crops in Spain](https://nhess.copernicus.org/articles/19/1215/2019/)
- [Climate change impact on rainfed wheat in south-eastern Australia](https://www.wantfa.com.au/wp-content/uploads/2015/11/Climate_change_impact_on_rainfed_wheat_in_south-eastern_Australia.compressed.pdf)
- [Optimising grain yield and grazing potential of crops across Australia's high-rainfall zone](https://connectsci.au/cp/article/66/4/332/28178/Optimising-grain-yield-and-grazing-potential-of)
- [Quantification of wheat water-use efficiency at the shire-level in Australia](https://era.dpi.qld.gov.au/id/eprint/9114/1/CP09157.pdf)
- [Ray et al., Climate variation explains a third of global crop yield variability](https://www.nature.com/articles/ncomms6989)
- [Jones & Singh, Long-term yield patterns in barley-based cropping systems in Northern Syria](https://www.cambridge.org/core/services/aop-cambridge-core/content/view/7160A53659AE36271846EA753BF5499E/S0021859699008205a.pdf/longterm_yield_patterns_in_barleybased_cropping_systems_in_northern_syria_1_comparison_of_rotations.pdf)
- [FAO: Fertilizer use by crop in the Syrian Arab Republic](https://www.fao.org/4/Y4732E/y4732e06.htm)
- [Alternate bearing and possible long-range communication of Olea europaea（arXiv 2001.03800、オリーブの収穫のつながりの長さ）](https://arxiv.org/abs/2001.03800)
- [MSWEP V3（arXiv 2602.01436、毎日の雨のつながりの長さ）](https://arxiv.org/abs/2602.01436)
- [Clark, Markets and Economic Growth: The Grain Market of Medieval England](https://faculty.econ.ucdavis.edu/faculty/gclark/210a/readings/market99.pdf)
- [Pretty, Sustainable agriculture in the Middle Ages: the English manor（Agricultural History Review 1990）](https://julespretty.com/content/uploads/2024/06/1-Agric-Hist-Rev-1990.pdf)
- [European-Scale Drought: Understanding Connections between Atmospheric Circulation and Meteorological Drought Indices（J. Climate 2015）](https://journals.ametsoc.org/view/journals/clim/28/2/jcli-d-14-00001.1.xml)
- [Wheat yield loss attributable to heat waves, drought and water excess at the global, national and subnational scales（ERL 2017）](https://iopscience.iop.org/article/10.1088/1748-9326/aa723b/meta)
