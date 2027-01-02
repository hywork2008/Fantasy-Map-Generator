# 規約

## 本プロジェクトの構成

| 略称 | 名称 | 場所 | 役割 |
| --- | --- | --- | --- |
| FMG | Fantasy Map Generator | src/app.ts 起点 | 世界地図 |
| RE | Region Editor | src/region-editor | FMGのProvince相当の地図を描く |
| CE | City Editor | src/city-editor | FMGのBurg相当の地図を描く。Generation methodは mesh-first（メッシュあり）と meshless（メッシュなし） |
| CS | City Simulator | src/city-simulator | 店舗カバレッジ・快適性・道路流量を検証する独立サブシステム。CE の都市 JSON を取り込んで診断できる |
| DE | Dungeon Editor | src/dungeon-editor | 屋内・中庭の平面図を描く |
| MV | Model Viewer（旧称BV / Building Viewer） | src/model-viewer | 建物・乗り物・船・兵器・樹木・小物など、CEで使用する3Dモデルを閲覧する |
| CG | City Generator | src/city-generator（ページの入口は src/city） | ※廃止予定なのでCGのソースコードは見る必要も編集する必要も無い |

- CEのURL: http://{host}:{port}/Fantasy-Map-Generator/city-editor/
- CSのURL: http://{host}:{port}/Fantasy-Map-Generator/city-simulator/ （CE→CS 差分検証ループ `npm run cs:loop -- --count 10 --strict` の手順は [docs/tools/cs-import-verification-loop.md](docs/tools/cs-import-verification-loop.md) を参照）
- MVのURL: http://{host}:{port}/Fantasy-Map-Generator/model-viewer/ （旧URL building-viewer/ は model-viewer/ へ転送する）
- モデルIDや、CEの保存データ中の識別子（bvModel、bv-facility: など）は互換性の為に改名しない。
- ビルドの入口の一覧は vite.config.ts の `rollupOptions.input`、FMGの詳しい構成は docs/this-project.md を見る。

## 操作

FMGの都市の上や都市ラベルの上でマウスの右クリックをする事でCEを開くメニューがあり、Burg Editorを開かなくても、すぐにCEにアクセス出来る。
REにアクセスする為のメニューも同様に、Edit Provinceダイアログを経由しなくてもアクセスが可能。

## 原則

### セッションの言語

日本語で行う。DO NOT USE ENGLISH.
計画書などに基づく連続した作業の時は、次に進めるべき作業を明記する。

### ソースコードに記載する言語

- 多言語化のファイルを除きソースコード中に日本語は書かない。英語を原則とする。

### 文書の用語

- 設定・関数・型・状態を文書や報告に書く時は、初出で識別子を併記する。例: 遠距離交易（`fmg-long-distance-trade`）。
- 設定の「オン」「オフ」を書く時は、設定キーと、新しい地図での既定値も書く。
- 日本語の呼び名は docs/glossary.md に従う。無い語は、コードの識別子を確かめてから足す。
- 日本語の語で検索して見つからない時は、用語集の「ほかの呼び名」と英語の識別子でも検索する。
- 既存の文書の表記は一括で直さず、その文書を直す時に合わせる。

### 設計書の追加

docs/planフォルダに新しい設計書を作製した時は、docs/plan/CHANGELOG.mdのフォーマットに従い、追加したファイルを記載する。ファイル名で昇順に並べる。

### 観測データの保存

シミュレーションの全量観測JSONなど、再生成できる大きな出力（目安2 MB超）はGit管理外の`docs/analytics/raw/`へ出力する。コミットするのは記録md・派生比較・固定入力と、全量出力のSHA-256を記した一覧である（例: docs/analytics/raw-observations-20261023.md）。

### 重い処理の同時実行の制限

重い処理とは、ブラウザー、Vitest、型検査、lint、ビルド、都市や地図の生成・計測・新旧比較を指す。画面の検証に使う開発サーバー1つとブラウザー1つの組は、1つと数える。同時に動かせる数は、マシンの搭載メモリで決まる（`scripts/hooks/limit-heavy-processes.py` が判定する）。

