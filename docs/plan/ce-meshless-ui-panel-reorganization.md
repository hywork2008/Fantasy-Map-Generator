# CE meshless パネル UI 再構成設計書（mesh-first 準拠のウィンドウ分離と生成導線の統合）

- 作成日: 2026-12-16
- 状態: U0〜U4 完了（2026-12-16、判断 1〜3 すべて推奨案 A で確定＋`plotFabric === "burgage-village"` 時の人口上限 2000 自動連動を含めて実装・検証完了。次は砦の敷地・地形再設計 [ce-meshless-fort-site-and-terrain-redesign.md](./ce-meshless-fort-site-and-terrain-redesign.md) の R0 へ進む）
- 対象: CE meshless の UI レイアウトおよびパネル群（`src/city-editor/components/vector/VectorEditorPage.ts`、`VectorGenerationPanel.ts`、`VectorCitySettingsPanel.ts`、`VectorPresentationPanel.ts`、`VectorEditPanel.ts`、`VectorPlacementPanel.ts`、`VectorObjectPanel.ts`、`VectorFabricHousePanel.ts`、`VectorEnvironmentPanel.ts`、`VectorMarketAreaPanel.ts`、`VectorShipPanel.ts`、`VectorLedgerPanel.ts`、`VectorLandmarkPanel.ts`、`VectorWorkbench.ts`、`VectorNetworkPanel.ts`、および共通フローティングウィンドウ基盤）
- 参照する基準 UI: CE mesh-first（`src/city-editor/components/CityEditorPage.ts` および `src/city-editor/index.html` の `.ce-panel` 系フローティングウィンドウ構成）

---

## 1. 背景と現状の問題

### 1.1 mesh-first と meshless の構造的な乖離

mesh-first（`CityEditorPage.ts`）では、画面全体を地図キャンバス（`.ce-canvas`）とし、用途ごとに責務を分離した **6 つのドラッグ・折りたたみ可能なフローティングウィンドウ（`.ce-panel`）** を配置している。

- `TOOLS`（`ce-toolbar`）: 描画・配置・計測ツール
- `DOCUMENT`（`ce-document`）: 新規・開く・保存・書き出し・シミュレータ連携・表示設定
- `GENERATE`（`ce-generate`）: 生成モード・人口・生成設定・生成実行ボタンが 1 パネルで完結
- `INSPECTOR`（`ce-inspector`）: 選択中オブジェクトの情報表示と編集
- `OBJECTS`（`ce-groups`）: オブジェクト・レイヤー一覧
- `HISTORY`（`ce-history`）: Undo / Redo と履歴一覧

これに対し、現行の meshless（`VectorEditorPage.ts`）は、mesh-first のフローティングウィンドウ基盤を一切使わず、**画面左側に幅 `310px` の単一 `<aside>`（`controls`）を置き、責務の異なる 15 以上の UI 要素を上から無秩序に縦積みしている**。

### 1.2 具体的な操作性の破綻

1. **都市・砦の生成導線が分断され、上下往復を強いられる**:
   - mesh-first では `GENERATE` パネル内で `Generation mode` と `City population (people)` を変えてそのまま生成ボタンを押せば完結する。
   - meshless では、`Meshless city generation`（`VectorGenerationPanel`）を展開して下部の `Target population` を入力し、さらに別の折り畳み `City settings`（`VectorCitySettingsPanel`）を展開して `Settlement group` を `fort` に切り替え、再び上部の `Generate city` ボタンまでスクロールして戻る必要がある。
   - しかも `Settlement group` 自体が `VectorGenerationPanel` と `VectorCitySettingsPanel` の双方に重複配置され、同期リスナーでつじつまを合わせている。
   - この煩わしさのため、利用者が `Target population = 5000` の既定値のまま `Settlement group = fort` だけを切り替えて生成せざるを得なくなり、意図しない 5,000 人規模の砦（巨大都市円・山腹の大量軍営）を生む誘因にもなっていた。
