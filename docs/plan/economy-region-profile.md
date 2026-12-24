# 経済の校正を地域ごとに分ける（Economy Region Profile）

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-23 |
| 状態 | 2026-12-23、判断 1〜8 を全て案 A で確定（ユーザーの決定）。同日、段階 R0（§4.1）、R1（§5.1）、R2（§5.2）、R3（§5.3）、R4（§5.4）を実装。R5 は日本の値を入れる時に行う。§7.1 の判断 9〜11 も案 A で確定（同日、ユーザーの決定） |
| きっかけ | 実在地形 `japan` と日本の戦国時代で経済の校正を始める前に、日本の値がヨーロッパの1300年の校正（[economy-calibration-standard.md](economy-calibration-standard.md)）へ混ざらないかを確かめた。混ざる経路が複数あった（§2） |
| 範囲 | 値を地域ごとに分ける仕組みと、ヨーロッパが変わらないことの確かめ方。日本の値そのもの（史料・数字）は扱わず、別の設計書にする |
| 関連 | [sheep-target-setting.md](sheep-target-setting.md) §19（経済プリセット）、[crop-acreage-shares.md](crop-acreage-shares.md)、[load-migration.md](load-migration.md)、[options-three-sections.md](options-three-sections.md) |

## 1. 目標

1. 地図ごとに「どの地域・年代の校正で動くか」を1つ持つ。この文書では経済の地域（`economyRegionProfile`、新設）と呼ぶ。
2. 日本の値を足しても、ヨーロッパの地図の結果は変わらない。新しい地図も、保存した地図も同じ。
3. 日本の側は、ヨーロッパと違う値だけを書く。

扱わないこと:

- 1枚の地図に複数の地域を混ぜること（`east-asia` の地図で国ごとに校正を変えるなど）。地域は地図に1つとする。
- 文化の系統（`civilizationTraditions.ts` の `japanese`）から決まる信仰・城・火薬の技術。すでに分かれているので触らない。
- CE・RE の描画。

## 2. 今の状態

### 2.1 切り替えに見えるが、足りないもの

| 仕組み | できること | 足りないこと |
| --- | --- | --- |
| 経済プリセット（[economyPresets.ts](../../src/simulation/economyPresets.ts)） | `standard`・`england_1300`・`england_1600`・`closed_market` を選ぶ | 変わるのは市場の設定（`fmg-market-settings`）271項目のうち24項目。品物の値・需要の表・作付けは変わらない |
| 資料の時期（`fmg-economy-source-era`、既定 `c1300`） | `c1300`／`c1400` を選ぶ | 町の雇用の比較の表示にだけ使う |
| 時代（`historicalPeriod`、新しい地図の既定 `lateMedieval`） | 技術と、時代別の表の行を選ぶ | 地域の区別が無い。`lateMedieval` は1300〜1500年なので、1300年のヨーロッパと戦国の初めが同じ行になる |
| 生物群系の地域（`biomeRegionProfile`、既定 `global`） | 森や湿地の割合を変える | 経済の値には使わない |

### 2.2 混ざる経路

「試験」は2026-12-23に一時的な試験で確かめたもの、「コード」はコードを読んで確かめたもの。

