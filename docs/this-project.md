# このプロジェクトについて

本プロジェクトは [Azgaar's Fantasy Map Generator](https://github.com/Azgaar/Fantasy-Map-Generator) から fork し、JavaScript で書かれていたコードを TypeScript / React / Zustand ベースへ移植しつつ、独自のシミュレーションと拡張機能を追加しているバージョンです。

規約と、サブモジュール（RE・CE・DE・MV など）の略称・場所は、リポジトリ直下の [AGENTS.md](../AGENTS.md) を参照してください。この文書は主に FMG 本体の構成を扱います。

## Upstream との関係

- upstream のコードは `upstream/master` ブランチで追跡しています。
- upstream のローカルクローンは `/Users/h-yamaguchi/Projects/fmg-upstream` にあります。
- `docs/upstream/` は upstream 由来の参考ドキュメントです。本プロジェクト固有の実装状況を確認するときは、`docs/upstream/` よりも `src/` とこのリポジトリ側の `docs/` を優先してください。

## 現在の実装構成

主要なエントリーポイント:

| ファイル | 役割 |
| :-- | :-- |
| `src/app.ts` | `initApp()`、React UI 初期化、`window.fmg` と `ExtensionAPI` の組み立て |
| `src/main.ts` | マップ生成パイプライン、ロード時処理、ズーム/フォーカス、ホストイベント登録 |
| `src/initViewLayers.ts` | ホスト SVG `<g>` レイヤーの作成・再取得を一元管理 |
| `src/context/*.ts` | `WorldContext` / `ViewContext` / `AppServices` / `SimulationContext` |
| `src/generators/` | 地形、国家、軍事、時間経過などのデータ生成・更新 |
| `src/renderers/` | `Readonly<WorldContext>` を入力に SVG を描画する層 |
| `src/controllers/` | UI 操作、編集操作、レイヤー制御、再描画要求 |
| `src/ui/` | React UI、タブ、ダイアログ、共有コンポーネント |
| `src/store/` | Zustand ストア |
| `src/extensions/` | 組み込み拡張と動的 ZIP 拡張の基盤 |

## import の書き方

- 同じフォルダの外にある `src/` のモジュールは `@/`（`src/` を指す別名）で import する。例: `import { worldContext } from "@/context/worldContext";`。同じフォルダの中は `./` のまま。
- 例外: `vite.config.ts` が読み込むファイル（`scripts/lib/raceCatalog.ts` から辿る `src/data/hybridRaceTraits.ts` など）は、設定ファイルを読む時に別名が使えないので相対のまま。
- `vite.config.ts` を読まずに Vite を起動するスクリプト（`createServer({ configFile: false })`・`runnerImport`）には `resolve: { tsconfigPaths: true }` を渡す。
- 経緯: [upstream-architecture-adoption.md](plan/upstream-architecture-adoption.md) の U10。

## 依存の向き

FMG 本体のフォルダを5つの層に分け、import は上の層から下の層へだけ向ける。同じ層の中は自由。型だけの import（`import type`、`import { type A }`）は層をまたいでよい。

| 層 | フォルダ・ファイル |
| :-- | :-- |
| 起動（app） | `src/app.ts`、`src/main.ts`、`src/initViewLayers.ts` |
| UI（ui） | `ui`、`store`（React の束ね）、`controllers`、`dom`、UI に近い `services`（`mapViewport.ts`・`mapInteraction.ts`・`tooltipService.ts`・`cellInfoService.ts`・`fonts.ts` など） |
| 描画（render） | `renderers`、`canvas`、`services/viewLayerService.ts` |
| 状態と生成（model） | `context`、`state`（vanilla のストア）、`generators`、`simulation`、`runtime`、`services`、`io` |
| 土台（foundation） | `utils`、`types`、`data`、`i18n`、依存の無い `simulation/deterministicMath.ts`・`ports.ts`・`events.ts` |

- 層の表は [scripts/architecture/layers.ts](../scripts/architecture/layers.ts) にあり、`npm run lint:architecture`（`lint:legacy` に含まれる）が検査する。表に無いフォルダ（`extensions`、CE・RE・DE・MV など）は検査しない。
- 今ある違反は [scripts/layer-allowlist.json](../scripts/layer-allowlist.json) に載せてあり、**減らす方向にしか変えられない**。違反を直したら `npm run lint:architecture -- --update` で一覧を縮める。新しい違反をやむを得ず足す時だけ `--update --accept-new` を使い、理由をレビューで説明する。`--summary` で今の違反を層の組ごとに一覧にできる。
- 値の import の循環は、`src` 全体で新しく作らない。同じ `npm run lint:architecture` が検査する（[scripts/architecture/cycles.ts](../scripts/architecture/cycles.ts)）。型だけの import と動的な `import()` は数えない。今ある循環（経済拡張の生成器）は [scripts/cycle-allowlist.json](../scripts/cycle-allowlist.json) に載せてあり、`--update`・`--accept-new`・`--summary` の使い方は層の検査と同じ。
- 生成・描画・`utils` から設定を読む時は、React の束ね（`useGenerationRequest()`・`useAppPreferences()`・`useMapSetting()`）ではなく vanilla の入れ物（`generationRequestStore`・`appPreferencesStore`）か `mapSetting()` を読む。中身は同じ。
- `utils` には、ほかの層を呼ばない物だけを置く。地図のデータ（`worldContext`）や設定のストアを読む物は `services` か `generators` へ、ダイアログや DOM を扱う物は `ui/helpers` へ置く。
- 経緯: [upstream-architecture-adoption.md](plan/upstream-architecture-adoption.md) の U1。

## 移行

古い保存を今の形にする処理（移行）は決まった置き場にだけ置き、地図を読む側（生成器・描画・編集・拡張・時間進行）は今の形を前提にする。古い地図に無い項目を `??` で補ったり、読む所に移行を置いたりしない。形を変えた時は、読む側に guard を足すのではなく、次の置き場に区画を足す。

| 種類 | 中身 | 置き場 |
| :-- | :-- | :-- |
| `.fmg` の本体の形の変換 | 古い形を今の形にする。保存の中身だけで決まる | [worldArchiveMigrations.ts](../src/runtime/worldArchiveMigrations.ts) の版の区画。復号の後、検査と `world.replace` の前に走る |
| 拡張の保存データの形の変換 | 同上（`simulation.extensions.<id>`） | 拡張ごとの `ExtensionStateSliceSpec` の `schemaVersion` と `migrate` |
| 読み込み後の移行 | 古い形を今の形にするが、生きた世界（商品の一覧など）を読まないと変えられない | `world.replace` の後に、`world.options.loadRepairs` の版で一度だけ。経済は [loadedWorldMigrations.ts](../src/extensions/economy/loadedWorldMigrations.ts) の一覧 |
| 修復 | アルゴリズムを流し直す（道路の作り直し、港の位置の見直し） | `LOAD_REPAIR_VERSIONS`（[loadRepairs.ts](../src/simulation/loadRepairs.ts)）と `world.options.loadRepairs` |
| `.map` | 旧形式 | [auto-update.ts](../src/io/auto-update.ts) と `io/load.ts` の取り込み。凍結し、新しい区画は足さない（FMG の `VERSION` は上げていない） |

- `.fmg` の本体の形を変える時は `WORLD_ARCHIVE_SCHEMA_VERSION`（[worldArchive.ts](../src/runtime/worldArchive.ts)）を上げ、その版の区画を足す。版 2 までの区画は、版 2 のまま形が変わったので項目の有無で判定する。版 3 からは版で判定する。
- 保存しない派生データ（川の水文、造船所の候補）の作り直しと、保存に無い設定をこのブラウザの値で埋める処理（`materializeWorldSettings()` など）は移行と呼ばず、上の置き場に入れない。
- 拡張の保存データの版は、保存の時に manifest の `extensionSchemaVersions` に書き、復号の時に `migrate` を通す。拡張の形を変える時は、その拡張の `schemaVersion` を上げて `migrate` に区画を足す。記録の無い古い `.fmg` と `.map` は版 1 とみなす。組み込みの拡張の区画は各拡張の `archiveMigrations.ts`（経済・人物は版 2）。
- 経済の読み込み後の移行（`ECONOMY_LOADED_WORLD_MIGRATIONS`）は、版を `world.options.loadRepairs` の `economy.<名前>` に記録し、記録の版より新しい物だけを走らせる。新しく作った経済は、商品の一覧を作った時に全部の版を記録する。移行に段を足す時は、その id の版を上げ、前の版の世界にだけ足した段を流す。
- `normalizeLoadedWorld()` は `world.options` の設定を整えない（整えは本体の区画が済ませている）。読み込みは地図の値を次の生成の要望へ写さない（次の「設定の置き場」）。
- 検査（`assertValidWorldDocument()`）は補わない。保存・生成・`world.replace` のどこでも、今の形の項目が無い文書は失敗する。古い `.fmg` に無い項目は本体の区画で埋める。生きた世界に新しい項目を足す時は、作る所で必ず入れ、古い `.fmg` の分を区画に足す。
- 経緯: [upstream-architecture-adoption.md](plan/upstream-architecture-adoption.md) の U7、[load-migration.md](plan/load-migration.md)。

## 設定の置き場

1つの設定は「地図の値」か「次の生成の要望」か「このブラウザの好み」のどれか1か所にだけ置き、同じ値を2か所に写して揃えない。どの設定がどの区分かは設定の一覧（[settingsCatalog.ts](../src/state/settingsCatalog.ts)）に書き、値の型は `SettingValues`（[settingValues.ts](../src/state/settingValues.ts)）にまとめる。全部の値を持つ入れ物は無い。

| 区分 | 置き場 | 書く物 | 読む物 |
| :-- | :-- | :-- | :-- |
| 地図の値（生成の後に、時間進行・編集・再計算・描画のどれかが読む） | `worldContext.options`、`worldContext` の尺度（`distanceScale` など）、世界の設定（`simulation.worldSettings`）、拡張の保存データ。`.fmg` に保存する | 生成、読み込み（差し替える）、生きたまま変える欄（`map.options.patch`） | 生成の後に読む物は全部ここを読む。`mapSetting()`（[mapOptions.ts](../src/simulation/mapOptions.ts)。拡張は `hostCore` の同じ名前）、React は `useMapSetting()` |
| 次の生成の要望 | `generationRequestStore`（[generationRequestStore.ts](../src/state/generationRequestStore.ts)） | Options の生成の欄、生成の要望の読み込み | 生成と、意図した作り直し（Tools の作り直しなど）だけ。React は `useGenerationRequest()` |
| このブラウザの好み | `appPreferencesStore`（[appPreferencesStore.ts](../src/state/appPreferencesStore.ts)）、`uiPreferencesStore`、`fastAdvanceStore` | 好みの欄 | UI と描画。React は `useAppPreferences()` |
| 地図の見た目 | `PresentationData`（`presentation.stylePreset` を含む）。`.fmg` に保存する | スタイルの編集 | 描画 |

- **鍵**は値を持ち、次の地図がその値を使う。鍵をかけられるのは要望と、要望を持たない地図の値（単位・時間進行の切り替えなど）だけである。生成器は鍵を読まず、生成の段が「固定する値か `null`」（`fixedGenerationValues()`）を渡す。
- **ブラウザの保存**は2つのキーにまとめる（[optionLocks.ts](../src/state/optionLocks.ts)）。`fmg-locks` に鍵、`fmg-app` に好みと好みの入れ物の状態を入れ、どちらに入れるかは設定の一覧で決める。読み書きは `readStoredOption()`・`writeStoredOption()`・`locked()`・`unlock()` を通し、`localStorage` を設定の名前で直接読み書きしない。世界の設定のブラウザの値（`fmg-*`）は「新しい地図の既定」として別のキーに置く。設定の名前のキーで保存していた古いブラウザは、最初の読み書きで一度だけ取り込む。
- **生成**は要望を地図へ書く（`prepareGenerationStage()`、[main.ts](../src/main.ts)）。要望を持たない地図の値と、地図にだけある値（風・気温・地軸の傾き・兵種）は、1回の生成の初めに `writeStoredWorldRequests()` が鍵の値（無ければ既定値）を書く。前に開いていた地図や読み込んだ地図の値は、次の生成に引き継がない。
- **読み込み**は、版の区画 → 地図に無い設定をホストの値で一度だけ埋める（`materializeLoadedSettings()`）→ 設定の検査（壊れた値を既定値で直す）→ 形の検査の順に行う（[loadedSettings.ts](../src/simulation/loadedSettings.ts)。ブラウザと Node は同じ関数を呼ぶ）。要望・好み・鍵は変えない。
- **生きたまま変える欄**は地図の値を見せ（`useMapSetting()`・`useMapValue()`、[mapOptionsState.ts](../src/store/mapOptionsState.ts)）、`editMapOptions()` で地図に書く。要望は書かず、鍵がかかっている時だけ鍵の値と要望が追う（`setStoredMapSetting()`・`followLockedRequest()`、[simulationSettings.ts](../src/controllers/simulationSettings.ts)）。
- **Node**（`scripts/sim.mts` の `--settings`）は設定の名前と値の平らな JSON を受け取り、ブラウザと同じく鍵・好み・世界の設定に振り分ける。地図の値は変えず、地図に無い値を埋める時にだけ使う。
- **拡張の公開口**の `optionsStore`（`hostCore`）と `useOptionsState`（`hostUi`）は、動的な拡張のための読み取り専用の写しである（要望・好み・今の地図の値を平らに並べる。地図の値は要望も持つ物も含めて `mapSetting()` で読む。書き込みは無視する）。組み込みの拡張は区分の入れ物と `mapSetting()` を読む。
- 生成の時だけ使う値（`initialFirearmsUnstocked`・`startMoneyScale`・`forceIndustrialCultures` など）も、生成の後に読む物があれば地図の値として地図に残し、読み手は地図を読む。Options の欄は要望のままにする。
- 新しい設定を足す時は、まず区分を決めて設定の一覧に書く。判定は「その要素を意図して作り直す以外に、この値を読む物があるか。あれば地図の値」。地図の値には読み込みの検査（`check`）も書く。
- テストで設定を変える時は `setTestSettings()`（[src/test-support/settings.ts](../src/test-support/settings.ts)）を使う。
- 守ること（テスト: [settingsInvariants.node.test.ts](../src/simulation/settingsInvariants.node.test.ts)）: 保存して読み直すと地図の値が同じ。前の地図の値は次の地図に残らない。読み込みは要望・好み・鍵を変えない。同じ `.fmg` は鍵と好みの違うホストでも同じに進む。
- 経緯と一覧: [options-sections.md](plan/options-sections.md)、[options-three-sections.md](plan/options-three-sections.md)。

## 削除したAIへの指示

Date: Thu Aug 20 2026 15:12:06 GMT+0900 (Japan Standard Time)
git hash `9b543876880a03f71477d5a7c0363289867dd46b`で古い指示を一括で削除した。

## 状態コンテキスト

| Context | 主な内容 |
| :-- | :-- |
| `WorldContext` | `pack` / `grid` / seed / mapId / notes / options / style / biomes / name bases / logical map size / population and distance settings |
| `ViewContext` | SVG レイヤー参照、zoom/pan、表示サイズ、focus scope、`renderMap` フラグ |
| `AppServices` | RNG、IndexedDB ラッパー、COA renderer などの共有サービス |
| `SimulationContext` | `currentYear` / `currentMonth` / `currentDay` / `era` / `tickCount`、Nobility が使う `intelligence` と `strategicGoals` |

`SimulationContext` はセッション中に tick ごとに変化する「生きた状態」です。ライブ時計の正は `simulationContext` のみです。`worldContext.options.year`/`era` は生成パラメータ（開始年・元号）であり、`advanceTime` では mirror しません。

## Public API

外部から参照してよいグローバルは `window.fmg` だけです。レンダラー切替は `window.fmg.actions.setRenderMode(mode)` を使い、`mode` は `"svg"` または `"webglHybrid"` です。直接 `viewContext.renderMode` を書き換えず、この action 経由で body class、SVG fallback、deck.gl 再描画を同期させます。

## 生成と描画

マップ生成の正確な順序は `docs/map-initialization-process.md` を参照してください。現在の大枠は以下です。

1. `initApp()` が React UI、utils、generators、renderers、controllers、main を初期化します。
2. `src/initViewLayers.ts` がホスト SVG レイヤーを作成し、`viewContext` に in-place で代入します。
3. `generate()` が grid / pack を in-place で再構築し、地形、河川、文化、都市、国家、ルート、宗教、州、軍事、マーカー、ゾーンを生成します。
4. `initSimulationClock()` 後に `fmg:generate-post-core` が dispatch され、Economy / Characters / Nobility / Shipbuilding などの拡張が派生データを生成します。
5. `drawLayers()` が表示中の SVG レイヤーを描画し、最後に拡張の draw layer hook を呼びます。

## 拡張機能

組み込み拡張は `src/extensions/index.ts` から以下の順に初期化されます。

| ID | 概要 | デフォルト |
| :-- | :-- | :-- |
| `economy` | goods、markets、production、trade、taxes、treasury、都市建設・住居・妊娠下限・定住価値 | disabled |
| `characters` | 汎用キャラクター名簿、能力値、性格、家族 | disabled |
| `nobility` | ruler / officer / province lord、外交補正、戦略 AI、諜報、動員、行軍制圧 | disabled、`characters` が必須 |
| `shipbuilding` | 造船所候補、伐採、建造キュー、完成船、外国干渉ログ | disabled、`economy` は任意 |

拡張は `ExtensionAPI` だけを通じてホストと通信します。動的 ZIP 拡張は blob URL で `import()` されるため、ホストモジュールを直接 import してはいけません。詳細は `docs/extension-system-guide.md` と `docs/extension-agent-spec.md` を参照してください。

## docs フォルダの読み方

| パス | 性格 |
| :-- | :-- |
| `docs/this-project.md` | このリポジトリ固有の入口 |
| `docs/map-initialization-process.md` | 初期化・生成・SVG レイヤー順序 |
| `docs/extension-system-guide.md` | 拡張システムの技術ガイド |
| `docs/extension-agent-spec.md` | AI エージェント向けの拡張実装ルール |
| `docs/simulation/advance-time.md` | Advance Time と tick hook の仕様 |
| `docs/simulation/` | 経済・人口・時間経過などのシミュレーション仕様 |
| `docs/plan/urban-housing-system.md` | 都市住居・文化建材・妊娠出生下限・定住価値（実装済み設計） |
| `docs/plan/urban-construction-industry.md` | 採石・建設雇用・Roman Concrete（Phase 1–3 実装済み） |
| `docs/analytics/` | 実装調査メモ |
| `docs/plan/` | 設計案、実装計画、検討ログ。一部は実装済みの履歴を含みます |
| `docs/debug/` / `docs/reviews/` | バグ調査・レビュー履歴 |
| `docs/ui/` | UI 移行・UI 関数対応表 |
| `docs/upstream/` | upstream 由来の参考資料 |
| `docs/temp/` | 草案・メモ書き・アイデア置き場。.gitignoreに登録 |

`docs/plan/`、`docs/debug/`、`docs/reviews/` には会話・調査時点の記録が多く含まれます。現在の仕様として扱う前に、必ず `src/` の実装と照合してください。
