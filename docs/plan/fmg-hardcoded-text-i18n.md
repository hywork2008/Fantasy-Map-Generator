# FMG の画面に直書きした英語の多言語化

2026-12-08（同日、Gemini のレビューを確かめて反映（§8）、決めることを推奨案で決め（§6）、I0 を実装（§9）、I1 を実装（§10）、I2 を実装（§11）、I3 を実装（§12）、I4 を実装（§13）、I5 を実装（§14））

## 1. 目的と範囲

表示言語（`fmg-language`、新しい環境の既定は `en`）を日本語にしても、FMG の多くの画面・通知・地図の上の文字が英語のまま出る。この文書は、その英語を調べた結果と、訳語の一覧（`src/i18n/locales/en.json`・`ja.json`）へ移す方針と段を決める。

- 対象は FMG（`src/app.ts` 起点）の画面と、組み込みの拡張（Characters・Economy・Nobility・Shipbuilding など）。
- CE・RE・DE・MV は対象外（`editors.*.json` に英語と同じ値の項目が315あり、大半は CE。別の文書で扱う）。
- 2026-12-08 に先に直した物（§2.3）はこの文書の段に含めない。

## 2. 今の仕組み

### 2.1 訳語の一覧と切り替え

- i18next（`src/i18n/index.ts`）。訳語の一覧は言語ごとに `en.json`・`ja.json`（FMG）、`dialogs.en.json`・`dialogs.ja.json`（FMG のダイアログ、`dialogs.*`）、`editors.en.json`・`editors.ja.json`（CE など）で、`CATALOG_FILES` に並べて1つの名前空間 `translation` に合わせて読む。`fallbackLng` は `en`。ファイルは最上位の区画ごとに分け、同じ区画を2つのファイルに置かない（決めること7。`src/i18n/index.test.ts` が検査する）。
- React の部品は `useTranslation()` の `t`、React の外は `i18n.t()` を使う。言語を変えると React の部品は描き直されるが、React の外でモジュールを読んだ時や呼んだ時に作った文字列は変わらない。
- 開いたまま残るダイアログの題は、React の部品が `t("dialogs.titles.…")` で出しているので、言語の切り替えに追従する。
- シミュレーションのコアは `src/i18n/` を読めない。`lint:sim-boundary`（`scripts/lint-sim-boundary.ts` の `FORBIDDEN_MODULES`）が `src/i18n/`・`src/io/`・`src/controllers/` と `src/services/tooltipService.ts` を禁じている。層の検査（`lint:architecture`）では `i18n` は土台（foundation）の層で、モデルの層から読んでも通るので、守るのは `lint:sim-boundary` の方である。
- 検査（`src/i18n/index.test.ts`）:
  - 英語と日本語の一覧が同じキーを持つこと（既存）。
  - 英語と同じ値の日本語が無いこと。ただし、利用者がそのまま打つ識別子・書式の例として7項目を除く（2026-12-08 に追加）。

### 2.2 保存データの英語を表示の時に訳す関数

生成器が世界に英語の文字列を書き、それを画面に出す所では、保存データを変えずに表示の時に訳す関数を使っている。

| 関数 | 置き場 | 訳す物 |
| --- | --- | --- |
| `getCharacterTitleLabel` | `src/extensions/characters/utils/characterLabels.ts` | 人物の称号（`TitleHolding.title`） |
| `getCharacterRoleLabel` | 同上 | 人物の役割（`CharacterRole.label`） |
| `getRosterRoleLabel` | 同上 | 人物の台帳の役職名（`RosterRole.name`） |
| `getRosterOrganizationLabel`・`getRosterReasonLabel`・`getRosterOccupationLabel`・`getRosterErrorLabel` | `src/extensions/characters/utils/rosterLabels.ts` | 台帳の組織名・人員の根拠・職業・台帳の操作のエラー |
| `getCraftDomainLabel` | `src/i18n/craftDomainNames.ts` | ギルドの業種（`CraftKnowledgeDomain`） |

どれも、生成器が書いた形と一致した時だけ訳し、利用者が書いた・名前を変えた文字列はそのまま出す。台帳の操作のエラーは、シミュレーションの側が英語の文で投げ、画面の側で訳している。

### 2.3 2026-12-08 に直した物

- 人物の概要（Characters Overview）の Organizations & families タブ: 役職名・組織名・人員の根拠・職業・操作のエラー。
- Guild overview と Burg Editor のギルドのタブの業種。
- 日本語が英語のままだった項目: Craft Calibration（`extensions.calibrationOverview.*`）、`extensions.guildOverview.workersTipCalibrated`、異名 `characters.epithetNames.foolish_king` / `wise_king`、`dialogs.burgEditor.preview`。

## 3. 調べた結果

数は、文字列の形から拾った概算（2026-12-08）。誤検出を少し含む。

### 3.1 React の部品に直書きした英語

`src/ui`・`src/extensions` の `.tsx` で、次の英語を数えた。

