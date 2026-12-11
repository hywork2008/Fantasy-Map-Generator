# FMG セル面積と貴族階級別の領地所有割合・史料比較

- **作成日**: 2026-12-11
- **対象コード**: [grid-generator.ts](../src/generators/grid-generator.ts), [pack-generator.ts](../src/generators/pack-generator.ts), [earthConfig.ts](../src/data/earthConfig.ts), [earthRegions.ts](../src/data/earthRegions.ts), [regime.ts](../src/extensions/nobility/holdings/regime.ts), [allocateEuropean.ts](../src/extensions/nobility/holdings/allocateEuropean.ts), [allocateGaelic.ts](../src/extensions/nobility/holdings/allocateGaelic.ts), [lordsDues.ts](../src/extensions/economy/generators/lordsDues.ts), [rightsOwnership.ts](../src/extensions/economy/generators/rightsOwnership.ts)
- **関連文書**: [medieval-european-nobility-holdings.md](plan/medieval-european-nobility-holdings.md), [lords-domain.md](plan/lords-domain.md), [lords-share.md](plan/lords-share.md), [lords-share-20261124.md](analytics/lords-share-20261124.md)

## 要点（サマリー）

1. **セル面積の平均値・中央値**:
   標準ランダム地図（`mapSize = 12.9`、`points = 4`＝10,000 セル、16:9〜16:10 画面）における陸セル（`height >= 20`）の面積は **平均・中央値とも約 1,420〜1,470 km²** で、平均値と中央値の差は **1% 未満** です。ただしランダム地図は横幅 5,170 km 固定のため、画面の縦横比が正方形寄り（1.1:1〜1.3:1）になると **1,816〜2,184 km²** まで拡大します。一方、実地図テンプレート（`EarthRegion`）では `Europe` が平均 **約 1,480 km²**、`Britain`（`points = 4`）が **約 108 km²**（`points = 8` で **約 55 km²**）、`Alps`（`points = 4`）が名目 **54.4 km²** と縮尺によって 30 倍近い差があります。
2. **史料上の貴族階級別所有面積と 1 セル比（%）**:
   西欧中世に爵位ごとの全国統一面積規格は存在しません（Reynolds 1994）が、史料の典型レンジを標準セル（**1,450 km²**）比で表すと、騎士封・荘園は **0.1〜1%**、男爵は **3〜20%**（イングランド大バロニーで 20〜40%）、フランス子爵領は **34〜138%**、一般伯領は **7〜345%**（大伯領で **828〜2,069%**）、辺境伯・侯爵領は **17〜2,069%**、公爵は時代・地域で **14%〜6,897%**（独中世大公領 5万〜10万 km² vs 英18世紀大貴族所領 200〜400 km²）となります。`Britain` 縮尺（**108 km²/セル**）ではこれらが約 13.4 倍になり、男爵領が約 0.5〜4 セル、伯領が約 1〜100 セルに対応します。
3. **史料・設計書と現行実装の差**:
   現行の領地台帳（`NobleHolding`）は中世 3 時代（`historicalPeriod` が `earlyMedieval` / `highMedieval` / `lateMedieval`）かつ欧州系 12 文化のみが対象です。`englishHonour` では 1 セル内の持分分割（`shares`、10,000 `basisPoints` = 100%）が実装されていますが、伯爵（`count` = Earl）と男爵（`baron`）が均等割当のため面積差が付かず、他の欧州型（`frenchTerritorial` / `germanImmediate` / `italianFeudal` / `iberianConcejo`）では男爵・子爵が生成されない（`germanImmediate` の初期中世 `duke` も境界条件の不整合で出現しない）など、初期モデルとしての簡略化が大きく残っています。

---

## 第1章 FMG のセル面積（平均値・中央値・縮尺差）

### 1.1 セル面積の計算仕様

FMG の各セル面積（km²）は以下の手順で算出されます。

1. **グリッド生成（`placePoints()` / `generateGrid()` in [grid-generator.ts](../src/generators/grid-generator.ts)）**:
   `densityCellsForPoints(points)`（[mapScope.ts](../src/utils/mapScope.ts)）によって目標セル数 `cellsDesired` を決定します。式は `points === 4 ? 10000 : points * 2500` です（`points` が 1〜13 のとき 2,500〜32,500 セル。なお UI の Transform / Submap ダイアログが参照する `cellsDensityMap`（[options.ts](../src/controllers/options.ts)：1→1,000、4→10,000、8→50,000、13→100,000）とは `points !== 4` で値が異なります）。ジッター付き正方格子（`getJitteredGrid()`）と境界点から Voronoi 図を生成します。
2. **パックグラフ化と海岸細分化（`reGraph()` in [pack-generator.ts](../src/generators/pack-generator.ts)）**:
   陸地と沿岸セルを残しつつ、海岸線セル（`grid.cells.t === 1` または `-1`）の隣接セル中点に新しい点を追加して海岸線を細分化します。そのうえで各パックセルの多角形面積（ピクセル²）を `d3.polygonArea()` で求め、`pack.cells.area[id]`（`Uint16Array`、上限 65,535）へ格納します。
3. **実面積（km²）への換算**:
   1 ピクセルあたりの距離 `distanceScale`（km/px）を 2 乗し、次のように計算します（`allocateGaelicHoldings()` / `allocateEuropeanHoldings()` の入力 `areaKm2` もこの式を使用）。
   - 計算式: `areaKm2 = pack.cells.area[id] * distanceScale * distanceScale`
   - ランダム地図（[earthConfig.ts](../src/data/earthConfig.ts) の `getEarthDistanceScale()`）:
     `distanceScale = 40,075 * (mapSize / 100) / graphWidth`
     既定 `mapSize = 12.9`（`EARTH_DEFAULT_MAP_SIZE`）のとき、キャンバス横幅は **約 5,170.0 km** に固定されます。
   - 実地図テンプレート（[earthRegions.ts](../src/data/earthRegions.ts) の `getTemplateDistanceScale()`）:
     2026-10-17 の修正により、実地図の縦横比補正（`earthRegionAspect()`）と整合させるため `cos(中央緯度)` を乗じています（例: `britain` は中央緯度 55.35°、`europe` は 52.75°）。

### 1.2 保存済み FMG 地図での実測値（平均値 vs 中央値）

プロジェクト内の保存済み `.fmg` 地図 5 枚について、`pack.cells.area[c] * distanceScale * distanceScale` を全陸セル（`height >= 20`）で集計した実測値は以下の通りです（2026-12-11 計測）。