2. **責務の異なるメニューが 1 本の縦長リストに混在している**:
   - ファイル操作（新規・開く・保存・シミュレータ連携）、履歴（Undo / Redo）、土地利用設定、2D/3D 表示切替、旧形式コピー移植（4 ボタン＋レポートリスト）、都市生成、都市設定、依存更新、配置物インスペクタ、オブジェクト配置、街区住宅インスペクタ、環境・施設インスペクタ、市場エリア配置、船配置、自由台帳、ランドマーク配置、パス一覧・ネットワーク編集が、区切りも整理もなく 1 つの `<aside>` に並んでいる。
3. **地図ビューポートが常時圧迫される**:
   - 左側に `310px` の固定サイドバーが常駐するため、2D/3D の確認時に地図領域が狭くなり、不要なパネルを折りたたんで画面を広く使うことができない。

---

## 2. 再構成の基本方針

1. **mesh-first と同一のフローティングウィンドウ基盤（`.ce-panel`）を採用する**:
   - `CityEditorPage.ts` の `floatingWindow`（タイトルバー・ドラッグ移動・折りたたみ・画面端クランプ・前面化）を共通モジュール `src/city-editor/components/floatingWindow.ts` へ抽出し、mesh-first と meshless の双方で共有する。
   - meshless の地図ビューポート（2D SVG / 3D Three.js）を画面全体（`100% × 100%`）へ広げ、その上にフローティングウィンドウを重ねる。
2. **6 つの責務別ウィンドウへ完全に再編する**:
   - ファイル保存・表示（`DOCUMENT`）、生成（`GENERATE`）、配置・描画ツール（`TOOLS`）、選択中オブジェクト情報（`INSPECTOR`）、オブジェクト一覧（`OBJECTS`）、履歴（`HISTORY`）へすべての UI 要素を分類・移設し、単一の縦長 `<aside>` を廃止する。
3. **`GENERATE` ウィンドウで「選んで押すだけ」の最短導線を実現する**:
   - `GENERATE` ウィンドウの最上部に **主要操作ブロック（常時展開・スクロール不要）** を配置する:
     - **生成ボタン（`Generate city`）**・キャンセル・採用ボタン・ステータス表示
     - **集落群（`Settlement group`）**（`VectorGenerationPanel` と `VectorCitySettingsPanel` の重複を解消し 1 箇所に一本化）
     - **人口（`Target population`）**（`Settlement group` が `fort` に切り替わった時、上限 `FORT_MAX_POPULATION = 1000` を超えていれば自動で適切な既定/上限値へクランプ・同期し、UI 上でも目安を明示する）
     - **シード（`Seed`）**
   - その下の詳細設定（`VectorCitySettingsPanel` の地形・城郭・市壁・建物、`VectorGenerationPanel` のステージ・骨格詳細など）は、カテゴリ別のタブまたは整理された折り畳みセクションとして同一 `GENERATE` ウィンドウ内に収める。
4. **`INSPECTOR` をコンテキスト連動型にする**:
   - 地図上のオブジェクトをクリックした時、選択種別（配置物 / 街区住宅 / 城郭・施設・区画 / 船 / パス）に応じて該当する情報パネルだけを `INSPECTOR` ウィンドウに表示し、無関係な空パネルが縦に並ぶ状態を無くす。
5. **既存テスト・DOM 契約（`dataset`・クラス名）を極力維持する**:
   - `data-generation-field`、`data-generation-action`、`data-city-setting`、`.ce-vector-save` / `.ce-vector-undo` / `.ce-vector-redo` 等の既存フックを維持し、単体テスト・結合テストの破綻を防ぐ。

---

## 3. ウィンドウ別の機能マッピング（棚卸しと移設先）