| # | 経路 | 確かめ方 |
| --- | --- | --- |
| L1 | 品物の表 `GOODS_DATA`（[goods-generator.ts](../../src/extensions/economy/generators/goods-generator.ts)、227品）が全ての地図で共通。値やレシピを直すと、ヨーロッパの新しい地図も変わる | コード |
| L2 | 1人あたりの需要 `PER_PERSON_NEEDS`（[perPersonNeeds.ts](../../src/data/perPersonNeeds.ts)）が共通の定数。保存した地図も今のコードの値で動くので、ヨーロッパの保存した地図まで変わる | コード |
| L3 | 作付けの割合（[cropAcreageShares.ts](../../src/extensions/economy/generators/cropAcreageShares.ts) の `TABLE_BY_BAND`）を気候帯だけで選ぶ。日本でも `temperateWarm` のセルは北フランス、`temperateCool` はイングランドの表になり、表に無い米は植わらない。表に米を足すとヨーロッパも変わる | コード |
| L4 | 時代別の表（`HORSE_DRAUGHT_SHARE`・`TOWN_SOAP_PERIOD_SHARES`・`ADULT_FLEECE_KG` など）の行を直すと、同じ時代のヨーロッパも変わる | コード |
| L5 | プリセットが、自分の24項目のほかを元に戻さない。農村の年の労働日数（`ruralWorkDaysPerYear`、既定365）を345にしてから `england_1300` を選ぶと、345のまま `england_1300` と表示された | 試験 |
| L6 | 世界の設定を変えると、その値が実行環境（ブラウザ）にも残り、次の新しい地図の初めの値になる（[worldSettings.ts](../../src/simulation/worldSettings.ts) の `setItem`・`resetWorldSettingsFromHost`）。L5 の345と、`off` にした十分の一税（`harvestTithe`、既定 `on`）が、次の地図に入った | 試験 |
| L7 | 有効な品物を1つ足すだけで、資源の配置が変わる。`GoodsModule.generate()` が、有効な品物の並びを地図の乱数で並べ替えるため | コード |
| L8 | 保存した地図の移行（[loadedWorldMigrations.ts](../../src/extensions/economy/loadedWorldMigrations.ts)）が「値が前の既定と同じなら新しい値にする」。今後足す移行で、日本の値が偶然同じだと、ヨーロッパの値に書き換わる | コード |
| L9 | 市場の設定の控え（[marketSettings.ts](../../src/simulation/marketSettings.ts) の `cachedSettings`）が、保存した文字列だけを鍵にする。既定を地域ごとに変えると、続けて開いた別の地域の地図に前の地域の値が返りうる | コード |
| L10 | 新しい地図の設定へ切り替わる（`initSimulationClock`）前の段階が、直前に開いていた地図の市場の設定を読む。読むのは養える人数の計算（`generateSubsistenceCapacity`）の1か所で、今は設定で変わらない値だけを使うので、結果には出ていない（2026-12-23、R2 で見つけた） | 試験 |

L5 は、日本の値を足さなくても起きる不具合だった（R2 で直した）。

## 3. 経済の地域（`economyRegionProfile`）

### 3.1 値と置き場所

| 値 | 意味 |
| --- | --- |
| `europe1300` | 今の値の全て。既定 |
| `japanSengoku` | 日本の戦国時代 |

- 地図の設定 `world.options.economyRegionProfile` に保存し、`.fmg` に入れる。
- 値の無い地図（今までに保存した全ての地図）は `europe1300` と読む。知らない値も `europe1300` に直す（`settingsCatalog.ts` の `check`）。
- 選ぶのは Generation タブ。家畜・在庫・開始時のお金は地図を作る時に決まるので、**作った後は変えられない**。Simulation settings には今の値を表示だけする。
- 実在地形とは連動させない。`japan` の地形で `europe1300` も、架空の地形で `japanSengoku` も選べる。
- 時代（`historicalPeriod`）とも別に持つ。`japanSengoku` では `ageOfExploration`（1450〜1600年）を勧める。戦国（1467〜1590年ごろ）が全て入るため。

### 3.2 値の持ち方

地域ごとの差分を [economyRegionData.ts](../../src/simulation/economyRegionData.ts) の `ECONOMY_REGION_DATA` に置く（初めの案は `src/data/` だったが、市場の設定の型が `src/simulation/` にあるので移した）。下は全ての段階が終わった時の形で、項目は使う段階で足す。

```ts
interface EconomyRegionData {
  readonly id: EconomyRegionProfile;
  /** Overrides of DEFAULT_MARKET_SETTINGS. */
  readonly marketSettings: Partial<MarketSettings>;
  /** Overrides of PER_PERSON_NEEDS amounts. */
  readonly needs: Partial<Record<PerPersonNeedId, NeedOverride>>;
  /** Replaces TABLE_BY_BAND for the bands it lists. */
  readonly cropAcreage: Partial<Record<CropClimateBand, AcreageTable>>;
  readonly goods: {
    /** Value, recipe and coverage overrides by good name. */
    readonly overrides: Readonly<Record<string, GoodOverride>>;
    /** Goods only this region has. */
    readonly added: readonly GoodData[];
    /** Goods of the base catalogue this region does not make or want. */
    readonly disabled: readonly string[];
  };
}
```

- `europe1300` は全て空にする。今ある表と定数が、そのままヨーロッパの値である。**ヨーロッパの数字は動かさない**ので、書き写しの誤りが起きない。
- 読む側は、地域の差分を重ねた値を返す関数を1つ通す（例: `getPerPersonNeed("townAle")`）。計算の式の中に `if (japan)` を書かない。
- 日本の側に書いていない項目はヨーロッパの値になる。それが意図したものか分かるよう、日本の校正の表で「ヨーロッパのまま」と明記する。

