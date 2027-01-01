# メッシュなし CE の日本の町と村の3Dモデル（Blender）

作成: 2027-01-01
状態: 実装済み。見た目と、作る建物の選び方は Claude の案で、ユーザーの確認待ち。
対象: メッシュなし CE の3D表示。区画の文化圏（`plotRegion`）が日本で、住宅の様式が `japanese`（自動の時の既定）の都市。
関連: [ce-meshless-japanese-plot-patterns.md](ce-meshless-japanese-plot-patterns.md) §6.1（簡易形状）、[ce-meshless-fort-interior-facilities.md](ce-meshless-fort-interior-facilities.md) §9（日本の城）、[house-kit.md](house-kit.md)

## 1. 目的と結論

日本の区画の家・店・寺社は、箱に屋根を載せた簡易形状だった。これを Blender のスクリプトで作ったモデル61個に替えた。

- 日本の区画の家は、どれもほぼ正確な長方形だった（7つの区画で直角からのずれの中央値は 0°）。そのため、歪んだ区画に合わせて部品を組むキット（[house-kit.md](house-kit.md)）は使わず、**建物を丸ごと作り、区画の大きさに伸縮して置く**。
- 家は遠近を問わず全てモデルで描く。簡易形状は、モデルの読み込みが終わるまでの間と、長方形でない家（町ごとに0〜4軒）にだけ残る。

## 2. モデル

作り方は城の部品と同じで、スクリプトが原本である（`.blend` は置かない）。`npm run assets:japanese-town` で作り直す（約40秒。1つだけなら `-- --part jp.manor.a`）。

| 種類（`kind`） | 数 | 内容 |
| --- | --- | --- |
| `town-house` | 12 | 間口 3.8〜9.2 m の独立した町家。石置きの板屋根、土壁と柱・貫、格子、蔀、暖簾。平入りと妻入り |
| `row-house` | 12 | 隣と接する町家。側面に窓と軒の出が無い。一部は境の壁を屋根の上に上げる（うだつ） |
| `long-house` | 4 | 町人の裏長屋。3世帯と4世帯（[ce-meshless-japanese-town-composition.md](ce-meshless-japanese-town-composition.md)） |
| `shop` | 7 | 店・魚屋・紺屋・機織・檜物師・塗師・研師。見世棚の品、干した布、桶で職を見分ける |
| `farmhouse`・`headman-house` | 4・1 | 茅葺きの農家（寄棟と、煙出しの妻を持つ形）と、縁のある有力者の家 |
| `manor` | 1 | 城下町の武家屋敷の主屋。こけら葺きの入母屋、縁、車寄せ |
| `farm-shed`・`town-shed` | 3・4 | 納屋・板倉、土蔵・厩・長屋 |
| `forge`・`brewery`・`tannery`・`inn`・`meeting-hall` | 各1 | 鍛冶（鋳物師も使う）・酒屋・皮の作業場・旅籠・会所 |
| `temple`・`town-temple`・`village-temple`・`head-temple`・`shrine` | 各1 | 檜皮葺きと瓦葺きの本堂、茅葺きの村の堂、寺内町の中心の寺、流造の社 |
| `main-shrine`・`worship-hall` | 各1 | 町の総鎮守の三間の社殿と、その前の拝殿（[ce-meshless-japanese-shrines.md](ce-meshless-japanese-shrines.md)） |
| `gate`・`belfry`・`precinct-wall`・`lantern`・`torii`・`shrine-fence`・`well` | 各1 | 寺の門・鐘楼・築地塀・石灯籠、鳥居・玉垣、屋根付きの井戸 |

- 参考にしたのは、洛中洛外図の町家、一乗谷の復元町並、箱木家・古井家の低い軒。**個々の寸法と細部は【仮定】**で、実測図との照合はしていない。
- 材木は1本ごとに明るさと色味を変え、単色に見えないようにした。板屋根・板壁・土壁・檜皮は新しい絵（各2 m 四方）で、石・茅・瓦・漆喰は城の、木は市壁の絵を使う。
- 3段階の細かさを持つ。三角形は、家で近景 約2,200〜8,900、中景 約930〜2,800、遠景 200前後。
- ファイルは全部で約21.4 MB（上限 22 MB をテストで見る）。都市が読むのは使う分だけである。

