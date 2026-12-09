# CS インポート差分検証ループ手順書（`cs:loop` / `ce:generate` / `ce:server`）

ブラウザを使わずに CE meshless（`VectorCityDocument`）の都市を生成し、CS（City Simulator：`src/city-simulator/`）へインポートした際の道路・河川・施設の差分を自動検出して、CS（または必要時 CE）を継続的に改善するための手順書です。

---

## 1. クイックスタート

```bash
# 1. ランダムな 10 都市を連続生成し、CS インポートを検証（差分があれば exit 1＆JSON 自動保存）
npm run cs:loop -- --count 10 --strict

# 2. 特定のパラメータで 1 都市を生成・保存して検証
npm run ce:generate -- --out temp/city.json --population 3000 --wall ellipse --rivers through --verify

# 3. 既存の VectorCityDocument JSON を CS 検証
npm run cs:verify -- temp/city.json --strict

# 4. 機械可読な JSON レポートを取得（AI 解析向け）
npm run cs:verify -- temp/city.json --json
```

---

## 2. 関連ファイルと npm スクリプト

| npm スクリプト | 実体 | 役割 |
| --- | --- | --- |
| `npm run cs:loop` | [scripts/ce-cs-loop.ts](../../scripts/ce-cs-loop.ts) | 複数都市の連続生成・CS 検証・差分 JSON の自動保存 |
| `npm run ce:generate` | [scripts/ce-cs-loop.ts](../../scripts/ce-cs-loop.ts) | 単発生成（`--count 1` 既定） |
| `npm run cs:verify` | [scripts/verify-cs-import.ts](../../scripts/verify-cs-import.ts) | 既存 JSON に対する CS インポート忠実度検証 |
| `npm run ce:server` | [scripts/ceCsServer.mts](../../scripts/ceCsServer.mts) | 生成・JSON ダウンロード・検証を行う REST API サーバー |

- 共通生成モジュール: [scripts/lib/ceVectorGenerator.ts](../../scripts/lib/ceVectorGenerator.ts)（`generateCeMeshlessCity`）
- Node 用 Vite ローダー: [scripts/lib/rawLoader.mts](../../scripts/lib/rawLoader.mts)（`?raw` と `import.meta.glob` を Node/`tsx` 上で解決）
- 検証コア: [src/city-simulator/core/ceImportVerify.ts](../../src/city-simulator/core/ceImportVerify.ts)（`verifyCeImportFidelity`）
- CS インポート本体: [src/city-simulator/core/ceImport.ts](../../src/city-simulator/core/ceImport.ts)（`importVectorCityDocument`）

---

## 3. CLI オプション一覧（`cs:loop` / `ce:generate`）

都市構造パラメータは **未指定の項目のみシード付き乱数で自動決定** されます。一部を固定して残りをランダムにすることも可能です。

| オプション | 値 | 未指定時の既定 |
| --- | --- | --- |
| `--seed <str>` | 任意のシード文字列（`--count > 1` では `-1`, `-2`, ... を自動付与） | ランダム 8 桁 hex |
| `--group <name\|mixed>` | FMG の集落の種類（`settlementGroup`）: `capital` / `city` / `town` / `fort` / `monastery` / `caravanserai` / `trading_post` / `village` / `hamlet`、または `mixed`（シードごとに 1 種をランダムに選ぶ）。指定時は CE の「Generate city」と同じ経路（`vectorCityRequest` → `dispatchVectorGeneration`）で生成し、市壁・城・区画パターンは種類の規則が決める | 指定なし（従来どおり種類なしで都市・農村エンジンを直接呼ぶ） |
| `--population <n>` | 目標人口（例: `2500`） | 800〜6,000（100 刻みランダム）。`--group` 指定時はその種類の人口帯（例: `fort` 50〜1,000、`hamlet` 20〜100） |
| `--period <id>` | `earlyMedieval` / `highMedieval` / `lateMedieval` / `ageOfExploration` / `enlightenment` | ランダム |
| `--wall <shape>` | `none` / `ellipse` / `rectangle` / `polygon` / `bastioned` | ランダム |
| `--rivers <list\|none>` | `through` / `bend` / `fork` / `confluence`（カンマ区切り）または `none` | ランダム |
| `--coast <kind>` | `none` / `bay` / `straight` / `peninsula` | ランダム |
| `--port` / `--no-port` | 港の有無 | 海岸あり時ランダム／なし時 `false` |
| `--castle` / `--no-castle` | 城塞の有無 | ランダム |
| `--layout <kind>` | `organic` / `circulade` / `bram` / `classic` | ランダム |
| `--plot-fabric <kind>` | `compact` / `compact-medium` / `burgage` / `burgage-dense` | ランダム |
| `--land-use` | 郊外の土地利用分割も含める（通常は高速化のため省略） | `false` |
| `--count <n>` | 生成都市数 | `1` |
| `--out <file.json>` | 単発生成時の保存先 | — |
| `--out-dir <dir>` | バッチ時の JSON 保存先ディレクトリ | `temp/cs-loop` |
| `--save-all` | バッチ時に `PASS` の JSON も保存（既定は差分／エラーのみ保存） | `false` |
| `--verify` / `--no-verify` | 生成後に CS 検証を実行するか | `--count > 1` または `--out` 未指定時は `true` |
| `--strict` | 差分またはエラーが 1 件でもあれば終了コード `1` で終了 | `false` |
| `--json` | 構造化 JSON で結果一覧を出力 | `false` |

