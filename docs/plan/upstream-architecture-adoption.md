# upstream の設計の知見を取り入れる改善計画

## 状態

- 2026-12-05 立案。同日、§8 の5つを決めた。同日 **U10 完了**（§4 U10 の結果）。同日 **U1 完了**（§4 U1 の結果）。同日 **U8 と U2 の 1.〜5. 完了**（§4 U2 の結果、U8 の結果）。同日 **U4 の計測を実施**（§4 U4 の計測の結果）し、合格の目安を決めた（§8 の 4.）。U3 は詳しい設計を [layer-registry.md](layer-registry.md) に書き、同日その §7 を決めて L1〜L6（U3 の段の全部）を終え、U4 の継ぎ目の `erase`（その §8、L7）も入れた。同日 U4 の 5.（モジュールの状態の分類）を行い、詳しい設計を [world-teardown.md](world-teardown.md) に書き、同日その §6 を決めて T1・T2（後始末の登録口と、時間進行から届く物の登録）を終え、T3（描画の部品のキャッシュ）と T4（時間進行から届かない物とダイアログ・イベントの受け手の点検）も終えた。2026-12-06 に T5（three.js の `dispose()` の点検）を終えた。同日 T6（ヒープの測り直し）で合格の目安を満たし、**U4 完了**（§4 U4 の T6 の結果）。同日 U7 の点検（移行の置き場の分類）を行い、詳しい設計を [load-migration.md](load-migration.md) に書いた。同日その M1（古い `.fmg` で実際に動く移行の記録）を終え、§6 の5つを推奨のとおりに決め、M2（本体の移行の版の区画）と M3（拡張の保存データの版の記録と `migrate`）を終えた。同日 M4（経済と人物の形の変換を版 2 の区画へ移す）、M5（読み込み後の移行の一覧と版）、M6（設定の整えの重複を消す）、M7（検査の中の補いを本体の区画へ移す）を終え、同書の段を全部終えた（**U7 完了**）。同日 U5 第1段の一覧（設定の区分）を作り、二重の値を1つにする段の案を [options-sections.md](options-sections.md) に書いた。同日その §7 の3つを推奨のとおりに決め、O1（書かれない地図の値を生成と読み込みで地図へ書く）を終え、O2〜O5 も終えて **U5 第1段を完了**した（同書 §8〜§13）。同日 U5 第2段の詳しい設計を [options-three-sections.md](options-three-sections.md) に書いた。同日レビューを受けて同書を直し、決めることが9つになった。同日その §6 の9つを推奨のとおりに決めた。同日 K1（設定の一覧と、ブラウザの値の読み書きの入口）を終え、K2〜K7 も終えて **U5 第2段を完了**した（同書 §7〜§15）。同日 U2 6. の到達集合を数え、Node で生成を試し、詳しい設計を [dom-free-generation.md](dom-free-generation.md) に書いた。同日その §7 の5つを推奨のとおりに決め、G1〜G6 を終えて **U2 6. 完了**（同書 §8・§9）。
- 根拠: [docs/upstream/architecture/architecture.md](../upstream/architecture/architecture.md)、[docs/upstream/CONTEXT.md](../upstream/CONTEXT.md)、[docs/upstream/architecture/configuration.md](../upstream/architecture/configuration.md)。upstream のソースは `/Volumes/mm1ed1/projects/fmg-upstream`（`2f7c7742`、2026-12-04）。
- 数字は 2026-12-05 の `feature/ce-meshless-tweak`（`d24fec1de`）で grep して数えた。テストファイル（`*.test.ts`）は除く。

## 1. 目的と前提

upstream は「FMG 2.0」として、世界のデータ（state）・生成（generators）・編集（editors / controllers）・描画（renderers）の4層に分け、依存の向き、設定の区分、メモリの後始末、移行（マイグレーション）の置き場を規則にした。本書は、その規則のうち本プロジェクトに効くものを選び、今のコードとの差と、差を埋める順を決める。

前提:

- **コードの取り込みは目的にしない。** 最後に upstream を取り込んだのは 2026-06-06（`b65adba98`）で、その後の upstream のコミットは 893 件ある。upstream は `src/model/<domain>/`・`src/app/` などへ全面的に配置を変え、UI は素の DOM のままで、本プロジェクトは React / Zustand へ移植済み。ファイル単位の取り込みはもう成り立たないので、**規則と仕組み**だけを取り入れる。
- **シミュレーションの結果を変えない。** どの項目も、golden テスト（[simulation-core-separation.md](simulation-core-separation.md) §8）と生成の再現性が変わらないことを完了条件に含める。描画の結果を変える項目（U6）は、変わる理由を明示する。
- **保存済みの地図（`.fmg` と旧形式の `.map`）を壊さない。**
- **upstream にはシミュレーションの機能が無い。** upstream の規則は「生成して描く」地図を前提にしており、時間が進む世界（Advance Time、拡張の状態、台帳、世界の設定）を考えていない。各項目でシミュレーションへの悪い影響が無いかを §4.0 の点検で確かめ、影響がある規則はそのまま入れずに本プロジェクトに合わせて変える。

## 2. 既に取り入れ済み、または同等の仕組みがあるもの

本プロジェクトは別の道筋で、upstream と同じ方向の作業を多く終えている。これらは作り直さず、土台として使う。

| upstream の規則 | 本プロジェクトの同等物 | 状態 |
| --- | --- | --- |
| 生成器は DOM・UI に触れない | シミュレーション・コア分離（[simulation-core-separation.md](simulation-core-separation.md) S0〜S6）、`lint:sim-boundary` | 時間進行の到達集合はほぼ空（許可リスト: モジュール 1・実行時依存 3）。**地図生成は範囲外**のまま（同書 §1 非目的） |
| `notify`（モデルから UI への通知） | `simulationView.tip`（[viewPort.ts](../../src/simulation/viewPort.ts)） | 通知はある。生成の終わりにまとめて見せる `report` に当たる物は無い |
| 編集は持ち主のクラスの公開メソッドだけが行う | `WorldRuntime` のコマンド（[worldRuntime.ts](../../src/runtime/worldRuntime.ts)）、`lint:world-writers` | 編集は1か所に集まったが、実装が 2,705 行の1ファイルにある |
| 描画は状態に反応する | `renderCoordinator`（コミットを購読して描画） | 済み |
| スタイルは地図の状態で、DOM は写し | `PresentationData`（[presentationData.ts](../../src/runtime/presentationData.ts)） | セレクタをキーにした記録。スキーマは無い |
| 地図に効く設定は地図と一緒に保存 | 世界の設定（`worldSettings`）、同書 §18 | シミュレーションの設定だけ。生成の設定は §3 の U5 |
| 移行は読み込み時に一度だけ | `auto-update.ts`、読み込み時の修復の版数（`LOAD_REPAIR_VERSIONS`、[loadRepairs.ts](../../src/simulation/loadRepairs.ts)） | 置き場が複数に分かれている（U7） |
| 生成器から描画への import 禁止 | `lint:architecture`（許可リスト 3 件） | 生成器→描画だけ。ほかの向きは検査していない（U1） |

## 3. 差の一覧

