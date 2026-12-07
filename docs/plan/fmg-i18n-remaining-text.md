# FMG の多言語化で残した英語

2026-12-08

## 1. 目的と範囲

[fmg-hardcoded-text-i18n.md](fmg-hardcoded-text-i18n.md)（以下「前の計画」）の I0〜I5 で、React の部品と通知・確認の関数に直書きした英語、生成器が書く名前の一部を訳語の一覧へ移した。直書きを拾う検査（`lint:i18n`）の許可リストは空になった。

前の計画の §12〜§14 で「残した物」とした英語は、検査が拾わない形か、決めること1の一覧の外である。この文書は、それを調べた結果と、訳す方針・段・決めることを記す。

前の計画の方針（§4）はそのまま使う:

- 画面の文字列は訳語の一覧に置く。
- 保存データの英語は変えず、表示の時に訳す。
- 新しく保存する物には識別子を書く。
- シミュレーションのコアは i18n を読まない。

## 2. 調べた結果

数は 2026-12-08 に文字列の形から拾った概算で、誤検出を含む。

### 2.1 操作の結果の文（シミュレーションのコア）

経済・人物の操作の関数は、結果を `{ ok, message }` か `{ ok, error }` で返す。この文は英語で、画面がそのまま `tip()` に渡す。

- 書く側: `message:` か `error:` に英語を直に書いた所が、16ファイル・178か所ある。
  - Economy の `generators/`: `fiscalAuthority.ts` 30、`playerCommerce.ts` 17、`technologyInstruct.ts` 16、`threatCullHire.ts`・`technologyResearchHire.ts`・`technologyPatronage.ts`・`escortHire.ts` 各14、`foreignDebt.ts` 12、`constructionHire.ts` 12、`publicDebtActions.ts` 11、`outfitterShop.ts` 7、`moneylenders.ts` 6、`domainFiscalPolicy.ts` 6。
  - Characters の `roster/lifecycle.ts`・`adventurerTemplates.ts` 各2。
- 出す側:
  - Nobility の `PlayerCharacterPanel.tsx`: `tip(outcome.message)` が19か所、`tip(result.error || …)` が約12か所。
  - `CharacterMarketDialog.tsx`、`OutfitterDialog.tsx`。
- これらの関数はシミュレーションのコアにあるので、i18n を読めない（`lint:sim-boundary`）。
- 文には値を埋め込んだ物が多い。例: `Applied as ${researchRoleLabel(role).toLowerCase()}. Decision in ${days} days.`、`${state.form || "This polity"} does not allow free household draws (council / form policy).`。
- 前の計画の I4 では、コアからの通知を `SimulationMessage`（キーと値）で渡し、画面の側で訳す形を作った（`src/simulation/viewPort.ts`、`src/i18n/simulationText.ts`）。これは `simulationView.tip()` と生成の報告に使っている。操作の結果はまだ使っていない。

### 2.2 `.ts` に書いた画面の文字列（検査が拾わない物）

`lint:i18n` は、JSX と、通知・確認の関数に直に渡す文字列だけを拾う。表・関数の戻り値・変数を通して画面に出る英語は拾わない。`src/controllers`・`src/services`・`src/renderers`・`src/io` と拡張の `controllers`・`renderers` で、英語の文に見える文字列は約30ファイル・約200か所ある。この中には、`t(key, { defaultValue })` の既定値として使い、既に訳されている物も含まれる。

訳されていないことを確かめた物、またはその見込みが高い物:

| 場所 | 中身 |
| --- | --- |
| `src/services/cellInfoService.ts` | セル情報の文（"Annual precipitation: …"、"Cell population: …; Rural: …"、"Combat deaths (last …d): …"）、地物の種類 |
| `src/extensions/shipbuilding/controllers/vessel-assets-overview.ts`・`shipyards-overview.ts` | 船の状態（"At sea"、"Repairing at …"、"Overseas escort"） |
| `src/controllers/charts-overview.ts` | Charts Overview の指標の名前（"Total population" など約20） |
| `src/extensions/economy/controllers/goodsDistributionExpression.ts` | Goods Distribution の生息地の名前（"Sandy beach" など7）と式の説明 |
| `src/extensions/economy/renderers/drawDams.ts`・`drawLevees.ts`・`drawWaterSupply.ts` | 地図の上の水利の吹き出し（SVG の `title`） |
| `src/io/save.ts` | 保存の催促の文（3通り。配列から選び `tip()` に変数で渡す） |
| `src/controllers/layers.ts` | レイヤーのプリセットのうち、訳語の無い2つ（`sewages` "Water and sewage"、`region` "Biomes map for RE"） |
| `src/services/burgSiteDescriptor.ts`・`src/extensions/economy/controllers/trade-details.ts`・`debtNegotiation.ts` など | 少数（各1〜8） |