| 種類 | ファイル | か所 |
| --- | --- | --- |
| JSX の文字と、`title`・`placeholder`・`aria-label`・`alt`・`label` の属性 | 103 | 約1,000 |
| 説明の吹き出し `data-tip` の属性 | 78 | 約1,025 |
| ボタンの一覧（`buttons`）の `label: "…"` | — | 約56 |

属性と JSX の文字の分け方（`data-tip` を除く）:

| 場所 | ファイル数 | か所 |
| --- | --- | --- |
| `src/ui/dialogs` | 77 | 約650 |
| `src/ui/components` | 10 | 約230 |
| `src/extensions/nobility` | 2 | 約46 |
| `src/extensions/economy` | 6 | 約45 |
| `src/extensions/characters` | 6 | 約17 |
| `src/extensions/shipbuilding` | 2 | 約10 |

`data-tip` の多いファイル: Style のタブ（`StyleElementControls.tsx`、88）、ReligionsEditor（39）、StatesEditor（36）、TemplateEditor（35）、CulturesEditor（34）、BurgGroupsEditor（34）、NamesbaseEditor（33）、Nobility の `PlayerCharacterPanel.tsx`（31）。

- 翻訳を一度も使っていないダイアログが20個（`src/ui/dialogs` の103個のうち）: BiomesEditor、BurgGroupsEditor、CoastlineSettingsEditor、CoastlineEditor、ElevationProfile、EmblemEditor、DiplomacyEditor、HeightmapSelection、ImageConverter、PopulationChange、NotesEditor、HeightmapScheme、Preview3d、RouteGroupsEditor、MilitaryOptions、RouteEditor、RouteCreator、ZonesEditor、RouteJoin、Selection。
- 翻訳を使っているのに直書きが多い物: Style のタブ（`StyleElementControls.tsx`、約160か所）、StateNameEditor（約70）、ProvinceNameEditor（約40）、UI 設定のタブ（約35）、Nobility の `PlayerCharacterPanel.tsx`（約60）、UnitsEditor（約30）、Options3d（約30）。
- 共有の部品: `Toast`（"Click to dismiss"）、`PopulationPyramid`（Male / Female）、`ZoomLevelIndicator`・`MapReadyTaskStatus` の `aria-label`、`CustomizationMenu`。
- 人物・経済: Burg Editor の Characters・Treasury・Guilds・Inns・Goods の各タブ、`StateFiscalReportTab`、`StatesEditorPersonalityTab`、`CharactersStatsTable` の "No characters found"。
- upstream 由来: `UpstreamAboutContent.tsx`（188行。Azgaar の紹介・支援の案内・コミュニティへのリンク）。

### 3.2 React の外の通知・確認

| 種類 | か所 | 主な場所 |
| --- | --- | --- |
| 通知 `tip("…")` | 約330 | `src/controllers` 176、`src/extensions` 65、`src/ui` 32、`src/io` 26、`src/services` 25、`src/main.ts` 3 |
| 確認・警告・入力のダイアログ | 約80 | `openConfirm` 36、`confirmationDialog` 24、`openAlert` 11、`openPrompt` 8、`openRichDialog` 1。本文と `title` |
| トースト `addToast("…")` | 3 | `DebugSnapshotDialog.tsx` |
| 画面の案内 | 約22 | `src/services/ui-tour.ts` の題と本文 |
| 画面に出る `throw Error("…")` | 約19 | `src/ui`・`src/controllers` |

- `src/controllers` の84ファイルは、どれも i18n を使っていない。
- 操作のコードがダイアログを開く時に渡す題（`openDialog(id, { title: "Rivers Overview" })` など、約47か所）は、ほとんど使われていない。ダイアログの部品が `t("dialogs.titles.…")` で自分の題を出しているからで、`config.title` を読むのは `AlertDialog`（確認・警告）と `PopulationChangeDialog` だけである。
- `tip()` と確認のダイアログは `src/services/tooltipService.ts`・`src/ui/dialogs/dialogService.ts` を通り、どちらもシミュレーションのコアからは呼べない（§2.1）。`src/services` のうちコアから届くモジュールは `npm run lint:sim-boundary -- --list` で確かめられる。

### 3.3 生成器が世界に書く英語

保存データの中の英語で、画面と地図の上にそのまま出る物。どれも利用者が編集できる。

- バイオーム名、国と州の形（`form`・`formName`、"Kingdom"・"County" など）、文化と宗教の型、道のグループ、町のグループ。
- 名前を組み合わせて作る物: 連隊の名前、マーカーの名前。
- マーカーの説明（`notes[].legend`、`src/generators/markers-generator.ts`）: 説明の文は69通りあり、乱数で選ぶ語（`ra()`）や川の名前を埋め込んだ HTML である。区域の生成（`src/generators/zones-generator.ts`）が後から "Active volcano" を "Erupting volcano" に置き換えるなど、文の形を後から変える所もある。
- 凡例（`EditorBus.drawLegend()`）: 題と、国・文化・宗教・区域の名前（保存データ）。
- 目盛り（`src/renderers/draw-scalebar.ts`）: 数と単位と、利用者が付けた名前（`data-label`）だけ。
- 人物・経済: 称号の終わった理由（"Elevated by debt coup"、"Settlements rebuilt"）、教会のメモ（`church.notes`）、研究の席の名前（`researchRoleLabel`）、御用契約の分野（`c.domain`）、Craft Calibration の職種（`OccupationalPool`）。