| # | upstream の規則 | 今の状態（数） | 取り入れるか |
| --- | --- | --- | --- |
| U1 | import は下向きだけ（app → controllers → ui → renderers → model → utils/types/data） | 生成器→`store`（React の束ね）6 ファイル、→`ui` 1（`cultures-generator.ts` の `openAlert`）、→`controllers`・`renderers` 1（`resample.ts`）。描画→`store` 13 ファイル。`utils`→上の層 12 ファイル | 取り入れる |
| U2 | 生成は宣言したパイプライン（`Pipeline` と段の一覧） | `main.ts`（2,100 行）の `getGenerationStages()` が5つの無名関数で、計測付きの段が 59 か所。段の途中で描画（`OceanLayers()`）を呼び、生成の関数（`reGraph`・`rankCells`・`calculateTemperatures` など8つ）が `main.ts` にある。段の確認（レビュー）の UI の流れも同じファイル | 取り入れる |
| U3 | レイヤーは1つの登録表（順番＝重ね順＝初期化順＝描画順） | レイヤーの定義が `initViewLayers.ts`（DOM の順）、`store/layerState.tsx` の `DEFAULT_LAYERS`（UI）、`controllers/layers.ts`（1,520 行、手書きの `toggleX` が約30）、`PresentationData.activeLayers` / `layerOrder` の4か所に分かれる | 取り入れる |
| U4 | 世界を差し替える時にキャッシュを捨てる（`Layers.eraseAll()` が後始末の継ぎ目） | モジュールの一番外のキャッシュ 93、`pack` の同一性で作り直す箇所 16。世界の差し替えを知らせる後始末の登録口は無い。`undraw()` はセレクタで SVG を消すだけ。`addEventListener` 460 に対し `removeEventListener` 95、`AbortController` 2 | 取り入れる |
| U5 | 設定は「地図」「次の生成の要望」「ブラウザの好み」の3区分で、同じ値を2か所に持たない | `OptionsState`（[optionsStore.ts](../../src/state/optionsStore.ts)）が 292 項目を区分なしで持ち `localStorage` に保存。`WorldOptions` 94 項目と `worldSettings` が別にあり、読み込み時に `load.ts` が両方へ書き写す | 段階的に取り入れる |
| U6 | 描画は文字列を組んで1回で書き込む。d3 で DOM を作らない（`__data__` が残る） | 描画のうち `.data(` を使うファイル 12、`.append(` の連鎖 24 | 計測した重い層だけ |
| U7 | 移行は `auto-update.ts` の版ごとの区画だけ。読む側は今の形を前提にする | `auto-update.ts`（1,253 行）、`LOAD_REPAIR_VERSIONS`、`io` の外の `migrate`/`normalize`/`backfill` 系の関数がある 13 ファイル（多くは拡張） | 規則を合わせる |
| U8 | 生成器は DOM を使わない | `heightmap-generator.ts` が `document.createElement("canvas")`（画像からの高さの読み取り）。upstream も同じ箇所を移行計画に挙げている | 取り入れる |
| U9 | 編集はその実体を持つモデルのモジュールに置く | §2 の表のとおり `worldRuntime.ts` に全コマンド | 後回し |
| U10 | `@/` の別名で import する | 3階層以上の相対 import が約 11,000 行、別名の設定なし | 取り入れる（一括で書き換え、§8 の決定 2） |

### 取り入れないもの

- **`src/model/<domain>/` などへの配置換え。** 移動量に比べて得る物が少なく、履歴が追いにくくなる。層の判定は U1 の lint で行う（[simulation-core-separation.md](simulation-core-separation.md) §1 と同じ方針）。
- **素の DOM の UI と、`Controllers` の遅延登録表。** 本プロジェクトの UI は React で、開いた時に作り閉じた時に壊す規則は、条件付きの描画で満たせる。ただし「閉じたダイアログが地図のデータを持たない」規則は U4 で点検する。
- **zod によるスタイルのスキーマ。** `PresentationData` で「DOM が正でない」状態には達している。スキーマ化はスタイル編集を作り直す時に再検討する。
- **`.map` の JSON 化。** 本プロジェクトは `.fmg`（`worldArchive`）を既に持つ。
- **Azgaar Assistant と `window.FMG`。** 本プロジェクトの公開口は `window.fmg` で、役割が違う。

## 4. 改善項目

各項目は単独でマージでき、マージした時点で次を満たす。

- `npm run lint` と `tsc` が通る
- 関連するテストが通る（AGENTS.md「テストの実行方針」に従い、範囲を絞る）
- golden テストのハッシュが変わらない（U6 は描画だけなので対象外）
- §4.0 の、その項目のシミュレーションの点検をした

### 4.0 シミュレーションへの影響の点検

upstream の規則は、時間の進む世界を考えていない。項目ごとに、次の表の点を確かめてからマージする。点検で影響が見つかった時は、その規則を本プロジェクトに合わせて変え、本書に理由を書く。

| 項目 | シミュレーションに効きうる所 | 確かめ方 |
| --- | --- | --- |
| 共通 | 時間進行の結果 | `npm run test:sim-golden` のハッシュが一致（0・30・365日）。`lint:sim-boundary` の許可リストが増えない |
| U1 | `utils` のファイルを `ui/`・`generators/` へ移すと、時間進行から到達するモジュールの集合が変わる | `lint:sim-boundary` で到達集合に `ui` が入らないこと |
| U2 | 生成の段の順番を変えると、種で固定した乱数（`Math.random` の上書き）の消費順が変わり、地図が変わる。`bindSimulationState`・`initSimulationClock`・`fmg:generate-post-core`（拡張が経済・人物などを作る）の順番も同じ | 段の順番は変えずに宣言だけを替える。同じ種の `pack`・`grid`・`simulation` のハッシュを前後で比べる |
| U3 | 表示中のレイヤーに応じて計算する所（[simulation-core-separation.md](simulation-core-separation.md) §10 のリスク）。レイヤーを消した時の `erase` が、描画用でないデータを捨てないこと | 表示を切り替えた後に golden が一致すること |
| U4 | 「キャッシュ」に見えて、実は保存されない状態を持つモジュール変数。世界の差し替えで捨てると、保存と再読み込みをはさんだ継続（同書 §22・§23）が変わる。逆に、捨てないと別の地図の状態が混ざる | 93 か所を「作り直せるキャッシュ」「保存すべき状態」「地図ごとに初期化すべき状態」に分けてから登録する。保存→再読み込みの一致のテスト（`reloadReproducibility.node.test.ts`）を回す |
| U5 | 時間進行が読む設定（`state/optionsStore` と世界の設定 `worldSettings`）。区分を作り直すと、Node の実行（`scripts/sim.mts`）の設定の注入と、古い `.fmg` の設定の取り込み（同書 §18）が変わる | 時間進行が読む設定を一覧で「地図」に入れる。Node と ブラウザで golden が一致すること |
| U6 | なし（描画だけ） | — |
| U7 | 拡張の保存データ（`simulation.extensions.*`）の移行と、読み込み時の修復の版数（`LOAD_REPAIR_VERSIONS`） | 古い `.fmg` の固定データを読み、移行の前後で読み込み後の世界のハッシュが一致すること |
| U8 | なし（高さの画像の読み取りだけ） | — |
| U9 | 編集のコマンドが出すトピックとコミット（`renderCoordinator` と時間進行の購読） | 編集の前後のトピックが同じであること |
| U10 | Node の実行（`tsx`）・vitest・拡張の ZIP の構築・Web Worker（`masterReferenceWorker.ts`）・自前で import を辿る lint（`lint-architecture.ts`・`lint-sim-boundary.ts`）が `@/` を解けること | §4 U10 の完了条件 |