| 地図ファイル | `graphW × graphH`（比） | `gridPoints` | `distanceScale` | 陸セル数 | 陸セル平均 (km²) | 陸セル中央値 (km²) | P25–P75 (km²) | 内陸平均 / 中央値 (km²) | 海岸平均 / 中央値 (km²) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |
| `temp/sim-1y.fmg`（Province スコープ） | 496 × 279 (1.78) | 1,508 | 4.0367 | 1,311 | **1,431.1** | **1,417.7** | 1,173.2–1,694.7 | 1,492.4 / 1,466.6 | 1,033.2 / 961.4 |
| `temp/000.savdata/Konia_2026-10-29-11-49.fmg` | 1,622 × 1,043 (1.56) | 10,000 | 3.1872 | 3,979 | **1,466.0** | **1,452.6** | 1,107.3–1,798.0 | 1,633.3 / 1,625.3 | 1,045.5 / 1,026.0 |
| `temp/000.savdata/Echiland_2026-10-16-09-39.fmg` | 1,202 × 922 (1.30) | 10,032 | 4.3009 | 4,132 | **1,815.9** | **1,812.8** | 1,405.8–2,201.2 | 1,973.8 / 1,979.3 | 1,295.1 / 1,276.3 |
| `temp/000.savdata/Venvilia_2026-11-11-17-41.fmg` | 877 × 753 (1.16) | 10,044 | 5.8947 | 3,194 | **2,050.9** | **2,050.1** | 1,598.4–2,501.8 | 2,207.3 / 2,223.9 | 1,400.1 / 1,389.9 |
| `temp/000.savdata/Laililand_2026-10-16-13-40.fmg` | 1,044 × 955 (1.09) | 10,080 | 4.9518 | 3,724 | **2,183.7** | **2,182.3** | 1,716.4–2,648.2 | 2,361.8 / 2,353.9 | 1,484.3 / 1,446.7 |

`Konia`（`p10–p90`: 833.0–2,112.9 km²、最小 223.5 km²、最大 3,057.7 km²）を含む全例から分かる特性は次の 3 点です。

- **平均値と中央値はほぼ等しい（差は 1% 未満）**: Voronoi の種点がジッター付き正方格子で生成されるため、極端な歪みが少なく平均と中央値が一致します（最大でも `sim-1y.fmg` の +0.9% 差）。
- **海岸セルは内陸セルの約 63〜69% の面積**: `reGraph()` が海岸線の隣接中点に点を足すため、海岸セル（`t === 1`）は内陸セルより約 3〜4 割小さくなります。そのため全陸セルの平均・中央値は、グリッドの名目面積（総面積 ÷ `cellsDesired`）より約 5〜15% 小さくなります。
- **画面縦横比による変動**: ランダム地図では横幅（`mapSize = 12.9` なら 5,170 km）を基準に `distanceScale` を決めるため、ウィンドウが正方形に近いほど南北長が伸び、同じ `points = 4`（10,000 セル）でも 1 セル面積が約 1,450 km² から約 2,180 km² へ増加します。

### 1.3 ポイント密度・テンプレート別のセル面積

#### ランダム地図（既定 `mapSize = 12.9`、16:9 参照キャンバス 960×540 = 5,170 × 2,908 km）

| `points` | `densityCellsForPoints()` | 名目グリッド面積 (km²) | 1 セル辺長目安 (km) | 陸セル平均・中央値目安（約 95% 換算, km²） |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 2,500 | 6,013.2 | 77.5 | ~5,710 |
| 2 | 5,000 | 3,006.6 | 54.8 | ~2,860 |
| **4（既定）** | **10,000** | **1,503.3** | **38.8** | **~1,430〜1,470** |
| 8 | 20,000 | 751.7 | 27.4 | ~715 |
| 13 | 32,500 | 462.6 | 21.5 | ~440 |

#### 実地図テンプレート（`earthRegions`, `cos(中央緯度)` 補正後・960×540 枠フィット時）