### 3.3 読み方を変える所

| 対象 | 変え方 | ふさぐ経路 |
| --- | --- | --- |
| 1人あたりの需要 | `PER_PERSON_NEEDS.x.amount` の直接の参照を関数に替える。読み込み時に固定される定数（`HORSESHOE_LOTS_PER_HORSE`、`URBAN_MEAT_KG_PER_PERSON_YEAR`、`grainRation.ts` の `KCAL_PER_DAY`、`craftDemandCalibration.ts` の表など）は、使う時に計算する形にする | L2 |
| 作付け | `getRegionalCropShares()` に地域の表を渡す。日本の表の無い気候帯は、ヨーロッパの表でなく、史料の無い時の決まり（`getFallbackShares`）へ落とす | L3 |
| 品物 | `restoreDefaults()` と `getDefaultGood()` が、地域の差分を重ねた品物の表を返す。日本だけの品は、ヨーロッパの表に入れない | L1・L7 |
| 使わない品 | `isGoodEnabled()` が、地域の `disabled` を見る | L1 |
| 時代別の表 | 日本の値が要る表だけ、「地域 → 時代」の順で引く | L4 |
| 市場の設定 | 既定を `getDefaultMarketSettings()` で返す。`cachedSettings` の鍵に地域を足す | L9 |

品物の番号（`good.i`）は表の位置で決まる。日本だけの品は、共通の227品の後ろの番号にし、共通の表の途中には入れない。後で共通の品が増えると番号がずれるので、`isUnmodifiedDefault()` は番号でなく名前で引く形に直す。

### 3.4 設定とプリセット

- **プリセットを選んだ時**（L5）: 市場の設定の全項目を「地域の既定 ＋ プリセットの差分」に置き換える。表示の判定（`detectEconomyPreset`）も全項目で比べ、1つでも違えば `custom` とする。
- プリセットに地域を付け、今の地図の地域のものだけを選択肢に出す。
- **次の地図への引き継ぎ**（L6）: 実行環境に残す値を、地域ごとに別の鍵にする。`europe1300` は今の鍵のまま、日本は鍵に地域の名を付ける（例: `fmg-market-settings@japanSengoku`）。対象は `WORLD_SETTING_KEYS` の全て。

### 3.5 保存した地図の移行

- 品物の移行の段を、**形の移行**（品の追加・単位・タグ）と**値の移行**（`applyValueChanges` など、値段や量の直し）に分ける。値の移行は `europe1300` の地図だけで動かす（L8）。
- 日本の値の移行は、別の版（`economy.goodsCatalog.japanSengoku`）で数える。
- 今ある版1〜7は変えない。日本の地図は作った時に今の版で記録されるので、これらは動かない。

## 4. ヨーロッパが変わらないことの確かめ方

今のゴールデン試験（`npm run test:sim-golden`）は、保存した地図 `sim-golden.fmg` を読み込む。品物の値は地図の側に入っているので、`GOODS_DATA` や新しい地図の資源の配置が変わっても見つからない。次を足す。

| # | 試験 | 見るもの | 回す時 |
| --- | --- | --- | --- |
| G1 | 固定値の試験（Vitest） | `europe1300` の品物の表・需要・作付けの表・市場の設定の既定を並べ、記録した値と一致する | 毎回。軽い |
| G2 | 切り替えの試験（Vitest） | `japanSengoku` を読んだ後に `europe1300` を読むと、初めから `europe1300` を読んだ時と同じ値になる。控えの残り（L9）と、共通の表の書き換えを見つける | 毎回。軽い |
| G3 | 新しい地図の比較 | `npm run sim -- --generate` で、同じシードの小さな地図を変更の前後で作り、部分ごとのハッシュが一致する | 各段階の終わり |
| G4 | 進めた地図の比較 | G3 の地図を12か月進め、部分ごとのハッシュが一致する | §5 の R3・R4・R5 の終わり |

G1・G3・G4 の記録は、ヨーロッパの校正を意図して直した時だけ更新し、理由をコミットに書く。

### 4.1 R0 の実装（2026-12-23）