### U1 依存の向きを全層で検査する

- **方式**: `scripts/lint-architecture.ts` を、生成器→描画だけでなく、層の表で検査する形にする。本プロジェクトのフォルダを次のように層へ割り当てる（2026-12-05 決定）。

  | 層 | フォルダ |
  | --- | --- |
  | 土台 | `utils`、`types`、`data`、`i18n` のキー定義 |
  | 状態と生成 | `context`、`state`（vanilla のストア）、`generators`、`simulation`、`runtime`、`services`（世界のデータを扱う物）、`io` |
  | 描画 | `renderers`、`canvas` |
  | UI | `ui`、`store`（React の束ね）、`controllers`、`dom` |
  | 起動 | `app.ts`、`main.ts`、`initViewLayers.ts` |

  `services` のうち表示や UI に近い物（`mapViewport.ts`・`ui-tour.ts`・`svgSnapshot.ts` など）は、UI の層として個別に登録するか `ui/` へ移す。型だけの import は層をまたいでよい。今ある違反は許可リストに載せ、**許可リストは減らす方向にしか変えられない**（`lint:sim-boundary` と同じ）。
- **最初に直す違反**: 描画→`store/optionsState`（13 ファイル）は `state/optionsStore` の vanilla のストアを読むように替える（中身は同じ）。生成器→`store`（6 ファイル）も同じ。`utils` の 12 ファイルは、UI を呼ぶ物（`editorHelpers.ts`・`populationHelpers.ts`・`domUtils.ts`・`mergeHelpers.ts`）を `ui/` へ移し、生成器を呼ぶ物（`graphUtils.ts`・`cultureBurialProfile.ts`）を `generators/` へ移す。
- **完了条件**: 新しい lint が `lint:legacy` に入り、許可リストが生成器・`utils` について 0 件。→ 2026-12-05 に `utils` 0 件で完了とし、生成器の残り 2 ファイルは U2 の完了条件へ移した（下の結果）。
- **規模**: 中（import の付け替えが大半）。

#### U1 の結果（2026-12-05）

- **検査の仕組み**: 別の lint は作らず、`lint:architecture`（`lint:legacy` に含まれる）の中で層を検査する（[scripts/architecture/layers.ts](../../scripts/architecture/layers.ts)）。import は TypeScript の構文木から読み、静的 import・`export … from`・`import()` を数え、型だけの物は除く。違反は [scripts/layer-allowlist.json](../../scripts/layer-allowlist.json) に「ファイル → 上の層の import 先」で載せ、行番号は載せない。一覧に無い違反と、もう要らない項目の両方で失敗する。`--update`・`--accept-new`・`--summary` は `lint:sim-boundary` と同じ使い方。これまでの生成器→描画の許可リスト（3 件。うち `burgs-generator.ts` の 2 件は該当の import がもう無かった）は層の検査に含まれるので廃止した。
- **層の表に足した物**（`docs/this-project.md`「依存の向き」に表を書いた）:
  - `simulation/deterministicMath.ts`・`ports.ts`・`events.ts` は土台。どれも他のモジュールを import せず、`utils` の 11 ファイルが `deterministicMath` だけを理由に違反になっていた。
  - `services/viewLayerService.ts`（SVG の層の選択）は描画。
  - `services/cellInfoService.ts` は UI。表示用の文字列を作り、UI のストアを読む。
- **数の違い**: §3 では `utils`→上の層を 12 ファイルと数えたが、層の表で検査すると 27 ファイルあった（上の `deterministicMath` の 11 を含む）。
- **直したこと**:
  - 設定の読み方: 描画 13・生成器 5・`io` 4 のファイルと `services/travelDirections.ts` を、`useOptionsState`（`store/optionsState`）から `optionsStore`（`state/optionsStore`）に替えた。中身は同じストア。
  - 降水量の表示の切り替え（年・月）は、vanilla のストア（`state/precipitationDisplayStore.ts`）と React の束ね（`store/precipitationDisplayState.ts`）に分け、生成器・描画は前者を読む。
  - `generators/index.ts` の `initModules()`（`initFonts()` を呼ぶだけ）を消し、`app.ts` が `initFonts()` を直接呼ぶ。`generators/index` の import は、中の副作用の import の為に `app.ts` に残した。
  - `markers-generator.ts` が `cellInfoService` から使っていた高さの表示（`getFriendlyHeight`・`getHeight`）を `services/heightFormat.ts` へ分けた。
  - `utils` のファイルの移動:

    | 元 | 先 | 理由 |
    | --- | --- | --- |
    | `domUtils.ts`・`editorHelpers.ts`（確認ダイアログ）・`mergeHelpers.ts`・`populationHelpers.ts`・`nameEditorHelpers.ts`・`nameGenerator.ts`・`aiDebugExporter.ts` | `ui/helpers/` | ダイアログ・DOM・UI のストアを使う。使う側は UI と起動だけ |
    | `editorHelpers.ts` のファイル名・ダウンロード・アップロード（`getFileName` など） | `io/fileTransfer.ts` | 保存・書き出し（`io`）と 3D の描画も使うので、UI へは移さず分けた |
    | `cultureBurialProfile.ts`・`technologyDevelopmentSpeed.ts`・`technologyRequirementEase.ts` | `generators/` | 生成器・設定のストアを読む |
    | `fixedBurgCrossings.ts` | `services/fixedBurgCrossingContract.ts` | `services/riverPhysicalGeometry.ts` を使う。同じ名前の `services/fixedBurgCrossings.ts` が既にあるので名前を変えた |
    | `debugUtils.ts` | `renderers/debugUtils.ts` | SVG の層に描くデバッグ表示。使う側は `draw-state-labels.ts` だけ |
    | `layerUtils.ts`（`layerIsOn`） | `store/layerUtils.ts` | UI のストア（`useLayerState`）を読む。描画からの 2 件は許可リストに残し、U3 で解く |

  - `graphUtils.ts` は丸ごと `generators/` へは移さず分けた。純粋な探索と多角形の関数は `utils` に残り、格子の生成（`generateGrid`・`calculateVoronoi`・`shouldRegenerateGrid`）は `generators/grid-generator.ts`、`worldContext` を読む `findCell`・`findAll`・`findClosestCell` は `services/worldCellLookup.ts` へ移した。`findClosestCell` は引数の `pack` を使わず `worldContext.pack` を読む今の動きのまま（変えると生成の結果が変わりうる）。セルの quadtree のキャッシュは `utils` 側の1つを共有する。`unitUtils.ts` の `formatPrice`（設定の貨幣の比率を読む）は `services/currencyFormat.ts` へ移した。
  - `utils` の一括の re-export（`@/utils`）から移した名前を外し、使う側の import を付け替えた（拡張の `hostUtils.ts`・`hostUi.ts` を含む）。移動と付け替えは TypeScript の構文木で import・export・`import()`・`vi.mock` の文字列だけを書き換えるスクリプトで行い、Biome で import を並べ直した。