### 3.4 英語のままでよい物

- 利用者がそのまま打つ識別子と書式の例（Goods Distribution の式の引数、`Culture.knowledgeValue`）。`src/i18n/index.test.ts` の `typedAsWritten` に載せてある。
- 略語・単位・書式だけの値（OK、UI、URL、ID、km、`{{shown}} / {{total}}`）。
- 技術的な識別子・AI のモデル名・ファイルの道（`temp/debug/` など）。
- 開発者向けのログ（`console.*`）と、コードの誤りだけで起きる例外。

## 4. 方針

1. **画面の文字列は訳語の一覧に置く。** React の部品は `t()`、React の外は呼ぶ時に `i18n.t()` を使う。モジュールを読んだ時に文字列を作って持たない。
2. **言語の切り替えに追従する範囲。** 開いたまま残る画面（ダイアログの本体と題）は React の部品なので追従する。すぐ消える物（`tip()`、トースト、確認・警告・入力のダイアログ、画面の案内）は呼んだ時の言語で出し、開いている間に言語を変えても出し直さない。言語の切り替えは設定のタブで行い、その時にこれらが開いていることはほぼ無いからである。
3. **保存データの英語は変えない。** 保存した地図・種からの再現・シミュレーションの結果を言語で変えないため。表示する所で §2.2 と同じ形の関数を通して訳し、生成器が書いた形と一致しない文字列（利用者が書いた物）はそのまま出す。
4. **新しく保存する物には、英語の文ではなく識別子を書く。** 例: 理由は `reasonKey` とその引数、役割は `kind`。表示の時に訳語を引く。
5. **シミュレーションのコアは i18n を読まない。** 結果が言語で変わらないこと。`lint:sim-boundary` の境界を変えない。コアから届くモジュールが画面に出す文を作る時は、キーかエラーの識別子と引数を返し、画面の側で訳す（台帳の操作のエラーと同じ）。
6. **キーの置き場:** ダイアログは `dialogs.<ダイアログ>.*`、拡張は既存の `extensions.<拡張>.*`・`characters.*`・`roster.*`、React の外の通知は `messages.<領域>.*`（新設）。同じ語は既存の `common.*` を使う。訳語のファイルの分け方は決めること7。
7. **使われていない文字列は訳さずに消す。** 例: 操作のコードがダイアログを開く時に渡す題のうち、部品が読まない物（§3.2）。
8. **訳語:** 日本語の呼び名は `docs/glossary.md` に従い、無い語は識別子を確かめてから足す。

## 5. 段

| 段 | 中身 | 終わりの条件 |
| --- | --- | --- |
| I0（済） | 直書きの英語を拾う検査（`lint:i18n`）を足し、今ある物を許可リストに載せる。許可リストは減る方向にしか変えられない（`scripts/layer-allowlist.json` と同じ）。拾う物は `.tsx` の JSX の文字と、`title`・`placeholder`・`aria-label`・`alt`・`label`・`data-tip`・`tip` の属性と、ボタンの一覧の `label`、それらの属性と JSX の子に書いた条件の式（`a ? "…" : "…"`・`&&`・`||`・`??`）の文字列。訳語のファイルの分け方（決めること7）もここで決める | `npm run lint` に入り、新しい直書きで落ちる |
| I1（済） | 翻訳を一度も使っていない20ダイアログ（§3.1） | 許可リストからその20ファイルが消える |
| I2（済） | 直書きの多い物: Style のタブ、State・Province の Name Editor、UI 設定、UnitsEditor、Options3d、Nobility の `PlayerCharacterPanel`、`data-tip` の多い Editor（Religions・States・Template・Cultures・BurgGroups・Namesbase） | 同上 |
| I3（済） | 残りの React の部品（§3.1 の残り、共有の部品、人物・経済のタブ） | `src/ui`・`src/extensions` の `.tsx` の許可リストが空 |
| I4（済） | React の外（§3.2）。始める時に `lint:i18n` の拾う物に `tip()`・`openConfirm()`・`openAlert()`・`openPrompt()`・`confirmationDialog()`・`addToast()` の文字列の引数と `title` を足す。`src/controllers` → `src/io` → `src/services` → `src/main.ts` の順。部品が読まない題は消す | 許可リストが空 |
| I5（済） | 生成器が書く英語（§3.3）を、表示の時に訳す関数で訳す。決めること1・2による | 決めた対象が日本語で出る |

- 一つの段は、ダイアログか領域のまとまりごとに分けて進め、1回の変更を確かめられる大きさに保つ。
- 各段で `src/i18n/index.test.ts`（キーの一致、未訳の検査）と `npm run lint`（`lint:sim-boundary` を含む）を通す。
- `lint:i18n` は `scripts/architecture/layers.ts` と同じく `@typescript/typescript6` で構文木を読む（決めること3）。