| 試験 | 場所 | 時間 |
| --- | --- | --- |
| G1 | [europeBaseline.test.ts](../../src/extensions/economy/europeBaseline.test.ts)。記録は `src/extensions/economy/__baselines__/europe-*.json`（品物・時代別の値・需要・職人の需要・作付け・時代別の表・市場の設定とプリセット）。更新は `vitest -u` | 約1秒 |
| G3・G4 | `npm run economy:baseline`（[economyBaseline.mts](../../scripts/economyBaseline.mts)）。記録は `src/simulation/__golden__/economy-europe.json`。更新は `-- --update`、違いを葉の単位で見る時は `-- --out <dir>` で `.fmg` を書き、`scripts/simGoldenDiff.mts` で比べる | 約15秒 |

G2 は、地域の設定ができる R1・R2 で作る。

- **地図**: 州の範囲（`mapScope: province`、500セル）の3枚。`highMedieval`（シード3101、緯度30）、`lateMedieval`（3102、緯度38、`prec` 50）、`ageOfExploration`（3103、緯度45、`prec` 50）。隊商の襲撃（`fmg-caravan-raids`）は `off`。
- **比べ方**: 生成の直後（G3）と12か月後（G4）を、経済の表ごと・設定の項目ごとのハッシュで比べる。新しく増えた項目は「added」と出すだけで、失敗にしない。
- **除いた物**: 時刻などで毎回変わる `mapId`・`mapHistory`・`bankRoutes`（計算にかかった時間を持つ）・`inputHash` と、`world.notes`（[advance-time-speed-20261212.md](../analytics/advance-time-speed-20261212.md) §4）。ほかは、同じコードの2回で12か月後まで一致した。
- **見つける力**: コードの複製に次の変更を1つずつ入れ、G1 と G3・G4 の両方が失敗することを確かめた。イングランドの作付けに米を足す、有効な品物を1つ足す（L7 が実際に起きることも確かめた）、町のエールの量を300 L から100 L にする。
- **見ていない所**:
  - 気候帯 `temperateWarm`（北フランスの表）と `continental`（ポーランドの表）は、試した州の地図に出なかった。この2つの表の値は G1 だけが見る。
  - 世界の範囲の地図と、遠い市場の間の交易は入らない。ワールドの地図は、メモリの上限1.5 GBでは生成の途中で落ちた。
  - 保存した地図の読み込みは、今のゴールデン試験が見る。

## 5. 実装の段階

どの段階も、ヨーロッパの結果を変えない。前の段階の試験が通ってから次へ進む。

| 段階 | 内容 | 終わりの条件 |
| --- | --- | --- |
| R0（済み） | G1 の試験と、G3・G4 の比較の基準を、コードを変える前に作る | 同じコードで2回比べて一致する |
| R1（済み） | `economyRegionProfile` の設定・保存・読み込み・Generation タブの選択。日本の表は空 | G1・G3。値の無い地図が `europe1300` と読まれる |
| R2（済み） | 市場の設定の既定、プリセット（L5）、実行環境の鍵（L6）、控え（L9） | G1・G2。L5・L6 の再発防止の試験 |
| R3（済み） | 1人あたりの需要と作付けの読み方 | G1〜G4 |
| R4（済み） | 品物の表・有効の判定・移行の分け方 | G1〜G4。日本だけの仮の品を足しても、ヨーロッパの資源の配置が変わらない |
| R5 | 残りの定数（§6）を、日本の値が決まった物から移す | 移すたびに G1・G3・G4 |

R1 から R4 の間、日本の表は空なので、`japanSengoku` を選んでもヨーロッパと同じ値で動く（作付けだけは R3 から違う。§5.3）。未完成と分かるよう、R4 が終わるまで選択肢に出さない。

### 5.1 R1 の実装（2026-12-23）

- 値の一覧・既定・選べる値: [economyRegion.ts](../../src/types/economyRegion.ts)。R4 が終わったら、`SELECTABLE_ECONOMY_REGION_PROFILES` に `japanSengoku` を足す。
- 地図の地域を読む関数: `getEconomyRegionProfile()`（[simulation/economyRegion.ts](../../src/simulation/economyRegion.ts)）。R2 からの読み分けは全てこれを通す。
- 選択は Generation タブの「経済の地域」、今の地図の値は Simulation settings の「経済・時代プリセット」の上に表示だけする。
- 今は Generation タブでも、生成の設定ファイルの読み込みでも、`europe1300` だけを受け付ける。`npm run sim -- --generate --settings` では `japanSengoku` を指定できる（開発用。値はまだヨーロッパと同じ）。
- 値の無い保存した地図には書き足さず、読む時に `europe1300` とみなす。知らない値は読み込みの時に `europe1300` に直す。
- ほかの生成の設定と同じく、Generation タブで選んでロックした地域は、次の地図を作る時にも使われる。日本の地図を読み込んだだけでは、次に作る地図の地域は変わらない。
- `npm run economy:baseline` は、`world.options.economyRegionProfile` が増えただけで、ほかは全て一致した。記録には増えた項目を足した。