検査が拾わない形は3つある:

- 配列を `join()` して `tip()` に渡す（I5 で直した標高の断面がこの形だった）。
- 変数に入れてから渡す。
- 表（`Record<string, string>`）の値を画面で読む。

### 2.3 画面に出る例外

- `BurgCityPreview.tsx` の "Missing city site"・"City generation failed" は、都市の下見の欄に誤りとして出る。
- ほかの `throw new Error("…")` は、ほとんどがコードの誤りでしか起きない例外で、前の計画 §3.4 により英語のままとする。地図・シミュレーションのサーバーと Dropbox の誤りは I4 で訳した。

### 2.4 保存データ・生成の英語（前の計画の決めること1の一覧の外）

| 物 | 置き場 | 形 |
| --- | --- | --- |
| 川の種類 | `River.type`（`river-generator.ts` の `riverTypes`） | 6語（River・Creek・Brook・Stream・Fork・Branch）。決まった一覧 |
| 称号の終わった理由 | `TitleHolding.reason`（`pastTitles`） | "Elevated by debt coup"（`debtCoup.ts`）、"Settlements rebuilt"（`settlementRebuild.ts`）、`marshalMischief.ts` の理由など。人物の詳細（`CharacterDetailsDialog.tsx`）の画面と CSV の両方に英語のまま出る。辞任の理由（"Resigned (Boredom)" など11種、`OFFICE_EXIT_REASONS`）は、生い立ちの出来事のために訳す関数 `formatOfficeExitReason`（`backstoryDetails.ts`）が既にある |
| 研究の席の名前 | `technologyResearchHire.ts` の `researchRoleLabel` | 席の `label` に英語を保存する。役割の識別子（`role`）も一緒に持つ |
| 生息地の名前と説明 | `src/data/coastalHabitatCatalog.ts` の `label`・`contentHint` | 保存データではなく、コードの中の一覧。地図の吹き出しに出る |
| 教会のメモ | `church.notes` | `roster/institutions.ts` の1か所が書く固定の1文（"User-confirmed church profile. Adherent population is an estimate; this is not a census."）。組み合わせた文ではない。`OrganizationRosterPanel.tsx` の、利用者が書き換えられるメモの欄に出る |
| 外交の年代記 | `states[0].diplomacy`（`diplomacy-editor.ts`・生成器） | 題と、国の名前を埋め込んだ文の組（"War declaration"、"… declared war on …"）。upstream と同じ形 |

### 2.5 そのほか

- **CSV のファイル名の誤り**: 書き出す CSV のファイル名に `GenerationPipeline.` が付いている。以前の一括置換の誤りで、`getFileName("GenerationPipeline.Burgs")` など6か所（都市・文化・宗教・国家・州・バイオーム）。多言語化ではないが、前の計画で見つけた。
- **宗教の形の入力の欄**: Religions Editor の `Religion.form` は1文字打つたびに保存するので、表示の時に訳せない（前の計画 §14）。保存する `changeForm()`（`religions-editor.ts`）は `patchReligion` と表の再描画（`refresh()`）だけで、地図は描き直さない。
- **Craft Calibration の職種の英語の表示**: 英語の画面では、職種の識別子（`leatherGoods`・`limeAndTile`）をそのまま出している。日本語は I5 で訳した。

## 3. 方針

1. **操作の結果は、英語の文と一緒にキーと値を返す。** 結果の型に、I4 で作った `SimulationMessage`（`src/simulation/viewPort.ts`）をそのまま載せ、画面の側で `translateSimulationText`（`src/i18n/simulationText.ts`）を通して訳す。別の `messageKey`・`messageValues` は作らない。英語の `message`・`error` は、ログ・テスト・サーバーの API のために残す。画面は、キーがあれば訳し、無ければ英語をそのまま出す。`message` と `error` のどちらの結果も1つの関数で扱う。これで、書く側を少しずつ移せる。
   - **埋め込む値も訳す物は、値に識別子を渡す。** 研究の席（`researchRoleLabel(role)`）や国家の形（`State.form`）のように、値そのものに訳が要る時は、英語の名前ではなく識別子か保存した値を渡し、画面の側で既存の訳す関数（`getStateFormLabel` など）を通す。英語の名前を値に入れると、日本語の文の中に英語が混じる。J1 の初めに、この値の渡し方（例: 値の名前に印を付けて画面で訳す）を決めてから移す。