---

## 4. 検証項目と原因切り分け（CS 側 vs CE 側）

`verifyCeImportFidelity` は以下の項目を検査し、`missingRoads.count === 0 && phantomEdges.count === 0 && unbridgedRiverCrossings.length === 0` のとき `ok: true`（`PASS`）と判定します。

| 検出項目 | 意味 | 主な原因と修正先の目安 |
| --- | --- | --- |
| `Missing CE Roads` | CE の道路線分（`connections.edges` / `streets` / `lanes`）のうち、中点から最寄り CS エッジまで `> 2.5 m` 離れている欠落線分 | ほぼ **CS 側**（[ceImport.ts](../../src/city-simulator/core/ceImport.ts) の取り込み漏れ・打ち切り・曲線道路の直線近似による弦ズレ等） |
| `Phantom / Distorted CS Edges` | CS の道路エッジのうち、中点から最寄り CE 道路まで `> 2.5 m` 離れている歪み・架空エッジ | ほぼ **CS 側**（ノード誤吸着、非道路ノード混入、曲線エッジの未サンプリング等） |
| `Unbridged River Crossings` | CE の河川（`role === "river"`）と交差する CS エッジのうち、正規の橋（`connections.bridges`）から `> 25 m` 離れたもの | CE JSON の `environment.ferries`（渡し船）や道路データを確認。**CE に渡河エッジが無いのに CS で繋がっている** なら CS 側、**CE 側で橋も渡し船も無いのに道路自体が川を跨いでいる** なら CE 側、**渡し船上の交差** なら検証側で `ferries` を考慮 |
| `unmappedPlacements` | CE の施設・ランドマークのうち `mapCeFacilityToShopType` が `null` を返したもの（拠点複合体の兵舎・天幕・交易小屋・囲い場など、`doc.urban.compound.entries` に載る収容構造物は住居として扱い、数えない） | **CS 側**（[ceImport.ts](../../src/city-simulator/core/ceImport.ts) の `CE_POOL_TO_SHOP_TYPE` / パターン追加、必要なら [types.ts](../../src/city-simulator/core/types.ts) の `SHOP_SPECS` 拡充） |
| `csGraph.components` / `unreachable*` | CS 道路グラフの連結成分数と孤立住宅・施設数 | T 字路分割漏れ・吸着許容誤差不足なら **CS 側**、CE 自体に未接続の孤立街路があるなら **CE 側** |

---

## 5. AI モデルによる継続的改善ループの標準手順

新しいセッションで「`cs:loop` で検証して差分を直して」と依頼された場合は、以下の手順で進めます。

1. **バッチ検証を実行して差分を収集する**
   ```bash
   npm run cs:loop -- --count 10 --out-dir temp/cs-loop --strict
   ```
   差分が出た都市のみ `temp/cs-loop/ce-vector-<seed>-diff.json` として保存されます。
2. **差分 JSON の詳細を確認する**
   ```bash
   npm run cs:verify -- temp/cs-loop/ce-vector-<seed>-diff.json --json
   ```
   出力された `missingRoads.samples` / `phantomEdges.samples` / `unbridgedRiverCrossings` / `unmappedPlacements` の CE 座標と ID を確認し、CE の元 JSON と突き合わせて原因が CS 側か CE 側かを切り分けます。
3. **修正とユニットテスト追加**
   - CS 側の問題であれば [ceImport.ts](../../src/city-simulator/core/ceImport.ts) 等を修正し、[ceImport.test.ts](../../src/city-simulator/core/ceImport.test.ts) に最小再現ケースのテストを追加します。
   - CS 側で対応不可能な CE 生成データの問題であれば、該当する CE ジェネレータとテストを修正します。
4. **再検証とクリーンアップ**
   - 保存されていた差分 JSON に対し `npm run cs:verify -- <json> --strict` が `PASS` することを確認します。
   - 再度 `npm run cs:loop -- --count 10 --strict` を実行して別シードでも問題がないことを確認します。
   - 一時出力ディレクトリ（`temp/cs-loop`）を削除し、`npx vitest run src/city-simulator/` と `npm run lint` を通して完了します。

---

## 6. REST API サーバー（`ce:server`）

外部ツールや別プロセスから HTTP 経由で都市生成・JSON ダウンロード・検証を行う場合に使用します。

```bash
npm run ce:server -- --port 8789 --out-dir temp/ce-api
```

| メソッド・パス | 説明 |
| --- | --- |
| `GET /health` | 稼働確認・保存済み都市数 |
| `POST /api/cities/generate` | 都市生成（JSON ボディは `CeMeshlessGenerateOptions & { verify?: boolean }`、空 `{}` で完全ランダム）。`id`, `resolvedParams`, `downloadUrl`, `verifyUrl`, `verification`（`verify: true` 時）を返却 |
| `GET /api/cities` | 生成済み都市一覧 |
| `GET /api/cities/:id/json` | 生成された `VectorCityDocument` JSON ファイルをダウンロード（`Content-Disposition: attachment`） |
| `GET /api/cities/:id/verify` | 保存済み都市を CS へ取り込んで検証レポート JSON を返却 |
| `POST /api/verify` | POST された任意の `VectorCityDocument` JSON を即座に CS 検証 |