### 5.2 R2 の実装（2026-12-23）

- **既定**: 今の地図の既定は `getDefaultMarketSettings()` で読む。`DEFAULT_MARKET_SETTINGS` はヨーロッパの値で、直接読むのは品物の表の船の値（`shipGoodValue`）だけが残る。これは R4 で直す。
- **控え**（L9）: `getMarketSettings()` の控えの鍵に地域を足した。同じ形の控えが主食の割り当て（`getGrainRation()`）にもあったので、設定そのものを鍵にした。
- **プリセット**（L5）: 選ぶと市場の設定の全項目が「地域の既定 ＋ プリセットの差分」になる。表示も全項目で比べるので、**プリセットの24項目のほかを変えてある地図は、これまでの `standard` などから `custom` の表示に変わる**。値は変わらない。
- 日本の地図用に `japan_sengoku` を足した。中身は地域の既定のままで、今はヨーロッパと同じ値になる。
- **実行環境の鍵**（L6）: `hostWorldSettingKey()`。日本の地図は `fmg-market-settings@japanSengoku` のように地域の名を付けた鍵を使う。`npm run sim` の `--settings` で日本の地図に設定を渡す時も、この鍵で書く。`--world-setting` は今までの鍵のままでよい。
- **切り替えの時期**（L10）: 新しい地図の設定への切り替えを、生成の準備（`prepareGeneration()`）でも行う。
- **試験**: G2 は [economyRegionSettings.test.ts](../../src/simulation/economyRegionSettings.test.ts)（日本の表に仮の値を入れて、地域を行き来する）。L5 は `economyPresets.test.ts`、L10 は `economyRegion.node.test.ts`。
- `npm run economy:baseline` は全て一致した。12か月を進める時間も変わらない（3回ずつ、前 約4.09秒・後 約4.10秒）。

### 5.3 R3 の実装（2026-12-23）

- **需要**: 今の地図の需要は `getPerPersonNeeds()`（[regionalNeeds.ts](../../src/simulation/regionalNeeds.ts)）で読む。`PER_PERSON_NEEDS` はヨーロッパの表で、需要の計算からは直接読まない。日本の値は `ECONOMY_REGION_DATA` の `needs` に、量・確かさ（`certainty`）・出典（`reference`）を組で書く。
- **需要から計算する値**: 読み込み時に固定されていた定数を、地域ごとに1回だけ計算する関数に替えた（`byRegionalNeeds()`）。主食の割り当て、エール・ワイン・果物・乳製品の量、薪、塩、肉、毛布、蹄鉄、職人の需要の表。
- **需要と市場の設定の連動**: 需要の表の `setting` に書いてある市場の設定は、日本の `needs` を書けば既定も同じ値になる（`getDefaultMarketSettings()`）。同じ値を2か所に書かない。`marketSettings` にも書いた時は、そちらを使う。
- **作付け**: `getRegionalCropShares()` が、地域の `cropAcreage` を使う。日本の表は空で置いたので、`japanSengoku` の地図は全ての気候帯で `getFallbackShares`（適した作物を点数の順に植える）になる。この決まりは醸造に使う麦を必ず1つ植えるので、日本の表を作る時に見直す。（2026-12-23、`cropAcreage` を `fieldCropping` に置き換え、日本の表を入れた。[staple-crops-japan.md](staple-crops-japan.md) §6.2）
- **試験**: [economyRegionTables.test.ts](../../src/extensions/economy/economyRegionTables.test.ts)（日本に仮の値を入れて、地域を行き来する）。
- `npm run economy:baseline` は全て一致した。12か月を進める時間も変わらない（3回ずつ、前 約4.18秒・後 約4.16秒）。`japanSengoku` の州の地図1枚が、12か月まで止まらずに動いた。

R3 で見つけた、日本ではまだヨーロッパの値のままの所:

