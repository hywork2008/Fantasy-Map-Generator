# 日本の季節の樹木と、植生の地域

作成日：2026-12-27。状態：実装済み。

## 1. 目的

メッシュなし CE の樹木に、春に桃色の花を咲かせる桜と、秋に色づく楓などを加える。同じ生物群系（バイオーム）でも国や地方で木が違うので、木の組み合わせを選ぶ設定「植生の地域」（`vegetation`）を設ける。

選ばない時（新しい都市の既定値。設定のキーは無い）は、これまでと同じ生物群系の木を描く。

## 2. 樹木

Blender で新しく作った4種。作り方は [ce-forest-biome-tree-lod-tasks.md](ce-forest-biome-tree-lod-tasks.md) §10 と同じで、`npm run assets:trees -- --only <id>` で1種ずつ作り直せる。

| 識別子（`TreeSpecies`） | 木 | モデルの樹高・樹冠の半径 | 春 | 10月 | 11月 |
| --- | --- | --- | --- | --- | --- |
| `edo_higan_cherry` | エドヒガン（桜） | 11 m・5.8 m | 葉の出る前の枝に、白味のある淡い桃色の花 | 緑〜黄 | 赤（橙が少し） |
| `japanese_maple` | イロハモミジ（楓） | 8.4 m・4.6 m | 葉 | 緑が多く黄が少し | 緋色〜深紅 |
| `ginkgo` | イチョウ（銀杏） | 20 m・5.2 m | 葉 | 黄が多い | 黄 |
| `japanese_zelkova` | ケヤキ（欅） | 19 m・7.4 m | 葉 | 緑〜黄 | 橙 |

- 桜は、近代に広まったソメイヨシノではなく、野生種で葉より先に花が咲くエドヒガンにした。
- 桜の花は、葉・冬とは別のモデルとテクスチャ（`looks.bloom`）。花の月だけ読み込む。
- 森の桜の樹冠は、ほかの木の1.5倍（`forestStand.ts` の `SPREADING`）。半径は 7.5 m まで。森の縁では、増やした分だけ縮めて収める。高さは樹冠に合わせて約1.2倍になる。公園の桜は半径 5.8 m まで。
- 花の月は、冬枯れが終わって最初に葉が出る月の1か月（`resolveTreeAppearanceYear`）。京都に近い月平均気温では4月。冬枯れの無い暖かい気候では咲かない。
- 紅葉は2段階。色づき始め（`turning`）と紅葉（`autumn`）で、紅葉の月が1か月だけの気候では、その前の月を色づき始めにする。北緯45度の初期設定と、京都に近い気温では、10月と11月になる。
- 400 m 以遠は `japaneseTrees.ts` の簡単な木。色は400 mで入れ替わるBlender版の平均色に合わせた。読み込み中の代わりの木も兼ねる。
- 実の姿、花びらや葉が散る動きは作っていない。

## 3. 植生の地域

割合は見た目のための値で、実測の植生ではない。表は `src/city-editor/generators/vegetationRegions.ts` の `FLORAS`。

| 値 | 呼び名 | 桜の区画の割合 | ほかの区画の木（重み） |
| --- | --- | --- | --- |
| `japanSatoyama` | 日本の里山（暖温帯） | 25% | 楓41、欅38、ナラ21 |
| `japanMountain` | 日本の山地（冷温帯） | 10% | 楓45、ブナ29、欅17、シラカバ5、ナラ4 |
| `japanScenic` | 日本の花と紅葉の名所 | 45% | 欅46、楓38、銀杏16 |

- 森を平均 64 m ほどの不揃いな区画（ばらまいた中心に最も近い所）に分け、区画ごとに桜か、ほかの木かを決める。区画の中の3%だけ、もう一方の木が混じる。上空から見た時に木の隙間へ描く樹冠も、同じ区画に合わせる（`cherryGroves`、`forestGroveTexture`）。
- 11月の色の割合（木の本数）は、名所が赤66%・橙25%・黄9%、里山が赤57%・橙28%・ナラのくすんだ色15%、山地が赤52%・橙40%（うち茶色寄りのブナ25%）・黄4%・ナラ4%。赤（桜と楓）を一番多く、次に橙（欅）を多くする。
- 針葉樹は使わない。遠くからはどれもモミに見えるため（2026-12-27、HYの指示でモミを外した）。
- 似た既存のモデルで代える木：コナラ・ミズナラ → `pedunculate_oak`、ブナ → `european_beech`、シラカバ → `silver_birch`。これらは既定の森と共通なので、10月はまだ緑で、11月に色づく。
- 公園の木も、桜・楓・銀杏・欅になる。墓地のイチイとイトスギは、コノテガシワ（`oriental_evergreen`）と銀杏に替わる。それ以外の、埋葬文化が決める木（菩提樹、柳など）は替えない。
- 効くのは、`TreeBiome` が `preferred`・`temperate`・`cedar`・`conifer`・`fir` で、年平均気温が3℃を超える所。ほかの気候では生物群系の木のままで、設定の欄にその旨を出す。
- 見た目だけの設定なので、開いている都市にすぐ効き、都市と一緒に `requestedSettings` へ保存する。
- 地域を足す時は、`src/data/vegetationRegions.ts` に値、`FLORAS` に表、`editors.*.json` に呼び名を足す。

## 4. 負荷

M4、1600×900、影あり、森の密度 standard、同じ町。GPU の1コマの時間（ms）。生物群系の木はシナノキ・ブナ・ナラの混交林。

| 森 | 月 | 森の縁 | 全景 |
| --- | --- | --- | --- |
| 生物群系の木 | 4月・11月 | 4.3 | 9.1 |
| 花と紅葉の名所 | 4月 | 4.0 | 11.2 |
| 花と紅葉の名所 | 11月 | 4.0 | 11.2 |
| 里山 | 11月 | 4.3 | 10.2 |
| 山地 | 11月 | 4.1 | 10.1 |

ファイルの大きさは、夏と秋が1種あたり約1.0〜1.2 MB（夏と秋は同じファイル）、冬が約0.5〜0.6 MB、桜の花が約1.1 MB。

## 5. 参考

- 桜：<https://en.wikipedia.org/wiki/Prunus_itosakura>、<https://mortonarb.org/?p=2987>
- 楓：<https://www.rhs.org.uk/plants/225/acer-palmatum/details>
- 欅：<https://plantdatabase.uconn.edu/detail.php?pid=554>、<https://plants.ces.ncsu.edu/plants/zelkova-serrata>、<https://www.treesandshrubsonline.org/articles/zelkova/zelkova-serrata/>
- 日本の二次林の区分：<https://www.env.go.jp/nature/satoyama/hyo.pdf>、<https://www.biodic.go.jp/biodiversity/about/initiatives2/files/section_02/1-4_6.pdf>
- 銀杏の形は資料で確かめておらず、一般的な姿から作った。