2. **`.ts` の画面の文字列は、出す所で訳す。** React の部品が出す物は部品の `t()`、React の外は呼ぶ時に `i18n.t()` を使う。表の英語は、識別子をキーにした訳語の一覧に置き換える（前の計画の `STAGE_KEYS` と同じ）。
3. **保存データの英語は、決まった一覧と一致する時だけ表示の時に訳す。** `src/i18n/generatedNames.ts` の `translateGeneratedName` と同じ作りで、区画を足す。利用者が書いた文はそのまま出す。
4. **新しく保存する理由には識別子を書く。** 例: 称号の終わった理由は `reasonKey`。古いデータの英語の文は、3. の形で表示の時に訳す。
5. **組み合わせて作った文は訳さない。** 前の計画の決めること1・2（マーカーの説明、連隊の名前）と同じ扱いとする。

## 4. 段

| 段 | 中身 | 終わりの条件 |
| --- | --- | --- |
| J0 | 小さな誤りを直す: CSV のファイル名の `GenerationPipeline.`、訳語の無いレイヤーのプリセット2つ、保存の催促の文、都市の下見の例外（§2.3）、Craft Calibration の職種の英語の名前（§2.5、決めること6）、宗教の形の入力の欄（§2.5、決めること5） | 6つのファイル名から接頭辞が消える。プリセット・催促・下見の誤り・宗教の形が日本語で出る。英語の画面で職種が英語の名前で出る |
| J1 | 操作の結果（§2.1）。結果の型に `SimulationMessage` を足し、画面の側に訳す関数を置く。初めに、訳しが要る値の渡し方（方針1）を決める。書く側をファイルごとに移す（`fiscalAuthority.ts` → 人を雇う系 → 借金・商い） | §2.1 の178か所がキーを返し、`PlayerCharacterPanel` などで日本語で出る |
| J2 | `.ts` の画面の文字列（§2.2）。表から先に移す（セル情報、船の状態、Charts Overview の指標、生息地、水利の吹き出し） | §2.2 の表の物が日本語で出る |
| J3 | 保存データ・生成の英語（§2.4）。川の種類と生息地は `generatedNames` に区画を足す。研究の席は `role` から訳す。称号の終わった理由は `reasonKey` を足し、古い英語は一致した時に訳す。訳す関数は `formatOfficeExitReason` とまとめ、人物の詳細の画面と CSV の両方に通す。教会のメモは、既定の英語と一致する時だけ訳して出し、書き換えた時だけ保存する | 決めることで決めた対象が日本語で出る |
| J4 | 検査を広げる。`lint:i18n` に、通知の関数に渡す配列と `join()` の文字列を足す。表の値は拾わない（誤検出が多い） | 新しく書いた配列の文で検査が落ちる |

- 各段で `src/i18n/index.test.ts` と `npm run lint`（`lint:sim-boundary` を含む）を通す。
- J1 は結果の型を変えるので、型検査（`tsc`）で出す側の取りこぼしを見つける。

## 5. 決めたこと

2026-12-08 に、すべて推奨案で決めた（Gemini のレビューを確かめて反映した）。

1. **操作の結果の訳し方**（§2.1）: **案A**。英語の文を残し、`SimulationMessage` を並べて返す。画面はキーがあれば訳す。
   - 退けた案: 英語の文をやめてキーだけを返す案（ログ・テスト・サーバーの API を一度に直す必要がある）。英語の文の形から逆引きする案（前の計画の開拓の理由 `translateReason` と同じ形。文の形を変えると黙って訳が外れ、178か所では壊れやすい）。
2. **外交の年代記**（§2.4）: **訳さない**。国の名前を埋め込んだ文で、マーカーの説明と同じ扱いにする。upstream と同じ保存の形（`string[][]`）を変えると、読み込みと書き出しの互換に手が要る。戦記の側（`localSkirmish.ts` など）も題に国・都市の名前を埋め込んでいる。
3. **称号の終わった理由**（§2.4）: **案A**。決まった英語と一致した時だけ表示の時に訳し、新しく書く物には `reasonKey` を足す。訳す関数は既存の `formatOfficeExitReason` とまとめて二重に持たず、人物の詳細の画面と CSV の両方に通す。
4. **教会のメモ**（§2.4）: **既定の英語と一致する時だけ訳して出し、書き換えた時だけ保存する**（Biomes Editor の名前の欄と同じ形）。書く所は1か所の固定の1文で、組み合わせた文ではない。利用者が書き換えられる欄なので、一致しない文はそのまま出す。
5. **宗教の形の入力の欄**（§2.5）: **案B**。Biomes Editor の名前の欄と同じく、訳した名前（`getReligionFormLabel`）を出し、書き換えて欄を離れた時だけ保存する。保存は地図を描き直さないので、変わるのは表の並び替えと再描画が欄を離れた時になることだけである。
6. **Craft Calibration の職種の英語の表示**（§2.5）: 英語の名前（"Leather goods"・"Lime & tile" など）を訳語の一覧（`extensions.calibrationOverview.pools.*` の en）に書く。英語の画面の表示が変わる。保存データは変わらない。

