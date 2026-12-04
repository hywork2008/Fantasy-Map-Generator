# 港モデルの地図で、全都市をCE meshlessで生成した成否（2026-12-04）

[ce-meshless-fmg-20261130.md](ce-meshless-fmg-20261130.md) の「次の課題」 burg 24（橋の斜角、FMG側の渡河計画）は、FMG側の港モデル（[fmg-harbour-model.md](../plan/fmg-harbour-model.md)）で渡河の計画を直した（H5、§20〜§24）。保存済みの地図の descriptor には直しが入らないので（§9）、同じ設定・同じ seed で地図を作り直し、全都市を生成して確かめた。

## 入力

| 地図 | 作り方 | 都市 |
| --- | --- | --- |
| world-20261130.fmg（新） | `npm run fmg:small -- <dir> --scope world --start-seed 20261130 --require burg,river-burg,road,sea-port --local-storage settings.json`（settings.json は `{"initialSettlementPattern":"standard"}`） | 611（港町119） |

同じ seed でも、港モデル（`harbourModel`）で町の位置と道が変わるので、11-30 の地図とは別の地図になる（都市数 610 → 611）。burg の番号は11-30の地図と対応しない。

計測: `npm run ce:perf -- <map.fmg> <out.jsonl> --warm --warmup 1 --jobs 6`（Apple M4, Node v24.22.3）。

## 結果

| | r0（作り直した直後） | r2（修正後） |
| --- | --- | --- |
| 生成成功 | 602 / 611（98.5%） | **611 / 611** |
| 橋の斜角（`bridge-skew`）での失敗 | 0 | 0 |
| 港のある港町 | 111 / 113（生成できた港町） | 117 / 119 |
| 未収容人口（全都市） | — | 3,912 / 840,982（0.47%） |
| 未収容が10%を超える都市 | — | 8 |
| 生成時間 中央値 / p95 / 最大 | 250 / 817 / 2,002 ms | 273 / 787 / 1,784 ms（world-r2b） |

r2 の計測は他の処理と重なって全種別が遅く出たため、同じコードで測り直した（world-r2b、出力は r2 と全都市で一致）。

burg 24 の型の失敗（斜角の上限ちょうどの橋）は、新しい地図では起きなかった。

### 失敗の原因と修正

| 件数 (r0) | 原因 | 修正 |
| --- | --- | --- |
| 8（107, 116, 162, 202, 213, 227, 356, 543） | `input: short-path` — descriptor の道路の `path` が空 | FMG: 下記 1 |
| 1（64） | `input: site-center-water` — 町の中心が川の上 | FMG: 下記 2 |

1. **町のセルの対岸で終わる道（`burgRoadProjection.ts`）**: H5 の道の graph は、川が通るセルを岸ごとの節に分ける（§20）。trail には、町のセルの対岸の部分の合流点で終わるもの（町に来ない道）がある（この地図で13本）。descriptor は「町のセルに点がある道」を町に来る道とみなし、セルの中で町に最も近い点から接近路を切り出していた。その点は町から数km離れて描画範囲の外にあり、切り抜くと `path: []` になった。bank graph の道（`geometry: "bankGraph"`）は町の点を正確に通るので、川の道の収束（`riverRoadConvergence`）と同じく、町の点を通る道だけを接近路にする。13本のうち5本は町の点も通る道で、接近路は前と同じ。
2. **水源の町（`burgs-generator.ts` の §21.3 C、`inland`）**: burg 64 は、川 636 の水源のセルの中心にあった。物理の川幅は水源の近くで0に丸まる（乾いた水源、`allowDrySource`）ので、河岸の候補が無く `inland` になり、乾いた陸の探索はセルの中心（川の始点そのもの）を「物理の水面から離れている」として採った。一方 descriptor は川幅を最小 2 m（`RIVER_MIN_WIDTH_M`）にして書き出すので、CE では町の中心が川の上になった。`inland` の乾いた陸の判定に、近くの川の中心線（descriptor と同じ `Rivers.addMeandering` → `cutRiverAtCoast` の線）から Rres + 20 m 離れることを加えた。この地図で動いた町は64だけ（セルの中で約1.2 km）で、そのため道 309・310・314 が引き直され、19・195・466 の出力が変わった。

### 集村の住宅不足（CE、`roadsideBlocks.ts`）

