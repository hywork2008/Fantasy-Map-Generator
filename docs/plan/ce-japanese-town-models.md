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
| `pagoda` | 2 | 五重塔と三重塔（[ce-meshless-japanese-pagodas.md](ce-meshless-japanese-pagodas.md)） |
| `privy`・`shared-privy`・`tosu` | 3・2・2 | 厠・長屋の共同便所・寺の東司（[ce-meshless-japanese-privies.md](ce-meshless-japanese-privies.md)） |
| `gate`・`belfry`・`precinct-wall`・`lantern`・`torii`・`shrine-fence`・`well` | 各1 | 寺の門・鐘楼・築地塀・石灯籠、鳥居・玉垣、屋根付きの井戸 |

- 参考にしたのは、洛中洛外図の町家、一乗谷の復元町並、箱木家・古井家の低い軒。**個々の寸法と細部は【仮定】**で、実測図との照合はしていない。
- 材木は1本ごとに明るさと色味を変え、単色に見えないようにした。板屋根・板壁・土壁・檜皮は新しい絵（各2 m 四方）で、石・茅・瓦・漆喰は城の、木は市壁の絵を使う。
- 3段階の細かさを持つ。三角形は、家で近景 約2,200〜8,900、中景 約930〜2,800、遠景 200前後。
- ファイルは全部で約28.4 MiB（上限 29 MiB をテストで見る。便所を足した時に 26 MiB から上げた）。都市が読むのは使う分だけである。

| 場所 | 役割 |
| --- | --- |
| [assets-src/japanese-town](../../assets-src/japanese-town) | `carpentry.py`（壁・建具・屋根）、`houses.py`、`halls.py`、`pagodas.py`（塔）、`privies.py`（便所）、`catalogue.py`（一覧と寸法）、`town_surfaces.py`（絵）、`build.py` |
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

- 短冊型の町などの区画の塀、環濠の村の外周の土居、惣構の木戸は、単色の簡易な形のまま（碁盤目の都の塀は [ce-meshless-japanese-capital-town.md](ce-meshless-japanese-capital-town.md)、生け垣は §6 で作った）。隣のモデルと比べて粗さが目立つ。
- 起伏のある土地では、遠くから低い角度で見ると、地面が建物の足元に少しかぶさって見える。地面の描き方によるもので、ほかの建物でも起きる。
- 2階建ての町家、山村・漁村の家、地方ごとの民家の違いは作っていない。

## 6. 生け垣（2027-01-01）

**武家屋敷の囲いは、同日中に生け垣から土塀へ替えた**（ユーザーの決定。根拠と寸法は [ce-meshless-japanese-castle-town-review.md](ce-meshless-japanese-castle-town-review.md) §3.1）。環濠の村の生け垣も、同日中に柴垣（`jp.plot-fence.brush`）へ替えた（[ce-meshless-japanese-patterns-review.md](ce-meshless-japanese-patterns-review.md)）。下の表と寸法は、CE では使わなくなったモデルの記録である。

城下町の武家屋敷と、環濠の村の屋敷の囲いは、単色の箱だった。これを刈り込んだ生け垣のモデル8個に替えた。

| 場所 | 囲い（`PLOT_ENCLOSURES`） | 3D のモデル |
| --- | --- | --- |
| 城下町型（`jp-castle-town`）の武家屋敷 | 土塁（`earthwork`）。幅 1.6 m | `bank`。高さ 0.36 m の低い土手の上の生け垣。全体の高さ 1.75 m |
| 環濠の村（`jp-moated-village`）の屋敷の間 | 生け垣（`hedge`） | `plain`。地面に直接立つ。幅 約0.7 m、高さ 1.35 m |

- **武家屋敷は、土塁だけの囲いを、土手の上の生け垣に読み替えた。** 依頼の画面の緑の箱は、データでは土塁である。弘前や角館の武家屋敷のように、低い土手や石垣に生け垣を立てる例にならった。寸法は【仮定】。2D の地図の描き方と、保存する文書は変えていない。
- **木の種類**: マサキやカシのような常緑の葉。季節で色を変えない。
- **部品**（[hedges.py](../../assets-src/japanese-town/hedges.py)）: それぞれ、6 m が2種・2 m が1種（`hedge`）と、端（`hedge-end`）。6 m の部品は両端の断面が同じなので、どの順でも、前後を返してもつながる。角は、端の部品を2つ重ねて作る。
- **葉の絵**: `ikegaki`（2 m 四方）。その上に、表面から出る葉の房を立体で足し、輪郭が直線に見えないようにした。
- **三角形**: 6 m で、近景 約3,700〜5,000、中景 約720〜930、遠景 10〜20。
- **置き方**（[plotEnclosures.ts](../../src/city-editor/renderers/vector/plotEnclosures.ts) の `plotEnclosures`）: 隣り合う屋敷は境の1本を共有し、ほかは自分の区画の内側に置く。武家屋敷は表の中央を 3.5 m 開ける。村の屋敷は表に置かない。施設の敷地と、村では家の所にも置かない。
- **坂**: 部品を地面の傾きに合わせて斜めにずらす（`slope`）。幹と葉は垂直のまま。
- **確認**: 城下町 3,000人・15,000人、起伏のある城下町 3,000人、環濠の村 360人で、家との重なりは 0。道との重なりは、3,000人の城下町の調べた点 約24,000 のうち 16（直角でない角）で、ほかは 0。
- **描画の時間**（15,000人の城下町、生け垣の部品 約7,100個、1600 × 900、生け垣を出した時と消した時の中央値。この Mac での値）: 近く（60 m）で 17.8 ms と 17.4 ms、全景（300 m）で 11.6 ms と 11.4 ms。
- ヨーロッパの区画には生け垣が無い（境は塀）。農地の生け垣（`boundaryKind: "hedge"`）は別の描き方で、変えていない。