## 6. 確かめ方

- 表示言語（`fmg-language`、新しい環境の既定は `en`）を `ja` にし、各段で直した画面を開いて日本語で出ることを確かめる。
- J1: Nobility の HUD の仕事・財政の操作を一通り行い、成功と失敗の通知を見る。キーの無い結果（まだ移していない物）が英語のまま出て、空にならないことも確かめる。
- J3: 古い地図（英語の理由・川の種類を持つ物）を読み込み、保存データが変わらないことを確かめる。保存し直した地図と元の地図で、該当の文字列が同じであることで確かめる。

## 7. J0 の記録

2026-12-08 に行った。

- **CSV のファイル名**: 6か所の `getFileName("GenerationPipeline.…")` から接頭辞を消した（`biomes-editor.ts`・`burgs-overview.ts`・`cultures-editor.ts`・`provinces-editor.ts`・`religions-editor.ts`・`states-editor.ts`）。同じ一括置換の誤りが、ほかに3か所あったので直した。
  - Provinces Editor と States Editor の CSV の列の見出し `GenerationPipeline.Burgs` を `Burgs` に戻した。
  - States Editor の国の形の区分の表（`states-editor.ts`）の `"United GenerationPipeline.Provinces"`・`"United GenerationPipeline.States"` を `"United Provinces"`・`"United States"` に戻した。この2つの形の国は、これまで区分（`Union`）が引けていなかった。
- **レイヤーのプリセット**: `layersTab.presets.*` に `sewages`・`region` を足した。Economy の拡張が足すプリセット `goods`・`trade`（`ECONOMY_PRESETS`）も訳語が無かったので足した。日本語の名前は、同じレイヤーの名前（`toggleGoods`「産物」、`toggleTrade`「交易」）に合わせた。
- **保存の催促**: 8通りの文を `messages.save.reminder.*` に移した。`save.ts` はキーの一覧から選び、出す時に `i18n.t()` で訳す。
- **都市の下見の例外**: 直していない。`BurgCityPreview.tsx` の "Missing city site"・"City generation failed" は `console.error` にだけ出て、画面には訳した `dialogs.burgEditor.previewError` が出る。§2.3 の調べが誤っていた。
- **Craft Calibration の職種**: `extensions.calibrationOverview.pools.*` の en に英語の名前を書いた（33種）。
- **宗教の形の入力の欄**: Religions Editor の欄は `getReligionFormLabel` で訳した形を出し、書き換えて欄を離れた時だけ `changeForm()` で保存する。並び替えも訳した形で行う。

次は J1（操作の結果の文）。初めに、訳しが要る埋め込みの値の渡し方（§3 の方針1）を決める。

## 8. J1 の記録

2026-12-08 に行った。

### 8.1 訳しが要る値の渡し方（§3 の方針1）

`SimulationMessage` の値（`values`）に、文字列・数のほか、次の2つを置けるようにした（型 `SimulationValue`、`src/simulation/viewPort.ts`）。画面の側の `translateSimulationText`（`src/i18n/simulationText.ts`）が、値を先に訳してから文に入れる。

- **決まった名前**は、それ自身を `SimulationMessage`（`{ key }`）として渡す。例: 建設・研究の役割（`messages.economyActions.roles.*`）、国家の形が無い時の「この国」。
- **生成器が英語で保存した名前**は `SimulationGeneratedName`（`{ section, name }`）として渡し、`translateGeneratedName` で、生成器の英語と一致した時だけ訳す。例: 国家の形（`State.form`、区画 `stateGroups`）。区画の型 `GeneratedNameSection` は `viewPort.ts` に移し、`generatedNames.ts` はそれを使う。

印を付けた文字列（§3 の例）は使わなかった。型で区別できる方が、書く側の誤りを `tsc` で見つけられる。

### 8.2 書く側と出す側

- コアの関数 `resultMessage(key, english, values)`・`resultError(…)`（`viewPort.ts`）が、英語の `message`・`error` と `text`（`SimulationMessage`）の組を返す。書く側は、結果の object にこれを広げて（`...resultMessage(…)`）書く。結果の型には `text?: SimulationMessage` を足した。
- 画面の関数 `translateActionResult(result)`（`simulationText.ts`）は、`text` があれば訳し、無ければ `message` か `error` の英語をそのまま返す。
- Economy の `generators/` の13ファイル・178か所を移した。文は `messages.economyActions.*`（`messages.en.json`・`messages.ja.json`）に置いた。同じ英語の文は1つのキーにまとめた（例: "Character not found or dead." の8か所）。
- `fiscalAuthority.ts` が下の関数の誤りをそのまま返す所（`issuePublicDebt` など8か所）は、`text` も一緒に渡す。
- 出す側は、`PlayerCharacterPanel.tsx`（`tip(outcome.message)` の18か所、`tip(result.error || …)` の13か所）、`CharacterMarketDialog.tsx`、`OutfitterDialog.tsx`。`OutfitterDialog.tsx` に直書きされていた "Purchase failed." も `messages.economyActions.purchaseFailed` に移した。
- 複数形は i18next の `count` で分けた（`hiredResearchers_one`・`_other`）。