r1（上の2つを直した版）では、集村の未収容が大きく増えていた。11-30 の地図を同じコードで生成すると前回と同じ値（0.47%、10都市）だったので、CE の退行ではなく、新しい地図の道の形によるもの。

| | 未収容人口 | 10%超 | 1本道の村（69）の未収容 |
| --- | --- | --- | --- |
| r1 | 14,007（1.67%） | 34 | 18.2% |
| r2（修正後） | **3,912（0.47%）** | **8** | **3.0%** |

原因: bank graph の道は、町の予約円（Rres）の上に門の点を持ち、角を丸めた点も持つ。トフトの区画は、道を簡略化した弦（`easeToleranceMeters`）に沿って並べ、道が弦から区画の側へはみ出す量（`stray`）だけ前面を下げる。`stray` は道の**頂点**だけで測っていたので、門の点（中心から約74 m）から先の脚が弦から数cmずれていても、区画の範囲に頂点が無ければ0とされた。区画は道の半幅に数cm食い込み、置ける位置がすべて断られて、道の片側がまるごと空になった（burg 161 は人口1,873のうち1,002人が未収容）。区画の範囲で切った各脚の両端でも測るようにした（`roadStray`）。burg 161 は門の点を除いた入力と同じ結果（503人未収容、§5.6 の1本道の上限）になる。

この修正は11-30の地図の集村242都市の出力も変える（家の数の差 −2〜+13）。未収容人口はすべての都市で同じ。

回帰テスト: `burgRoadProjection.test.ts`（対岸で終わる bank graph の道を接近路にしない）、`roadsideBlocks.test.ts`（門の点のある直線の道で両側に区画を並べる）。どちらも修正前のコードで失敗する。`src/city-editor/generators/vector`・`burgage`・`src/services`・`src/generators` のテストで失敗する62件は、変更の前後で同じ（既存の失敗）。

## 残り

| 項目 | burg | 見立て |
| --- | --- | --- |
| 港が置けない（`harbor-no-shore`） | 6 Champiervil（首都、市壁あり、海岸まで186 m） | 町と海の間が畑のままで、港区画が置かれていない |
| 〃 | 82 Hrimaro（町、市壁あり、幅2 kmの川 173 の岸） | 市壁の外の空地が岸まで掛かり、港の岸が取れない |
| 未収容が10%を超える | 110, 161, 188, 197, 211, 376, 507, 576 | 161 は1本道の上限（§5.6）。ほかの7都市はすべて市壁のある村・町（`burgage / round`、`compact-medium / round`）で、r1 と同じ値。11-30の地図でも市壁のある村の3都市が10%を超えている |
| `bridge-unavailable` の警告 | 57, 150, 255, 576, 591, 595 | 11-30の地図でも6件。今回の変更とは別 |

## 全量出力（Git管理外 `docs/analytics/raw/ce-meshless-20261204/`）

| ファイル | SHA-256 |
| --- | --- |
| world-20261130-r0.fmg（作り直した直後、burg 64 の修正前） | 245f6a8772e487bf58e496f5a55a517eaf3cb7f67f722b2c12851173578c75c8 |
| world-20261130.fmg（burg 64 の修正後） | c004eb7e1197239902d288c22bedcc8c764b4849b75533a94827cc0a81942ec3 |
| world-r0.jsonl | 66c70c1042c0a627fc21ff53cb2ca19fdf29e9f9714cc28bc78437391ff7230e |
| world-r1.jsonl（FMGの2つの修正後） | 928a86f48b65b6c90ecfa478850df28fcd37affe6d77eaa01b22082645643499 |
| world-r2.jsonl（集村の修正後） | 0dd14df34b3b8b24ed6206a7cf8a9212bc4c4a9eace2a2af54ecf139d76241de |
| world-r2b.jsonl（r2 の測り直し） | 22ae907520dcc59da79631db09cc1ad655cbf5eb1ecdcbd1552b9016becbacab |
| oldmap-now.jsonl（11-30の地図、集村の修正前） | aadca80fd749ede6373adf0477b245cd6123a8fbccca6a5e7d05b6fd9e3f0079 |
| oldmap-r2.jsonl（11-30の地図、集村の修正後） | 82458b177db74a440e8d321044c7ca2de769e6184f9c5feaf5ab332595fdc1b2 |