## 6. 決めること

各項の「推奨」は、Gemini のレビュー（2026-12-08）の推奨を確かめた物（§8）。2026-12-08、1〜6は推奨案で決めた。7は推奨が無かったので、案Bを選んで決めた（下の「決定」）。

1. **生成器が書く名前（バイオーム名・国と州の形・文化と宗教の型・道と町のグループなど）を訳すか。**
   - 案A: 表示の時に、既定の英語と一致した時だけ訳す（§2.2 と同じ）。保存データは変えない。
   - 案B: 保存を識別子に移す。移行（`worldArchiveMigrations.ts` の版の区画）が要る。
   - 案C: 訳さない。利用者の地図のデータとして扱う。
   - 推奨（決定）: 案A。対象は決まった既定の一覧（バイオーム名、`form`・`formName`、文化と宗教の型、既定の道と町のグループ、職種・御用契約の分野）に限り、連隊の名前・マーカーの名前のように名前を組み合わせて作る物は訳さない。
2. **地図の上の文字と、書き出す SVG・PNG を表示言語で変えるか。**
   - 推奨（決定）: 物ごとに分ける。
     - マーカーの説明（`notes[].legend`）は訳さない。文が69通りあり、語を乱数で選んで HTML に埋め込み、区域の生成が後から文を置き換えるので、文の形で訳すと壊れやすい。
     - 目盛りは訳さない。数・単位と利用者が付けた名前だけである。
     - 凡例は描く時に表示言語で訳す。保存データは変えず、画面と書き出した絵が同じになる。項目の名前は決めること1に従う。
3. **`lint:i18n` の拾い方。**
   - 案A: 今回の調べと同じく文字列の形で拾う（軽いが誤検出がある）。
   - 案B: TypeScript の構文木で JSX の文字と属性を拾う（正確だが作るのに手間がかかる）。
   - 推奨（決定）: 案B。`scripts/architecture/layers.ts` が既に構文木を読んで減る方向だけの許可リストを持つので、同じ作りにできる。I0 では JSX と属性だけを拾い、I4 で関数の引数を足す2段にする（§5）。
4. **開発・診断用の画面（Craft Calibration、Debug Snapshot、AI Generator）を訳すか。** Craft Calibration は 2026-12-08 に訳した。
   - 推奨（決定）: 訳す。技術的な識別子・AI のモデル名・ファイルの道だけ英語のままにする（§3.4）。Debug Snapshot（117行）と AI Generator（168行）は小さく、`lint:i18n` に例外を足すより訳す方が規則が簡単である。
5. **upstream 由来の文（`UpstreamAboutContent.tsx`）を訳すか。**
   - 推奨（決定）: 訳さない。Azgaar 本人の紹介・支援の案内・英語のコミュニティへのリンクで、原文のままが帰属の表示として適切である。`lint:i18n` で名前を挙げて除く。
6. **地方の役職名の仮訳**（シュッセルマン・イシュパーン・ポデスタ・統治官・執政官など、`characters.titleNames`）を見直して `docs/glossary.md` に載せるか。
   - 推奨（決定）: この計画の外とし、今の訳を保つ。用語集は「呼び名がゆれやすい語」だけを載せる決まりなので、全部は載せず、ゆれやすい区別（`rector` の統治官と `parishRector` の主任司祭など）だけを必要な時に足す。
7. **訳語のファイルを分けるか。** `en.json`・`ja.json` は各6,612行あり、この計画で約2,500か所を足すと大きく増える。
   - 案A: 1つのファイルのまま。
   - 案B: `editors.*.json` と同じく、`dialogs.*.json`・`messages.*.json` などに分け、`src/i18n/index.ts` で同じ名前空間に合わせる。キーは変えない。
   - 決定: 案B。最上位の区画ごとにファイルを分け、キーは変えない。I0 で `dialogs.*`（約960項目）を `dialogs.en.json`・`dialogs.ja.json` へ移した。I4 で足す `messages.*` は `messages.en.json`・`messages.ja.json` に置く。ほかの区画は、その区画を大きく直す段で分けるかを決める。

## 7. 確かめ方

- 各段で、表示言語を `ja` にして対象の画面を開き、英語が残っていないことを見る。言語を切り替えて、開いたままの画面が描き直されることも見る。
- 保存データが変わらないこと: 段の前と後で同じ種の地図を作り、`.fmg` が同じであること（I5）。
- 検査: `src/i18n/index.test.ts`、`lint:i18n`（I0 以後）、`lint:sim-boundary`。

## 8. レビューの反映（2026-12-08）

Gemini のレビューの指摘を、コードで確かめて反映した。