| 搭載メモリ | 同時に動かす数 | 空きメモリの条件 |
| --- | --- | --- |
| 32 GB 未満（M4 Mac mini など） | 1つ。ほかのプロジェクトの処理も数える | 25% 以上 |
| 32 GB 以上 | 4つまで。このプロジェクトの処理だけを数える | 12 GB 以上 |

- 32 GB 未満では速さよりメモリを優先する。「早く終わらせる」という指示があっても守る。
- 32 GB 以上で並べる時は、互いに依存しない処理を、別々の Bash 呼び出しに分ける。同じファイルを書き換える処理（`npm run lint` の自動修正など）と、それを読む検査は並べない。
- どのマシンでも、1つのコマンドの中で `&`、`xargs -P`、`Promise.all` などを使って重い処理を並べない。サブエージェントやシャードの分も上限に数える。フックに拒否されたら、別の書き方で避けず、空くのを待つ。
- 時間やメモリ、性能を測る処理は、どのマシンでも単独で動かす。並べると結果が乱れる。
- 地図の計測は `npm run measure:maps`（[measureMaps.mjs](scripts/measureMaps.mjs)）を使うと、1回の起動で2枚まで同時に動かせる。32 GB 未満のマシンでも使えるが、計測の間はほかの重い処理を始めない。32 GB 以上では、2枚を上限の2つ分に数える。使い方は [economy-calibration-loop.md](docs/tools/economy-calibration-loop.md) §6.2。
- Vitest は1回の起動にまとめ、`maxWorkers` を増やさない。
- 初めての重い処理は、小さい範囲で時間とメモリ（子プロセスを含む）を測ってから全体を動かす。
- スワップが増え続ける時や、見込みより大幅に遅い時は、止めて原因を調べる。同じやり方で再実行しない。
- 時間を縮めたい時は、まず1つの処理の仕事量を減らす。
- 自分で起動したサーバーとブラウザーは、使い終わったら止める。

### 計測に使う地図の大きさ

計測に人口や地図の大きさの違いが要らない時は、36か月が20分程度で終わる地図を使う。手元に無ければ `npm run fmg:small` で生成し、`--max-burgs 700` などで大きさを抑える。目安は陸のセル3,500以下・町700以下で、生成した地図の大きさは出力先の `small-maps.jsonl` の `cells.packLand`・`counts.burgs` で確かめる。

### 河川と橋の角度

FMG・RE・CEにおいて、河川を通過する橋は河川の進行方向と直角に交差させることを基本とし、最短距離で通過させる。
直角からのずれ（橋軸と河川法線のなす角）は10°以内を推奨し、時代と技術で決まる上限を超える橋は絶対に描いてはならない。
上限は古代・中世で石造15°・木造20°、近世で25°、斜めアーチ以降で30°。地図生成オプションのHistorical periodを開始時の下限とし、国家の技術習得で引き上がる。
川と平行に近い橋、川の上で折れ曲がる橋はどの時代でも禁止。上限を守れない地点には橋を架けず、道を曲げて直角に入るか別の地点・渡し船とする。
基準値と判定は src/utils/bridgeSkewPolicy.ts に一本化する（根拠: docs/plan/bridge-skew-policy.md）。

### 水辺の都市と城壁

CEにおいて、城壁（`role === "wall"`）は海・湖などの非河川水域（`site.water` のうち `riverPathId` を持たない水域）の上へ張り出してはならない。
海壁（`wallCoast === "seaWall"`）として海岸線に沿う場合でも、城壁は陸側または汀線付近にとどめ、水域の内側へ `2.0 m` を超えて入り込む城壁はバグとみなす。
河川（`riverPathId` を持つ水域）との交差は水門などでの短距離の横断のみ許容し、川に沿って水中に走る城壁は禁止する。
自動検知は `src/city-simulator/core/ceImportVerify.ts` の `verifyCeImportFidelity`（`wallWaterViolations`）で行う。

### MV の3Dモデル作製