- **残した違反**（許可リスト 69 件、24 ファイル）:
  - 生成器 2 ファイル: `resample.ts`（`main.ts` の生成の関数・`OceanLayers()`・`resetRulers()`）は U2 の 2. と 3.、`cultures-generator.ts` の `openAlert` は U2 の 5. で片付ける。**完了条件の「生成器 0 件」は U2 の完了条件に移す**（§5 のとおり U2 が U1 の生成器の違反の残りを片付ける）。`utils` は 0 件になった。
  - `io` 7 ファイル（読み込み・保存・書き出しの後の描画、ダイアログ、進捗の表示）。`io` を状態と生成の層に置いたが、`load.ts`・`save.ts`・`export.ts` は起動の層に近い。U2 6. と U5 で読み込みの流れを分ける時に、層の置き方ごと見直す。
  - `runtime/renderCoordinator.ts`（コミットを購読して描画を呼ぶ継ぎ目で、描画と UI のストアを読む）と `runtime/mapReadyTaskCoordinator.ts`。
  - 描画→UI 7 件（`populationOverviewState`・`viewModeState`・`layerUtils`・`tooltipService`）。
  - UI→起動 7 件（`main.ts`・`initViewLayers.ts` を読むコントローラなど）。
- **確かめたこと**（§4.0 の U1 の点検を含む）:
  - `tsc`・`biome check`・`npm run lint:legacy` が通った。`vite build`（本体）、`build:economy`、`build:characters` が通った。
  - `lint:sim-boundary`: 許可リストは変わらず、到達集合に `ui` は入らない。到達するモジュールは 931 → 932。増えたのは `graphUtils.ts`・`unitUtils.ts` から分けた `services/worldCellLookup.ts`・`services/currencyFormat.ts` で、`graphUtils.ts` が `Voronoi` を import しなくなったので `generators/voronoi.ts` が外れた。ほかは移動による名前の変更だけ。
  - **シミュレーション**: 変更の前のコード（`ee581534d`）で golden を作り、変更の後のコードと比べた。ブラウザと Node の両方で 0・30・365日が一致した。
  - vitest: 変更に関係するテスト（`vitest run --changed HEAD`、2,287 ファイル・7,150 件）のうち、失敗した 34 ファイル・62 件を変更の前のコードでも実行して比べた。新しく失敗したのは 1 件（拡張の CSV のテストの `vi.mock` の中の動的 import が `getFileName` の移動に追随していなかった）で、直した。残る 61 件は前のコードでも同じ名前で失敗する（`goldenParity` の 2 件は、U10 の結果に書いたリポジトリの golden のずれ）。E2E は実行していない。

### U2 生成をパイプラインとして宣言する

- **方式**:
  1. `getGenerationStages()` の 59 の段を、`{ id, stage, run }` の一覧（`GENERATION_STEPS`）として宣言する。`stage` は今の5つの段の区切り（段の確認の UI が使う）。計測は今の `measureGenerationStep` を一覧の実行側で一度だけ呼ぶ。
  2. `main.ts` にある生成の関数（`addLakesInDeepDepressions`・`openNearSeaLakes`・`defineMapSize`・`calculateMapCoordinates`・`calculateTemperatures`・`generatePrecipitation`・`reGraph`・`rankCells`）を `generators/` の担当のファイルへ移す。
  3. 段の途中の描画（`OceanLayers()`）を生成から外し、描画の側で行う。
  4. 段の確認（`runGeneratePipeline` の待ちと戻り）は起動の層に残し、一覧を回す実行器だけを `generators/` 側に置く。
  5. upstream の `report` に当たる、生成の間に集めた知らせを地図が出た後にまとめて見せる仕組みを `simulationView` に足す。`cultures-generator.ts` の `openAlert` はこれに替える。
  6. **DOM の無い環境での生成（2026-12-05 決定で目標に含める）**: 一覧を `lint:sim-boundary` の入口に足し、生成から到達するモジュールに DOM・描画・UI が入らないようにする。初めは今の違反を許可リストに載せ、減らしていく。最後に Node で「種 → 生成 → `.fmg` に保存 → 時間を進める」が通り、ブラウザで生成した地図とハッシュが一致することを確かめる。生成の段のうち描画に頼る物（`OceanLayers()` など）は 3. で外し、`viewContext.renderMap` で分けている所は描画の側へ移す。
- **得る物**: 段の順番が1か所で読める。部分的な再生成（高さの編集の後の作り直しなど）が同じ一覧の部分列で書ける。地図生成から時間進行までを DOM 無しで回せる。
- **完了条件**: 同じ種で生成した地図のハッシュが変わらない。`main.ts` から生成の関数が無くなる。層の許可リスト（`scripts/layer-allowlist.json`）の生成器の項目が 0 件になる（U1 から移した）。6. は、Node とブラウザで生成した地図のハッシュが一致すること。
- **規模**: 1.〜5. は中、6. は大（生成の到達集合の違反の数を数えてから見積もる）。
- **6. の詳しい設計**: [dom-free-generation.md](dom-free-generation.md)（2026-12-06）。段の一覧を `lint:sim-boundary` の入口に足すと、禁じたモジュールは許可済みの `viewContext` だけで、残りは `**` 31 か所だった。一時的なスクリプトで、Node の生成から `.fmg` の保存・30 日の進行まで DOM の失敗無しに通った。残る仕事は、`main.ts` と `controllers/options.ts` にある準備（種・キャンバスの大きさ・設定の無作為化・格子）と、UI の層にある生成の後のデータの仕事（土地利用・経済の決済の期）を共通の所へ移すことと、ブラウザとの比較。規模は中に下げた。2026-12-06 に完了した。Node の `npm run sim -- --generate` で作った地図は、州・世界・Frontier の 3 つの場合で、ブラウザで作った地図と 0 日・30 日・365 日の区画が一致した（時刻から来る区画を除く）。

#### U2 1.〜5. の結果（2026-12-05）

- **段の一覧**: [src/generators/generationSteps.ts](../../src/generators/generationSteps.ts) の `GENERATION_STEPS`（64 段、うち計測しない段 7）。各段は `{ id, stage, profile?, async?, when?, run }` で、`stage` は今の5つの区切り（`GENERATION_STAGES`、計測の名前もこれ）。段の間で受け渡す値（地下領域・ドワーフの山岳圏・入植の設定の読み取りなど）は、生成1回ごとの `GenerationRunContext` に置く。`state`（`getWorldState()` と同じ形）は段の区切りの初めに取る。前は段 2 だけ `defineMapSize`・`calculateMapCoordinates` の後に取っていたが、この2つは `state` が指す物（`pack`・`grid`・`options` など）を入れ替えないので同じ。
- **実行器**: `runGenerationStage(stage, context)`。同期の段は `await` しない（段の間に別のタスクが割り込まない、前と同じ動き）。計測は `measureGenerationStep` / `measureGenerationStepAsync` を一覧の側で一度だけ呼び、計測の名前は前と同じ（`Routes.generate` は2回目の id を `Routes.generate(beforeStates)` にし、計測の名前は `Routes.generate` のまま）。前に計測していなかった処理（`applyLabTerrain`・`preloadOceanCurrentClimate` など）は `profile: false` で計測しない。
- **起動の層に残した物**（`main.ts`）: `prepareGenerationStage()`（種・設定・格子の準備）、段の確認（`runGeneratePipeline` の待ちと戻り）、段の後の描画。
- **`main.ts` から移した生成の関数**:

  | 関数 | 先 |
  | --- | --- |
  | `addLakesInDeepDepressions`・`openNearSeaLakes` | `generators/depressionLakes.ts` |
  | `defineMapSize`・`calculateMapCoordinates` | `generators/mapCoordinates.ts` |
  | `calculateTemperatures` | `generators/temperature-generator.ts` |
  | `generatePrecipitation` | `generators/precipitation-generator.ts` |
  | `reGraph` | `generators/pack-generator.ts` |
  | `rankCells` | `generators/cellRanking.ts` |

  使われていなかった `isWetLand` は消した。`showStatistics` は地図の履歴と `map:generated` のイベントを扱う起動の処理なので `main.ts` に残した。
