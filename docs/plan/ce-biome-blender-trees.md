# 生物群系の樹木の Blender 版

作成日：2026-12-28。状態：森の16種、墓地・公園の5種、果樹の3種を実装済み。残りは CE に出ない果樹園の9種（§6）。

## 1. 目的

メッシュなし CE の3Dで、生物群系（バイオーム）を切り替えても同じ質感の木が並ぶように、森に出る樹種を Blender で作ったモデルとテクスチャへ置き換える。シナノキ・ブナ・ナラは [ce-forest-biome-tree-lod-tasks.md](ce-forest-biome-tree-lod-tasks.md) §10、日本の4種は [ce-japanese-seasonal-trees.md](ce-japanese-seasonal-trees.md) で済んでいる。これで、標準の生物群系の森に出る木は全て Blender 版になった。

400 m までの3段（`ultra`・`high`・`medium`）はテクスチャ付き、400 m 以遠（`low`）はそのモデルから自動で作る簡素な形（`~distant`、§7）を使う。

## 2. 樹種

三角形は葉のある木の近・中・遠。「別の姿」は、葉とは別のモデルとテクスチャを持つもの。

| 識別子（`TreeSpecies`） | 木 | 主な生物群系 | 三角形 | 別の姿 |
| --- | --- | --- | --- | --- |
| `norway_spruce` | ヨーロッパトウヒ | `taiga`、`borealPeatland` | 7,040・2,172・460 | |
| `silver_birch` | シラカバ | 同上 | 5,588・1,614・450 | 冬 |
| `european_hornbeam` | ヨーロッパシデ | `centralEuropeanGreatForest` | 7,608・2,122・516 | 冬 |
| `scots_pine` | ヨーロッパアカマツ | `centralEuropeanGreatForest` | 6,144・1,894・474 | |
| `silver_fir` | ヨーロッパモミ | `montaneForest` | 6,424・2,214・474 | |
| `western_red_cedar` | ベイスギ | `temperateRainforest`、`temperateConiferousForest` | 7,384・2,894・488 | |
| `black_alder` | ハンノキ | `wetland`、`floodedForest` | 7,176・2,004・538 | 冬 |
| `rowan` | ナナカマド | `alpineTundra`、`heathMoorland` | 5,756・1,668・442 | 冬・花・実 |
| `canary_pine` | カナリアマツ | `volcanicSoil`、`volcanicBarrens` | 7,044・1,972・524 | |
| `olive` | オリーブ | `mediterraneanWoodlandScrub` | 6,128・1,828・422 | 実 |
| `date_palm` | ナツメヤシ | `hotDesert`、`savanna` ほか | 1,476・708・146 | 花・実 |
| `umbrella_thorn` | アンブレラソーン | `savanna`、`tropicalSeasonalForest`、`tropicalDryForest` | 5,916・1,748・422 | |
| `saxaul` | サクサウール | `coldDesert`、`coldSteppe` | 3,944・1,216・382 | |
| `tamarisk` | ギョリュウ | `xericShrubland` | 5,336・1,546・410 | 冬・花 |
| `kapok` | カポック | `tropicalRainforest`、`cloudForest`、`floodedForest` | 7,976・2,462・598 | 乾季の落葉 |
| `red_mangrove` | オオバヒルギ | `mangrove` | 6,508・1,994・564 | |

墓地と公園の木（同日に追加）。段は従来どおり画面での大きさ（`pixels`）で選ぶ。

| 識別子（`TreeSpecies`） | 木 | モデル | 三角形 | 別の姿 |
| --- | --- | --- | --- | --- |
| `sacred_yew` | ヨーロッパイチイ | `european-yew` | 8,260・2,258・656 | |
| `mediterranean_cypress` | イトスギ | `italian-cypress` | 4,760・1,684・344 | |
| `oriental_evergreen` | コノテガシワ | `oriental-arborvitae` | 7,260・2,082・564 | |
| `sacred_bodhi_and_fig` | インドボダイジュ | `sacred-fig` | 8,152・2,350・544 | 乾季の落葉 |
| `peaceful_willow` | シダレヤナギ | `weeping-willow` | 6,756・1,926・518 | 冬 |

果樹（同日に追加）。CE に出るのは町家の裏庭（`burgageYardTrees`）のリンゴとナシで、プラムは MV だけ。