- MV（Model Viewer）の3Dモデルを新規作製、または既存モデルの別AI版を追加する時は、`author`（MV上の `Created by`）に**実際にそのモデルを作製した AI モデルの名称**を設定する。名称は `src/buildings/authors.ts` の `AUTHORS` に従い、未登録の AI モデルであれば `AUTHORS` に追記してから使う（省略すると `DEFAULT_AUTHOR` 扱いになるため省略しない）。
- 既存モデルに別AI版を追加する時は、登録方法や選択メニュー（`presentation`、`Quality` 等）は既存を踏襲しつつ、**他の AI モデルが `Created by` に設定されている3Dモデルの形状や構造は参照・模倣せず**、対象物の仕様・史料から独自に設計・作製する。
- 同一 `family`・`level` に複数 AI のバリアントが並ぶ場合は、明示的な依頼が無い限り `src/city3d/adoption.ts` の `CE_ADOPTION` に既存採用を明記して CE 側の採用を維持する。
- 座標系（`Y=0` 接地・`+Z` 正面）、登録先、テストなどの詳しい手順は [docs/model-viewer-authoring.md](docs/model-viewer-authoring.md) に従う。

### lint の確認

- ファイルを修正した後は `npm run lint` を実行し、出てきた報告（Biome の指摘と、`lint:legacy` に含まれる各検査の失敗）を直して、コミットできる状態にしてから作業を終える。
- 修正したファイルがマークダウン形式で書かれたドキュメントだけの場合は lint は実行しない。
- 直した後は、もう一度 `npm run lint` で報告が無いことを確かめる。
- `npm run lint` は Biome の自動修正（`biome check --write`）でファイルを書き換えるので、実行後に差分を確かめる。
- 検査を通すために許可リストや検査の規則を変える前に、違反そのものを直せないかを考える。変える時は理由をコードのコメントと報告に書く。
- 完了報告には、lint の結果を簡潔に記載する。

### 型検査

- TypeScriptのファイルを修正した後は `npm run typecheck`（数秒）を実行し、エラーが無いことを確かめてから作業を終える。`npm run lint` とコミット時のフックは型を検査しない。
- `tsconfig.json` は `*.test.ts` を検査の対象から外している。テストだけの変更は、そのテストを実行して確かめる。

### ファイルの分割

肥大化したファイルを分割する時は、振る舞いを変えず、次の順に確かめる。

- 分割は取り込み先のブランチの最新から始める。古い版から始めると、後から入った設定や処理が落ちる。
- 分割と機能の変更は別のコミットにする。
- 行数ではなく役割で分け、ファイル名で中身が分かるようにする。`helpers2.ts` や `part3.ts` のような連番は使わない。例外は、並び順が商品IDになる `catalogSlice1.ts`〜`catalogSlice4.ts`。
- 分割した後に、元のファイル名を `src`・`scripts`・`docs` で検索する。関数の場所を指すコメントと文書を直し、ソースのハッシュを記録するスクリプトの一覧（[economySources.mts](scripts/lib/economySources.mts) など）に新しいファイルを足す。`docs/plan` と `docs/analytics` の過去の記録は直さない。
- 文書とコメントでは、行番号ではなくファイル名と関数名で場所を示す。

### テストの実行方針

- 通常の変更では、変更箇所とその影響範囲に関連するテストのみ実行する。
- Vitestは `npx vitest run <test-file-or-directory>` を優先し、
  必要に応じて `npx vitest run --changed` を使用する。
- 動的importやグローバル経由の依存は変更検知で漏れる可能性があるため、
  関連テストを明示的に追加する。
- 関連テストが成功した後は、追加変更・失敗・未解決の懸念がない限り、
  テスト範囲の拡大や同じテストの再実行をしない。
- 全件テスト、E2E全件、多数のシードによる検証は通常作業では実行しない。
  明示的な依頼、または広範囲への影響を具体的に説明できる場合に実行する。
- テストの追加は、不具合の再発防止や重要な振る舞いの検証に必要な場合に限る。
  既存テストとの重複や、実装をなぞるだけのテストを増やさない。
- 完了報告には、実行したテストと結果を簡潔に記載する。

#### FMGでの動作確認時の設定

- 十分な人口が前提の試験はSettlement patternがStandardになっているかを確認する。Cultures setがFantasy系だとMarchesになり、人口や国家が足りず、試験の前提条件が揃わないことが多い。
