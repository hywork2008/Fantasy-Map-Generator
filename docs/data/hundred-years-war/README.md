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

## 国境も取り込む使い方

国境は Cliopatria（CC BY 4.0）から 1 年分を切り出して使う。元のデータも切り出した結果も、ここには置いていない。

1. [Cliopatria v0.2.2](https://github.com/Seshat-Global-History-Databank/cliopatria/tree/v0.2.2) の `cliopatria.geojson.zip`（47 MB）を取得して展開する。
2. `node scripts/buildHundredYearsWarBorders.mjs <cliopatria.geojson> --year 1337` を実行する。結果は Git 管理外の `docs/analytics/raw/hundred-years-war/borders-1337.geojson` に出る。1454 年も同じように作れる。
3. 標高地図 `europe`、時代「中世後期」、同じ年、文化の組「ヨーロッパ」（`culturesSet: "european"`）、文化の数 15 で地図を作る。
4. Tools の「GeoJSON を取り込む」でそのファイルを選ぶ。続けて年表の画面が開く。

補正は次の表で行う。

| ファイル | 内容 |
| :--- | :--- |
| [`polities.csv`](./polities.csv) | Cliopatria の国ごとの補正。表示する名前、宗主（`member_of`。`-` は無し）、首都、文化。`from_year`・`to_year` はその行を使う年で、空なら全ての年 |
| [`seats.csv`](./seats.csv) | 年表に出ない首都と主要都市。座標は Wikidata（CC0 1.0） |
| [`relations.csv`](./relations.csv) | 出典を確かめた 2 国の関係。無い組は中立になる |

首都が国の図形から 50 km を超えて離れている時や、その年に無い国を `relations.csv` が指す時は、スクリプトが止まる。文化の名前は FMG の架空の文化（`Angshire` は英語、`Luari` はフランス語など）で、地図に同じ名前の文化が無いと使われない。

### 国境の限界

- Cliopatria の名前には、場所と合わないものがある。1337 年の `Kingdom of Arles` はブルゴーニュ公領、`Earldom of Desmond` はアルスター、1454 年の `Kalmar Union` はデンマークとノルウェー、`House of Oldenburg` はスウェーデンの位置にある。位置を確かめて名前を直した。
- 神聖ローマ帝国の小国は 1 つの国にまとまっている。トリーアの図形は、史実に無いニュルンベルクの周りを含む。
- ガスコーニュは、イングランドの飛び地として入っている。カスティヨンはペリゴールに入る。
- 都市の人口は入れていない。自由に使える史料を選んでいないためで、ロンドンやパリも生成された値になる。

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