### 8.3 移さなかった物

- **Characters の4か所**（§2.1）: `adventurerTemplates.ts` の2つは、画面が `applyPrepTemplate` の結果の文を読まない。`roster/lifecycle.ts` の2つは止まった理由（`RosterStop.message`）で、画面（`OrganizationRosterPanel.tsx`）は種類（`kind`）から訳した文を出す。どちらも画面に出ない。
- **埋め込む値のうち、英語のまま渡す物**:
  - 護衛の募集の名前（`EscortHirePosting.label`、`escortJobPostings.ts` の `buildLabel` が町の名前を入れて作る）。
  - 狩りの相手の名前（`target.label`）。
  - 品の単位（`good.unit`）。
  - 知らない技術の識別子。

  前の2つは組み合わせて作った文、または保存した名前である。HUD の状態の表示も同じ値を英語のまま出しているので、J3 か別の段で、識別子から作り直すかを決める。

### 8.4 確かめたこと

- 試験 `src/i18n/simulationText.test.ts` を足した。
  - コアの `resultMessage`・`resultError` の呼び出しを全部拾い、キーが英語の一覧にあること、値の無い文はコードの英語と一覧の英語が同じことを確かめる。ログと画面の英語がずれないようにするためである。
  - 役割と国家の形を値に持つ文が日本語で出ること、`text` の無い結果は英語のまま出ることを確かめる。
- ブラウザでの確認（§6 の J1）はまだしていない。

次は J2（`.ts` の画面の文字列、§2.2）。表から先に移す。

## 9. J2 の記録

2026-12-08 に §2.2 の表の物を移した。どれも React の外で文を作るので、文を作る時に `i18n.t()` で訳す。

| 場所 | 中身 | 訳語の置き場 |
| --- | --- | --- |
| `cellInfoService.ts`・`CellInfoDialog.tsx` | Cell Info の値（"n/a"・"no"、地帯、生業、地物の区分、森の開け方、風、降水量、人口、火の精・グレムリン）、降水量・人口・戦死者のレイヤーの吹き出し、国家・州の番号の名前 | `dialogs.cellInfo.values.*` |
| 同上 | バイオームの名前を `getBiomeNameLabel` で訳す | 既存の `formNames.biomes` |
| `src/i18n/habitatNames.ts`（新規） | 海岸・浅海の生息地の名前と説明（`getHabitatLabel`・`getHabitatHint`）。Cell Info と生息地のレイヤーの吹き出し（`tooltipService.ts`）で使う | 新しい最上位の区画 `habitats.*` |
| `vessel-assets-overview.ts` | 船の状態・所在・持ち主・運び手・隊商 | `extensions.vessels.values.*` |
| `shipyards-overview.ts` | 資材の状態、港の停泊数、調達の状態と止まった理由、資材の名前（`economy.goods.names.*` を使う） | `extensions.shipyards.values.*` |
| `charts-overview.ts`・`ChartsOverviewDialog.tsx` | 実体と指標の名前、図の題、吹き出しの行、名前の無い物、選択欄の "by" | `dialogs.chartsOverview.entities`・`plots`・`chartTitle` など |
| `drawDams.ts`・`drawLevees.ts`・`drawWaterSupply.ts` | 地図の上の水利の吹き出し（SVG の `title`） | `extensions.waterWorks.*` |
| `trade-details.ts` | 輸送の割り当ての説明（船体・積み替え・抽象の割り当て） | `extensions.tradeDetails.values.*` |
| `debtNegotiation.ts` | 借金の交渉の注意書き | `extensions.debtNegotiation.notes.*` |

- **生成の識別子を値に持つ物**: 識別子をキーにした。例: 地帯（`getGeozoneKey`）、生業（`LivelihoodKind`）、ダムの役割、水道計画の状態、調達の止まった理由（`ShipbuildingProcurementBlockedReason`）。
  - 調達の止まった理由は、これまで英語の画面でも識別子（`noDomesticSupply` など）のまま出ていた。英語の名前も書いた。