| ウィンドウ | クラス / 初期位置 | 初期状態 | 収容する機能（移設元） |
| --- | --- | --- | --- |
| **GENERATE** | `ce-generate`（上部中央） | 展開 | **最上部（常時表示）**: `Generate city` / Cancel / Adopt ボタン、ステータス、`Settlement group`、`Target population`（`fort` 連動クランプ付き）、`Seed`。<br>**下部（カテゴリ別タブまたは折り畳み）**: 地形・要害設定（`fortTerrain`・`fortRelief`・`elevationRelief` 等）、城郭・市壁設定（`castleStyle`・`wallShape`・`townWallRings` 等）、建物・街区設定（`historicalPeriod`・`plotFabric`・`housingCulture` 等）、生成詳細（ステージ・診断・設定ギャップ・計測タイミング） |
| **DOCUMENT** | `ce-document`（左上内側） | 展開（またはコンパクト表示） | ファイル操作（新規・サンプル・開く・保存）、City Simulator 連携（シミュレータで開く・快適性チェック）、表示切替（`VectorPresentationPanel` の 2D / 3D 切替・表示オプション・土地利用 `landUseBox`・森林上限）、メッシュ版へ戻る、旧形式コピー/復元（`copyLegacy` 等は「移行ツール」折り畳みへ退避） |
| **TOOLS** | `ce-toolbar`（左上） | 展開 | オブジェクト配置・描画ツールの切替パレット: 選択/計測ツール、道路・橋・ノード編集（`VectorNetworkPanel`）、オブジェクト配置（`VectorObjectPanel`）、市場エリア配置（`VectorMarketAreaPanel`）、船配置（`VectorShipPanel`）、ランドマーク配置（`VectorLandmarkPanel`）、自由配置台帳（`VectorLedgerPanel`） |
| **INSPECTOR** | `ce-inspector`（右上） | 選択時に自動展開（未選択時は案内のみ） | 選択種別に応じたコンテキスト表示: 配置物（`VectorPlacementPanel`）、街区住宅（`VectorFabricHousePanel`）、施設・城郭・区画（`VectorEnvironmentPanel` の情報/編集部分）、選択パス編集（`VectorWorkbench` のパス操作）、編集の依存反映（`VectorEditPanel` のステータス・反映） |
| **OBJECTS** | `ce-groups`（左下） | 折りたたみ | パス・施設・オブジェクト一覧（`VectorWorkbench` の `.ce-vector-paths` 等） |
| **HISTORY** | `ce-history`（右上内側） | 折りたたみ | `Undo` / `Redo` ボタン、履歴一覧・リビジョン表示 |

※画面下部のステータスバー（`.ce-status`）に現在のパス数・ノード数・リビジョン・計測結果を集約し、ビューポート右上のモード切替（`createModeSwitch`）は mesh-first と同じ位置に統一する。

---

## 4. `GENERATE` ウィンドウの詳細設計

### 4.1 レイアウト構造（往復ゼロの 1 画面完結）

```text
┌─ GENERATE ──────────────────────── [−] ┐
│ [ Generate city ]  [ Adopt ] [ Cancel ]│  ← 最上部：生成実行（常時アクセス可能）
│ Status: Ready                          │
├────────────────────────────────────────┤
│ Settlement group  [ fort           ▾ ] │  ← 最重要3項目：展開・スクロール不要
│ Population        [ 400            ]   │     ※fort選択時は上限1000へ自動適合
│ Seed              [ 7o2luz    ] [🎲]   │
├────────────────────────────────────────┤
│ [ Basic ] [ Terrain ] [ Walls ] [ Adv ]│  ← 詳細設定タブ（必要時のみ切替）
│  (選択中タブの設定項目のみ表示)         │
│  ...                                   │
└────────────────────────────────────────┘
```

### 4.2 `Settlement group` / `Plot pattern` と `Target population` の連動規則

