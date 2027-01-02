# メッシュなし CE の日本の都市の地蔵と稲荷

作成: 2027-01-02
状態: 実装済み（ユーザーの依頼、2027-01-02）。数・割合・寸法・場所の細部は Claude の仮定で、ユーザーの確認待ち。
対象: メッシュなし CE。区画の文化圏（`plotRegion`）が日本で、住宅の様式が `japanese` の都市。2D の地図と3D表示。
関連: [ce-meshless-japanese-shrines.md](ce-meshless-japanese-shrines.md)（総鎮守）、[ce-meshless-japanese-privies.md](ce-meshless-japanese-privies.md)（同じく描く時に決める建物）、[ce-japanese-town-models.md](ce-japanese-town-models.md)

## 1. 結論

| もの | 場所 | 数【仮定】 |
| --- | --- | --- |
| 地蔵（石仏1体、または小さな堂） | 道が家並みを出る所。残りは辻 | 450人に1つ、最大12。互いに 90 m 以上離す。村にも1つ以上 |
| 六地蔵 | 寺の門の内側。村の堂では1体。寺内町の中心の寺には置かない | 寺に1組 |
| 稲荷の小社と鳥居 | 通りに面した空き地 | 900人に1つ、最大8。300人から。村には置かない |
| 屋敷の稲荷（小社だけ） | 武家屋敷・都の屋敷の裏の隅 | 屋敷の 12%、1600年から（`maritimeEra` 以降）は 35% |
| 稲荷神社（境内と木立を持つ社） | 町の端。約13 × 15 m から | 1,000人を超える町に1社。6,000人ほどから、3,000人ごとに1社 |

- 地蔵の赤いよだれかけと、稲荷の前の石の狐は、`maritimeEra` 以降だけに出す。それより前の史料を見つけられなかったため。
- 2D の地図には、ほかの小屋と同じ小さな四角だけを描く。目立たせる印は付けない（2027-01-01のユーザーの判断）。

## 2. 史料と確かさ

| 事柄 | 内容 | 確かさ |
| --- | --- | --- |
| 石の地蔵の年代 | 永禄4年（1561）銘の地蔵立像がある（[高砂市](https://www.city.takasago.lg.jp/material/files/group/25/20090609-100152.pdf)）。六地蔵は室町時代後期に盛んに造られ、佐賀には文明16年（1484）の銘がある（[佐賀市](https://www.city.saga.lg.jp/material/files/group/63/s26052_20101216043505.pdf)） | 検索結果の要約だけ |
| 町の端の地蔵 | 京都の町では、町の両端の木戸の手前、隣町との境の近くに地蔵の祠があった。村境の賽の神に近いとする（[山路興造](https://kyo-tsunagu.city.kyoto.lg.jp/jizo/jizo-column/jizo-column001/)） | ページを読んだ。時代は明治以前とだけあり、戦国期へ当てはめたのは【仮定】 |
| 辻の地蔵 | 火事が多く、辻々に火除けの地蔵を置いた（[鷲頭雅浩](https://kyo-tsunagu.city.kyoto.lg.jp/jizo/jizo-column/jizo-column006/)） | ページを読んだ。木戸の話は江戸時代と明記。辻の年代は書かれていない |
| 稲荷の広がり | 中世に商工業が発展すると、農村だけでなく商人や武士の間でも稲荷社が建てられた（[稲荷神の記事の英訳](https://www.japanesewiki.com/Shinto/the%20god%20Inari.html)） | 百科事典の記事だけ。1500年ごろの数は不明 |
| 江戸の稲荷 | 江戸の神社110社の約4割が稲荷（[篠田ほか](https://www.jstage.jst.go.jp/article/journalhs2004/23/0/23_0_157/_pdf)） | 本文を読んだ。江戸時代の創建も含む |
| 石の狐 | 見つかった例は江戸後期（19世紀）の一対（[江戸東京博物館](https://www.edohakuarchives.jp/detail-261361.html)） | 検索結果の要約だけ |
| よだれかけ | いつ始まったかを述べる資料は見つからなかった | 不明。江戸期からとしたのは【仮定】 |

寺の門の内側に六地蔵を置くこと、武家屋敷の稲荷の割合、石仏を納める堂の形も【仮定】。

## 3. 置き方

- **道端と屋敷**（[waysides.ts](../../src/city-editor/renderers/vector/waysides.ts) の `townWaysides`）: 便所や庭の木と同じく**描く時に決め、保存する文書には足さない**。保存済みの都市にもそのまま出る。家・道・川・塀・施設の敷地・畑に重ならない所だけに置き、空きが無ければ数を減らす。地蔵は家の庭の角に立ってもよいが、稲荷の小社は空き地だけに置く。庭の木が近い時は、その木を除く。
- **寺と稲荷神社の境内**（[japaneseModels.ts](../../src/city-editor/renderers/vector/japaneseModels.ts) の `precinct`）: 六地蔵は門の脇で塀を背にする。稲荷神社は鳥居を1.5 m おきに最大3つ重ねる。
- **稲荷神社の施設**（[japaneseFacilities.ts](../../src/city-editor/generators/japaneseFacilities.ts) の `hall:inari`）: 今までの町の小さな社（`hall:shrine`）を稲荷に替え、1,000人を超える町には必ず1社置く。施設が1つ増えるので、約4,500人までの町を作り直すと以前と違う町になる。保存済みの都市の小さな社は、普通の社のまま。

## 4. モデル

原本は [waysides.py](../../assets-src/japanese-town/waysides.py)。稲荷の小社（`jp.inari`）、石の狐（`jp.foxes`）、地蔵（`jp.jizo.single`・`six`・`hall` と、よだれかけの付く `-bib`）の8個。鳥居は `jp.torii` を縮めて使う。合計は約29.2 MiB で、上限（`JAPANESE_TOWN_FILES_LIMIT_BYTES`）を 29 MiB から 30 MiB に上げた。
