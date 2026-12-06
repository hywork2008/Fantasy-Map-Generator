# 設定の区分と二重の値（U5 第1段の詳しい設計）

## 状態

- 2026-12-06 立案。[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U5 第1段の「`OptionsState` の項目を『地図』『次の生成の要望』『ブラウザの好み』に分ける一覧」を作り（§4）、二重の値を数えて（§5）、1つにする段の案（§6）と決めること（§7）を書いた。同日 §7 の3つを推奨のとおりに決め、**O1 を終えた**（§8）。同日 **O2 を終えた**（§9）。同日 **O3 を終えた**（§10）。同日 **O4 を終えた**（§11）。同日 O5 の2つを推奨のとおりに決め（§12）、**O5 を終えた**。第1段（O1〜O5）は全部終えた。同日レビューで見つかった漏れを直した（§13）。同日2回目のレビューで、火の精霊・グレムリンのスイッチを今の地図に効く欄にした（§14）。同じレビューの残り2つ（古い `.map` の川幅の直しのセルの数、World Configurator の地図への直接の書き込み）も直した（§15）。次は第2段（3区分の型への作り直しと、§4.2 のブラウザにだけある地図の値を地図へ入れる）で、詳しい設計は [options-three-sections.md](options-three-sections.md)。
- 数字は 2026-12-06 の `feature/upstream-docs-202612`（`7ddc0b86c`）で数えた。テストのファイルと、廃止予定の `src/city-generator` を除く。

## 1. 目的と範囲

upstream の設定の規則（[configuration.md](../upstream/architecture/configuration.md)）は次の3つである。

1. 設定は `map`（地図と一緒に保存し、読み込みで差し替える）・`generation`（次の生成の要望。地図に書かない）・`app`（このブラウザの好み。地図に書かない）の3区分で、どれか1か所にだけ置く。
2. 判定は「その要素を意図して作り直す以外に、この値を読む物があるか。あれば `map`」。
3. 要望（`generation`）と結果（`map`）が両方ある時は、別の名前の別の値にする。1つの値を2か所に写して揃えない。

本書は、今の設定をこの3区分に分けた一覧（§4）と、同じ値を2か所に持っている物（二重の値、§5）を記録し、二重の値を1つにする段を決める。3区分の型への作り直し（第2段）は範囲外で、別の設計書にする。

## 2. 今の置き場

| 置き場 | 中身 | 保存先 |
| --- | --- | --- |
| `OptionsState`（[optionsStore.ts](../../src/state/optionsStore.ts)） | 設定の値 141（ほかに `setOption`・`setOptions`）。計画書の「292 項目」は数え違いで、型の項目は 143 | 鍵をかけた（lock）値だけブラウザ（`localStorage`）。`.fmg` には書かない。旧形式の `.map` は一部を設定の行（`data[1]`）に書く |
| `WorldOptions`（[WorldState.ts](../../src/types/WorldState.ts)、`worldContext.options`） | 60。うち 33 は `OptionsState` と同じ名前、ほかに `climateVariability`・`oceanCurrentClimate` が `OptionsState` の7つから作られる | `.fmg`（`world.options`）と `.map` |
| `worldContext` の数値 | `distanceScale`・`populationRate`・`urbanization`・`urbanDensity`（`OptionsState` にも同じ名前がある） | `.fmg`（`world.*`）と `.map` |
| 世界の設定（`worldSettings`、[worldSettings.ts](../../src/simulation/worldSettings.ts)） | 4つ（`caravan-movement` など）。[simulation-core-separation.md](simulation-core-separation.md) §18 | `.fmg` とブラウザ（新しい地図の既定） |
| 人物の保存データ | `simulation.extensions.characters.allowedRaceKeys`（`OptionsState.allowedRaceKeys` と同じ値） | `.fmg` とブラウザ |

値の流れ:

- **生成**: `prepareGenerationStage()`（[main.ts](../../src/main.ts)）が `OptionsState` から `WorldOptions` へ 22 項目を写す。Landscape の段の確かめの後に `generationSteps.ts` が4項目、`main.ts` の気候の段が2項目を写し直す。
- **`.fmg` の読み込み**: `normalizeLoadedWorld()`（[loadedWorld.ts](../../src/simulation/loadedWorld.ts)）が地図の値を `OptionsState` へ写す（`mapName`・`seed`・`year`・`era`・`mapWidth`・`mapHeight`・入植の4項目・`portCoastPlacement`・`harbourQuayScope`、登録した道の単位）。
- **`.map` の読み込み**: `stageLegacyMapData()`（[load.ts](../../src/io/load.ts)）が設定の行と `WorldOptions` から `OptionsState` へ写す（`.fmg` と違う 30 項目ほど）。
- **起動**: `applyStoredOptions()`（[controllers/options.ts](../../src/controllers/options.ts)）がブラウザの値を `OptionsState` に入れ、`winds`・気温の3つ・`axialTilt`・`military`・`gunpowderEraEnabled`・`initialFirearmsUnstocked` はブラウザの値を `worldContext.options` へ直接書く。
- **Node**（`scripts/sim.mts`）: `OptionsState` は既定値か `--settings` の JSON。地図の値は写さない。

## 3. 判定

upstream の判定（§1 の 2.）に、本プロジェクトの時間進行を足す。

| 区分 | 判定 | 例 |
| --- | --- | --- |
| 地図 | 生成の後に、時間進行・編集・再計算・描画のどれかが読む。または地図が何であるかを表す（名前・年） | `culturesSet`、`heightExponent`、`conflictAutonomy` |
| 生成 | 生成器だけが、ユーザーが生成（再生成を含む）を頼んだ時に読む | `statesNumber`、`template` |
| アプリ | このブラウザでの見え方・操作の好み。地図の結果を変えない | `uiSize`、層の描き方の選択 |
| スタイル | 地図の見た目。upstream では `map` の外の `style` に当たり、本プロジェクトでは `PresentationData` の範囲 | `stylePreset`、`hideLabels` |

- 時間進行が読む値は、表示だけに見えても「地図」にする（[upstream-architecture-adoption.md](upstream-architecture-adoption.md) §4.0 の U5）。例: `distanceUnit` は連隊の移動の速さと道の生成が読む。
- 生成の要望で、生成の後に地図の結果を読めば足りる物（`points` と `grid.cellsDesired`、`year` と `simulationContext.currentYear` など）は「生成」にし、生成の後の読み手を結果へ替える。

## 4. 一覧

「時間進行」の列は、Advance Time の中で読む物に ✓ を付けた（`timeEngine.ts`・拡張の月と年の処理から呼ばれる関数）。

### 4.1 地図（地図に保存している）— 45

`OptionsState` と地図の両方にあり、§5 の二重の値になる。

| 設定 | 地図の側 | 時間進行 | 生成の後の読み手（主な物） |
| --- | --- | --- | --- |
| `mapName` | `options.mapName` | | 書き出しの名前、紋章の一覧 |
| `year` | `options.year` | ✓ | 時計の始まり（`initSimulationClock`）、町の建設年、ダンジョン |
| `era` | `options.era`・`eraShort` | ✓ | 時計、凡例 |
| `historicalPeriod` | `options.historicalPeriod` | ✓ | 橋の傾きの上限、上水、軍の時代、CE |
| `gunpowderEraEnabled` | `options.gunpowderEraEnabled` | ✓ | 軍・経済の商品（Military Options で生きたまま変える） |
| `initialFirearmsUnstocked` | `options.initialFirearmsUnstocked` | | 生成だけ。地図に記録 |
| `conflictAutonomy` | `options.conflictAutonomy` | ✓ | まとめて進める時の戦争（Diplomacy で生きたまま変える） |
| `initialSettlementPattern` | `options.initialSettlementPattern` | ✓ | 人口、軍、経済、道 |
| `initialPolityRealmSize` | `options.initialPolityRealmSize` | | 町の作り直し |
| `frontierStartMode` | `options.frontierStartMode` | | 町の作り直し、道 |
| `frontierPolitySpacing` | `options.frontierPolitySpacing` | | 町の作り直し |
| `portCoastPlacement` | `options.portCoastPlacement` | | 港と海岸の描画 |
| `harbourQuayScope` | `options.harbourQuayScope` | | 港 |
| `biomeRegionProfile` | `options.biomeRegionProfile` | | バイオームの再計算 |
| `volcanicSoilStrength` | `options.volcanicSoilStrength` | | バイオームの再計算 |
| `oceanCurrentDynamics` | `options.oceanCurrentDynamics` | | 読み込みでの海流の計算（World Configurator で生きたまま変える） |
| `oceanCurrentClimateMode`・`oceanCurrentClimateStrength` | `options.oceanCurrentClimate` | ✓ | 気候（World Configurator で生きたまま変える） |
| `climateVariabilityStart`・`Mode`・`PeriodYears`・`DepthC`・`VolcanicPerCentury` | `options.climateVariability` | ✓ | 気候の揺れ（Start 以外は Options で生きたまま変える） |
| `ruralEcosystemDetail` | `options.ruralEcosystemDetail` | ✓ | 経済の野生動物 |
| `winterLivestockSlaughter` | `options.winterLivestockSlaughter` | ✓ | 経済の家畜 |
| `moneyScaleBase` | `options.moneyScaleBase` | ✓ | お金の尺度 |
| `stateLabelsMode` | `options.stateLabelsMode` | | 国名の描画 |
| `distanceScale` | `world.distanceScale` | ✓ | 距離の全部 |
| `populationRate` | `world.populationRate` | ✓ | 人口の全部 |
| `urbanization` | `world.urbanization` | ✓ | 町の人口 |
| `urbanDensity` | `world.urbanDensity` | | 町の広さ |
| `allowedRaceKeys` | 人物の保存データ | ✓ | 人物の生成 |
| `economyStartMode` | `options.economyStartMode` | | 経済の始まり。古い地図の見分け |
| `startMoneyScale` | `options.startMoneyScale` | | 生成だけ。地図に記録 |
| `ironDepositsPerState` | `options.ironDepositsPerState` | | 鉱床の生成 |
| `forceIndustrialCultures` | `options.forceIndustrialCultures` | | 生成だけ。地図に記録 |
| `culturesSet` | `options.culturesSet`（**型だけで、誰も書かない**） | ✓ | 経済の雇用・上水・駆除、人物、火の精・グレムリン、野生の生態、ダンジョン、マーカー、セルの情報 |
| `fireSpiritsEnabled`・`gremlinsEnabled` | `options.*`（**誰も書かない**） | ✓ | 火の精・グレムリン |
| `maxWarDisparityRatio`・`maxWarDisparityRatioEnabled` | `options.*`（**誰も書かない**） | | 歴史の戦争（生成） |
| `romanceDiversityUpbringing`・`Commitment`・`Skills`・`UniqueOffset` | `options.*`（**誰も書かない**） | ✓ | 人物の相性 |

### 4.2 地図（ブラウザにだけある）— 24

地図の値だが `.fmg` に書いていないので、同じ `.fmg` がブラウザによって違う結果になる。二重ではないので第1段の範囲外で、第2段で地図へ入れる。

| 設定 | 時間進行 | 生成の後の読み手（主な物） |
| --- | --- | --- |
| `heightExponent` | ✓ | 高さの全部（経済の隊商・市場、連隊、造船、川、気候、3D） |
| `distanceUnit` | ✓ | 連隊の速さ、道の生成、港、`.map` の設定の行 |
| `heightUnit`・`areaUnit`・`weightUnit`・`temperatureScale` | | 表示（upstream は `map` の `units`） |
| `goldToSilverRate`・`silverToCopperRate` | | お金の表示 |
| `simDemographics`・`simManpower`・`simMilitaryRecovery` | ✓ | 時間進行の各処理を回すか |
| `demographicBirthRate`・`demographicChildMortalityRate` | ✓ | 人口、町の妊娠 |
| `ruralUrbanMigration`・`femaleLevyEnabled`・`recruitQualityEnabled`・`militaryHierarchy` | ✓ | 移住、徴兵、連隊 |
| `warFrequency` | ✓ | 貴族の戦略 |
| `technologyDevelopmentSpeed`・`technologyRequirementEase` | ✓ | 技術 |
| `threatCalculation`・`dangerEnabled` | ✓ | 野生の生態、ダンジョンの追加 |
| `enclosureCalculationMode` | | 読み込みでの湾の囲まれ具合 |
| `emblemShape` | | 文化の追加・紋章の作り直し |

### 4.3 生成 — 47

| 設定 | 生成の後の読み手（替える先） |
| --- | --- |
| `mapWidth`・`mapHeight` | 3D・`main.ts`（→ `graphWidth`・`graphHeight`・`grid.scope`） |
| `seed` | 多数（→ `worldContext.seed`） |
| `points` | 降水の描画、川の幅、川の追加（→ `grid.cellsDesired`） |
| `mapScope`・`mapScopeCells`・`isletLandCells` | （→ `grid.scope`） |
| `template` | 窪地の湖（`Atoll`）、World Configurator |
| `templateRandomization` | なし |
| `mapSize`・`latitude`・`longitude`・`prec` | Submap、書き出し、World Configurator（→ `mapCoordinates`・`grid.cells.prec`） |
| `resolveDepressionsSteps`・`lakeElevationLimit` | 高さの編集の確定（意図した作り直し） |
| `volcanismChance`・`volcanoActiveChance` | なし |
| `cultures`・`racePersonNameSpheres` | なし |
| `statesNumber`・`provincesRatio`・`sizeVariety`・`growthRate`・`manors`・`religionsNumber`・`neutralRate`・`statesGrowthRate` | Tools の作り直し（意図した作り直し） |
| `initialPopulationSaturation`・`siteBonusFullHabitability`・`oikoumeneLandShare` | Tools の作り直し |
| `diplomacyHistoryAttempts` | なし |
| `dangerRarity{1,3,4,5}{Min,Max,Power,Type}`（16） | なし |

### 4.4 アプリ — 21

`uiSize`・`tooltipSize`・`themeColor`・`radarChartColor`・`transparency`・`autosaveInterval`・`onloadBehavior`・`azgaarAssistant`・`showZoomLevel`・`speakerVoice`・`zoomExtentMin`・`zoomExtentMax`・`populationRenderingMode`・`populationColorScale`・`heightmapRenderingMode`・`dangerRenderingMode`・`combatDeathsRenderingMode`・`oceanCurrentRenderMode`・`settlementRebuildPeople`・`settlementRebuildShips`（コメントに「地図に保存しない好み」とある）・`simDayRollback`（失敗した日を巻き戻すかで、結果を変えない）。

### 4.5 スタイル — 4

`stylePreset`・`shapeRendering`・`rescaleLabels`・`hideLabels`。`.map` は設定の行に書き、`shapeRendering` は読み込みで SVG の属性から戻す。第2段で `PresentationData` へ寄せるかを決める。

### 4.6 `WorldOptions` にだけある物

`axialTilt`・`winds`・`temperatureEquator`・`temperatureNorthPole`・`temperatureSouthPole`・`military`・`burgs`・`earthRegion`・`riverMouthAtCoast`・`harbourModel`・`seaRouteGenerationMode`・`landRouteGenerationMode`・`landRouteElevationAversion`・`internationalRoutePolicy`・`landConnectionGeneration`・`registeredLandConnections`・`registeredLandConnectionUnit`・`riverBridgeTechnology`・`loadRepairs`・`month`・`day`・`eraShort`・`initialPolityScope`（使われない古い名前）は地図。`pinNotes`・`showBurgPreview` はアプリの値が地図に入っている。

## 5. 二重の値

§4.1 の 45 項目が二重である。1つの値が2か所にあるので、次のずれが起きている。

### 5.1 分かったこと

1. **地図に書かれない地図の値がある。** `culturesSet`・`fireSpiritsEnabled`・`gremlinsEnabled`・`maxWarDisparityRatio`・`maxWarDisparityRatioEnabled`・`romanceDiversity*` の9項目は、`WorldOptions` の型にあるが、生成も読み込みも書かない。
   - `culturesSet` は時間進行の 20 か所以上（経済の雇用・上水・駆除の掲示、人物、火の精、グレムリン、野生の生態、ダンジョン）が `OptionsState` を読む。`.fmg` の読み込みは `culturesSet` を `OptionsState` に写さないので、High Fantasy の地図を、Options の文化の組が `world` のブラウザで読むと、経済と人物が Fantasy でない地図として進む。Node は既定値（`world`）で進む。一方 `cellInfoService.ts` は `worldContext.options.culturesSet` を読むので、いつも `undefined` になり、火の精とグレムリンの欄が出ない。
   - `romanceDiversity*` は、Options の欄が `OptionsState` だけに書き、人物の相性（`relationshipCompatibility.ts`）は書かれない `worldContext.options` を読むので、いつも既定（`true`）になる。欄を変えても効かない。
   - `maxWarDisparityRatio*` は `states-generator.ts` が `worldContext.options` を先に読み、無いので `OptionsState` に落ちる。
2. **単位の編集の欄が地図の値を見せない。** Units Editor は `OptionsState.distanceScale`・`populationRate`・`urbanization`・`urbanDensity` を見せ、変えると両方に書く。`.fmg` の読み込みはこの4つを `OptionsState` に写さないので、読み込んだ後の欄はブラウザの値で、地図の値と違うことがある。
3. **`.fmg` と `.map` で写す項目が違う。** `.fmg` は 13 項目、`.map` は約 30 項目を `OptionsState` に写す。`historicalPeriod`・`gunpowderEraEnabled`・`conflictAutonomy`・`ironDepositsPerState` などは `.map` だけ写す。`conflictAutonomy` は Diplomacy の窓が `OptionsState` を読むので、`.fmg` を読んだ後の窓の表示が地図の値と違うことがある（時間進行は地図の値を読むので結果は正しい）。
4. **読み込みが生成の要望とブラウザの鍵を書き換える。** 写した値は Options の生成の欄に出て、次の生成に使われる。`setOptions` は鍵をかけた値をブラウザにも書くので、地図を読むだけでブラウザに保存した値が変わる。
5. **起動時にブラウザの値を地図へ直接書く物がある。** `applyStoredOptions()` は `winds`・気温の3つ・`axialTilt`・`military`・`gunpowderEraEnabled`・`initialFirearmsUnstocked` を `worldContext.options` へ書く。起動の直後の生成の既定として働くが、読み込んだ地図には効かない（読み込みが差し替える）。
6. **生きたまま変える物は、両方へ書いて揃えている。** `conflictAutonomy`（[controllers/simulationSettings.ts](../../src/controllers/simulationSettings.ts)）、`gunpowderEraEnabled`（Military Options）、`oceanCurrentDynamics`・`oceanCurrentClimate`（World Configurator）、`climateVariability`（Options）、`year`・`era`・`stateLabelsMode`・`historicalPeriod`（`controllers/options.ts` のイベント）、単位の4つ（Units Editor）。

### 5.2 時間進行への影響（§4.0 の U5 の点検）

- 時間進行が `OptionsState` から読む二重の値は `culturesSet`・`fireSpiritsEnabled`・`gremlinsEnabled` の3つ（ほかは地図の側を読む）。1つにすると、これらは地図の値を読むようになる。
- golden の固定データには `culturesSet` などが無い（誰も書かないため）。§7 の 2. の補い方で、Node もブラウザも今と同じ値（既定の `world`・`true`）になれば golden は変わらない。
- `romanceDiversity*` は地図の値が今も既定（`true`）なので、地図に書くようにしても、欄を変えない限り結果は変わらない。

## 6. 1つにする段

規則: **地図の値は地図の側（`worldContext.options`・`worldContext` の数値・人物の保存データ）だけを正とし、生成の後に読む物はそこを読む。`OptionsState` の同じ名前の値は「次の生成の要望（新しい地図の既定）」の意味だけにする。** 世界の設定（[simulation-core-separation.md](simulation-core-separation.md) §18）の「ブラウザの値は次に作る地図の既定」と同じ形である。`OptionsState` の項目は第2段まで残す（`useOptionsState` の 368 か所を第1段で替えない）。

| 段 | 中身 | 確かめ方 |
| --- | --- | --- |
| O1 | 書かれない地図の値（`culturesSet`・`fireSpiritsEnabled`・`gremlinsEnabled`・`maxWarDisparityRatio*`・`romanceDiversity*`）を `prepareGenerationStage()` で地図へ書き、古い地図は §7 の 2. で一度だけ埋める | 新しい地図の `world.options` にあること。golden |
| O2 | 生成の後の読み手を地図の側へ替える。`culturesSet` の約 30 か所、火の精・グレムリン、歴史の戦争、ダンジョンの `year`、州の編集の `year`、生成の要望の読み手（§4.3 の「替える先」のうち二重に当たる物） | golden（ブラウザと Node）。`lint:sim-boundary` |
| O3 | 生きたまま変える欄（§5.1 の 6.、Diplomacy、Units Editor、人物の相性の欄、Options の `romanceDiversity*`）が地図の値を見せ、地図に書くようにする。地図の値を変えた時に、ブラウザの既定も書くかは今の動きに合わせる | ブラウザで、読み込んだ地図の値が欄に出ること |
| O4 | 読み込みの写し（`normalizeLoadedWorld()` の `setOptions`、`stageLegacyMapData()` の `zustandUpdates` と設定の行の写し）を §7 の 1. に従って消す | `.fmg`・`.map` を読んだ後、ブラウザの鍵が変わらないこと |
| O5 | 記録だけの値（`initialFirearmsUnstocked`・`startMoneyScale`・`forceIndustrialCultures`）と、起動時に地図へ直接書く物（§5.1 の 5.）の扱いを決めて片付け、`docs/this-project.md` に規則を書く | 二重の値が 0 件 |

- O1 と O2 は1つのコミットにしてもよい（読み手を替える前に地図に値が要る）。
- §4.2 のブラウザにだけある地図の値は第2段で地図へ入れる。第1段では触らない。

## 7. 決めたこと（2026-12-06）

3つとも推奨のとおりに決めた。


1. **地図を読んだ後、Options の生成の欄に何を出すか。**
   - (a) 地図の値を写さない。生成の欄はユーザーの次の要望のままにする（upstream と同じ。§5.1 の 4. が無くなる）。今の地図の値は、生きたまま変える欄（O3）と各エディタで見る。
   - (b) 今のとおり写す。ただし写すのは表示のためだけにし、鍵をかけた値のブラウザへの保存はしない。
   - **推奨: (a)。** 写すと要望と結果が混ざり、`.fmg` と `.map` で写す物を揃え続ける必要がある。`mapName`（地図の名前）は地図の値として扱い、欄は地図の値を見せて地図に書く（O3）。`seed`・`mapWidth`・`mapHeight`・`year`・`era` の写しも (a) なら消す。
2. **古い地図に無い地図の値（O1）の埋め方。**
   - (a) 読み込みの時に、このブラウザの今の値で一度だけ埋める（世界の設定の §18 と同じ。Node は既定値）。
   - (b) コードの既定値で埋める（`culturesSet` は `world`、ほかは今の既定）。
   - (c) 地図の中身から推す（文化の種族や名前の元から Fantasy かを見る）。
   - **推奨: (a)。** 今のブラウザで動いていたのと同じ結果になり、保存した後は地図に固定される。置き場は [load-migration.md](load-migration.md) の「設定の取り込み（E）」で、第2段で正式な置き場を決めるまでは `normalizeLoadedWorld()` の前の取り込みに置く。
3. **`maxWarDisparityRatio*` と `romanceDiversity*` を生きたまま変えられるようにするか。** 今の欄は Generation の欄にある。`romanceDiversity*` は時間進行で読むので、生きたまま変えると読み込んだ地図の続きが変わる。
   - **推奨: 欄は生成の要望のままにし、地図の値は生成の時だけ書く。** 生きたまま変えたい要望が出た時に O3 の形で足す。

## 8. O1 の結果（2026-12-06）

- **書く所**: [mapOptions.ts](../../src/simulation/mapOptions.ts) に9項目の一覧（`REQUESTED_MAP_OPTION_KEYS`）と、生成で要望を地図へ書く `writeRequestedMapOptions()`、古い地図の無い値だけを今の要望で埋める `materializeMapOptions()` を置いた。
  - 生成: `prepareGenerationStage()`（[main.ts](../../src/main.ts)）と、Landscape の確かめの後の `syncSettlementOptions`（[generationSteps.ts](../../src/generators/generationSteps.ts)。確かめの間に文化の組を変えられるため）で書く。
  - 読み込み: `.fmg` はブラウザ（[load.ts](../../src/io/load.ts)、世界の設定の取り込みの直後）と Node（[host.ts](../../src/simulation/host.ts) の `loadArchive`）で、`world.replace` の前の文書に埋める。`.map` は `stageLegacyMapData()` で `WorldOptions` を読んだ直後に埋める。保存した後は地図の値になり、ブラウザの値に左右されない。
- **読み手は変えていない**（O2）。時間進行は今も `OptionsState` の `culturesSet` などを読むので、結果は変わらない。生成の歴史の戦争（`states-generator.ts`）は地図の値を先に読むが、生成の時は同じ値を書いてあるので変わらない。
- **golden の固定データ**: `sim-golden.fmg` は文化の組 `european` で作られたが、地図に値が無い。ブラウザの golden はその値を鍵にしてブラウザに入れているので埋まる値が `european`、Node と jsdom は既定の `world` になり、ブラウザと Node の `world.options` が合わなくなった。固定データを作り直さず、Node と jsdom の実行でも同じ要望を入れるようにした（[goldenFixture.ts](../../src/simulation/goldenFixture.ts) の `applyGoldenFixtureHostOptions()`。`scripts/simGolden.mts` のブラウザの鍵も同じ定数を使う）。
- **確かめたこと**:
  - golden: 変更の前のコードで `test:sim-golden -- --update --env all` を作り、変更の後と比べた。違ったのはブラウザと Node の 0・30・365日の `world.options` だけで、中身は9項目が足されたことだけだった（`simGoldenDiff.mts` で固定データと比べて確かめた）。ブラウザと Node は 365日が一致し、0日・30日の `simulation.extensions.economy` の不一致は前と同じ。確かめた後に golden を更新した。
  - 生成: ブラウザで種 42 の地図を生成し、`world.options` に9項目があること（`culturesSet: "highFantasy"`、`maxWarDisparityRatioEnabled: false`）を確かめた。生成の前後の `pack`・`grid` の比較はしていない（地図に書くだけで生成器の読む値は変えていない）。
  - vitest: `mapOptions.test.ts`（足した2件）、`goldenParity.node.test.ts`・`goldenParity.jsdom.test.ts`、`reloadReproducibility.node.test.ts`、`worldSettings.test.ts`、`src/io/` が通った。

## 9. O2 の結果（2026-12-06）

- **読む所**: [mapOptions.ts](../../src/simulation/mapOptions.ts) に地図の値を読む `mapOption(key, world?)` を置いた。`world.options` の値を返し、無い時だけ要望（`OptionsState`）を返す。生成（`prepareGenerationStage()` と `syncSettlementOptions`）と読み込み（O1）がいつも地図に書くので、要望に落ちるのは地図ができる前と、要望だけを入れる単体テストだけである。拡張は `hostCore` から使い、人物は `getMapCulturesSet()`（[charactersContext.ts](../../src/extensions/characters/charactersContext.ts)）を使う。
- **替えた読み手**:
  - `culturesSet`: 経済（雇用の `basicEmployment`・`constructionEmployment`・`constructionJobPostings`、上水の `urbanWaterSystem`、駆除の掲示の `threatCullJobPostings`）、人物（`personFactory`・`arcane`、人物の窓の4つ）、野生の生態（`wildernessEcology`・`threatCullEffects`）、ダンジョン（`dungeons-generator`・`dungeonEcology`）、`arcaneHuntAssist`、マーカー、町（巨人の上水の移し替え・高地の入植）、国（巨人の水源の主権）、文化（`cultures-generator`。Tools と高さの編集の作り直し、文化の追加も地図の組で作る）、生成の段（洞窟・ドワーフの砦）、統計の表示。
  - 火の精・グレムリン（`fireSpirits.ts`・`gremlins.ts`）は地図の `culturesSet`・`fireSpiritsEnabled`・`gremlinsEnabled` だけを読む。
  - 歴史の戦争（`states-generator.ts`）は `maxWarDisparityRatio*` を地図から読み、古い地図のための推し量り（文化の組が違えば既定にする）を消した。
  - `year`: 生成のダンジョン（`generationSteps.ts`）とダンジョンの既定の年、生成の後の土地利用の初期化（`main.ts`）、州から RE を開く時の土地利用の推定（[region-editor-handshake.ts](../../src/controllers/region-editor-handshake.ts)）は `worldContext.options.year` を読む。
  - `points`（§4.3）: 地図の密度 `mapDensityCells(grid)`（[mapScope.ts](../../src/utils/mapScope.ts)。`grid.scope.densityCells`、無ければ `grid.cellsDesired`）に替えた。川の流量と幅（`river-generator.ts`）、降水（`precipitation-generator.ts`）、降水の描画（SVG と WebGL）、川の追加（`rivers-creator.ts`）、川の作り直し（`tools.ts`）、古い `.map` の川幅（`auto-update.ts` の 1.65.0）。生成の時は要望と同じ値になる。
  - `seed`: 地図の URL の写し（`copyMapURL`）は地図の種を書く。
- **替えなかった物**: Options の生成の欄（`GenerationSettingsTab.tsx`・`OptionsTab.tsx`・`controllers/options.ts` の文化の組の連動）と生成の要望の書き出し（`exportGenerationOptions.ts`）は要望を読む。`prec` は要望のまま（地図の結果 `grid.cells.prec` からは戻せない）。`seed` の再生成と種の履歴は要望を読む。
- **振る舞いが変わる所**（意図した直し）:
  - 読み込んだ地図の文化の組と、ブラウザの Options の文化の組が違う時、経済・人物・野生の生態・ダンジョンが地図の組で進む。Node は今までも O1 で地図に埋めた値と同じ要望で動いていたので変わらない。
  - Tools の文化の作り直しと文化の追加は、Options の欄でなく地図の文化の組を使う。
  - 川の追加と川の作り直しの幅は、`cellsDensityMap`（`controllers/options.ts`。生成の `densityCellsForPoints()` と表が違う）でなく地図の密度から求める。生成の川と同じ幅の式になる。
  - 古い `.map`（1.65.0 より前）の川幅の直しは、セルの数でなく `points` の欄の番号（1〜13）を割っていた誤りが直る。
  - 範囲を絞った地図（Province・Islet）や、Options の密度を変えた後に読み込んだ地図で、降水の描画と高さの編集の後の降水が地図の密度で計算される。
- **確かめたこと**:
  - golden: `test:sim-golden -- --env all` でブラウザと Node が 0・30・365日とも golden と一致し、365日のブラウザと Node が一致した（0日・30日の `simulation.extensions.economy` の不一致は前と同じ）。golden は更新していない。
  - lint: `npm run lint` で報告なし（`lint:sim-boundary` を含む）。
  - vitest: `mapOptions.test.ts`、`goldenParity.node.test.ts`・`goldenParity.jsdom.test.ts`、`reloadReproducibility.node.test.ts`、替えた読み手のテスト（火の精・グレムリン・ダンジョン・野生の生態・駆除・国・文化・マーカー・川・人物・経済の雇用と上水・WebGL の降水）が通った。`burgs-generator.test.ts` の「yields to browser timers」は変更の前のコードでも3回のうち2回落ちる（時間の待ち方による不安定）。

## 10. O3 の結果（2026-12-06）

- **書く所**: 地図の値を生きたまま変える型付きのコマンド `map.options.patch`（[worldRuntime.ts](../../src/runtime/worldRuntime.ts) の `patchMapOptions()`）を足した。`options` の項目と、世界の尺度の4つ（`distanceScale`・`populationRate`・`urbanization`・`urbanDensity`）を書き、値が変わった時だけ `map.identity` の commit を出す（描画・3D・拡張の読み取り面が変更を知る）。
- **見せる所**: [mapOptionsState.ts](../../src/store/mapOptionsState.ts) の `useMapValue(select)` が地図の値を React の欄に渡す。読み込み・生成（全置換の commit）と `map.identity` の commit で描き直す。`editMapOptions(patch)` は欄から地図へ書く。生成の確かめの途中は commit が出ない（生成の最後に全置換の commit が出る）ので、欄にも直接知らせる。
- **替えた欄**（地図の値を見せ、地図と要望の両方に書く。要望への書き方と鍵は今のまま。§6 の O3 の「ブラウザの既定も書くかは今の動きに合わせる」）:
  - Options → Generation: 地図の名前（`mapName`）、年と紀元（`year`・`era`。`eraShort` も一緒に書く）、時代（`historicalPeriod`）、国名の表示（`stateLabelsMode`）、気候の揺れの5つ（`climateVariability*`。変えた項目だけを地図の値に重ね、ほかの項目は地図のまま。前は要望の全部で作り直していた）。地図が無い時と、地図に値が無い時は要望を見せる。
  - Options → Simulation と Diplomacy の窓: 戦争の自律（`conflictAutonomy`）。
  - Units Editor: 世界の尺度の4つ。
  - Military Options（`military`・`gunpowderEraEnabled`）と World Configurator の海流（`oceanCurrentClimate`・`oceanCurrentDynamics`）は前から地図の値を見せていたので、書き方だけ `map.options.patch` に替えた。
- **地図の名前**（§7 1.）: 生成の `Names.getMapName` の段で地図に書き、名前の作り直しのボタンも地図に書く。保存（ブラウザと Node）は要望で地図を上書きしなくなった。名前の無い古い地図だけ、今までどおり保存の時に要望の名前を一度入れる。`.map` の読み込みは設定の行の名前を地図にも書く。ファイル名、Sim Server への公開、紋章の一覧、JSON の書き出し、`.map` の保存、読み上げは地図の名前（`mapName()`、[mapOptions.ts](../../src/simulation/mapOptions.ts)）を使う。
- **使われていなかった物を消した**: `controllers/options.ts` の `changeYear()`・`changeEra()`（要望を地図へ写すだけで、呼ぶ所が無かった）。
- **替えなかった物**:
  - `romanceDiversity*` と人物の相性の欄は §7 3. のとおり生成の要望のままにした（人物の相性は O1 から地図の値を読んでいる）。
  - World Configurator のほかの項目（`axialTilt`・`winds`・気温）と、起動時にブラウザの値を地図へ書く物（§5.1 の 5.）は O5 で扱う。
  - 読み込みの時の要望への写し（`normalizeLoadedWorld()`・`stageLegacyMapData()`）は O4 で消す。今は写しが残るので、`year`・`era`・`mapName` などは読み込みの後、欄と要望が同じ値になる。
- **確かめたこと**:
  - ブラウザ（playwright で `sim-golden.fmg` を読み込み）: 地図の側だけを変えた（`populationRate` 4321、`urbanization` 2.5、`conflictAutonomy` `peace`、`year` 777、気候の揺れの `mode` `periodic`）後、Units Editor・Options の Generation と Simulation の欄が地図の値を見せた（人口の欄は刻みが 10 なので 4320）。Units Editor の欄で 1230 にすると地図の `populationRate` が 1230 になった。種 42 の生成で `world.options.mapName` と Options の名前の欄が同じ名前になり、`eraShort` も書かれた。ページのエラーは無かった。
  - golden: `test:sim-golden -- --env all` でブラウザと Node が golden と一致した（0日・30日の `simulation.extensions.economy` の不一致は前と同じ）。
  - vitest: `worldRuntime.test.ts`（`map.options.patch` の1件を足した）、`renderCoordinator.test.ts`、`dataFieldOwnership.test.ts`、`mapOptions.test.ts`、`src/io/`、`controllers/options.test.ts`、`goldenParity`・`reloadReproducibility` が通った。
  - lint: `npm run lint` で報告なし。

## 11. O4 の結果（2026-12-06）

- **消した写し**（§7 1. の (a)。地図を読んでも Options の生成の欄は次の要望のまま）:
  - `.fmg`: `normalizeLoadedWorld()`（[loadedWorld.ts](../../src/simulation/loadedWorld.ts)）の `setOptions` を消した。`mapName`・`seed`・`year`・`era`・`mapWidth`・`mapHeight`・入植の4項目・`portCoastPlacement`・`harbourQuayScope` を要望へ写さない。使わなくなった `LoadedArchiveFacts` の `currentYear`・`era` も消した（ブラウザの [load.ts](../../src/io/load.ts) と Node の [host.ts](../../src/simulation/host.ts)）。
  - `.map`: `stageLegacyMapData()`（[load.ts](../../src/io/load.ts)）の `zustandUpdates` の全部と、設定の行から要望への写しのうち地図の値（`distanceScale`・`populationRate`・`urbanization`・`urbanDensity`・`mapName`。地図の側には今までどおり書く）と生成の要望（`mapSize`・`latitude`・`longitude`・`prec`・`growthRate`）、`seed` の写しを消した。
- **残した物**（ブラウザにだけある地図の値 §4.2 とスタイル §4.5。第2段で地図へ入れるまで、ほかに置き場が無い）: `.map` の設定の行の `distanceUnit`・`areaUnit`・`heightUnit`・`heightExponent`・`temperatureScale`・`hideLabels`・`stylePreset`・`rescaleLabels`、SVG の `shapeRendering`、`.fmg` の登録した道の単位（`registeredLandConnectionUnit` → `distanceUnit`。道の網の形の確かめが単位を使う）。これらは鍵を書かない `showLoadedMapOptions()`（[optionsStore.ts](../../src/state/optionsStore.ts)）で見せるようにした。読み込んだ地図では効くが、ブラウザの鍵は変わらず、ページを開き直すと鍵の値に戻る。
- **振る舞いが変わる所**:
  - 読み込んだ後の生成の欄（種・画面の広さ・入植・港・成長率など）と、World Configurator の地図の大きさ・緯度・経度・降水の欄は、地図の値でなく次の要望を見せる。`.fmg` では World Configurator の4つは前から要望を見せていたので、`.map` が `.fmg` に揃った。地図の値は O3 の欄（年・紀元・名前・時代・国名の表示・戦争の自律・単位）で見る。
  - Province・Islet の範囲の地図を読んだ後に生成すると、切り出した元の広さでなく要望の広さで作る。
  - 鍵をかけた値が、地図を読むだけで書き換わらない（§5.1 の 4. が無くなった）。
- **確かめたこと**:
  - ブラウザ（Playwright。`year`・`era`・`seed`・`mapWidth`・`mapHeight`・`initialSettlementPattern`・`historicalPeriod`・`conflictAutonomy`・`stateLabelsMode`・`growthRate`・`distanceUnit`・`heightExponent`・`mapName`・`prec`・`latitude`・`mapSize` に鍵をかけ、`sim-golden.fmg` と `demo.map` を続けて読んだ）: 読む前後で `localStorage` の鍵は変わらなかった。種の欄と画面の広さの欄（1500×800）は地図の値（種 `424242`・`135111970`、広さ 496・1680）にならなかった。ページのエラーは無かった。
  - golden: `test:sim-golden -- --env all` でブラウザと Node が 0・30・365日とも golden と一致し、365日のブラウザと Node が一致した（0日・30日の `simulation.extensions.economy` の不一致は前と同じ）。
  - vitest: `src/io/`、`worldArchive.test.ts`、`mapOptions.test.ts`、`goldenParity.node.test.ts`・`goldenParity.jsdom.test.ts`、`reloadReproducibility.node.test.ts` が通った。
  - lint: `npm run lint` で報告なし。

## 12. O5 の決めたことと結果（2026-12-06）

### 12.1 決めたこと

1. **起動時に地図へ直接書く物（§5.1 の 5.）。** 調べると、`winds`・気温の3つ・`axialTilt`・`military` と、`worldContext` の `populationRate`・`urbanization`・`urbanDensity`（起動時に `main.ts` が `OptionsState` から入れる）・`distanceScale`（`applyStoredOptions()` も書く）は、起動時に一度入るだけで、生成では書き直されなかった（`distanceScale` は鍵が無い時だけ地図の座標の段が書く）。このため、地図を読んだ後の生成は、読んだ地図の値を引き継いでいた。`gunpowderEraEnabled`・`initialFirearmsUnstocked` は `prepareGenerationStage()` が要望から書き直すので、起動時の書き込みは働いていなかった。
   - **決定: 起動時の書き込みを消し、1回の生成の初めにブラウザの値（無ければ既定値）を新しい地図へ書く。** 読んだ地図や前の地図の値は次の生成に引き継がない。鍵をかけずに今の地図で変えた気温・傾きは、次の地図では既定値に戻る（ほかの設定の鍵と同じ動き）。
2. **記録だけの値（`initialFirearmsUnstocked`・`startMoneyScale`・`forceIndustrialCultures`）。** 調べると、どれも生成の後に地図の値を読む物があり、記録だけではなかった（`initialFirearmsUnstocked` は時間進行の `metallurgWork.ts` と `militaryResources.ts`、`startMoneyScale` は経済の生成の終わりの `settleStartMoney()`、`forceIndustrialCultures` は Tools の文化の作り直し）。
   - **決定: 地図の値として残し、読み手は地図だけを読む。** Options の欄は次の生成の要望のままにし、生きたまま変える欄は作らない（§7 3. と同じ）。

### 12.2 結果

- **起動時の書き込みを消した**: `applyStoredOptions()`（[controllers/options.ts](../../src/controllers/options.ts)）の `winds`・気温の3つ・`axialTilt`・`military`・`gunpowderEraEnabled`・`initialFirearmsUnstocked`・`distanceScale` の地図への書き込み。
- **生成で書く**: `writeStoredWorldRequests()`（[main.ts](../../src/main.ts)）が、1回の生成の要求の初め（`runGeneratePipeline()` の繰り返しの前）に、ブラウザの `winds`・気温の3つ・`axialTilt`・`military`（無ければ `DEFAULT_WINDS`・`EARTH_TEMPERATURE_PRESET`・`EARTH_AXIAL_TILT_DEG`・`Military.getDefaultOptions()`）と、要望の尺度4つを地図へ書く。段の確かめの「戻る」「やり直す」では書き直さないので、確かめの途中に World Configurator で変えた値は残る。
- **風の既定に戻すボタン**（World Configurator）は、ブラウザの `winds` も消すようにした。前は次の地図が今の地図の既定の風を引き継いだので、次の地図も既定の風になる今までの結果を保つ。風の既定値は `DEFAULT_WINDS`（[earthConfig.ts](../../src/data/earthConfig.ts)）にまとめた。
- **要望を読んでいた地図の値の読み手**: 文化の型（`defineCultureType`）の `historicalPeriod`・`forceIndustrialCultures`・`initialSettlementPattern`・`frontierStartMode` と、文化の伝統の時代（`worldTraditionPeriod`）を、[cultures-generator.ts](../../src/generators/cultures-generator.ts) で地図の値から読むようにした。生成では `prepareGenerationStage()` と `syncSettlementOptions`（`forceIndustrialCultures` を足した）が先に地図へ書くので、生成の結果は変わらない。Tools の文化の作り直しと文化の追加は、地図の時代で作る。
- **規則**: [this-project.md](../this-project.md) に「設定の置き場」を足した。「移行」の `normalizeLoadedWorld()` の説明も O4 に合わせて直した。
- **二重の値**: §4.1 の項目で、生成の後に `OptionsState` を読む物は、要望として読む物（Options の生成の欄、生成の確かめの欄、Tools の入植の作り直し（読んだ要望を地図にも書く））だけになった。地図と要望を両方に書く欄（O3）は、地図の値を見せて要望を次の既定として書く物で、1つの値を2か所で揃える物ではない。
- **確かめたこと**:
  - ブラウザ（Playwright。`axialTilt` 30・`winds` 90 をブラウザに入れて起動）: 生成した地図が 30・90 になった。`sim-golden.fmg` を読んで地図の側を `axialTilt` 5・`winds` 0・赤道の気温 50 に変えた後に生成すると、新しい地図は 30・90・27（既定）になった。地図を読んだ後の生成で `draw-rivers.ts` の `filter` のページのエラーが出るが、変更の前のコードでも同じに出る。
  - golden: `test:sim-golden -- --env all` でブラウザと Node が 0・30・365日とも golden と一致し、365日のブラウザと Node が一致した（0日・30日の `simulation.extensions.economy` の不一致は前と同じ）。
  - vitest: `controllers/options.test.ts`、`cultureTradition.test.ts`、`cultures-generator.test.ts`、`mapOptions.test.ts`、`src/io/` が通った。
  - lint: `npm run lint` で報告なし。

## 13. レビューの直し（2026-12-06）

### 13.1 直した物

1. **国名の表示（`stateLabelsMode`）**: §5.1 の 5. の一覧から漏れ、起動時に `applyStoredOptions()` がブラウザの値を地図へ直接書き、生成では書かれていなかった。このため読んだ地図の値が次の地図に引き継がれ、O3 で地図の値を見せるようになった欄と要望が食い違った。起動時の書き込みを消し、`prepareGenerationStage()`（[main.ts](../../src/main.ts)）が要望から書くようにした。
2. **紀元の作り直し（`regenerateEra()`）**: O3 で `syncSimulationClockFromOptions()` を呼ぶようにしたため、時間を進めた地図で紀元の名前を作り直すと、時計が開始年と `options.month`・`options.day` に戻っていた。紀元の名前だけを時計へ写す `syncSimulationEraFromOptions()`（[timeEngine.ts](../../src/generators/timeEngine.ts)）に替えた。紀元の欄の入力は今までどおり `syncSimulationClockFromOptions()` で時計を開始年に揃える。
3. **`.map` の保存の地図の広さ**: `prepareMapDataFromSvg()`（[save.ts](../../src/io/save.ts)）は設定の行の `mapSize`・`latitude`・`longitude` を要望から書いていた。O4 で読み込みの写しを消したので、`.map` を読んで `.map` で保存すると、これらがブラウザの値になっていた。地図の座標（`mapCoordinates`）から戻す `mapExtentFromCoordinates()`（[earthConfig.ts](../../src/data/earthConfig.ts)）で書くようにした。座標が無い時だけ要望を書く。`prec` と `growthRate` は地図に値が無いので要望のまま（第2段で地図へ入れる候補）。

### 13.2 記録だけの振る舞いの変化

- **Options の年の欄**: `.fmg` の読み込みは前は `simulation.currentYear` を要望へ写していたので、欄は読み込みの時の時計の年を見せた。今は地図の開始年（`options.year`）を見せる。欄を変えると時計が開始年に揃うのは前と同じ。
- **時代の無い古い地図の文化の作り直し**: §12.2 で `defineCultureType` が地図の `historicalPeriod` を読むようにしたので、時代の無い地図では `undefined` になる（前は要望。既定は `highMedieval`）。`isPeriodAtLeast` は最も古い時代として扱い、`worldTraditionPeriod` は `ageOfExploration` として扱う。読み込みの移行で埋めていないため、Tools の作り直しだけに出る。
- **World Configurator の降水の作り直し**: §11 で `.map` が `.fmg` に揃ったので、`.map` の地図でも気温などを変えて降水を作り直す時はブラウザの `prec` を使う。`prec` は地図に記録が無いので、§4.2 と同じく第2段で地図へ入れる候補にする。

### 13.3 確かめたこと

- vitest: `earthConfig.test.ts`（`mapExtentFromCoordinates()` の1件を足した）、`controllers/options.test.ts`、`src/io/`、`mapOptions.test.ts`、`timeEngine.systems.test.ts` が通った。
- lint: `npm run lint` で報告なし。

## 14. 火の精霊・グレムリンのスイッチ（2026-12-06）

- **見つかったこと**: O2 の前は、火の精霊（`fireSpiritsEnabled`）とグレムリン（`gremlinsEnabled`）の読み手が `world.options` に無い値を要望で補っていた。地図には誰も書いていなかったので、Options → Generation のスイッチは開いている地図の時間進行にそのまま効いていた。O2 で地図の値だけを読むようにした後は、スイッチが次の地図にしか効かなくなっていた。§7 の 3. は `maxWarDisparityRatio*`・`romanceDiversity*` だけを決めていて、この2つは決めておらず、§9 の「振る舞いが変わる所」にも書いていなかった。
- **決定**: O3 の形にする（今の地図に効く欄）。どちらも新しい地図での既定値はオン（`true`）。
- **結果**（[GenerationSettingsTab.tsx](../../src/ui/components/tabs/options/GenerationSettingsTab.tsx)）:
  - 2つの欄は地図の値（`useMapSetting()`）を見せ、変えると `setRequestedMapSetting(key, value, true)` で地図に書いて鍵をかける。要望は鍵に従う（[options-three-sections.md](options-three-sections.md) §6 の 2.。`dangerEnabled` の欄と同じ形）。鍵のボタンは欄が見せている地図の値を鍵にする。
  - 欄を出す条件を、要望の文化の組（`culturesSet`）が Fantasy 系の時に加え、地図の文化の組が Fantasy 系の時にした。要望の文化の組を Fantasy 系でない物に替えても、開いている Fantasy 系の地図のスイッチを変えられる。
- **確かめたこと**:
  - ブラウザ（Playwright。文化の組 `highFantasy` で種 42 の地図を生成）: 2つの欄をオフにすると、地図の `fireSpiritsEnabled`・`gremlinsEnabled` が `false` になり、鍵の値が `false`、要望も `false` になった。
  - vitest: `fireSpirits.test.ts`、`mapOptions.test.ts` が通った。
  - lint: `npm run lint` で報告なし。

## 15. 2回目のレビューの残りの直し（2026-12-06）

### 15.1 直した物

1. **古い `.map` の川幅の直しのセルの数**（§9 の「振る舞いが変わる所」の4つ目の記述の誤り）。1.65.0 より前の `.map` の川幅の直し（[auto-update.ts](../../src/io/auto-update.ts) の `resolveVersionConflicts()`）は、O2 で地図の密度 `mapDensityCells(grid)` を使うようにした。ところが、`grid.cellsDesired` を埋めるのは後の 1.84.0 の段で、1.65.0 より前の地図ではこの時点で値が無い。このため密度はいつも代わりの 10000 になり、§9 の「セルの数で割るように直る」は 10000 セルの地図でしか正しくなかった。1.84.0 の段と同じ計算（点の間隔 `grid.spacing` と画面の広さから求める）を `fillLegacyCellsDesired()` にまとめ、1.65.0 の段でも川幅の前に呼ぶ。1.84.0 の段は同じ関数を呼ぶ（値があれば何もしない）。`spacing` の無い地図では埋めず、前と同じく 10000 になる。
2. **World Configurator の風・気温・地軸の傾きを `map.options.patch` で書く**。風の向きの切り替え・既定の風に戻すボタン・赤道と両極の気温・地軸の傾き（`winds`・`temperatureEquator`・`temperatureNorthPole`・`temperatureSouthPole`・`axialTilt`）は `worldContext.options` へ直接書いていて、[this-project.md](../this-project.md) の「設定の置き場」の規則（生きたまま変える欄は `map.options.patch` で地図に書く）と合わず、`map.identity` の変更の知らせが出なかった。[WorldConfiguratorDialog.tsx](../../src/ui/dialogs/WorldConfiguratorDialog.tsx) で `editMapOptions()` を通すようにした。風の向きは、配列をその場で書き換えると変更を知らせないので、新しい配列を作って書く。ブラウザの保存（次の地図の値）の書き方は変えていない。

### 15.2 確かめたこと

- ブラウザ（Playwright。種 42 の地図を生成して World Configurator を開いた）: 一番北の段の風を切り替えると地図の `winds` が新しい配列になって 225 → 270 になり、矢印も回った。赤道の気温の欄を 31 にすると地図の `temperatureEquator` が 31 になった。既定の風に戻すボタンで `winds` が既定に戻った。どの操作でも `map.identity` の変更が出た。ページのエラーはサーバーの状態確認（health）の失敗だけだった。
- 1.65.0 より前の `.map` の固定データは無いので、川幅の直しはブラウザで確かめていない（1.84.0 の段と同じ式を前へ移しただけ）。
- lint: `npm run lint` で報告なし。`tsc --noEmit` も報告なし。
