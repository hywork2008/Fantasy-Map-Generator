# 年ごとの収穫のばらつき（干ばつの二重の数えを直す）

## 0. 決定記録

- 2026-11-26、ユーザーの依頼。干ばつの調べ（[drought-20261126.md](../analytics/drought-20261126.md)）の案B（年ごとの収穫のばらつきを史料に合わせる）の設計書を書く。
- 2026-11-26、設計。干ばつを「国の乾きで毎年下げる」形から、「平年の収穫は変えず、その年の天気で収穫だけを上下させる」形にする（§4）。
- 2026-11-26、ユーザーの問い（§7の1）。乾いた土地の収穫のばらつきについて、現代の研究を調べた（§3.1）。乾いた側のゆれを 250 mm で0.40 → 0.60 にし、下限を0にして平均を保つ割り算を足す案に直した（§4.4）。
- 2026-11-26、ユーザーの決定（§7の1）。現代の研究の値（§3.1）を中世にも使う。
- 2026-11-26、ユーザーの問い（§7の3）。長雨の凶作の現代の研究を調べた（§3.2）。0.18のままにする案。
- 2026-11-26、ユーザーの決定（§7の3）。雨の多い土地も0.18のままにする。
- 2026-11-26、§7の4（豊作の余り）。今のコードの道と、値段の弾力性の史料を調べた（§3.3）。新しい道を作らず計測で確かめる案。
- 2026-11-26、ユーザーの決定（§7の4）。案のとおり、新しい道を作らず計測で確かめる。
- 2026-11-26、ユーザーの決定（§7の4）。staple-price-harvest-coverage.md §10 で実装した。比2.2〜2.5で目標より上。
- 2026-11-26、ユーザーの決定（§7の4）。値段と収穫の比2.2〜2.5を受け入れる。1300年代の値段と収穫の系列は参考として集めるだけにした（staple-price-harvest-coverage.md §11）。
- 2026-11-26、ユーザーの決定（§7の5）。脱穀の人手は平年のままにし、h で動かさない。
- 2026-11-26、§7の6 の寒い地図の計測（ユーザーの指示）。作物の選び直しは冷えの期間についてもう行われていた（[cold-margin-20261126.md](../analytics/cold-margin-20261126.md)）。
- 2026-11-26、ユーザーの決定（§7の6）。案A: 今のままにする。年ごとの z で気温は動かさない。§7 の未決事項はすべて閉じた。
- 2026-11-26、ユーザーの決定（§7の5）。脱穀の人手は、§7の4の計測の結果が出てから決める。
- 2026-11-26、§7の6（冷え）。史料を先に調べ、無い所は現代の冷害の研究を使う（品種改良の後の値は下げが小さく出るので注意する、ユーザーの指示）。§3.4 に調べと案を書いた。
- 2026-11-26、ユーザーの決定（§7の6）。案のとおり。§8の実装に進む。
- 2026-11-26、ユーザーの決定（§7の2）。天気は国ではなく、地図を作る時に分けた気候のゾーンごとに決める。ゾーンは、気温と雨の近い隣り合うセルをまとめたもの（国の気候版）。雨は海と風で決まり、山がその拡がりを止めるので、ゾーンも高い山・風の帯・海で区切る（§4.2）。
- 2026-11-26、§6の計測。凶作は農家の余りと売れ残りで受け止められ、市場の蔵・値段に届かない。3年目から天気と関係なく値段が散る。
- 2026-11-26、ユーザーの決定（§7の4）。先に、天気と関係なく値段が散る仕組みを調べて直し、その後に値段と収穫の比を測り直す（案B）。§7の5 は §7の4 の結果が出てから決める。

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

### 3.2 雨の多い土地の長雨の凶作