| 指摘 | 確かめた結果 | 反映 |
| --- | --- | --- |
| I4 と `lint:sim-boundary` がぶつかる恐れ | 正しい。`src/i18n/` はコアから禁じられている。ただし `tip()`（`tooltipService.ts`）と確認のダイアログ（`src/ui/`）も禁じられているので、今の通知の呼び出し元はコアの外にある | §2.1、§3.2、§4 の5、§5 の各段の確かめ |
| `data-tip`・`buttons`・`addToast` も拾う | 正しい。`data-tip` は78ファイル・約1,025か所あり、最初の調べで抜けていた。ボタンの一覧の `label` は約56、`addToast` の文字列は3 | §3.1、§3.2、§5 の I0・I2・I4 |
| 開いたまま言語を切り替えた時 | 開いたまま残るダイアログの題は、既に部品が `t()` で出しているので追従する。操作のコードが渡す題はほとんど使われていない（読むのは `AlertDialog` と `PopulationChangeDialog` だけ）。`ui-tour.ts` は案内の間だけ出る | §2.1、§3.2、§4 の2・7 |
| 訳語のファイルが大きくなる | 正しい（各6,612行）。`editors.*.json` を合わせる作りが既にある | §6 の7 |
| §3.1 で EmblemEditor が重なっている | 正しい。翻訳を使っていないので、直書きの多い物の一覧から外した | §3.1、§5 の I2 |
| 決めること1〜6の推奨 | 2の理由（説明の文の乱数と置き換え、目盛りの中身）、3の前提（`layers.ts` が構文木を読む）、4の大きさ、5の中身をコードで確かめた | §6 に推奨として記録 |

## 9. I0 の結果（2026-12-08）

- `scripts/lint-i18n.ts`（`npm run lint:i18n`、`lint:legacy` に入れた）。`@typescript/typescript6` で `.tsx` の構文木を読み、JSX の文字、`title`・`placeholder`・`aria-label`・`alt`・`label`・`data-tip` の属性の文字列、`buttons` の属性の `label: "…"` を拾う。`${…}` を除いて3文字続く英字がある物を数える。
- 対象は `src/ui`・`src/extensions`・`src/store` の `.tsx`（テストを除く215ファイル）。`UpstreamAboutContent.tsx` は名前を挙げて除いた（決めること5）。技術的な識別子など英語のまま残す文字列は、同じ行か前の行に `i18n-ignore` を書く（決めること4）。
- 許可リスト `scripts/i18n-allowlist.json`（ファイル → 数）に、今ある 2,484 か所・112 ファイルを載せた。数が増えると落ち、減ったのに許可リストが古いままでも落ちる。直した後は `npm run lint:i18n -- --update` で縮める。`--list [file]` で拾った物の行と文字列を出せる。
- 訳語のファイルを分けた（決めること7）。`dialogs.*` を移した後も、合わせた一覧の中身が前と同じであることを確かめた。
- 次の段は I1（翻訳を一度も使っていない20ダイアログ）。

## 10. I1 の結果（2026-12-08）

- 検査を2点直した。`SortableHeader` などの共有の部品が説明の吹き出しを受け取る `tip` の属性を拾う物に足し、許可リストを 2,560 か所に増やした（`--update --accept-new`、新しい直書きではなく前から有った物）。英字が3文字続いても小文字を含まない物（SVG・PNG などの略語）は数えないようにした。
- 20のダイアログと、それらが共に使う `SelectionDialog.tsx` を訳語の一覧へ移し、許可リストから21ファイルが消えた。I1 の作業中に `OrganizationRosterPanel.tsx` の1か所も消えた。許可リストは 2,151 か所・91 ファイルになった。
- 訳語は `dialogs.en.json`・`dialogs.ja.json` の `dialogs.<ダイアログ>` に置いた。複数のダイアログが使う物は共有のキーにした: 峠の分類 `dialogs.passClass`（`ElevationProfileDialog`・`DirectionsDialog`）、国の関係 `dialogs.diplomacy.relations`・`sentences`、選ぶダイアログ `dialogs.selection`、ボタンの「追加」「戻す」「削除」「反転」は `common`。
- `SelectionDialog` の `byLabel` は、呼ぶ側が訳した文字列を渡す形にした（`BurgGroupsEditorDialog`・`MilitaryOptionsDialog`）。
- 使われていなかった英語は訳さずに消した（§4）: 海岸線の設定のスライダーの `SliderDef` の `label`・`tip`（`src/controllers/coastline-editor.ts`、画面は訳語の一覧から出す）、`src/services/routeGrade.ts` の `passClassLabel`（とそのテスト）。
- I1 で残した物:
  - 操作のコードが作る文字列（I4）: バイオームの人口の説明 `populationTip`、紋章の持ち主の「Unknown」、人口の変更ダイアログに操作のコードが渡す題と説明、ほかの外交のダイアログの `inText` と関係の説明。
  - 保存データの名前（I5）: バイオーム名、道のグループ名、ゾーンの種類。
- 次の段は I2（直書きの多い物）。

## 11. I2 の結果（2026-12-08）