| テンプレート ID | 中央緯度 | 地図範囲 (km) | `p4` (10K) 名目 km² | `p8` (20K) 名目 km² | `p13` (32.5K) 名目 km² | 既知の陸セル実測平均（[設計書](plan/medieval-european-nobility-holdings.md#L730-L734)） |
| --- | ---: | --- | ---: | ---: | ---: | --- |
| `alps` | 46.0° | 966 × 564 | 54.4 | 27.2 | 16.8 | — |
| `europe-central` | 49.9° | 1,190 × 972 | 115.7 | 57.9 | 35.6 | — |
| `britain` | 55.4° | 918 × 1,404 | 128.8 | 64.4 | 39.6 | **`p4` = 108 km² / `p8` = 55 km²** |
| `japan` | 38.3° | 2,439 × 1,847 | 450.6 | 225.3 | 138.6 | — |
| `mediterranean-sea` | 38.0° | 3,842 × 1,813 | 696.6 | 348.3 | 214.3 | — |
| `europe` | 52.8° | 3,975 × 4,144 | 1,647.6 | 823.8 | 506.9 | **`p4` = 1,480 km²** |
| `east-asia` | 36.0° | 5,404 × 3,981 | 2,151.1 | 1,075.5 | 661.9 | — |
| `ancient-rome` | 40.5° | 5,714 × 4,204 | 2,401.8 | 1,200.9 | 739.0 | — |
| `caribbean` | 16.3° | 7,673 × 4,124 | 3,164.9 | 1,582.4 | 973.8 | — |
| `arabia` | 25.9° | 7,093 × 4,677 | 3,317.0 | 1,658.5 | 1,020.6 | — |
| `atlantics` | 30.0° | 14,654 × 8,400 | 12,309.3 | 6,154.6 | 3,787.5 | — |
| `indian-ocean` | -0.3° | 19,369 × 8,837 | 17,117.1 | 8,558.6 | 5,266.8 | — |

以降の章では、代表縮尺として次の 3 基準を用いてセル占有割合（%）を換算します。

- **基準 A（標準ランダム 16:9〜16:10 / `europe` `p4`）**: **1,450 km² / セル**
- **基準 B（`britain` / `europe-central` `p4`）**: **108 km² / セル**
- **基準 C（`britain` `p8` / `alps` `p4`）**: **55 km² / セル**

---

## 第2章 史料における貴族階級ごとの所有面積とセル比率（時代別・国別）

### 2.1 史学上の前提（爵位と面積が 1 対 1 に対応しない理由）

1. **統一的な面積規格の不在**:
   Susan Reynolds（*Fiefs and Vassals*, Oxford, 1994）が論じた通り、西欧中世に「王 ― 公 ― 伯 ― 男爵 ― 騎士」が排他的かつ均等な面積階段をなす共通制度は存在しません。12〜13 世紀の法学者が整理した封建ピラミッドは、実態よりはるかに理念的な図式です。
2. **「土地の所有面積」と「統治・裁判管轄」の分離**:
   - イングランドの Earl は州（shire）の所有者ではなく、州裁判収入の 3 分の 1（*third penny*）と複数州に散在する所領（honour）を持ちました。
   - カロリング朝〜盛期中世の辺境伯（*Markgraf* / *marquess*）は複数の伯管区を束ねる軍事職であり、本人の私領面積は伯と同等でも、軍事管轄範囲が広いのが特徴です。
   - 神聖ローマ帝国の帝国騎士（*Reichsritter*）は平均数 km² の極小領地しか持たなくとも、皇帝直属権（*Reichsunmittelbarkeit*）を持つ領邦君主級の法的地位を有しました。
3. **領主直営地と農民保有地の区別**:
   領主の勢力範囲（荘園・封土全体）のうち、領主が直接耕作・経営した直営地（*demesne*）はその一部です。1279〜80 年イングランド百戸邑調査（Midlands 6 州、Kosminsky / Campbell 2005）では、耕地の **31.8%** が領主直営地（うち領主自営は 3 分の 2 ≒ **21.2%**、残り 3 分の 1 は貸与）、**40.5%** が隷農保有地、**27.7%** が自由農保有地でした。

### 2.2 階級別・地域別 所有面積と 1 セル比（%）横断早見表

下表は、各階級・管轄の史料上の典型面積レンジと、第 1 章で定めた 3 基準（**A: 1,450 km²**、**B: 108 km²**、**C: 55 km²**）に対する割合（**100% ＝ 1 セル分**、100% 超は複数セルに相当）を示します。

| 階級・単位 | 地域・時代 | 史料上の典型面積 (km²) | 基準 A (1,450 km²) 比 | 基準 B (108 km²) 比 | 基準 C (55 km²) 比 | 備考（連続性・根拠） |
| --- | --- | --- | ---: | ---: | ---: | --- |
| 騎士封 (*knight's fee*) | 英・盛期中世 | 2〜10 (耕地 ~0.8 km² = 200 エーカー) | 0.14〜0.69% | 1.9〜9.3% | 3.6〜18.2% | 会計・軍役単位。分数化（1/2、1/4 封）も多い（Keefe 1983） |
| 荘園 (*manor*) | 英・中世盛期 | 4〜12 (耕地 400–450 エーカー + 林野) | 0.28〜0.83% | 3.7〜11.1% | 7.3〜21.8% | 1,000〜3,000 エーカー程度。複数領主に分割される例あり |
| 帝国騎士 (*Reichsritter*) | 独・近世（18 世紀末） | 1 領地平均 **約 7**（1 家平均 ~30） | 0.48%（家 ~2.1%） | 6.5%（家 ~28%） | 12.7%（家 ~55%） | 約 350〜500 家、約 1,500 領地、計 10,455 km² |
| 城代管区 (*châtellenie*) | 仏・盛期中世 | 20〜150（2〜10 教区） | 1.4〜10.3% | 18.5〜139% | 36.4〜273% | 城主によるバン領主権・裁判管轄の基礎単位 |
| イングランド男爵 (*barony / honour*) | 英・1086〜1327 | 典型 **80〜120** / 大領 300〜600 | 5.5〜8.3%（大 21〜41%） | 74〜111%（大 278〜556%） | 145〜218%（大 545〜1,091%） | Sanders 約 200〜250 件。典型 10–30 荘園（2〜3 万エーカー）が複数州へ散在 |
| フランス男爵領 (*baronnie*) | 仏・盛期〜近世（1579 王令） | 100〜500（1579 法的基準 60〜450） | 6.9〜34.5%（法 4.1〜31%） | 93〜463% | 182〜909% | 1579 年 8 月王令は 3 城代管区の統合を要件化 |
| フランス子爵領 (*vicomté*) | 仏（特に南仏）・盛期中世 | 500〜2,000（15〜50 教区） | 34.5〜138% | 463〜1,852% | 909〜3,636% | ベアルン・ナルボンヌ・カルカソンヌ等で世襲領主化 |
| イングランド子爵 (*viscount*) | 英・1440 以降（近世所領） | 8〜40（2,000〜10,000 エーカー） | 0.55〜2.8% | 7.4〜37.0% | 14.5〜72.7% | 1440 年創設の宮中序列。数値は近世小貴族・上位ジェントリの所領規模 |
| ドイツ伯領 (*Grafschaft*) | 独・盛期〜近世 | 100〜1,000（後期は数十 km² へ分解） | 6.9〜69.0% | 93〜926% | 182〜1,818% | 相続分割と飛地で細分化 |
| フランス一般伯領 (*comté*) | 仏・盛期〜近世（1579 王令） | 1,500〜5,000（1579 法的基準 180〜1,350） | 103〜345%（法 12〜93%） | 1,389〜4,630% | 2,727〜9,091% | 50〜300 教区。1579 王令は 9 城代管区相当 |
| イングランド伯 (*earl*) | 英・盛期中世 / 18 世紀 | 中世勢力圏 **2,000〜10,000** / 18c 実所有 **40〜200+** | 138〜690% / 18c 2.8〜14% | 1,852〜9,259% / 18c 37〜185% | 3,636〜18,182% / 18c 73〜364% | 中世は 7–12 名（大 honour 群）。18 世紀の大貴族実所有地は 1 万〜5 万エーカー級 |
| フランス大伯領 (*grand comté*) | 仏・盛期中世 | 12,000〜30,000 | 828〜2,069% | 11,111〜27,778% | 21,818〜54,545% | フランドル・シャンパーニュ・トゥールーズ等の領域君主 |
| 辺境伯（管区）/ 仏侯爵領 | 独中世 / 仏 1579 王令 | 独管区 5,000〜30,000 / 仏侯爵 240〜1,800 | 独 345〜2,069% / 仏 17〜124% | 独 4,630〜27,778% / 仏 222〜1,667% | 独 9,091〜54,545% / 仏 436〜3,273% | 独の辺境伯私領自体は伯並み。仏 1579 王令の侯爵領は 12 城代管区相当 |
| 公爵 (*duke / Herzog*) | 独部族大公 / 仏大公 / 独近世 / 英 18c | 独初期 50,000〜100,000+ / 仏 15,000〜40,000 / 独近世 5,000〜15,000 / 英 18c 200〜400+ | 独初期 3,448〜6,897% / 仏 1,034〜2,759% / 独近世 345〜1,034% / 英 18c 14〜28% | 独初期 46,296〜92,593% / 仏 13,889〜37,037% / 独近世 4,630〜13,889% / 英 18c 185〜370% | — | 英の初創設は 1337 年コーンウォール公。18 世紀は 5 万〜10 万エーカー超の実所有地 |

※ 面積換算には 1 エーカー = 0.00404686 km²（約 0.405 ha）、1,000 エーカー ≒ 4.05 km² を使用しています。

### 2.3 時代別・国別の変遷

#### 時代軸の変化

| 時代区分 | 制度と面積の傾向 |
| --- | --- |
| **古代**（ローマ帝国等） | 封建的な世襲爵位・封土階層は存在しない。元老院階級等の大土地所有（ラティフンディウム）と、皇帝任命の属州総督（面積数万〜数十万 km² の行政管区）が併存した。 |
| **初期中世**（5〜10 世紀） | カロリング朝の伯（*comes*）はパグス（*pagus*）を管轄する任免王吏、公（*dux*）は軍司令官・部族大公国の支配者（数万〜10 万 km²）。アングロサクソン期の *ealdorman* / *earl* も広域の王吏であり、土地所有の単位はハイド（*hide*）で評価された。 |
| **盛期中世**（11〜13 世紀） | 西欧各地で伯職の世襲領土化と城代管区（*châtellenie*）の確立が進む。イングランドでは 1086 年の Domesday Book で王・教会・約 200 家の大バロンへ土地が整理され、騎士封の軍役査定（1166 年 *Cartae Baronum* で 313 件・7,525 封）が成立。南イタリアでもノルマン王権が *Catalogus Baronum*（1150–68 年）を作成し、小規模・細分化された騎士封群を台帳化した。 |
| **後期中世**（14〜15 世紀） | **イングランド**: 1290 年 *Quia Emptores* 法で新たな下封が停止され、実務の行政官（sheriff・治安判事）と宮中序列（1337 年公爵、1385 年侯爵、1440 年子爵）が分離。**フランス**: 王領拡大の反面、王子領（アパナージュ：アンジュー、ベリー、ブルゴーニュ等）が再び数万 km² 単位で切り出された。**ドイツ**: 1356 年金印勅書等により領域支配（*Landeshoheit*）が確定し、選帝侯・大領邦から数十 km² 以下の小伯領・帝国都市・帝国騎士領までモザイク化が進行。 |
| **近世**（16〜18 世紀） | **フランス**: 1579 年ブロワ勅令と同年 8 月王令が「男爵領 = 3 城代管区」「伯領 = 9 城代管区」「侯爵領 = 12 城代管区」という法的構成要件（1582 年には年収基準も追加）を規定し、称号と領地規模を制度的に再結合。**イングランド**: 修道院解散と囲い込みを経て、17〜18 世紀に Peerage（150〜300 家）が全国耕地の 18→25%、Gentry が 45→50% を商業農場として集中保有。**ドイツ**: 18 世紀末には 300〜350 の帝国諸侯等（平均 2,000〜3,000 km²、中央値はそれよりはるかに小規模）と約 1,500 の帝国騎士領（平均約 7 km²）が並立した。 |

#### 国・地域別の構造差

- **イングランド**: 国土約 13 万 km²。約 39 州（shire、平均数千 km²）は王の行政区画であり、州の運営は任免官吏の sheriff が担いました。Earl（盛期 7〜12 名）と Baron（Sanders で約 200〜250 件）の所領（honour）は複数州（典型 2〜6 州）に散在し、単一領域で塗りつぶせるものではありませんでした。
- **フランス**: 王領は 1180 年のイル＝ド＝フランス周辺（10〜20%）から 1328 年には過半（40〜70%）へ拡大しましたが、大伯領（フランドル・シャンパーニュ・トゥールーズ等）は公領並みの数万 km² に達し、南仏の *vicomté* や城代管区が連続領域の階層を形成しました。
- **神聖ローマ帝国（ドイツ）**: 皇帝直轄地は 10% 未満で散在し、大領邦（オーストリア・バイエルン・ブランデンブルク等 2 万〜10 万 km² 超）、中小公国・伯領（100〜15,000 km²）、司教領（*Hochstift*）、帝国都市、帝国騎士（*Reichsritter*、平均約 7 km²）が混在しました。またホーエンシュタウフェン期には非自由騎士であるミニステリアーレス（*ministeriales*）が軍事的中核を担いました。
- **イタリア**: 北・中部は都市共同体（コムーネ）が周辺農村（コンタード）を管轄し、13 世紀末以降はシニョリーアが世襲化。一方、南部（シチリア王国半島側）はノルマン系の連続領地であり、*Catalogus Baronum* で記録された通り北西欧より小規模・細分化された騎士封（アプリア・カプア等で約 3,453 封）が密集しました。
- **スコットランド／ケルト・北欧・ハンガリー・イベリア**:
  - スコットランドでは初期の *mormaer*（州の世襲族長）と *thane*（王領管理官）が盛期に Earl と世襲 *thane*・男爵領へ移行しました。
  - 北欧（デンマーク・スウェーデン・ノルウェー）の貴族地は封土ではなく一族所有のアロド（*allod* / *óðal*）であり、スウェーデンの *frälse* は軍役免税身分でした。
  - ハンガリーは王の城県（*vármegye*）を王吏の *ispán* が治め、辺境では副王 *bán* が複数県を束ね、のちに大貴族（*magnate* / *baron*）の私領が拡大しました。
  - イベリア（カスティーリャ等）では貴族の連続領地に加え、都市評議会（コンセホ）が広大な農村管轄（アルフォス）を保有し、サンティアゴ等の騎士団法人が辺境領地を持ちました。

### 2.4 国家全体における階層別土地配分（マクロ比率）

個々の領地の大きさとは別に、**国土全体（または記録総価値・全耕地）の何% を各層が保有したか**の史料目安は以下の通りです。

| 対象・年次 | 王領（直轄） | 教会・修道院 | 大貴族（伯・男爵・Peerage） | 騎士・郷紳（Gentry / 小領主） | 自由農・その他 |
| --- | ---: | ---: | ---: | ---: | ---: |
| **イングランド 1086 年**（Domesday Book） | ~20% | ~25%（価値 £18,400 / £73,000） | ~50%（約 200 家） | （上層から下封された騎士封） | ~5%（残存アングロサクソン） |
| **イングランド c.1300 年**（Campbell 等） | （王・大領主・教会計で土地の半分超） | | 大領主計 1,000 未満で 50% 超 | 小領主約 2 万家（騎士約 1,100–1,500 が約 1/12）で 40% 超 | 残り（約 450 万人中の非領主層） |
| **イングランド 1690 年**（Mingay 等） | 王・教会・団体計 ~10% | | Peerage ~18% | Gentry ~45% | 自作農（Yeomen）~27% |
| **イングランド 1790 年**（Mingay 等） | 王・教会・団体計 ~10% | | Peerage ~25% | Gentry ~50% | 自作農 ~15% |
| **フランス 1180 年** | 10〜20% | 別途 10〜30% 規模 | 残り大半（大諸侯） | 城代・下級領主 | アロド（南仏等で残存） |
| **フランス 1328 年以降** | 40〜70%（アパナージュ除く） | 同上 | 諸侯・アパナージュ | 同上 | — |
| **神聖ローマ帝国（中世）** | 10% 未満（散在） | 司教領・修道院領（大） | 帝国諸侯・伯・自由都市 | 帝国騎士・ミニステリアーレス | — |

---

## 第3章 FMG における現行実装の仕様と実測値

### 3.1 適用条件と 11 体制の分類（`regimeFor()`）

領地台帳（`NobleHolding`、保存先 `simulation.extensions.nobility.holdings`）の生成は [regime.ts](../src/extensions/nobility/holdings/regime.ts) の `regimeFor()` で判定されます。

1. **時代の制限**: `historicalPeriod` が `earlyMedieval`・`highMedieval`・`lateMedieval` のいずれかのときのみ有効です。全 12 時代（[historicalPeriod.ts](../src/types/historicalPeriod.ts)）のうち、古代 2 時代（`classicalAntiquity` / `lateAntiquity`）および近世以降 7 時代（`ageOfExploration`〜`rocketryEra`）は `null` を返し、領地台帳は一切作られません。
2. **国家形態の除外**: `form === "Anarchy"`、および `formName` が非欧州君主語彙（`Khanate` / `Khaganate` / `Horde` / `Ulus` / `Beylik` / `Shogunate` / `Emirate` / `Caliphate` / `Satrapy` / `Tsardom` / `Despotate`）の国家は除外されます。
3. **文化 `cultureBase` による 11 体制への振り分け**:
   - `0` German → `germanImmediate`
   - `1` English → `englishHonour`
   - `2` French, `8` Roman → `frenchTerritorial`
   - `3` Italian → 共和系なら `italianCommunal`、君主制なら `italianFeudal`
   - `4` Castilian, `13` Portuguese, `20` Basque → `iberianConcejo`
   - `6` Nordic, `9` Finnic → `nordicOfficer`
   - `15` Hungarian → `hungarianCounty`
   - `22` Celtic → `gaelicProvincial`
   - 上記で `form === "Theocracy"` の場合は `episcopal`、欧州系の他文化で共和制（`Republic` / `Free City` / `City-state`）の場合は `urbanCommunal` に上書きされます。
4. **対象外国家のフォールバック**:
   `regimeFor()` が `null` の国家では、[lordsDues.ts](../src/extensions/economy/generators/lordsDues.ts)（`fallbackRentOwner()`）および [rightsOwnership.ts](../src/extensions/economy/generators/rightsOwnership.ts) により、領主は州単位（`province:<id>`、神権国は教会、共和国・連合・無政府は州の首都町）にまとめられます。

### 3.2 現行コードの割当アルゴリズム概要

- **欧州 10 体制（`allocateEuropeanHoldings()` in [allocateEuropean.ts](../src/extensions/nobility/holdings/allocateEuropean.ts)）**:
  - `englishHonour`: 全陸セルに対して、`crown`（直轄）が **2,000 `basisPoints`（20%）**、`abbey`（教会 `abbotTemporal`）が **1,500 `basisPoints`（15%）**、世俗貴族が残り **6,500 `basisPoints`（65%）** を共有します。貴族数は `earlCount = floor(people / 300,000)`（`dignity: "count"`、表示名 `Earl`）、`baronCount = floor(people / 17,500)`（`dignity: "baron"`）で決まり、各貴族はインデックス計算 `(i * 37 + offset) % cells.length` で最大 4 セルへ登録されます。1 セル内の世俗持分 6,500 bp は、そのセルに割り当てられた伯爵・男爵の人数で均等分割されます（1 人も割り当てられなかったセルは `cellId % count` の 1 人が 65% を独占）。さらに各 Province に土地を持たない `sheriff` が 1 人ずつ置かれます。
  - 他の連続領地型（`frenchTerritorial` / `germanImmediate` / `italianFeudal` / `iberianConcejo` / `episcopal` 等）:
    1. 首都セルから人口比率 `crownRatio`（`germanImmediate`: 5%、`frenchTerritorial`: 初期・盛期 15% / 後期 50%、`nordicOfficer`・`hungarianCounty`: 10%、その他: 20%）まで連続成長させて `crown` とします。
    2. `episcopal` 以外の体制では、残りの都市人口最大セルから人口 **15%** 分を連続成長させて `abbey`（`abbotTemporal`）とします。
    3. 残余セルを人口目標 `targetPeople`（通常 100,000、`germanImmediate` は初期 500,000 / 盛期 100,000 / 後期 35,000、共同体 75,000、官吏型 150,000）と面積上限 `maxArea`（`frenchTerritorial`・`germanImmediate`: 15,000 km²、`italianFeudal`: 8,000 km²、共同体・`iberianConcejo`: 6,000 km²、官吏型: 3,000 km²）で連続分割します。
    4. 付与される `dignity` は原則 `count`（脅威州を含む場合は `office: "borderCommand"`＝表示 `Margrave`）。例外は `commune`（`null`）、`order`（`null`）、官吏型 `odal`（`null`）、`episcopal`（`banneret`）、および `germanImmediate` 初期中世で面積 15,000 km² 以上のときのみ `duke` です。
- **ケルト・スコットランド型（`allocateGaelicHoldings()` in [allocateGaelic.ts](../src/extensions/nobility/holdings/allocateGaelic.ts)）**:
  - 初期・盛期・後期の 3 時代を持ちます。王領は初期 0%（首都セルのみ）・盛期 10%・後期 15%、教会は盛期以降に非高地の 15%、高地セルは盛期以降に保留、`mormaer`（初期）/ `count`（盛期以降、`Earl` 表示）は人口 60,000 人あたり 1（最大州数、各州の面積・セル数の 20% または 25% を連続保有）、`thane` は人口 `12,000` / `24,000` / `60,000` 人あたり 1（目標 800 km²・上限 1,500 km²）、`baron` は盛期以降に非高地自由人口 20,000 人あたり 1（400〜4,000 km²）、残余は `kindred`（`kinLand`）、盛期以降の州には土地なし `sheriff` が配置されます。

### 3.3 現行コードによるベンチマーク実測値（モデル国家での所有面積とセル比）

`allocateEuropeanHoldings()` および `allocateGaelicHoldings()` を 2 つの典型スケール（**ケース A**: 標準ランダム地図相当 500 セル × 1,450 km² = 725,000 km²・160 万人・2.2 人/km²・20 州、**ケース B**: `britain` `p4` イングランド規模相当 1,200 セル × 108 km² = 129,600 km²・300 万人・23.1 人/km²・48 州）へ直接入力して実行した実測結果は以下の通りです。

#### ケース A: 標準ランダム地図規模（1 セル = 1,450 km²、725,000 km²、人口 160 万人、20 州）

| 体制 | 時代 | 役職・爵位（`holderKind:dignity:office`） | 席数 | 平均面積 (km²) | 中央値面積 (km²) | 1 セル比（平均 / 中央値） | 1 セル内最大持分 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `englishHonour` | 盛期 | 王領 (`crown`) | 1 | 145,000 | 145,000 | 10,000% (100 セル相当) | 20% |
| `englishHonour` | 盛期 | 教会 (`abbey`) | 1 | 108,750 | 108,750 | 7,500% (75 セル相当) | 15% |
| `englishHonour` | 盛期 | **伯爵 (`count` = Earl)** | 5 | **5,357** | **5,734** | **369.4% / 395.4%** | 65% |
| `englishHonour` | 盛期 | **男爵 (`baron`)** | 91 | **4,884** | **4,869** | **336.8% / 335.8%** | 65% |
| `englishHonour` | 盛期 | 州官吏 (`sheriff`) | 20 | 0 | 0 | 0% | 0% |
| `frenchTerritorial` | 初期/盛期 | 伯爵 (`count`) | 45 | 9,473 | 14,500 | 653.3% / 1,000% | 100% |
| `frenchTerritorial` | 初期/盛期 | 辺境伯 (`count:borderCommand`) | 9 | 9,022 | 14,500 | 622.2% / 1,000% | 100% |
| `frenchTerritorial` | 後期 | 王領 (`crown`, 50%) / 伯爵 (`count`) | 1 / 18 | 362,500 / 8,781 | 362,500 / 14,500 | 25,000% / 605.6% | 100% |
| `germanImmediate` | 初期/盛期/後期 | **公爵 (`duke`)** | **0** | — | — | **0%（条件境界で不発）** | — |
| `germanImmediate` | 初期/盛期/後期 | 伯爵 (`count`) / 辺境伯 | 51 / 9 | 9,610 / 9,989 | 14,500 / 14,500 | 662.7% / 1,000% | 100% |
| `italianFeudal` | 盛期 | 伯爵 (`count`) / 辺境伯 | 64 / 11 | 6,389 / 5,668 | 7,250 / 7,250 | 440.6% / 500% | 100% |
| `iberianConcejo` | 盛期 | 都市 (`commune`) / 伯爵 / 騎士団 | 29 / 71 / 12 | 5,800 / 3,758 / 3,021 | 5,800 / 5,800 / 1,450 | 400% / 259% / 208% | 100% |
| `nordicOfficer` | 盛期 | アロド (`odal`) / `sysselman` | 190 / 20 | 2,862 / 0 | 2,900 / 0 | 197.4% / 0% | 100% / 0% |
| `gaelicProvincial` | 初期 | `mormaer` / `thane` / `kindred` | 20 / 79 / 80 | 7,250 / 1,450 / 5,800 | 7,250 / 1,450 / 5,800 | 500% / 100% / 400% | 100% |
| `gaelicProvincial` | 盛期 | Earl (`count`) / `thane` / **男爵 (`baron`)** | 20 / 20 / 28 | 8,483 / 1,450 / **2,848** | 8,700 / 1,450 / **2,900** | 585% / 100% / **196.4%** | 100% |
| `gaelicProvincial` | 後期 | Earl (`count`) / `thane` / **男爵 (`baron`)** | 20 / 16 / 25 | 8,265 / 1,450 / **2,842** | 8,700 / 1,450 / **2,900** | 570% / 100% / **196.0%** | 100% |

#### ケース B: `britain` `p4` イングランド規模（1 セル = 108 km²、129,600 km²、人口 300 万人、48 州）

| 体制 | 時代 | 役職・爵位 | 席数 | 平均面積 (km²) | 中央値面積 (km²) | 1 セル比（平均 / 中央値） | 1 セル内最大持分 |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `englishHonour` | 盛期 | 王領 (`crown`) / 教会 (`abbey`) | 1 / 1 | 25,920 / 19,440 | 25,920 / 19,440 | 24,000% / 18,000% | 20% / 15% |
| `englishHonour` | 盛期 | **伯爵 (`count` = Earl)** | 10 | **449** | **421** | **416.0% / 390.0%** | 65% |
| `englishHonour` | 盛期 | **男爵 (`baron`)** | 171 | **466** | **491** | **431.8% / 455.0%** | 65% |
| `frenchTerritorial` | 盛期 | 伯爵 (`count`) / 辺境伯 | 31 / 6 | 2,369 / 2,880 | 2,052 / 4,320 | 2,194% / 1,900% | 100% |
| `frenchTerritorial` | 後期 | 王領 (`crown`, 50%) / 伯爵 (`count`) | 1 / 9 | 64,800 / 3,456 | 64,800 / 4,320 | 60,000% / 3,200% | 100% |
| `germanImmediate` | 盛期 | 伯爵 (`count`) / 辺境伯 | 29 / 4 | 3,151 / 3,078 | 4,320 / 4,320 | 2,917% / 4,000% | 100% |
| `germanImmediate` | 後期 | 伯爵 (`count`) / 辺境伯 | 90 / 9 | 1,052 / 996 | 1,512 / 1,512 | 974.4% / 1,400% | 100% |
| `italianFeudal` | 盛期 | 伯爵 (`count`) / 辺境伯 | 24 / 5 | 2,835 / 3,240 | 4,320 / 4,320 | 2,625% / 4,000% | 100% |
| `iberianConcejo` | 盛期 | 都市 (`commune`) / 伯爵 / 騎士団 | 19 / 9 / 1 | 4,115 / 456 / 1,944 | 4,320 / 108 / 1,944 | 3,811% / 422% / 1,800% | 100% |
| `gaelicProvincial` | 盛期 | Earl (`count`) / `thane` / **男爵 (`baron`)** | 48 / 46 / 51 | 617 / 272 / **286** | 648 / 216 / **216** | 570.8% / 252.2% / **264.7%** | 100% |
| `gaelicProvincial` | 後期 | Earl (`count`) / `thane` / **男爵 (`baron`)** | 48 / 42 / 46 | 614 / 270 / **286** | 648 / 216 / **216** | 568.8% / 250.0% / **265.2%** | 100% |

### 3.4 経済システム（地代・十分の一税・場所の権利）との接続

- **地代と使用料（[lordsDues.ts](../src/extensions/economy/generators/lordsDues.ts)）**:
  農村世帯が前の精算以降に得た現金収入に対し、設定 `lordsRentIncomeShare`（既定 `0.16`）を毎月徴収し、各セルの農村人口比と `NobleHolding` の持分（`cellIds` なら 10,000 bp、`shares` なら各 `basisPoints`）に応じて配分します。王領分（`holderKind === "crown"`）と未割当分は国庫に入ります。
- **十分の一税（[lordsDues.ts](../src/extensions/economy/generators/lordsDues.ts)）**:
  設定 `harvestTithe`（既定 `"on"`）が有効なとき、穀物収穫の 10%（`HARVEST_TITHE_SHARE = 0.1`、既定 `harvestTithePayment = "kind"` の現物納）を市場ごとの教区財布（`parish:<marketId>`）へ送ります。
- **場所の権利（[rightsOwnership.ts](../src/extensions/economy/generators/rightsOwnership.ts)）**:
  鉱山・塩田・水車（使用料率 `millMultureShare`、既定 1/16 = `0.0625`）・市の通行税（`craftSaleToll`）の持ち主として、`getLandLordHolding()` がそのセルで王領以外の持分が最大の `NobleHolding` を参照します。未詳細化席の収入は `lordPurses` に蓄積し、毎月 `lordPurseMonthlySpend`（既定 `0.25`）の割合で本拠の町で消費されます。

---

## 第4章 史料・設計書と現行実装の差（ギャップ分析）

### 4.1 ギャップ一覧表

| # | 項目 | 史料の実態 | 設計書（[設計書](plan/medieval-european-nobility-holdings.md)・[lords-domain.md](plan/lords-domain.md)） | 現行実装（`src/extensions/nobility/holdings/` 他） | 影響と原因 |
| --- | --- | --- | --- | --- | --- |
| 1 | **時代範囲** | 古代・近世にも大土地所有・爵位制度（1579 仏王令、英 Peerage 等）がある | 初回対象を中世 3 時代と明記 | `earlyMedieval` / `highMedieval` / `lateMedieval` のみ対象 | 第 1 章で確認した実保存地図 5 枚（すべて `ageOfExploration`）では `ledgerCount = 0` で州単位フォールバックになる |
| 2 | **地域・文化範囲** | 非欧州圏にも独自の封土・荘園・領地制がある | 欧州以外は別設計（対象外） | 欧州系 `cultureBase` 12 種のみ | アジア・イスラム・ファンタジー文化では領地台帳が空 |
| 3 | **爵位階層の欠落** | 仏・独・英・南伊ともに公・辺境伯・伯・子爵・男爵・城代・騎士の多層構造 | 体制ごとに多層席（城代・男爵・子爵・公・都市参事会等）を定義 | `viscount` / `landgrave` / `jarl` / `magnate` / `knight` は一切生成されず、仏独伊西型で `baron` も生成されない | 欧州大陸型はほぼ `count` と `Margrave` の 2 種類だけに潰れている |
| 4 | **ドイツ型初期中世 `duke` の不発** | 部族大公国は 5 万〜10 万 km² 超 | 初期中世は 15,000 km² 以上の大 Holding で `duke` を生成 | `grow()` 内の `area + c.areaKm2 > 15000` 制限と、生成時の `>= 15000` 判定が衝突 | 1 セルがちょうど 15,000 km² 以上でない限り `duke` が **0 人** になる（ケース A・B とも 0 人） |
| 5 | **イングランド型 Earl/Baron の均等割当** | Earl は少数（7–12）で 40–100+ 封、Baron（~200）は 10–30 封と規模が大きく異なる | 大きい honour（封 40–80）と小さい honour（封 10–20）に傾斜配分 | Earl も Baron も同じく最大 4 セルへ登録され、セル内 6,500 bp を人数で均等割り | ケース B で Earl 平均 **449 km²** に対し Baron 平均 **466 km²** と**逆転**。時期差（*Quia Emptores* 等）も無し |
| 6 | **標準地図の人口密度 1/10 と面積上限の衝突** | 西欧の農村人口密度は 20〜40 人/km² | 席数は人口から、塊の形は km² から導くと整理（R2） | 標準地図は 2 人/km² 前後のため、人口割当（`englishHonour`）で男爵 1 人あたり面積が過大化（ケース A で **4,884 km²** = 史料の約 40–50 倍） | 逆に `germanImmediate` は `maxArea = 15,000 km²` が先に効くため、標準セル規模では初期・盛期・後期の分割差が完全に消滅 |
| 7 | **下位地主層（騎士・郷紳）の不在** | 1300 年イングランドは小領主（騎士・郷紳等）約 2 万家が土地の 40% 超を保有（全地主の約 95%） | [lords-share.md](plan/lords-share.md) §2.4 で人口あたり見積席を追加予定 | 土地台帳には大領主層のみ（`knightFees` は会計値で独立 Holding ではない）。`lords-share-20261124.md` §6 の地図 2103 では貴族席約 340（史料大領主の約 15%） | 所得・消費シミュレーション上で富裕層家計の厚みと層構成が史料より大幅に薄い |
| 8 | **直営地と貸地の未分離** | 領主耕地の約 31.8% が直営地（自営約 21%）で、領主収入の約 30% を生む | [lords-domain.md](plan/lords-domain.md) §3・段階 4 でセル耕地を直営地と貸地に分ける計画 | 未実装（`lordsDues.ts` による農村所得 16% の地代・使用料徴収のみ） | 領主収入のうち「直営地利益約 30%」の経路がまだ動いていない |
| 9 | **体制固有ルールの未実装部分** | 仏アパナージュ・アロド、独帝国都市・ミニステリアーレス、北欧大土地所有者・ヤール、伊シニョリーア | [設計書](plan/medieval-european-nobility-holdings.md) に各体制の詳細手続きを記載 | `allocateEuropean.ts` は初期プロトタイプとして単一ループで簡易実装 | 仏後期のアパナージュ・南仏アロド 30%・独の帝国都市分離・北欧ヤール・伊シニョリーア・ハンガリーのバーン等が未実装 |
| 10 | **セル解像度と単一セル専有の限界** | 男爵領（50–300 km²）や騎士封（2–10 km²）は標準セル（1,450 km²）よりはるかに小さい | 地域図（<50 km²）では 1 セル＝城代/旗手騎士、標準図では複数城代の束とみなす | `englishHonour` 以外は `cellIds` による 100% 専有のみ（1 セル最小単位が 1,450 km²） | 標準ランダム地図・`europe` 地図では連続領域として男爵領・城代管区を表現すると必ず 1 セル（史料の 5〜30 倍）以上に膨らむ |

### 4.2 特に数値影響が大きい実装バグ・仕様ギャップの詳細

1. **ドイツ型 `germanImmediate` の `duke` 条件不整合（[allocateEuropean.ts](../src/extensions/nobility/holdings/allocateEuropean.ts#L55) / [L187-L190](../src/extensions/nobility/holdings/allocateEuropean.ts#L187-L190)）**:
   `grow(seed.id, target, 15000)` はループ内で `area + c.areaKm2 > maxArea`（つまり `15,000` を超える追加を拒否）としているため、通常セル（100〜2,000 km²）では成長結果が必ず `15,000 km²` 未満で止まります。しかし直後の `dignity` 判定が `list.reduce(...) >= 15000` となっているため、開始 1 セル自体が `15,000 km²` 以上でない限り、初期中世の `duke` は絶対に付与されません。またケース A（1,450 km²/セル、3,200 人/セル）では 10 セル強（人口約 3.2 万人）で面積上限 `15,000 km²` に突き当たるため、初期の `target = 500,000`・盛期の `100,000`・後期の `35,000` の差が一切出ず、3 時代とも全く同じ分割結果（`count` 51 + `Margrave` 9）になります。
2. **イングランド型 `englishHonour` の伯爵・男爵の均等持分（[allocateEuropean.ts](../src/extensions/nobility/holdings/allocateEuropean.ts#L93-L120)）**:
   `earlCount = floor(people / 300,000)`、`baronCount = floor(people / 17,500)` で人数比は約 17:1（史料と整合）になる一方、各人に配るセル数がいずれも一律 `min(4, cells.length)` 個で、セル内の世俗持分 `6,500 bp` を人数で等分するため、**伯爵 1 人と男爵 1 人の平均所有面積がほぼ同じ**（ケース A: 5,357 km² vs 4,884 km²、ケース B: 449 km² vs 466 km²）になってしまいます。またインデックス `i * 37 + offset` が固定歩幅のため、セル数によっては `count` 人全員が均等に散らず、一部の未割当セルが `cellId % count` で少数の貴族（インデックスの小さい Earl）に偏る現象も起きます。
3. **非中世時代（特に `ageOfExploration`）の空白**:
   FMG のデフォルトや既存セーブで多用される `ageOfExploration`（大航海時代）では `regimeFor()` が `null` を返すため、欧州風文化であっても領地台帳は生成されません。近世（フランス 1579 年型・イングランド Peerage/Gentry 型・ドイツ近世領邦型）の土地所有と連動させたい場合は、中世 3 時代限定ゲート（`MEDIEVAL_PERIODS`）の拡張または近世用体制モデルの追加が必要です。

---

## 第5章 縮尺別の表現指針と改善の着眼点

地図のセル面積（基準 A / B / C）によって「1 セルをどの階級に対応させるのが無理がないか」が大きく変わります。

| 地図縮尺（1 セル面積） | セル専有（`cellIds`）で自然に表せる階級 | セル内持分（`shares` / `basisPoints`）で表すべき階級 | 台帳上の件数・数値（`knightFees` 等）に留める単位 |
| --- | --- | --- | --- |
| **基準 A: 標準ランダム / `europe` `p4`（~1,450 km²）** | 公（10〜40 セル）、大伯（8〜20 セル）、一般伯・辺境伯（1〜4 セル）、仏子爵（1 セル前後） | 仏男爵（約 5〜30%）、英大バロン（約 20〜40%）、英標準バロン（約 5〜10%）、仏城代管区（約 2〜10%） | 騎士封・荘園・ドイツ帝国騎士（1% 未満） |
| **基準 B: `britain` / `europe-central` `p4`（~108 km²）** | 公・大伯（数十〜数百セル）、伯・辺境伯（10〜100 セル）、仏子爵（5〜18 セル）、仏・英男爵（約 0.7〜4 セル）、城代管区（約 0.2〜1.4 セル） | 荘園・騎士封の上位集合、独伯領の細分化持分、英 honour の散在持分（複数セルへの分散） | 単一荘園・単一騎士封・帝国騎士の分筆（2〜10% 相当） |
| **基準 C: `britain` `p8` / `alps` `p4`（~55 km²）** | 城代管区（0.4〜3 セル）、男爵（1〜10 セル）、旗手騎士・小領邦 | 荘園（7〜22%）、騎士封（4〜18%）、帝国騎士領（約 13%） | 分数騎士封・個別農民保有地 |

### 改善する場合の優先候補

1. **ドイツ型初期中世の `duke` 判定修正**: `grow()` の上限を `maxArea` より少し緩めるか、`duke` 用に独立した目標面積（例: `30,000 km²`）を渡すことで初期中世の大公国が出現するようにする。
2. **イングランド型の伯爵・男爵の重み付け差別化**: Earl の登録セル数や `shares` 配分重みを Baron の 4〜8 倍程度に設定し、史料・設計書の「大きい honour（封 40–80）と小さい honour（封 10–20）」を反映する。
3. **大陸型（仏・独・南伊）の下位領主と近世・都市モデルの拡充**: `count` の下に `viscount` / `baron` / `castellan` を（セル面積が 1,000 km² 以上の場合は `shares` 持分として、200 km² 未満の場合は小連続ブロックとして）配置できるようにし、ドイツ後期の帝国都市・フランス後期のアパナージュ等の設計書仕様を実装する。
4. **直営地と騎士・郷紳層の接続**: [lords-domain.md](plan/lords-domain.md) 段階 4（直営地耕作）と [lords-share.md](plan/lords-share.md) §2.4（人口比例の騎士・郷紳・教区席）を台帳と統合し、土地面積と所得配分の両面で史料水準に近づける。

---

## 第6章 参照資料・関連ファイル

### 史料・先行研究（プロジェクト内設計書でも参照されているもの）

- Susan Reynolds, *Fiefs and Vassals: The Medieval Evidence Reinterpreted* (Oxford, 1994)
- I. J. Sanders, *English Baronies: A Study of Their Origin and Descent, 1086–1327* (Oxford, 1960)
- Thomas K. Keefe, *Feudal Assessments and the Political Community under Henry II and His Sons* (1983) — *Cartae Baronum*（1166 年）の集計
- Domesday Book（1086 年）および *Catalogus Baronum*（1150–68 年）
- B. M. S. Campbell, "The agrarian problem in the early fourteenth century", *Past & Present* 188 (2005) / *The Great Transition* (2016)
- E. A. Kosminsky, *Studies in the Agrarian History of England in the Thirteenth Century*（1279–80 年百戸邑調査）
- Georges Duby, *La société aux XIe et XIIe siècles dans la région mâconnaise* (1953)
- G. E. Mingay / J. P. Cooper / F. M. L. Thompson による 17〜18 世紀イングランド土地所有推計
- フランス 1579 年ブロワ勅令・1579 年 8 月 17 日王令（男爵領・伯領・侯爵領の城代管区要件）および 1582 年 3 月勅令
- 神聖ローマ帝国 18 世紀末の帝国騎士（*Reichsritterschaft*）補償査定集計（約 350〜500 家・約 1,500 領地・10,455 km²）

### プロジェクト内ファイル

- 設計書: [medieval-european-nobility-holdings.md](plan/medieval-european-nobility-holdings.md), [lords-domain.md](plan/lords-domain.md), [lords-share.md](plan/lords-share.md)
- 解析記録: [lords-share-20261124.md](analytics/lords-share-20261124.md)
- 面積・縮尺実装: [grid-generator.ts](../src/generators/grid-generator.ts), [pack-generator.ts](../src/generators/pack-generator.ts), [earthConfig.ts](../src/data/earthConfig.ts), [earthRegions.ts](../src/data/earthRegions.ts), [mapScope.ts](../src/utils/mapScope.ts)
- 貴族領地・経済接続実装: [regime.ts](../src/extensions/nobility/holdings/regime.ts), [allocateEuropean.ts](../src/extensions/nobility/holdings/allocateEuropean.ts), [allocateGaelic.ts](../src/extensions/nobility/holdings/allocateGaelic.ts), [types.ts](../src/extensions/nobility/holdings/types.ts), [lordsDues.ts](../src/extensions/economy/generators/lordsDues.ts), [rightsOwnership.ts](../src/extensions/economy/generators/rightsOwnership.ts)
