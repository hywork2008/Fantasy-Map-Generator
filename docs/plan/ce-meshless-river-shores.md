# メッシュなしCEの3D表示の河原・護岸・堤

状態: 実装済み（2026-12-27）。残る点は5章。

## 1. 目的

川と陸の境を、単色の面でなく、小石や小岩のある河原にする。町では、水面からの高さ・川の勾配・橋・道・家との近さによって、補強した岸（護岸）や堤にする。

- 砦（`context.settlementGroup === "fort"`）の川辺は、橋の近くも含めて全て河原にする（HYさんの指定）。
- 対象はメッシュなしCEの3D表示の河川だけ。2D・生成・保存データ・メッシュありCE・海と湖の岸は変えない。

## 2. 調べた形

| 事実 | 出典 | 使い方 |
| --- | --- | --- |
| 川の勾配が約1.5%未満は淵と瀬の砂利の川、1.5〜3%は平らな河床、3〜6.5%は階段状、それを超えると大きな岩の急流が多い。地域による幅が大きい | [Montgomery・Buffington 1997](https://fs.usda.gov/rm/boise/publications/watershed/rmrs_1997_montomeryr001.pdf)、[Wohl・Merritt 2005](https://wpg.forestry.oregonstate.edu/sites/default/files/seminars/2005_Wohl%26Merritt.pdf) | 石の大きさを勾配で決める |
| 多くの川の曲がりは、半径が川幅の2〜3倍。砂州の幅は曲率に対応して変わる | [Leopold・Wolman 1960](https://bpb-us-e1.wpmucdn.com/blogs.uoregon.edu/dist/5/10896/files/2015/04/Leopold_Wolman_1960-1wypmnk.pdf)、[Rowleyほか 2021](https://repository.lsu.edu/geoanth_pubs/517) | 内岸の河原を広く、外岸を狭くする |
| 中世のロンドンの川岸は、干潮時に木の土留めを立て、裏を土とごみで埋めて前へ出した | [London Museum](https://www.londonmuseum.org.uk/collections/v/object-318113/revetment-revetment-timber)、[Milne 1992](https://www.lamas.org.uk/archives/25-special-papers/68-milne1992.html) | 中世盛期までは木と編み枝の護岸 |
| エムス川の旧流路で、杭の列に柳の枝を編んだ中世の岸の補強が出た | [Medievalists.net 2024](https://www.medievalists.net/2024/07/archaeologists-uncover-medieval-waterway-structure-in-germany/) | 同上 |
| ロワール川の堤（turcie）は12世紀に記録があり、初めは水が越える途切れた堤で、後に続いた堤（levée）になった。堤の上に道や家を置いた | [Val de Loire](https://valdeloire.org/en/node/836) | 中世から堤を出してよい |
| 捨石護岸の面は、勧められる最大で1:2 | [HEC-23](https://www.fhwa.dot.gov/engineering/hydraulics/pubs/hec/hec23.pdf) に沿う[コネチカット州の手引](https://portal.ct.gov/-/media/DOT/documents/ddrainage/79pdf.pdf?la=en) | 起伏のある町の水際の斜面は今の約1:2のまま |
| 橋台の洗掘を防ぐ捨石の幅は、水深の2倍か約7.6 mが目安 | [FHWA](https://www.fhwa.dot.gov/publications/research/infrastructure/structures/bridge/17013/006.cfm) | 橋の両側8 mを護岸にする |

出典は検索結果の抜粋で確かめ、本文は読んでいない。中世の石の護岸と、18〜19世紀の石積みの寸法は、使える資料が見つからなかった。時代の境目と、下の表の幅は仮定である。

## 3. 岸の種類の決め方

川の両岸を3 mごとに調べ、`planRiverBanks`（`src/city-editor/renderers/vector/riverBankPlan.ts`）が種類を決める。上から順に当てはめる。

| 種類（`BankKind`） | 条件 |
| --- | --- |
| 河原（`shore`） | 砦は常に |
| 護岸（`revetted`） | 橋の縁から8 m以内 |
| 護岸 | 家・施設・城壁から6 m以内 |
| 護岸 | 道の縁から4 m以内。勾配1.5%以上か曲がりの外側では8 m以内 |
| 堤（`levee`） | 岸の8〜14 m陸側が水面より低く、40 m以内に道か家がある |
| 河原 | その他 |

- 護岸に挟まれた12 m未満の河原は、護岸に含める。
- 道が水面より0.8 m以上高く4 m以内にある所の石垣（`planRiverRevetments`）は今まで通り立てる。色だけ時代に合わせる。砦では立てない。
- 港の岸壁の近くと、ほかの水域へ開く所には何も描かない。

河原の幅は、直線で川幅の16%、一番急な曲がりの内側で45%、外側で4%。1.2〜12 mに収め、道と家の手前で止め、水面から1.2 mより高い地面には広げない。

護岸の材料（`BankStyle`）は時代（`historicalPeriod`）で決める。

| 時代 | 材料 |
| --- | --- |
| 古代〜中世盛期（`highMedieval`） | 杭と編み枝（`wattle`） |
| 中世後期〜海洋時代（`maritimeEra`） | 石張り（`pitching`） |
| 産業革命前〜化学工業の時代（`industrialChemistryEra`） | 段の揃った石積み（`masonry`） |
| 石油の時代から | コンクリート（`concrete`） |

## 4. 描き方

| 場面 | 方法 |
| --- | --- |
| 起伏のある町と砦 | 地形の材質に直接塗る。面は増えない。縁からの距離・幅・石の大きさ・護岸の割合を1枚の図（`createShoreMap`）にし、材質（`shorePaint`）が読む |
| 平地の町 | 地面に岸の斜面が無く、1 mの垂直な壁だった。水際へ下る帯の面（`shoreRibbon`）を足し、同じ材質で塗る。地面は平らなので突き抜けは起きない |

- 起伏のある町では、野に加えて草地（`land-use-meadow`）と放牧地（`land-use-pasture`）も地形に塗る。重ねた面のままだと河原を隠すためである。畑は輪郭が大事なので面のまま残す。
- 起伏のある町の護岸だけは、地形の上に薄い帯の面も重ねる。地形の格子（約1 m）のままだと、石張りの水際がぎざぎざに見えるためである。河原は水際が不揃いでよいので、面を足さない。
- 森と畑の下には、隣の草地の色を延ばして塗る（`createLandCover` の `under`）。延ばさないと境目に裸の土の線が出る。
- 縁からの距離を図にするので、図の1画素が約1.2 mでも縁はぼけない。
- 小石と石張りの絵は、読み込み時に乱数で作る（`shoreStoneTiles.ts`）。ファイルは増えない。
- 小岩は、森の地面と同じ岩のモデルを河原に置く（`shoreRocks.ts`、最大1,500個）。勾配が急なほど大きく、多い。川で洗われるので、森の岩の苔の色は落とす。
- GLBの書き出しには塗りを入れられないので、草地などは面のまま、河原は無し。

## 5. 残る点

- 町の堤は、地形にもともとある幅2 mの低い堤（`corridorGround`）を塗り分けるだけで、高くはしない。堤を高くして道を載せるには、地形の生成と家の配置を変える必要があり、同じ設定で生成した都市の形が変わる。
- 海と湖の岸は対象外。