- 鮮魚・乳・ぶどう・りんごなどの、品物の表に書いてある家の需要（`freshFood`）。品物の表と一緒に R4 で分ける。
- 養える人数の見積もり（`estimateCellFoodProduction`）が使う気候別の収量の表 `foodClimateCalibration.json`。ヨーロッパの作付けを焼き込んである。日本の作付けが決まってから、日本用に作る（§6）。（2026-12-23、作った。[staple-crops-japan.md](staple-crops-japan.md) §6.6）

### 5.4 R4 の実装（2026-12-23）

- **日本の品物の差分**: [regionGoods.ts](../../src/extensions/economy/generators/regionGoods.ts) の `REGION_GOODS`。`overrides`（共通の品の値・レシピなど）、`added`（日本だけの品）、`disabled`（使わない品）。`GOODS_DATA` はヨーロッパの表で、日本のために直さない。
- **日本だけの品**: 番号は共通の227品の後ろになる。貿易の見出し（`tradeHeading`）は品の行に書く。重さは `GOOD_MEASURES`、名前の訳は `i18n` に足す（名前で引くので、ヨーロッパには影響しない）。
- **使わない品**: 品物の表には残るが、`isGoodEnabled()` が常に使えないと答える。
- **家で食べる生の食べ物**: 乳・ぶどう・りんご・梨の量（`freshFood`）は、日本では日本の需要の表から計算する。`overrides` にも書いた時は、そちらを使う。
- **保存した地図の移行**: 今ある品物の移行（版1〜7）は、ヨーロッパの地図だけで動く。値の直し（`applyValueChanges`）は、これから足す物も日本の地図では動かない。
- **船の値**: `shipGoodValue` はヨーロッパの賃金から計算したまま。日本の船の値は `overrides` に書く。
- **選択肢**: Generation タブに「日本（戦国時代・未校正）」を出した。日本の表はまだ空なので、作付けのほかはヨーロッパの値で動く。
- **試験**: [regionGoods.test.ts](../../src/extensions/economy/regionGoods.test.ts)。コードの複製で、日本に品を1つ足し、値を2つ変え、3つを使わなくしても `npm run economy:baseline` が全て一致した。同じ複製の日本の地図では、足した品が作られ、使わない品の在庫は0だった。

## 6. 後から移す定数

コードの中に1300年ごろのイングランドなどの値を持ち、日本では見直しが要りそうな所。R5 の作業の一覧で、全てを移すとは限らない。

| 分野 | 主な場所 | 日本で違いそうな点 |
| --- | --- | --- |
| 製錬・木炭 | `smelterOperations.ts` | 砂鉄とたたらの、木炭と鉄の歩留まり |
| 馬の肉と死んだ牛馬 | `slaughter.ts` の `SLAUGHTER_FOOD_SPECIES` | 判断 11 |
| 役畜・家畜 | `livestockHerdTargetPolicy.ts`、`livestockBodyPolicy.ts` | 羊が無い、牛馬が役畜中心、肉と乳をほとんど使わない |
| 衣服 | `textileRecipeContracts.ts`、`ruralTextileChains.ts` | 毛でなく麻・木綿・絹 |
| 酒と水車 | `foodLots.ts`、`millCapacity.ts` | 麦のエールでなく米の酒、製粉より精米 |
| 主食の割り当て | `grainRation.ts` の、エールにする割合（0.1）とパン・エールに残る割合（0.8・0.3） | 米の精米の減りと、酒にする割合 |
| 気候別の収量の表 | `src/data/foodClimateCalibration.json`（`foodClimateCalibration.test.ts` で作る） | 作付けの表がヨーロッパのもの |
| 人の割合 | `NEEDS_ADULT_SHARE`、`NEEDS_HOUSEHOLD_PEOPLE`、衣服の子ども・貧しい家の割合 | 家の人数と年齢の割合 |
| 農作業の暦・労働 | `cropCalendars.ts`、`ruralOccupationAllocation.ts` | 田植え、二毛作、休みの日数 |
| 肥料と灰 | `hearthAsh.ts` ほか | 刈敷・草木灰・下肥 |
| 年貢・教会 | `lordsDues.ts`、`harvestTithe` の設定 | 十分の一税でなく年貢 |
| 貨幣 | `minting.ts`、`startMoney.ts` | 国の鋳造でなく輸入の銅銭、米での支払い |
| 建物の評価 | `houseEstimate.ts`、`townWallEstimate.ts`、`fortEstimate.ts` | 木造の町家、町の城壁が少ない、城の造り |