| 識別子（`TreeSpecies`） | 木 | モデル | 三角形 | 別の姿 |
| --- | --- | --- | --- | --- |
| `domestic_apple` | リンゴ | `domestic-apple` | 5,704・1,670・428 | 冬・花・実 |
| `european_pear` | セイヨウナシ | `european-pear` | 6,220・1,802・458 | 冬・花・実 |
| `european_plum` | プラム | `european-plum` | 5,204・1,530・406 | 冬・花・実 |

## 3. 作り方

- `npm run assets:trees -- --only <id>` で1種ずつ作り直せる。スクリプトは `assets-src/trees/`。既存7種のうちブナとイチョウを作り直し、出力がバイト単位で変わらないことを確かめた。
- `broadleaf.py` に、常緑樹（冬の姿なし）・葉のある枝に付く花と実（`LEAFY_LOOKS`）・垂れる枝（`HANG`）などの指定を足した。一覧はファイルの冒頭。
- 針葉樹の共通部分は `needles.py`：針葉の付いた枝の絵、円錐形の樹冠の陰影、両側に葉の付く枝。
- 果樹の共通部分は `orchard.py`：五弁の花の房と、枝から下がる実。
- ナツメヤシは板の散布ではなく、羽状の葉を折れたリボンで作る（`date_palm.py` の `leafy`）。

## 4. 季節

- 紅葉するのはシラカバ（黄）・シデ（くすんだ黄）・ナナカマド（橙〜暗い赤）。ハンノキは緑のまま落葉する。
- 乾季は、アンブレラソーンの葉の板を45%だけ残し（`sparse`）、カポックは葉を落とす。雨の戻る月（`flush`）は明るい葉の色にする。
- ナツメヤシの未熟（`unripe`）と熟した実（`fruit`）は、同じ房の絵を使う。従来の版にあった黄から茶への色の違いは無い。
- リンゴは若葉と一緒に、ナシとプラムは葉の出る前の枝に花を付ける。未熟の月（`unripe`）と収穫後は、実の無い葉の姿にする。
- インドボダイジュの新しい葉（`flush`）は赤銅色、シダレヤナギの紅葉は黄。イチイの赤い仮種皮とインドボダイジュの実は描かない。
- オリーブの未熟の月は、実の無い姿にする。従来の版は緑の実を描いていた。

## 5. CE での扱い

- シデとヨーロッパアカマツの段の選び方を、画面サイズと予算の分け合い（`pixels`・`bounded`）から、同じ森のほかの木と同じ距離の段（`distance`・`quality-first`）へ変えた（`trees.ts`）。
- 読み込み中と失敗時は、CE がそれまで採用していた版を描く（`standInEdition`）。従来の版は MV の「Created by」で選べる。

### 5.1 墓地の木の直し

- 墓地の木は、保存した木（`landscape.trees`）と公園・墓地の配置（`openSpaces`）の両方で描かれ、近くの木に遠景用の樹冠が重なっていた。公園・墓地の配置が描く木を、もう一方の層から除いた（`addLandscapeTrees`）。
- 樹冠の半径の指定が無い墓地の木は、どの樹種も半径 4 m に広げられ、イトスギが太くなっていた。樹種の縦横比（`forestHeightToRadius`）から決め、上限を 4 m とした（`openSpaceTreeLod.ts`）。CE mesh-first の墓地にも効く。
- 墓地の設定4つ（`medieval_parish`・`roman_via_appia`・`edo_temple_town`・`hindu_shmashana`）で確かめた。シダレヤナギを指定する設定は無いので、イチイの墓地の木を検証の中だけで差し替えて見た。インドボダイジュの落葉と新葉は、モデルの切り替わりと色の値だけを確かめた。

### 5.2 裏庭の木

- 裏庭などの単独の木の層（`landscape-trees`）は、距離に関係なく `low` だけを描いていた。公園の木と同じ仕組み（`createOpenSpaceTreeLod`）に替え、近くでは Blender 版を描く（`landscapeTrees.ts`）。

### 5.3 負荷

GPU の1コマの時間（ms）。M4、1600×900、影あり、森の密度 standard、7月、同じ町。

| 生物群系 | 森の縁 | 全景 |
| --- | --- | --- |
| `temperateDeciduousForest`（既存のシナノキ・ブナ・ナラ） | 4.2 | 9.2 |
| `taiga` | 4.5 | 12.1 |
| `montaneForest` | 4.8 | 14.5 |
| `temperateRainforest` | 4.0 | 14.2 |
| `tropicalRainforest` | 4.6 | 13.6 |
| `hotDesert` | 2.2 | 10.6 |

この表は遠景を作り直す前の値。作り直した後は §7。