- **生成から描画を外した**:
  - `OceanLayers()`: 段 2 の初めから外した。生成の後は `world.generate` のコミットを受けた `renderCoordinator` が描き、段の確認のプレビューも自分で描くので、描く場所を足す必要は無かった。
  - `generatePrecipitation()` の風向きの矢印: 風向きは乱数も降水量も使わずに格子・座標・`options.winds` から決まるので、`getPrecipitationWindDirections()`（[precipitationModel.ts](../../src/generators/precipitationModel.ts)）に分け、描画の `redrawPrecipitationWindDirections()` がそれを使う。生成は段 2 の後、World Configurator の降水量の再計算と高さの編集の確定（erase・risk）は計算の後に描く。
  - `resetRulers()`: 段 1 から `prepareGenerationStage()` の終わりへ移した。`Resampler.process()`（Submap・Transform）の中の `OceanLayers()`・`resetRulers()`・`showStatistics()` は、呼ぶ側の道具へ移した。
- **知らせ（5.）**: `simulationView.report({ title, message })` で集め、生成が成功した後に `showGenerationReports()`（`ui/helpers/generationReports.ts`）が1つの窓で見せる。生成の初めに前の残りを捨てる。`cultures-generator.ts` の `openAlert`（厳しい気候の警告 2 件）はこれに替えた。文化の作り直し（Tools）と高さの編集の確定（erase）も、終わった後に同じ関数で見せる。
- **層の許可リスト**: 生成器の項目が 0 件になった（`resample.ts` 3 件、`cultures-generator.ts` 1 件）。`controllers/tools.ts` → `main.ts` も消え、許可リストは 64 件・21 ファイル。
- **移した時に直した物**（生成の結果は、新しく開いた画面では変わらない）:
  - `calculateTemperatures()` と `generatePrecipitation()` は、`main.ts` のモジュールの `options` を読んでいた。これは起動時の `worldContext.options` と同じ物だが、地図を読み込むと `load.ts` が `worldContext.options` を差し替えるので、その後の気温・風向きの設定（World Configurator が `worldContext.options` に書く）が効かなかった。移した先では `worldContext.options` を読む。`rankCells()` の `biomesData` も同じで、`worldContext.biomesData` を読む（読み込んだ地図や既定に戻したバイオームの居住性が効く）。
  - 海面の層の「random」の輪郭は `Math.random` を使っていたので、生成の途中（段 2 の初めと段の確認のプレビュー）で描くと生成の乱数の列がずれ、プレビューを見たかどうかで地図が変わっていた。地図の種から作る別の乱数（`Alea(seed + ":oceanLayers")`）に替えた。同じ地図では輪郭が毎回同じになる。既定のスタイルは「random」を使わない。
- **直さずに残した物**:
  - `addLakesInDeepDepressions()` は、React に移った時に無くなった `#lakeElevationLimitOutput` の要素から限度を読んでいたので、いつも既定の 80 になり、何もしていなかった。地図を変えない為に、移した後も限度 80（`DEPRESSION_LAKES_OFF_LIMIT`）を渡して何もしない。設定の `lakeElevationLimit`（既定 20、湖の出口の判定 `Lakes` が使う）をつなぐと地図が変わるので、つなぐかは別に決める。
  - `generators/index.ts` の `generateWorld()`（使われていない同期の別経路）はそのまま。
- **確かめたこと**: 下の U8 の結果と合わせて書く。

### U3 レイヤーの登録表を1つにする

- 詳しい設計: [layer-registry.md](layer-registry.md)（2026-12-05）。

- **方式**: `src/renderers/layers.ts`（新設）に、レイヤーごとに id・SVG の `<g>`・親・トグルの id・`draw`・`erase`・内容を保つか（`keepContent`）を1回だけ書いた順番つきの一覧を置く。`initViewLayers.ts` の DOM の作成、`DEFAULT_LAYERS`、`toggleX` の約30個、`PresentationData.layerOrder` の既定はこの一覧から作る。
- **注意**: レイヤーの id と SVG の id（`terrs`・`regions`・`cults` など）は保存データと拡張が使うので**変えない**。WebGL（deck.gl）の層との対応も一覧に持たせる。
- **完了条件**: レイヤーを1つ足すのに触るファイルが一覧の1か所（と描画関数）になる。保存した地図の表示中のレイヤーと順番が読み込み後に同じ。
- **規模**: 中〜大。U4 の後始末の継ぎ目になるので U4 より先にする。

### U4 世界を差し替える時の後始末とメモリ

- **方式**:
  1. U3 の一覧の `erase` を、その層の SVG とその層のモジュールのキャッシュを両方捨てる場所にする。生成・読み込み・高さの編集の確定で、新しい世界を採る**前に**一覧の全 `erase` を呼ぶ。
  2. 描画以外のキャッシュ（93 か所）は、世界の差し替えの時に呼ばれる登録口（`registerWorldTeardown`、新設）に後始末を登録する。`pack` の同一性で作り直す 16 か所は、次の描画まで古い世界を握り続けるので、この登録口に移す。
  3. ダイアログが閉じた後に地図のデータ（実体への参照・計算結果）を持ち続けないかを点検する。`addEventListener` のうち、開くたびに走るコードがページと同じ寿命の要素へ付けている物を `AbortController` か React の後始末に替える。
  4. three.js（`city3d`・3D 表示）の geometry・material・texture の `dispose()` が作った側にあるかを点検する。
  5. 2. の前に、93 か所を「作り直せるキャッシュ」「保存すべき状態」「地図ごとに初期化すべき状態」に分ける（§4.0）。保存すべき状態が見つかったら、後始末ではなく世界の保存の方へ回す。
