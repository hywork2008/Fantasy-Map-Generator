# CE meshless 日本（戦国〜近世初頭）の Plot pattern と、文化圏ごとの選択

作成: 2027-01-01
状態: §8 の判断は全て推す案で確定（2027-01-01、ユーザーの決定）。同日、J1・J2（§9）と J3（§10）、J4（§11）、J5（§12）、J6（§13）、J7（§14）を実装した。J0 は `jp-strip-town` と `jp-clustered-village` の寸法が済み。計画した段階は全て終わった。
対象: メッシュなし CE の区画の作り方（Plot pattern、`plotFabric`）。メッシュあり CE・砦・修道院などの複合施設エンジンは対象外。
関連: [ce-burgage-plot-fabric.md](ce-burgage-plot-fabric.md)、[ce-meshless-roadside-burgage-village.md](ce-meshless-roadside-burgage-village.md)、[ce-meshless-fort-interior-facilities.md](ce-meshless-fort-interior-facilities.md) §9（日本の城）、[ce-japanese-seasonal-trees.md](ce-japanese-seasonal-trees.md)、[population-japan.md](population-japan.md)

## 1. 結論

1. **史料は足りる。ただし偏りがある。** 町は発掘の寸法があり、パターン化できる。農村は形と一部の寸法が分かるが、地域は尾張・三河・大和に寄る。山村・漁村・東北・九州は今回の調べでは根拠が無い。
2. **日本用のパターンは、第1期に4つ、第2期に最大3つ。** 遺跡ごとではなく、生成の手順が違うものだけを分ける。
3. **Plot pattern の上に「区画の文化圏」を置き、日本を選ぶと既存の選択肢を日本用に入れ替える。** 保存するのは今までどおり `plotFabric` だけで、文化圏はその値から求める。保存済みの都市は変わらない。
4. **区画だけを足しても日本の町には見えない。** 日本の民家・町家の外観と、水田がまだ無い。同じ計画の中で最小限を作る（§6）。
5. 砺波の散村は採らない。基本的に近世の成立とされ、戦国の村の代表にできない。

## 2. 史料

### 2.1 確かさの印

- **【抽出】**: 公開された論文・報告書の本文から、要約ツールで抜き出した値。原文のページとの目視の照合はしていない。**定数にする前に照合する**（段階 J0）。
- **【検索】**: 検索結果に出た本文の一部だけを読んだ。
- **【計算】**: 上の値から本書で計算した。
- **【仮定】**: 史料が無い、または見つけていない。ゲーム側の調整。

### 2.2 町