確認した範囲：下の14の生物群系の7月の森の縁と鳥瞰、うち4つの5・9・10・11・1月。`taiga`、`centralEuropeanGreatForest`、`montaneForest`、`temperateRainforest`、`wetland`、`heathMoorland`、`volcanicSoil`、`mediterraneanWoodlandScrub`、`hotDesert`、`savanna`、`coldSteppe`、`xericShrubland`、`tropicalRainforest`、`mangrove`。残りの生物群系は同じ樹種を使うが、個別には撮っていない。

CE の設定欄のバイオーム（`biomeKey`）は次に都市を生成する時に効く。開いている都市の木は変わらない（以前から）。

## 6. 残り

次に進める順：

1. 果樹園の木9種：イチジク、レモン、クリ、カカオ、コーヒー、果樹園のオリーブ、ナツメヤシ3種。どれも CE のどこにも置かれず、MV で見られるだけなので、作るのは CE に果樹園を置く時でよい。

修道院の木は、メッシュなし CE では Blender 版の果樹にした（[ce-meshless-town-trees.md](ce-meshless-town-trees.md) §4.4）。CE mesh-first と MV では建物モデルの部品（`createMonasteryTree`）で、従来のシナノキのまま。幹の根元の作り直しは [ce-tree-trunk-feet.md](ce-tree-trunk-feet.md)。

## 7. 遠景の作り直し（2026-12-28）

従来の `low` は1本 140〜470 三角形で、その3〜7割が遠くから見えない幹と枝だった。全景の描画時間のうち 6〜11 ms が木だった。

- 近い段（`near`）の葉の板から、樹冠の外形・法線・陰影を拾い、不透明な殻にする（[distantTrees.mjs](../../scripts/lib/distantTrees.mjs)）。葉のある木は1本 76〜138 三角形。幹と支柱根は `far` の段から取る。
- 冬の木は、枝を十字に組んだ薄い板、小枝を細い板にする（152〜294 三角形）。ナツメヤシは殻でなく、葉ごとの板にする。
- 色は `src/buildings/landscape/distantTree.ts` が、テクスチャの平均色（`cardColour`・`barkColour`）と月ごとの塗り（`treeAssetColours.ts`）から計算する。`medium` が 400 m で寄っていく色と同じ元から出すので、樹種ごとの倍率表（旧 `DISTANT_TINTS`）は要らなくなり、`~toned` の版は消した。
- 出力は `src/buildings/landscape/distantTrees.json`（約 0.4 MB）。`npm run assets:trees` が最後に作り、`-- --only-distant` で遠景だけを作り直せる。読み込みを待たずに描ける。
- シナノキ・ブナ・ナラ・日本の4種を含む、Blender 版のある31種すべてで採用した。

全景（木 約17,000本）の GPU の1コマの時間（ms）。条件は §5.3 と同じ、7月。

| 生物群系 | 前 | 後 | 木を消した時 |
| --- | --- | --- | --- |
| `temperateDeciduousForest` | 9.3 | 3.9 | 3.2 |
| `taiga` | 11.9 | 4.7 | 4.0 |
| `montaneForest` | 13.8 | 3.8 | 3.1 |
| `temperateRainforest` | 13.6 | 3.8 | 3.1 |
| `tropicalRainforest` | 13.0 | 3.6 | 3.1 |
| `hotDesert` | 10.3 | 4.0 | 3.1 |
| `savanna` | 9.2 | 3.7 | 3.1 |

1月の全景は `temperateDeciduousForest` 4.8、`wetland` 5.3（作り直す前の冬は測っていない）。鳥瞰は、近い段が大半なので 0.2〜0.7 ms の差にとどまる。

## 8. 参考

- 形の資料は Wikipedia の各種のページ（2026-12-28 に確認）：Picea abies、Betula pendula、Carpinus betulus、Pinus sylvestris、Abies alba、Thuja plicata、Alnus glutinosa、Sorbus aucuparia、Pinus canariensis、Olive、Date palm、Vachellia tortilis、Haloxylon ammodendron、Tamarix gallica、Ceiba pentandra、Rhizophora mangle、Taxus baccata、Cupressus sempervirens、Platycladus、Ficus religiosa、Salix babylonica、Apple、Pyrus communis、Prunus domestica。ナシは樹形の記載がほとんど無く、一般的な姿から作った。
- 枝の付き方と樹冠の輪郭は、資料に記載の無いものが多く、一般的な姿から作った。寸法は従来のモデルに近い見た目用の値で、実測ではない。
