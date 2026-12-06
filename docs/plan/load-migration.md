# 移行の置き場（U7 の詳しい設計）

## 状態

- 2026-12-06 立案。[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U7 の「`io` の外の関数を、形の変換・修復・ただの初期化に分ける」を行い、その結果と置き場の案を書いた。同日 **M1 を終えた**（§8）。同日 §6 の5つを推奨のとおりに決め、**M2 を終えた**（§9）。同日 **M3 を終えた**（§10）。同日 **M4 を終えた**（§11）。同日 **M5 を終えた**（§12）。同日 **M6 を終えた**（§13）。同日 **M7 を終えた**（§14）。本書の段（M1〜M7）は全部終えた。
- 数字は 2026-12-06 の `feature/upstream-docs-202612`（`8ed33eb52`）で数えた。テストのファイルと、廃止予定の `src/city-generator` を除く。

## 1. 目的

upstream の規則（[architecture.md](../upstream/architecture/architecture.md) の Serialization）は次の3つである。

1. 古いファイルの移行は `auto-update.ts` の、形を変えた版の区画（`isOlderThan("<version>")`）だけに置く。読み込みで一度だけ走り、保存は今の形を書くので、次の読み込みでは走らない。
2. それ以外のコード（読み込み・生成器・描画・編集）は今の形を前提にし、古い地図に無い項目を補わない。
3. 移行はファイルの中身を変えるだけで、生成器を流し直さない。

本プロジェクトは、upstream に無い2つを持つ。

- **時間の進む世界。** 保存の中に、経済・人物などの拡張の状態（`simulation.extensions.*`）と、日をまたいで積み上がる台帳がある。移行を間違えると、読み込んだ世界の続きが変わる。
- **読み込み時の修復。** 道路の作り直しや港の位置の見直しのように、アルゴリズムが変わった時に古い地図へ一度だけ流し直す物がある（[simulation-core-separation.md](simulation-core-separation.md) §23、`LOAD_REPAIR_VERSIONS`）。規則の 3. はそのままでは入れられない。

本書は、今の移行の置き場を数え、upstream の規則を本プロジェクトに合わせた形と、そこへ寄せる段を決める。

## 2. 今の置き場

移行と、それに近い処理は次の7か所にある。

| # | 置き場 | 対象 | いつ走るか | 版 |
| --- | --- | --- | --- | --- |
| P1 | [auto-update.ts](../../src/io/auto-update.ts) の `resolveVersionConflicts()` | `.map` | `.map` の読み込みで、ビューの取り込みの後 | FMG の `VERSION`（`src/versioning.ts`）。区画は 40（1.0.0〜1.125.0） |
| P2 | [load.ts](../../src/io/load.ts) の `.map` の取り込み（`migrateLoadedRaces()`・`migrateUnknownCharacterRaces()`・`restore*State()`） | `.map` | 取り込みの途中 | なし（形で判定） |
| P3 | [worldArchive.ts](../../src/runtime/worldArchive.ts) の `migrateWorldOptions()`・`migrateBiomeCatalog()`・`migrateForestDepletionToForestStock()` | `.fmg` の本体 | 復号の直後、`world.replace` の前 | なし（形で判定。毎回走る）。`WORLD_ARCHIVE_SCHEMA_VERSION` は 2 で、1 と 2 を受け付ける |
| P4 | 拡張の保存データの型（`ExtensionStateSliceSpec` の `schemaVersion`・`migrate`、[extensionStateSliceRegistry.ts](../../src/runtime/extensionStateSliceRegistry.ts)） | `.fmg` の拡張の保存データ | 開けない拡張の塊（opaque chunk）を、拡張を入れた後に開く時だけ | 組み込みの4つ（`characters`・`economy`・`nobility`・`shipbuilding`）は全部 1 で、`migrate` は何もしない |
| P5 | [loadedWorld.ts](../../src/simulation/loadedWorld.ts) の `normalizeLoadedWorld()` | `.fmg`（ブラウザと Node の両方） | `world.replace` の後 | 道路だけ `LOAD_REPAIR_VERSIONS.routes`。ほかはなし |
| P6 | 拡張の `fmg:world-loaded` の受け手（経済・人物・造船） | `.fmg` と `.map` | `world.replace` の後 | 経済の2つだけ `world.options.loadRepairs` の版。ほかはなし（毎回走る） |
| P7 | 読む側の補い | — | 読むたび、月の決済のたび、画面を開くたび | なし |

### 2.1 分かったこと

1. **FMG の `VERSION` は 2026-06-26 から `1.125.1` のまま変わっていない。** 本プロジェクトは版を上げていないので、P1 の形（`isOlderThan`）は `.map` の新しい移行にも `.fmg` の移行にも使えない。`.fmg` の `appVersion`（manifest）は、ブラウザでは `VERSION`、Node の `SimulationHost` では `"runtime"` を書く。
2. **`.fmg` の本体の移行（P3）は版を見ない。** `WORLD_ARCHIVE_SCHEMA_VERSION` が 2 のまま形が何度も変わった（バイオームの一覧、森林の蓄積）ので、版では古い形を見分けられず、項目があるかどうかで判定している。`migrateForestDepletionToForestStock()` は復号（`decode`）と `worldMigrationPipeline.migrate()` で2回呼ばれる。
3. **拡張の保存データは、版を持たず、`migrate` も通らない。** 拡張を入れたまま保存した物は `simulation.json` の `simulation.extensions.<id>` にそのまま入り、版を記録しない。`migrate` を通るのは、拡張を入れずに保存した塊を開く時だけである。経済のコードにも「版で止めるのが本来だが、地図が版を持っていない」と書いてある（[simulation.ts](../../src/extensions/economy/simulation.ts) の `GOODS_CATALOG_MIGRATIONS` のコメント）。
4. **経済の商品の一覧の移行 61 個が、読み込みのたびに全部走る**（`runGoodsCatalogMigrations()`）。それぞれ「古い形が無ければ何もしない」作りで、版の無い代わりにしている。`.map` の読み込みでは `fmg:map-layers-reinitialized` と `fmg:world-loaded` の両方で同じ並びが走り、2回になる。
5. **設定の項目の整え（`normalizeInitialSettlementPattern()` など4つ）を P3 と P5 の両方で行っている。** P3 で今の形にした後、P5 でもう一度 `?? world.options.initialPolityScope` の古い名前まで見て整え、UI の設定（`optionsStore`）へ写す。
6. **時間進行の中で古い形を補う所がある**（§3 の P7）。

## 3. 分類

`io` の外で `migrate`・`normalize`・`backfill` で始まる関数を持つファイルは 47 ある（計画書の「13」は数え方が違う。どう数えたかの記録が無いので、本書の数で置き換える）。名前に関わらず、処理の中身で次の5つに分けた。

| 記号 | 種類 | 中身 | 置き場（§4 の案） |
| --- | --- | --- | --- |
| A | 形の変換 | 古い形を今の形に変える。世界の他の部分を読まずに、保存の中身だけで決まる | 読み込みの前（`world.replace` の前）、版の区画 |
| B | 読み込み後の移行 | 古い形を今の形に変えるが、生きた世界（商品の一覧・市場・人物の一覧）を読まないと変えられない | `world.replace` の後、版で一度だけ |
| C | 修復 | アルゴリズムを流し直す（道路・港・開発の見込みの列） | `LOAD_REPAIR_VERSIONS` と `world.options.loadRepairs`（今のまま） |
| D | 派生データ | 保存しない物を作り直す（川の水文、造船所の候補） | 読み込みのたび（移行ではない） |
| E | 設定の取り込み | 保存に無い設定を、このブラウザの今の値で一度だけ埋める | U5 第2段で決める（§6 の 5.） |

47 ファイルのうち、移行・修復の関数を持つのは 9（§3.1）。人物の名簿と装備の 2（`migrateCharacters()`・`backfillCharacterLoadouts()`）は名前が移行だが中身は違う（`backfillCharacterLoadouts()` は呼ぶ所が無い）。残る 36 は、角度・文字列・重みの正規化や、入力の値の検査で、移行ではない（`normalizeDegrees`・`normalizeSearchText`・`normalizeWeights` など）。CE・MV・RE の物は全部これに当たる。`utils` の設定の値の検査（`normalizeInitialSettlementPattern()`・`normalizeFrontierStartMode()` など 9 ファイル）も、UI の入力と読み込みの両方が使う物で、移行の対象から外す。

上の数え方に入らない物もある（`MetallurgWork` のメソッド、経済の「空なら作る」）。§3.1 は、名前ではなく読み込みの流れ（P1〜P7）から辿って載せた。

### 3.1 移行・修復の一覧

| 物 | 場所 | 今 | 種類 | 備考 |
| --- | --- | --- | --- | --- |
| `migrateWorldOptions()` | P3 | 毎回 | A | 古い名前 `initialPolityScope` → `initialPolityRealmSize` など |
| `migrateBiomeCatalog()` | P3 | 毎回 | A | `cells.biome` → `biomeCode` |
| `migrateForestDepletionToForestStock()` | P3 | 毎回（2回） | A | 本体と経済の保存データの両方にまたがる |
| `migrateLegacyAnnualGateYears()` | 経済の起動と、読むたび | 毎回 | A | 経済の保存データだけで決まる |
| `migrateAllLegacyClaims()` | P6 | 毎回 | A | 市場の金庫の債権を1つの記録へ。市場は経済の保存データの中 |
| `migrateDemonAges()` | P7（`getCharacters()` のたび） | 読むたび | A | 人物の保存データだけで決まる |
| `migrateUnknownCharacterRaces()` | P5・P2 | 毎回 | B | 文化の一覧を読む |
| 商品の一覧の移行 61 個（`GOODS_CATALOG_MIGRATIONS`） | P6 | 毎回 | B | 動いた時は `Goods.sync()` と値付けの作り直しをする |
| `MetallurgWork.migrateLegacyToolsUnitScale()`・`migrateLegacyHarnessUnitScale()` | P6 | 毎回 | B | |
| `migrateLegacyPlayerGrainInventory()` | P7（市場の画面を開く時） | 開くたび | B | 商品の一覧を読む |
| `migrateLegacyGrainInventory()` | P7（月の食料の決済） | 決済のたび | B | 古い穀物の在庫 → 小麦 |
| `migrateSaltworksOwnership()` | P6 と P7（月の塩の決済） | 毎回 | B と、移行でない物の混ざり | `owner` の補いは移行。`settlementOwner` は、時間進行の中で生産を始めた塩田にも付けるので、移行ではない。分けてから移す |
| `migrateCharacters()`（名簿） | 名簿を作る時 | 作るたび | 移行ではない | 名簿に無い人物を席に付ける。名前を変えるだけにする（§7 の M5） |
| `normalizeCharacterLoadoutInPlace()` | 人物の社会の仕上げ | 生成 | 移行ではない | |
| 道路の作り直し | P5 | 版 | C | `LOAD_REPAIR_VERSIONS.routes` |
| 河川の繰り返しのセルの除去と町の再配置 | P5 | 毎回（形で判定） | C | 版が無い |
| 港の位置の見直し | 地図の準備の仕事 | 版 | C | `LOAD_REPAIR_VERSIONS.dualPortPlacement` |
| 開発の見込みの列、家畜の出荷の記録の圧縮 | P6 | 版 | C | `economy.developmentPotential`・`economy.livestockLotCompaction` |
| `SmelterOperations`・`TradeSecurity`・`OverseasRelations`・`MetallurgWork` の「空なら作る」 | P6 | 毎回 | C（版なし） | upstream の「足りない物だけを生成器で埋める」に当たる |
| 川の水文と町の水の便（`refreshAllRiverHydrology()`） | P5 | 毎回 | D | |
| 造船所の候補（`recomputeShipyards()`） | P6 | 毎回 | D | |
| `materializeWorldSettings()` | 読み込みの時間の設定の後 | 項目が無い時 | E | 世界の設定（同書 §18） |
| `materializeLiveAllowedRaceKeys()` | P6 | 項目が無い時 | E | 人物の種族の許可 |
| `normalizeLoadedWorld()` の `optionsStore` への写し | P5 | 毎回 | E（向きは逆） | 地図の設定を UI の設定へ写す。U5 の二重の値そのもの |

## 4. 案

### 4.1 規則

1. **形の変換（A）は、`world.replace` の前に、版の区画で行う。** 本体は本体の版、拡張の保存データは拡張ごとの版で区画を分ける。保存は今の版を書く。
2. **読み込み後の移行（B）は、`world.replace` の後に、版で一度だけ行う。** 版は `world.options.loadRepairs` に記録する（修復と同じ入れ物。名前は `<拡張>.<名前>`）。新しく生成した地図は、生成の時に今の版を記録する。
3. **修復（C）は今の形（`LOAD_REPAIR_VERSIONS` と `loadRepairs`）のまま。** 版の無い修復（河川の繰り返しのセル、「空なら作る」）は、形で判定してよいと決めた物として一覧に残す。
4. **読む側（生成器・描画・編集・拡張・時間進行）は今の形を前提にする。** 古い形を `??` で補わない。読む側に移行を置かない。
5. **派生データ（D）と設定の取り込み（E）は移行と呼ばない。** 置き場も分ける。
6. **`.map` は今の P1・P2 のまま凍結する。** `auto-update.ts` に新しい区画を足さない。`.map` の読み込みは `.fmg` の本体の形の変換を通らないので、`.map` にしか無い古い形は P1・P2 で今の形にする。

### 4.2 本体の版の区画

[worldArchive.ts](../../src/runtime/worldArchive.ts) の P3 の3つを、版の区画の一覧（新設 `src/runtime/worldArchiveMigrations.ts`）へ移す。

```ts
interface ArchiveMigration {
  /** The archive schema version this step brings a document to. */
  readonly toVersion: number;
  readonly migrate: (document: Record<string, unknown>) => void;
}
```

- 今の3つは「版 2 まで」の区画に入れ、今と同じく形で判定する（版 2 の中で形が変わったため）。
- 次に本体の形を変える時に `WORLD_ARCHIVE_SCHEMA_VERSION` を 3 に上げ、区画を足す。それより後の区画は版で判定し、形で判定しない。
- 呼ぶのは `worldMigrationPipeline.migrate()` の1か所だけにする（復号の中の呼び出しを外す）。ブラウザと Node の `SimulationHost.loadArchive()` は同じ `decodeAndValidateWorldArchive()` を通るので、両方に効く。

### 4.3 拡張の保存データの版

- 保存の時、登録された拡張の保存データの版（`spec.schemaVersion`）を manifest に記録する（新しい項目 `extensionSchemaVersions`。記録の無い古い `.fmg` は全部 1 とみなす）。
- `worldMigrationPipeline.migrate()` で、登録された拡張の保存データにも `spec.migrate(fromVersion, slice)` を通す。今は opaque chunk の昇格の時だけ通している。
- 組み込みの拡張の型（[extensionStateSlices.ts](../../src/runtime/extensionStateSlices.ts) の `BUILTIN_STATE_SLICE_SPECS`）の `migrate` に、拡張の区画の一覧を渡す。区画の中身は拡張のフォルダに置く（例: `src/extensions/economy/archiveMigrations.ts`）。ホストは既に組み込みの拡張の検査の関数を import しているので、層の向きは変わらない。動的 ZIP の拡張は、自分の `registerStateSlice()` で `migrate` を渡す（今の公開口のまま）。
- §3.1 の A のうち経済と人物の物（`migrateLegacyAnnualGateYears()`・`migrateAllLegacyClaims()`・`migrateDemonAges()`）を、経済と人物の版 2 の区画へ移す。

### 4.4 読み込み後の移行の一覧

経済の `fmg:world-loaded` の中の B を、1つの一覧（版を持つ）にする。

```ts
interface LoadedWorldMigration {
  readonly id: string;       // stored in world.options.loadRepairs, e.g. "economy.goodsCatalog"
  readonly version: number;
  readonly run: () => boolean; // true when something was rewritten
}
```

- 商品の一覧の移行 61 個は、今の `GOODS_CATALOG_MIGRATIONS` の順のまま、1つの id（`economy.goodsCatalog`）の版 1 にまとめる。次に商品の移行を足す時は、版を 2 に上げて、版 1 の地図にだけ足した分を流す。
- 生成した地図は、経済の生成の終わりに全部の id を今の版で記録する。
- `.map` の読み込みで `fmg:map-layers-reinitialized` と `fmg:world-loaded` の両方で走っている物は、`fmg:world-loaded` の1回にする。

### 4.5 読む側の補いを外す

| 物 | 移す先 |
| --- | --- |
| `getCharacters()` の `migrateDemonAges()` | 人物の版 2 の区画（§4.3） |
| `getPersistedGateYears()` の `migrateLegacyAnnualGateYears()` | 経済の版 2 の区画（§4.3） |
| 月の食料の決済の `migrateLegacyGrainInventory()` | §4.4 の一覧 |
| 市場の画面の `migrateLegacyPlayerGrainInventory()` | §4.4 の一覧 |
| 月の塩の決済の `migrateSaltworksOwnership()` | `owner` の補いは §4.4 の一覧。`settlementOwner` を付ける処理は名前を変えて決済に残す |
| `normalizeLoadedWorld()` の設定の整え（`?? initialPolityScope` など） | 消す（P3 で今の形になっている）。`optionsStore` への写しは U5 で扱う |

## 5. シミュレーションへの影響

| 変更 | 効きうる所 | 確かめ方 |
| --- | --- | --- |
| 本体の区画化（§4.2） | なし（同じ関数を同じ順で、1回呼ぶだけになる） | 古い `.fmg` を読んだ後の世界のハッシュ |
| 拡張の版の記録（§4.3） | 保存の manifest が変わる。古いコードは新しい項目を読み飛ばす | 保存→再読み込みの一致（`reloadReproducibility.node.test.ts`） |
| A を `world.replace` の前へ（§4.3） | 移す前は `world.replace` の後や読むたびに走っていた。形で判定する冪等な物なので、結果は同じはず | 古い `.fmg` を読んだ後の世界のハッシュと、30日の golden |
| B を版で一度だけに（§4.4） | 今は読み込みのたびに走る。古い形の無い地図で何かを書き換えている移行があれば、止めると結果が変わる | 61 個のそれぞれが、今の地図で `false` を返すことを先に確かめる |
| 読む側の補いを外す（§4.5） | 月の決済の中で走っていた物が、読み込みの時だけになる。時間進行の中で古い形が新しく生まれないことが前提 | `migrateSaltworksOwnership()` のように、時間進行の中の物にも効いている物を分けてから移す。365日の golden |

古い `.fmg` の固定データには、`docs/analytics/inputs/` の 2026-10-23・10-29 の4つと `tests/fixtures/` の2つを使う。どれも P3 の古い形（バイオームの一覧の前、森林の蓄積の前）より新しいかもしれないので、§7 の M1 で、どの移行が実際に動くかを先に記録する。

## 6. 決めたこと（2026-12-06、5つとも推奨のとおり）

1. **`.fmg` の本体の版。** 次に本体の形を変える時に `WORLD_ARCHIVE_SCHEMA_VERSION` を上げるか（古いコードは新しい `.fmg` を「Unsupported archive schema」で開けなくなる）、manifest に別の移行の版を足すか（古いコードでも開けるが、知らない形のまま読む）。**推奨: 上げる。** 知らない形を黙って読むほうが、続きの世界を壊しやすい。
2. **`auto-update.ts` の扱い。** 計画書の U7 は「形の変換は `io/auto-update.ts` の版の区画に置く」としたが、`VERSION` が変わらないので `.fmg` には使えない。`.map` 専用として凍結し、`.fmg` の移行は §4.2・§4.3 に置くか。**推奨: そうする。** 計画書の U7 の方式を読み替える。
3. **拡張の保存データの版の記録先。** manifest の新しい項目（§4.3）か、`simulation.json` の中か。**推奨: manifest。** opaque chunk の版も manifest にあり、読む場所がそろう。
4. **読み込み後の移行（B）を版で一度だけにするか。** 今のように毎回（冪等な作りを前提に）走らせるか。**推奨: 版で一度だけ。** 読む側が「古い形が来るかもしれない」と考えずに済み、読み込みも速くなる。ただし 61 個を点検してから。
5. **設定の取り込み（E）の置き場。** U7 で置き場を作るか、U5 第2段で作るか。**推奨: U7 では §3.1 の一覧に載せるだけにし、置き場は U5 第2段の設計書で決める。** 3区分のどこに入れるかで置き場が変わるため。

## 7. 段

| 段 | 中身 | 結果を変えるか |
| --- | --- | --- |
| M1 | 古い `.fmg` の固定データ6つを読み、どの移行・修復が実際に動くかを記録する（§5）。商品の一覧の移行 61 個が、今の地図で何もしないことも確かめる | 変えない（計測だけ） |
| M2 | 本体の区画化（§4.2）。`docs/this-project.md` に「移行」の節を書く | 変えない |
| M3 | 拡張の版の記録と、登録された拡張の保存データへの `migrate`（§4.3）。全部の版を 1 のまま入れる | 変えない |
| M4 | 経済と人物の A を版 2 の区画へ移す（§4.3、§4.5 の上の2つ） | 変えないはず（§5） |
| M5 | B の一覧と版（§4.4）、読む側の残りの補いを外す（§4.5） | 変えないはず（§5） |
| M6 | `normalizeLoadedWorld()` の設定の整えの重複を消す | 変えない |
| M7 | 検査の中の補い 10 か所（§9.3）を、生成と保存でその項目が必ずあることを確かめてから本体の区画へ移す | 変えないはず |

各段の完了条件は、計画書 §4 の共通の条件（`tsc`・`npm run lint`・関連するテスト・golden）と、§5 の確かめ方である。

## 8. M1 の結果（2026-12-06）

### 8.1 方法

移行と修復のそれぞれに、動いた（何かを書き換えた）時に名前を記録する一時的な計装を入れ、Node の `SimulationHost`（組み込みの拡張4つ）で固定データを読んだ。続けて同じ世界を保存し（30日進めた物と、進めない物）、もう一度読んで、2回目に動く物を記録した。計装はコミットしていない。

固定データ: `tests/fixtures/sim-golden.fmg`（2026-10-17）、`tests/fixtures/master-character-opening.fmg`（10-22）、`docs/analytics/inputs/salt-s0-aligned-20261023/` の2つ、`world-birth-20261029/world-102.fmg`、`wet-pastoral-birth-20261029/world-102.fmg`。

### 8.2 結果

| 固定データ | 1回目に動いた物 | 保存して2回目 |
| --- | --- | --- |
| `sim-golden.fmg` | 商品の一覧の移行 40、道路の作り直し、塩田の持ち主、債権の記録、`MetallurgWork` の2つ | なし（30日進めた後も） |
| `salt-s0-aligned` `province-101` | 商品 27、塩田の持ち主、債権の記録 | なし（30日進めた後も） |
| `salt-s0-aligned` `world-102` | 商品 27、塩田の持ち主、債権の記録 | なし |
| `world-birth` `world-102` | 商品 27、債権の記録 | なし（30日進めた後も） |
| `wet-pastoral-birth` `world-102` | 商品 27、債権の記録 | なし |
| `master-character-opening.fmg` | 商品 2（`migrateLiveCatsGood`・`migrateLiveDogsGood`）の後、3つ目で失敗（§8.3） | — |

- **本体の形の変換（P3）の3つ、`migrateLegacyAnnualGateYears()`・`migrateDemonAges()`・`migrateUnknownCharacterRaces()`、河川の繰り返しのセルの修復は、どの固定データでも動かなかった。** 固定データがそれらの形の変更より新しい。§5 の確かめ方のうち、これらの移行の前後の一致は、手持ちの固定データでは確かめられない。移す段（M2・M4・M5）では、古い形を作ったテストの入力で確かめる。
- **一度移行して保存した世界を読み直すと、どの移行も動かなかった。** 30日進めて保存した物も同じ。時間進行の中で古い形が新しく生まれる物は、この範囲では見つからなかった（`migrateSaltworksOwnership()` の `settlementOwner` は、30日の中で生産を始める塩田が無かっただけの可能性がある）。§6 の 4.（版で一度だけにする）の前提は、ここまでは成り立つ。
- golden の固定データ（`sim-golden.fmg`）は読み込みのたびに商品の移行 40 個が動く。golden の結果はこれらの移行の結果を含むので、§4.4 で移行の並びを変える時は golden で確かめられる。

### 8.3 気付いたこと（本書の範囲外）

- **`tests/fixtures/master-character-opening.fmg` を組み込みの拡張4つで読むと、`fmg:world-loaded` の経済の受け手が「Unknown ingredient Coal while migrating Coke」で失敗する。** `npm run sim -- tests/fixtures/master-character-opening.fmg` も、計装の無い今のコードで同じく失敗する（Node のプロセスが終わる）。この地図は経済の保存データの入れ物はあるが、経済を作る前（地図の準備の仕事の前）に保存した物で、商品の一覧が空（0 件）である。空の一覧に商品の一覧の移行が Cats・Dogs を足し、蒸気の産業の移行が原料の Coal を見つけられずに投げる。投げた後の受け手の残り（`Goods.sync()`、開発の見込み、「空なら作る」など）は走らない。経済の無い世界に移行を流していることが原因で、§4.4 の「生成した地図は今の版を記録する」と、経済をまだ作っていない世界を移行の対象から外すことで直る見込み。ブラウザでの動きは確かめていない。

## 9. M2 の結果（2026-12-06）

### 9.1 入れた物

- [worldArchiveMigrations.ts](../../src/runtime/worldArchiveMigrations.ts) を新設し、`worldArchive.ts` の `migrateWorldOptions()`・`migrateBiomeCatalog()`・`migrateForestDepletionToForestStock()` を中身を変えずに移した。区画は `toVersion` と、項目の有無で判定するかどうか（`shapeDetected`）を持つ。今の3つは `toVersion: 2`・`shapeDetected: true` の1つの区画に、今と同じ順で入れた。
- 復号（`ChunkedWorldCodecAdapter.decode()`）が manifest の `schemaVersion` を渡して `migrateArchiveDocument()` を1回呼ぶ。`worldMigrationPipeline.migrate()` の中の森林の蓄積の2回目の呼び出しは消した（復号の中で済んでいて、2回目は何もしていなかった）。復号は `decodeAndValidateWorldArchive()` を通らずに直接使う所（テスト・`scripts/`）もあるので、移行は復号の中に置いたままにした。
- `WORLD_ARCHIVE_SCHEMA_VERSION` は 2 のまま（形の変更はまだ無い）。上げる時に区画を足すことをコメントに書いた。
- [docs/this-project.md](../this-project.md) に「移行」の節を書いた（計画書 §6）。

### 9.2 確かめたこと

- `tsc`・`biome check`・`lint:architecture` が通った。`lint:sim-boundary` は通り、到達するモジュールは新しいファイルの分だけ増えた（934 → 935）。
- vitest: `worldArchive.test.ts`・`extensionStateSliceRegistry.test.ts`・`simulationRng.test.ts`（30 件）、`reloadReproducibility.node.test.ts`（4 件）が通った。
- golden: 変更の前のコードで作り直し（`test:sim-golden -- --update --env all`）、後のコードと比べた。ブラウザと Node の両方で 0・30・365日が一致した。作り直した golden はリポジトリの物と同じだった。ブラウザと Node の 0日・30日の `simulation.extensions.economy` の不一致は前のコードでも同じ（計画書 U10 の結果）。

### 9.3 分かったこと

- **検査（`assertValidWorldDocument()`）の中にも、古い保存に無い項目を補う所が 10 ある**（`simulation.populationLoss`・`funeral`・`navalTechBonus`・`technology`・`frontier`・`wilderness` とその `pestSuppressionByCell`・`rng`、`presentation.layerOrder`・`overlays`）。§3 の分類では A（形の変換）に当たる。検査は保存（`encode`）の時も通るので、移すと、今の世界にその項目が無い時に保存が失敗するようになりうる。M2 では移さず、§7 に段 M7 として足した。

## 10. M3 の結果（2026-12-06）

### 10.1 入れた物

- 保存の時、manifest に `extensionSchemaVersions`（登録された拡張の保存データの `spec.schemaVersion`）を書く。登録されていない拡張の分は opaque chunk に移るので載せない（`collectExtensionSchemaVersions()`）。
- 復号の時、本体の区画（M2）の後、検査の前に、登録された拡張の保存データへ `spec.migrate(fromVersion, slice)` を通す（`migrateRegisteredExtensionSlices()`、[extensionStateSliceRegistry.ts](../../src/runtime/extensionStateSliceRegistry.ts)）。記録の無い古い `.fmg` は版 1 とみなす。版が同じ物は呼ばない。保存した版が今の拡張の版より新しい物は、知らない形のまま読まずに失敗させる（§6 の 1. と同じ考え）。
- manifest の検査（`parseManifest()`）に、`extensionSchemaVersions` が正の整数の記録であることを足した。
- 組み込みの4つの版は 1 のまま。`migrate` は何もしない物のままなので、今の地図の結果は変わらない。経済・人物の版 2 の区画は M4 で足す。

### 10.2 確かめたこと

- `tsc`・`biome check`・`lint:sim-boundary`（935 モジュール、M2 と同じ）が通った。
- vitest: `worldArchive.test.ts`・`extensionStateSliceRegistry.test.ts`・`simulationRng.test.ts`・`extensionStateSlices.test.ts`（43 件）、`reloadReproducibility.node.test.ts`・`masterReference.node.test.ts`（8 件）が通った。`extensionStateSliceRegistry.test.ts` に、版の無い保存データが版 1 から移行されることと、新しい版を断ることのテストを足した。
- golden: M2 の前のコードで作った golden と、ブラウザと Node の両方で 0・30・365日が一致した。
- `npm run sim` で `province-101.fmg` を読んで保存すると、manifest に `{"characters":1,"economy":1,"nobility":1,"shipbuilding":1}` が書かれ、それを読み直して進められた。

## 11. M4 の結果（2026-12-06）

### 11.1 入れた物

- 経済の保存データの版を 2 にし、版 1 → 2 の区画を [economy/archiveMigrations.ts](../../src/extensions/economy/archiveMigrations.ts) に置いた。年次の判定の年（`<system>LastSettledYear` → `annualGateYears`、`migrateLegacyAnnualGateYears()`）と、市場の金庫の債権（別々の項目 → `claims`、`migrateLegacyClaims()`）の2つ。関数は `annualGates.ts`・`payables.ts` から中身を変えずに移し、元の場所から消した（`migrateAllLegacyClaims()` は使う所が無くなったので消した）。
- 人物の保存データの版を 2 にし、版 1 → 2 の区画を [characters/archiveMigrations.ts](../../src/extensions/characters/archiveMigrations.ts) に置いた。悪魔の年齢（`migrateDemonAges()`）。
- 組み込みの拡張の型（`BUILTIN_STATE_SLICE_SPECS`）の経済と人物の `migrate` を、上の区画に替えた。
- 読む側の補いを外した。
  - 経済の起動の時と、年次の判定を読むたびの `migrateLegacyAnnualGateYears()`。読む所は、`annualGateYears` が無ければ空の記録を作る（新しい世界の初期化。移行ではない）。
  - 経済の `fmg:world-loaded` と `fmg:map-layers-reinitialized` の `migrateAllLegacyClaims()`。
  - 人物の `getCharacters()` の `migrateDemonAges()`（読むたびに走っていた）。
- **`.map` の読み込みも同じ区画を通す。** `.map` は版を記録しないので、`io/load.ts` の取り込みの後、検査の前に、拡張の保存データを版 1 として `migrateRegisteredExtensionSlices()` に通す。§4.1 の 6.（`.map` は凍結）は「`auto-update.ts` に区画を足さない」の意味で、拡張の保存データの区画を `.map` と `.fmg` で共有することは妨げない。今の書き出しの `.map` も版 1 として通るので、版 2 の区画は項目の有無で判定する形のままにした（何度通しても今の形は変わらない）。

- **お金の書き込みの検査（`lint:money-writes`）に、移行の置き場を足した。** 市場の債権（`claims`）を書くのは `payables.ts` だけという規則で、`archiveMigrations.ts` の債権の移行が違反になった。移行を `payables.ts` に戻して import すると、ホストの保存データの型（`extensionStateSlices.ts`）→ 経済の区画 → `payables.ts` → 経済の文脈 → … の循環ができ、`payables.ts` から読み始めるテストが初期化の前の変数を読んで失敗した。そのため検査の規則に `migration`（古い保存の項目を今の形へ移すだけで、お金を作らない置き場）を足し、`economy/archiveMigrations.ts` を載せた。

### 11.2 確かめたこと

- `npm run lint`（Biome と `lint:legacy` の全部）と `tsc` が通った。`lint:sim-boundary` の到達するモジュールは 937（新しい2ファイルの分）。
- vitest: 区画と保存データの型（`extensionStateSliceRegistry`・`worldArchive`・`extensionStateSlices`・`economyContext`・`payables`・`characterAge`、51 件）、悪魔・人物・債権を扱うテスト（`demonInfiltration`・`appearance`・`advanceAge`・`demonExperience`・`personFactory`・`characterHealth`・`householdWealth`・`saltLogistics`・`lordsDues`）と `reloadReproducibility`・`masterReference`（188 件）が通った。版 1 の経済・人物の保存データが版 2 になるテストを足した。
- golden: M2 の前のコードで作った golden と、ブラウザと Node の両方で 0・30・365日が一致した。golden の固定データ（`sim-golden.fmg`）は M1 で債権の移行が動く地図なので、債権の移行を `world.replace` の後から復号の時へ移しても結果が同じことを含めて確かめられた。
- E2E は `.map` の読み込みの経路を変えたので `tests/e2e/load-map.spec.ts` だけを実行した（7 件）。変更の後で2回、前のコードで1回実行し、どれも 2 件が失敗した。失敗するテストは回ごとに違い（前のコードでは「correct SVG structure」「preserve state data」、後のコードでは「preserve burg data」「can generate a new map…」と「should load a saved map file」「can generate a new map…」）、変更の前から不安定である。`demo.map` は経済・人物の保存データを持たないので、`.map` での区画の動きはこの E2E では確かめられていない（単体のテストで確かめた）。

## 12. M5 の結果（2026-12-06）

### 12.1 入れた物

- 経済の読み込み後の移行の一覧（`ECONOMY_LOADED_WORLD_MIGRATIONS`）を [economy/loadedWorldMigrations.ts](../../src/extensions/economy/loadedWorldMigrations.ts) に置いた。5つで、版は全部 1。

  | id | 中身 | 前の置き場 |
  | --- | --- | --- |
  | `economy.saltworksOwnership` | 塩田の `owner` と、生産している塩田の `settlementOwner` の補い | `fmg:world-loaded`・`fmg:map-layers-reinitialized`・月の塩の決済 |
  | `economy.goodsCatalog` | 商品の一覧の移行 61 個（`GOODS_CATALOG_STEPS`、順は前のまま） | `fmg:world-loaded`・`fmg:map-layers-reinitialized` |
  | `economy.grainInventory` | 市場の穀物の在庫（`Grain` の合計）→ 小麦の在庫 | `FoodProduction.seedFoodLedgerBootstrap()` |
  | `economy.playerGrainInventory` | 人物の持つ `Grain` → 小麦 | 市場の画面を開く時（`openCharacterMarket()`） |
  | `economy.metallurgUnitScale` | `MetallurgWork` の道具と馬具の単位の2つ | `fmg:world-loaded`・拡張の登録の時 |

- `runLoadedWorldMigration()` は、世界が記録した版（`world.options.loadRepairs`）が古い時だけ走らせ、版を記録する。呼ぶ所は前と同じ位置のまま（商品の移行の後の `Goods.sync()`・値付け・開発の見込みの作り直しの順を変えない）。穀物の2つは、小麦を足す商品の移行の後に置いた。
- 新しく作った経済は、`generateEconomyBeforeProduction()` の `Goods.generate()` の直後に全部の版を記録する（`markLoadedWorldMigrationsCurrent()`）。新しい地図、経済の初期化、マスターの開始（同じ生成を worker で流す）の全部がここを通る。
- **経済をまだ作っていない世界（商品の一覧が空）では走らせず、版も記録しない。** §8.3 の `master-character-opening.fmg` の失敗はこれで直った（`npm run sim -- tests/fixtures/master-character-opening.fmg` が読み込める）。後で経済を作る時に、生成が版を記録する。
- `.map` の読み込みでは、`fmg:map-layers-reinitialized` で走らせて記録し、続く `fmg:world-loaded` では走らない（§4.4 の「2回を1回に」）。走る位置を `fmg:world-loaded` だけにすると、`fmg:map-layers-reinitialized` の残りの処理（鉱山の付け直し、税率など）が古い商品の一覧で走るので、先に走る方で1回にした。
- 読む側の補いを外した（§4.5 の下の3つ）。
  - 市場の画面の `migrateLegacyPlayerGrainInventory()`。
  - `seedFoodLedgerBootstrap()` の `migrateLegacyGrainInventory()`。§4.5 は「月の食料の決済」と書いたが、実際に呼んでいたのは `seedFoodLedgerBootstrap()`（生成、生産の作り直しの命令、地図のある時の拡張の登録）で、読み込みでは走っていなかった。読み込みの一覧に入れたので、古い保存の穀物の在庫は読み込みの時に小麦になる。
  - 月の塩の決済の `migrateSaltworksOwnership()`。§4.5 は「`settlementOwner` を付ける処理は名前を変えて決済に残す」としたが、同じ決済の中で生産の見込み（`createSaltProductionBudget().capacity()`）が全部の塩田の `settlementOwner` を書き直し、その前に読む所は無かった。決済に残す処理は要らないので、全部を消した。`owner` は塩田を作る所（2か所）が必ず付けるので、時間進行の中で欠けることは無い。

### 12.2 確かめたこと

- `npm run lint`（Biome と `lint:legacy` の全部）と `tsc` が通った。`lint:sim-boundary` の到達するモジュールは 938（新しいファイルの分）。
- vitest: `saltLogistics`・`playerCommerce`・`stapleCropInventory`・`foodProduction`・`metallurgWork`（98 件）、`foodLedgerLifecycle.integration`・`characterMarket`（4 件）、`reloadReproducibility`・`masterReference`・`goldenParity`（jsdom・node）・`monthlySettlement`（17 件）が通った。`saltLogistics.test.ts` に、移行が版で一度だけ走ることと、経済の無い世界を記録しないことのテストを足した。
- golden: ブラウザと Node の両方で、0・30・365日に `world.options` だけが変わった。前後のコードで保存した物を比べ、違いは `world.options.loadRepairs` に5つの id（版 1）が足されたことだけだった。ほかの区画（経済・人物・本体）は全部一致した。golden の固定データは M1 で商品の移行 40 個と塩田の持ち主が動く地図なので、版で一度だけにしても結果が同じことを含めて確かめられた。golden を作り直した（`test:sim-golden -- --update --env all`）。ブラウザと Node の 0日・30日の `simulation.extensions.economy` の不一致は前から同じ。
- 残り: §3.1 の B のうち `migrateUnknownCharacterRaces()`（P5・P2、人物の文化を読む）は経済の一覧の外で、§4.4 の対象にしていないので今のまま（毎回、形で判定）。

## 13. M6 の結果（2026-12-06）

### 13.1 入れた物

- `normalizeLoadedWorld()`（[loadedWorld.ts](../../src/simulation/loadedWorld.ts)）が UI の設定（`optionsStore`）へ写す4つ（`initialSettlementPattern`・`initialPolityRealmSize`・`frontierStartMode`・`frontierPolitySpacing`）の整えを消し、`world.options` の値をそのまま写すようにした。古い名前 `initialPolityScope` も読まない。
- 消してよい理由: `normalizeLoadedWorld()` を呼ぶのは `.fmg` の読み込み（ブラウザの `io/load.ts` と Node の `SimulationHost.loadArchive()`）だけで、どちらも復号の時に本体の区画（`migrateWorldOptions()`、M2）を通る。区画は版 1 と版 2 の全部で走り、4つを必ず今の形で書き、`initialPolityScope` を消す。
- `.map` の取り込み（`io/load.ts` の P2）の同じ整えは、§4.1 の 6.（`.map` は凍結）のとおり残した。`.map` は本体の区画を通らないので、そこが `.map` の形の変換に当たる。
- `world.options` の型では `initialPolityRealmSize` などが省略可のままなので、写す所で `!` を付けた。型を必須にするのは、生成の側で必ず書くことを確かめる M7 と同じ種類の作業なので、ここではしない。

### 13.2 確かめたこと

- `npm run lint`（Biome と `lint:legacy` の全部）と `tsc` が通った。
- vitest: `worldArchive.test.ts`（18 件）、`reloadReproducibility.node.test.ts`（4 件）が通った。`worldArchive.test.ts` に、版 2 の `.fmg` の `initialPolityScope` が復号で `initialPolityRealmSize` になり、4つがそろうことのテストを足した（版 1 は既存のテストで確かめている）。
- golden: Node で 0・30・365日が一致した（世界の中身は変えず、UI の設定へ写す所だけの変更）。
- 残り: `harbourQuayScope(worldContext.options)` も「保存に無ければ既定」の読む側の補いだが、生成器・描画など読む所が多く、設定の整えの重複ではないので M6 の範囲外とした。

## 14. M7 の結果（2026-12-06）

### 14.1 確かめたこと（移す前）

検査（`assertValidWorldDocument()`）は保存（`encode`）、`world.generate` の検査、`world.replace`、`.map` の取り込みでも通る。補いを外すと、その項目の無い文書はどこでも失敗するようになるので、生きた世界（保存と生成で検査される文書の元）に項目が必ずあることを先に確かめた。

- `SimulationContext` の型で、`rng`・`populationLoss`・`funeral`・`navalTechBonus`・`frontier`・`wilderness`・`technology` と、`funeral` の4つ・`frontier` の5つの記録・`wilderness.cullProjects` は必須。初期値（`simulationContext`）はどれも持ち、入れ替える所（生成の始め、時間の設定、各生成器の `reset`）は全部 `createEmpty*()` の作る完全な形を入れる。`.map` の取り込みはこれらを書き換えない。
- `wilderness.pestSuppressionByCell` だけ型が省略可だったが、作る所（`createEmptyWildernessEcologyState()`）は必ず入れていた。型を必須にした（`tsc` が通った。省略した値を作る所は無い）。
- `PresentationData` の `layerOrder`・`overlays` は型で必須で、`createPresentationData()` が必ず入れる。

### 14.2 入れた物

- 本体の版 2 の区画（[worldArchiveMigrations.ts](../../src/runtime/worldArchiveMigrations.ts)）に `fillStateAddedAfterFirstArchives()` を足した。§9.3 の 10 か所（`simulation.populationLoss`・`funeral`・`navalTechBonus`・`technology`・`frontier`・`wilderness` とその `pestSuppressionByCell`・`rng`、`presentation.layerOrder`・`overlays`）に加え、検査が同じく補っていた中の項目（`funeral` の `seeded`・`remainsByCell`・`pendingMaterialsByCell`・`raisedByCell`、`frontier` の `governanceByState`・`seaborneBeachheadsByState`・`resourceClaimsByCell`・`applicantPoolByState`・`incorporatedYearByCell`、`wilderness.cullProjects`）も、検査と同じ既定値で埋める。`frontier` は前と同じく `pack.cells.i` が型付き配列の時だけ、その長さで作る。
- 検査から補いを外し、無い時は失敗させる（`must be a record` など）。補いを持たなくなった関数は `assertAndNormalize*` から `assert*` に名前を変えた。`wilderness` の `pestSuppressionByCell` の値の整え（0〜1 に収め、0 を落とす）は補いではないので検査に残した（`assertAndNormalizeWilderness()`）。
- `world.replace` の `presentation.overlays ?? {}`・`layerOrder ?? []`（[worldRuntime.ts](../../src/runtime/worldRuntime.ts)）を外した。検査を通った文書は必ず持つ。
- テストで手作りの部分的な `SimulationContext` を保存・差し替えしていた物は、生きた世界と同じ項目を持たせる手助け（[fixtures/currentSimulationState.ts](../../src/runtime/fixtures/currentSimulationState.ts) の `withCurrentSimulationState()`）を通すようにした。古い形の `.fmg` を作るテストは、保存した ZIP の JSON から項目を消して作る（`rewriteArchiveJson()`。保存は検査するので、古い形を書けない）。

### 14.3 確かめたこと

- `npm run lint`（Biome と `lint:legacy` の全部）と `tsc` が通った。`lint:sim-boundary` は 938 モジュールで M5 と同じ。
- vitest: `src/runtime` の全部と、文書を作る `services` のテスト（`dualPortPlacement`・`foldedRiverPlacement`・`settlementStage4`・`worldLandEnvironment.archive`）、`nodeSmoke`（162 件、10 件は前から skip）、`reloadReproducibility`・`masterReference`・保存データの型の `simulation*State`・`threatCullEffects`（46 件）が通った。`worldArchive.test.ts` の古い形のテストを、ZIP から項目を消した `.fmg` を読んで全部が埋まることと、項目の無い文書の保存が失敗することを確かめる形に書き直した。
- golden: ブラウザと Node の両方で 0・30・365日が一致した（golden は M5 のまま）。
- M1 の固定データ6つを `npm run sim` で読み込めた。
- E2E `tests/e2e/load-map.spec.ts`（`.map` の取り込みは検査を通る）: 1回目は 1 件が時間切れ（M4 の記録と同じく前から不安定）、2回目は 7 件とも通った。検査の失敗（`Archive ... must be`）はどちらにも出ていない。

### 14.4 残っている読む側の補い

本書の段の範囲外で、次の読む側の補いが残る（§4.1 の 4. に当たる）。

- `ensureWildernessState()`（[threatCullEffects.ts](../../src/generators/threatCullEffects.ts)、呼ぶ所 7）の `wilderness`・`cullProjects`・`pestSuppressionByCell` の補い。
- `getFuneralState()`（[funeralRites.ts](../../src/generators/funeralRites.ts)）と `getState()`（[populationLossTracker.ts](../../src/generators/populationLossTracker.ts)）の補い。
- `harbourQuayScope()` の既定値（§13.2）。