| 場所 | 役割 |
| --- | --- |
| [assets-src/japanese-town](../../assets-src/japanese-town) | `carpentry.py`（壁・建具・屋根）、`houses.py`、`halls.py`、`catalogue.py`（一覧と寸法）、`town_surfaces.py`（絵）、`build.py` |
| [part_export.py](../../assets-src/fort-facilities/part_export.py) | 部品を書き出す処理。城の `build.py` から分けて共用にした（城の部品を作り直しても同じファイルになることを確かめた） |
| [japaneseTownManifest.ts](../../src/buildings/japanese/japaneseTownManifest.ts) | 一覧と、大きさ・職からモデルを選ぶ `fittedJapanesePart` |
| [japaneseModels.ts](../../src/city-editor/renderers/vector/japaneseModels.ts) | 家・施設ごとの種類、向き、伸縮、寺社の境内の並べ方 |
| [japaneseTownMeshes.ts](../../src/city3d/three/japaneseTownMeshes.ts) | 読み込みと描画。同じモデルをまとめて描き、カメラからの距離（55 m・170 m）で細かさを替える |
| [japaneseLayers.ts](../../src/city-editor/renderers/vector/scene/japaneseLayers.ts) | 3D表示の層。読み込みが終わるまでは簡易形状を出す |

MV では「Japanese town and village (Blender)」に1つずつ載せた。

## 3. 置き方

- **種類**: 住む人のいない建物は、村では納屋、町では蔵・厩・長屋。村の長さ 9.8 m 以上の家は有力者の家。城下町の 10.5 × 6.5 m 以上の家は武家屋敷。隣と壁を共有する家は `row-house`。
- **大きさ**: 間口と奥行の比が一番近いものを選び、区画に合わせて伸縮する。7つの町では、間口の伸縮は5〜95%で 0.86〜1.22 倍。差の小さい候補からは家ごとに選び、高さと明るさも少し変える。
- **向き**: 町家と店は入口のある辺を通りに向ける。農家と武家屋敷は、長い辺のうち入口に近い側を庭に向ける。
- **境内**: 寺の敷地の縁に築地塀を回し、道の入る所に門、空きがあれば鐘楼を置く。社には鳥居・玉垣・木立を置き、町の総鎮守には拝殿も建てる（[ce-meshless-japanese-shrines.md](ce-meshless-japanese-shrines.md)）。敷地が狭い時、寺には何も置かない。保存する文書には足していない。
- 住宅の様式を手で日本以外にした都市と、ヨーロッパの区画で様式だけ日本にした都市は、今までの描き方のまま。

## 4. 確認（2027-01-01）

- 7つの区画と、起伏のある村・町を実際の3D表示で見た。確かめる台は `temp/jp-houses/`（Git 管理外。`towns.mts` で町を作り、`shoot.mjs` で撮る）。
- 最初は家が通りに背を向けていたのを見つけて直した。
- 家をクリックすると、その家だけが選ばれて枠が付く。今まで、まとめて描く家は同じモデル全部に枠が付く作りだったので、1軒だけにした。
- **描画の時間**（1600 × 900、家 約3,130棟の短冊型の町、建物を出した時と消した時を交互に測った中央値。この Mac での値）:

| 見方 | 建物なし | モデル | 簡易形状 |
| --- | --- | --- | --- |
| 全景（300 m） | 9.6 ms | 13.0 ms | 9.3 ms |
| 近く（60 m） | 9.9 ms | 17.0 ms | 9.3 ms |

## 5. 残ること

- 区画を仕切る塀・生け垣・武家屋敷の土塁・惣構の木戸は、単色の簡易な形のまま（碁盤目の都の塀だけは [ce-meshless-japanese-capital-town.md](ce-meshless-japanese-capital-town.md) で作った）。隣のモデルと比べて粗さが目立つ。
- 起伏のある土地では、遠くから低い角度で見ると、地面が建物の足元に少しかぶさって見える。地面の描き方によるもので、ほかの建物でも起きる。
- 寺内町などの公共の水場（`publicBasin`）は、西洋の石の水盤のまま。
- 2階建ての町家、山村・漁村の家、地方ごとの民家の違いは作っていない。