- **地物の区分**（`PackedGraphFeature.group`）: 生成器の区分と一致する時だけ訳す。湖の区分は利用者が変えられるので、一致しない物はそのまま出す。
- **Charts Overview**: 指標・実体の表から `label` を除き、識別子だけを持たせた。名前は `chartEntityLabel`・`chartPlotLabel` で引く。`TRADE_PLOT_OPTIONS`・`BURG_ENTITY_OPTION` は識別子の一覧になった。図の題は描いた時の言語で残り、CSV・SVG のファイル名にも使う。
- **地図の上の水利の吹き出し**: 前の計画の決めること2の凡例と同じく、描く時の表示言語で書く。言語を変えても、描き直すまでは前の言語のまま残る。
- **Cell Info の火の精・グレムリン**: 該当しない時の値を "n/a" から空にした。画面は空の時に行を出さない。葬儀の作法（`funeralRite`）は、画面が識別子から訳すので "n/a" を印として残した。

### 9.1 移さなかった物

- **Goods Distribution の式の説明と生息地の名前**（`goodsDistributionExpression.ts`）: 画面（`GoodsDistributionEditorDialog.tsx`）が `extensions.goodsDistribution.*` の `defaultValue` として既に訳していた。§2.2 の調べが誤っていた。
- **川の名前の種類**（`getRiverInfo` の `River.type`）: J3 で `generatedNames` に区画を足す。
- **船の級の名前**（`shipClass.name`）: 識別子に近い固有の名前として、英語のまま残した。

### 9.2 J2 に残した物

§2.2 の表の外で、英語の文に見える文字列がまだ残っている所:

- `src/services/mapInteraction.ts`: WebGL の吹き出しと選択の一覧（"State border: …"、"Height: …"、"Click to inspect" など）。
- `src/renderers/layers.ts`。
- `src/controllers/biomes-editor.ts`・`layers.ts`・`diplomacy-editor.ts`（外交の年代記は決めること2により訳さない）。
- `src/io/export.ts`。
- `formatSailDecisionReason`（交易の詳細の出航の理由、`tradeSailSchedule.ts`）。
- 各1〜3か所の物。

### 9.3 確かめたこと

- `npm run lint`（`lint:i18n` を含む）と `tsc` で、新しい誤りが無いことを確かめた。
- 関係する試験はすべて通った: `src/i18n`、Charts Overview の交易の図、水利の描画、Shipbuilding。図の題は英語の画面では以前と同じ文になる。
- ブラウザでの確認はまだしていない。

次は J2 の残り（§9.2）。初めに `mapInteraction.ts` を移す。そのあと J3 に進む。

## 10. J2 の残りの記録

2026-12-08 に §9.2 の物を移した。地図の上の文（SVG の `title`）は、§9 と同じく描く時の表示言語で書く。

| 場所 | 中身 | 訳語の置き場 |
| --- | --- | --- |
| `src/services/mapInteraction.ts` | WebGL の吹き出しと選択の一覧。次のものを `pickText`・`featureKindLabel` で引く。<br>・海・湖・海岸線・氷河・氷山・陸<br>・危険と未開の地（`claimableFrontier`・`wildMargin`・`monsterDomain`）<br>・セル・川・道・国境・州境<br>・紋章・町と港・マーカー・連隊・ラベル<br>・バイオーム・文化・宗教の番号、地帯<br>・選べる物の数（`selectableObjects_one`・`_other`）<br>高さ・気温・文化は `messages.tooltipService.*` を使い回す。道の種類は `getRouteGroupLabel`、宗教の種類は `getReligionTypeLabel` で訳す | `messages.mapPick.*` |
| `en.json`・`ja.json` | レイヤーの名前と吹き出しのうち、訳語が無かった6つ（`toggleUnderground`・`toggleDams`・`toggleLevees`・`toggleWaterSupply`・`toggleSewerage`・`togglePowerGrid`）。`LayersTab` はこのキーをレイヤー自身の文より先に使う | `layersTab.names`・`layersTab.tooltips` |
| `biomes-editor.ts` | 人口の吹き出し | `dialogs.biomesEditor.populationTip` |
| `src/io/export.ts` | タイルの書き出しの状態 | `messages.export.tiles.*` |
| `trade-details.ts` | 出航の理由と、積み込み中・次の出航日の距離の欄 | `extensions.tradeDetails.values.sailReasons.*`・`distanceLoading`・`nextSailDay`・`distanceProgress` |
| `three-d-renderer.ts` | 画面の保存と、侵食に対応しない時の知らせ | `messages.threeD.*` |
| `goods-editor.ts` | 生産・在庫・生鮮食品の流れの吹き出し | `extensions.goodsEditor.tips.*` |
| `elevation-profile-renderer.ts` | 「〜に寄る」の吹き出し | `messages.elevationProfile.focusOn` |
| `economyMapPickHandler.ts` | 市場・町・隊商・商品などの選択の名前 | `extensions.economyPick.*` |
| `drawSewerage.ts` | 下水の処理の段階（`TREATMENT_KEY_BY_TIER`）、排水口の種類、ローマの下水道 | `extensions.waterWorks.*` |
| `drawPowerGrid.ts` | 発電所の種類と状態、送電線、送電網の中心 | `extensions.waterWorks.*` |
| `market-overview.ts`・`markets-overview.ts` | 輸送の手段の名前、市場が無い時の表示 | `extensions.marketOverview.transportAssets.*`・`extensions.marketsOverview.noMarket` |
| `simChannelConnection.ts` | 接続を終えた理由（`endConnection(reason)`） | `messages.simChannel.*` |
| 1か所ずつの物 | `options.ts`、`namesbase-editor.ts`、`load.ts`、`notes-editor.ts`、`burg-editor.ts`、`viewMode.ts`、`emblems-editor.ts` の知らせ | `messages.<ファイル>.*` |