- **完了条件**: 同じ地図を10回作り直した後と、同じ `.fmg` を10回読み込んだ後のヒープの増え方が、合格の目安以内（計測の方法は §7、目安は §8 の 4.）。
- **規模**: 中。点検の結果で増える。
- 詳しい設計: [world-teardown.md](world-teardown.md)（2026-12-05）。5. の分類の結果、「93 か所」は数え方の記録が無く、FMG のページから届くモジュールの状態を数え直すと 591（時間進行から届く物 310）だった。世界の入れ物（`worldContext`・`pack`・`grid`・`simulationContext`）は差し替えても同じ物のままなので、それをキーにする `WeakMap` と、`pack` の同一性で作り直す物は古くならない（同 §2.1）。同じプロセスで前に別の世界（同じセーブを先まで進めた物を含む）を進めると、次に読んだ世界の結果が変わっていた（同 §2.7）。原因は経路探索のキャッシュなどで、T2 で直した（同 §7）。

#### U4 の計測の結果（2026-12-05）

- 記録: [u4-world-heap-20261205.md](../analytics/u4-world-heap-20261205.md)。計測は `scripts/measureWorldHeap.mjs`（`npm run fmg:heap`）、スナップショットの比較は `scripts/diffHeapRetainers.mjs`。
- 1万点の地図を10回作り直しても、10回読み込んでも、GC の後のヒープは 1回あたり 0.5 MB 未満しか増えず、5万点でも傾きは変わらない。DOM ノードとリスナーも増えない。**古い世界は今も積み上がっていない。** 作り直しで増えた分の大半は V8 のコンパイル済みのコード。
- 読み込んだ後は、同じ世界を生成した後より 77〜81 MB 大きい（1回目だけ増え、その後は一定。拡張なしでも同じ）。土地利用の区画（`fmg.simulation.landUse.cells[].patches`、+22 MB）と、世界をキーにした `WeakMap` のキャッシュ（暦の重みなど 約 30 MB）が読み込みの後にだけ多い。この `WeakMap` のキーは差し替えても同じ物なので、差し替えでは捨てられない（[world-teardown.md](world-teardown.md) §2.1）。
- 差し替えの途中の最大値、高さの編集の確定・Submap・Transform・Advance Time・ダイアログを開いてからの差し替えは測っていない。
- 合格の目安は記録の「合格の目安の案」のとおりに決めた（2026-12-05、§8 の 4.）。

#### U4 の T6 の結果（2026-12-06）

- 記録: [u4-world-heap-20261206.md](../analytics/u4-world-heap-20261206.md)。同じ条件の5つの計測が全部、合格の目安（§8 の 4.）以内だった。傾きは 0.32〜0.66 MB/回。
- 測り直しで、作物の暦のキャッシュ（`seasonalCropClimate.ts` の `caches`）が世界の差し替えで捨てられず、2回目の読み込みで 約 30 MB 増えて目安を外れることが分かり、後始末で捨てるようにした（[world-teardown.md](world-teardown.md) §11）。
- 読み込みの後の +77〜81 MB は変わらない（目安に含めない）。

### U5 設定の区分

- **方式**: upstream の判定（「その要素を意図して作り直す以外に、この値を読む物があるか。あれば地図の値」）で、`OptionsState` の 292 項目を「地図」「次の生成の要望」「ブラウザの好み」に分ける一覧を作る。一覧を作る段階ではコードを変えない。
- 一覧から、**同じ値を2か所に持っている物**（`OptionsState` と `WorldOptions` の両方にあり、`load.ts` で書き写している物）を先に1つにする（第1段）。
- **第2段（2026-12-05 決定で作り直す）**: 設定を `map`（地図と一緒に保存）・`generation`（次の生成の要望、ブラウザに保存）・`app`（ブラウザの好み）の3区分の型に作り直す。
  - 時間進行が読む設定は `map` に入れる。今の世界の設定（`worldSettings`、文字列のレコード）は `map` の中の区画として残し、キー（`fmg-long-distance-trade` など、[glossary.md](../glossary.md)）は変えない。拡張の設定も同じ扱いにする。
  - 読み込みは upstream の原則どおり「検査してから区分ごと差し替える。混ぜない」。古い `.fmg`・`.map` の設定は U7 の移行で新しい形に変える。
  - `useOptionsState`（368 か所）は、区分ごとの読み書きの関数を通す形に段階的に替える。一度に全部を替えず、区分の型を先に作り、旧の平らな形を区分から作る写し（読み取り専用）で互換を保つ。
  - 第2段の詳しい設計は、第1段の一覧を作った後に別の設計書にする（規模が大きいため）。
- **完了条件（第1段）**: 一覧が本書の付録か別の文書にあり、二重の値が 0 件。
- **第1段の詳しい設計**: [options-sections.md](options-sections.md)（2026-12-06）。`OptionsState` の設定の値は 141（「292 項目」は数え違い）で、地図 69（うち地図に保存している 45、ブラウザにだけある 24）・生成 47・アプリ 21・スタイル 4 に分けた。二重の値は 45。`culturesSet` など9項目は `WorldOptions` の型にあるが誰も書かず、時間進行が `OptionsState` の `culturesSet` を読むので、読み込んだ地図の文化の組がブラウザの値で決まっている。
- **完了条件（第2段）**: 設定の型が3区分になり、`.fmg` に書くのは `map` だけ。古い地図を読んだ後の世界と golden のハッシュが変わらない。
- **第2段の詳しい設計**: [options-three-sections.md](options-three-sections.md)（2026-12-06）。第1段の後も、ブラウザにだけある地図の値が `OptionsState` に 24、その外に2つ（経済の較正の切り替え、貴族の人物の偏り）あり、Node の `--settings` が `OptionsState` に届かないことを記録し、K1〜K7 の段と決めること9つを書いた。`useOptionsState` は数え直すと 58 ファイル・246 か所（上の「368 か所」は数え方が違う）。
- **規模**: 一覧は小、作り直しは大。

### U6 描画の作法

- **方式**: 大きな地図（10万セル）で層ごとの描画時間とノード数を測り、重い順に、文字列を組んで `innerHTML` で1回書く形へ替える。座標から path を作る計算は DOM を書く関数から分け、DOM 無しで試せる純粋な関数にする（upstream の `heightmap-contours.ts` などの形）。
- **完了条件**: 対象の層の描画結果（SVG の文字列）が変わらないこと、または変わる理由を書くこと。
- **規模**: 層ごとに小。

### U7 移行の置き場

- **方式**: 「保存の形の変換」（古い形を今の形にする）と「読み込み時の修復」（アルゴリズムを流し直す）を分けて規則にする。
  - 形の変換は `io/auto-update.ts` の版の区画に置く。拡張の分は、拡張ごとの移行を版で登録して `auto-update` から一度だけ呼ぶ形にする。読む側（生成器・描画・編集・拡張）は今の形を前提にし、`?? 既定値` で古い形を補わない。
  - 修復は `LOAD_REPAIR_VERSIONS` に置く。upstream は「移行で生成器を流し直さない」とするが、本プロジェクトの修復（道路の作り直し・港の位置の見直し）は版で一度だけに限っているので、この形は残す。
- `io` の外の 13 ファイルの関数を、形の変換・修復・ただの初期化に分けて、形の変換だけを移す。
- **規模**: 小〜中。
- **詳しい設計**: [load-migration.md](load-migration.md)（2026-12-06）。数え直すと `io` の外で `migrate`・`normalize`・`backfill` で始まる関数を持つファイルは 47 で、移行・修復の関数を持つのはそのうち 9。FMG の `VERSION` が 1.125.1 のまま変わらないので、`.fmg` の形の変換は `auto-update.ts` ではなく `.fmg` の版の区画に置くことにした（同書 §6 の 2.、2026-12-06 決定。`auto-update.ts` は `.map` 専用として凍結する）。

