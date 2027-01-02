# メッシュなし CE のヨーロッパの都市の、路傍の十字架と祠

作成: 2027-01-02
状態: 実装済み（ユーザーの依頼、2027-01-02）。数・割合・間隔と、史料のない寸法は Claude の仮定で、ユーザーの確認待ち。
対象: メッシュなし CE。区画の文化圏（`plotRegion`）がヨーロッパで、キリスト教の町と村（`vectorCrossTown`）。2D の地図と3D表示。
関連: [ce-meshless-japanese-waysides.md](ce-meshless-japanese-waysides.md)（同じく描く時に決める、日本の地蔵と稲荷）、[bv-town-church-tiers.md](bv-town-church-tiers.md)（広場と墓地の十字架）

## 1. 結論

| 形 | モデル | 住宅の様式 | 時代 |
| --- | --- | --- | --- |
| 段付きの石の十字架 | `wayside-cross` | 全て | `earlyMedieval` から |
| 像を納める祠（Bildstock） | `wayside-shrine` | `northern-urban`・`northern-wooded` の 75%【仮定】 | `lateMedieval` から |
| 屋根付きの十字架 | `wayside-cross-canopied` | `mediterranean` の 50%【仮定】 | `lateMedieval` から |

- 場所は、街道が家並みを出る所（街道1本に1つ）。大きな町では、町の外の街道の分かれ道にも、2,000人に1つずつ加える【仮定】。
- 数は最大10、互いに 90 m 以上離す【仮定】。最大の数は、ノリッジの約10基に合わせた。
- 新教の町では、`maritimeEra`（1600年）から 35% だけ残す【仮定】。古代（`classicalAntiquity`・`lateAntiquity`）と砦には置かない。
- 2D の地図には、小さな四角だけを描く。目立たせる印は付けない（2027-01-01のユーザーの判断）。
- **ライ病院は置かない**。町から約2 km 離れるので、そのためだけに地図を広げることになる（2027-01-02のユーザーの判断）。

## 2. 史料と確かさ

「本文」はページの内容を要約ツールで読んだもので、原文との照合はしていない。

| 事柄 | 内容 | 確かさ |
| --- | --- | --- |
| 年代と地域 | 神聖ローマ帝国の領域では1300年ごろから多数建てられた。フランケンとケルンテンの Bildstock など（[Timmermann 2017 の紹介](https://prod.lsa.umich.edu/histart/people/faculty/achimtim/memory-and-redemption--public-monuments-and-the-making-of-late-m.html)） | 本文（本の紹介文） |
| 数と場所 | ノリッジでは市の管轄の境に約10基。出ていく道沿いが多い（[Norfolk Archaeology 25](https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-3749-1/dissemination/pdf/vol_25/NorfolkArchaeology25_P297_P336.pdf)）。ケンブリッジは少なくとも8基（[VCH](https://prod.british-history.ac.uk/node/57783)） | 本文 |
| 段付きの十字架の寸法 | ノリッジのヘルズドンの十字架。15世紀、台石 0.68 m 角、全高約 4 m（上部は近代の補修）（[Historic England 1018303](https://www.historicengland.org.uk/listing/the-list/list-entry/1018303)） | 本文 |
| Bildstock の寸法 | ハイディングスフェルトの聖ニコラウス門の前。1428年または1432年、高さ 3.45 m、柱 0.42 m 角、上部の幅 0.82 m（[バンベルク大学](https://fis.uni-bamberg.de/bitstreams/0aec12d9-fcc7-4a0c-83da-ad00c9ccbd65/download)） | 本文 |
| 屋根付きの十字架 | 南フランスの croix couverte は多くが14〜15世紀で、道端や町の出口（[Wikimonde](https://wikimonde.com/article/Croix_couverte)）。バレンシアでは街道ごとに1372〜1439年に建ち、一部が屋根付き（[Valencia Bonita](https://www.valenciabonita.es/2015/10/01/la-ruta-de-las-cruces-de-termino-de-valencia/)） | 本文（百科事典・地元の紹介サイト） |
| 町の出入口と道 | カタルーニャでは町の出入口、道や橋のそば、峠に置いた（[Enciclopèdia Catalana](https://www.enciclopedia.cat/lart-gotic-a-catalunya/els-camins-els-ponts-i-les-creus-de-terme)） | 本文 |
| 宗教改革の後 | ウェールズの十字架は1570年ごろから多くが壊された（[Silvester 2013](https://archaeologydataservice.ac.uk/catalogue/adsdata/arch-3493-1/dissemination/162-2013/09_Arch_Camb_162_Silvester_309-337.pdf)） | 本文。ほかの新教の地域へ当てはめたのは【仮定】 |

分からなかったこと: 町の大きさごとの数、門や家並みからのふつうの距離、フランス北部と東方正教の地域の形。1300年より前の十字架の割合も不明。

## 3. 置き方

[roadsideCrosses.ts](../../src/city-editor/renderers/vector/roadsideCrosses.ts) の `roadsideCrosses`。日本の地蔵と同じく**描く時に決め、保存する文書には足さない**。保存済みの都市にもそのまま出る。

- 場所を探す処理は、日本の [waysides.ts](../../src/city-editor/renderers/vector/waysides.ts) と共用する。家・道・川・壁・施設の敷地・畑に重ならない所だけに、道の方を向けて置く。空きが無ければ数を減らす。
- 祠や屋根付きの十字架が入らない所では、段付きの十字架にする。
- 近くの庭の木は除く。

## 4. モデル

原本は [waysides.py](../../assets-src/models/waysides.py)（Blender 5.3.1）。MV と CE で同じものを使い、Low と High は幅・奥行き・高さが同じ。

| モデル | 幅 × 奥行き × 高さ（m） | 三角形 Low / High | 寸法の根拠 |
| --- | --- | --- | --- |
| `wayside-cross` | 1.30 × 1.30 × 4.00 | 244 / 912 | ヘルズドン。下の段は【仮定】 |
| `wayside-shrine` | 0.82 × 0.64 × 3.44 | 390 / 1,294 | ハイディングスフェルト。磔刑の像は【仮定】 |
| `wayside-cross-canopied` | 3.30 × 3.30 × 5.33 | 1,144 / 5,732 | 全て【仮定】 |
