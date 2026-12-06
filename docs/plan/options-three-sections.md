# 設定の3区分（U5 第2段の詳しい設計）

## 状態

- 2026-12-06 立案。[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U5 第2段（3区分の型への作り直しと、ブラウザにだけある地図の値を地図へ入れる）について、第1段（[options-sections.md](options-sections.md)）を終えた後の今の形を数え（§2）、目指す形（§3）、段（§4）、シミュレーションへの影響（§5）、決めること（§6）を書いた。コードはまだ変えていない。
- 同日レビューを受け、コードで確かめて直した。世界の設定の「無いキーはコードの既定値」の決まりと、キーの名前のぶつかり（§2.3 の 9.）、K3・K4 の値で要望を持つ物と持たない物の分け方（§3.1）、取り込みと検査の順（§3.3）、人物の基準の作り直しの入力のハッシュ（§2.3 の 6.）、地図に入っているアプリの値（§2.3 の 10.）、生成器が鍵を見る3か所の段（K5b）、Node の `--settings` を直す段（K2）、K5 の分け方、ほかのブラウザの保存の扱い（§6 の 6.）を足し、§2.3 の 5. と §5 の Node の説明の誤りを直した。決めることは9つになった。同日2回目のレビューを受け、鍵の無い 13 の今の保存のされ方（§3.1。単位の6つは `persistedOptionKeys` に入っておらず、指摘とは違っていた）、検査は無い値を埋めないこと（§3.3）、§6 の 9. で足す鍵のボタンの段（§3.1）を書き足した。
- 同日 §6 の9つを推奨のとおりに決めた（§6 の見出しの下）。同日 **K1 を終えた**（§7）。同日 **K2 を終えた**（§8）。同日 **K3 を終えた**（§9）。同日 **K4 を終えた**（§10）。同日 **K5a を終えた**（§11）。同日 **K5b を終えた**（§12）。同日 **K5c を終えた**（§13）。同日 **K6 を終えた**（§14）。同日 **K7 を終えた**（§15）。第2段の段は全部終えた。同日レビューを受け、Transform tool の座標、拡張の互換の写しの地図の値、Node のホストの初期値を直し、残っている項目を書いた（§16）。
- 数字は 2026-12-06 の `feature/options-sections`（`d54f6dc4d`）で数えた。テストのファイル、`locales`、廃止予定の `src/city-generator` を除く。

## 1. 目的と範囲

upstream の設定の規則（[configuration.md](../upstream/architecture/configuration.md)）のうち、第1段で入れたのは「1つの値を2か所に写して揃えない」と「読み込みは要望とブラウザの鍵を変えない」までである。第2段は残りの次の4つを入れる。

1. 設定の型を `map`（地図の値。`.fmg` に保存し、読み込みで差し替える）・`generation`（次の生成の要望）・`app`（このブラウザの好み）の3区分にし、どの値もどれか1つにだけ属する。地図の見た目は `PresentationData` に置く（upstream の `style` に当たる）。
2. ブラウザにだけある地図の値（[options-sections.md](options-sections.md) §4.2 の 24 と、§2.3 で見つけた物）を地図へ入れ、同じ `.fmg` がどのブラウザでも Node でも同じに進むようにする。
3. ブラウザと `.fmg` から入る設定を、境界で検査し、壊れた値は既定値で直す（upstream の「Validate at the boundary and replace」）。
4. `OptionsState`（[optionsStore.ts](../../src/state/optionsStore.ts)）の平らな型をやめ、読み書きを区分ごとの関数に替える。一度には替えず、区分の型を先に作り、残りは互換の写しを通す。

完了条件（計画書の第2段の条件を細かくした物）:

- 設定の型が3区分（とスタイル）になり、`OptionsState` の型が無い。拡張の公開口の互換の写しだけは残してよい（§6 の 8.）。
- 地図の値は全部 `.fmg` に入る。`.fmg` に書くのは地図の値だけで、要望と好みは書かない。
- 古い地図を読んだ後の世界と golden のハッシュが、足した項目を除いて変わらない（§5）。

範囲外: CE・MV・RE・DE の設定、生成を DOM 無しで回すこと（計画書の U2 6.）、`.map` の形（[load-migration.md](load-migration.md) §6 で凍結した。読み込みと保存の写しだけを直す）。

## 2. 今の形（第1段の後）

### 2.1 置き場

| 置き場 | 中身 | 保存先 |
| --- | --- | --- |
| `OptionsState` | 設定の値 141。区分は生成の要望 47・地図の値の要望 45（地図の側に同じ名前の値がある）・ブラウザにだけある地図の値 24・アプリ 21・スタイル 4（[options-sections.md](options-sections.md) §4） | 鍵をかけた値と、一部の好みだけブラウザ（`localStorage`）。`.fmg` には書かない |
| `worldContext.options`（`WorldOptions`、[WorldState.ts](../../src/types/WorldState.ts)） | 地図の値。O1〜O5 で、生成の後に読む物は全部ここを読む。アプリの値 `pinNotes`・`showBurgPreview` も入っている（§2.3 の 10.） | `.fmg`（`world.options`）と `.map` の設定の行 |
| `worldContext` の尺度 | `distanceScale`・`populationRate`・`urbanization`・`urbanDensity` | `.fmg`（`world.*`）と `.map` |
| 世界の設定（`worldSettings`、[worldSettings.ts](../../src/simulation/worldSettings.ts)） | 文字列の値 18（`caravan-movement`・`fmg-long-distance-trade` など） | `.fmg`（`simulation.worldSettings`）。ブラウザの値は新しい地図の既定 |
| 拡張の保存データ | 人物の `allowedRaceKeys` | `.fmg`（`simulation.extensions.characters`） |
| `PresentationData`（[presentationData.ts](../../src/runtime/presentationData.ts)） | 層の見た目・表示・重ね順・ラベルの位置 | `.fmg`（`presentation`） |
| ブラウザの小さな保存（`simulationSettings` 経由の zustand の `persist` と、直接の読み書き） | `fmg-ui-preferences`・`fmg-economy-calibration`・`fmg-fast-advance`・`fmg-extensions`・`trade-animation` | ブラウザ |

### 2.2 ブラウザの保存

`localStorage` の名前の無い鍵（設定の名前そのもの、例: `culturesSet`）が、3つの意味で使われている。

- **鍵（lock）**: 鍵のボタン（`LockIconButton`）は 77。鍵は「その名前の項目がある」ことで表す（`locked()`、[optionLocks.ts](../../src/utils/optionLocks.ts)）。Options → Simulation の欄の多くは、値を変えると鍵もかける（`updateOptionAndLock`）。
- **いつも保存する好み**: `uiSize`・`tooltipSize`・`themeColor`・`transparency`・`mapWidth`・`mapHeight` など。起動時の `applyStoredOptions()`（[controllers/options.ts](../../src/controllers/options.ts)）は、鍵と好みを区別しない一覧（`persistedOptionKeys`、66）で読む。
- **地図の値の次の既定**: 単位の6つ（`distanceUnit`・`heightUnit`・`areaUnit`・`weightUnit`・`heightExponent`・`temperatureScale`）はモジュールを読み込む時に `optionsStore` の初期値として読み、`winds`・気温の3つ・`axialTilt`・`military` は生成の初めに `writeStoredWorldRequests()`（[main.ts](../../src/main.ts)）が読む（O5）。

世界の設定のブラウザの値（`fmg-*`）も、同じ `localStorage` に名前の無い鍵として入る。

### 2.3 分かったこと

1. **ブラウザにだけある地図の値の読み手は多い。** 主な物の読む所（ファイル数）は `distanceUnit` 51、`heightExponent` 40、`heightUnit` 14、`areaUnit` 9、`temperatureScale` 8、`threatCalculation` 7、`technologyDevelopmentSpeed` 7、`simManpower` 7、`emblemShape` 6、`dangerEnabled` 5、`enclosureCalculationMode` 5。時間進行は `timeEngine.ts` の人口と兵員の処理が `optionsStore.getState()` を丸ごと読む。
2. **`OptionsState` の外にも、ブラウザにだけある地図の値がある。** 経済の較正の切り替え（`applyCalibration`、`fmg-economy-calibration`）は経済の 9 ファイル（職人の雇用・ギルド・学院・建設など）が時間進行の中で読む。貴族の人物の偏り（`nobilityCharacterGenerationBias`、`fmg-ui-preferences`）は人物の生成（`personFactory.ts`）と貴族の世代交代が読む。どちらも同じ `.fmg` がブラウザによって違う結果になり、Node はいつも既定で進む。
3. **1つの値が要望と地図の値を兼ねている。** `heightExponent` は生成の確かめの窓（`GenerationProgressDialog.tsx`）でも Units Editor でも同じ `OptionsState` の値を書き、その値が次の地図の既定にもなる。§2.3 の 1. の値は全部この形である。
4. **鍵と好みが同じ名前の空間にある。** `locked()` は鍵と、いつも保存する好みを見分けられない。`randomizeOptions()` は `locked()` で作り直すかを決めるので、好みの名前を設定の名前に使うと作り直しが止まる。
5. **Node の `--settings` は `OptionsState` に届かない。** `scripts/sim.mts` の `--settings` は `createNodeSimulationHost()`（[node.ts](../../src/simulation/adapters/node.ts)）の `installSimulationSettings()` で `simulationSettings` に入るが、`optionsStore` はそれより前にモジュールを読み込んだ時点で初期値を作る。このため `OptionsState` の値は Node ではいつも既定値で、O1 の古い地図の埋め（`materializeMapOptions()`）も既定値で埋まる（`--settings` で変えられるのは世界の設定と `allowedRaceKeys` だけ）。
6. **人物の基準の作り直し（`masterReference.ts`）は、`optionsStore.getState()` と `uiPreferencesStore.getState()` を丸ごと Worker へ送る。** ブラウザにだけある地図の値を運ぶ3つ目の経路になっている。Worker（[masterReferenceEngine.ts](../../src/simulation/masterReferenceEngine.ts)）はこの2つを入れ物に戻すだけでなく、文書・拡張・設定と一緒に入力のハッシュ（`referenceGeneration` の照合に使う）の元にもしている。送る物を変えるとハッシュが変わる。
7. **`.fmg` の `world.options` は境界で検査されない。** `assertValidWorldDocument()` は `presentation` などの形を見るが、`world.options` は見ない。値を整えるのは `.fmg` の版の区画（[worldArchiveMigrations.ts](../../src/runtime/worldArchiveMigrations.ts)）の入植の4項目などだけで、ほかの値は壊れていてもそのまま入る。また、今の読み込みは `decodeAndValidateWorldArchive()` の中で検査まで済ませ、その後に O1 の埋め（E）を行うので、検査は E の前に走る。
8. **読み書きする所の数**: `useOptionsState` は 58 ファイル・246 か所、`optionsStore.getState`・`setState`・`subscribe` は 83 ファイル・167 か所。組み込みの拡張は 18 ファイルで使う。拡張の公開口は `hostCore` の `optionsStore` と `mapOption`、`hostUi` の `useOptionsState`。
9. **世界の設定は「地図に `worldSettings` があれば、無いキーはコードの既定値」という決まりである。** `materializeWorldSettings()` がブラウザの値を取り込むのは `simulation.worldSettings` が丸ごと無い時だけで、新しいキーを足した後の古い地図（`sim-golden.fmg` や最近の保存）は、そのキーをコードの既定値で進む（[simulation-core-separation.md](simulation-core-separation.md) §18。新しい振る舞いを新しい地図だけに入れるための決まり）。また `fmg-economy-calibration` は、今 zustand の `persist` が `{"state":{"applyCalibration":true},"version":0}` の形の JSON を書いているキーの名前で、世界の設定（素の文字列）の名前に使うとぶつかる。`nobilityCharacterGenerationBias` も `fmg-ui-preferences` の JSON の中にある。
10. **地図に入っているアプリの値がある。** `pinNotes`（メモを固定するか。`notes-editor.ts`・`tooltipService.ts` が読み書きする）は `world.options` にあり `.fmg` に保存される。`showBurgPreview` は `main.ts` の初期値と `.map` の移行（`auto-update.ts` で消す）にしか出ず、読む物が無い。
11. **生成器が鍵を見る所が3つある。** `heightmap-generator.ts`（`volcanismChance` に鍵があれば作った高さの地図にも火山を置く）、`mapCoordinates.ts`（`defineMapSize()`。鍵の無い `mapSize`・`latitude`・`longitude`・`distanceScale` を `Math.random()` で決めて `optionsStore` に書き戻す）、`names-generator.ts`（`getMapName()`。`mapName` に鍵があれば名前を作らず、乱数も使わない）。どれも鍵の有無で乱数を使う回数が変わる。

## 3. 目指す形

### 3.1 3区分

| 区分 | 型 | 置き場 | 保存 | 書く物 | 読む物 |
| --- | --- | --- | --- | --- | --- |
| 地図 | `MapSettings` | `worldContext.options`、`worldContext` の尺度4つ、`simulation.worldSettings`、拡張の保存データの設定。置き場は今のまま（§6 の 1.） | `.fmg` | 生成（要望を書く）、読み込み（差し替える）、生きたまま変える欄（`map.options.patch`） | 生成の後に読む物の全部。`mapSetting(key)`（今の `mapOption` を広げる） |
| 生成 | `GenerationRequest` | 新しい `generationRequestStore` | 鍵をかけた値だけブラウザ | Options の生成の欄、生成の要望の読み込み（`exportGenerationOptions.ts`） | 生成と、意図した作り直し（Tools の作り直し）だけ |
| アプリ | `AppPreferences` | 新しい `appPreferencesStore`。`uiPreferencesStore` は別の入れ物のまま残す（K7 で決めた。§15） | いつもブラウザ | 好みの欄 | UI と描画 |
| スタイル | `PresentationData` | 今のまま | `.fmg` | スタイルの編集 | 描画 |

- 生成の要望と地図の値が両方ある物（今の 45）は、区分で分けて同じ名前を使う（`generation.culturesSet` と地図の `culturesSet`）。upstream の「別の値にする」は区分が違えば満たす。
- 地図の値で要望の無い物は、次の地図に鍵の値を使い、鍵が無ければ既定値を使う。O5 の `writeStoredWorldRequests()`（`winds`・気温・地軸の傾き・兵種）の形を、この種類の値の全部に広げる。
- `simDayRollback`・`settlementRebuildPeople`・`settlementRebuildShips`・早送り（`fmg-fast-advance`）・読み込みの時の乱数（`simulationTimelineOnLoad`）・交易の動きの表示（`trade-animation`）・`pinNotes` はアプリに置く。どれも地図の性質ではなく、その時の操作か見え方の選び方である。`showBurgPreview` は読む物が無いので消す（K7）。

K3・K4 で地図へ入れる 25 の値は、今の欄と生成の要望の一覧（`GENERATION_OPTION_KEYS`。生成の要望の書き出しもこれを使う）で、次の2つに分ける。

| 種類 | 値 | 今の様子 |
| --- | --- | --- |
| 要望も持つ地図の値（今の 45 と同じ扱い） | `warFrequency`・`threatCalculation`・`dangerEnabled`・`enclosureCalculationMode`・`emblemShape`・`prec`（6） | 生成の要望の一覧にあり、書き出しと読み込みで運ばれる。`threatCalculation`・`dangerEnabled` は文化の組を変えると連動して変わる（`changeCultureSet()`） |
| 要望を持たない地図の値（鍵か既定値） | `heightExponent`・`distanceUnit`・`heightUnit`・`areaUnit`・`weightUnit`・`temperatureScale`・`simDemographics`・`simManpower`・`simMilitaryRecovery`・`demographicBirthRate`・`demographicChildMortalityRate`・`ruralUrbanMigration`・`femaleLevyEnabled`・`recruitQualityEnabled`・`militaryHierarchy`・`technologyDevelopmentSpeed`・`technologyRequirementEase`・`goldToSilverRate`・`silverToCopperRate`（19） | Units Editor・Options → Simulation・Military Options の欄で変える。このうち人口の2つ・技術の2つ・お金の2つは鍵があり、欄を変えると鍵もかかる（`updateOptionAndLock`）。ほかの 13 は鍵が無く、同じページの中では次の地図に引き継がれている。ページを開き直すと、時間進行の7つ（`simDemographics`・`simManpower`・`simMilitaryRecovery`・`ruralUrbanMigration`・`femaleLevyEnabled`・`recruitQualityEnabled`・`militaryHierarchy`）は既定値に戻る。単位の6つは、起動時に `localStorage` の同じ名前の値を読み（`persistedOptionKeys` には入っていない）、Units Editor の欄はその値がある時だけ書き換える（`setOption`）。今のコードにはその値を新しく作る所が無いので、前の版のコードが書いた値が残っているブラウザでだけ、開き直しても残る |

- 要望を持たない値のうち鍵の無い 13 は、「鍵か既定値」にすると、同じページの中で次の地図を作った時に既定値へ戻るようになる（§6 の 9.）。§6 の 9. で鍵のボタンを足す時は、時間進行の7つを K3、単位の6つを K4 の中で足す。
- `applyCalibration`・`nobilityCharacterGenerationBias` は世界の設定に入れる（§6 の 3.）。

### 3.2 鍵

- 鍵は値を持つ。鍵をかけられるのは生成の要望と、要望の無い地図の値だけで、好みには鍵をかけない（好みは作り直されないので）。
- 鍵の値を読むのは設定の模型（§3.4 の一覧を使う関数）だけで、生成器は鍵を読まない。生成器が鍵を見る3か所（§2.3 の 11.）は K5b で要望の側へ移す。生成器には「この値を決めてよいか」を要望として渡し、乱数を使う順と回数は変えない。`defineMapSize()` が決めた値を `optionsStore` へ書き戻すのはやめ、決めた値は地図（`mapCoordinates`）にだけ書く（upstream の「要望の `null` は自動で決める、決めた値は地図に入る」と同じ形）。
- 鍵の保存の形は §6 の 6.。

### 3.3 一生

- **生成**: 要望（鍵の値か、鍵の無い時は今の欄の値）を地図へ書き、要望の無い地図の値は鍵か既定値を書く。前の地図・読んだ地図の値は引き継がない（O5 と同じ。§6 の 9. で例外を決める）。
- **読み込み**: 次の順にする。
  1. 復号と `.fmg` の版の区画（形の変換。ホストに関係なく決まる物）。
  2. 設定の取り込み（E）: 地図に無い（`undefined` の）設定を、ホストの今の値で一度だけ埋める（§6 の 4.）。
  3. 検査と直し（§3.4）: 型の違う値・範囲の外の値・知らない選択肢を既定値で直す。検査するのは `undefined` でない値だけで、無い値は埋めない。E の後も無い値は残る（E の対象にまだ入っていない項目や、`earthRegion` のように無いことに意味がある項目）。
  4. 本体の形の検査（`assertValidWorldDocument()`）と `world.replace`。

  今の `decodeAndValidateWorldArchive()` は 1. と 4. の検査を続けて行うので、K2 で「版の区画まで」と「検査」の2つに分け、間に 2. と 3. を入れる。ブラウザ（`load.ts`）と Node（`host.ts`）は同じ関数を呼ぶ。要望・好み・鍵は変えない（O4 で済み）。
- **保存**: 地図の値だけを書く。`.map` の保存の設定の行も地図の値から書く（今は単位などを要望から書いている）。
- **生きたまま変える**: 欄は地図の値を見せ、`map.options.patch` で地図に書く（O3）。鍵がかかっていれば鍵の値も書き換え、要望は書かない。今 O3 の欄が要望も書いているのは、K5 で要望と地図を別の型にする時に §6 の 2. に合わせて直す。

### 3.4 検査

- 設定の一覧（新しい `settingsCatalog.ts`）に、キーごとに区分・既定値・直し方（`normalize`）・鍵をかけられるかを書く。`persistedOptionKeys`・`GENERATION_OPTION_KEYS`・`REQUESTED_MAP_OPTION_KEYS` はこの一覧から作る。
- 一覧を使う所: 鍵とブラウザの値の読み込み、`.fmg` の読み込み（地図の値）、Node の `--settings`、生成の要望の読み込み。
- 壊れた値は既定値で直し、地図そのものは捨てない（upstream と同じ「拒まずに直す」）。直しの元は既定値で、画面の値ではない。無い値を埋めるのは E の役目で、検査は埋めない。
- `world.options` には生成器が書く記録（`riverMouthAtCoast`・`registeredLandConnections`・`loadRepairs` など）もあるので、一覧に無いキーは消さない。一覧にあるキーだけを検査する。

### 3.5 守ること（テストにする）

- **往復**: `.fmg` を読んで保存し、もう一度読むと地図の値が同じ。
- **地図をまたいで引き継がない**: 地図 A を読み、地図 B を読むと、A の値が地図の値に残らない。
- **ブラウザは地図をまたいで残る**: 地図を読んでも要望・好み・鍵が変わらない（O4 で確かめた物をテストにする）。
- **どこで開いても同じ**: 同じ `.fmg` を、鍵と好みの違う2つのブラウザと Node で進めると、golden のハッシュが同じ。

## 4. 段

| 段 | 中身 | 確かめ方 |
| --- | --- | --- |
| K1 | 設定の一覧（§3.4）をコードにする。`OptionsState` の 141 と、§2.3 の 2. の2つ、`WorldOptions` にだけある設定（[options-sections.md](options-sections.md) §4.6）、世界の設定の区分と、§3.1 の要望の有無を書く。設定の名前で `localStorage` を読み書きする所（`stored()`・`store()`・直接の `localStorage`）を、`optionLocks.ts` の関数を通す形に替える。振る舞いは変えない | 一覧に全部のキーが1回ずつあることのテスト。Playwright で、起動・鍵・生成の後の `localStorage` が前と同じ |
| K2 | 読み込みの順（§3.3）を作る。`decodeAndValidateWorldArchive()` を版の区画までと検査に分け、間に設定の取り込み（E、§6 の 4.）と設定の検査を入れる。本体の `materializeMapOptions()` と `materializeWorldSettings()` を E の1つの関数にまとめ、ブラウザの `load.ts` と Node の `host.ts` の同じ位置から呼ぶ。Node は `--settings` の値を、要望の入れ物の初期値にも入れる（§2.3 の 5.。`--settings` は「地図に無いキーのための値」という今の意味のまま） | golden（ブラウザと Node）が変わらない（golden の Node は `--settings` を使わない）。`--settings` に `culturesSet` を入れて古い地図を読むと、その値で埋まること |
| K3 | ブラウザにだけある地図の値のうち、時間進行が読む物を地図へ入れる: `heightExponent`・`distanceUnit`・`simDemographics`・`simManpower`・`simMilitaryRecovery`・`demographicBirthRate`・`demographicChildMortalityRate`・`ruralUrbanMigration`・`femaleLevyEnabled`・`recruitQualityEnabled`・`militaryHierarchy`・`warFrequency`・`technologyDevelopmentSpeed`・`technologyRequirementEase`・`threatCalculation`・`dangerEnabled`（16）と、§2.3 の 2. の2つ（§6 の 3.）。生成で書き（§3.1 の要望の有無に従う）、古い地図は K2 で埋め、読み手を `mapSetting()` に、欄を `useMapValue()`・`editMapOptions()` に替える。人物の基準の作り直しが送る `options`・`preferences` から、地図へ入れた値を外す | golden: 違いが `world.options`・`simulation.worldSettings` に足した項目だけであること（O1 と同じく固定データと比べる）。ブラウザと Node の 365日が一致。鍵の違う2つのブラウザで同じ `.fmg` を進めて一致。人物の基準の作り直し: 入力のハッシュが変わるので、`masterReference.node.test.ts` と `master-character-opening` の記録（`recordMasterCharacterFixture.mts`）を作り直し、ハッシュ以外の結果が前と同じことを確かめる |
| K4 | 残りのブラウザにだけある地図の値を地図へ入れる: `heightUnit`・`areaUnit`・`weightUnit`・`temperatureScale`・`goldToSilverRate`・`silverToCopperRate`・`enclosureCalculationMode`・`emblemShape`（8）と、`prec`（[options-sections.md](options-sections.md) §13.2 で候補にした。World Configurator の降水の作り直しが読む）。`.map` の読み込みは設定の行の単位を地図に書き、鍵を書かずに見せる `showLoadedMapOptions()` を消す。`.map` の保存は地図の値を書く | `.fmg`・`.map` を読んだ後、Units Editor が地図の値を見せ、`localStorage` が変わらない。golden |
| K5a | 要望と好みの型と入れ物を分ける（`generationRequestStore`・`appPreferencesStore`）。`optionsStore` は2つから作る互換の写しにし、`setOption` は区分へ振り分ける。読み手は替えない | `tsc`。Playwright で Options の欄の往復 |
| K5b | 生成の読み手を移す: 生成の段（`prepareGenerationStage()` など）、Tools の作り直し、生成器が鍵を見る3か所（§3.2）、生成の要望の書き出しと読み込み（要望と鍵を書く） | 生成: 同じ種・同じ鍵で前後の `pack`・`grid` のハッシュが一致（鍵のある時と無い時の両方） |
| K5c | UI の読み手を移す: Options の欄、ダイアログ、描画、組み込みの拡張。O3 の欄が要望も書くのを §6 の 2. に合わせて直す。スタイルの4つを §6 の 7. のとおりに移す。`pinNotes` をアプリへ移す | `tsc`。Playwright で各欄の往復 |
| K6 | ブラウザの保存の形を区分に合わせる（§6 の 6.）。古い名前の無い鍵からの一度だけの取り込みを置く。Node の `--settings` は一覧で区分に振り分ける。golden の鍵（`scripts/simGolden.mts` の `storageEntries()` と [goldenFixture.ts](../../src/simulation/goldenFixture.ts)）を新しい形に合わせる | 古い形の `localStorage` を入れて起動し、鍵と好みが前と同じになること。golden |
| K7 | `OptionsState` の型と `setOption` を外す（拡張の互換の写しは §6 の 8.）。`showBurgPreview` を消す。§3.5 のテストを足す。[this-project.md](../this-project.md) の「設定の置き場」を3区分の形に書き直す | `npm run lint`（`lint:sim-boundary` を含む）。§3.5 のテスト |

- K1 → K2 → K3 → K4 の順に進める。K5 は K3・K4 の後にする（地図の値を先に `OptionsState` から出すと、互換の写しに残るのが要望と好みだけになる）。K5a → K5b → K5c の順にする。K6 は K5 の後。
- K3 は値が多いので、時間進行の処理のまとまり（人口・兵・技術・危険）ごとにコミットを分けてよい。人物の基準の作り直しのハッシュは、最後のコミットで一度だけ作り直す。
- **地図に足す項目と `.fmg` の版**: K3・K4 で `world.options`・`simulation.worldSettings` に、§6 の 7. で `presentation.stylePreset` に足す項目は、古い地図ではホストの値で埋める（E）。ホストに関係なく決まる形の変換ではないので、[load-migration.md](load-migration.md) §6 の 1. の「本体の形を変える時は版を上げる」には当たらないとし、`WORLD_ARCHIVE_SCHEMA_VERSION` は 2 のままにする。古いコードは知らない項目を読み飛ばすだけで、新しい `.fmg` も開ける。`stylePreset` を足す時は `assertValidWorldDocument()` と `applyPresentationPatch()` も直す。

## 5. シミュレーションへの影響（計画書 §4.0 の U5 の点検）

- K3 の後、時間進行が `OptionsState` から読む値は無くなる。`simDayRollback` はアプリに残るが、失敗した日を巻き戻すかで結果は変えない。
- **古い地図**: K2 で、地図に無い値をホストの今の値で一度だけ埋める（[options-sections.md](options-sections.md) §7 2. と同じ）。ブラウザはこのブラウザの値、Node は既定値で、K2 の後は `--settings` の値も使う。ブラウザも Node も今と同じ値で進む。世界の設定に移す2つは、§6 の 3. のとおり、`worldSettings` のある地図でもキーごとに埋める。
- **golden**: 固定データ（`sim-golden.fmg`）には K3・K4 の値が無い。ブラウザの golden は `localStorage` を空にして始め、Node は既定値なので、どちらも既定値で埋まり、結果は変わらない（`culturesSet` だけはブラウザの鍵と `applyGoldenFixtureHostOptions()` で `european` を入れているが、これは O1 の値で K3・K4 の値ではない）。違うのは足した項目だけになるはずで、O1 と同じく固定データとの比べで確かめてから golden を更新する。
- **新しい地図**: 既定でない値（例えば `warFrequency` 2）で作った地図は、今は Node と別のブラウザで既定値で進むが、K3 の後は地図の値で進む。意図した直しである。
- **生きたまま変える値**: Units Editor で `heightExponent` を変えると隊商・連隊の速さが変わるのは今と同じで、K3 の後はその値が地図と一緒に保存される。
- **人物の基準の作り直し**: Worker は文書の地図の値を読むようになる。入力のハッシュが変わるので、K3 で記録を作り直す（§4 の K3）。

## 6. 決めたこと（2026-12-06）

9つとも推奨のとおりに決めた（1. は (a)、2. は (a)、3. は置き場 (a)・古い地図 (ii)、4. は (a)、5. は (a)、6. は (b)、7. は (a)、8. は (a)、9. は (c)）。

1. **地図の値の形。**
   - (a) 今の置き場のまま、`world.options` に同じ名前の平らな項目として足す。尺度の4つは `worldContext` に残す。`MapSettings` はこれらを並べた型にする。
   - (b) upstream の形（`map.units.distance.unit` など）の入れ子に作り直し、尺度の4つも移す。`.fmg` の版を 3 に上げて区画を足す。
   - **推奨: (a)。** 尺度の4つだけで読む所が 238 か所あり、(b) は書き換えが大きい割に動きが変わらない。同じ名前なら O1 の `materializeMapOptions()`・`mapOption()` をそのまま広げられる。
2. **要望のある地図の値（今の 45 と §3.1 の 6）の欄が、生きたまま変える時に要望も書くか。**
   - (a) 書かない。地図の値と鍵だけを書く（upstream の「1つの値の書き手は1つ」）。
   - (b) 今の O3 のとおり両方に書く。
   - **推奨: (a)。** 両方に書くと、地図を読んだ後に年を変えただけで次の生成の要望が変わる。次の地図にも使いたい時は鍵をかける。
3. **`OptionsState` の外にある地図の値（`applyCalibration`・`nobilityCharacterGenerationBias`）の置き場と、古い地図での埋め方。**
   - 置き場: (a) 世界の設定（`worldSettings`）に新しいキーとして足す。(b) `world.options` に足す。
   - キーの名前: 今の `persist` の名前（`fmg-economy-calibration`・`fmg-ui-preferences`）とぶつからない新しい名前（例: `fmg-economy-apply-calibration`・`fmg-nobility-character-bias`）にする。新しいキーにブラウザの値が無い時は、今の `persist` の JSON から一度だけ読む。
   - 古い地図: 世界の設定の決まり（§2.3 の 9.）では、`worldSettings` のある地図はこの2つをコードの既定値（`applyCalibration` は `true`、偏りは `none`）で進む。(i) 決まりのまま既定値にする。(ii) この2つは「前はいつもブラウザの値で進んでいた」ので、`worldSettings` があってもキーが無ければブラウザの値で一度だけ埋める（ブラウザから移したキーの一覧を `worldSettings.ts` に置く）。
   - **推奨: 置き場は (a)、古い地図は (ii)。** どちらも拡張の設定で、計画書の「拡張の設定も世界の設定と同じ扱い」に合う。(i) では、較正を切っていたブラウザで古い地図の結果が変わる。(ii) は O1 の埋め方（[options-sections.md](options-sections.md) §7 2. の (a)）と同じで、新しい振る舞いを新しい地図だけに入れるための今の決まり（`NEW_WORLD_SETTING_DEFAULTS`）とは別の一覧なので、ぶつからない。
4. **設定の取り込み（E）の置き場**（[load-migration.md](load-migration.md) §6 の 5. で第2段に回した物）。
   - (a) 本体の取り込みを1つの関数にし、§3.3 の順の 2. として、ブラウザと Node の同じ位置から呼ぶ。拡張の物（`materializeLiveAllowedRaceKeys()`）は拡張の読み込みの受け手に残す。
   - (b) 拡張も含めて登録口を作り、1か所で回す。
   - **推奨: (a)。** 拡張の取り込みは今1つだけで、登録口を作るほどではない。2つ目が出た時に (b) にする。
5. **境界の検査の作り方。**
   - (a) 一覧（§3.4）に、キーごとの既定値と直し方の関数を手で書く。
   - (b) upstream と同じく zod を入れ、スキーマで書く。
   - **推奨: (a)。** 今の依存に zod は無い。直し方の関数は `normalizeInitialSettlementPattern()` などが既にあり、それを一覧から呼べば足りる。
6. **ブラウザの保存の形。**
   - (a) 名前の無い鍵の形を鍵の入れ物として残し、好みだけを `fmg-app`（JSON 1つ）へ移す。
   - (b) upstream と同じく、鍵を `fmg-locks`、好みを `fmg-app` の JSON にまとめ、古い名前の無い鍵から一度だけ取り込む。取り込みは鍵も好みも全部引き継ぐ（upstream は鍵を捨てるが、本プロジェクトでは鍵を失うと次の地図が変わるため）。
   - ほかのブラウザの保存（§2.1）: `fmg-ui-preferences`（偏りを世界の設定へ移した後の残り）・`fmg-fast-advance`・`trade-animation` は好みなので `fmg-app` にまとめる。`fmg-extensions`（入れた拡張の一覧）は、欄の値ではなくアプリが自分について記録する物なので、別のキーのまま残す（upstream の「App flags」と同じ扱い）。
   - **推奨: (b)。** 鍵と好みを形で見分けられるようになり（§2.3 の 4.）、世界の設定のブラウザの値とも名前がぶつからない。K6 で行い、それまでは K1 の関数の中で今の形を読む。
7. **スタイルの4つ（`stylePreset`・`shapeRendering`・`rescaleLabels`・`hideLabels`）の区分。**
   - (a) `stylePreset` は地図のスタイルが何から来たかなので `PresentationData` に置き（`presentation.stylePreset`。古い地図は E で埋め、版は 2 のまま。§4 の最後）、ほかの3つはアプリにする（upstream は `shapeRendering` を描画の性能の好み、ラベルを全部見せるかを好みにしている）。`.map` の読み込みはアプリの3つを変えない。
   - (b) 4つともアプリにする。
   - **推奨: (a)。** `stylePreset` は保存した地図の見た目の名前で、別のブラウザで開くと違う名前が出るのは地図の値の扱いに合わない。
8. **拡張の公開口（`hostCore` の `optionsStore`、`hostUi` の `useOptionsState`）。**
   - (a) 組み込みの拡張は K5c で区分の関数へ移し、公開口は読み取り専用の互換の写しとして残す。消す時期は動的な拡張（ZIP）の公開口の版を上げる時に決める。
   - (b) K7 で消す。
   - **推奨: (a)。** 動的な拡張は本体と別に配られ、公開口を急に消すと読み込めなくなる（[extension-system-guide.md](../extension-system-guide.md)）。
9. **要望を持たず鍵も無い地図の値（§3.1 の 13）を、同じページの中で次の地図に引き継ぐか。**
   - (a) 引き継がない。鍵か既定値にする（O5 の `winds` などと同じ）。今の地図で `simManpower` を切っても、次の地図はまた入りで始まる。
   - (b) 引き継ぐ。今の地図の値を次の地図に使う。
   - (c) 13 に鍵のボタンを足し、(a) にする。
   - **推奨: (c)。** (b) は upstream の「読んだ地図の値を次の地図に引き継がない」に反し、読んだ地図によって次の地図が変わる。(a) だけでは、今は同じページの中で残っている選択が消えて不便になる。鍵があれば、次の地図にも使いたい値を利用者が選べる。

## 7. K1 の結果（2026-12-06）

- **一覧**: [settingsCatalog.ts](../../src/state/settingsCatalog.ts) に、`OptionsState` の 141（`OPTION_SETTINGS`）、`WorldOptions` にだけある設定（`WORLD_OPTION_SETTINGS`。`winds`・気温の3つ・`axialTilt`・`military`・`burgs`・`pinNotes`・`showBurgPreview`）、拡張の入れ物にある2つ（`EXTENSION_STORE_SETTINGS`）を置いた。キーごとに区分（`map`・`generation`・`app`・`presentation`）、要望も持つか（`request`）、地図へ入れる段（`mapFrom`、K3 か K4）、鍵のボタンがあるか（`lockable`）、起動時に戻すか（`restoreOnStart`）、生成の要望の書き出しに入るか（`exported`）を書いた。区分の数は地図 70（うち `mapFrom` のある物 25）・生成 46・アプリ 24・見た目 1。世界の設定は全部地図の値として扱う（一覧には並べず、注記だけ）。
- **一覧から作る物**: 起動時に戻す一覧（`applyStoredOptions()` の `persistedOptionKeys` → `RESTORED_OPTION_KEYS`、66）と、生成の要望の書き出しの一覧（`GENERATION_OPTION_KEYS` → `EXPORTED_OPTION_KEYS`、97。並びも前と同じ）。前の手書きの一覧と、中身と並びが同じことを確かめてから置き換えた。`REQUESTED_MAP_OPTION_KEYS`（O1 の9つ）は一覧から作らず、9つが全部「要望も持つ地図の値」であることをテストで確かめる形にした（生成で地図に書く関数が別々にあり、一覧から作っても書く所は1つにならないため）。
- **ブラウザの値の読み書き**: [optionLocks.ts](../../src/utils/optionLocks.ts) に `readStoredOption()`・`writeStoredOption()`・`removeStoredOption()` を置き、設定の名前で `localStorage` を読み書きしていた所（`domUtils.ts` の `stored()`・`store()`、`optionsStore.ts` の初期値、`main.ts` の生成の初めの読み取り、World Configurator の風、Military Options、Burg Groups Editor、Units Editor の既定に戻す、生成の要望の読み込み、町の一覧の書き出しの高さの単位、`controllers/options.ts` の画面の広さ・色・緯度・高さの指数）をこの3つに替えた。起動時に `localStorage` を全部見て回る所は、一覧の `restoreOnStart` の値を読む形にし、スタイルのプリセット（`style` で始まる名前）を見る所だけ `localStorage` を見て回る形で残した。
- **替えなかった物**: すでに `simulationSettings` を通している所（人物の `allowedRaceKeys`、世界の設定、zustand の `persist`）、設定でないアプリの記録（`latitudeCoordinateVersion`・`version` など）、スタイルと層のプリセットの入れ物。
- **設計から変えた所**: 既定値と直し方（§3.4）は、検査を入れる K2 で一覧に足す。K1 では使う所が無く、`optionsStore` の初期値と二重になるため。
- **分かったこと**（直していない。K1 は振る舞いを変えない段のため）:
  1. **鍵がかかるのに、ページを開き直すと戻らない設定が 13 ある。** `climateVariabilityStart`・`climateVariabilityMode`・`climateVariabilityPeriodYears`・`climateVariabilityDepthC`・`climateVariabilityVolcanicPerCentury`・`portCoastPlacement`・`harbourQuayScope`・`romanceDiversity*` の4つ・`ruralEcosystemDetail`・`winterLivestockSlaughter`。欄を変えると鍵がかかり値も保存されるが、起動時に戻す一覧に入っていないので、開き直すと鍵のしるしは付いたまま既定値になる（ブラウザで `portCoastPlacement` に `drawn` を保存して確かめた）。一覧の `restoreOnStart` を足せば直る。
  2. **`localStorage` に `style` で始まる名前の値があると、起動が止まる。** 起動時にスタイルのプリセットの欄（`#stylePreset`）へ足そうとするが、欄がまだ無く `null` を読む（変更の前のコードでも同じ）。
- **確かめたこと**:
  - ブラウザ（Playwright。変更の前のコードと後のコードで別々に Vite を立て、同じ鍵と好み 19 個を `localStorage` に入れて種 4242 で起動し、地図を生成した）: 起動の直後と生成の後の両方で、`OptionsState` の 141 の値と `localStorage` が前後で全部一致した。ページのエラーは無かった。
  - vitest: `settingsCatalog.test.ts`（足した4件）、`controllers/options.test.ts`、`io/exportGenerationOptions.test.ts`、`simulation/mapOptions.test.ts`、`simulation/goldenParity.node.test.ts` が通った。
  - lint: `npm run lint` で報告なし。

## 8. K2 の結果（2026-12-06）

- **読み込みの順**: [worldArchive.ts](../../src/runtime/worldArchive.ts) に、版の区画と拡張の移行までを行う `decodeWorldArchive()` を置いた。`decodeAndValidateWorldArchive()` は、その後に形の検査（`worldMigrationPipeline.validate`）を続けるだけの関数になった（ホストに読み込まない道具とテストが使う。呼ぶ所は変えていない）。地図をホストに読み込む時は、新しい [loadedSettings.ts](../../src/simulation/loadedSettings.ts) の `decodeLoadedWorldArchive()` が §3.3 の 1.〜4. を順に行う。ブラウザの `.fmg`（`load.ts` の `loadChunkedWorldArchive()`）と Node（`host.ts` の `loadArchive`）は、どちらも最初にこの関数を呼ぶ。
- **設定の取り込み（E）**: `materializeLoadedSettings()` に `materializeWorldSettings()` と `materializeMapOptions()` をまとめた。ブラウザでは前は、時間の線の後（`applyLoadTimeline()` の中）と海流の気候の読み込みの後に埋めていた。どちらも埋める値を読まないので、形の検査の前へ移しても結果は変わらない。人物の `materializeLiveAllowedRaceKeys()` は §6 の 4. のとおり拡張の受け手に残した。
- **設定の検査**: 一覧（[settingsCatalog.ts](../../src/state/settingsCatalog.ts)）に、検査の仕方（`check`）と置き場（`place`）を足した。検査するのは次の3つである。
  - 今 `.fmg` に入っている地図の値の 37（`world.options` の 33 と、`world` の尺度4つ）。
  - `WorldOptions` にだけある7つ（`winds`・気温の3つ・`axialTilt`・`pinNotes`・`showBurgPreview`）。
  - 世界の設定の値。文字列でない値を消し、コードの既定値にする。

  仕方は、真偽・数（有限。必要なら 0 以上か正）・文字列・選択肢・数の並び・今ある直しの関数（`normalizeInitialSettlementPattern()` など7つ）を呼ぶ物、の6種類である。既定値は `optionsStore` の初期値（`getInitialState()`）から取り、`optionsStore` に無い7つだけ一覧に書いた。数を文字で保存した値（`"1450"`）は数に直す。`checkLoadedSettings()` が直した物を返し、`prepareLoadedSettings()` が開発時の警告に出す。
- **検査しなかった物**:
  - `mapFrom` の 25。K3・K4 で地図へ入れる時に足す。
  - `world.options` で入れ子になっている要望の値（`climateVariability*` の5つと、`oceanCurrentClimateMode`・`oceanCurrentClimateStrength`）。地図では `climateVariability`・`oceanCurrentClimate` の中にあり、名前が違う。
  - 拡張の保存データの `allowedRaceKeys`。
  - 形の決まっている `military`・`burgs`。`military` は版の区画で直している。
- **`.map`**: `.map` の読み込みも、組み立てた文書に `prepareLoadedSettings()` を形の検査の前で呼ぶ形にし、組み立ての途中の `materializeMapOptions()` を外した。組み立ての途中で埋める値を読む所は `mapOption()` で要望を読むので、同じ値になる。
- **設計から変えた所**: codec の `decode()` の中の形の検査（`assertValidWorldDocument()`）は残した。E が `world.options` と `simulation` を読むので、壊れた文書は先に拒む。4. の形の検査は、前と同じくもう一度行う。
- **Node の `--settings`**: `createNodeSimulationHost()` が `seedOptionsFromSettings()` で、`--settings` のうち `OptionsState` の名前の値を `optionsStore` に入れる。値は既定値の型（真偽・数・文字列・JSON）で読み、読めない値はエラーにする。`--settings` は今のまま「地図に無いキーのための値」で、地図の値は変えない。`OptionsState` から直接読む時間進行の値（`simManpower` など、K3 で地図へ入れる物）も、K3 までは `--settings` で変えられる。
- **確かめたこと**:
  - `npm run test:sim-golden -- --env all`: ブラウザと Node の golden が変わらない（golden の Node は `--settings` を使わない）。
  - vitest: `loadedSettings.test.ts`（`sim-golden.fmg` と `master-character-opening.fmg` は検査で何も直されない。壊れた値は既定値になり、無い値と一覧に無いキーは残る）、`loadedSettings.node.test.ts`（`--settings` に `culturesSet` を入れて `sim-golden.fmg` を読むと、その値で埋まる）、`goldenParity.node.test.ts`・`goldenParity.jsdom.test.ts`・`nodeSmoke.test.ts`・`mapOptions.test.ts`・`worldSettings.test.ts`・`runtime/worldRuntime.test.ts`・`runtime/extensionStateSliceRegistry.test.ts`・`src/state/` が通った。
  - lint: `npm run lint` で報告なし。
  - 確かめていない物: ブラウザで `.map` を読む操作（自動の試験が無い）。

## 9. K3 の結果（2026-12-06）

- **地図へ入れた値**: `WorldOptions` に 16 の値を足した。要望も持つ3つ（`warFrequency`・`threatCalculation`・`dangerEnabled`）は O1 の一覧（`REQUESTED_MAP_OPTION_KEYS`）に足し、生成で要望から書く。要望を持たない 13（`STORED_MAP_OPTION_KEYS`。単位の2つと時間進行の 11）は、生成の初め（`writeStoredWorldRequests()`）に `writeStoredMapOptions()` が鍵の値か既定値を書く。生成の確かめの窓で変えた `heightExponent` は地図に書くので、段をやり直しても残る。
- **古い地図**: K2 の取り込み（E）の `materializeMapOptions()` が埋める。要望も持つ3つは要望から、要望を持たない 13 は鍵の値か既定値から埋める（Node では `--settings` の値が鍵に当たる）。生成と同じ決まりにしたのは、K3 で欄が `OptionsState` を書かなくなり、`OptionsState` の値が鍵とずれるため。
- **読み手**: `mapOption()` を `mapSetting()` に改名して 16 の値に広げ、時間進行・生成・描画・エディタ・組み込みの拡張の読み手（約 90 ファイル）を替えた。拡張の公開口（`hostCore`）は `mapOption` の名前も残した（§6 の 8.）。React の欄は `useMapSetting()`（`hostUi` にも出した）で読む。
- **欄**: 生きたまま変える欄は地図の値を見せ、地図に書く。
  - 要望も持つ値（戦争の頻度・危険の有無）は O3 と同じく、地図と要望の両方に書き、鍵もかける（`setRequestedMapSetting()`）。
  - 要望を持たない値は地図に書き、鍵がかかっていれば鍵の値も書く（`setStoredMapSetting()`）。人口の2つ・技術の2つは今までどおり欄を変えると鍵もかかる。
  - §6 の 9. の (c) のとおり、時間進行の7つ（`simDemographics`・`simManpower`・`simMilitaryRecovery`・`ruralUrbanMigration`・`femaleLevyEnabled`・`recruitQualityEnabled`・`militaryHierarchy`）に鍵のボタンを足した。鍵のボタン（`LockIconButton`）は、地図の値を見せる欄では `value` で地図の値を鍵に書く。
  - Units Editor の距離の単位と高さの指数、生成の確かめの窓の高さの指数は地図に書く。単位の鍵のボタンは K4 で足す。
- **`.map`**: 読み込みは設定の行の距離の単位と高さの指数を地図に書き、保存と JSON の書き出しは地図の値を書く。登録した陸の道のある地図は、前は読み込みでブラウザの距離の単位を変えていたが、地図の値を登録の単位に合わせる形にした（`loadedWorld.ts`）。
- **世界の設定に移した2つ**: 経済の較正（`fmg-economy-apply-calibration`、値は `on`・`off`、新しい地図での既定値は `on`）と、貴族の人物の偏り（`fmg-nobility-character-bias`、既定値は `none`）。`economyCalibrationStore`（zustand の `persist`）を世界の設定を読み書きする関数に替え、`uiPreferencesStore` から偏りを外した。ブラウザに新しいキーが無い時は、前の `persist` の JSON から一度だけ読む。
- **設計から変えた所**: §6 の 3. の (ii)（`worldSettings` があってもキーが無ければホストの値で埋める）だけでは、K3 の後に既定値で作った地図（キーが無い）を、較正を切ったブラウザで開くと `off` で埋まってしまう。このため、新しい地図と埋めた古い地図には、既定値でもこの2つのキーを必ず書く。キーが無いのは K3 の前の地図だけになる。
- **人物の基準の作り直し**: Worker へ送る `options` から 16 の値を、`preferences` から偏りを外した（Worker は文書の地図の値を読む）。`master-character-opening.json` の16の値と偏りは全部既定値で、`masterReference.node.test.ts` は記録を作り直さずに前と同じ結果で通った（試験は入力のハッシュを比べないので、記録に作り直す物が無かった）。
- **golden**: 固定データとの比べで、違いは `world.options` に足した 16 の値（全部既定値）と、`simulation.worldSettings` に足した2つ（`on`・`none`）だけだった。これを確かめてから `npm run test:sim-golden -- --env all --update` で更新した。365 日はブラウザと Node で一致する。
- **確かめたこと**:
  - Node: K3 の後に保存した地図を、`--settings` で鍵の値を変えたホスト（`simManpower` 切・`heightExponent` 2.1・`warFrequency` 3・較正 `off` など10個）と既定のホストで 40 日進め、ハッシュが全部一致した。K3 の前の地図（固定データ）は、ホストの値で埋まって結果が変わる。
  - ブラウザ（Playwright）: 鍵（`simManpower` 切・`heightExponent` 2）と前の較正の JSON（`applyCalibration` 切）を入れて地図を生成すると、地図に `simManpower` 切・`heightExponent` 2・較正 `off` が書かれ、新しいキーも保存された。ページのエラーは無かった。
  - vitest: `mapOptions.test.ts`・`settingsCatalog.test.ts`・`worldSettings.test.ts`（前のブラウザの値の取り込みと埋め方）・`loadedSettings.node.test.ts`（K3 の後の地図はホストの値で変わらない）を足し・直した。`npx vitest run --changed` で 4810 件が通り、失敗の6件（`lichRealms.test.ts` の4件、`foodClimateCalibration.test.ts`、`RosterPresetPanel.test.tsx`）は変更の前のコードでも同じに失敗する。
  - lint: `npm run lint` で報告なし。
  - 確かめていない物: Options の欄と鍵のボタンの画面での操作、`.map` の読み込みと保存。

## 10. K4 の結果（2026-12-06）

- **地図へ入れた値**: `WorldOptions` に 9 の値を足した。要望も持つ3つ（`enclosureCalculationMode`・`emblemShape`・`prec`）は `REQUESTED_MAP_OPTION_KEYS` に足し、生成で要望から書く。要望を持たない6つ（単位の4つ `heightUnit`・`areaUnit`・`weightUnit`・`temperatureScale` と、お金の2つ `goldToSilverRate`・`silverToCopperRate`）は `STORED_MAP_OPTION_KEYS` に足し、生成の初めに鍵の値か既定値を書く。これで設定の一覧（`settingsCatalog.ts`）の `mapFrom` は無くなったので、項目ごと外した。
- **古い地図**: K3 と同じく、K2 の取り込み（E）の `materializeMapOptions()` が、要望も持つ3つは要望から、ほかの6つは鍵の値か既定値から埋める。
- **検査**: 9 の値に検査の仕方を足した（降水は 0 以上の数、囲みの計算方法と温度の単位は選択肢、紋章の形と単位の名前は文字列、お金の2つは 2 以上の数）。単位の6つの既定値は一覧に書いた。`optionsStore` の単位の初期値は起動時にブラウザの値を読むので、直しの元にするとブラウザによって直し方が変わるため（K3 の `distanceUnit`・`heightExponent` もこの形に直した）。一覧が `optionsStore.ts` から読み込まれるので、単位の既定値（`DEFAULT_UNIT_OPTIONS`）は新しい `unitDefaults.ts` へ移し、`optionsStore.ts` からも今までどおり出す。地図の値で検査の無い物は、§8 で検査しなかった8つ（入れ子の気候の7つと `allowedRaceKeys`）だけになった（`settingsCatalog.test.ts` で確かめる）。
- **読み手**: 高さの単位（経路の案内・標高の断面・塚の言い伝え・町の一覧の書き出し・高さの地図の編集・セルの情報・高さの表示）、面積の単位（`getAreaUnit()`）、温度の単位（気温の層）、お金の2つ（`formatPrice()`）、囲みの計算方法（`applyOceanCurrentEnclosure()`）、紋章の形（文化の生成・紋章の生成・Cultures Editor）、降水（`generatePrecipitation()`）を `mapSetting()`・`useMapSetting()` に替えた。町の一覧の書き出しは前は `localStorage` の `heightUnit` を直接読んでいた。
- **欄**:
  - Units Editor の単位の欄と単位の組（`applyUnitSystemPreset()`）は地図に書く（`setStoredMapSetting()`）。§6 の 9. の (c) のとおり、単位の6つ（`distanceUnit`・`heightUnit`・`areaUnit`・`weightUnit`・`heightExponent`・`temperatureScale`）に鍵のボタンを足した。既定に戻す（`restoreDefaultUnits()`）は地図の6つを既定値にし、6つの鍵を外す（鍵のボタンにも知らせる `unlock()` に替えた）。
  - お金の2つの欄は地図に書き、今までどおり鍵もかける。
  - 囲みの計算方法（Options → Generation）、紋章の形（Options → UI）、降水（World Configurator）は今の地図を変える欄なので、地図の値を見せ、K3 の要望も持つ値と同じく地図と要望の両方に書く（`setRequestedMapSetting()`。降水と囲みは鍵もかける。紋章の形は今までどおり鍵はかけない）。
- **`.map`**: 読み込みは設定の行の面積・高さ・温度の単位と降水（18 番目）を地図に書く。降水は前は読み込みで使っていなかった。保存と JSON の書き出しは地図の値を書く。
- **設計から変えた所**: `showLoadedMapOptions()` は消さず、`.map` の読み込みで見た目の4つ（`hideLabels`・`stylePreset`・`rescaleLabels`・`shapeRendering`）を見せる所にだけ残した。今消すと、`.map` を読んだ後のスタイルのプリセットの欄が地図と合わなくなる。§6 の 7. のとおりに見た目の4つを移す K5c で消す。
- **人物の基準の作り直し**: Worker へ送る `options` から 9 の値を外した。`masterReference.node.test.ts` は記録を作り直さずに通った。
- **golden**: K4 の前と後のコードで固定データを Node のホストに読み込み、0日目と 30日目の `world.options` を比べると、違いは足した 9 の値（全部既定値）だけだった。これを確かめてから `npm run test:sim-golden -- --env all --update` で更新した。変わったのは `world.options` の区画だけで、ブラウザと Node の 365 日は一致する（0日目と 30日目の経済の区画のブラウザと Node の違いは前の golden から同じ）。
- **確かめたこと**:
  - ブラウザ（Playwright。鍵として `heightUnit` `ft`・`temperatureScale` `°F`・`goldToSilverRate` 20・`emblemShape` `heater`・`prec` 150 を入れた）:
    - K4 の前の `.fmg`（`sim-golden.fmg`）を読むと、地図は鍵の値と要望で埋まり、Units Editor はその値を見せ、`localStorage` は読み込みの前後で同じだった。
    - Units Editor で高さの単位を `f` にすると、地図と鍵が `f` になった。この地図を保存し、鍵を `m`・30 に変えてから読むと、地図の値（`f`・20）で開き、`localStorage` は変わらなかった。
    - `demo.map` を読むと、設定の行の単位・高さの指数・降水（427）が地図に入り、`localStorage` は変わらなかった。`.map` の保存の設定の行は地図の値を書いた。
    - ページのエラーは無かった。
  - vitest: `settingsCatalog.test.ts`・`mapOptions.test.ts`（K4 の値の埋めと、単位の鍵の値）を直した。`npx vitest run --changed` で、失敗は K3 の時と同じ6件（変更の前のコードでも失敗する）と、golden の2件（更新の前）と `reloadReproducibility.node.test.ts` の1件だけだった。golden は更新の後に `goldenParity.node.test.ts`・`goldenParity.jsdom.test.ts` が通り、`reloadReproducibility.node.test.ts` は単独で実行すると通った（並べて実行した時の時間切れ）。`masterReference.node.test.ts`・`loadedSettings.test.ts`・`loadedSettings.node.test.ts`・`controllers/options.test.ts`・`io/exportGenerationOptions.test.ts` も通った。
  - lint: `npm run lint` で報告なし。
  - 確かめていない物: Options の欄（囲みの計算方法・紋章の形・お金）と World Configurator の降水の画面での操作。

## 11. K5a の結果（2026-12-06）

- **入れ物**: 次の地図の要望（`generationRequestStore`、型 `GenerationRequest`、[generationRequestStore.ts](../../src/state/generationRequestStore.ts)）と、このブラウザの好み（`appPreferencesStore`、型 `AppPreferences`、[appPreferencesStore.ts](../../src/state/appPreferencesStore.ts)）を作った。値の持ち主はこの2つで、書く関数は `setRequest()`・`setRequests()` と `setPreference()`・`setPreferences()`。どちらも今までの `setOption` と同じく、鍵のかかった値はブラウザの値も書き換える（`keepStoredOptionValue()`）。
- **区分の分け方**: 設定の一覧（[settingsCatalog.ts](../../src/state/settingsCatalog.ts)）から作る。要望は区分 `generation` の 46 と、要望も持つ地図の値の要望の写し 51 の 97（`GENERATION_REQUEST_KEYS`。生成の要望の書き出しの 97 と同じ集まり）、好みは区分 `app` の 24（`APP_PREFERENCE_KEYS`）。
- **`optionsStore`**: 2つの入れ物を写した互換の写しにした。型（`OptionsState`）と読み方は変えていない。書き込みは値の持ち主へ振り分ける。
  - `setOption`・`setOptions` は鍵の値を書き換える形で、外からの `setState`（Worker への値の受け渡し、Node の `--settings`、テスト）は値だけを書く形で振り分ける。今までと同じ違いである。
  - 1回の書き込みは、写しには1回の変化として出す。持ち主の入れ物を直接書いた時も、写しにすぐ出る。
  - 初期値は新しい [optionDefaults.ts](../../src/state/optionDefaults.ts) の `initialOptionValues()` にまとめ、3つの入れ物がそれぞれ自分の分を取る。
- **設計から変えた所**:
  - **`optionsStore` に残した値が 20 ある**（`RESIDUAL_OPTION_KEYS`）。要望を持たない地図の値の 19（`STORED_MAP_OPTION_KEYS`）と `stylePreset` である。前者は地図ができる前に `mapSetting()` が代わりに読む値で、要望でも好みでもない。K7 で `OptionsState` を外す時に、代わりに読む値を鍵の値か既定値（`storedMapOptionValue()`）に替えて消す。`stylePreset` は K5c で `PresentationData` へ移す。
  - **`uiPreferencesStore` は好みの入れ物にまとめなかった**（§3.1 では含める）。ブラウザでの保存の名前（`fmg-ui-preferences`）を変えずにまとめる方法が無いので、保存の形を変える K6 でまとめる。
- **確かめたこと**:
  - 型検査（`tsc`）で報告なし。
  - vitest: `settingsCatalog.test.ts`（Options の値は3つの入れ物のどれか1つにだけ属する、要望は書き出しの集まりと同じ、残る 20）と、新しい `optionsStore.test.ts`（書き込みの振り分け、1回の変化、鍵の値は `setOption` でだけ書き換わる、持ち主を直接書いた時の写し）を足した。`npx vitest run --changed` で、失敗は K3 の時と同じ6件（変更の前のコードでも失敗する）だけだった。
  - golden: `npm run test:sim-golden -- --env all` で、ブラウザと Node が golden と一致した。
  - ブラウザ（Playwright。変更の前のコードと後のコードで別々に Vite を立て、同じ鍵と好み 13 個を `localStorage` に入れて種 4242 で起動した）: 起動の直後、地図の生成の後、Options の欄を7つ変えた後（Generation の `economyStartMode`・`climateVariabilityStart`・`oceanCurrentRenderMode`・`culturesSet`、UI の `onloadBehavior`・`shapeRendering`・`populationRenderingMode`）の3回とも、`OptionsState` の 141 の値と `localStorage` が前後で全部一致した。後のコードでは、写しの値と2つの入れ物の値も全部一致した。ページのエラーは無かった。
  - lint: `npm run lint` で報告なし。

## 12. K5b の結果（2026-12-06）

- **生成器は鍵を読まない**: 設定の模型が「固定する値か `null`」を渡す形にした。`fixedGenerationValues()`（[generationRequestStore.ts](../../src/state/generationRequestStore.ts)、型 `FixedGenerationValues`）が、鍵のかかった値だけを要望から取り、ほかは `null` にする。地図の大きさ・緯度・経度・距離の尺（`mapSize`・`latitude`・`longitude`・`distanceScale`）は「同じ地図をもう一度」（redraw）の時は固定しない。生成の段の文脈（`createGenerationRunContext()`、[generationSteps.ts](../../src/generators/generationSteps.ts)）はこれを `fixed()` として持つ。
  - **3か所の扱い**（§2.3 の 11.）: `defineMapSize()`（[mapCoordinates.ts](../../src/generators/mapCoordinates.ts)）は固定された値を受け取り、`null` の値だけを今までと同じ乱数の順で決める。地図の名前は生成の段が「固定された名前、無ければ `Names.getMapName()`」で決め、`getMapName()` は名前を返すだけにした。火山（`HeightmapGenerator.generate()`）は `precreatedVolcanism`（`volcanismChance` に鍵がある時だけ真）を引数で受け取る。
  - **決めた値は地図にだけ入る**: `defineMapSize()` は決めた範囲（型 `MapExtent`）を返し、`calculateMapCoordinates()` がそれで地図の座標（`mapCoordinates`）を作る。要望（`generationRequestStore`）へは書き戻さない。距離の尺は今までどおり世界（`worldContext.distanceScale`）に入る。今の地図の範囲は `currentMapExtent()` で読む（この画面で計算した範囲。読み込んだ地図は座標から戻した範囲。地図が無い時は要望）。
- **読み手を移した所**: 生成の段と生成器（`threats-generator`・`cellRanking`・`depressionLakes`・`lakes`・`burgs-generator`・`states-generator`・`heightmap-generator`・`cultures-generator`・`river-generator`・`provinces-generator`・`religions-generator`・`grid-generator`）、`main.ts` の生成の入口、Tools の作り直し（国の数・大きさのばらつき・初期の集落の型）、Options の生成の道の関数（`randomizeOptions()` とその下の関数、`changeCultureSet()`、`changeCellsDensity()`、`generateEra()`、`applyGraphSize()`・`applyMapScope()`）、生成の要望の書き出しと読み込み（[exportGenerationOptions.ts](../../src/io/exportGenerationOptions.ts)）は、要望を `generationRequestStore` から読み書きする。`main.ts` と Tools に残る `useOptionsState` はアプリの好みの読み手で、K5c で移す。
- **設計から変えた所**（決めた値を要望へ書き戻さなくなった為）:
  - **World Configurator は地図の範囲を見せる**。今までは要望を見せ、開いた時に要望から座標を計算し直していた。欄の値はダイアログの入力の入れ物に持ち、開く時に `currentMapExtent()` から取る。範囲を渡さない座標の計算し直し（`fmg:world-recalculate` の `coords` だけの時）はやめた。
  - **Submap の大きさの基準は地図の範囲**（`currentMapExtent().mapSize`）にした。
  - **生成の要望の書き出しは、地図がある時は大きさ・緯度・経度・距離の尺・地図の名前を地図の値に替える**。今までは書き戻された要望が地図の値と同じだったので、書き出しで同じ地図を作り直せた。それを保つ。
  - Options の「地図の名前を作り直す」釦は、今までどおり要望と地図の両方を書く。O3 の欄が要望も書く件（§6 の 2.）として K5c で直す。
- **確かめたこと**:
  - 型検査（`tsc`）で報告なし。
  - vitest: `npx vitest run --changed` で、失敗は変更の前のコードでも失敗する物（`lichRealms`・`foodClimateCalibration`・`RosterPresetPanel`、`shipVoyages` の処理されない誤り）と、直した `earthRegionHeightmap.test.ts` の1件だけだった。後者は鍵を入れて火山を出していたのを、`precreatedVolcanism` を渡す形に直した。
  - golden: `npm run test:sim-golden -- --env all` で、ブラウザと Node が golden と一致した。
  - ブラウザ（Playwright。変更の前のコードと後のコードで別々に Vite を立て、種 4242 で生成し、続けて同じページで種 777 で生成した）: 鍵なし、鍵あり（`template`・`mapSize`・`latitude`・`longitude`・`distanceScale`・`mapName`・`volcanismChance`）、地球の地域の型（`britain`）、地球の地域の型と鍵（`mapSize`・`latitude`・`distanceScale`）の4つで、`grid`（高さ・気温・降水・火山）と `pack`（高さ・バイオーム・文化・国・都市・宗教・州・人口、都市・国・川の一覧）のハッシュ、地図の座標、距離の尺、地図の名前が2回とも前後で一致した。生成の要望の書き出しの大きさ・緯度・経度・距離の尺・名前も前後で一致した。ページのエラーは無かった。
  - lint: `npm run lint` で報告なし。

## 13. K5c の結果（2026-12-06）

- **UI の読み手**: Options の欄（Generation・UI・Simulation・Danger の各タブ）、ダイアログ（World Configurator・Units Editor・高さの地図の選択・人の名前・生成の進み・Military Options・Submap・Transform・図の各ダイアログなど）、描画（人口・高さ・危険・戦死・国・WebGL）、`main.ts`・Tools・保存・JSON の書き出し・デバッグの道具は、要望を `generationRequestStore`、好みを `appPreferencesStore` から読み書きする。React からは新しいフック `useGenerationRequest()`（[generationRequestState.ts](../../src/store/generationRequestState.ts)）と `useAppPreferences()`（[appPreferencesState.ts](../../src/store/appPreferencesState.ts)）で読む。起動時に戻す値（`applyStoredOptions()`）も区分ごとの入れ物へ書く。
  - 本体で `optionsStore`・`useOptionsState` を使うのは、要望を持たない地図の値の代わりを読む `mapSetting()`、起動時に戻す値のうちその 19 を書く所、初期値を読む所（読み込みの検査、Node の `--settings`）、人物の基準の作り直しの Worker に渡す値、テストだけになった。
- **組み込みの拡張**（§6 の 8.）: `RadarChart` は `useAppPreferences()` を読む。公開口に `appPreferencesStore`・`generationRequestStore`（`hostCore`）と `useAppPreferences`・`useGenerationRequest`（`hostUi`）を足し、`optionsStore`・`useOptionsState` は動的な拡張の為の互換の写しとして残した。
- **生きたまま変える欄と要望**（§6 の 2.）: 欄は地図の値を書き、要望は鍵のかかった値だけが追う。`followLockedRequest()`（[simulationSettings.ts](../../src/controllers/simulationSettings.ts)）にまとめた。
  - 鍵（`lock()`、[domUtils.ts](../../src/ui/helpers/domUtils.ts)）に値を渡すと、要望の値でもあればその値を要望にも書く。値を渡さない時に鍵へ書く値は、要望・要望を持たない地図の値・好みのそれぞれの持ち主から読む（今までは互換の写しから読んでいた）。
  - 変えると鍵がかかる欄（地図の名前・年・時代・時代区分・国名の表示・気候の揺らぎ・World Configurator の範囲と海流、`warFrequency`・`dangerEnabled`・`enclosureCalculationMode`・`prec`）は、今までどおり次の地図も同じ値になる。鍵のボタンは欄が見せている地図の値を鍵にする。
  - 鍵をかけない欄（`emblemShape`、`conflictAutonomy`、Units Editor の世界の尺度4つ、地図の名前の作り直し、時代の作り直し）は地図だけを書く。
- **スタイルの4つ**（§6 の 7.）:
  - `stylePreset` は `PresentationData` の `stylePreset` へ移した。プリセットを選ぶ・起動時に当てる・`.map` を読む時に書き、`.fmg` に保存する。`.fmg` を読むと Style タブの選択がその値になる。値の無い古い `.fmg` は読み込みの取り込み（E、`materializeLoadedSettings()`）で今のプリセットを入れ、文字列でない値は検査で `default` に直す。`.map` の保存と JSON の書き出しもここから書く。`.fmg` の版は 2 のまま（§4 の最後）。
  - `shapeRendering`・`rescaleLabels`・`hideLabels` は好み。`.map` を読んでも変わらず、`.map` の SVG の `shape-rendering` は読み込みの後に好みの値で描き直す。`showLoadedMapOptions()` は消した。
- **`pinNotes`** は好みへ移した（`WorldOptions` から外し、切り替えるとブラウザに保存して起動時に戻す）。古い地図の `options.pinNotes` は読まれずに残るだけである。
- **設計から変えた所**:
  - **鍵の無い要望の値は、欄で変えても次の地図に引き継がれなくなった**。`conflictAutonomy`・`populationRate`・`urbanization`・`urbanDensity` には鍵のボタンが無いので、§6 の 2. のとおりにすると、同じページで次に作る地図は要望の値（既定値か、生成の要望の読み込みの値）で始まる。今までは欄で変えた値が次の地図にも使われていた。§6 の 9. と同じく鍵のボタンを足すかは決めていない。
  - `OptionsState` から `stylePreset` を外して `pinNotes` を足したので、値の数は 141 のままで、`optionsStore` が自分で持つ値は 19 になった。一覧（[settingsCatalog.ts](../../src/state/settingsCatalog.ts)）には `PRESENTATION_SETTINGS` を足した。
  - 高さの地図の選択のダイアログが互換の写しから雛形を読もうとしていた所は、もともと値を見つけられず最初の雛形を選んでいたので、その振る舞いのまま読むのをやめた。
- **確かめたこと**:
  - 型検査（`tsc`）で報告なし。
  - vitest: 新しい `simulationSettings.test.ts`（鍵の無い値は地図だけ、鍵をかけた値と鍵のある値は要望も追う、鍵のボタンの値を要望も取る）を足し、一覧の数（`settingsCatalog.test.ts`）と `worldRuntime.test.ts` の期待値に `stylePreset` を足した。`src/state`・`src/simulation/loadedSettings`・`src/runtime`・`src/io`・`src/controllers` を含む範囲で、失敗は変更と関わらない物（City Editor・3D モデル・`foodClimateCalibration`・`RosterPresetPanel`。`caravans.test.ts` は単独で通った）だけだった。
  - golden: `npm run test:sim-golden -- --env all` で、ブラウザと Node が golden と一致した。
  - ブラウザ（Playwright。新しいコードで Vite を立て、種 4242 で生成した後）: 要望の欄（国の数）・好みの欄（海流の表示）・鍵がかかる地図の欄（年）・鍵の無い地図の欄（紋章の形）と鍵のボタン・Units Editor の人口の尺度・メモの固定・スタイルのプリセットを変え、各入れ物・地図・`localStorage` が上の決まりのとおりになり、互換の写しと持ち主の値が全部一致することを確かめた。`.fmg` を保存してプリセットを替えてから読み直すとプリセットが戻り、プリセットの無い古い `.fmg`（`sim-golden.fmg`）では今のプリセットが残り、`.map`（`demo.map`）では好み（`hideLabels`・`shapeRendering`）が変わらずプリセットがファイルの値になった。ページのエラーは無かった。
  - lint: `npm run lint` で報告なし。

## 14. K6 の結果（2026-12-06）

- **保存の形**（§6 の 6. の (b)）: ブラウザの保存を2つのキーにまとめた。
  - `fmg-locks`: 次の地図が使う値（鍵）。設定の名前から文字列の値への JSON。鍵の無い要望の値でいつも保存する物（`racePersonNameSpheres`・`allowedRaceKeys`）、`burg-groups`、古い版の読み替えに使う `regions`・`initialPolityScope` もここに入る。
  - `fmg-app`: このブラウザの好み。`preferences` に区分 `app` の設定の値（`uiSize`・`pinNotes`・鍵のある `settlementRebuildPeople` など）を、`stores` に好みの入れ物の状態（`uiPreferences`・`fastAdvance`・`tradeAnimation`。前の `fmg-ui-preferences`・`fmg-fast-advance`・`trade-animation`）を入れる。
  - どちらに入れるかは設定の一覧（`isAppPreferenceKey()`）で決める。世界の設定のブラウザの値（`fmg-*`）、`fmg-extensions`、アプリの記録（`version`・`debug` など）、スタイルと層のプリセットは今までどおり別のキーである。
  - 読み書きは今までどおり [optionLocks.ts](../../src/state/optionLocks.ts) の `readStoredOption()`・`writeStoredOption()`・`removeStoredOption()`・`locked()`・`unlock()` を通る。好みの入れ物（zustand の `persist`）は `appStoreStorage()` で `fmg-app` の区画を読み書きする。
- **古い形からの取り込み**: `adoptLegacyStoredSettings()` が、設定の保存先（ブラウザの `localStorage`、Node と Worker の記憶の入れ物）に `fmg-locks`・`fmg-app` が無い時に一度だけ、設定の名前のキーと前の3つの入れ物のキーを読み、鍵も好みも全部引き継いで古いキーを消す。読み書きのたびに最初に呼ぶので、起動の順に関わらず働く。
  - `fmg-nobility-character-bias` の前の値の一度だけの取り込み（K3）は、`fmg-app` の `uiPreferences` の区画から読むように直した。
  - 人物の `allowedRaceKeys`（`charactersContext.ts`）は `simulationSettings` を直接読み書きしていたのを、`optionLocks.ts` の関数に替えた。
- **Node の `--settings`**: 今までどおり設定の名前の平らな JSON を受け取り、記憶の入れ物に入れた直後に上の取り込みで `fmg-locks`・`fmg-app` に振り分ける。`seedOptionsFromSettings()` は値を一覧で区分に振り分け、要望・好み・要望を持たない地図の値のそれぞれの入れ物へ書く。
- **人物の基準の作り直し**: Worker へ送る `settings` は前と同じ形（世界の設定と `allowedRaceKeys` を名前で）にし、Worker の記憶の入れ物の取り込みで `fmg-locks` に入る。入力のハッシュは変わらない。
- **golden**: `scripts/simGolden.mts` の `storageEntries()` を `fmg-locks`（`culturesSet` など4つ）と `fmg-app`（`simulationTimelineOnLoad` の `continue`）の形にした。`goldenFixture.ts` は注記だけ直した。
- **設計から変えた所**:
  - **`optionLocks.ts` を `src/utils/` から `src/state/` へ移した**。設定の一覧（`settingsCatalog.ts`）を読むようになり、`utils`（foundation）が `state`（model）を読むと依存の向きの検査（`lint:architecture`）に反するため。
  - **`uiPreferencesStore` は好みの入れ物（`appPreferencesStore`）にまとめなかった**（K5a で K6 に回した物）。保存は `fmg-app` にまとまったが、入れ物を1つにすると、拡張の公開口（`hostUi` の `useUiPreferencesState`）と、人物の基準の作り直しの Worker へ送る `preferences`（入力のハッシュの元）の形が変わるため。K7 で `OptionsState` を外す時に合わせて決める。
  - 取り込んだ古いキーは消す（upstream の「古い名前のキーは2つ目の値の元になる」に合わせた）。古い版のコードで同じブラウザを開くと、鍵と好みは無い状態で始まる。
- **確かめたこと**:
  - ブラウザ（Playwright。変更の前のコード（`git worktree`）と後のコードで別々に Vite を立て、同じ古い形の `localStorage`（鍵 11・好み 4・`fmg-ui-preferences`・`fmg-fast-advance`）を入れて種 4242 で起動し、地図を生成した後と、ページを開き直して生成した後）: 2回とも、`OptionsState` の 141 の値、`uiPreferencesStore` の3つ、早送りの有無とプリセット、鍵と好みの保存された値 15 が前後で全部一致した。後のコードの `localStorage` には `fmg-locks`・`fmg-app` があり、古いキーは無かった。ページのエラーは無かった。
  - golden: `npm run test:sim-golden -- --env all` で、ブラウザと Node が golden と一致した。
  - vitest: 新しい `optionLocks.test.ts`（古い形の取り込み、一度だけであること、一覧による振り分け、記憶の入れ物の取り込み）を足し、`localStorage` を名前で読んでいた `exportGenerationOptions.test.ts`・`controllers/options.test.ts`・`raceRoster.test.ts` を `readStoredOption()` で読む形に直した。`optionsStore.test.ts`・`settingsCatalog.test.ts`・`simulationSettings.test.ts`・`worldSettings.test.ts`・`mapOptions.test.ts`・`loadedSettings.test.ts`・`loadedSettings.node.test.ts`・`nodeSmoke.test.ts`・`masterReference.node.test.ts`・`goldenParity.node.test.ts`・`goldenParity.jsdom.test.ts`・`trade-animation.test.ts` と合わせて 16 ファイル 80 件が通った。
  - E2E: `fast-advance-settings.spec.ts` の保存の読み方を `fmg-app` に直した。この仕様と `options-panel-interactions.spec.ts` の 9 件のうち 4 件（`fmg-app` を読む早送りの設定の試験を含む）が通り、失敗の5件は変更の前のコードでも同じに失敗する（欄が見つからない時間切れ）。
  - lint: `npm run lint` で報告なし。

## 15. K7 の結果（2026-12-06）

- **`OptionsState` を外した**: 平らな入れ物 `optionsStore`（`src/state/optionsStore.ts`）と React の束ね（`src/store/optionsState.ts`）、`setOption`・`setOptions` を消した。
  - 値の型は `SettingValues`（[settingValues.ts](../../src/state/settingValues.ts)）として残した。要望（`GenerationRequest`）・好み（`AppPreferences`）・地図の値の型は、ここから区分のキーを選んで作る。全部の値を持つ入れ物は無い。
  - 生成の要望の書き出しの一覧と関数（`GENERATION_OPTION_KEYS`・`getGenerationOptions()`）は `generationRequestStore.ts` へ移した。既定値は `optionDefaults.ts`・`unitDefaults.ts` から読む。
  - 値だけを書く所（人物の基準の作り直しの Worker、Node の `--settings`、`recordMasterCharacterFixture.mts`）は、新しい `writeSettingValues()`（[settingWrites.ts](../../src/state/settingWrites.ts)）で、要望と好みのそれぞれの入れ物へ書く。Worker へ送る `options` は `requestAndPreferenceValues()` で前と同じ並びの同じ値を作るので、入力のハッシュは変わらない。
- **要望を持たない地図の値の代わり**（K5a で `optionsStore` に残した 19）: 地図に値が無い時（最初の生成の前、値の無いテストの世界）に `mapSetting()` が読む値を、鍵の値か既定値（`storedMapOptionValue()`）に替えた。要望も持つ値は今までどおり要望を読む。起動時に戻す値（`applyStoredOptions()`）は、この 19 については鍵の値を直した値で書き直すだけにした（技術の速さの範囲の直しなど）。一覧の `RESIDUAL_OPTION_KEYS` は `UNREQUESTED_MAP_OPTION_KEYS` に改名した。
  - 単位の初期値はブラウザの値を読まなくなった（読むのは鍵の値として `storedMapOptionValue()`）。読み込みの検査と Node の `--settings` の型の元は `initialOptionValues()` にした。
- **拡張の公開口**（§6 の 8.）: `hostCore` の `optionsStore` と `hostUi` の `useOptionsState` は、新しい [optionsCompat.ts](../../src/extensions/optionsCompat.ts) の読み取り専用の写しにした。要望・好み・今の地図の要望を持たない値を平らに並べ、要望・好みの入れ物と世界の変更のたびに作り直す。書き込み（`setState`）は無視し、開発者向けの警告を一度出す。`setOption` は無い。
- **`showBurgPreview` を消した**: `WorldOptions` の型、新しい地図の初期値、設定の一覧から外した。古い `.map` の移行（`auto-update.ts`）で消す所と、古い `.fmg` に残る値（一覧に無いキーは消さずに残す、§3.4）はそのままにした。
- **§3.5 のテスト**: 新しい [settingsInvariants.node.test.ts](../../src/simulation/settingsInvariants.node.test.ts) に Node で書いた。
  - 往復: `sim-golden.fmg` を読んで保存し、別の地図を読んでから読み直すと、地図の値（`world.options`・尺度4つ・世界の設定・`stylePreset`）が同じ。
  - 地図をまたいで引き継がない: 読んだ地図の値を変えてから別の地図を読むと、その地図だけを読んだ時と同じ。
  - ホストの値は地図をまたいで残る: 2つの地図を読んでも、要望・好み・`fmg-locks`・`fmg-app` が変わらない。
  - どこで開いても同じ: 今のコードで保存した地図を、既定のホストと、鍵・好み・世界の設定の違うホスト（`--settings` に9つ）で 10 日進めると、golden のハッシュが全部一致する。ブラウザと Node の一致は golden（`--env all`）が確かめる。
- **テスト**: `optionsStore`・`useOptionsState` で設定を変えていた 60 あまりのテストを、新しい `setTestSettings()`・`testSettings()`（[src/test-support/settings.ts](../../src/test-support/settings.ts)）に替えた。前の平らな入れ物と同じく、要望と好みは入れ物に書き、要望を持たない地図の値は鍵に書く（`mapSetting()` が世界に値の無い時に読む）。`optionsStore.test.ts` は入れ物ごと消した。
- **文書**: [this-project.md](../this-project.md) の「設定の置き場」を3区分の形に書き直した（区分と置き場、鍵、ブラウザの保存、生成・読み込み・欄の決まり、Node、拡張の公開口、テストの書き方、守ること）。
- **設計から変えた所・決めたこと**:
  - **`uiPreferencesStore` は好みの入れ物（`appPreferencesStore`）にまとめないことにした**（K6 で K7 に回した物）。保存は K6 で `fmg-app` にまとまっており、まとめると拡張の公開口（`useUiPreferencesState`）と人物の基準の作り直しの入力のハッシュの形が変わるが、得る物が無いため。
  - 開発用の道具（`scripts/harbourDiagnostics.mts`・`scripts/lib/simDebugViews.mts`）は距離の単位を `optionsStore` から読んでいたのを、読んだ地図の値（`mapSetting("distanceUnit", world)`）に替えた。前は地図によらずホストの既定値を使っていた。
- **確かめたこと**:
  - 型検査（`tsc`）で報告なし。
  - vitest: `npx vitest run --changed` で、失敗は K3 の時と同じ6件（`lichRealms` の4件、`foodClimateCalibration`、`RosterPresetPanel`。変更の前のコードでも失敗する）だけだった。§3.5 のテストと `loadedSettings.node.test.ts` が通った。
  - golden: `npm run test:sim-golden -- --env all` で、ブラウザと Node が golden と一致した。
  - ブラウザ（Playwright。K6 と同じ古い形の `localStorage` を入れて種 4242 で起動・生成し、開き直して生成した）: 拡張の互換の写しの 141 の値、`uiPreferencesStore`、早送り、保存された鍵と好みが K6 の時と一致した。違いは `simManpower` だけで、写しが地図の値（鍵の `false`）を見せるようになった（K6 では `optionsStore` に残った初期値の `true` を見せていた）。ページのエラーは無かった。
  - lint: `npm run lint` で報告なし。

## 16. レビューの後の直しと残り（2026-12-06）

### 16.1 直した物

1. **Transform tool が地図の座標を要望の範囲で計算し直していた**（K5b で入った後退）。`Resampler.process()`（[resample.ts](../../src/generators/resample.ts)）は要望の `mapSize`・`latitude`・`longitude` で座標を計算していた。K5b で生成が決めた範囲を要望へ書き戻さなくなったので、ランダムに作った地図で Transform を使うと、座標が要望の範囲（既定値か鍵の値）になり、気温と海流もその緯度で計算し直されていた。`process()` が範囲（`extent`）を引数で受け取る形にし、Transform は地図の範囲（`currentMapExtent()`）、Submap は計算した新しい範囲を渡す。Submap が要望へ範囲を書くのは今までどおり残した。
2. **拡張の互換の写し（`optionsCompat.ts`）の地図の値**。要望を持たない 19 だけを地図から読み、要望も持つ値（K3・K4 の `warFrequency`・`threatCalculation`・`dangerEnabled`・`enclosureCalculationMode`・`emblemShape`・`prec` と、O1 の9つ）は要望を見せていた。地図を読んだ後や欄を変えた後に、動的な拡張が本体の時間進行と違う値を見るので、要望も持つ値も `mapSetting()` で読む形にした（地図の無い時は今までどおり要望）。テストの `testSettings()`（[settings.ts](../../src/test-support/settings.ts)）はこの写しを使っていたので、`setTestSettings()` が書いた要望をそのまま返すよう、写しを使わずに組み立てる形にした。
3. **Node のホストの要望と好みが、同じプロセスの前のホストの値を残していた**。`seedOptionsFromSettings()`（[node.ts](../../src/simulation/adapters/node.ts)）は `--settings` にある値だけを書いていたので、`settingsInvariants.node.test.ts` の3つ目のテストの「既定のホスト」が、2つ目のテストの `culturesSet`・`warFrequency` を持ったまま進んでいた。`--settings` に無い値は既定値から始める形にした。

### 16.2 残っている物（決めていない）

- §7 の 1.: 鍵がかかるのに、ページを開き直すと値が既定値に戻る設定が 13 個ある（設定の一覧に `restoreOnStart` が無い）。`climateVariabilityStart`・`climateVariabilityMode`・`climateVariabilityPeriodYears`・`climateVariabilityDepthC`・`climateVariabilityVolcanicPerCentury`・`portCoastPlacement`・`harbourQuayScope`・`romanceDiversityUpbringing`・`romanceDiversityCommitment`・`romanceDiversitySkills`・`romanceDiversityUniqueOffset`・`ruralEcosystemDetail`・`winterLivestockSlaughter`。
- §7 の 2.: `localStorage` に `style` で始まる名前の値があると起動が止まる。
- §13（K5c の結果の節）: 鍵のボタンの無い要望の値（`conflictAutonomy`・`populationRate`・`urbanization`・`urbanDensity`）は、欄で変えても次の地図に引き継がれない。鍵のボタンを足すか。
- 登録した陸の道のある地図は、読み込みのたびに地図の `distanceUnit` を登録の単位に替える（`loadedWorld.ts`、K3）。Units Editor で距離の単位を変えて保存しても、開き直すと戻る。欄で変えられないようにするか、このままにするか。
- Submap が要望へ範囲・距離の尺・人口の尺度を書く（第2段の前から）。§6 の 2. に合わせて要望を書かない形にするか。