- 検査を広げた。`title`・`data-tip` などの属性と JSX の子に書いた条件の式（`a ? "…" : "…"`、`a && "…"`、`a || "…"`、`a ?? "…"`）の文字列も数える。I2 の調べで、Nobility の `PlayerCharacterPanel.tsx` だけで60か所が条件の式の中にあり、検査から漏れていた。前から有った物を許可リストに足した（`--update --accept-new`、20ファイル・+50か所）。
- 対象の12ファイルを訳語の一覧へ移し、許可リストから消えた: Style のタブ（`StyleElementControls.tsx`）、`StateNameEditorDialog`、`ProvinceNameEditorDialog`、UI 設定のタブ（`UiSettingsTab.tsx`）、`UnitsEditorDialog`、`Options3dDialog`、Nobility の `PlayerCharacterPanel.tsx`、`ReligionsEditorDialog`、`StatesEditorDialog`、`TemplateEditorDialog`、`CulturesEditorDialog`、`NamesbaseEditorDialog`（`BurgGroupsEditorDialog` は I1 で済）。許可リストは 1,182 か所・83 ファイルになった。
- 訳語の置き場:
  - ダイアログは `dialogs.<ダイアログ>`（`dialogs.*.json`）。Style のタブは `styleTab.controls`、Nobility の HUD は `extensions.playerCharacterPanel`（人物を作るダイアログの `extensions.playerCharacter` とは分けた）。
  - 生成器が書く名前の選択肢は、I5 で表示の時に訳す関数からも使えるように、最上位の `formNames` に置いた: 国の形 `formNames.state`・その分類 `formNames.stateGroups`、州の形 `formNames.province`、宗教の種類 `formNames.religionTypes`。キーは英語の名前を camelCase にした物（"Grand Duchy" → `grandDuchy`）。
  - 前の段のキーを使い回した: 国家の種類は `dialogs.burgEditor.types`、紋章の形は `dialogs.emblemEditor.shapes`（UI 設定の既定の紋章の形）、地形のテンプレートは `dialogs.heightmapSelection.templates`。
- `NamesbaseEditorDialog` の名前の元の読み込みの誤りの説明は、`<code>` を含む文なので `Trans` の `components` で訳した。
- 海の模様の作者名 "Kiwiroo" は訳さない値として `src/i18n/index.test.ts` の `typedAsWritten` に足した。技術の ID の入力例（`technologyId`、`id,id,id`）は `i18n-ignore` にした。
- I2 で残した物:
  - `tip()` の通知（I4）: `PlayerCharacterPanel.tsx` の財政・仕事の操作の結果など。
  - 関数が返して画面に出す文（I3）: `PlayerCharacterPanel.tsx` の仕事の状態（"Applying hunt (3d)"、"No job openings here" など）。検査は属性と JSX に直に書いた文字列だけを拾うので、許可リストには載っていない。
  - 保存データの値（I5）: 所領の方針・工事の対象（`balanced`・`walls` など）、兵種名など。
- 次の段は I3（残りの React の部品）。

## 12. I3 の結果（2026-12-08）

- 許可リストに残っていた83ファイル（約1,180か所）を訳語の一覧へ移し、`scripts/i18n-allowlist.json` は空になった（`lint:i18n` は215ファイルで0か所）。
- 進め方: 構文木を読んで直書きの文字列を `t()` に置き換える使い捨ての道具で、ファイルごとにキーを作り、和訳を付けて書き換えた。同じ英語のキーが既に有れば使い回し、既に有るキーの和訳は変えていない。`t` の無い部品には `useTranslation()` を足した（足した先は、JSX として描く部品であることを確かめた）。
- 訳語の置き場: ダイアログは `dialogs.<ダイアログ>`、拡張のタブ・部品は `extensions.<部品>`、共有の部品（`FrontierStatusPanel`・`ZoomLevelIndicator`・`PopulationPyramid`・表など）は新しい最上位の区画 `components.<部品>` に置いた。
- 文の中に太字・リンク・改行・部品が入る説明（`ProvinceMergeDialog`・`StateMergeDialog`・`IconSelectorDialog`・`HeightmapEditModeDialog`・`FontDialog`・`RacePersonNamesDialog`・`ImageConverterCloseDialog` など）は、`Trans` の `components` で訳した。
- 手で書き直した物:
  - `FrontierStatusPanel.tsx`: 段の名前の表 `STAGE_LABELS` を `STAGE_KEYS` にし、候補・工事・次の段の文を `components.frontierStatusPanel.*` の文として組み立てる形に直した。年数・次の段までの年は `_one`・`_other` の複数形。
  - `BurgEditorDialog` の港の吹き出しは英語と日本語を並べて書いていた（"Sea port / 海港"）ので、英語だけにして訳語の一覧で訳した。
  - Nobility の `PlayerCharacterPanel.tsx` の、関数が返して画面に出す仕事・研究の状態（"Applying hunt (3d)"、"No job openings here" など）と使える額の内訳を `extensions.playerCharacterPanel.status.*` へ移した（§11 で I3 に残した物）。
