# 暖流・寒流による気温補正（地球の地域テンプレート用）

作成日: 2026-12-01
改訂: 2026-12-05 レビューを反映（`auto` の判定・ラスタの格子と値の型・陸への広げ方・ロードの経路）。
状態: P-1（地域テンプレートの緯度の引き伸ばしの修正、§1.2）・P0（効果表、[oceanCurrentClimate.ts](../../src/data/oceanCurrentClimate.ts)）・P1（ラスタ、§4.1）・P2（実行時の年平均の補正、§5.5）・P3（季節振幅、§5.6）・P4（World Configurator の UI、§5.7）は実装済み。P5（実地図での検証、§5.8）は済み。P6は前提（海流の西岸強化）が満たされていなかったため、前提ごと [ocean-current-gyre-climate.md](ocean-current-gyre-climate.md) で設計し、実装した（済み。D 方式は地球の値を ±2 ℃では再現できず、既定は今の海流のまま。同文書 §3.5）。表の値はすべて未較正の初期候補値。§9の決定事項は2026-12-05に決まった。

関連: [染料・鉛・ピューター（britain 地図の寒さ）](dyes-lead-pewter-1300.md) §5、[季節気温](seasonal-temperature-variation.md)、
[斜面方位・小氷期・風](wind-aspect-climate-variability.md)、[海流仕様](../simulation/ocean-currents.md)、
[海流調査](ocean-current-system-investigation.md)

## 0. 結論

- 地球の地域テンプレート（`britain`・`japan`・`atlantics` など、[earthRegions.ts](../../src/data/earthRegions.ts)）を選んだ地図では、セルの実緯度・実経度が分かる。そこで、**主な暖流・寒流ごとに「海岸での年平均気温の偏差」と「季節振幅の増減」を表にし、そこから全球の補正ラスタを前もって焼き、生成時にセルの緯度・経度で引いて気温に足す**。
- 補正は `calculateTemperatures()` で、斜面方位の補正（`slopeOffset`）と同じ形で `grid.cells.temp` に足す。降水・海流・バイオーム・氷・作物はすべて `temp` を読むので、下流は変えなくてよい。
- 季節振幅の増減（冬を暖め夏はあまり変えない、など）は `cellClimateNormals` の振幅に足す。
- 既定は「自動」。地図が地球の地域テンプレートで、かつ地図の大きさ・緯度・経度がテンプレートの初期位置（`climateAnchor`）のままのときだけ働く（§5.1）。架空の地図・緯度や経度を動かした地図・Province や Islet の範囲の地図では働かない（実際の緯度・経度と地形が一致しないため）。
- `britain` では、北緯52度の年平均が約3.9 ℃（今）から約10.4 ℃になる見込み。北極の気温を−6 ℃に下げる回避策（[dyes-lead-pewter-1300.md §5](dyes-lead-pewter-1300.md)）は不要になる。

## 1. 現状

