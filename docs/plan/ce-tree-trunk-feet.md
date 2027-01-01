# 木の幹の根元

作成日：2027-01-01。状態：全種を実装済み。

## 1. 問題

Blender 版の木の根は、ほとんどの樹種を同じ関数（`Builder.roots`、廃止済み）で作っていた。高さ 0.42 m から地面へ向かう太い円錐を、幹の周りに6〜10本、等間隔に刺す。幹と滑らかにつながらず、根の大半が地上に出るので、瘤や杭のように見えた。

## 2. 実物

Wikimedia Commons の写真（2027-01-01 に確認）と、公的機関の解説を見た。写真は検索で出たもので、統計ではない。

- 幹の根元が広がること自体は普通である。[Penn State Extension](https://extension.psu.edu/visible-trunk-flares-are-critical-to-tree-health) は、地面の高さで幹が広がる（trunk flare）のが健全な木だとする。広がりは幹の一部で、地面に滑らかに入る。
- 太い根は地表のすぐ下を水平に伸びる。年を経て太ると、上面が地表に出ることがある（[UW-Madison Extension](https://hort.extension.wisc.edu/how-to-deal-with-surface-tree-roots/)、[Purdue](https://www.purdue.edu/hla/sites/yardandgarden/?p=918)）。土が流れて露出する場合もある。
- イチイ：墓地の老木は、縦の溝のある幹がそのまま芝に入るものが多い（[Norton](https://commons.wikimedia.org/wiki/File:Trunk_of_the_yew_tree_in_St._Mary%27s_churchyard,_Norton_-_geograph.org.uk_-_5255470.jpg) などの[検索結果](https://commons.wikimedia.org/w/index.php?search=churchyard+yew+trunk&title=Special:MediaSearch&type=image)）。太い根が地上に這う例もあったが少数。
- オリーブ：老木の根元は実際に大きく膨らみ、瘤もある（[Vouves](https://commons.wikimedia.org/wiki/File:Ancient_olive_tree_of_Vouves_closeup.jpg)、[Mallorca](https://commons.wikimedia.org/wiki/File:Ancient_olive_tree_with_a_twisted_trunk,_Palma_de_Mallorca_(IMG_2641).jpg)）。ただし幹とひと続きの塊で、別々の根が放射状に刺さる形ではない。
- ヨーロッパブナ：太い根元から根の上面が放射状に出る例がある（[検索結果](https://commons.wikimedia.org/w/index.php?search=Fagus+sylvatica+trunk+roots&title=Special:MediaSearch&type=image)）。この場合も根は幹から滑らかに続き、先は地中に入る。

結論：根元が広がる木は多いが、従来のモデルの形は実物に無い。地中にあるべき部分が地上に出ていた。

## 3. 作り方

幹の下部を1枚の皮（`Builder.bole`）にし、不揃いな稜（`BOLE["ribs"]`）が地面に近づくほど広がって地中へ入るようにする。皮より上の幹は、同じ向きと位置から樹皮の絵を続ける。遠景（`far`）と 400 m 以遠は、以前から根を描かない。

| 木 | 幹の半径（高さ 0.9 m・0.8 m、拡縮前） | 一番太い枝の半径 | 三角形（近） |
| --- | --- | --- | --- |
| イチイ | 0.64 → 0.36 m＋稜 | 0.20 → 0.11 m | 7,984 → 8,296 |
| オリーブ | 0.50 → 0.35 m＋稜 | 0.20 → 0.155 m | 5,832 → 6,176 |

稜は幹の半径に最大 0.15〜0.17 m を足す。寸法は見た目用の値で、実測ではない。

## 4. 残りの27種

形の数値は各樹種の `BOLE = foot(...)`（`broadleaf.py` の `foot`）にある。稜の数・太さ・広がりを渡すと、不揃いな稜を作る。数値は一般的な姿に合わせた見た目用の値で、実測ではない。写真で根元を確かめたのは §2 の3種だけ。

| 根元の形 | 樹種 |
| --- | --- |
| 広く張り、根の上面が低く地表に出て地中へ入る（`toes`） | インドボダイジュ、ナラ、ブナ、ケヤキ、エドヒガン、ハンノキ、カエデ、トウヒ |
| 広く張り、溝が幹を上る | シダレヤナギ、ベイスギ、イチョウ、シデ |
| 少し広がる | シナノキ、カナリアマツ、アカマツ、モミ、アンブレラソーン、コノテガシワ |
| わずかに広がる | リンゴ、ナシ、プラム、サクサウール、ギョリュウ、シラカバ、ナナカマド、イトスギ |
| 稜は無く、幹がわずかに太る | ナツメヤシ |

- 近い段は304〜440三角形、中の段は2〜88三角形増えた（ナツメヤシは減った）。遠い段は変わらない。描画の時間は測っていない。
- カポックの板根とオオバヒルギの支柱根は、実物にもある形なので変えていない。
- ハンノキの2本目・3本目の幹は、根に隠れていた下端が宙に浮いて見えたので、地中まで延ばした。このため 400 m 以遠の形（`distantTrees.json`）もハンノキだけ変わった。