1. `Settlement group` を `"fort"` に変更した時、`Target population` の現在値が `FORT_MAX_POPULATION`（`1000`）を超えている場合は、中世砦の標準的な既定値（`350` 人）へ自動変更し、入力欄の `max` 属性・注記に上限 `1000` を明示する（上限 `1000` までは手動変更可）。
2. `Plot pattern`（`plotFabric`）を `"burgage-village"` に変更した時、`Target population` の現在値が `BURGAGE_VILLAGE_MAX_POPULATION`（`2000`）を超えている場合は、上限内（例: `800` 人または `2000` 以下）へ自動変更し、入力欄の `max` 属性・注記に上限 `2000` を明示する（上限 `2000` までは手動変更可）。
3. `Settlement group` や `Plot pattern` を上限の無い種別（`"city"` / `"compact-medium-v2"` 等）へ戻した時は、上限制約を解除する。
4. `VectorCitySettingsPanel` 側に重複していた `Settlement group` セレクトは廃止（または `GENERATE` 最上部の 1 つへ統合）し、設定箇所を 1 箇所に一本化する。

---

## 5. 段階的な実装計画（Phase U0〜U4）

| 段階 | 内容 | 主な対象ファイル | 完了の基準 |
| --- | --- | --- | --- |
| **U0** | `floatingWindow` の共通モジュール抽出 | 新設 `components/floatingWindow.ts`、`CityEditorPage.ts`、`index.html` | mesh-first の既存挙動・テストを一切変えずに `floatingWindow` を共有化 |
| **U1** | `VectorEditorPage.ts` の 6 ウィンドウ骨格化と画面全体ビューポート化 | `VectorEditorPage.ts`、`index.html` | 単一の縦長 `<aside>` を廃止し、6 つの `.ce-panel` へ既存パネルを振り分け。既存テスト全通過 |
| **U2** | `GENERATE` ウィンドウの統合・整理（最上部への主要項目集約、タブ化、`Settlement group` 重複解消、`fort` 人口連動） | `VectorGenerationPanel.ts`、`VectorCitySettingsPanel.ts`、`VectorEditorPage.ts` | `GENERATE` ウィンドウ内でスクロール往復なしに `fort` 選択→人口確認→生成が可能 |
| **U3** | `TOOLS` / `INSPECTOR` / `DOCUMENT` / `OBJECTS` / `HISTORY` の整理とコンテキスト連動 | `VectorEditorPage.ts`、`VectorPresentationPanel.ts`、`VectorWorkbench.ts`、各配置/インスペクタパネル | 選択対象に応じた `INSPECTOR` 表示、ツールパレット切替、旧形式コピーの折り畳み退避が完了 |
| **U4** | UI 結合テスト・3D/2D 動作確認・次工程（砦の敷地・地形再設計 R0）への引き継ぎ | `CityEditorPage.vector.test.ts`、各 `Vector*Panel.test.ts` | 関連テスト・`npm run lint` 全通過。ブラウザ目視で mesh-first と一貫した操作性を確認 |

---

## 6. 確定した設計判断（2026-12-16）

判断 1〜3 はすべて推奨案 **A** で確定した。あわせて `plotFabric === "burgage-village"` 時の人口上限（`2000`）自動連動を追加した。

| # | 判断事項 | 確定した案 | 採らなかった案 |
| --- | --- | --- | --- |
| 1 | `GENERATE` ウィンドウ内の詳細設定の表示形式 | **A**: 上部に「生成ボタン＋`Settlement group`・`Population`・`Seed`」を固定し、下部の詳細設定を **タブ切替（Basic / Terrain / Castle & Walls / Advanced）** にする | B: 下部を `<details>` 折り畳みにする |
| 2 | `Settlement group` を `fort`（および `plotFabric` を `burgage-village`）に切り替えた時の `Target population` 自動調整 | **A**: 上限（`fort`: `1000`、`burgage-village`: `2000`）を超えていたら妥当な既定値（`fort`: `350`、`burgage-village`: `800`）へ自動変更し、上限までは手動変更可とする | B: 上限値そのままにクランプする |
| 3 | 旧形式コピー移植（`Copy legacy city` 等 4 ボタン）の扱い | **A**: `DOCUMENT` ウィンドウ内の「移行ツール（折り畳み）」へ退避する | B: `DOCUMENT` ウィンドウにそのまま並べる |