- 例の URL、テンプレートの ID、書き出す画像の形式（.svg・.png・.jpeg）は `i18n-ignore` にした。
- I3 で残した物:
  - `tip()` の通知（I4）。I4 で `lint:i18n` に `tip()` などの文字列の引数を足すと拾われる。
  - 保存データやシミュレーションが書く英語（I5）: 開拓の結果・失敗の理由・拡張を止めた理由、`formatDisaster` の災害の名前、所領の方針・工事の対象の名前など。
  - 検査が拾わない、関数の中で組み立てて画面に出す文は、`PlayerCharacterPanel.tsx` の他にも残っている見込みがある。I4 で検査を関数の引数へ広げる時に合わせて洗い出す。
- 次の段は I4（React の外: `tip()`・`openConfirm()` など。始める時に `lint:i18n` の拾う物を関数の引数へ広げる）。

## 13. I4 の結果（2026-12-08）

- 検査（`lint:i18n`）を広げた。
  - 調べる場所に `src/controllers`・`src/io`・`src/services`・`src/main.ts` を足し、`.ts` のファイルも読む。
  - 一度だけ出す通知・確認の文を拾う。`tip()`・`openConfirm()`・`openAlert()`・`addToast()` の文の引数（通知の種類 `"warn"` などの引数は数えない）、`openPrompt()`・`openRichDialog()`・`confirmationDialog()`・`openPopulationChangeDialog()` の設定の `title`・`message`・`content`・`confirm`・`cancel`・`description` とボタンの `label`、`openDialog()` に渡す `title`。
  - `+` でつないだ文字列も一つの文として数える。
  - 前から有った物（88ファイル・607か所）を一度許可リストに載せてから移し、許可リストは再び空になった（1,182ファイルで0か所）。
- 訳語の置き場: 新しい区画 `messages.<ファイル>`（`messages.provincesEditor` など）を `messages.en.json`・`messages.ja.json` に置いた（決めること7の案B）。同じ英語は `common.*`（Remove・Cancel など）を使い回した。`src/i18n/index.test.ts` の未訳の検査にこのファイルを足した。
- React の外は呼ぶ時に `i18n.t()`、React の部品の中の通知は部品の `t()` を使う。d3 の描画の中で `t` を使う `BurgsBubbleChartDialog`・`TemperatureGraphDialog` は、フックの依存に `t` を足した。
- 部品が読まないダイアログの題（`openDialog(id, { title: "Rivers Overview" })` など34か所）は、訳さずに消した（§4 7）。
- シミュレーションのコアからの通知: コアは i18n を読めない（`lint:sim-boundary`）ので、`SimulationViewPort.tip()` と生成の報告（`GenerationReport`）が、文字列の他にキーと値（`SimulationMessage`）も受け取るようにした。画面の側（`app.ts` が入れる `tip`、`showGenerationReports`）が `translateSimulationText()`（`src/i18n/simulationText.ts`）で訳す。ブラウザーの無い時はキーと値をログに出す。対象: 旅の到着（`playerTravel.ts`）、自動の争いの計画を止めた知らせ（Nobility の `simulation.ts`）、人物のまとめ消しを止めた知らせ（Characters の `simulation.ts`）、気候の警告（`cultures-generator.ts`）、都市・名前台帳が見つからない時（`burgs-generator.ts`・`names-generator.ts`）。Characters の `clear` コマンドの結果の `message` は英語のまま返す。
- 検査が拾わない形も直した: 変数に入れてから渡す文（`load.ts` の読み込みの誤り、`relief-editor.ts`・`emblems-editor.ts`・`burgs-overview.ts`・`options.ts` の通知）、`confirmationDialog()` の既定の文、画面の案内（`ui-tour.ts` の22の題と本文、driver.js のボタン）、地図とシミュレーションのサーバー・Dropbox の誤り（`mapServer.ts`・`simServer.ts`・`cloud.ts`、`window.prompt` の文を含む）。
- 英語と日本語を足し合わせる文は、文ごとのキーにした: 統合の確認（国家・州）、氷河・氷山、階層の木（文化・宗教）、紋章（都市・州・国家）、海岸・沿岸の生息地、気温のグラフ（1日・昼・夜。月の名前は `Intl.DateTimeFormat` で表示の言語に合わせる）、旅の日数（複数形）。
- 見つけて直した英語の誤り:
  - 以前の一括置換で `GenerationPipeline.` が付いた文（"GenerationPipeline.Routes joined" など5か所）を、本来の英語に戻して訳した。
  - ラベルのグループを削除する確認の題が "Remove route group" だったので "Remove label group" にした。
  - `region-editor-handshake.ts` の通知はソースに日本語で書いてあったので、英語をソースの言語にし、日本語は訳語の一覧に移した。
- 英語のままにした物: Azgaar の紹介（`infoDialog.ts`、§6 5）と Patreon の支援者の一覧の枠は `i18n-ignore`。"OK" のボタン。
- I4 で残した物:
  - シミュレーションや操作の関数が返す誤りの文（`result.error`・`outcome.message` を `tip()` にそのまま渡す約50か所。台帳・Nobility・Economy の操作など）。§4 4・5 に従い、返す側でキーと値にする。
  - 通知以外の画面の文字列で `.ts` に書いた物: Charts Overview の指標の名前（`charts-overview.ts`）、Goods Distribution の生息地の名前、水利の吹き出し（`drawDams.ts`・`drawLevees.ts`）など。
  - 画面に出る `throw new Error()` のうち、上のサーバー以外の物（`BurgCityPreview.tsx` など）。コードの誤りでしか起きない例外は英語のまま（§3.4）。
  - 保存データやシミュレーションが書く英語（I5）: 都市のグループ名、生息地の名前と説明、所領の工事の対象など。
