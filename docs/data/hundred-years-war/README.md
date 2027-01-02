# 百年戦争の出来事

百年戦争（1337〜1453 年）の会戦・包囲・休戦・条約などを、1 件 1 行で並べた編集カタログである。[european-wars.csv](../european-wars-medieval-early-modern/european-wars.csv) の `EW-025` の中身にあたる。FMG の Relations history ダイアログに入れる年表の元にする（[geojson-importer.md](../../plan/geojson-importer.md) §4.4、§4.5）。

- 出来事：[`events.csv`](./events.csv)（48 件）
- 国・町・局面の名前と座標：[`states.csv`](./states.csv)、[`towns.csv`](./towns.csv)（座標は Wikidata）、[`phases.csv`](./phases.csv)
- 出典：[`sources.csv`](./sources.csv)
- FMG が読むファイル：[`hundred-years-war.geojson`](./hundred-years-war.geojson)。手で直さず、CSV を直して `node scripts/buildHundredYearsWarChronicle.mjs` で作り直す。

## 使い方

1. 標高地図 `europe`、時代「中世後期」で地図を作る。年は、全ての出来事を過去の年表として見るなら 1454、開戦から時間を進めるなら 1337 にする。
2. Tools の Relations history（関係史）を開き、「読み込む」で `hundred-years-war.geojson` を選ぶ。
3. フランス、イングランドなどに、地図のどの国を当てるかを選んで取り込む。

地図の日付より後の出来事は予定として地図に保存され、時間を進めるとその日に年表へ加わる。開戦・休戦・条約の日には、`relation_after` のとおりに 2 国の関係も変わる。軍隊・人口・領土は変わらない。月までしか分からない出来事は、その月の 1 日に起こる。

## 国境と都市も取り込む使い方

1337 年と 1454 年のヨーロッパの国境・都市・人口・外交関係・年表を、それぞれ 1 つのファイルにまとめてある。

1. 標高地図 `europe`、時代「中世後期」、年 1337（または 1454）、文化の組「ヨーロッパ」（`culturesSet: "european"`）、文化の数 15 で地図を作る。
2. Tools の「GeoJSON を取り込む」で [`borders-1337.geojson`](./borders-1337.geojson)（または [`borders-1454.geojson`](./borders-1454.geojson)）を選ぶ。続けて年表の画面が開く。

### ライセンス

国境は Cliopatria v0.2.2（Seshat Global History Databank、[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)）を加工したもので、この 2 つのファイルも CC BY 4.0 で配布する。加工の内容は、1 年分の抽出、地図の範囲外の図形の除去、座標を小数 3 桁に丸めたこと、国名・宗主の補正と図形の統合である。都市の座標は Wikidata、人口は下の 2 つのデータで、どれも CC0 1.0。

### 作り直す

