# 木の市壁のモデル

作成: 2026-12-27。状態: 実装済み（未コミット）。元の仕組みは [town-wall-period-variants.md](town-wall-period-variants.md)。

## 1. 目的

木の市壁（`wallMaterial: "wood"`）は、石の市壁を Blender の部品に替えた時（2026-12-10）に対象外とし、茶色の箱と四角錐の量塊のまま残っていた。CE meshless の既定（人口 800 人）で Settlement group を City に変えると、人口 1,500 人未満なので木になり、この量塊が表に出る。木の市壁にも専用のモデルを作る。

HY の指定（2026-12-27）: モット・アンド・ベイリーや開拓村の外周を丸太で囲むだけのものと、櫓つきの発展型。

## 2. 2つの型（`TownWallStyle`）

| 型 | 使う町 | 幕壁 | 塔 | 門 |
| --- | --- | --- | --- | --- |
| 丸太の柵（`timber-palisade`） | 人口 500 人未満 | 先を尖らせた丸太を1列に並べる。高さ 3.2 m（尖った先まで約 3.6 m）。内側に横木2本と斜めの支え。通路なし | なし | 太い柱2本と二重の横木、内開きの板戸（`timber-palisade.gate`） |
| 櫓つきの木の壁（`timber-towered`） | 人口 500 人以上（人口が分からない町を含む） | 丸太の列の内側に、柱で支えた板の通路（高さ 4.5 m）と手すり。丸太の先は約 6 m | 物見櫓（`timber-towered.watchtower`）。野の側は丸太張り、町の側は開いた骨組み、屋根つきの見張り台 | 櫓門（`timber-towered.gate-tower`）。通路の上に屋根つきの部屋 |

- 型は時代ではなく人口で選ぶ（`timberWallStyle`、境は `TIMBER_TOWERED_MIN_PEOPLE = 500`）。**境の 500 人は仮定**で、史料の根拠は無い。
- 壁の材質を選ぶ規則（自動は人口 1,500 人以上で石）は変えていない。
- 塔の間隔は石の市壁と同じ設定（`wallTowerSpacingMeters`、既定 50 m）に従う。
- メッシュありの CE で壁の通路（`walkway`）を明示した時は、丸太の柵でもその設定を優先する。

## 3. 作り方

石の市壁と同じ分担にした（元の設計書 §4.1）。

- 門と櫓: `assets-src/fortifications/timber.py`（Blender のスクリプト）。書き出しは `npm run assets:fortifications`。
- 丸太の材質 `palisade-log`: `masonry.py` の設定に追加。皮を剥いだ丸太4本ぶんの木目で、1本の丸太が1段を使い、長さ方向は 6 m に伸ばして継ぎ目を出さない。焼き付けは約 90 秒。板と板葺きの屋根は既存の材質 `timber`。
- 幕壁: `src/city3d/three/townPalisade.ts`。壁の線に沿って丸太を1本ずつ立て、太さ・高さ・色を少しずつ変える。起伏では丸太の足元が地面に従う。
- 部品の倍率（`townWallPartScale`）は、部品の接続点の通路の高さから決める形に変えた。石の部品は全て 8 m なので結果は変わらない。

| 部品 | 三角形（LOD0・1・2） | `.glb` |
| --- | --- | --- |
| `timber-palisade.gate` | 668・380・72 | 42 KB |
| `timber-towered.watchtower` | 1,834・782・84 | 84 KB |
| `timber-towered.gate-tower` | 2,644・1,368・216 | 125 KB |

## 4. 対象外と残る点

- 城・砦・交易所の木柵は、それぞれの組み立て（`castleKit`・`stockadeAssembly`）で描くので変えていない。
- 門の 2D の平面形と量塊は、石の門と同じく方形の脇塔のまま。
- 幕壁の丸太には遠近の段階（LOD）が無い。木の壁は小さな町だけなので問題は見えていないが、大きな町で材質に木を選ぶと、丸太の数が周の長さに比例して増える。
- 土塁と堀は描かない（積算の `estimateTownWallPhysicalBill` は木の壁に土塁と堀を含む）。
- Model quality が `high` でない時は、石の市壁と同じく量塊で描く。