- 次の段は I5（生成器が書く英語を表示の時に訳す）。

## 14. I5 の結果（2026-12-08）

- 生成器が書く名前を表示の時に訳す関数を `src/i18n/generatedNames.ts` に置いた（決めること1の案A）。
  - `translateGeneratedName(section, name)` は、`formNames.<section>` の英語と一致した名前だけを訳し、利用者が書いた・名前を変えた物はそのまま返す。保存データは変えない。
  - 区画: 国の形 `stateGroups`（`State.form`）、国の形の名前 `state`（`State.formName`）、州の形の名前 `province`、宗教の種類 `religionTypes`、宗教の形 `religionForms`（新設）、文化の型 `cultureTypes`（新設）、バイオーム `biomes`（新設。キーは `STANDARD_BIOME_DEFINITIONS` の `key`、訳は RE の訳と同じ）、町のグループ `burgGroups`（新設）、道のグループ `routeGroups`（新設）。
  - 関数: `getStateFormLabel`・`getStateFormNameLabel`・`getProvinceFormNameLabel`・`getReligionTypeLabel`・`getReligionFormLabel`・`getCultureTypeLabel`・`getBiomeNameLabel`・`getBurgGroupLabel`・`getRouteGroupLabel`。
  - 検査: `src/i18n/generatedNames.test.ts`（生成器の英語は訳し、利用者の名前はそのまま、英語の表示は変わらない）。
- 当てた場所:
  - 国と州の形: States Editor・Provinces の表（読むだけの欄）、State Editor・Province Editor、Treasury Overview、Council Session、Debt Negotiation、States Editor の Treasury のタブ、Nobility の HUD。
  - 文化の型: Cultures Editor の選択肢（値は英語のまま）。
  - バイオーム: Biomes Editor、地図の吹き出し（`tooltipService.ts`・`mapInteraction.ts`）、標高の断面（`elevation-profile-renderer.ts`・`ElevationProfileDialog`）、Charts Overview、Military Options・Burg Groups・Goods Distribution の選択の一覧。Biomes Editor の名前の欄は訳した名前を出し、利用者が書き換えた時だけ保存する。
  - 町と道のグループ: Burgs の表、Burg Editor・Routes Editor の選択肢（値は識別子のまま）、Routes Overview、都市の吹き出し。
  - 職種（`OccupationalPool`）: Craft Calibration の表と絞り込み（`extensions.calibrationOverview.pools.*`）。御用契約の分野: 人物の台帳の設定（`getCraftDomainLabel`）。
- 凡例（決めること2）: 描く時に表示言語で題を出す（`messages.legend.*`）。バイオームの凡例は項目の名前も訳す。国家・文化・宗教・区域の名前は利用者の地図の名前なので訳さない。画面と書き出した絵は同じになる。スタイルを変えて描き直す時は、描いた時の言語の題を保つ。題に付いていた `GenerationPipeline.`（以前の一括置換の誤り、§13）もここで直った。
- 前の段で I5 に回した物:
  - 開拓の状態（`FrontierStatusPanel`）: 結果・方針・工事・災害の識別子を訳し、シミュレーションが書く理由の文（保存される失敗の理由と、その場で作る拡張を止めた理由）は、決まった英語と一致する時だけ訳す（`translateReason`）。生成器の `formatDisaster` は英語のまま。
  - 所領の方針・工事の対象（Nobility の HUD とその通知）: `extensions.playerCharacterPanel.domainPolicies.*`・`worksTargets.*`。
  - 地形のテンプレートの手順の種類（`TemplateEditorDialog`）: `dialogs.templateEditor.steps.*`。
  - 標高の断面の吹き出しの「始点から」「標高」（I4 の検査が配列の中の文を拾わなかった物）。
- 訳さなかった物:
  - 決めたとおり訳さない物: マーカーの説明、目盛り、連隊・マーカーなど組み合わせて作る名前、国の正式名（`fullName`）。
  - 書き換えるたびに保存する入力の欄（宗教の形 `Religion.form`）は、保存した文字を出す。
- 残した物（決めること1の一覧の外）:
  - 川の種類（`River.type`、"River"・"Creek" など）。
  - 人物と経済: 称号の終わった理由（`TitleHolding.reason`、"Elevated by debt coup" など）、教会のメモ（`church.notes`）、研究の席の名前（`researchRoleLabel`）、生息地の名前と説明。
  - 操作の関数が返す誤りの文（§13）と、CSV の書き出しのファイル名に付いた `GenerationPipeline.`。
- この計画の段（I0〜I5）はこれで終わり。残した物は、必要になった時に別の計画で扱う。
