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