### U8 生成器から DOM を外す

- `heightmap-generator.ts` の画像の読み取りで、画像をピクセルの配列にする部分（`canvas`）を UI の側へ移し、生成器は配列を受け取る。
- **規模**: 小。

#### U8 の結果（2026-12-05）

- `HeightmapGenerator.fromPrecreated()` は、画像を読んでピクセルの配列にする関数（`HeightmapImageReader`）を `installHeightmapImageReader()` で受け取り、`document`・`Image` を使わない。ブラウザの読み取り（canvas）は `ui/helpers/heightmapImageReader.ts` に移し、`app.ts` が起動時に入れる。入れていない環境（Node）では、PNG の高さの地図だけが失敗する（テンプレート・地球の地域・小島は使える）。前は画像の読み込みに失敗すると Promise が終わらなかったが、失敗として返すようにした。
- これで `src/generators/` の中で DOM を使う物は無くなった（`earthRegionHeightmap.ts` の `fetch` は残る。Node にもある）。

#### U2 1.〜5. と U8 の確かめたこと（2026-12-05）

- `tsc`・`biome check`・`npm run lint:legacy` が通った。`vite build`（本体）が通った。
- `lint:architecture`: 許可リストから生成器の 4 件と `tools.ts` → `main.ts` の 1 件が消えた（69 → 64 件）。`lint:sim-boundary`: 許可リストは変わらず、到達するモジュールは 932 のまま。
- **生成**: 変更の前のコード（`758ab7e19`）と後のコードで、同じ種の地図をブラウザ（Playwright、組み込み拡張 4 つを有効）で生成し、保存した `.fmg` を `goldenHash` の区画ごとに比べた。場合は 4 つ: 州のスコープの種 42、世界の種 7、PNG の高さの地図（`iceland`、U8 の経路）の種 11、Frontier の入植の種 5。違ったのは `world.mapId`・`world.mapHistory`（作った時刻）、`world.pack.bankRoutes`（処理時間の `ms`）、`simulation.extensions.characters` の `inputHash`（`mapId` を含む入力の文書の SHA-256）だけで、どれも時刻から来る（U10 の結果と同じ）。人物そのもの・`pack`・`grid` は一致した。風向きの矢印の数（`#prec #wind text`）も前後で同じ。
- **シミュレーション**: 前のコードで golden を作り（`test:sim-golden -- --update --env all`）、後のコードと比べた。ブラウザと Node の両方で 0・30・365日が一致した。ブラウザと Node の 0日・30日の `simulation.extensions.economy` の不一致は前のコードでも同じ（U10 の結果）。
- vitest: `vitest run --changed HEAD`（1,729 ファイル・5,347 件）で失敗した 16 件（9 ファイル。CE の画面・拡張の UI・`lichRealms` など）は、前のコードでも同じ 16 件が失敗する。`getPrecipitationWindDirections()` がモデルの風向きと一致するテストを `precipitationModel.test.ts` に足した。E2E は実行していない。
- 段の確認で各段を止めて見る流れ（「Generate entire map」を押さない操作）、Submap・Transform、高さの編集の確定、厳しい気候の警告の窓は、ブラウザで操作して確かめていない。

### U9 編集の実装を担当のモジュールへ（後回し）

- `WorldRuntime` はコミットとトピックの継ぎ目として残し、各コマンドの中身（市・国・宗教・標識・区域・連隊の編集）を担当の生成器のファイルの公開関数に移す。`WorldRuntime` は検証・コミット・通知だけを持つ。
- U1〜U4 の後、`worldRuntime.ts` を大きく触る時に合わせて行う。

### U10 `@/` の別名へ一括で書き換える（2026-12-05 決定）

- **方式**:
  1. `tsconfig.json` の `paths`（`"@/*": ["src/*"]`）、`vite.config.ts` と `vitest.config.ts` の `resolve.alias` を足す。
  2. 別名を解けるかを先に確かめる: `tsx` で動くスクリプト（`scripts/sim.mts`・`scripts/simGolden.mts`・lint の各スクリプト）、拡張の ZIP の構築（`npm run build:economy` など）、Web Worker、Playwright。`lint-architecture.ts`・`lint-sim-boundary.ts` が import の文字列を自分で解いている所は、`@/` を `src/` に読み替える処理を足す。
  3. 機械的な書き換えのスクリプトで、`src/` の外へ出ない2階層以上の相対 import を `@/…` に替える。同じフォルダと1つ上（`./`・`../`）はそのまま（upstream の規則「兄弟は相対」）。書き換えは1コミットにし、ロジックの変更を混ぜない。
  4. 動的 ZIP 拡張はホストのモジュールを import しない規則（[extension-system-guide.md](../extension-system-guide.md)）なので、拡張の中の import の扱いは、書き換えの前に組み込み拡張と動的拡張で分けて確かめる。
- **時期**: 書き換えは他のブランチとぶつかりやすいので、作業中のブランチが少ない時に、U1 の直前に行う（U1 の lint が `@/` を前提にできる）。
- **完了条件**: `tsc`・`npm run lint`・`npm run build`・`npm run test:sim-golden`・vitest の関連範囲が通る。`npm run sim` が Node で動く。
- **規模**: 中（書き換え自体は機械的、確かめる所が多い）。

#### U10 の結果（2026-12-05）

- **方式 3. を変えた**: 1つ上（`../`）も `@/` にした。upstream の実際のコードは親へ出る相対 import をほぼ全部別名にしており（`@/` 4,326 行に対し `../` 11 行）、`../` を残すと同じフォルダの外を指す import に2つの書き方が混ざるため。相対のまま残すのは同じフォルダ（`./`）だけ。
- **書き換え**: TypeScript の構文木で import・export・`import()`・`import("…")` 型・`vi.mock` などの文字列だけを書き換えるスクリプトで、3,439 ファイル・15,681 か所。正規表現で試した版は、テストの中の素材のソース文字列（CE の構造の検査のテスト）まで書き換えてしまったので使わなかった。書き換えの後、Biome の import の並べ替え（`organizeImports`）で 1,336 ファイルの import の順が変わった。
- **書き換えなかった物**:
  - `src/` の外（`scripts/`・`docs/`）を指す 48 か所。
  - 廃止予定の `src/city-generator`。
  - `vite.config.ts` が `scripts/lib/raceCatalog.ts` を通して読み込む2ファイル（`src/data/hybridRaceTraits.ts`・`src/extensions/characters/data/raceTypes.ts`）。Vite の設定ファイルを読む時の bundler は `@/` を解けないので、相対のままにし、理由をコメントに書いた。