| 土地・年 | 長雨の凶作 | 出典 |
|---|---|---|
| イングランド 1315・1316年 | 長雨の年。小麦・大麦・燕麦を合わせた収穫が25%超・47%超下がった（1268〜1480年で最も大きい2年続きの下げ）。別の見積もりでは約40%・60%・10%（1315〜17年） | Campbell と Ó Gráda、Slavin |
| 世界の小麦 1980〜2010年ごろ | 北と西のヨーロッパ、湿った熱帯では、水の多すぎが干ばつより収穫を下げる。フランスでは北が水の多すぎ、地中海側が干ばつに弱い | Zampieri ほか 2017（ERL） |
| ヨーロッパの小麦 1980〜2018年 | 収穫の急な下げの主な原因は、北と西のヨーロッパで水の多すぎ、南で水の足りなさ。作物のモデルは水の多すぎの下げを捉えられない | Zhu ほか 2021（Earth's Future） |
| フランス 2016年 | 暖かい秋と春の長雨。全国の小麦が27%下がり、60年で最悪。郡によっては55%下がった。下げの内訳は、土の酸素の足りなさ26%、葉の病気11%、穂の病気10% | Ben-Ari ほか 2018、Nóia Júnior ほか 2023 |
| イングランド 2012年 | 春と夏の長雨・病気・日照の足りなさ。冬小麦が前の年より16%下がった | Farmers Weekly |
| イギリス 2020年 | 2019年の秋の長雨で種まきが遅れ、収穫は8.9 → 7.0 t/ha（−21%）、作付けも減って生産は40.5%下がった（1892年以来の下げ） | UK Flour Millers |
| 世界の米 | ひどい洪水の年の収穫の下げは平均4.3%、干ばつは8.1% | Science Advances 2025 |
| アフリカの米（モデル） | 年ごとの変動係数は、灌漑6%、天水26%（天水の低地23%、陸稲36%） | Intensifying rice production（補足資料） |

分かったこと:

1. 湿った土地の凶作の多くは長雨から来る。イングランドの史料の標準偏差18%（§3）は、1315〜16年の長雨を含む値。
2. 現代の長雨の凶作（−16〜−27%、郡で−55%）と中世の1316年（−47%）は、σ 0.18の形（20%以上下がる年が7.5年に1度、50%以上が0.3%）の中に入る。σ 0.18で1316年ほど下がる年（z 約2.6）は、200年に1度ほど。
3. 雨1,500 mm 以上で、ばらつきが0.18より大きいことを示す研究は見つからなかった。米では洪水の下げが干ばつの約半分。
4. 灌漑の米は天水の米よりばらつきが約8割小さい（26% → 6%）。§4.4の灌漑の軽さ0.8と同じくらい。

確かめられていないこと:

- 雨1,500 mm 以上の麦の年ごとの変動係数は見つからなかった。Zampieri ほかの図の国ごとの値は読めていない（Zhu ほかの本文は開けなかった）。
- 中世の米の値は無い。

### 3.3 豊作の年の余りと値段

今のコードの行き先（foodProduction.ts・stapleCropInventory.ts・grainStorage.ts）:

| 順 | 行き先 | 上限 | 傷み |
|---|---|---|---|
| 1 | 農家の蓄え | 穀物を食べる人 × 1年分（`RURAL_HOUSEHOLD_FOOD_RESERVE_YEARS`） | 無し |
| 2 | 市場の蔵（農家が売りに出した分を買う） | 町・醸造・前の年に蔵から出た分の12か月分 + その期の分（`STORAGE_CAP_MONTHS`） | 四半期1.5% × 気候の倍率。上限の外は四半期25% |
| 3 | 市場が買わなかった分は農家の余りの蓄え | 1年分（`RURAL_HOUSEHOLD_SURPLUS_STORE_YEARS`） | 年15% |
| 4 | それより多い分 | — | 消える（家畜の餌・醸造・傷み。台帳の外） |

- 余りの蓄えは次の年に農家が食べるので、次の年の収穫は全てが市場への卸になる（[unsold-harvest-household-store.md](unsold-harvest-household-store.md)）。
- 値段は、市場の在庫と次の収穫までの要る在庫の比（充足率 c）で決まる（[staple-price-harvest-coverage.md](staple-price-harvest-coverage.md) §3）。余りの時は c^(−1/0.5)（下限0.5）、不足の時は King の表（上限3.0）。
- σ 0.18で h が1.2を超える年は約13%、1.5を超える年は約0.3%（§5の表の逆側）。1.2倍の豊作の余り（0.2年分）は、3の余りの蓄え（1年分）に収まる。

史料と研究:

| 内容 | 値 | 出典 |
|---|---|---|
| イングランド 1268〜1480年の小麦の需要の値段の弾力性 | 総収穫で −0.69〜−0.79。早い近世の小麦は普通 −0.5〜−0.8。持ち越しと輸出入はほぼ無いと見なした推計 | Campbell と Ó Gráda |
| 同（後の研究の引用） | 1268〜1480年の −0.57 から、1750〜1850年の −0.23 へ小さくなった | Historia Agraria |
| 14世紀イングランドの作付けの値段への反応 | 小麦・大麦・燕麦とも、統計的に有意なことは少なく、有意でも非常に小さい | Schneider 2014 |
| 小麦は1年持てる | 値段は直近2回の収穫を映す。1回の凶作の影響は限られた。1316〜17年は平年の約3倍 | Kelly と Ó Gráda |
| 貯蔵の理論 | 豊作の年は貯める人が余りを買うので値段の下がりは小さく、凶作で蔵が尽きると値段が跳ねる（値段の分布が上に偏る） | Deaton と Laroque 1992 |
| 農家の貯蔵の実測 | 地域の値段に偏りはほとんど無く、値段の下がりも出る | d'Hôtel ほか 2018 |

分かったこと:

1. 中世の小麦の弾力性 −0.5〜−0.8 は、収穫が10%増えると値段が約11〜17%下がる形。今の余りの側の式（弾力性 −0.5、在庫1.1倍で約0.83倍）は、その範囲の下がりやすい端にある。
2. 不足の側の King の表（10%の不足で1.3倍）は弾力性約 −0.4 で、中世の値より値段が動きやすい。ただ King の表は17世紀末の値で、中世の凶作の年の上がり（1316年に約3倍）とは合う。
3. 作付けは値段に反応しなかった。畑の広さを平年の収穫で年に1度決め、その年の h で変えない設計（§4.1）と合う。
4. 豊作の余りを貯める道（農家の余りの蓄え・市場の蔵）は今もある。

### 3.4 冷えと収穫

今のコードの2つの道（どちらも小氷期の冷えの年に働く）:

| 道 | 決まり | 掛かる所 |
|---|---|---|
| 平年の収穫の倍率（seasonalCropClimate.ts の`getColdAnomalyYieldFactor`） | 生育期の冷え1 °C あたり10% × 冷涼さ（生育期の平均気温20 °C で0、10 °C 以下で1） | `yieldPerArea`（畑の広さ・養える人の上限も動く） |
| 冷たい収穫の災害（climateDisasters.ts の`computeColdHarvestSeverity`） | 重さ = 1 − exp(−0.7 × 冷え × (0.2 + 0.8 × 縁の度合い) × (1 + 0.5 × 乱数))、段階の重みを掛ける。縁の度合いは最も暖かい月が12 °C 以下で1、22 °C 以上で0 | `climateFoodStressByCell`（その年の収穫） |

- 縁の土地で冷えが1 °C の時、災害の道だけで約50%（重さ0.50 × 段階の重み1）下がる。最も暖かい月が16 °C の土地でも約38%。これに平年の倍率の下げが重なる。係数は未校正（コードの注記「calibration TBD」）。
- 冷えの年は、干ばつのゆらぎも1 + 0.5 × 冷えの深さ倍に広げている（`rollClimateAnomaly`）。

史料（品種改良の前）:

| 土地・年 | 冷えと収穫 | 出典 |
|---|---|---|
| イングランド南部・東部の100余りの荘園 1211〜1450年 | 夏の気温が1 °C 下がると小麦の収穫が約5%（推計の本文では3.5%）下がる。荘園ごとに0〜12%で、収穫の多い荘園ほど大きい。冬の気温は効かない。大麦・燕麦は天気の効きが小さく、燕麦は夏の暑さでわずかに増える。夏の気温の年ごとの標準偏差は約0.7 °C（1 °C = 1.5標準偏差）。小氷期は平均が下がった時代ではなく、ゆれの大きさが変わった時代とみる | Kelly と Ó Gráda 2010 |
| スコットランド南東部の高地（ラマミュア丘陵） | 1250年以後の冷えで、耕作の限りが300年で約140 m 下がった。作物が実らない年（生育の積算温度970度日未満）の頻度は、平均の少しの下がりで大きく増える（S字の形）。縁の土地では2年続けて実らない見込みが0.5、約200 m 下では頻度が100倍違う | Parry 1975・1976（Kates ほか 1985 の引用） |
| 同（批判） | 花粉などの記録のある所では、高地の放棄は気候より社会の理由が大きい | Tipping 1998・2002（JNCC の引用） |
| アイスランド 1846〜1900年 | 年の平均気温（平年3.2 °C）が1 °C 下がると、干し草が約15%、養える家畜が約30%減る | Bergthorsson 1985（Helldén の引用） |
| アイスランド（別の見積もり） | 年の平均気温が1 °C 下がると、作物の収穫は最大20〜25%減る。批判の研究では、家畜への効きは Bergthorsson の約4分の1 | Fridriksson 1973、Vasey 2001 |
| フィンランド 1695〜97年・1867年 | 寒い夏・遅い春・早い霜で全国の凶作。1696年は人の25〜30%、1867年は8%が死んだ。エストニアの1695年は所により収穫が3% | Huhtamaa ほか、Jutikkala 1955 |
| フィンランド 1861〜1913年 | ライ麦・大麦は気温のずれに非常に敏感で、北ほど強い。凶作は1〜8月の低温と重なる | Huhtamaa ほか 2015 |

現代の研究（品種改良の後なので、中世より下げが小さく出る）:

| 土地・年 | 冷えと収穫 | 出典 |
|---|---|---|
| 東北の米 1993年 | やませで7〜9月の気温が平年より2.8〜3.7 °C 低く、東北の収穫は44〜45%減った。7〜9月の気温の回帰では、−3 °C で−39%（約13%/°C） | JIRCAS、Projection of Paddy Rice Production in Japan and Korea |
| 青森 1993年 | 作況指数28。やませを直に受ける下北・上北では収穫0。日本海側の津軽は比較的よかった | 日本自然災害学会（NDL） |
| 米の最適 | 生育の平均気温22〜23 °C。これより低いと、花粉ができずに実らない籾が急に増える | Horie（Climate Change and Rice） |
| 品種 | 冷えに強く味のよい米が、20世紀の最後の25年に北海道・東北で作られた | Motoki 1999（Cruz 2013 の引用） |

分かったこと:

1. 暖かい土地（イングランド南部）では、夏の冷え1 °C で小麦が約3.5〜5%下がるだけ。今の災害の道（約38%）は約8〜11倍強い。
2. 冷涼な縁の土地では、1 °C で約15%（アイスランドの干し草）、最大20〜25%。品種改良の後の東北の米でも約13%/°C で、中世ではもっと大きいとみる。
3. 作物の生育の限り（積算温度）の近くでは、平均の少しの冷えで凶作の頻度が大きく増える（Parry）。平均の下げだけでなく、凶作の年が増える形になる。
4. 大麦・燕麦は冷えに強い。小氷期の冷えは主に小麦・ライ麦に効く。
5. 年ごとの夏の冷え（1標準偏差約0.7 °C）は、§3 のイングランドのばらつき（σ 0.18）に入っている。災害の道で年ごとの乱数を別に引くと、z と二重に数える。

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
   - 陸で、高さ85以下（`CLIMATE_ZONE_BARRIER_HEIGHT`。高い山の両側は天気が違うとみる。雨の計算は2026-12-26から高い山でも風を止めない）。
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
- 実装（`buildClimateZones`）では、まとめの途中で20,000 km² 以上になったゾーンはそれ以上まとめない。試作は1回のまとめの中で大きくなったゾーンもまとめていたので、ゾーンが少なく出ていた。同じ地図で、実装はゾーン119、面積の中央値36,000 km²（10%点23,000 km²）、隣のゾーンの数の中央値4、20,000 km² 未満は隣の無い島5つ。隣のゾーンの収穫の相関は0.38（[long-2103.json](../analytics/harvest-weather-20261126/long-2103.json)）。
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
- ゾーンの数は国の数と違うので、シムの`rng`からは引かない。地図の種と年から作る別の乱数（harvestWeather.ts の`drawZoneWeatherShocks`、ゾーンの番号の順に引く）を使う。ほかの乱数の流れは、今の干ばつの`rng.gauss`の分（国ごとに1回）が無くなる分だけ変わる。
- `state.climateAnomaly`は使わなくなる。古い地図の値は読み替えず、ゾーンの z は0から始める。
- 国の乾き（`computeStateAridity`）は使わなくなる。雨の少なさは作物の雨の適性で収穫に入っているため（§1の3）。