| 項目 | 現状 | 参照 |
| --- | --- | --- |
| 年平均気温 | 緯度だけの折れ線（赤道27 ℃、北回帰16°まで0.15 ℃/度、そこから北極−18 ℃まで一直線）＋標高による低下＋斜面方位の補正。経度は使わない | [main.ts:1753-1803](../../src/main.ts#L1753-L1803) |
| 地図の座標 | `computeMapCoordinates()` が `mapSize`・`latitude`・`longitude` から `latN/latS/lonW/lonE` を出す。地球の地域テンプレートでは `climateAnchor` がこれらの初期値を与え、その位置では `latN/latS/lonW/lonE` がテンプレートの範囲（実際の緯度・経度）になる（例: britain は北緯49〜61.7度・西経11.5〜東経3.0度。緯度は P-1 で直した、§1.2） | [earthConfig.ts:85-101](../../src/data/earthConfig.ts#L85-L101)、[main.ts:1684-1700](../../src/main.ts#L1684-L1700) |
| 季節振幅 | 緯度と大陸度（海岸からの距離、300 km で e 倍）で海洋性・大陸性の振幅を補間。海流は使わない | [earthlikeClimate.ts:17-33](../../src/utils/earthlikeClimate.ts#L17-L33)、[cellClimateGeography.ts:101-137](../../src/generators/cellClimateGeography.ts#L101-L137) |
| 海流 | `options.winds` を外力にした格子ボルツマン法で流れを解き、`waterTemp` は `temp` を流れに沿って移流したもの。**陸の気温には戻していない**。また `calculateTemperatures()` より後に動く | [ocean-currents.md](../simulation/ocean-currents.md)、[main.ts:1250-1256](../../src/main.ts#L1250-L1256) |
| 保存 | `grid.cells.temp` はセーブに入る。ロード時に気温は計算し直さない | [load.ts:631](../../src/io/load.ts#L631) |

**britain での症状**（P-1 の後に取り直した値、§1.3）: 人の住むセルの年平均は約2.4 ℃。ロンドン・カレーの位置で4 ℃、ダブリン・ヨークで2 ℃、エディンバラ・インヴァネス・ラーウィックで−1〜1 ℃。人の多いバイオームは寒い草原（`Cold steppe & forest-steppe`）・タイガ・温帯の針葉樹林・温帯の落葉樹林。実際のイングランドは約9〜11 ℃。（P-1 の前の値は [dyes-lead-pewter-1300.md §5](dyes-lead-pewter-1300.md) の「北緯48〜52度で2〜5 ℃」。これは引き伸ばされた緯度での値）

### 1.1 なぜ北緯だけだと冷えるのか

緯度帯の平均気温（帯状平均）は、ユーラシア・北アメリカの内陸の寒さを含む。北西ヨーロッパは北大西洋海流と偏西風で、この平均より年平均で5〜14 ℃暖かい（気温偏差、isanomaly）。逆に、亜熱帯の大陸西岸は寒流と湧昇で3〜6 ℃冷たい。FMG の折れ線は帯状平均に近いので、この偏差がそのまま抜けている。

### 1.2 P-1: 地域テンプレートの緯度の引き伸ばし（修正済み）

**不具合**: 地球の地域テンプレートのグラフは、本当の形（km の縦横比、`earthRegionFitGraph`）で作る。ところが緯度の幅 `latT` は「経度の幅 × 高さ／幅」（`getEarthMapLatitudeSpan`）で、度と度を1対1に扱っていた。このため、緯度の幅が実際の約 1/cos(中央の緯度) 倍に引き伸ばされていた。`--scope world` に限らず、既定の地図でも起きる。

| テンプレート | 実際の範囲（緯度） | 修正前の地図の窓 | 修正後 |
| --- | --- | --- | --- |
| britain | 49〜61.7 | 44.3〜66.5 | 49〜61.7 |
| europe | 34〜71.5 | 22〜83.6 | 34〜71.5 |
| japan | 29.9〜46.6 | 27.7〜48.8 | 29.9〜46.6 |
| europe-central | 45.5〜54.3 | 43.1〜56.7 | 45.5〜54.3 |
| alps | 43.5〜48.6 | 42.4〜49.7 | 43.5〜48.6 |

（1920×1080 の窓に合わせたグラフ、`climateAnchor` の値で計算。経度はもともと正しい）

影響していたもの: `mapCoordinates` から緯度を引くものすべて。気温（`calculateTemperatures`）、季節振幅・日の長さ（`cellClimateNormals`）、気候帯（`climateZones`）、水車（`millCapacity`）、気候災害（`climateDisasters`）、World Configurator の子午線の長さ（km）。britain では、ロンドン（実際は北緯51.5度）が地図上は北緯48.6度として計算されていた。

**修正**:

- `getTemplateLatitudeSpan()`（[earthRegions.ts](../../src/data/earthRegions.ts)）を足した。地球の地域テンプレートでは、緯度の幅を「グラフの高さ（km）÷ 緯度1度の km」で出す。`getTemplateDistanceScale()` と同じく、テンプレートの中央の緯度の cos を掛ける。`climateAnchor` の位置ではテンプレートの範囲と一致する。それ以外のテンプレート（架空の地図）は今のまま。
- `computeMapCoordinates()`・`mapLatitudeSliderRange()`（[earthConfig.ts](../../src/data/earthConfig.ts)）は、緯度の幅を引数で受け取れるようにした（省略時は今の式）。`calculateMapCoordinates()`（[main.ts](../../src/main.ts)）と World Configurator の緯度スライダーがこれを渡す。
- 緯度を動かしたとき（例: 日本の形を極に置く）も、幅は km で決まるので同じ度数のまま。経度の幅（`mapSize` で決まる）は今のまま変えない。
- テスト: すべての地域テンプレートで、`climateAnchor` の位置の `latN`・`latS` がテンプレートの範囲に一致することを [earthConfig.test.ts](../../src/data/earthConfig.test.ts) で確かめる。

**旧セーブ**: `mapCoordinates` はセーブから読み（[load.ts:589](../../src/io/load.ts#L589)）、`temp` も計算し直さないので、開いただけでは変わらない。World Configurator で座標・気温を計算し直したときに、新しい緯度の窓になる。

**残る作業**: ~~経済の計測の比較基準（britain の np6 地図など）は、同じコードで取り直す。~~ P5 で取り直した（§5.8）。

### 1.3 P-1 後の britain（2026-12-05）

作り方: `npm run fmg:small -- docs/analytics/raw/britain-maps-20261205 --scope world --count 2 --seed 2201,2203 --local-storage …/storage-britain.json --wait-extensions`。設定は前回の試しの地図と同じ（[storage-britain.json](../analytics/raw/britain-maps-20261130/storage-britain.json)、北極−18 ℃、Settlement pattern は Standard）。集計は `npx tsx scripts/inspectMapClimate.mts <地図> <出力> <経度,緯度,名前 …>`（[inspectMapClimate.mts](../../scripts/inspectMapClimate.mts)、読むだけで世界を進めない）。

| 地図 | 緯度の窓 | 人口 | 人の住むセルの年平均（人口加重） |
| --- | --- | --- | --- |
| 修正前（種2201、2026-11-30 のコード） | 44.3〜66.5 | 443万 | 3.8 ℃ |
| 修正後 種2201 | 49〜61.7 | 356万 | 2.5 ℃ |
| 修正後 種2203 | 49〜61.7 | 340万 | 2.4 ℃ |

- `--scope world` でも緯度の窓はテンプレートの範囲（49〜61.7）になった。dyes-lead-pewter §5 の「北緯22〜66.5度」は、緯度の幅 `latT`（22.2）を南端と読み違えたもので、実際は44.3〜66.5だった（P-1 と同じ不具合）。
- 地点のセル（修正後、2枚とも）: ロンドン4 ℃、カレー4 ℃、コーク2 ℃、ダブリン2 ℃、ヨーク2 ℃、エディンバラ0〜1 ℃、インヴァネス−1〜0 ℃、ラーウィック0 ℃。標高の低いセルでは、§6.1 の「FMG 今」（ロンドン4.2 ℃・ダブリン3.1 ℃）とほぼ合う（`temp` は整数 ℃）。修正前の地図の同じ緯度のセルは、実際には別の場所なので比べない。
- 人の多いバイオーム（人口の割合）: 種2201 は寒い草原29%・温帯雨林18%・タイガ18%・温帯の落葉樹林16%、種2203 は温帯の落葉樹林26%・タイガ22%・温帯の針葉樹林19%・寒い草原13%。修正前（温帯雨林24%・寒い草原24%・温帯の落葉樹林17%・タイガ12%）よりタイガが増えた。
- 人口は修正前より2割ほど減った。南端（北緯44〜49度の暖かい所）が無くなったため。
- 全量出力: [raw/britain-maps-20261205](../analytics/raw/britain-maps-20261205/)（Git 管理外）。SHA-256: `world-2201.fmg` aa270a33766d10defedba3ebf31ec61d00e6aa3f572b1fcfc06abf59329575e5、`world-2203.fmg` 8525452fa8f8ec69b92d776ec76ec6b685539b62e0bb3602946f41bcf400bd3d、修正前 `trial/world-2201.fmg` 07adcc3b5c219c5b79dcb8625bc23915aef82946b8cf13dd45abe04121997bc8。

結論: §6.1 の「FMG 今」の列は、P-1 の後の地図にそのまま当てはまる。海流の補正で足す量（ロンドン +6.5〜7 ℃）の見込みは変わらない。

## 2. 方式の比較

| 方式 | 内容 | 長所 | 短所 |
| --- | --- | --- | --- |
| A. 観測気候値の偏差ラスタ | ERA5 などの年平均気温から帯状平均を引いたラスタを使う | 最も現実に近い | 大陸性（シベリアの寒さ）・山・地中海などの影響が全部入り、FMG がすでに扱う大陸度や標高と二重になる。データの出典と許諾の管理が要る。どの海流の効果か説明できない |
| **B. 海流ごとの効果表 → 焼いたラスタ（推奨）** | 主な海流ごとに軸の折れ線と海岸での偏差を表にし、実際の陸地・標高を使って内陸への減衰まで含めた全球ラスタを焼く | 要望（既知の海流の効果）にそのまま対応する。値の根拠を海流ごとに書ける。海流を足す・弱める調整が容易。地図の端の外にある海の効果も入る | 表に無い効果（大陸東岸の冬の寒さなど）は入らない |
| C. 実行時に地図内で計算 | 地図の海セルに効果を置き、陸へ最短経路で広げる | ラスタが要らない | 地図の外の海の効果が入らない（`alps`・`europe-central` では海が無く補正がゼロになる）。生成のたびに経路探索が要る |
| D. FMG の海流の水温から計算 | `waterTemp` と緯度の基準の差を陸へ広げる | 架空の地図にも使える | 現在の海流は風帯の外力だけで、湾流のような西岸境界流・北大西洋の熱輸送を作らない。地球の地図では現実と合わない |

B を採る。D は架空の地図向けの別段階（§8）とする。

## 3. 効果表

### 3.1 形式

`src/data/oceanCurrentClimate.ts`（依存なしのデータ）:

```ts
export interface OceanCurrentClimateVertex {
  readonly lon: number;          // 度（東経が正）
  readonly lat: number;          // 度（北緯が正）
  readonly annualC: number;      // 海岸での年平均気温の偏差（帯状平均との差）
  readonly amplitudeC: number;   // 季節の半振幅の増減（負 = 冬暖かく夏涼しい）
}

export interface OceanCurrentClimateEffect {
  readonly id: string;
  readonly kind: "warm" | "cold" | "inland-sea";  // inland-sea: 内海の蓄熱（§3.3）
  readonly path: readonly OceanCurrentClimateVertex[];  // 海流の軸。下流の向きに並べる
  readonly seaHalfWidthKm: number;    // 軸から横への広がり（ガウス型の幅）
  readonly inlandReachKm: number;     // 陸での e 倍の減衰距離
  readonly barrierM?: number;         // この標高を越えると減衰を強める
  readonly barrierFactor?: number;    // 越えるたびに掛ける係数（0〜1）
  readonly confidence: "high" | "medium" | "low";
  readonly sources: readonly string[];
}
```

- 値は**現実の帯状平均との差**として決める（FMG の基準の折れ線との差ではない）。FMG の基準が帯状平均とずれる問題は §7 で別に扱う。
- 頂点の間は軸に沿って線形補間する。
- 表の列に値が1つだけのときは全頂点で同じ値とする。複数のときは頂点と同じ数を書く（テストで確かめる）。
- 半振幅の符号は「その半球の夏 − 冬」の半分。北大西洋海流は冬に大きく暖めるので負、カリフォルニア海流は夏に大きく冷やすので負。

### 3.2 初期候補値

海岸の値は、§6 の検証都市の偏差（実測 − 帯状平均）に合わせた概数。north-atlantic-drift と kuroshio は P1 の都市の検査で調整した後の値（調整の内容は §4.1）。

| id | 種類 | 軸（経度, 緯度 → …） | 年平均の偏差 ℃ | 半振幅 ℃ | 海の幅 km | 内陸到達 km | 障壁 | 主なテンプレート | 確度 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| north-atlantic-drift | 暖 | (−45,45)→(−25,48)→(−10,50)→(−6,57)→(3,62)→(12,68)→(17,72)→(35,71)→(12,78) | +2 → +4 → +7.5 → +8 → +10 → +14.5 → +14.5 → +10 → +12 | −2 → −3 → −4 → −4 → −5 → −5 → −6 → −6 → −6 | 500 | 2000 | 1500 m ×0.7 | britain・europe・europe-central・atlantics・alps | 高 |
| irminger | 暖 | (−30,58)→(−22,63)→(−18,66) | +8 → +10 → +9 | −5 | 300 | 300 | 1000 m ×0.5 | atlantics・europe | 中 |
| gulf-stream | 暖 | (−80,26)→(−75,35)→(−65,39)→(−50,42) | +1.5 → +2.5 → +3 → +3 | −1 | 250 | 80 | なし | atlantics・caribbean | 中 |
| alaska | 暖 | (−130,48)→(−131,53)→(−136,57)→(−148,59)→(−160,56) | +4.5 → +5.5 → +6 → +5 → +4 | −4 | 400 | 200 | 1500 m ×0.3 | （北アメリカ西岸。今のテンプレートには無い） | 高 |
| kuroshio | 暖 | (122,24)→(130,30)→(138,34)→(145,36) | +1 → +1 → +1.5 → +1.5 | −1 | 200 | 60 | 1000 m ×0.5 | japan・east-asia | 中 |
| tsushima | 暖 | (129,34)→(135,38)→(140,42) | +1 | −0.5 | 150 | 60 | 1000 m ×0.5 | japan・east-asia | 低 |
| east-australian | 暖 | (154,−24)→(152,−32)→(151,−37) | +1.5 → +2 → +1.5 | −1 | 250 | 100 | 1000 m ×0.5 | （無し） | 中 |
| agulhas | 暖 | (36,−24)→(31,−30)→(25,−35) | +1.5 → +2.5 → +1.5 | −1 | 250 | 100 | 1500 m ×0.5 | indian-ocean | 中 |
| brazil | 暖 | (−38,−15)→(−43,−23)→(−48,−30) | +1 → +2 → +1.5 | −0.5 | 300 | 150 | 1000 m ×0.5 | atlantics | 中 |
| california | 寒 | (−125,42)→(−123,38)→(−118,33)→(−114,27) | −1 → −1.5 → −1 → −1.5 | −3.5 | 300 | 60 | 800 m ×0.3 | （無し） | 高 |
| humboldt | 寒 | (−74,−40)→(−72,−30)→(−71,−20)→(−77,−12)→(−81,−5)→(−82,−1) | −1 → −3 → −4.5 → −6 → −5 → −3 | 0 | 400 | 80 | 1000 m ×0.2 | atlantics（西端に入る範囲のみ） | 高 |
| benguela | 寒 | (18,−34)→(15,−28)→(14,−23)→(12,−18)→(12,−15) | −0.5 → −3.5 → −4.5 → −4 → −2 | −1 | 300 | 80 | 1000 m ×0.3 | atlantics・indian-ocean | 高 |
| canary | 寒 | (−10,36)→(−12,30)→(−17,21)→(−17,15) | 0 → −1.5 → −3 → −1.5 | −1 | 300 | 100 | 1500 m ×0.5 | atlantics・mediterranean-sea（西端） | 中 |
| labrador | 寒 | (−62,60)→(−58,55)→(−52,48)→(−55,44) | −3 → −4 → −3 → −2 | 0 | 300 | 300 | なし | atlantics | 中 |
| oyashio | 寒 | (163,55)→(155,48)→(146,43)→(142,39) | −3 → −4 → −4.5 → −2.5 | 0 | 300 | 100 | 1000 m ×0.5 | japan・east-asia | 中 |
| somali-oman-upwelling | 寒 | (51,10)→(55,17)→(58,20) | −0.5 → −1 → −0.5 | −3 | 250 | 60 | 800 m ×0.3 | arabia・indian-ocean | 低 |

### 3.3 内海（§9 の決定4）

地中海は、海流ではなく内海の蓄熱と冬の暖かい海面で、帯状平均より年平均で約3 ℃暖かい（ローマ +3.4 ℃、アテネ +3.3 ℃、§6.1）。種類 `inland-sea` として同じ形の効果表に入れる。軸は海盆の中心線を東へたどり、海の幅を広くとって海盆全体を覆う。焼き方・混ぜ方は海流と同じ（§4）。

| id | 種類 | 軸（経度, 緯度 → …） | 年平均の偏差 ℃ | 半振幅 ℃ | 海の幅 km | 内陸到達 km | 障壁 | 主なテンプレート | 確度 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| mediterranean | 内海 | (−5,36)→(3,38.5)→(12,39)→(18,37)→(25,35.5)→(33,34) | +2.5 → +3 → +3.5 → +3.5 → +3.5 → +3 | −1.5 | 450 | 150 | 1000 m ×0.5 | mediterranean-sea・ancient-rome・europe・arabia・atlantics | 低 |

- 値はローマ・アテネの偏差に合わせた概数。夏の乾燥（亜熱帯高気圧）の効果も混ざるので確度は低い。P1 の都市の検査で見直す。
- 障壁はアルプス・ピレネー・ディナル・アトラスで、内陸へは広げない。北側のポー平野やローヌ谷は内陸到達150 km の範囲で少し届く。
- 黒海・カスピ海・バルト海は入れない（陸の気温への効果が1 ℃前後か、冬に凍って効かない）。
- §7-1（基準の折れ線の偏り、北緯20〜45度で3〜4 ℃低い）は別の計画で直す。それまでは、この補正を足しても地中海の地図は実測より約3 ℃寒い。

**入れないもの**（理由）:

- 東グリーンランド海流: 寒流だが、グリーンランド東岸の気温偏差は帯状平均より高い（北大西洋全体の暖かさが勝つ）。氷床の標高のほうが効く。
- フォークランド海流・西オーストラリア海流（とルーウィン海流）: 陸の気温への効果が1 ℃前後で、フェーン・別の暖流と区別できない。
- ギニア海流・赤道反流・南極周極流: 熱帯・南大洋では帯状平均との差が小さいか、陸が無い。
- 大陸東岸の冬の寒さ（東京・ニューヨーク）・シベリアの寒さ: 海流ではなく大陸の寒気の効果。§7 の対象外。

## 4. ラスタを焼く（[bakeOceanCurrentClimate.mts](../../scripts/bakeOceanCurrentClimate.mts)）

`npx tsx scripts/bakeOceanCurrentClimate.mts` で焼く。TS の効果表をそのまま読むため `.mts` にした。ラスタの形式（書き出し・読み込み・双線形の補間）は [oceanCurrentClimateRaster.ts](../../src/data/oceanCurrentClimateRaster.ts) にまとめ、焼くスクリプト・テスト・実行時（P2）で共有する。

1. **格子**: 全球 0.25°（1440×720、1セル約28 km）。内陸到達が60 km の効果（kuroshio・tsushima・california など）でも、海岸から2セル以上の勾配が出る細かさにする。陸地の判定は Natural Earth 50m の陸地（`ne_50m_land`、v5.1.2。初回に `/tmp/ocean-current-climate` へ取得）。0.25°の格子には 10m は要らない。標高は地域テンプレートの標高ラスタ（`public/heightmaps/earth/*.bin`、細かいものを優先）から、陸セルごとに3×3点の平均をとる。補正を引くのはテンプレートの範囲の中だけなので、その範囲の障壁はすべて入る。どのテンプレートにも入らない陸（陸セルの約53%）は標高0（障壁なし）とする（Terrarium のタイルは取得できなかったため）。
2. **効果ごとの重み**: 効果 k ごとに、各格子セルの重み `w_k`（0〜1）と値 `v_k`（`annualC`・`amplitudeC`）を求める。
   - 海セル: 軸までの球面距離 `d` から `w_k = exp(−(d / seaHalfWidthKm)²)`。`v_k` は軸上の最寄り点で補間した値。
   - 陸セル: 海セルを出発点に、効果ごとに「重みが最も大きく残る経路」で広げる（Dijkstra の変形。`w_k` の大きい順に確定する）。1歩ごとに `exp(−歩幅 / inlandReachKm)` を掛け、標高が `barrierM` を越えるセルに入るたびに `barrierFactor` を掛ける（アンデス・カスケード・スカンジナビア山脈が沿岸に効果を閉じ込める）。`v_k` は出発した海セルの値を引き継ぐ。
   - 効果ごとに別々に広げるので、内陸到達・障壁はその効果の値を使う。0.25°の格子に16件でも数分で終わる。
3. **混ぜ方**: 海も陸も同じ式 `Σ w_k·v_k / max(1, Σ w_k)` で混ぜる（重なっても足し上がらず、離れれば0に戻る）。海と陸で式を変えないので、海岸で値が跳ばない。暖流と寒流が同じ所に届けば打ち消し合う。
4. **出力**: `public/climate/ocean-current-anomaly.bin`。ヘッダ（版・格子・効果表のハッシュ）＋ `annualC` と `amplitudeC` を Int16（0.01 ℃単位）で2枚。ヘッダ56バイトと合わせて4,147,256バイト。north-atlantic-drift の +13 ℃（トロムソで狙う偏差は +13.9 ℃）も切れずに入る。大きさが問題になれば、陸の無い南緯60度より南を除く（約3.6 MB）。
5. **再現性**: 効果表のハッシュは、表を決まった形の JSON（キーを並べ替え、数値はそのまま）にして SHA-256 で計算する。ファイルの文字列（コメント・書式）には依らない。焼いたラスタのヘッダのハッシュと表のハッシュが一致することを `oceanCurrentClimate.test.ts` で確かめ、表を直してラスタを焼き忘れたらテストが落ちるようにする。実行時に違ったとき（古いキャッシュなど）は、警告を出して補正をゼロにする。

### 4.1 焼いた結果（P1、2026-12-05）

都市の検査（§6.2、許容 ±1.5 ℃）は、初めの値では17地点中14地点だった（ブレスト −2.3、トロムソ −2.2、鹿児島 +1.6 ℃）。海の重みはガウス型なので、軸から数百 km 離れた海岸では軸上の値より小さくなる。そこで次のように調整し、17地点すべてが入った。

- north-atlantic-drift: 軸を南へ寄せた（(−25,50)→(−25,48)、(−10,52)→(−10,50)）。ブリテン諸島・ノルウェーの値を+1（+6.5→+7.5、+7→+8、+9→+10）、北ノルウェーを+1.5（+13→+14.5）。モスクワが+1.5 ℃を超えたので、内陸到達を2500→2000 km に縮めた。
- kuroshio: 九州沖の値を+1.5→+1（鹿児島の狙いの偏差 −0.6 ℃には、入れない「大陸東岸の冬の寒さ」が含まれる）。

| 地点 | 狙う偏差 | ラスタ | 差 | 半振幅 |
| --- | --- | --- | --- | --- |
| ブレスト | +4.5 | +3.8 | −0.7 | −2.1 |
| ロンドン | +6.5 | +5.6 | −0.9 | −2.8 |
| ダブリン | +6.3 | +7.3 | +1.0 | −3.7 |
| ベルゲン | +9.2 | +8.8 | −0.4 | −4.4 |
| トロムソ | +13.9 | +13.0 | −0.9 | −5.0 |
| ワルシャワ | +4.2 | +3.6 | −0.6 | −1.9 |
| モスクワ | +4.0 | +4.4 | +0.4 | −2.5 |
| サンフランシスコ | −0.8 | −1.3 | −0.5 | −3.1 |
| リマ | −5.8 | −5.0 | +0.8 | 0.0 |
| ウォルビスベイ | −4.0 | −3.7 | +0.3 | −0.9 |
| ヌアディブ | −3.2 | −2.8 | +0.4 | −1.0 |
| ナイン | −4.0 | −2.9 | +1.1 | 0.0 |
| 根室 | −4.7 | −4.4 | +0.3 | 0.0 |
| 鹿児島 | −0.6 | +0.7 | +1.3 | −0.6 |
| ダーバン | +2.4 | +2.3 | −0.1 | −0.9 |
| ローマ | +3.4 | +3.4 | 0.0 | −1.6 |
| アテネ | +3.3 | +3.5 | +0.2 | −1.6 |

ほかの地点（年平均の偏差）: バーミンガム +6.0、ヨーク +6.3、インヴァネス +8.2、パリ +3.0、ベルリン +2.8、キーウ +3.5、カザン +3.7、ウラルの手前（東経60度・北緯56度）+2.8、マドリード +2.4、東京 +0.5、札幌 −0.7、仙台 −1.5 ℃。`europe` の東端は+4 ℃を超えないので、§6.2 の内陸到達の条件を満たす。

- 表のハッシュ 9264325eb94e9d5af07bc1594567877beaa8755491dc111a176685a8987591e5、ラスタの SHA-256 5f65c480484a3ba4f78ac9574287818e1da97a1dd8b69e37b2564b47892d7fc4、`ne_50m_land.geojson` の SHA-256 e874b27a51d146452be360cafb3cc50c86001074a67d534113e6534682f9826b。地域ラスタ12枚の SHA-256 は焼いたときのログ（[raw/ocean-current-climate-20261205/bake-final.log](../analytics/raw/ocean-current-climate-20261205/bake-final.log)、Git 管理外）にある。
- テスト（[oceanCurrentClimate.test.ts](../../src/data/oceanCurrentClimate.test.ts)）: ラスタのヘッダのハッシュが表のハッシュと一致すること、書き出しと読み込みで同じバイト列に戻ること、ブリテンが暖かくベンゲラの海岸が冷たいこと。

## 5. 実行時

### 5.1 設定

`worldContext.options.oceanCurrentClimate`（型 `OceanCurrentClimateOptions`、セーブに保存）。生成時に、オプションストアの `oceanCurrentClimateMode`（新しい地図での既定値 `"auto"`）・`oceanCurrentClimateStrength`（既定値 1）と、選んだ高さ地図のテンプレート（地球の地域テンプレートのときだけ `region` に残す）から作る（`buildOceanCurrentClimateOptions`）。ストアの2つのキーは `localStorage` に保存され、`fmg:small` の `--local-storage` でも指定できる。World Configurator の UI は P4。

| 項目 | 値 | 既定 |
| --- | --- | --- |
| `mode` | `"auto"`（地球の地域テンプレートで座標が一致するときだけ） / `"earth"`（地図の緯度・経度で常に引く） / `"off"` | `"auto"` |
| `strength` | 0〜1.5（効果の倍率） | 1 |

- `auto` が働く条件（`isOceanCurrentClimateAnchored(region, mapCoordinates)`）: 保存した `region` が地球の地域テンプレートで、地図の座標 `latN`・`latS`・`lonW`・`lonE` がそのテンプレートの範囲と0.25度以内で一致する。
  - 設計の初版はオプションの `mapSize`・`latitude`・`longitude` を `climateAnchor` と比べる案だったが、セーブにはテンプレート名が無く、地図の座標は残る。P-1 の後は、初期位置のときだけ座標がテンプレートの範囲と一致するので、座標で比べる。緯度・経度を動かした地図も、Province・Islet の範囲の地図（経度の幅が縮む）も、同じ判定で外れる。
  - 重なりの割合では判定しない。テンプレートの範囲が窓に丸ごと入っていても、緯度を動かせば地形と座標はずれるため。
  - 状態は `getOceanCurrentClimateStatus()` が返す: 有効、または無効の理由（`off`・`not-earth-region`・`moved`・`raster-unavailable`）。P6-3 で、有効な状態に `source`（`raster` / `simulated`）を足し、`not-earth-region` を `needs-beta-gyre` に替えた（[ocean-current-gyre-climate.md §3.4](ocean-current-gyre-climate.md)）。World Configurator はこれを表示する（P4）。
- 旧セーブ: 設定が無ければ `off` と読む。`temp` はセーブの値をそのまま使うので、見た目も変わらない。

### 5.2 計算（`src/generators/oceanCurrentClimateCorrection.ts`）

```text
for each grid cell:
  lat = latN − (y / graphHeight) · latT        （calculateTemperatures と同じ）
  lon = lonW + (x / graphWidth) · lonT
  annualOffset[cell]    = strength · bilinear(raster.annualC, lon, lat)
  amplitudeOffset[cell] = strength · bilinear(raster.amplitudeC, lon, lat)
```

- 実装: [oceanCurrentClimateCorrection.ts](../../src/generators/oceanCurrentClimateCorrection.ts) の `computeOceanCurrentAnnualOffset()`。セルごとに自分の点の x・y で引く。
- 座標は `mapCoordinates` をそのまま使う。`auto` が働くのは初期位置のときだけで、P-1 の後はその位置で `mapCoordinates` がテンプレートの範囲と一致する（§1.2）。`earth` モードは動かした後の座標で引く（利用者の選んだ結果）。
- 結果は `Float32Array` 2本。キャッシュのキーは `cellClimateNormals` と同じ方式（地図ID・座標・`oceanCurrentClimate` 設定・ラスタの版）。セーブには入れない。
- **ラスタの読み込み**（非同期）。読み込んだラスタはメモリにキャッシュし、同期の処理はキャッシュだけを読む。
  - 生成: パイプラインの `calculateTemperatures` の直前で `await preloadOceanCurrentClimate(worldContext.options)`（[main.ts](../../src/main.ts)）。
  - ロード: `temp` はセーブの値を使うので年平均の補正は要らない。ただし World Configurator で気温を計算し直すとき、P3 の `amplitudeOffset` を作るときに要るので、ロードの段で `await` する。アーカイブの読み込み（`loadChunkedWorldArchive`）と旧形式の読み込み（`stageLegacyMapData` の後）は [load.ts](../../src/io/load.ts)、Node の `loadArchive` は [simulation/host.ts](../../src/simulation/host.ts)。`mode` が `off` なら読まない。
  - World Configurator で `mode` を `off` から変えたとき: キャッシュが無ければ、読み終えてから再計算のイベント（[main.ts:516](../../src/main.ts#L516)）を出す。その経路の `calculateTemperatures()` は同期のまま。
  - 読み込みに失敗したとき、または表のハッシュがラスタと違うとき: 補正ゼロにして警告を出す（生成は止めない）。
  - Node は `loadEarthRasterBytes` で `public/` から読む。`fmg:small`（ヘッドレスのブラウザ）では §5.5 の地図で動いた。P2 の時点では Node のパスの解決（`resolvePublicPath`）が `./climate/…` を `public/heightmaps/climate/…` にしていて、Node のロード（`loadArchive`）ではラスタが読めず補正が無効だった。P3 で直した（§5.6）。
  - シミュレーションのコアの境界 lint（`lint:sim-boundary`）: `simulation/host.ts` から `earthRegions.ts` が読まれるようになり、出典の文の「…to the window.」が `window.` の参照と誤検出された。文を「…keeps the region's true shape.」に変えた。

### 5.3 つなぐ所

| 消費者 | 変更 |
| --- | --- |
| `calculateTemperatures()` | `temp = 海面気温 − 標高低下 + slopeOffset + annualOffset` |
| `cellClimateNormals`（月別気温） | 振幅に `amplitudeOffset` を足し、0.5 ℃未満にしない。キャッシュのキーに設定を入れる。`CLIMATE_MODEL_VERSION` を上げる（P3 で実装、§5.6） |
| 降水・海流の水温・バイオーム・氷・海路の氷結・作物 | 変更なし（`temp` を読むので自動で反映）。海流の `waterTemp` は補正込みの `temp` から移流される。海の `temp` にすでに暖流の効果が入っているので、移流で暖かさがもう一度運ばれる。FMG の海流は西岸境界流を作らず運ぶ量も小さいので、この二重の効果は許容する（P5 で海氷の範囲を見る） |
| 気温レイヤー | 変更なし |

### 5.4 World Configurator

気温の欄の下に追加する:

- 「海流による気温補正」: 自動 / 地球の海流 / オフ（ロックのアイコン付き、他の気温設定と同じ扱い）。
- 「強さ」: 0〜150%。
- 状態の行: 「適用中: 北大西洋海流ほか2件。陸の平均 +6.1 ℃」または無効の理由。
- 変更時は、他の気温設定と同じ経路で気温・降水を計算し直す（[main.ts:516](../../src/main.ts#L516)）。

### 5.5 P2 の結果（2026-12-05）

> **注（P5、§5.8）**: この節の地図は、補正を引く位置が東西にずれていた（`calculateTemperatures` がグラフの大きさではなく起動時のキャンバスの幅で割っていた）。陸の平均の補正量はほぼ同じだが、地点ごとの値は §5.8 の地図で見る。

§1.3 と同じ設定（[storage-britain.json](../analytics/raw/britain-maps-20261130/storage-britain.json)、北極−18 ℃、Settlement pattern は Standard）・同じ種で、`--scope world` の britain を作った。`oceanCurrentClimateMode` は既定の `auto`。補正なしは §1.3 の地図（海流の補正の前のコード）。

| | 種2201 補正なし | 種2201 補正あり | 種2203 補正なし | 種2203 補正あり |
| --- | --- | --- | --- | --- |
| 人の住むセルの年平均（人口加重） | 2.5 ℃ | 9.1 ℃ | 2.4 ℃ | 9.0 ℃ |
| 人口 | 356万 | 761万 | 340万 | 782万 |
| 北緯49〜54度の陸の年平均 | 1.2〜4.4 ℃ | 8.3〜10.7 ℃ | 1.2〜4.3 ℃ | 8.3〜10.6 ℃ |
| 北緯58〜61度 | −1.5〜0 ℃ | 0.5〜5.8 ℃ | −0.5〜0 ℃ | 3.9〜5.3 ℃ |

- 地点のセル（補正あり、2枚とも）: ロンドン・カレー11 ℃（実測ロンドン11.3 ℃）、ダブリン・コーク・ヨーク10 ℃、エディンバラ8 ℃、インヴァネス5〜6 ℃、ラーウィック4 ℃。スコットランド北部は実測（インヴァネス約9 ℃・ラーウィック約7.5 ℃）より3〜4 ℃寒い。標高による低下と、FMG の基準が北で下がる分が残る。
- 人の多いバイオーム（補正あり）: 温帯雨林30〜33%、川辺の林21〜27%、温帯の落葉樹林15〜18%。寒い草原は29%・13%から6%・4%に、タイガは18%・22%から2%未満に減った。§6.2 の「北緯49〜54度で年平均8〜11 ℃」は満たす。「温帯の落葉樹林が主」は満たさない（温帯雨林が主）。雨の多さで決まる分で、気温の補正の範囲外。
- 人口は北極−6 ℃の回避策の地図（約750万人、dyes-lead-pewter §5）とほぼ同じ。
- 全量出力: [raw/ocean-current-climate-20261205](../analytics/raw/ocean-current-climate-20261205/)（Git 管理外）。SHA-256: `world-2201.fmg` 768c04512ae47d3c7d47a6057bc2aa33c800cedf9dc6ba5e50de663e37333149、`world-2203.fmg` f80629c2ba4e2c1ac0e160fd1119ed9635be81850e746a2aba42d5fe44ea2dcf。ラスタは §4.1 と同じ（5f65c480…）。
- テスト: [oceanCurrentClimateCorrection.test.ts](../../src/generators/oceanCurrentClimateCorrection.test.ts)（設定の正規化、`auto` の判定、無効の理由、セルの経度で引くことと強さの倍率）。

### 5.6 P3 の結果（2026-12-05）

**実装**:

- `TemperatureCurve`（[earthlikeClimate.ts](../../src/utils/earthlikeClimate.ts)）に任意の `amplitudeOffsetC` を足した。`getTemperatureCurveParameters()` が振幅に足す。
  - 表の値は地球の地軸の傾きでの値なので、基準の振幅と同じく `sin(傾き) / sin(23.5°)` を掛ける（傾き0なら効かない）。
  - 下限は0.5 ℃（`MIN_OFFSET_AMPLITUDE_C`）。ただし、もとの振幅が0.5 ℃より小さいとき（赤道付近）は、もとの振幅を下限にする（補正で振幅を増やさない）。
  - `CLIMATE_MODEL_VERSION` は `earthlike-seasonal-v3` に上げた。
- `cellClimateNormals`（[cellClimateNormals.ts](../../src/generators/cellClimateNormals.ts)）: `computeOceanCurrentAmplitudeOffset()`（[oceanCurrentClimateCorrection.ts](../../src/generators/oceanCurrentClimateCorrection.ts)）でセルごとの振幅の補正を引き、月別気温の曲線に渡す。キャッシュのキーに `oceanCurrentClimateKey()`（設定と、ラスタを読めたか・表のハッシュ）を入れた。`CellClimateNormals` にも `amplitudeOffsetC` が入るので、`getDailyMeanTemperatureC(normals, …)` で日別の気温を引く所（作物など）にも同じ振幅が効く。月別の気温（`seasonalTemp`）は `cellClimateNormals` から作るので、そのまま反映される。
- 暖房（[heating.ts](../../src/extensions/economy/generators/heating.ts)）の予備の計算（`seasonalTemp` が無いとき）も、`CellClimateNormals` の `amplitudeOffsetC` を渡す。
- 変えないもの: 風（`cellWindClimate`）の季節の気圧の偏りと、降水の季節配分（`precipitationSeasonality`）は、緯度と大陸度だけの曲線のまま。どちらも曲線の形（符号・相対値）しか使わず、振幅を少し縮めても結果がほとんど変わらないため。
- P2 の不具合の修正: Node の `resolvePublicPath`（[earthRegionHeightmap.ts](../../src/generators/earthRegionHeightmap.ts)）が `climate/` を `public/climate/` に解決するようにした。ブラウザ（fetch）は元から読めていた。
- テスト: [earthlikeClimate.test.ts](../../src/utils/earthlikeClimate.test.ts)（振幅への加算・下限・赤道と傾き0）、[cellClimateNormals.test.ts](../../src/generators/cellClimateNormals.test.ts)（補正で季節の幅が縮み、年平均は変わらない。設定を変えるとキャッシュが作り直される）、[oceanCurrentClimateCorrection.test.ts](../../src/generators/oceanCurrentClimateCorrection.test.ts)（Node で実際のラスタを読める）。

**britain の地図**（§5.5 の地図をそのまま読んだ。気温の年平均 `temp` はセーブの値なので変わらない）: [inspectMapClimate.mts](../../scripts/inspectMapClimate.mts) に、地点の最寒月・最暖月・振幅の補正量を足した。「補正なし」は振幅の補正量を戻した計算値。

| 地点 | 振幅の補正 | 最寒月（種2201 / 2203） | 最暖月（種2201 / 2203） | 補正なしの最寒月・最暖月（種2201） | 実測の最寒月・最暖月（概数） |
| --- | --- | --- | --- | --- | --- |
| ロンドン | −2.8 | 4.9 / 4.6 | 17.0 / 17.4 | 2.1・19.8 | 5.5・19 |
| ダブリン | −3.7 | 5.0 / 5.0 | 15.0 / 15.0 | 1.3・18.7 | 5.5・15.5 |
| ヨーク | −3.2 | 3.2 / 3.3 | 16.7 / 16.7 | 0.0・19.9 | 4・17 |
| エディンバラ | −3.6 | 2.4 / 2.5 | 13.6 / 13.5 | −1.2・17.2 | 4・15.5 |
| インヴァネス | −4.1 | 0.1 / −0.8 | 11.8 / 10.8 | −4.0・15.9 | 4・14.5 |
| ラーウィック | −4.6 | −1.4 / −1.4 | 9.4 / 9.4 | −6.0・14.0 | 4・12 |
| カレー | −1.5 | 4.3 / 4.2 | 17.7 / 17.8 | 2.8・19.2 | 4.5・18 |

- イングランド・アイルランドは、冬・夏とも実測に近づいた（ダブリンは両方とも実測とほぼ同じ）。
- スコットランド北部は夏の幅は合うが、冬が実測より4〜5 ℃寒い。年平均が3〜4 ℃低い分（§5.5）がそのまま残る。振幅の問題ではない。
- 全量出力: [raw/ocean-current-climate-20261205](../analytics/raw/ocean-current-climate-20261205/) の `p3-climate-2201.json`・`p3-climate-2203.json`（Git 管理外）。

### 5.7 P4 の結果（2026-12-05）

**実装**（[WorldConfiguratorDialog.tsx](../../src/ui/dialogs/WorldConfiguratorDialog.tsx)）: 南極の気温の行の下に3行を足した。

- 「海流」（`oceanCurrentClimateMode`）: 自動（地球のテンプレート） / 地球の海流 / オフ。ロックのアイコン付き。
- 「海流の強さ」（`oceanCurrentClimateStrength`）: 0〜150%（5%刻み）。オフのときは操作できない。
- 状態の行: 「適用中：北大西洋海流ほか1件。陸の平均 +6.1 °C」、または無効の理由（オフ・地域テンプレートの地図でない・位置が違う・ラスタを読めない）。ツールチップに近くの海流をすべて出す。

**動作**:

- 表示する値は地図の設定（`worldContext.options.oceanCurrentClimate`）。旧セーブは `off` と読む（§5.1）。
- 変更すると地図の設定を書き換え、オプションストアの2つのキーにも入れてロックする（他の気温の入力と同じく、次の新しい地図にも引き継ぐ）。`region` は地図の設定のまま残す。
- 再計算は他の気温の設定と同じ経路（`updateWorld`、地形の段の確認中は `updateClimateDuringStagedGeneration`）。「auto-apply changes」がオフなら「Update world」を押すまで再計算しない。
- `off` から変えたときにラスタがまだ無ければ（`getLoadedOceanCurrentClimateRaster()` が `undefined`）、`loadOceanCurrentClimateRaster()` を待ってから再計算する（§5.2）。
- 状態の行は、ダイアログを開いたとき・再計算の後（`fmg:world-configurator-updated`）・設定の変更時に作り直す。緯度・経度を動かした直後は再計算が終わるまで前の状態が残る。

**状態の行の計算**（[oceanCurrentClimateCorrection.ts](../../src/generators/oceanCurrentClimateCorrection.ts)）:

- `summarizeOceanCurrentClimate()`: 状態（`getOceanCurrentClimateStatus()`）、近くの海流、陸（高さ20以上のグリッドのセル）の年平均の補正量の平均（強さ込み）。
- 近くの海流（`listOceanCurrentEffectsNearWindow()`）: 効果表の軸を0.5度刻みに分け、地図の範囲までの最短距離が `seaHalfWidthKm + inlandReachKm` 以内の効果を近い順に並べる。ラスタは効果ごとの内訳を持たないので、名前は「効きうる海流」の目安。北大西洋海流は内陸到達距離が2000 km あるため、`arabia` などの遠い地図にも末尾に入る。先頭（最も近い海流）だけを行に出し、残りは件数にしたのはこのため。
- 地域テンプレートごとの一覧（近い順）: `britain` 北大西洋海流・イルミンガー海流、`japan`・`east-asia` 黒潮・対馬海流・親潮、`mediterranean-sea` 地中海・カナリア海流・北大西洋海流、`europe-central` 北大西洋海流。

**i18n**: `dialogs.worldConfig.oceanCurrentClimate`（[en.json](../../src/i18n/locales/en.json)・[ja.json](../../src/i18n/locales/ja.json)）。海流の名前は効果表の `id` をキーにした `currents.<id>`。既存の気温の入力は英語の直書きのままで、本段階では直していない。

**ブラウザでの確認**（ヘッドレスの Chromium、britain の既定の範囲、種2201、北極−18 ℃）: 開いた直後は「Applied: North Atlantic Drift and 1 more. Land mean +6.4 °C」で、陸の年平均（`temp`、高さ20以上のグリッドのセル）は8.71 ℃。オフで1.79 ℃、自動に戻して8.71 ℃、強さ50%で5.17 ℃（状態の行は+3.2 °C）。`localStorage` には `auto`・`0.5` が入った。緯度を40度に動かすと「Not applied: … differ from the Earth region template」になり、「地球の海流」に変えるとカナリア海流ほか2件・+1.2 °C になった。ページのエラーは無し。

**テスト**: [oceanCurrentClimateCorrection.test.ts](../../src/generators/oceanCurrentClimateCorrection.test.ts) に、britain の範囲で北大西洋海流が先頭に来て黒潮が入らないこと、陸のセルだけで平均を取ること、オフのときの要約を足した。

### 5.8 P5 の結果（2026-12-05）

手順と全量出力: [raw/ocean-current-climate-20261205/p5](../analytics/raw/ocean-current-climate-20261205/p5/)（Git 管理外）。`gen.sh`（地図）・`inspect.sh`（気候の集計、[inspectMapClimate.mts](../../scripts/inspectMapClimate.mts)）・`compare-climate.py`（補正の有無の比較）・`run-econ.sh`（経済の計測）。地図は動いている開発サーバー（`--url`）で3枚ずつ並べて作った。

**見つけた不具合と修正**: `calculateTemperatures()`（[main.ts](../../src/main.ts)）の `graphWidth`・`graphHeight` は、モジュールの読み込み時にオプションの `mapWidth`・`mapHeight`（起動時のキャンバスの大きさ）から取った定数だった。地球の地域テンプレートのグラフは本当の形に合わせるので、キャンバスと大きさが違う（britain は 706×1080、japan は 1427×1080、キャンバスは 1920×1080）。このため:

- 海流の補正（P2）は、セルの経度を `lonW + x / 1920 · lonT` で引いていて、西へずれていた。britain の東端（東経3度）を西経6.2度として引き、japan はすべてのセルを約7度西で引いていた（根室の補正が0 ℃、仙台が+1 ℃）。
- 行の緯度（`rowLatitude`）も同じ定数で割る。今回の地図はグラフの高さがキャンバスと同じなのでずれないが、グラフの高さが縮む横長のテンプレートや、キャンバスの大きさを変えた後・大きさの違う地図を読み込んだ後に World Configurator で計算し直すと、海流の補正とは関係なく基準の気温の緯度がずれる。

`worldContext` の `graphWidth`・`graphHeight` を使うように直した（海流の補正は `computeOceanCurrentAnnualOffset(worldContext)` で `worldContext` から読む）。直した後、britain の補正ありとなしの陸のセルの気温の差は平均+6.2 ℃、ラスタは+6.4 ℃で、セルごとの差は最大1.9 ℃（`temp` は整数に切り捨てるため）。P4 の状態の行（§5.7）は元から `worldContext` で計算していたので、ブラウザでの確認の「+6.4 °C」はラスタの値として正しい。ずれた地図での計算は `misplaced/` に移した。

**気候の検証**（§6.2、種2201、`--scope world`、補正なし → 補正あり。気温は人口加重の年平均、地点はその地点に最も近い陸のセルの年平均 `temp`）:

| テンプレート | 人口 | 人の住むセルの気温 | 氷山が出うる海のセル（南端） | 地点 |
| --- | --- | --- | --- | --- |
| `britain` | 356万 → 774万 | 2.5 → 8.2 ℃（北緯49〜54度は3.1 → 8.6 ℃） | 3,446（北緯57度）→ 0 | ロンドン 4 → 9、ダブリン 2 → 10、エディンバラ 0 → 7、インヴァネス 0 → 7、ラーウィック 0 → 8 |
| `atlantics` | 1,032万 → 1,184万 | 14.7 → 14.0 ℃ | 786（北緯57度）→ 503（北緯51.4度） | ブレスト 4 → 8、ベルゲン −1 → 6、リスボン 10 → 13、ヌアディブ 21 → 20、ナイン 0 → −2、ニューヨーク 9 → 9 |
| `japan` | 1,147万 → 1,135万 | 9.0 → 9.3 ℃ | 0 → 0 | 東京 13 → 13、仙台 11 → 10、札幌 8 → 8、根室 8 → 4、鹿児島 14 → 15 |
| `europe-central` | 1,390万 → 1,636万 | 4.0 → 6.9 ℃ | 0 → 0（氷河の出うる陸 120 → 77） | パリ 4 → 7、ストラスブール 4 → 7、ミュンヘン 2 → 4、ベルリン 3 → 6 |
| `mediterranean-sea` | 1,425万 → 1,447万 | 9.2 → 11.6 ℃ | 0 → 0 | ローマ 8 → 12、アテネ 9 → 13、マルセイユ 5 → 8、チュニス 12 → 15、アレクサンドリア 15 → 18 |
| `europe` | 1,130万 → 1,908万 | 5.3 → 7.0 ℃ | 1,978 → 754（どちらも北緯57.2度） | ロンドン 4 → 9、ベルゲン −2 → 6、トロムソ −9 → 3、ワルシャワ 2 → 6、モスクワ 0 → 5、カザン 0 → 4 |

- 氷山・氷河は乱数で2割だけ置くので、出うるセル（湖を除く海で `ICEBERG_MAX_TEMP` 0 ℃以下、陸で `GLACIER_MAX_TEMP` 以下）を数えた。`inspectMapClimate.mts` に `ice` として足した。
- `britain`: §6.2 の「北緯49〜54度で年平均8〜11 ℃」は満たす。「温帯の落葉樹林が主」は満たさない（温帯雨林30%・川辺の林26%・温帯の落葉樹林15%）。雨の多さで決まる分で、§5.5 と同じ。スコットランド北部は実測（インヴァネス約9 ℃）より1〜2 ℃寒く、ラーウィックは実測（約7.5 ℃）とほぼ同じ。補正なしでは北緯57度まで氷山が出うる海があったが、補正ありでは無くなった。
- `japan`: 表の向きどおり、根室（親潮）が4 ℃下がり、鹿児島（黒潮）が1 ℃上がった。陸の平均はほとんど変わらない（暖流と寒流が打ち消す）。
- `atlantics`: ヨーロッパ側は暖まり、ラブラドル（ナイン）・カナリア（ヌアディブ）は冷えた。人の住むセルの平均が下がるのは、人の多い熱帯・亜熱帯の西岸が寒流で冷えるため。リスボン（13 ℃、実測17 ℃）・ニューヨーク（9 ℃、実測13 ℃）が低いのは基準の折れ線の偏り（§7-1）。
- `europe` の東端（§6.2）: モスクワ+5 ℃、カザン+4 ℃（ラスタは+4.0・+3.7 ℃、整数の切り捨てで±1 ℃）。「+4 ℃を超えるなら内陸到達を縮める」の境目で、縮めない。トロムソは3 ℃で実測（3.5 ℃）に近い（§6.1 の見込みの7〜7.5 ℃より低いのは、地点のセルの標高（高さ49）による）。
- `mediterranean-sea`: ローマ・アテネは実測（15.7・18.5 ℃）より3〜5 ℃低い。補正の量は表どおりで、残りは基準の折れ線の偏り（§7-1）。

**経済の比較基準の地図**: これまでの基準（[settlement-baseline-20261202.md](../analytics/settlement-baseline-20261202.md)・[20261201-balance.md](economy/20261201-balance.md)）の地図 `sheep-birth-20261130/maps/s{2201,2203}-k2.8-opt2` の作り方（[storage-np6-k2.8-opt2.json](../analytics/raw/sheep-birth-20261130/storage-np6-k2.8-opt2.json)）から、北極の気温（`temperatureNorthPole: -6`）だけを外し、`oceanCurrentClimateMode: "auto"` を明記した（`p5/storage-ocean-k2.8-opt2.json`）。地図は `p5/maps/econ-s2201/world-2201.fmg`・`p5/maps/econ-s2203/world-2203.fmg`。

| | np6 2201 | 新 2201 | np6 2203 | 新 2203 |
| --- | --- | --- | --- | --- |
| 地図の緯度 | 44.3〜66.5（P-1 の前） | 49〜61.7 | 44.3〜66.5 | 49〜61.7 |
| 人口 | 753万 | 774万 | 767万 | 795万 |
| 人の住むセルの気温 | 8.8 ℃ | 8.2 ℃ | 8.5 ℃ | 8.3 ℃ |
| 北緯49〜54度の気温 | 9.0 ℃ | 8.6 ℃ | 8.8 ℃ | 8.7 ℃ |
| 主なバイオーム | 温帯雨林34%・川辺の林23%・温帯の落葉樹林15% | 温帯雨林30%・川辺の林26%・温帯の落葉樹林15% | 温帯雨林33%・川辺の林21%・温帯の落葉樹林19% | 温帯雨林33%・川辺の林21%・温帯の落葉樹林18% |

np6 の地図は緯度の窓が引き伸ばされていた（§1.2）ので、地点ごとの比較はしない。

**経済の計測**（`run-econ.sh`、`compare-econ.py`）: これまでの基準と同じ計測（[settlement-baseline-20261202/probe.mts](../analytics/settlement-baseline-20261202/probe.mts)、25か月、平和、襲撃なし、`harvestVariability: 0`・羊2.8頭・`province`・`barterAndCoin` ほか同じ設定）を、新しい地図と np6 の地図で、同じコード（`d0d4d5d31` に本節の `main.ts` の修正を足したもの）で回した。M4 で2本ずつ、1本約3 GB・約1時間。

| | np6 2201 | 新 2201 | np6 2203 | 新 2203 |
| --- | --- | --- | --- | --- |
| お金の総量の変化（m0 → m25） | +0.45% | −0.95% | +2.93% | +1.71% |
| 町・市場の数（m25） | 602・25 | 629・26 | 599・25 | 623・27 |
| 農村への穀物の未払い `ruralGrainPayable`（m25） | 17.2万 | 8.7万 | 22.3万 | 6.5万 |
| 農村の品の未払い `ruralGoodsPayable`（m25） | 33.5万 | 43.5万 | 34.9万 | 40.7万 |
| 2年目に出た量: 羊 | 832万 | 796万 | 852万 | 810万 |
| 牛 | 105万 | 102万 | 108万 | 103万 |
| 羊毛 | 5,089 | 4,620 | 5,126 | 4,852 |
| ワイン | 42,187 | 68,312 | 38,841 | 58,455 |
| ビール | 200,280 | 134,104 | 178,350 | 155,971 |
| 泥炭 | 20,524 | 10,912 | 57,790 | 1,022 |
| 木炭 | 7,702 | 3,183 | 3,950 | 1,976 |
| ワインの在庫（m25） | 8,478 | 22,970 | 7,741 | 16,371 |

（2年目＝m14〜m25 の商品収支台帳の `sources`。主食の穀物は台帳の外なので載らない）

- 地図の形（緯度の窓、P-1）と気温の両方が変わっているので、差を気温だけのせいにはできない。大きな差は、ワイン（+5〜6割、南部が暖かく冬が穏やか）、泥炭・木炭（−5割〜−98%、冬の燃料）、ビール（−1〜3割）、穀物の未払い（半分以下）。羊・牛・羊毛は4〜9%減った。
- 羊・羊毛が減った理由は確かめていない。考えられるのは牧草の伸び（気温で決まる）。牧草の基準（[sheep-target-setting.md](sheep-target-setting.md) §18 の `PASTURE_FULL_GROWTH_DEGREE_MONTHS` 90）は np6 の地図で決めた。新しい地図の人の住むセルの気温（8.2〜8.3 ℃）は np6（8.5〜8.8 ℃）より少し低い。
- 決定性（同じ地図を2回回して同じハッシュになるか）は今回は確かめていない（[settlement-baseline-20261202.md](../analytics/settlement-baseline-20261202.md) で確かめた計測の仕組みをそのまま使った）。

**新しい比較基準**: 経済の計測の地図は、今後 `p5/maps/econ-s2201/world-2201.fmg`・`p5/maps/econ-s2203/world-2203.fmg` を使う。基準の値は `p5/econ/ocean-2201.json`・`ocean-2203.json`。np6 の地図での値（`np6-*.json`）は、前の計測と比べるときの橋渡しに使う。（2026-12-05 追記: 海流の風の向きの読み違いを直した。基準の地図はアーカイブ形式で海流をセーブから読むので、この基準の値はそのまま使える。[ocean-current-gyre-climate.md §2.7・§5.4](ocean-current-gyre-climate.md)）

SHA-256:

| ファイル | SHA-256 |
| --- | --- |
| `storage-ocean-k2.8-opt2.json` | 74d91ca8c0e17e79f20348f6565a88af8645e34627a4080736c7d38f8cc39136 |
| `maps/econ-s2201/world-2201.fmg` | f22535aac9061c3157cfd53c8bdfa59fa43c67fdf9e37564214b1c1e919ef126 |
| `maps/econ-s2203/world-2203.fmg` | ac690e06d2f668c08174849420bf86ee55a2a61ae91911c555b2f1de789f8cd4 |
| `econ/ocean-2201.json` | 22b9a178a2d8a3f85d57f20029adf4518678516bdfa095c074465266346d6c31 |
| `econ/ocean-2203.json` | 78d67a15eacca10ea4262c4ab657e251671a5d8bd275869d6e70c2fabc223653 |
| `econ/np6-2201.json` | f2b46ae4f0eca13d772b9cae92f9ffad70ef76872217773b992a658684d91ff0 |
| `econ/np6-2203.json` | b5a79fdcd9f7eb55470e6159fe8fbafc32ff7a9406a06855297230a883611a0e |

## 6. 検証

### 6.1 都市の年平均（概数）

「実測」は 1991〜2020 年平年値の概数、「帯状平均」はその緯度の全球の平均の概数。「FMG 今」は既定の基準（赤道27・北極−18・南極−18 ℃）で標高を除いた値。

| 都市 | 緯度 | 実測 | 帯状平均 | 表で狙う偏差 | FMG 今 | FMG 今との差 |
| --- | --- | --- | --- | --- | --- | --- |
| ブレスト | 48.4 | 11.6 | 7.1 | +4.5 | 5.9 | +5.7 |
| ロンドン | 51.5 | 11.3 | 4.8 | +6.5 | 4.2 | +7.1 |
| ダブリン | 53.4 | 9.8 | 3.5 | +6.3 | 3.1 | +6.7 |
| ベルゲン | 60.4 | 7.7 | −1.5 | +9.2 | −1.0 | +8.7 |
| トロムソ | 69.7 | 3.5 | −10.4 | +13.9 | −6.3 | +9.8 |
| ワルシャワ | 52.2 | 8.5 | 4.3 | +4.2 | 3.8 | +4.7 |
| モスクワ | 55.8 | 5.8 | 1.8 | +4.0 | 1.7 | +4.1 |
| サンフランシスコ | 37.8 | 14.6 | 15.4 | −0.8 | 12.1 | +2.5 |
| リマ | −12.0 | 19.2 | 25.0 | −5.8 | 25.2 | −6.0 |
| ウォルビスベイ | −23.0 | 17.6 | 21.6 | −4.0 | 22.2 | −4.6 |
| ヌアディブ | 21.0 | 21.5 | 24.7 | −3.2 | 21.7 | −0.2 |
| ナイン（ラブラドル） | 56.5 | −2.7 | 1.3 | −4.0 | 1.3 | −4.0 |
| 根室 | 43.3 | 6.6 | 11.3 | −4.7 | 8.9 | −2.3 |
| 鹿児島 | 31.6 | 18.8 | 19.4 | −0.6 | 15.6 | +3.2 |
| ローマ | 41.9 | 15.7 | 12.3 | +3.4 | 9.7 | +6.0 |
| アテネ | 38.0 | 18.5 | 15.2 | +3.3 | 11.9 | +6.6 |
| ダーバン | −29.9 | 21.0 | 18.6 | +2.4 | 18.1 | +2.9 |

読み方:

- 北緯45〜60度では FMG の基準が帯状平均とほぼ一致するので、表の偏差を足せば実測に近づく（britain・ノルウェー・ポーランド）。
- 北緯20〜45度では FMG の基準が帯状平均より3〜4 ℃低い（サンフランシスコ・鹿児島・ヌアディブ）。海流の補正だけでは実測に届かない。これは海流ではなく基準の折れ線の問題（§7）。
- 北緯65度より北では逆に FMG の基準が3〜6 ℃高い。トロムソは補正後に約7〜7.5 ℃となり、実測（3.5 ℃）より約4 ℃暖かくなる。

### 6.2 テスト

- `oceanCurrentClimate.test.ts`: 表の形（頂点が2つ以上、経緯度の範囲、値の列の数が1か頂点の数、確度・出典がある）。焼いたラスタのヘッダのハッシュが表のハッシュと一致すること。
- `oceanCurrentClimateCorrection.test.ts`: 小さな合成ラスタでセルの経度で引くこと、`isOceanCurrentClimateAnchored`（テンプレートの範囲で真、緯度を動かす・Province の範囲・テンプレートが無いときに偽）、無効の理由、`strength` の倍率。
- 焼いたラスタの検査（スクリプトの最後に出す）: §6.1 の都市で「ラスタの値 − 表で狙う偏差」が ±1.5 ℃以内。
- 実際の地図: `britain`・`atlantics`・`japan`・`europe-central`・`mediterranean-sea` を同じ種で補正の有無で作り、人の住むセルの年平均・バイオームの割合・海氷の範囲を比べる。britain は北極−18 ℃のまま、北緯49〜54度で年平均8〜11 ℃・温帯の落葉樹林が主になることを確かめる（P-1 後の補正なしの値は §1.3）。集計は [inspectMapClimate.mts](../../scripts/inspectMapClimate.mts) を使う。
- `europe` の東端（東経40〜47.5度、ウラルの手前）: north-atlantic-drift の内陸到達2500 km がどれだけ届くか（+4 ℃を超えるなら内陸到達を縮める）。§3.2 の「入れないもの」にある「シベリアの寒さ」と食い違わないかを見る。

## 7. 範囲外・別の計画にするもの

1. **FMG の基準の折れ線の偏り**（§9 の決定3で別の計画にする。本計画の後に続けて行う）: 北緯20〜45度で3〜4 ℃低く、65度より北で高い（§6.1）。`mediterranean-sea`・`ancient-rome`・`arabia`・`caribbean` に効く。地球の地域テンプレートでは、帯状平均の表（10度刻み）を基準にし、ユーザーの赤道・北極・南極の設定でその表を伸び縮みさせる案がある。海流の補正とは独立して直せる。
2. ~~**地中海の暖かさ**~~: §9 の決定4で本計画に入れた（§3.3）。
3. **寒流による乾燥・霧**（アタカマ・ナミブ・バハ）: 降水の補正。気温と同じラスタの仕組みに降水の倍率を足す形で後から入れられる。
4. **大陸東岸の冬の寒さ・シベリアの寒さ**: 大陸の寒気の効果で、海流ではない。
5. **年ごとの変動**（エルニーニョなど）: 小氷期の全球偏差（[wind-aspect-climate-variability.md](wind-aspect-climate-variability.md) のトラックL）と同じ形で後から足せる。

## 8. 段階

| 段階 | 内容 |
| --- | --- |
| P-1（済） | 地域テンプレートの緯度の引き伸ばしを直す（§1.2）。britain の気温を取り直した（§1.3） |
| P0（済） | 効果表 `oceanCurrentClimate.ts`（海流16件と内海1件）とテスト。値の列の数の不一致はモジュールの読み込み時に例外にする（`axis()`）。表のハッシュ `oceanCurrentClimateTableHash()` は同期の SHA-256（`sha256Bytes`）で、実行時（P2）にも使える |
| P1（済） | `bakeOceanCurrentClimate.mts` とラスタ。都市の検査（17/17、§4.1） |
| P2（済） | 実行時の補正（設定・`auto` の判定・`calculateTemperatures` への組み込み・ラスタの読み込み（生成・ロード・Node）・セーブとロード）。britain で年平均が約2.5 ℃から約9 ℃になった（§5.5）。設定の変更時の読み込みは P4 の UI と一緒に行う |
| P3（済） | 季節振幅（`cellClimateNormals`・モデル版の更新、§5.6）。Node のロードでラスタが読めなかった P2 の不具合も直した |
| P4（済） | World Configurator の UI・i18n（§5.7）。設定の変更時のラスタの読み込みもここで行う |
| P5（済） | 実地図での検証（§5.8）。`calculateTemperatures` がキャンバスの大きさで経度・緯度を出していた不具合を直した。britain の回避策（北極−6 ℃）を外した経済の計測の地図を作り、基準を同じコードで取り直した |
| P6（任意） | 架空の地図向け: FMG の海流の `waterTemp` と基準の差を陸へ広げる方式（§2 の D）。海流が西岸境界流を作るようになってから。今の海流にはβ効果が無く西岸強化が起きないので、西岸強化（P6-0〜P6-2）と D 方式（P6-3〜P6-5）に分け、[ocean-current-gyre-climate.md](ocean-current-gyre-climate.md) で設計した |

## 9. 決めること

ユーザーの決定（2026-12-05）:

1. 既定は「自動」（`mode: "auto"`）。地球の地域テンプレートで同じ種から作った地図の気温・バイオームは今と変わる。旧セーブは `off` と読むので変わらない。
2. 季節振幅（P3）は初版に入れる。
3. 基準の折れ線の偏り（§7-1）は別の計画にし、本計画の後に続けて行う。
4. 地中海の「内海」効果は効果表に入れる（§3.3）。
5. ~~`--scope world` で britain の緯度が北緯22〜66.5度になる問題~~: 実際は北緯44.3〜66.5度で、既定の地図でも起きる緯度の引き伸ばしだった。P-1（§1.2）で直し、`--scope world` でも49〜61.7度になることを確かめた（§1.3）。

元の問い:

1. 既定を「自動」にするか（推奨は自動）。
2. 季節振幅（P3）を初版に入れるか（推奨は入れる）。
3. 基準の折れ線の偏り（§7-1）を同時に直すか（推奨は別の計画にして続けて行う）。
4. 地中海の「内海」効果を表に入れるか。