- **設定**: `tsconfig.json` の `paths`、`vite.config.ts`・`vite.extension.config.ts`・`vitest.config.ts`・`vitest.browser.config.ts` の `resolve.alias`。`tsx`（Node のスクリプト、Node の Worker）と esbuild（`lint:sim-boundary`）は `tsconfig.json` の `paths` をそのまま読むので、手を入れていない。
- **スクリプト**: `vite.config.ts` を読まずに Vite を起動する `scripts/` の 51 本（`createServer({ configFile: false, … })`、`runnerImport(…, { root })`）は `@/` を解けなかったので、`resolve: { tsconfigPaths: true }` を足した。`scripts/cityGenerationAuditWorker.mjs`（CE の監査の CLI）は vitest の全件で失敗して見つかった。ほかは同じ形なので一括で直し、`createServer` に同じ設定を渡して `@/` を使うモジュールを読めることを確かめた（ブラウザを使う各スクリプトそのものは実行していない）。
- **lint**: `lint-architecture.ts` の許可リストを `@/renderers/…` に替え、`@/renderers` を描画の import と判定するようにした。CE の構造の検査（`scripts/city-editor/architecture.ts`）は相対の import しか解いていなかったので、`@/` を `src/` に読み替えるようにした。直さないと CE の層の検査が黙って効かなくなるところだった。
- **確かめたこと**（§4.0 の U10 の点検を含む）:
  - `tsc`・`biome check`・`npm run lint:legacy` が通った。`lint:sim-boundary` の到達集合は書き換えの前後で同じ（931 モジュール）。
  - `vite build`（本体）、`build:economy`、`build:characters` が通った。本番ビルドを `vite preview` で開き、FMG で地図を最後まで生成でき、CE・MV・RE・DE のページが読み込まれ、ページのエラーが無いことを確かめた。
  - **シミュレーション**: 書き換えの前のコード（`b309804c4`）で golden を作り、書き換えの後のコードと比べた。ブラウザと Node の両方で、0・30・365日が一致した。
  - **生成**: 種 42・7 の世界の地図を前後で生成して比べた。違いは `mapId`・`mapHistory`（作った時刻）と `bankRoutes` の処理時間（`ms`）だけで、`ms` は同じコードで2回生成しても違う。
  - vitest の全件（全ファイルの import が変わり、import の順も変わったため、AGENTS.md の「広範囲への影響を具体的に説明できる場合」として実行した）: 1,495 ファイル・11,424 件のうち 127 件が失敗。1 件は上の CE の監査の CLI で、直した。残る 126 件（55 ファイル、CE の生成・建物のモデル・UI の部品など）は、書き換えの前のコードでも同じ 126 件が失敗することを、同じファイルを両方で実行して確かめた（失敗したテストの名前の一覧が一致）。E2E（Playwright）は実行していない。
- **気付いたこと（本計画の範囲外）**:
  - リポジトリの golden（`src/simulation/__golden__/browser.json`・`node.json`）は、書き換えの前のコードでも 0日から5つの区画が合わない（`goldenParity.node.test.ts` も失敗する）。いつの変更で合わなくなったかは調べていない。
  - 書き換えの前のコードでも、ブラウザと Node の 0日・30日の `simulation.extensions.economy` が一致しない（365日は一致）。
- **これからの規則**: 同じフォルダの外を指す import は `@/`、同じフォルダは `./`。`docs/this-project.md` に書いた。

## 5. 進める順

| 順 | 項目 | 理由 |
| --- | --- | --- |
| 1 | U10 | U1 以降の lint とファイルの移動が `@/` を前提にできる |
| 2 | U1 | 以降の作業で違反が増えないようにする安全網。小さい付け替えが中心 |
| 3 | U8、U2 1.〜5. | U2 は U1 の生成器の違反の残りを片付ける。U8 は U2 の中で行う |
| 4 | U4 の計測だけ | 手を入れる前の今のヒープの増え方を測り、合格の目安を決める |
| 5 | U3 | U4 の継ぎ目になる |
| 6 | U4 | キャッシュの分類（U4 の 5.）から |
| 7 | U7 | U5 第2段の古い設定の移行の置き場になる |
| 8 | U5 第1段 → 第2段 | 第2段は別の設計書を先に書く |
| 9 | U2 6. | U5 第2段で設定が DOM・`localStorage` から離れた後のほうが楽 |
| 随時 | U6 | 計測で重いと分かった層から |
| 後 | U9 | `worldRuntime.ts` を大きく触る時 |

## 6. 文書

- [docs/this-project.md](../this-project.md) の upstream のクローンの場所（`/Users/h-yamaguchi/Projects/fmg-upstream`）を、今の場所（`/Volumes/mm1ed1/projects/fmg-upstream`）に直す。
- U1 の層の表と U7 の移行の規則は、その項目を終えた時に `docs/this-project.md` に「依存の向き」「移行」の節として書く。

## 7. 計測

- U2: 同じ種で生成した `pack` と `grid` のハッシュを、変更の前後で比べる。既存の生成の計測（`generationProfiler.ts`）の段の名前は変えない。
- U2 6.: Node で生成した地図とブラウザで生成した地図の `pack`・`grid`・`simulation` のハッシュ。
- U4: 手を入れる前に一度測り、合格の目安を決める。Playwright で同じ種の地図を10回作り直し、`performance.memory`（Chromium）または `--expose-gc` の下でヒープの大きさを記録する。E2E は AGENTS.md に従い、この計測の時だけ明示して実行する。
  - 2026-12-05 に測った。`scripts/measureWorldHeap.mjs` は DevTools Protocol で GC をかけてから `Runtime.getHeapUsage` と `Memory.getDOMCounters` を読む。作り直し（`--mode regenerate`）のほかに、同じ `.fmg` の読み込み（`--mode load`）も測る。U4 の後は同じ条件（記録の「条件」）で測り直して比べる。
- U6: 10万セルの地図で、層ごとの描画時間（`log.time` 相当）と `querySelectorAll("*").length`。

## 8. 決めたこと（2026-12-05）

1. **U1 の層の割り当て**: §4 U1 の表のとおり。`services` の UI に近い物は UI の層として扱う。
2. **U10 の `@/` の別名**: 機械的に一括で書き換える（約 11,000 行、1 コミット）。§4 U10。
3. **U5 の第2段**: `map` / `generation` / `app` の3区分に作り直す。詳しい設計は第1段の後に別の設計書にする。
4. **U4 の合格の目安**: 今のコードを計測してから決める。→ 計測の後、次のとおりに決めた（[u4-world-heap-20261205.md](../analytics/u4-world-heap-20261205.md) の条件で測る）。
   - 作り直し・読み込みのそれぞれ10回で、run 1→10 の傾きが 1 MB/回 以下、かつ 5万点の傾きが 1万点の傾き + 0.5 MB/回 以下。
   - DOM ノードとリスナーが run 1 と run 10 で同じ（リスナーは ±20 まで）。
   - run 10 の値が記録の表の値を超えない（同じ条件で 2% までの揺れは許す）。
   - 読み込みの後の +77〜81 MB と、差し替えの途中の最大値は目安に含めない。
5. **生成を DOM 無しで回すこと**: 目標に含める。§4 U2 の 6.。

あわせて、upstream にはシミュレーションの機能が無いので、各項目でシミュレーションへの悪い影響が無いかを §4.0 の点検で確かめることにした。

## 9. まだ決めていないこと

- U2 6. の5つは 2026-12-06 に決めた（[dom-free-generation.md](dom-free-generation.md) §8）。
- U5 第2段の決めることは 2026-12-06 に決めた（[options-three-sections.md](options-three-sections.md) §6）。