### 4.4 セルの収穫の倍率

> h = max(0, 1 − σ × z) ÷ m(σ)

- σ（セルの標準偏差）= σ₀(雨) × (1 − 0.8 × 灌漑の進み) × 設定`harvestVariability` × (1 + 0.5 × 冷えの深さ)（§7の6）。
- σ₀(雨)（雨は50 mm の刻み、[dry-side-crop-yield.md](dry-side-crop-yield.md) §4.5）:
  - 600 mm 以上は0.18（§3のイングランド）。
  - 600 mm から400 mm へ直線で0.30まで（450〜500 mm で0.24〜0.27、スペインの県の25〜28%）。
  - 400 mm から250 mm へ直線で0.60まで（350 mm で0.40、マリーの42%。250 mm で0.60、モロッコの乾いた南の60〜70%）。
  - 250 mm 未満は0.60。
- m(σ) = E[max(0, 1 − σz)] = 1 + σ(φ(1/σ) − (1/σ)(1 − Φ(1/σ)))。下限0で切ると平均が上がるので、その分を割って長い年月の平均を1に保つ。σ 0.40で1.0008、0.60で1.012。
- 天気はゾーンで1つ、ゆれの大きさはセルの雨で決まる。同じ悪い年でも、乾いた土地ほど大きく下がる。
- 灌漑の軽さ（0.8）は、今の`DROUGHT_IRRIGATION_YIELD_MITIGATION`と同じ値。
- 豊作の年の上限は置かない（h の最大は z の範囲で決まり、σ 0.60・z −3 で約2.8）。下限は0。乾いた年の畑は、刈らずに家畜に食べさせることがある（§3）。
- 冷えの平均の下げは h に入れない。平年の収穫の倍率（`getColdAnomalyYieldFactor`、§7の6）の道だけで下げる。冷たい収穫の災害の乱数と下げは外した。

### 4.5 段階・救済・記録

- 国の段階は、国の中のセル（ゾーンをまたぐ）の平年の収穫で重みをつけた不足 s = 1 − Σ(平年の収穫 × h) ÷ Σ平年の収穫 で決める。
  - 注意: s ≥ 0.1
  - 干ばつ: s ≥ 0.2
  - 大干ばつ: s ≥ 0.35、または干ばつが2年続いた時
  - 回復・平時へ戻る決まり（ヒステリシス）は今のまま。
- 段階は記録・画面・救済のためだけに使い、収穫を別に下げない。
- 国の一部のゾーンだけが凶作の年は、国の不足 s は小さくなる。その国の記録には出ず、収穫と値段・蓄えの道でだけ届く。
- 救済: 干ばつ・大干ばつの年に国庫から払い（予算は今と同じ8・18）、払えた割合に応じて各セルの不足（1 − h）を最大35%減らす。
- 記録の種類は、冷えの年（国の生育期の冷えの平均0.01 °C 以上）なら冷たい収穫（`coldHarvest`）、国の雨の平均が600 mm 未満なら干ばつ（`drought`）、それ以外は長雨・嵐の凶作（`wetHarvest`）。文は`summarizeHarvestStageChange`。
- 重さの表示（国庫の画面の「不足」）は救済の前の不足 s。`state.climateFoodStress`は救済の後の不足。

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

結果（2026-11-26、[harvest-weather-20261126.md](../analytics/harvest-weather-20261126.md)）:

- 1は設計どおり（§4.2）。
- 2: 1300年は凶作寄りの年（セルの h の中央値0.91、4国が進行）だったが、市場が買った量は天気の無い流れ（`harvestVariability` 0）とほぼ同じで、差は売れ残りに出た。市場は蔵の上限まで買い、地図2103では農家の余りが上限を超えて大きいので、凶作は余りを減らすだけで、蔵・値段・飢えに届かない。§3.3 の比1.25〜2.0には、初めの2年は届かない（比は0付近）。
- 3年目は天気の無い流れでも値段が市場の間で大きく散り（ln の標準偏差0.03 → 0.33）、蔵がほぼ同じ市場で値段が3倍違う。天気の前からある値段の仕組みの性質で、この流れでは値段への効き目を測りきれない。
- 消える分（蔵の上限の外の売れ残り）は、天気が有っても無くても市場の買う量の約3分の1で、天気では増えない。
- 飢えの死は最大455人（0.004%）。前の干ばつの下げで出ていた1年目の飢え（410人）は出なくなった。町の値段は前より約15%低い。

## 7. 未決事項

1. ~~乾いた土地の σ~~ → 決定: 現代の研究の値（§3.1、400 mm で0.30、250 mm 以下で0.60）を中世にも使う。
2. ~~天気の粒度~~ → 決定: 気候のゾーンごと（§4.2）。ゾーンを地図に出す層（Climate zones）を作るかは後で。
3. ~~雨の多い土地（1,500 mm 以上）の長雨の凶作~~ → 決定: 0.18のままにする（§3.2）。湿った側にゆれを上げる段は作らない。z は乾き・長雨・寒さを1つにまとめた値なので、長雨の凶作も z の大きい年に入る。
4. ~~豊作の年の余りの行き先~~ → 決定（§3.3）: 新しい道は作らず、今の農家の蓄え・余りの蓄え・市場の蔵・値段の道に乗せる。§6の2で次を測る。
   - 消える分（余りの蓄えの上限を超えた分と、上限の外の傷み）が、豊作の年の余りの何割か。
   - 市場ごとの年の値段と収穫の対数の標準偏差の比が、弾力性 −0.5〜−0.8（比1.25〜2.0）に入るか。
   - 外れた時に、余りの蓄えの年数（1年）や余りの側の弾力性（`stapleSurplusElasticity`、−0.5）を直すかを決める。
   - 結果（§6）: 比は初めの2年で0付近。3年目から天気が無くても値段が散る。決定: 先に値段が散る仕組みを調べて直し、測り直す（案B）。
   - 直した後（staple-price-harvest-coverage.md §10、[price-spread-20261126.md](../analytics/price-spread-20261126.md) §4）: 天気の無い流れで値段は散らない。値段はその年の収穫に応じ、比2.2〜2.5（弾力性 −0.40〜−0.45）で、目標の比1.25〜2.0より上。King の法則（1690年代）の形のまま。消える分は市場の買う量の約3分の1で、天気で増えない。
   - 決定（2026-11-26、ユーザー）: 比2.2〜2.5を受け入れる。1300年代の系列（Campbell と Ó Gráda の小麦 −0.79・大麦 −0.45・燕麦 −0.33、Clark の土地の値段は国の値段で動く）は参考として staple-price-harvest-coverage.md §11 に集めた。