「日本で違いそうな点」は見当で、史料では確かめていない。日本の設計書で1つずつ確かめる。

## 7. 決めたこと

2026-12-23、全て案 A で確定した（ユーザーの決定）。

| # | 問い | 案 | 決定と理由 |
| --- | --- | --- | --- |
| 1 | 地域をどこに持つか | A: 地図の設定（`world.options`）。B: 世界の設定（`WORLD_SETTING_KEYS`）。C: 経済プリセットを広げる | **A**。家畜や在庫が作る時に決まるので、後から変えられない設定にする。B と C は途中で変えられ、次の地図へ引き継がれる |
| 2 | 実在地形 `japan` を選んだ時、地域を自動で変えるか | A: 変えない。B: `japanSengoku` にする | **A**。今 `japan` の地形で作られる地図の結果を変えない |
| 3 | 地域の値の名前 | A: `europe1300`・`japanSengoku`。B: `europe`・`japan` とし、年代は `historicalPeriod` で分ける | **A**。校正は地域と年代の組で行うため。後で江戸などを足す時も並べられる |
| 4 | 日本の側に無い項目 | A: ヨーロッパの値を使う。B: 全て書かせ、無ければエラー | **A**。1項目ずつ進められる。気候帯の作付けだけは §3.3 のとおり例外 |
| 5 | プリセットを選んだ時、24項目のほかの設定 | A: 地域の既定へ戻す。B: 残し、表示を `custom` にする | **A**。選んだ名前と中身が一致する。利用者が変えたほかの設定も戻るので、選択の説明に書く |
| 6 | 日本の地図で変えた設定を、次の日本の地図に引き継ぐか | A: 地域ごとの鍵で引き継ぐ。B: 引き継がない | **A**。ヨーロッパの今の動きと揃う |
| 7 | 定数をいつ移すか | A: 需要・作付け・品物・市場の設定を先に移し、残りは日本の値が決まった時に移す。B: 全て先に移す | **A**。使わない切り替えを増やさない |
| 8 | L5 を直す時期 | A: R2 で一緒に直す。B: 先に単独で直す | **A**。同じ所を2度直さずに済む |

### 7.1 鯨と馬

2026-12-23、全て案 A で確定した（ユーザーの決定）。未実装。

史料は [whale-horse-meat-20261223.md](../analytics/whale-horse-meat-20261223.md)。1300年ごろは西欧も鯨の脂身を食べていた。馬は、日本も西欧も普段は食べず、日本では籠城で食べた例がある。

| # | 問い | 案 | 決定と理由 |
| --- | --- | --- | --- |
| 9 | 日本の鯨をどう表すか | A: 1頭の鯨から肉と油の両方を取る。肉は贈り物・饗応の品（ぜいたく品）とし、暖かい岸にも出す。B: 今の `Whales` のまま、分布だけを変える | **A**。史料は贈り物と饗応の例が中心。同じ1樽を食料と油の両方に数える今の形も避けられる |
| 10 | ヨーロッパの鯨を変えるか | A: 変えない。B: 食料から外し、油だけにする | **A**。1300年の西欧は食べていた。油だけになるのは17世紀の後なので、変えるなら時代（`historicalPeriod`）で分ける。1300年の校正の後の課題とする |
| 11 | 馬の肉 | A: 普段は食べず、主食が大きく足りない時だけ食べる。日本と西欧で同じ仕組みを使い、食べ始める線を地域ごとに持つ。B: 日本では、戦で死んだ馬を普段から食べる。C: 馬は食べない（今のまま） | **A**。戦死した馬を普段から食べた史料は見つからず、中世の城館の研究は常習ではなかったとする。B の史料が見つかれば、線を変えて表せる |

判断 11 の仕組みは飢饉の計算に手を入れるので、品物の表とは別の設計書にする。

## 8. この後の作業

1. 日本の校正の基準を決める（[economy-calibration-standard-japan.md](economy-calibration-standard-japan.md)、2026-12-23 に作成、判断 1〜8 を案 A で確定）。基準の年、比べる指標、合格の幅、価値の物差し（小麦に代わる米と、銭との換算）を決める。[economy-calibration-standard.md](economy-calibration-standard.md) の日本版にあたる。
2. 米と作付け、需要、品物の値（鯨は判断 9）、貨幣と年貢の順に、日本の値を入れて計測する。
3. 飢えの時の馬の肉（判断 11）の設計書を作る。