- **出航の理由**: コアの `formatSailDecisionReason`（`tradeSailSchedule.ts`）は英語のまま残した。その試験が英語を見ている。画面は理由の識別子（`departReason`）から訳す。`defaultValue` にコアの英語を渡すので、識別子が増えても英語では出る。
- **名前の無い地物**: 地物の区分を訳し、頭を大文字にして名前の代わりにする。en の `featureKinds` は小文字で持つ。
- `lint:i18n` が見ない `src/renderers` も、見つけた物は移した。

### 10.1 移さなかった物

- **外交の年代記**（`diplomacy-editor.ts`）: 決めること2により訳さない。
- **戦いの名前**（`battle-screen.ts`）: 生成器が組み立てた名前として保存する。
- **CSV の列の見出し**: Burgs Overview の列や、Religions Editor の "No religion" など。J0 と同じく英語に揃える。
- **既定の地帯の名前** "Unknown zone": 利用者の保存データになる。
- **Notes Editor の AI への指示文**、`save.ts` の許諾の行、フォントの名前。
- `throw new Error` の文、`load.ts` の既定の宗教、`getFileName(...)` に渡すファイル名。

### 10.2 確かめたこと

- `npm run lint`（`lint:i18n` を含む）と `tsc` で、誤りが無いことを確かめた。
- 関係する試験はすべて通った。
  - `src/i18n`
  - `src/extensions/economy/renderers`（電力網・economy の選択を含む）
  - `tradeSailSchedule.test.ts`
  - `charts-overview.trade.test.ts`
  - `cellInfoService.test.ts`
  - `markets-overview.test.ts`
- ブラウザでの確認はまだしていない。

次は J3（保存・生成された英語）。

## 11. J3 の記録

2026-12-08 に §2.4 の物を移した。保存データの英語は変えず、表示の時に訳す。新しく書く称号の終わった理由だけ、英語の隣に識別子を足して保存する。

| 物 | 直し方 | 訳語の置き場 |
| --- | --- | --- |
| 川の種類（`River.type`） | `generatedNames` に区画 `riverTypes` を足した。`getRiverTypeLabel` で種類を、`getRiverNameLabel` で「名前＋種類」を言語の語順で出す（英語 "Avon Creek"、日本語「Avon小川」）。使う所は次の5つ。<br>・地図の吹き出し（`tooltipService.ts`・`mapInteraction.ts`）<br>・Rivers Overview の表示・検索・並び替え<br>・River Editor の種類の欄 | `formNames.riverTypes`・`formNames.riverName` |
| River Editor の種類の欄 | 宗教の形の欄（J0）と同じく、訳した種類を出し、書き換えて欄を離れた時だけ `changeType()` で保存する | 同上 |
| 研究の席の名前（`CharacterRole.label`） | 人物の役割の名前は `getCharacterRoleLabel` が役割の識別子（`kind`）から引く。研究の3つ（`workshopResearcher`・`mineLaborer`・`trialMachinist`）と、同じく英語を保存していた護衛（`escortGuard`）を足した | `characters.roleNames.*` |
| 称号の終わった理由（`TitleHolding.reason`） | 新しいファイル `src/extensions/characters/titleEndReasons.ts` に、理由の識別子（`TitleEndReasonKey`）と英語の一覧（`TITLE_END_REASONS`）を置いた。辞任の11種（`resigned.<cause>`）と病死の7種（`diedOf.<kind>`）も一覧に入る。書く所は `titleEnd(key)` で英語の `reason` と識別子の `reasonKey` を一緒に保存する。<br>書く所: `advanceAge.ts`・`characterLifecycle.ts`・`assignGaelicHoldings.ts`・`debtCoup.ts`・`legitimacyWar.ts`・`marshalMischief.ts`・`settlementRebuild.ts` | `characters.titleEndReasons.*`（辞任は既存の `characters.resignedFor`・`officeExitReasonNames`） |
| 訳す関数 | `formatOfficeExitReason` を `formatTitleEndReason(reason, t, reasonKey)` にまとめた（`backstoryDetails.ts`）。識別子があればそれで、無ければ英語が一覧と一致した時に訳し、一致しない文はそのまま出す。人物の詳細の画面・CSV・生い立ちの出来事（`CharacterLifeEvent` にも `reasonKey` を足した）がこれを通す | 同上 |
| 教会のメモ（`church.notes`） | 既定の文を `CHURCH_PROFILE_NOTE`（`roster/institutions.ts`）にした。Organization Roster のメモの欄は、既定の英語と一致する時に訳して出す。訳したまま保存した時は英語を保存する | `roster.churchProfileNote` |
| 生息地の名前と説明 | J2 で `habitats.*`（`getHabitatLabel`・`getHabitatHint`）に移し済み。保存データではなくコードの一覧なので、`generatedNames` の区画にはしなかった | `habitats.*` |