5. ~~脱穀の人手（収穫の4分の1が収穫に比例する、`getYieldScaledLabourMultiplier`）を、その年の h で動かすか~~ → 決定（2026-11-26、ユーザー）: 平年のままにする。畑の人手の足りる割合は平年の繁忙期で決まり、h で動かすと豊作の年に脱穀の人手が足りず収穫を失う。史料では脱穀は冬にかけて行い、穀物のクォーターごとに払った（豊作の年は払いが増えるだけ）。
6. ~~冷たい収穫の災害と、小氷期の冷えの重さの校正~~ → 決定（§3.4）:
   - 冷えの平均の下げは、平年の収穫の倍率（`getColdAnomalyYieldFactor`）の道だけにする。1 °C あたりの下げを、生育期の平均気温で直線につなぐ: 20 °C 以上で0、12.5 °C（イングランド南部）で0.045（Kelly と Ó Gráda）、9 °C 以下（アイスランド）で0.15（Bergthorsson）。今の10% × 冷涼さを置き換える。アンカーの気温は、地図の該当するセルの生育期の平均気温を測って決め直す。
   - 冷たい収穫の災害の乱数と収穫の下げを外す。年ごとの冷えは z（§4.3）に入っている。冷えの年は、σ を1 + 0.5 × 冷えの深さ倍に広げる（今の干ばつのゆらぎと同じ形、Kelly と Ó Gráda の「ゆれの大きさが変わる」）。
   - 作物の生育の限りの近く（Parry）は、冷えた気温で作物の気温の適性（`getStapleCropSuitability`）を引き直すかを、計測の後に決める。
   - 計測（2026-11-26、[cold-margin-20261126.md](../analytics/cold-margin-20261126.md)、寒い地図2104）: 月の気温に冷えの期間の冷えがもう入っているので、作物暦と適性は冷えた気温で選び直されている。生育期8 °C 未満の帯（面積3%）は約0.6 °C の冷えで畑の半分、約1.2 °C で4分の3の作物が無くなる。その上の帯は1 °C あたり6〜13%の下げ。年ごとの z は気温を動かさないので、作物暦の崖は冷えの期間と火山の夏だけで出る。
   - 決定（2026-11-26、ユーザー）: 案A。新しい仕組みは足さない。冷えの年（z の大きい年）の気温を下げて作物暦を動かす案（案B）は、z が乾き・長雨・寒さを1つにまとめた値で、冷えの分を取り出す仕組みが要るので採らない。
   - 冷たい収穫の段階と記録は、国の不足 s（§4.5）が段階を超えた年に、冷えの年なら「冷たい収穫」、そうでなければ「干ばつ」として出す。
   - 大麦・燕麦の冷えへの強さ（Kelly と Ó Gráda）は、初めの段では作物で分けない。
   - 東北の米の値（約13%/°C）は、品種改良の後の値なので下限とみる。

## 8. 進め方

進み（2026-11-26）: 1〜8を終えた。計測の結果は §6。§7の4 は値段の仕組みを直し（staple-price-harvest-coverage.md §10）、比2.2〜2.5を受け入れた。§7の5 は平年のまま。§7の6 は今のまま（寒い地図の計測で、冷えの期間の作物の選び直しはもうあった）。§7 の未決事項はすべて閉じた。