手で直さず、CSV を直してから作り直す。元のデータは [Cliopatria v0.2.2](https://github.com/Seshat-Global-History-Databank/cliopatria/tree/v0.2.2) の `cliopatria.geojson.zip`（47 MB）で、ここには置いていない。

`node scripts/buildHundredYearsWarBorders.mjs <cliopatria.geojson> --year 1337`

`--year 1454` で 1454 年も作れる。

補正は次の表で行う。

| ファイル | 内容 |
| :--- | :--- |
| [`polities.csv`](./polities.csv) | Cliopatria の国ごとの補正。表示する名前、宗主（`member_of`。`-` は無し）、首都、文化。`from_year`・`to_year` はその行を使う年で、空なら全ての年 |
| [`seats.csv`](./seats.csv) | 年表に出ない首都と主要都市。座標は Wikidata（CC0 1.0） |
| [`populations.csv`](./populations.csv) | 都市の人口（人）。130 都市・393 件。`nature` が空なら史料の値、`proxied` は面積などからの推定、`imputed` は統計的な補完、`editorial` はこのプロジェクトの推定 |
| [`relations.csv`](./relations.csv) | 出典を確かめた 2 国の関係。無い組は中立になる |

首都が国の図形から 50 km を超えて離れている時や、その年に無い国を `relations.csv` が指す時は、スクリプトが止まる。文化の名前は FMG の架空の文化（`Angshire` は英語、`Luari` はフランス語など）で、地図に同じ名前の文化が無いと使われない。

### 国境の限界

- Cliopatria の名前には、場所と合わないものがある。1337 年の `Kingdom of Arles` はブルゴーニュ公領、`Earldom of Desmond` はアルスター、1454 年の `Kalmar Union` はデンマークとノルウェー、`House of Oldenburg` はスウェーデンの位置にある。位置を確かめて名前を直した。
- 神聖ローマ帝国の小国は 1 つの国にまとまっている。トリーアの図形は、史実に無いニュルンベルクの周りを含む。
- ガスコーニュは、イングランドの飛び地として入っている。カスティヨンはペリゴールに入る。
- 27 都市は人口の値が無く、地図が生成した値になる。
- 取り込むと、その地図の集落の成長（`ruralUrbanMigration`。新しい地図での既定は `independent`）が `megacity` になる。大都市の人口を農村からの移民で保つためで、取り込みのダイアログの「大都市の人口を移民で保つ」を外せば変わらない。

### 人口

- 主に Buringh（`BURINGH-2020`）を使い、パリ・アンカラ・ブルサ・トレビゾンド・チュニス・トレムセンは Bosker ほか（`BOSKER-2013`）を使う。後者の 0 は「5,000 人未満か不明」なので、取り込まない。
- パリは 2 つのデータで 7.5 万人と 25 万人（1300 年）に分かれる。1328 年の戸数（61,098 戸）と合う 25 万人を選んだ。
- 1347 年までは 1300 年の値を使う。黒死病の前なので、1400 年との間を取らない。1348〜1400 年は 1400 年の値、その後は前後の値の間を一定の率で補う。
- コンスタンティノープルは、1453 年の約 5 万人と 1478 年の約 8 万人を足した。
- フィレンツェは、課税調査（カタストなど）の 1427・1459・1469 年の数を足した。1454 年は約 3.7 万人になる。Buringh の 1400 年と 1500 年はどちらも 5.5 万人で、15 世紀の低迷が表れない。
- **1300 年のフィレンツェ（9.5 万人）も、史料の値ではなく推定**（`EDITORIAL-FLORENCE`）。Buringh は面積などから 6.5 万人、Munro の講義資料は 12 万人とし、分かれている。1427 年の調査の数が約 6 割減になる値にした。
- **1450 年のパリ（10 万人）は、史料の値ではなく推定**（`EDITORIAL-PARIS`）。Bosker ほかは 1400 年も 1500 年も 20 万人で、15 世紀前半の減少が表れない。そこで、大きく減ったまま戻らなかったフィレンツェにならい、25 万人の約 6 割減とした。1454 年は約 10.6 万人になる。Buringh の系統なら約 7.3 万人だが、1337 年の 25 万人とつながらない。

## 列

| 列 | 意味 |
| :--- | :--- |
| `event_id` / `war_id` | `date` の順の番号と、戦争のカタログの番号 |
| `phase` | `edwardian`（1337〜1360 年）、`caroline`（1364〜1389 年）、`lancastrian`（1415〜1453 年） |
| `start_date` / `date` | 始まった日と、出来事の日。包囲と騎行は終わった日を `date` に書く。1 日で終わったものは `start_date` が空 |
| `date_precision` | `day` または `month`。`month` の時、`date` は年と月だけ |
| `kind` | `war_start`、`battle`、`siege`、`campaign`、`truce`、`treaty`、`political` |
| `from_key` / `to_key` | 動いた側と相手の国。勝った側ではない |
| `place` / `lon` / `lat` | 場所と WGS84 の座標。確かめていない座標は空 |
| `to_burg_key` | 地図で指す町。会戦地に町が無い時は近くの町を編集で選んだ |
| `relation_after` | この出来事の後の 2 国の関係。変えない時は空 |
| `text_ja` / `text_en` | 年表に出す文。独自に書いた |
| `date_check` | `both`：Wikipedia と Wikidata が一致。`wikipedia_only`：記事だけで確認。`conflict`：食い違いがあり、`notes` に選んだ理由を書いた |

## 日付

当時のユリウス暦の日付をそのまま書いた。FMG の暦はグレゴリオ暦のうるう年で進むが、換算しない。「1346 年 8 月 26 日のクレシー」を、ゲーム内の同じ月日に起こすためである。

## 限界

- 出典は概説（英語版 Wikipedia の版を固定したもの）と Wikidata で、史料や専門書には当たっていない。
- 全ての会戦の一覧ではない。1350 年代のブルターニュ、1370 年代の城の奪回、1449〜1451 年のノルマンディーとギュイエンヌの多くの開城は省いた。
- 兵数と死傷者は載せない。
- 王太子派とパリの宮廷は、どちらも `france` とした。1420〜1435 年の二重の王権は表せない。
- `relation_after` は年表のための編集で、英仏の関係を中心に付けた。スコットランド、カスティーリャ、ナバラとの講和は載せていないので、それらの国とは一度 `Enemy` になると戻らない。