| 例 | 分かったこと | 印 |
| --- | --- | --- |
| 一乗谷 第29次調査（[報告書](https://sitereports.nabunken.go.jp/files/attach/65/65584/140821_1_%E7%89%B9%E5%88%A5%E5%8F%B2%E8%B7%A1%E4%B8%80%E4%B9%97%E8%B0%B7%E6%9C%9D%E5%80%89%E6%B0%8F%E9%81%BA%E8%B7%A1.pdf)） | 幹道の幅 約5.5 m（南端 約3.5 m）、東西の道 7.5 m、小路 約2.7 m。土塁で囲む屋敷の間口 27.5・28・30 m、広さ 500〜550坪。狭い区画は1区画1棟で、例の敷地は約20坪、建物は2間×3間、1間 = 1.9 m。裏庭に石積施設（1〜2基）。土塁の広い屋敷と、溝・石列で区切る狭い区画が、同じ幹道に面する | 【抽出】 |
| 一乗谷のほかの調査（[福井県のサイト](https://fuku-iro.jp/)、第77次、報告VI） | 町屋の職種は紺屋・数珠屋・鋳物師・檜物師・刀研ぎ師・医者。西の山際に多数の寺院跡。武家屋敷の間口は 30 m が基準。約17 m 四方の中規模の屋敷もある | 【検索】 |
| 小牧城下町（1563年〜）。[近世城下町の形成過程](https://sitereports.nabunken.go.jp/ja/article/119525/pdf_page) p.41–53 | 東西 約1 km × 南北 約1.3 km。道は東西5本・南北4本。上御園遺跡の長方形街区は東西 約120 m × 南北 約180 m、町屋の奥行 55〜65 m、間口 6〜7 m（別の見方で 7〜9 m）、井戸の間隔 7.1〜8.2 m。南北の道の幅 約2.4 m（小牧池田遺跡） | 【抽出】 |
| 前期清須（同 p.47–49） | 守護館の堀は内 約100 m 四方・外 約200 m 四方、幅 約8 m・深さ 約2 m。武家屋敷域の溝は概ね45 m 間隔。神明町の町屋の井戸は概ね6 m 間隔 | 【抽出】 |
| 尾張の屋敷の分類（同 p.42–45） | 奥行が間口の2倍以上の長方形の屋敷（3類）は14世紀以前に無い。長方形の街区に3類が並ぶ集落（1D類）は16世紀第3四半期に出る。1本の道に面して3類が並ぶ集落（1C類）もある | 【抽出】 |
| 京都（[下京の構](https://www.kyoto-arc.or.jp/news/leaflet/103.pdf)、[歴史的風致の計画書](https://keikan-gis.city.kyoto.lg.jp/keikan/../Filing_keikan/d31_rekiplan/108.pdf)） | 上京と下京が離れ、室町小路でつながる。町の周りを堀・土塁・柵の「構」で囲む。下京の堀は幅 6.5 m・深さ 2.0 m。道を挟む両側で1つの町（両側町）。正方形の街区の中央は空地で、秀吉が南北の小路を通して短冊形に割った | 【検索】 |
| 京都の町屋の区画（八条院町、鎌倉後半〜室町前半。[上村論文](https://www.kyoto-arc.or.jp/News/kenkyu/08kiuemura.pdf)） | 間口 5.0・7.6・11.1・11.5・11.5 m（平均 約9 m）、奥行 20〜25 m 前後、別の道に面する区画は約29 m。短冊形。柵からの推定値 | 【検索】 |
| 甲斐の宿と町（[伊藤論文](https://rekihaku.repo.nii.ac.jp/record/1405/files/kenkyuhokoku_127_02.pdf)） | 台ヶ原宿は1601年の検地で31筆、平均の間口 約4間。善光寺町は191筆、約5間半。どちらも街道や参道の両側に短冊形の地割が並び、奥行は30間を超える | 【抽出】 |
| 寺内町の堀（[貝塚](https://sitereports.nabunken.go.jp/en/article/7077/pdf_page)、[今井](https://www.city.kashihara.nara.jp/material/files/group/59/h23imaizinaichogensetsu.pdf)） | 貝塚の堀は1613年の記録で幅 約3間。今井は4町四方に堀と土手を巡らせたと、江戸前期の書物が記す | 【抽出】【検索】 |
| 富田林寺内町（永禄年間）（[紹介](https://www.gltjp.com/ja/directory/item/16937/)、[文化庁](https://www.bunka.go.jp/seisaku/bunkazai/shokai/hozonchiku/pdf/94428201_66.pdf)） | 東西 約400 m × 南北 約350 m、六筋七町。中心に興正寺別院。周りに土居と堀、4か所に木戸門。辻をずらす「あて曲げ」 | 【検索】 |
| 堺（[堺市](https://www.city.sakai.lg.jp/kanko/rekishi/bunkazai/bunkazai/isekishokai/kangotoshi.html)、[松尾論文](https://rekihaku.repo.nii.ac.jp/record/2332/files/kenkyuhokoku_204_06.pdf)） | 今の環濠と町割りは1615年の後のもの。それより前の町は一回り狭く、直交する規則的な街区ではなかったとされる | 【検索】 |

### 2.3 農村

| 例 | 分かったこと | 印 |
| --- | --- | --- |
| 郷上遺跡（三河、[論文](https://sitereports.nabunken.go.jp/en/article/22488/pdf_page)） | 溝で囲む屋敷地が32区画。数区画ずつまとまり、道の両側に広がる。15世紀中葉に溝を掘り始め、15世紀末〜16世紀初頭が最盛期、16世紀末に割り直し。屋敷地の寸法、隣との溝の共有、入口の記述は本文に無い。道沿いの水田は宝暦の村絵図によるもので、戦国期の根拠にはしない | 【抽出】 |
| 尾張の屋敷（上の分類 p.42–51） | 一辺100 m 以下で、直線でない溝で囲む屋敷（2C類）が県内で最も多い。溝の間隔の例（どの類かは著者が明示していない）: 中宮 約19・35 m、内方前 25 m 前後、南外山 約25・55 m と約12・24 m。馬引横手（15世紀）の間口は 12〜33 m の推定値で、南北の道の両側に東西へ細長い屋敷が並ぶ。どれも図面上の計測で、奥行と溝の幅の記載は無い。15世紀後葉から堀を持つ屋敷が目立つ | 【抽出】 |
| 大和の環濠集落（[奈良盆地の環濠集落](https://sitereports.nabunken.go.jp/en/article/7493/pdf_page)） | 保津は約2町四方のほぼ正方形（形は1704年の地図で確認）。北阪手は東西 約320 m × 南北 約90 m。稗田は約80戸。番条は1459年、若槻は1466年以前に濠があった。数の推定は84〜243か所と研究者で違う | 【抽出】 |
| 若槻の環濠屋敷（[関西大学の論文](https://kansai-u.repo.nii.ac.jp/record/21964/files/KU-1100-19870331-06.pdf)） | 1軒の屋敷を、幅3 m・深さ1.5 m、一辺 約50 m の濠で囲む。中に2間×4間の主屋 | 【検索】 |
| 関東（[中世集落の論文](https://ir.soken.ac.jp/record/4360/files/150331_eikoshi.pdf)） | 居住地が集まる集落と、道沿いの集落が、14世紀後半〜15世紀に現れるとする見方がある。寸法は未読 | 【検索】 |
| 群馬の屋敷 | 波志江中屋敷西（15世紀前半）は濠の内が約 51 × 41 m で、主屋・副屋の組と、中庭を囲む付属屋がある。福島飯塚（15世紀前半〜16世紀）は溝の外で東西 約70 m、梁間1間・桁行5間の東西棟が特徴 | 【抽出】 |
| 農村の建物の大きさ | 新戸遺跡では 10 m² 以下が59棟、10〜20 m² が72棟、20〜30 m² が17棟で、40 m² を超えるものは3棟。鳥取の主屋の例は桁行 6.5 × 梁行 3.4 m、廂を含めて約 40 m²（時期は未確認） | 【抽出】 |
| 砺波の散村（[論文](https://kansai-u.repo.nii.ac.jp/record/16413/files/KU-0150-20080331-03.pdf)） | 基本的に近世に成立した散村とする | 【検索】 |

### 2.4 足りないもの

| 項目 | 影響 | 扱い |
| --- | --- | --- |
| 松尾論文（堺・大坂の町人地）と関東の集落の論文の本文 | 京都・堺型の間口・奥行が決まらない | 転送先の URL が長く、取得できなかった。ブラウザーで読む（J0） |
| 京都の町屋の寸法。野口徹『中世京都の町屋』（1988年）は所在だけ確かめた | 同上 | 京都型は第2期に回す |
| 屋敷1つあたりの納屋の数と配置 | 屋敷の中の建て方 | 建物の大きさは §2.3 の例に合わせ、数と配置は【仮定】 |
| 環濠集落の濠の幅、中の道 | 環濠の村の内側 | 幅は若槻・下京の 3〜6.5 m の間で【仮定】 |
| 武家屋敷と町屋の面積の割合 | 城下町の混ぜ方 | 【仮定】 |
| 地方ごとの村の形の割合 | 自動で選ぶ時の重み | 地方差は付けない |

## 3. 史料からパターンへ

### 3.1 分ける基準

「違う遺跡だから」ではなく、**生成の手順が違う時だけ**別のパターンにする。寸法だけの違いは型（profile）の値にする。

| 識別子（案） | 呼び名 | 元にした例 | ほかと違う手順 | 期 |
| --- | --- | --- | --- | --- |
| `jp-clustered-village` | 溝で囲む屋敷の村 | 郷上、尾張の溝で囲む屋敷 | 道の両側に、広さの不揃いな屋敷を並べ、屋敷ごとに溝で囲む | 1 |
| `jp-moated-village` | 環濠の村 | 保津、北阪手、稗田 | 先に濠の輪を置き、その内側だけを割る。出入口は橋 | 1 |
| `jp-castle-town` | 戦国の城下町 | 一乗谷、前期清須 | 1本の幹道の両側に、広い武家屋敷と狭い町屋を混ぜる | 1 |
| `jp-strip-town` | 短冊型の町割 | 小牧 | 長方形の街区を格子に並べ、両側から短冊に割る | 1 |
| `jp-temple-town` | 寺内町 | 富田林 | 格子 ＋ 中心の寺 ＋ 土居と堀 ＋ あて曲げ | 2（済） |
| `jp-road-town` | 街道の町・宿 | 尾張の1C類 | 1本の道だけに短冊を並べる。格子も裏の道も無い | 2（済） |
| `jp-enclosed-town` | 構のある町 | 下京、堺 | 両側町。街区の中央が空地。町の周りの構 | 2（済） |
| `jp-capital-town` | 碁盤目の都 | 平安京の街区、公家町 | 正方形の街区に、築地塀で囲む屋敷と町家の列を混ぜる（[ce-meshless-japanese-capital-town.md](ce-meshless-japanese-capital-town.md)） | 後で追加 |

採らないもの: 散村（戦国の成立と言えない）、山村・谷戸・漁村（史料を得ていない）。必要なら史料を調べてから足す。

### 3.2 型の初期値

| 項目 | `jp-clustered-village` | `jp-moated-village` | `jp-castle-town` | `jp-strip-town` |
| --- | --- | --- | --- | --- |
| 間口 | 20〜45 m | 15〜30 m（平均 21 m）【仮定】 | 武家 27〜30 m、町屋 4〜6 m【仮定】 | 6〜9 m |
| 奥行 | 25〜45 m【仮定】 | 20〜33 m【仮定】 | 武家 55〜66 m【計算】、町屋 11〜17 m【計算】 | 55〜65 m |
| 街区 | 65〜160 m ごとに小道【仮定】 | 濠の内側を2〜4本の道で割る【仮定】 | 幹道の両側 | 120 × 180 m |
| 道の幅 | 本道 4〜6 m、小道 2〜3 m【仮定】 | 2〜4 m【仮定】 | 幹道 5.5、脇道 7.5、小路 2.7 m | 主な道 5〜6 m【仮定】、脇 2.4 m |
| 囲い | 屋敷ごとの溝 1.5 m【仮定】 | 外周の濠 3.5〜6 m【仮定】＋土居（幅 約2.6 m・高さ 1.2 m【仮定】） | 武家は土塁、町屋は溝・石列 | 溝 |
| 主な建物 | 主屋 6.5〜9.5 × 3.6〜5 m が1棟＋納屋1〜2棟（数は【仮定】） | 同左 | 武家は主殿・蔵、町屋は2間×3間を道の側に1棟 | 道の側に主屋、裏は庭・井戸・蔵 |
| 世帯 | 1屋敷 1世帯【仮定】 | 同左 | 1区画 1世帯【仮定】 | 1筆 1世帯【仮定】 |
| 人口の上限 | 1,000人【仮定】 | 1,000人【仮定】 | なし | 15,000人（保存の上限による。§9.3） |

計算の元: 500〜550坪 = 1,653〜1,818 m² を間口 27.5〜30 m で割ると奥行 55〜66 m。20坪 = 66 m² を間口 4〜6 m で割ると 11〜17 m。

### 3.3 今のエンジンで試した結果（2027-01-01）

リポジトリの外の一時ファイルから、今の純関数に上の値を渡した。リポジトリのコードは変えていない。画面での確認はしていない。

| 試したこと | 結果（シード a・b・c） | 分かること |
| --- | --- | --- |
| `planBurgageCell` に 120 × 180 m の街区と `jp-strip-town` の値 | 46〜48筆、間口の中央値 7.4〜8.0 m、奥行 60 m、街区の98〜99%が区画 | **短冊の町屋は型の値だけで作れる。** 街区の大きさの式（奥行の下限＋上限 = 120 m）も小牧の街区と一致する |
| `planRoadsideBlocks` に3本の道・32筆と、間口 20〜45 m・奥行 25〜45 m | 32筆が中心から約200 m に収まる。1筆の中央値 約850〜1,160 m² | **溝の村も今の村の並べ方が使える。** ただし間口は 16〜62 m と指定から外れる。伸縮の上限と、角の不揃いを足す |

短冊の町は、1街区 2.16 ha に約47世帯。5,000人（1,112世帯）では約24街区・約51 ha になる（道・城・寺・武家地を除く）。小牧の町の範囲は約130 ha なので、大きさの桁は合う。

新しく要る処理は3つ。

1. **長方形の街区を格子に並べる処理**（`planGridTown`）。今の町は、道と敷地の縁で決まる不揃いな街区を作る。
2. **壁の無い濠の輪**。`addTownMoat`（[townMoat.ts](../../src/city-editor/generators/vector/generation/townMoat.ts)）は市壁の線を元にし、幅は12 m 固定である。輪と幅を渡せる形に分ける。
3. **広い屋敷と狭い町屋を同じ道に混ぜる処理**。

## 4. 文化圏ごとの選択

### 4.1 比べた案

| 案 | 長所 | 短所 |
| --- | --- | --- |
| A. 今の一覧に日本用を足し、見出しで分ける | 変更が最小 | 選択肢が8から最大15になる。ヨーロッパの町に日本の区画を選ぶ誤りが起きやすい |
| **B. 文化圏の選択を上に置き、一覧を入れ替える（推す）** | 選ぶ物が4〜8に収まる。ほかの文化圏を後から足せる | 選択が1つ増える |
| C. 住宅の様式・城・木・施設を全部動かす1つの「文化」設定 | 一度で全部そろう | 既存の設定（`buildingAppearanceProfile`、`castle.style`、`vegetation`）と二重になり、保存の意味が変わる |

### 4.2 画面の動き（案B）

生成パネル（[VectorGenerationPanel.ts](../../src/city-editor/components/vector/VectorGenerationPanel.ts)）の Plot pattern のすぐ上に「区画の文化圏」（`plotRegion`）を置く。

1. 選択肢は「ヨーロッパ（中世〜近世）」と「日本（戦国〜近世初頭）」。
2. 「日本」を選ぶと、Plot pattern の既存の8個は**一覧から消え**、日本用だけになる。無効の灰色では残さない。
3. 初めて切り替えた時は、集落群（`settlementGroup`）に合う既定を選ぶ（§4.4）。戻した時は、その文化圏で最後に選んだ値に戻す。この記憶は画面の中だけで、保存しない。
4. 街区の辺の倍率（`compactBlockScale`）は、使えるパターンが無い文化圏では隠す。
5. 日本の村では市壁の設定を無効にし、理由を出す（`burgage-village` と同じ扱い）。日本の町では、第1期は市壁を使わない。惣構・土居は第2期で足す。
6. 保存した都市を開くと、その `plotFabric` が属する文化圏を表示する。
7. 地形モードでは、Plot pattern と一緒に隠す。

### 4.3 データの持ち方

`plotRegion` は**保存しない**。`plotFabric` から必ず1つに決まるので、二重に持つと食い違う。

一覧を1か所の表にする。今は値の一覧が3か所（[burgage.ts](../../src/city-editor/types/contracts/burgage.ts)・[validation/urban.ts](../../src/city-editor/generators/vector/validation/urban.ts)・[share.ts](../../src/city-editor/services/io/vector/share.ts)）に写され、版の選択は [urbanState.ts](../../src/city-editor/generators/vector/generation/urbanState.ts) の入れ子の条件式にある。このまま4つ足すと漏れやすい。

```ts
export const PLOT_FABRIC_CATALOG = {
  compact: { region: "europe", form: "town", algorithm: "…" },
  // …the eight existing patterns, unchanged
  "jp-strip-town": { region: "japan", form: "town", algorithm: "…" },
  "jp-moated-village": { region: "japan", form: "village", algorithm: "…", maxPopulation: 1000 }
} as const satisfies Record<string, PlotFabricEntry>;
```

- 型 `PlotFabric`、検証、共有リンク、版、画面の一覧を、すべてこの表から作る。
- 既存の8個の値・順番・版は変えない。日本用には新しい版を1つずつ付ける（`vector-urban-v77` から。着手時に空きを確かめる）。
- `=== "burgage-village"` で村かどうかを見ている所（市壁・城・港・人口の上限・描画など）は、`form === "village"` と、西洋の屋敷地に固有の処理とに分けて見直す。
- 新しい版の都市を古い CE で開くと、知らない値として拒まれる。これは今までのパターン追加と同じ。

### 4.4 自動で選ぶ時

FMG の都市は `descriptor.civilization.tradition === "japanese"` を持つ。`vectorHandoffSettings`（[handoffSettings.ts](../../src/city-editor/generators/vector/generation/handoffSettings.ts)）がこれを見る（J6 で実施。§13）。文化の表示名や緯度では判断しない。

| 集落群 | 〜1600年（`ageOfExploration` まで） | 1600年〜（`maritimeEra` から） |
| --- | --- | --- |
| `capital`・`city` | 城あり `jp-castle-town`。城なしで市壁あり `jp-enclosed-town`。どちらも無ければ `jp-castle-town` | 城あり `jp-castle-town`（2027-01-01 に変更。[ce-meshless-japanese-town-composition.md](ce-meshless-japanese-town-composition.md)）。ほかは `jp-strip-town` |
| `town` | 城あり `jp-castle-town`。城なしで市壁と寺院あり `jp-temple-town`、市壁だけあり `jp-enclosed-town`。どちらも無ければ、1,000人まで `jp-road-town`、それより多いと `jp-strip-town` | 城あり `jp-castle-town`。城も市壁も無く1,000人まで `jp-road-town`、ほかは `jp-strip-town` |
| `mining_town`・1,000人を超える村 | `town` と同じ。ただし `jp-road-town` は使わない | 城あり `jp-castle-town`、ほかは `jp-strip-town` |
| `village`（1,000人まで） | 市壁あり `jp-moated-village`、なし `jp-clustered-village` | 同左 |
| `hamlet` | `jp-clustered-village` の少ない屋敷 | 同左 |
| 砦・修道院など | 今のまま（区画を使わない） | 同左 |

FMG で市壁のある町は、市壁の代わりに惣構を持つ（§5.8）。

短冊型の町割は1560年代に始まるが、`ageOfExploration` は1450〜1600年を1つに扱う。その中の年は区別できないので、早い方の形を既定にし、短冊型は手で選べるようにする。

## 5. パターンごとの生成の流れ

### 5.1 `jp-clustered-village`

1. 今の村と同じく、中心と道の腕を取る（`villageArms`）。円形の敷地は使わない。
2. 道の両側に屋敷を並べる（`planRoadsideBlocks` を型の値だけ替えて使う）。奥行は隣と揃えず、角を少し動かして不揃いにする。
3. 屋敷ごとに溝を引く。隣とは溝を共有し、道の側に入口を1つ空ける。
4. 主屋を北寄り、納屋と菜園を脇に置く【仮定】。中心から近い1区画を大きくし、堀で囲む有力者の屋敷にする（尾張の2A類）。
5. 端に寺か社を置く【仮定】。残りは水田・畑（§6.2）。

### 5.2 `jp-moated-village`

1. 世帯数から内側の広さを決める。縦横比は 1:1 から 3.5:1（保津〜北阪手）。
2. 四角い濠の輪を置く。川の近くでは輪をずらし、自然の川と重ねない。
3. 出入口を2〜4か所にし、道は濠を直角に渡る（[bridgeSkewPolicy.ts](../../src/utils/bridgeSkewPolicy.ts)）。
4. 内側を道で割り、屋敷を濠の内縁まで並べる。輪の外に家を置かない。入り切らない時は輪を広げる。

### 5.3 `jp-castle-town`

1. 城または館を先に置く。
2. 城に近い所から幹道の両側に武家屋敷を、続けて町屋を並べる。幹道の途中では混ぜる。
3. 武家屋敷の間の余りに小路を入れ、町屋は道の側に1棟、裏に井戸と石積施設を置く。
4. 混ぜる割合は、住宅の用地の約4割を武家とする【仮定】。設定には出さない。土地が足りない町では、町屋が入り切るまで割合を下げる。

### 5.4 `jp-strip-town`

1. 一番長い幹道に合わせて格子の向きを決める。
2. 120 × 180 m の街区を中心から順に、必要な世帯数まで足す（`planGridTown`）。川・急斜面・城に掛かる街区は、形を斜めに切らず、置かないか1列だけにする。
3. 長い2辺の道に向けて短冊を割る（`planBurgageCell`）。
4. 城の側の数街区を、45 m 前後の武家屋敷の区画にする（前期清須の武家屋敷域）。

### 5.5 `jp-road-town`

1. 中心から出る道のうち、最もまっすぐつながる2本を町の道とする。入り切らない時だけ、ほかの道にも並べる。
2. 道の両側に1列だけ短冊を並べる。間口 5.5〜11 m、奥行 48〜62 m。裏の列と裏道は作らない。
3. 道の側に主屋を1棟、一部の区画の裏に蔵を1棟【仮定】。宿（旅籠）を1,000人に8軒置く【仮定】。上限は1,000人。

### 5.6 `jp-temple-town`

1. 45.5 × 75 m の街区を格子に並べる（富田林の六筋七町と、町の広さからの計算）。道の幅は 4.5 m と 3.6 m【仮定】。
2. 隣の列と横の道を 2〜3.5 m ほどずらし、辻を見通せなくする（あて曲げ）。ずらす量は【仮定】。
3. 中心に近い街区を1つ、寺の境内にする。
4. 間口 5〜8 m【仮定】、奥行 21〜24 m の区画を、街区ごとに2列並べる。上限は10,000人（保存の上限による）。

### 5.7 `jp-enclosed-town`

1. 120 m 四方の街区を格子に並べる（京都の1町）。道の幅は 6.5 m【仮定】。
2. 街区の四方の道に面して、間口 5〜11.5 m、奥行 20〜29 m の町屋を並べる。
3. 街区の中央は空地のまま残す。上限は15,000人。

### 5.8 惣構

1. 町の街区と、近くの城をまとめて囲む線を引き、幅 5.5〜7 m の堀を掘る。狭い入り込みはまっすぐ通す。
2. 堀は道の所で切り、土橋として地面を残す。川・海・城の丘の所でも切る。道が斜めに出ていても作れる。
3. 平らな土地では水堀、起伏を作る土地（城の丘を含む）では空堀にする。
4. 内側に幅 3.5 m・高さ 1.6 m の土居【仮定】、町を出る道に木戸を置く（2027-01-01 に作り直し。[ce-meshless-japanese-castle-town-review.md](ce-meshless-japanese-castle-town-review.md) §3.2）。
5. 設定「惣構（堀と土居）」は、自動・なし・町を囲むの3つ。自動では、寺内町と構のある町、FMG で市壁のある町、単独で作る日本の町（2027-01-01 に追加。`config.features.walls` がオンの時で、既定はオン）に作る。川に面した側は掘らず、堀の端を川へつなぐ（[ce-meshless-japanese-patterns-review.md](ce-meshless-japanese-patterns-review.md) §3）。村と街道の町には作らない。

## 6. 区画のほかに要るもの

### 6.1 建物・城・施設

| 物 | 今の状態 | 第1期で行うこと |
| --- | --- | --- |
| 住宅の様式 | 日本の様式が無い（[types.ts](../../src/buildings/appearance/types.ts) の6種）。伝統 `japanese` も対応表に無く、気候から `atlantic` などが選ばれる | `japanese` を足す。屋根は農家が茅、町屋が板。壁は土壁・板【仮定。要調査】。まず簡易形状と配色だけにし、詳しいモデルは別の設計書（[ce-japanese-town-models.md](ce-japanese-town-models.md)、実施済み） |
| 町家・店 | 店の様式（`OpusWorkhomeCulture`）も西洋だけ | 日本の様式では店の詳しいモデルを使わず、簡易形状に戻す |
| 城 | `japanese-shiro` があるが、1600年前後の形（石垣・天守）。単独の都市では、文化が無いため自動では選ばれない | 日本の区画で城の様式が `auto` の時は `japanese-shiro` にする。土塁と館だけの戦国前半の城は別の設計 |
| 施設 | 人口から決まる施設（`buildPopulationFacilityRequests`）は西洋の町の職種 | 教会→寺社、ギルドホール→会所の置き換えと、置かない職種の表を作る（J5 で実施。§12） |
| 樹木 | `japanSatoyama` などがある | 日本の区画で植生が未設定なら、里山を提案する文言だけ出す |

利用者が手で選んだ住宅の様式・城・植生は、文化圏を切り替えても変えない。

### 6.2 水田

`landUse` は、耕地・牧草地・森を西洋の耕区（furlong）で作り、水田が無い。日本の村の周りに牧草地と三圃の畑が広がると、区画を直しても村の印象が変わらない。

- 土地利用に水田（`paddy`）を足し、日本の区画では牧草地を作らない。
- 田と畑の割合は、経済の表（`japanSengoku` の `fieldCropping`。暖地で田62・畑38、寒冷地で田52）に揃える。
- 平地は約109 m（1町）四方の条里の格子、それ以外は小さく不揃いな田にする。条里は地域差が大きいので、環濠の村だけで既定にする【仮定】。

## 7. 段階

各段階の終わりに、既存の8パターンの出力が変わらないことを確かめる（固定シードの文書のハッシュ）。

| 段階 | 内容 | 終わりの条件 |
| --- | --- | --- |
| J0（一部） | §2 の【抽出】の値を原文と照合する。未読の2本と京都の町屋の寸法を読む。§3.2 を確定する | 第1期の定数すべてに、ページのある出典か【仮定】の印がある |
| J1（完了） | 一覧の表に一本化。振る舞いは変えない | 既存8パターンのハッシュが同じ。型検査・lint・関連テストが通る |
| J2（完了） | `jp-strip-town` と「区画の文化圏」の選択。`planGridTown` | 1,000・5,000・15,000人で未収容 0（20,000人から改めた。§9.3）。間口・奥行の中央値が型の範囲。日本を選ぶと既存の8個が出ない。保存と共有リンクが往復する |
| J3（完了） | `jp-clustered-village`、水田、住宅の様式 `japanese`（簡易） | 100・400・1,000人で未収容 0。牧草地 0。屋敷の溝が道をふさがない |
| J4（完了） | `jp-moated-village`（壁の無い濠の輪） | 家がすべて輪の内側。どの家からも橋を通って外へ出られる。橋の角度が規約内 |
| J5（完了） | `jp-castle-town`、施設の置き換え | 武家と町屋が同じ幹道に面する。教会・ギルドホールが出ない |
| J6（完了） | FMG の日本文化の都市を自動で日本の区画で開く | 日本の都市には市壁を作らない（2027-01-01、ユーザーの決定）。既に保存した都市は変わらない |
| J7（完了） | 第2期の3パターンと惣構・土居 | 京都型は、八条院町の寸法で作った |

J2 を最初の実装にする理由: 根拠の寸法が一番そろい、区画の割り方は試算で動いた。画面の仕組みも最初に確かめられる。

テストは、区画の純関数（間口・奥行・重なり）、画面の入れ替えと復元、検証と共有リンクの往復に限る。重い生成の確認は規約どおり1つずつ行う。

## 8. 決めること

| # | 判断 | 推す案 | 別の案 |
| --- | --- | --- | --- |
| 1 | 文化圏の選び方 | B: 選択を足し、一覧を入れ替える | A: 1つの一覧に見出し |
| 2 | 第1期の範囲 | 4パターン（村2・町2） | `jp-strip-town` だけを先に公開 |
| 3 | 日本の区画を選んだ時の外観 | 自動の項目（住宅の様式・城）だけ日本にする。手で選んだ値は残す | 区画だけを変える |
| 4 | FMG の日本文化の都市 | J6 まで今のまま開き、最後に切り替える | 切り替えず、手で選ぶだけ |
| 5 | 名前に「戦国」を入れるか | 「日本（戦国〜近世初頭）」。小牧・寺内町を含むため | 「日本（戦国）」 |

全て推す案に決めた（2027-01-01）。

## 9. J1・J2 の記録（2027-01-01）

### 9.1 作ったもの

| ファイル | 内容 |
| --- | --- |
| [burgage.ts](../../src/city-editor/types/contracts/burgage.ts) | Plot pattern の唯一の一覧 `PLOT_FABRIC_REGION`（値 → 文化圏。J3 で `PLOT_FABRIC_TRAITS` に改名）。`PLOT_FABRICS`・`isPlotFabric`・`plotRegionOf` をここから作る。§4.3 の表のうち `form`・`maxPopulation` は、使う所ができる J3 で足す |
| [urbanState.ts](../../src/city-editor/generators/vector/generation/urbanState.ts) | 版の選択を表 `FABRIC_ALGORITHM` にした。値が足りないと型検査で落ちる。`jp-strip-town` は `vector-urban-v77` |
| [gridTown.ts](../../src/city-editor/generators/vector/generation/gridTown.ts) | 純関数 `planGridTown`。一番長い道に合わせた格子に、街区と街路を置く。水・城に掛かる街区は、半分か4分の1に縮める |
| [irregularTown.ts](../../src/city-editor/generators/vector/generation/irregularTown.ts) | 日本の町では `planGridTown` を使う。中心へ向かう斜めの道は外し、入ってくる道を一番近い街路へつなぐ |
| [profiles.ts](../../src/city-editor/generators/burgage/profiles.ts) | 区画の型 `jp-strip` |
| [VectorGenerationPanel.ts](../../src/city-editor/components/vector/VectorGenerationPanel.ts) | 「区画の文化圏」（`plotRegion`）。選んだ文化圏の区画だけを一覧に出し、戻すと最後に選んだ区画に戻る |
| [settingAvailability.ts](../../src/city-editor/components/vector/citySettings/settingAvailability.ts) | 日本の区画では、市壁・広場・教会の設定を無効にし、理由を出す |

日本の区画では、市壁・広場・教会・墓地・公園・西洋の修道院を作らない。城の様式が自動なら `japanese-shiro` にする。1区画に1世帯、1階建て【仮定】。

### 9.2 寸法の照合

小牧の論文を、原文の語句とページを示させる形で読み直した。街区 120 × 180 m（p.46、地籍図からの推定）、奥行 55〜65 m（p.46–47）、間口 6〜7 m（建物の規模からの推定）と 7〜9 m（井戸の配置からの推定）（p.47）。町屋は南北の道、つまり街区の長い辺に面する。どれも推定値で、間口は著者が再検討の余地があるとしている。紙面の目視はしていない。

### 9.3 確認

- **既存の8パターン**: 単独の都市13件（壁あり・なし）と、FMG の都市30件で、変更前と文書のハッシュが一致した。
- **日本の町（単独）**: 300〜15,000人、川あり・なし、城あり・なしの12件で、未収容 0・文書の検証の誤り 0。生成は5,000人で約2秒。
- **寸法**: 120 × 180 m の街区30個で、44〜50筆、間口の中央値 7.4 m（5〜95%は 6.0〜9.0 m）、奥行 60 m。
- **FMG の都市に手で当てた時**: 既存の都市データで、生成できた全ての町が未収容 0。生成できなかった7件のうち6件は、中心が水の中か、FMG の橋の角度が規約を超える入力で、区画を敷く前に決まる（5件は既存の区画でも同じ理由で落ちることを確かめた）。残る1件（`moury`）は §9.4。
- **上限**: 1世帯が1筆を取るため記録が多く、20,000人で保存の上限（8 MB）を超えた。15,000人を上限にした。
- 型検査・lint・関連テスト（13ファイル）は成功。ブラウザーの画面と3D表示では確かめていない。

### 9.4 残ったこと

- 城が地図の端に掛かると、地図を切り出した後に城門の道が途切れ、検証で落ちることがある（`moury`）。同じ誤りは既存の `burgage` でも別の都市（`felheimsey`）で出る。
- 家と店の形、町の周りの牧草地と西洋の畑は、J3 で直した（§10）。
- 皮なめし場・ギルドホールなど西洋の職種は、J5 で日本の施設に置き換えた（§12）。
- FMG から開く道は動かせないので、道が格子を斜めに切る街区ができる。
- 城の近くの武家屋敷の区画（§5.4 の 4）は作っていない。武家屋敷は J5 の `jp-castle-town` だけにある。

## 10. J3 の記録（2027-01-01）

### 10.1 作ったもの

| ファイル | 内容 |
| --- | --- |
| [burgage.ts](../../src/city-editor/types/contracts/burgage.ts) | 一覧の表に「村か町か」（`form`）を足し、`PLOT_FABRIC_TRAITS` に改名。村かどうかは `isVillageFabric` で判定する。`jp-clustered-village` は `vector-urban-v78` |
| [profiles.ts](../../src/city-editor/generators/burgage/profiles.ts) | 屋敷の型 `JP_HOMESTEAD_PROFILE` |
| [roadsideBlocks.ts](../../src/city-editor/generators/burgage/roadsideBlocks.ts) | 間口を必ず 20〜45 m に収める `unevenWidths`。隣と共有する奥の角を 2.5 m まで動かす |
| [villagePlan.ts](../../src/city-editor/generators/vector/generation/villagePlan.ts) | 日本の村は広場を作らず、道沿いが 175 m を超えると、本道から約190 m ごとに横道を出して塊の村にする |
| [homestead.ts](../../src/city-editor/generators/vector/generation/homestead.ts) | 屋敷の中の主屋と納屋。主屋は北寄り、長い辺を東西に近づける【仮定】 |
| [plotSurfaces.ts](../../src/city-editor/renderers/vector/plotSurfaces.ts) | 屋敷の溝（`homesteadDitches`）。隣とは1本を共有し、ほかは自分の屋敷の内側に引く。道の側の中央に 4 m の入口を空ける【仮定】。区画から描くので、保存する文書には溝を足していない |
| [landUse.ts](../../src/city-editor/generators/vector/generation/landUse.ts) | 水田（`paddy`）。日本の区画では牧草地と採草地を作らない。家の近くを畑、その外を水田とし【仮定】、割合は田62・畑38（寒冷地は田52・畑48） |
| [furlongs.ts](../../src/city-editor/generators/vector/generation/furlongs.ts) | 小さく不揃いな田畑（`vectorJapaneseFields`）。広い町では1枚を大きくして、枚数を保存の上限に収める |
| [types.ts](../../src/buildings/appearance/types.ts)・[japaneseHouses.ts](../../src/city-editor/renderers/vector/japaneseHouses.ts) | 住宅の様式 `japanese`。村は茅の寄棟、町は板の切妻、壁は土壁【仮定】。日本の区画で様式が「自動」の時に使う。店と仕事場も、西洋の詳しいモデルではなく同じ簡易形状にする |

### 10.2 計画から変えたこと

- 水田と住宅の様式は、村だけでなく `jp-strip-town` にも効く。J2 で作った町も、作り直すと畑・水田・日本の家になる。保存済みの都市の区画と土地利用は変わらないが、様式が「自動」の家の見た目は日本になる。
- 有力者の屋敷（§5.1 の 4）と、端の寺社（同 5）は、武家屋敷・施設の置き換えと同じ処理が要るので J5 に回した（§12 で実施）。
- 様式 `japanese` は、単独の都市の自動の抽選と、FMG の日本文化の都市の自動判定には入れていない（§8 の判断 4）。旧メッシュ版の選択肢にも出さない。

### 10.3 確認

- **既存の8パターンと砦**: 単独の都市13件、FMG の都市30件で、変更前と文書のハッシュが一致した。
- **日本の村（単独）**: 60・250・700・1,000人、川あり・なしの48件で、未収容 0・検証の誤り 0・溝と道の重なり 0・牧草地と採草地 0。途中で、曲がりくねった道の1件で小道が屋敷の溝を横切るのを見つけ、直した。
- **FMG の都市に手で当てた時（1,000人以下）**: 33件のうち27件を生成できた。うち3件は、海・川で土地が狭く 81〜144人が入り切らない（`poilleneuzy`・`rarerland518`・`shroutumn`）。生成できない6件は、中心が水の中（4件）か橋の角度（2件）で、区画を敷く前に決まる。
- **大きさ**: `jp-strip-town` の15,000人で、文書は約 7.2 MB（上限 8 MB）。
- 型検査（`src/city-editor`・`src/model-viewer` とその依存先）・lint・関連テストは成功。2D の図は目で確かめた。ブラウザーの画面と3D表示では確かめていない。

### 10.4 残ったこと

- 皮なめし場・ギルド・風車など西洋の施設は、J5 で出なくした（§12）。
- 溝は平らな面として描く。3D でのくぼみは無い。
- 屋敷の庭木が溝に重なることがある。
- 土地が狭い FMG の村では、上の3件のように入り切らないことがある。

## 11. J4 の記録（2027-01-01）

### 11.1 作ったもの

| ファイル | 内容 |
| --- | --- |
| [moatedVillage.ts](../../src/city-editor/generators/vector/generation/moatedVillage.ts) | 濠の輪・道・橋を置く `layMoatedVillage` と、輪の内側を屋敷に割る `planMoatedVillage`。`jp-moated-village` は `vector-urban-v79` |
| [villageMoat.ts](../../src/city-editor/generators/vector/generation/skeletonSteps/villageMoat.ts) | 骨格の段階で、世帯数と施設の数から輪の大きさを決めて掘る |
| [villageMoatLand.ts](../../src/city-editor/generators/vector/generation/villageMoatLand.ts) | 村の土地を濠の内側だけにする。もとの円形の敷地は田畑にする |
| [villageMoatBank.ts](../../src/city-editor/renderers/vector/villageMoatBank.ts) | 濠の内側の土居。道の所で切れる |
| [townMoat.ts](../../src/city-editor/generators/vector/generation/townMoat.ts) | 橋の長さを、固定の 12 m ではなく濠の幅から決める |
| [villageArms.ts](../../src/city-editor/generators/vector/generation/villageArms.ts) | 循環 import を避けるため、`villageArms` を `villagePlan.ts` から分けた |

### 11.2 置き方

1. 輪は、中心に近い道の**脇**に、その道と平行に置く。FMG から来る道は動かせず、複数の道が輪を通ると濠を直角に渡れないためである。
2. 縦横比は 1:1〜3.5:1。水・城・ほかの道・地図の端に掛かる所と、輪の線の高低差が 3 m を超える所は避ける。
3. 本道から村の道（幅 4 m）を1本、濠を直角に渡して奥まで通し、それに直交する小道（幅 3 m）の両側に屋敷を背中合わせに並べる。
4. 出入口は、屋敷が60筆未満で2か所、150筆未満で3か所、それ以上で4か所【仮定】。本道の側の1つのほかは、田畑へ出る短い道である。
5. 屋敷の間は生け垣【仮定】。輪の外に家は置かない。
6. 輪を置けない時は小さくして試し、それでも無理なら `jp-clustered-village` と同じ道沿いの村にして、警告 `village-moat-unplaced` を出す。

濠を骨格の段階で掘るのは、利用者が後で道などを直した時に、市壁の濠と同じ仕組みでそのまま残すためである。

### 11.3 確認

- **既存の区画**: 単独の都市13件、FMG の都市30件で、変更前と文書のハッシュが一致した。
- **環濠の村（単独）**: 80・360・1,000人、川あり・なしの18件で、未収容 0、検証の誤り 0、輪の外の家 0。
- **橋と道**: 3件で、濠を渡る橋は2〜4本、直角からのずれは 1° 未満。濠の内側のどの小道も、橋を通って外の道につながる。
- **輪を置けない時**: 確認した都市では一度も起きないので、強制的に起こして試した。360・1,000人の12件で道沿いの村になり、未収容 0、警告も出た。
- **編集**: 輪の外の道の幅を変えて作り直しても、濠と家の収まりは変わらない。
- **FMG の都市に手で当てた時（1,000人以下）**: 33件のうち27件を生成でき、27件とも輪を置けて未収容 0。残る6件は §10.3 と同じ入力の問題（中心が水の中、橋の角度）。
- 型検査（`src/city-editor`・`src/model-viewer` とその依存先）・lint・関連テストは成功。2D の図は目で確かめた。ブラウザーの画面と3D表示では確かめていない。

### 11.4 残ったこと

- 広さは、360人で約 7 ha、1,000人で約 19 ha。保津（約2町四方、約 4.8 ha）より大きい。1,000人の環濠の村は、調べた例には無い。
- 川沿いの皮なめし場と水車小屋は、J5 で出なくした（§12）。

## 12. J5 の記録（2027-01-01）

### 12.1 作ったもの

| ファイル | 内容 |
| --- | --- |
| [castleTownCell.ts](../../src/city-editor/generators/burgage/castleTownCell.ts) | 街区を背中合わせの2列に分け、道に沿って武家屋敷と町屋のまとまりを混ぜる `planCastleTownCell`。`jp-castle-town` は `vector-urban-v80` |
| [profiles.ts](../../src/city-editor/generators/burgage/profiles.ts) | 型 `JP_CASTLE_TOWN_PROFILE`。屋敷は間口 27〜30 m、奥行 55〜66 m。町屋は間口 4.4〜6 m、奥行 11〜17 m、家の奥行 6〜8.5 m。小路 2.7 m |
| [districtJobs.ts](../../src/city-editor/generators/vector/generation/perimeterPlan/districtJobs.ts) | 城までの距離で武家の割合を変える（近く6割、遠く2割、城なし4割【仮定】）。`compoundScale` は、土地が足りない町で武家の割合を下げる |
| [homestead.ts](../../src/city-editor/generators/vector/generation/homestead.ts) | 武家屋敷の主屋と付属の建物、村の有力者の大きな主屋【仮定】 |
| [villagePlan.ts](../../src/city-editor/generators/vector/generation/villagePlan.ts) | 溝の村で、中心に近い隣り合う2筆を合わせ、間口 46〜62 m の有力者の屋敷にする `withHeadman` |
| [japaneseFacilities.ts](../../src/city-editor/generators/japaneseFacilities.ts) | 日本の施設の表 `japaneseFacilityRequests`（§12.2） |
| [gridTown.ts](../../src/city-editor/generators/vector/generation/gridTown.ts)・[irregularTown.ts](../../src/city-editor/generators/vector/generation/irregularTown.ts) | 城下町を幹道に沿って細長くする。最初の街区が川や城に囲まれて広がれない時は、近くの別の街区から始める |
| [plotSurfaces.ts](../../src/city-editor/renderers/vector/plotSurfaces.ts) | 武家屋敷の土塁。区画から描くので、保存する文書には足していない |

### 12.2 施設

日本の4つの区画では、西洋の職種の表を使わない。ギルドの建物・風車・絞首台・水車も作らない。

| 集落 | 施設 |
| --- | --- |
| 1,000人まで | 社（80人から）、寺（150人から）、鍛冶（200人から）、酒屋（400人から）を1つずつ |
| それより大きい町 | 寺は900人に1つで最大16。約5分の1を中央に、残りを町の端に置く（一乗谷の山際の寺院跡にならう）。町の格と人口により、そのうち1〜2か所に塔が建つ（[ce-meshless-japanese-pagodas.md](ce-meshless-japanese-pagodas.md)）。社（1つは総鎮守。[ce-meshless-japanese-shrines.md](ce-meshless-japanese-shrines.md)）、会所、店・紺屋・機織・檜物師・桶屋・塗師・皮具・研師・数珠・医者・魚屋・酒屋・鍛冶・鋳物師・皮の作業場 |

職種のうち紺屋・檜物師・研師・数珠・医者・鋳物師は一乗谷の例がある。ほかの職種と、全ての数・建物の寸法は【仮定】。

### 12.3 確認

- **終わりの条件**: 1,100人と3,000人の町で、武家屋敷と間口 7 m 未満の町屋が同じ道に面することをテストにした。教会・ギルドホール・修道院は出ない。
- **既存の8パターンと砦**: 単独の都市13件、FMG の都市30件余りで、変更前と文書のハッシュが一致した。`jp-strip-town`・`jp-clustered-village`・`jp-moated-village` は施設が変わったので、作り直すと以前と違う都市になる。
- **城下町（単独）**: 1,100・3,000・7,000・15,000人、川あり・なし、城なしを含む32件で、未収容 0、検証の誤り 0、西洋の施設 0。武家の土地は区画の29〜50%。
- **ほかの3パターン（単独）**: 短冊型12件、溝の村と環濠の村の各12件で、未収容 0、検証の誤り 0、施設は全て置けた。
- **FMG の都市に城下町を手で当てた時**: 生成できた53件は全て未収容 0、検証の誤り 0。生成できない6件は §9.3 と同じ入力の問題（中心が水の中4件、橋の角度2件）。途中で4件に未収容が出たので、街区の始め方・土地の広さ・地図の広さ・武家の割合を直した。
- 型検査（`src/city-editor`・`src/model-viewer` とその依存先）と lint は成功。関連テスト104ファイルのうち、[facilityLots.test.ts](../../src/city-editor/generators/vector/generation/facilityLots.test.ts) の1件（曲がった川から引く皮なめし場の水路）だけが落ちる。J5 の変更を外しても同じように落ちる。
- 2D の図は目で確かめた。ブラウザーの画面と3D表示では確かめていない。

### 12.4 残ったこと

- 7,000人以上では、町の端の寺を置けないことがある（7,000人で最大1つ、15,000人で最大8つ）。
- 環濠の村には、有力者の屋敷を作っていない。
- 井戸と裏庭の石積施設（§5.3 の 3）は描いていない。
- 城は「城」の設定が切なら建たない。その時、武家屋敷は町全体に均等に混ざる。
- 戦国前半の館と土塁の城は無い（§6.1）。

## 13. J6 の記録（2027-01-01）

### 13.1 市壁の史料

ユーザーの決定: 日本の都市に市壁の史料が無ければ、市壁の設定を使えなくする。

- 石や煉瓦の市壁で町を囲んだ例は、今回の調べでは見つからなかった。惣構の研究史をまとめた[関西大学の論文](https://kansai-u.repo.nii.ac.jp/record/24065/files/KU-1100-20220131-02.pdf)も、日本には都市の囲郭が無いと長く考えられていたと述べる【検索】。
- 町を囲む**土塁と堀**（惣構）には史料がある。京都・堺・寺内町に始まり、畿内・東海・北陸の城下町に広がった（[科研費の報告](https://kaken.nii.ac.jp/file/KAKENHI-PROJECT-21652061/21652061seika.pdf)）。小田原の総構は全長約 9 km（[小田原市](https://www.city.odawara.kanagawa.jp/global-image/units/545479/1-20220804145014.pdf)）【検索】。
- そこで市壁は使えなくし、惣構は市壁とは別の物として J7 で作る。

### 13.2 作ったもの

| ファイル | 内容 |
| --- | --- |
| [handoffSettings.ts](../../src/city-editor/generators/vector/generation/handoffSettings.ts) | `japanesePlotFabric`。`civilization.tradition` が `japanese` の都市を、§4.4 の表で日本の区画にする。FMG で市壁のある村は環濠の村にする |
| [settlementGroup.ts](../../src/city-editor/generators/vector/generation/settlementGroup.ts) | `isJapaneseSettlement`。日本の区画か、日本文化の FMG の都市なら、市壁を作らない。後者は、手でヨーロッパの区画を選んでも同じ |
| [VectorGenerationPanel.ts](../../src/city-editor/components/vector/VectorGenerationPanel.ts)・[settingAvailability.ts](../../src/city-editor/components/vector/citySettings/settingAvailability.ts) | 市壁の設定を無効にし、「日本の町には市壁がなかったため」と理由を出す |
| [descriptorSite.ts](../../src/city-editor/generators/vector/generation/editorSite/descriptorSite.ts) | 城のある短冊型の町の地図を広げる。城門の道が地図の端で切れて生成に失敗する都市（§9.4 の `moury`）を直した |

- 1,000人を超える村は、村の区画に入らないので町の区画で開く。
- 15,000人を超える都市は、日本の区画では保存の上限（8 MB）を超えるおそれがあるので、今までどおり `compact-medium` で開く。市壁は作らない。
- 砦・修道院・隊商宿・交易所は、今までどおり複合施設エンジンで作る。
- 保存済みの都市は、開いただけでは変わらない。日本文化の都市を作り直すと、市壁が無くなる。

### 13.3 確認

- 日本文化の都市の保存例は無いので、FMG の既存の都市データ70件の文化を日本に差し替えて試した。`ageOfExploration` などの元の時代と `maritimeEra` のそれぞれで63件を生成でき、全て市壁なし・未収容 0・検証の誤り 0。
- 生成できない7件は、中心が水の中（5件）か橋の角度（2件）の入力の問題で、区画によらない。
- **既存の8パターンと砦**: 単独の都市13件、FMG の都市で、変更前と文書のハッシュが一致した。
- 型検査（`src/city-editor`・`src/model-viewer` とその依存先）・lint・関連テストは成功。ブラウザーの画面と3D表示、実際の日本文化の FMG の地図では確かめていない。

### 13.4 残ったこと

- 15,000人を超える日本文化の都市は、ヨーロッパの区画のままで、教会なども今までどおり作る。
- FMG 本体の都市の「市壁」の印は変えていない。CE の側で市壁を作らないだけである。
- メッシュあり CE は対象外で、市壁の扱いは変えていない。

## 14. J7 の記録（2027-01-01）

### 14.1 作ったもの

| ファイル | 内容 |
| --- | --- |
| [profiles.ts](../../src/city-editor/generators/burgage/profiles.ts) | `jp-temple`・`jp-enclosed` と、街道の町の `jpRoadTownProfile`。版は `jp-road-town` が `vector-urban-v81`、`jp-temple-town` が v82、`jp-enclosed-town` が v83 |
| [gridTown.ts](../../src/city-editor/generators/vector/generation/gridTown.ts) | 街区と道の大きさを渡せるようにした（`GridSpec`）。列ごとに横の道をずらせる |
| [enclosedTownCell.ts](../../src/city-editor/generators/burgage/enclosedTownCell.ts) | 街区の四方に町屋を並べ、中央を空ける `planEnclosedTownCell` |
| [headTemple.ts](../../src/city-editor/generators/vector/generation/headTemple.ts) | 寺内町の中心の寺 `raiseHeadTemple` |
| [villagePlan.ts](../../src/city-editor/generators/vector/generation/villagePlan.ts) | 街道の町の道の選び方 `throughRoad` と、主屋・蔵 `stripHouse` |
| [sogamae.ts](../../src/city-editor/generators/vector/generation/sogamae.ts)・[sogamaeGround.ts](../../src/city-editor/generators/vector/sogamaeGround.ts) | 惣構の堀 `digSogamae`。堀と土居の上には家も畑も置かない |
| [villageMoatBank.ts](../../src/city-editor/renderers/vector/villageMoatBank.ts) | 土居と木戸の柱の描画 `sogamaeBank` |
| [handoffSettings.ts](../../src/city-editor/generators/vector/generation/handoffSettings.ts) | §4.4 の新しい表で、FMG の都市の区画を選ぶ |
| [japaneseFacilities.ts](../../src/city-editor/generators/japaneseFacilities.ts) | 街道の町の宿、奥行の浅い町の寺 |

### 14.2 確認

- **単独の都市**: 寺内町と構のある町は1,100〜15,000人の24件、街道の町は80〜1,000人の18件、惣構を付けた城下町と短冊型は36件。未収容 0、検証の誤り 0。
- **FMG の都市**: 文化を日本に差し替えた自動の選択は、2つの時代とも70件のうち63件を生成でき、市壁なし・未収容 0・検証の誤り 0。寺内町と構のある町を手で当てた時は、59件のうち53件で同じ結果だった。生成できないものは、中心が水の中か橋の角度の入力の問題である（§13.3）。
- **惣構**: 道・区画・家が堀に重ならないことをテストにした。最初は空堀の上に家が載ったので、堀と土居を建物の置けない土地に加えた。
- **既存の8パターンと砦**: 単独の都市13件、FMG の都市で、変更前と文書のハッシュが一致した。
- 型検査（`src/city-editor`・`src/model-viewer` とその依存先）と lint は成功。関連テスト105ファイルのうち、[facilityLots.test.ts](../../src/city-editor/generators/vector/generation/facilityLots.test.ts) の1件だけが落ちる（§12.3 と同じ、以前からの失敗）。
- 2D の図は目で確かめた。ブラウザーの画面と3D表示では確かめていない。

### 14.3 残ったこと

- 京都の寸法は鎌倉後半〜室町前半の発掘の値で、戦国期の値ではない。
- 町ごとの構と、町の境の木戸は作っていない。惣構は町全体を1つ囲む。
- 15,000人（寺内町は10,000人）を超える日本文化の都市は、ヨーロッパの区画で開く（§13.4）。
- 井戸と裏庭の石積施設、環濠の村の有力者の屋敷は、まだ無い（§12.4）。
- 戦国前半の、館と土塁だけの城は無い（§6.1）。