1. 気候のゾーン（§4.2）: src/utils/climateZones.ts の`getClimateZones`。セルの欄は作らず、地図の高さ・気温・雨の配列ごとに作り直して覚えておく（保存しない）。
2. climateDisasters.ts: 天気 z（harvestWeather.ts）・段階・救済を §4.3〜4.5 に替え、セルの h を`setHarvestWeatherFactor`に入れる。冷たい収穫の災害の乱数と下げは外した（§7の6）。国の`climateAnomaly`は消す。
3. agriculturalLandUse.ts: `calculateClimateYield`から干ばつの下げを外した。seasonalCropClimate.ts: 冷えの下げを §7の6 の3つのアンカーに替えた。
4. foodProduction.ts: `annualHarvest`（畑の収穫・十分の一税・わら）に h を掛ける。
5. 設定`harvestVariability`（marketSettings.ts・Simulation settings・英語と日本語の文言）。国庫の画面の文言を凶作の不足に直した。
6. 保存と読み込み: h（`harvestWeatherFactor`）とゾーンごとの z（`harvestWeatherByZone`）は経済の保存（`simulation.extensions.economy`）に入る。長さが合わない古い地図は h = 1、z = 0。
7. テスト: climateDisasters・coldHarvest・agriculturalLandUse・foodProduction を直し、harvestWeather・climateZones を足した。ゴールデン（node.json）を更新した。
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
- [Zhu ほか, Uncovering the Past and Future Climate Drivers of Wheat Yield Shocks in Europe With Machine Learning（Earth's Future 2021）](https://agupubs.onlinelibrary.wiley.com/doi/full/10.1029/2020EF001815)
- [Ben-Ari ほか, Causes and implications of the unforeseen 2016 extreme yield loss in the breadbasket of France（Nature Communications 2018）](https://www.nature.com/articles/s41467-018-04087-x)
- [Nóia Júnior ほか, The extreme 2016 wheat yield failure in France（Global Change Biology 2023）](https://onlinelibrary.wiley.com/doi/10.1111/gcb.16662)
- [Slavin, Market Failure during The Great Famine in England and Wales (1315-1317)](https://www.researchgate.net/publication/270843198_Market_Failure_during_The_Great_Famine_in_England_and_Wales_1315-1317)
- [Farmers Weekly: Experts debate the causes of the lower wheat yields in 2012](https://www.fwi.co.uk/arable/experts-debate-the-causes-of-the-lower-wheat-yields-in-2012)
- [UK Flour Millers: Wheat market](https://www.ukflourmillers.org/knowledge-hub/market-insights/wheat-market)
- [Severe floods significantly reduce global rice yields（Science Advances 2025）](https://www.science.org/doi/10.1126/sciadv.adx7799)
- [Intensifying rice production（補足資料）](https://digitalcommons.unl.edu/cgi/viewcontent.cgi?filename=0&article=2728&context=agronomyfacpub&type=additional)
- [Schneider, Prices and production: agricultural supply response in fourteenth-century England（Economic History Review 2014）](https://onlinelibrary.wiley.com/doi/abs/10.1111/1468-0289.12012)
- [Historia Agraria（弾力性の引用）](https://historiaagraria.com/ARTICULO/79/RHA79_martinez-gonzalez_jover-avella_tello.htm)
- [Kelly と Ó Gráda, Change points and temporal dependence in reconstructions of annual temperature（arXiv 1411.5471）](https://arxiv.org/pdf/1411.5471)
- [Deaton と Laroque, On the Behaviour of Commodity Prices（1992）](https://www.princeton.edu/~deaton/downloads/On_The_Behaviour_of_Commodity_Prices.pdf)
- [d'Hôtel ほか, Why does on-farm storage fail to mitigate price volatility?（Agricultural Economics 2018）](https://agritrop.cirad.fr/585872/7/d'H-tel_et_al-2018-Agricultural_Economics.pdf)
- [Kelly と Ó Gráda, The Economic Impact of the Little Ice Age（UCD 作業論文 WP10/14、2010）](https://www.ucd.ie/economics/t4media/WP10_14.pdf)
- [Kates ほか, SCOPE 27 Climate Impact Assessment 14章（Parry の引用）](https://www.rwkates.org/pdfs/b1985.01_CH14.pdf)
- [JNCC Report 319, The British Uplands: Dynamics of Change](https://data.jncc.gov.uk/data/35ee1457-11d5-4e03-a151-28cae856df5e/JNCC-Report-319-FINAL-WEB.pdf)
- [Bergthorsson, Sensitivity of Icelandic agriculture to climatic variations（Climatic Change 1985）](https://link.springer.com/article/10.1007/BF00139444)
- [Helldén, Little Ice Age desertification in Iceland?](https://lup.lub.lu.se/search/ws/files/5577378/626545.pdf)
- [Vasey, A Quantitative Assessment of Buffers among Temperature Variations, Livestock, and the Human Population of Iceland, 1784 to 1900](https://link.springer.com/article/10.1023/A:1005686015776)
- [Huhtamaa ほか, Crop yield responses to temperature fluctuations in 19th century Finland（Boreal Environment Research 2015）](https://researchportal.helsinki.fi/en/publications/crop-yield-responses-to-temperature-fluctuations-in-19th-century-/)
- [Holopainen と Helama, Little Ice Age Farming in Finland（Human Ecology 2009）](https://link.springer.com/article/10.1007/s10745-009-9225-6)
- [JIRCAS, An Early-Warning System Against Cool-Weather Damage in Rice Production](https://www.jircas.go.jp/en/publication/proceedings/2012/190)
- [Projection of Paddy Rice Production in the Extent of Japan and Korea under Possible Fluctuation in Climate](https://cir.nii.ac.jp/crid/1390001204668187392?lang=en)
- [日本自然災害学会（1993年の青森の冷害、NDL）](https://dl.ndl.go.jp/view/download/digidepo_10751304_po_ART0003294885.pdf?alternativeNo=&contentNo=1)
- [Peng ほか編, Climate Change and Rice（Horie）](https://edepot.wur.nl/215996)
- [Cruz ほか, Avoiding damage and achieving cold tolerance in rice plants（Food and Energy Security 2013）](https://onlinelibrary.wiley.com/doi/full/10.1002/fes3.25)