- **病死の理由**: 生成の側に `diseaseDeathReasonKey`（`characterHealth.ts`）を足した。既存の `diseaseDeathReason` は英語を返すまま残した。その試験が英語を見ている。
- **英語の画面**: en の訳語は保存する英語と同じなので、表示は変わらない。辞任の理由は以前から "Resigned: Health" の形で出しており、そのまま。
- **保存データ**: 古い地図の `reason`・`type`・`notes` は読み込んでも書き換えない。新しく書く物は、英語の `reason` に加えて `reasonKey` を持つ。

### 11.1 移さなかった物

- **外交の年代記**: 決めること2により訳さない。
- **マーカーの説明の中の川の名前**（`markers-generator.ts` の `${river.name} ${river.type}`）: 組み合わせた文として保存するので訳さない（前の計画の決めること1）。
- **メモの題**（`rivers-editor.ts` の `editNotes`）: 保存する文。
- **生い立ちの出来事の称号**（`CharacterLifeEvent.title`）: 理由だけ訳し、称号は英語のまま出している。§2.4 の範囲の外。

### 11.2 確かめたこと

- `npm run lint`（`lint:i18n`・`lint:sim-boundary` を含む）と `tsc` で、誤りが無いことを確かめた。
- 関係する試験はすべて通った。
  - `src/i18n`（`generatedNames.test.ts` に川の名前を足した）
  - `backstoryDetails.test.ts`: 理由の一覧のどの英語も識別子に戻り、識別子の無い古い保存と同じ訳になることを足した。
  - `characterHealth.test.ts`・`officeResignation.test.ts`
  - 称号を閉じる所: `characterLifecycle.test.ts`・`provinceLordGenerator.test.ts`・`marshalMischief.test.ts`・`debtCoup.test.ts`・`legitimacyWar.test.ts`・`src/extensions/nobility/holdings`・`src/extensions/characters/roster`・`advanceAge`
- ブラウザでの確認と、§6 の古い地図を読み込んで保存し直す確認は、まだしていない。

次は J4（`lint:i18n` を広げる）。

## 12. J4 の記録

2026-12-08 に `lint:i18n`（`scripts/lint-i18n.ts`）を広げた。

- **拾う物**: 通知の関数（`tip()` など）と検査する属性（`data-tip` など）に渡す配列の要素を、1つずつ文字列として拾う。
  - 配列を直に渡しても、`.join()` を通して渡しても拾う。例: `tip(["Height: " + h, note].join("\n"))`。
  - 要素の中の条件の枝（`a ? "…" : "…"`）と、展開した配列（`[...["…"], "…"]`）の要素も拾う。
- **拾わない物**: §4 の通り、表の値は拾わない（誤検出が多い）。変数に入れてから渡す文も拾わない。
- **今の結果**: J0〜J3 で移し終えたので、広げた後も拾った物は0件で、許可リスト（`scripts/i18n-allowlist.json`）は空のまま。
- **確かめ方**: 試しのファイルを `src/services` に置いた。配列の `.join()`、条件の枝、展開した配列の文が拾われて検査が落ちることを確かめ、ファイルを消した。変数に入れてから渡した文は拾われなかった。

### 12.1 確かめたこと

- `npm run lint` と `tsc` で、誤りが無いことを確かめた。
- 試験は無い。この検査には元から試験のファイルが無い。

これで J0〜J4 を終えた。ブラウザでの確認（§6）は、まだ行っていない。
