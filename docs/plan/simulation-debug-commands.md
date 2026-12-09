# シミュレーションのデバッグ命令の設計

## 状態

**実装中。** Phase D0（枠組み）・D1（host の命令）・D2（鉱床と鉱山）・D3（市場・国庫と運搬）は実装済み（2026-12-06、§13〜§16）。D4 以降はまだ。2026-12-06 に、外部のレビュー（Gemini）の指摘をコードで確かめて反映した（国庫の命令を Economy へ移す、デバッグの状態の置き場所、時間を進める段と結果の出力、`debug.find`、病気は一人に一つ、主食の穀倉、鉱床の近さ、調達の失敗の理由、既存の命令の `extensionId`、置き換えの取り消しなど）。

関連設計:

- [技術ツリーの表示と誤った知識の設計](./technology-tree-and-erroneous-knowledge.md) — 水銀療法の材料（§3.12「残ったこと」）。この設計のきっかけ
- [時間が進んだ後の再生成](./economy/regeneration-after-start.md) — 保存則を外す操作をまとめる God mode（§6）と、その印（§3.7）
- [技術の維持と退行](./technology-maintenance-regression.md) — 「段階は下げない」という不変条件。デバッグ命令はこれを守らない（§3）
- [Advance Time の経済処理](./economy/advance-time-economy-pipeline.md) — 在庫とお金の書き込みを台帳に出す関数（`stockMoves.ts`・`accounts.ts`）
- [シミュレーション・コアの分離](./simulation-core-separation.md) — UI はコアを読み、命令（`dispatchExtensionCommand`）で書く

---

## 1. 要約

確かめたい場面を、地図を作り直さずに、その場で組み立てられるようにする。そのために、世界の値を一つずつ直に変える命令（デバッグ命令）をそろえる。

- **制限は掛けない。** 技術の段階を下げる、保存則を破って物を湧かせる、近さの条件を無視して鉱山を開く、といったことを全てできるようにする（§3、2026-12-06 決定）。ただし技術の前提のつながりだけは守る。欲しい技術を設定すると、その前提の技術も全て解放され、技術を下げると、それを前提とする技術も下がる（§3.2）。
- **一度書くか、固定するか**を命令ごとに選べる。シミュレーションが毎月計算し直す値（鉱山の労働者など）は、固定しなければ次の計算で戻るためである。
- 命令を並べた JSON を、ブラウザと `npm run sim` の両方から流せるようにし、同じ場面を何度でも作れるようにする（§6）。
- 命令を使った地図には印を残し、計測の時に見分けられるようにする（§8）。

最初の使い道は、辰砂の鉱山から梅毒の水銀療法までの流れを確かめること（§7）。

---

## 2. 背景

水銀療法の材料（Phase 4）をブラウザで確かめた時、次のことが起きた（[technology-tree-and-erroneous-knowledge.md](./technology-tree-and-erroneous-knowledge.md) §3.12）。

- 地図の辰砂の鉱床2つが道・川・港から遠く（近さ `accessibility` 0.35）、生成の時に鉱山が開かなかった。生成の時に開くのは0.5以上である。
- 既存の探鉱の命令（`economy.mines.prospect`）で開いても、辰砂は鉱山の市場に溜まるだけで、ほかの市場へは運ばれなかった。
- 薬学の人物が、3年の間に一人もいなかった。

流れの一つ一つのつなぎ目を確かめるには、「ここに辰砂の鉱山がある」「この国は水銀療法を採用している」「この人物は梅毒にかかっている」という場面を直に作れれば早い。

今の命令は、編集の画面が使う形（Goods・市場の編集、人物の装備など）と、探鉱のような世界全体の操作に限られる。また、技術の段階は判定で上がるだけで、外から変える方法はテスト用の `setTechnologyProgressForTests()` しか無い。段階を下げられないと、段階の違う場面を試すたびに地図を最初から作り直すことになる。

---

## 3. 方針

### 3.1 制限を掛けない

デバッグ命令では、次のことを守らない。

| 普段守ること | デバッグ命令での扱い |
| --- | --- |
| 技術の段階は下げない（`advanceStage()`） | 下げられる。どの段階にも直に設定できる |
| 物とお金の保存則 | 湧かせる・消すことができる。台帳には、普段とは別の出どころ `debug` として出す（§8） |
| 鉱山は近さ0.35以上の発見済みの鉱床にだけ開く | どの鉱床にも開ける |
| 調達は国庫と外国から買う方針の範囲で | 国庫と方針を無視できる |
| 病気は乱数でかかる | 人物に直に付けられる |

ただし、**データの形は壊さない。** 存在しない ID や、型に合わない値は受け付けない。命令の後の世界は、セーブの検査（`extensionStateSlices.ts` など）をそのまま通る。中身の辻褄（鉱床の無い所の鉱山、在庫と取引の記録の食い違いなど）は問わない。ただし技術の前提のつながりは守る（§3.2）。

### 3.2 技術の前提のつながりは守る

前提の技術を飛ばすことはできない（2026-12-06 決定）。前提より進んだ技術を持つセーブは普段の進行では生まれず、そのセーブで各システムがどう動くかを全て見直すことになるためである。

守る規則は、普段の判定（`prerequisitesMet()`）と同じ「`locked` より上の技術は、前提の技術が全て `adopted` 以上」である。

- **上げる時**: 欲しい技術を設定すると、前提の技術を、前提の前提までさかのぼって全て `adopted` 以上にする。すでに `adopted` / `diffused` の前提はそのまま。前提を一つずつ順に設定していってもよい。
- **下げる時**: 技術を `adopted` より下げると、それを前提とする技術を、後の後までたどって全て `locked` にする。
- 連鎖で変わった技術は、命令の結果に全て並べて返す。
- 世界の設定で外れている技術（誤った知識の設定（`fmg-technology-erroneous-knowledge`）がオフの時の四体液説など）は、普段の判定と同じく、その時の技術グラフ（`getActiveTechnologyDefinitions()`）の上でたどる。

### 3.3 一度書くか、固定するか

シミュレーションが毎回計算し直す値がある。

| 値 | 計算し直す所 |
| --- | --- |
| 鉱山の労働者（`MineOperation.workers`） | `basicEmployment.ts` が毎回上書きする。市場を移った鉱山（`reanchorOperations()`）は、0人なら要る人数を入れる |
| 鉱山の採掘 | 市場の値が値の0.3倍以下（`EXTRACTION_UNSOLD_PRICE_RATIO`）なら止まる |
| 国の人の交わり（`State.contactMobility`） | 毎年、時代と戦争から計算する |
| 国の医療の教え（`State.medicalDoctrine`） | 毎年、技術と実践の割合から計算する |

こうした値の命令には `pin`（固定）を持たせる。

- `pin: false`（既定）: 一度書くだけ。次の計算で、普段の規則の値に戻る。同じ値に前の固定があれば外す。
- `pin: true`: 固定の印を保存する。計算し直す所はその値を使う。固定は `debug.unpin` で外す。

固定の印の置き場所:

- host の値（人の交わり、医療の教え）の印は、host のデバッグの状態（`SimulationContext.debug.pins`、§8）に持つ。
- 拡張の値（鉱山の労働者、市場の値段）の印は、その拡張の slice の記録に省略可能な欄として持つ（例: `MineOperation.debugPin`）。拡張の slice の検査（`extensionStateSlices.ts`）に足す。拡張は、印を外す処理を host の `registerDebugUnpinHandler()` で、固定する命令の名前ごとに登録する（`debug.unpin` が呼ぶ）。
- 値を書く所は全て印を見る。鉱山の労働者なら `basicEmployment.ts` と `reanchorOperations()` の両方である。

印が無ければ普段どおり動くので、古いセーブはそのまま読める。

### 3.4 乱数を引かない

命令は、シミュレーションの乱数を引かない。値を選ぶ所（新しい鉱床の埋蔵量など）は、省略した時の既定値を決まった式で出す。命令の後も、時間を進めた時の乱数の並びは命令の前と変わらない。

### 3.5 時間は進めない

命令は世界の値を変えるだけで、日を進めない。年に一度の処理（`settleAnnualOnce`）を今すぐやり直したい時は、そのための命令を使う（§5.8）。

---

## 4. 命令の置き場所

- 命令の名前は `debug.<対象>.<動作>` とする（例: `debug.mines.open`）。
- 拡張の値を変える命令は、その拡張が自分の `extensionId` で登録する。拡張が無効なら命令も無い。
    - Economy: `debug.mineral.*`・`debug.mines.*`・`debug.markets.*`・`debug.trade.*`・`debug.procurement.*`・`debug.economy.*`
    - Characters: `debug.characters.*`
    - Nobility: `debug.war.*`・`debug.ruler.*`
    - Shipbuilding: `debug.hulls.*`
- host の値（技術の段階、国・町）を変える命令は、新しく `extensionId: "debug"` で登録する。host には今、命令の置き場所が無いためである。拡張の有効・無効とは関わらず、いつでもある。
- お金を動かす命令は、host には置かない。国庫を書く `setStateCash()` は Economy の `accounts.ts` にあり、`.treasury` への直の書き込みは `npm run lint:money-writes` が拒む。host が Economy の中を import すると、拡張の分離にも反する。国庫の命令は Economy の `debug.economy.setStateTreasury` とする（§5.5）。
- 普段の画面からは呼ばない。ブラウザでは `window.fmg.extensionAPI.dispatchExtensionCommand()` と、§6 の流し込みから使う。

---

## 5. 命令の一覧

引数の `good` は Good の名前か ID のどちらでも受ける。`year` を省いた時は、今のシミュレーションの年とする。

### 5.1 技術（host、`extensionId: "debug"`）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.technology.setStage` | `stateId`、`technologyId`、`stage`（`locked`〜`diffused`）、`year?` | 国の技術の段階を直に決める。上げるのも下げるのもできる。前提の技術と後の技術は §3.2 の通りに連鎖して変わる |
| `debug.technology.setDiffusion` | `stateId`、`technologyId`、`diffusion`（0〜1） | 広まり（`diffusion`）を決める。普段の進行と同じく `adopted` 以上の技術だけに書ける。ほかの段階では失敗する。段階は普段の規則に合わせ、1なら `diffused`、1未満なら `adopted` にする（連鎖は起きない） |
| `debug.technology.setAbandonment` | `stateId`、`technologyId`、`abandonment`（0〜1） | 誤った知識を捨てた割合（`abandonment`）を決める。`validity` が `erroneous` / `wrongButUseful` で、`locked` より上の技術だけに書ける。ほかでは失敗する |
| `debug.technology.setWorld` | `technologyId`、`stage` | すべての国に同じ段階を設定する。連鎖は国ごとに §3.2 の通り |

段階を下げた時の扱い:

- その段階より後の年（`demonstratedYear`・`adoptedYear` など）と、`supersededYear` を消す。`locked` にした時は `abandonment` も消す。`diffusion` は、`diffused` なら1、それ以外（`adopted` に入り直した時を含む）は0にする。
- 段階を設定した年は、`year` の値を、その段階に当たる年の欄に書く（`diffused` は `adoptedYear`）。それより前の段階の年の欄が空なら、同じ年で埋める。
- 置き換える知識（`supersededBy` の先）を、その `minimum` より下げた時は、置き換えられる側の `supersededYear` を消し、`abandonment` を0に戻す。置き換えがこの世界で起きなかったことにする。捨てた割合を残したい時は、続けて `debug.technology.setAbandonment` で書く。
- 段階の結果としてすでにできた物（工場、兵科、Good の一覧）は、命令では取り除かない。次の年の普段の処理が、新しい段階に従って扱う。そこで取り除かれない物は残る（§11 の決めること1）。

### 5.2 国・町（host、`extensionId: "debug"`）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.state.setContactMobility` | `stateId`、`value`、`pin?` | 人の交わりを決める |
| `debug.state.setMedicalDoctrine` | `stateId`、`shares`（`bloodletting` など）、`pin?` | 医療の教えの割合を決める |
| `debug.state.setForm` | `stateId`、`form`（`Monarchy` / `Republic` / `Union` / `Theocracy` / `Anarchy`）、`formName?` | 統治形態を決める（[famine-relief-and-discontent.md](famine-relief-and-discontent.md) P5。形態ごとの比較に要る国が無い地図のため）。国の編集の画面と同じく `form`・`formName`・`fullName` を書く。`formName` を省くと、形態が同じなら今の名を残し、変わるなら形態の普段の名（`Kingdom`・`Republic`・`Union`・`Theocracy`・`Council`）にする。正式名は `States.getFullName()` で作る。乱数は引かない。形態を読む所はすぐに新しい形態で動く。前の形態から作られた物（称号、領地）は作り直さず、普段の処理に任せる。前の形態と名を返す |
| `debug.burg.setPopulation` | `burgId`、`population` | 町の人口を決める。Burg Editor と同じ経路（`burgEditorActions.changePopulation`）で、`burg.population` を書いて人口構成（`demographics`）を町の種類の割合で作り直す。`pack.burgs[].population` は `SimulationContext.burgs[id].population` の写し（getter/setter、`simulationBurgState.ts`）なので、両方が揃う。`population` は `pack.burgs[].population` の単位（`debug.read` で見える値）で、人数ではない。結果に人数（`people`）も返す |

国庫の命令は Economy に置く（§4、§5.5）。

### 5.3 鉱床（Economy）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.mineral.addDeposit` | `cell`、`commodity`、`type?`、`richness?`、`depth?`、`reserveTons?`、`annualCapacityTons?`、`accessibility?`、`discovered?` | 鉱床を足し、その ID を返す。セルに鉱物の地区（`MineralDistrict`）が無ければ作る。省いた値は鉱物ごとの既定値から出す（`getDebugDepositDefaults()`。生成の地区の型と産出量の表を使い、豊かさの既定は3、深さは豊かさから生成と同じ規則、寿命は155年）。共に出る鉱物（辰砂なら無し、鉛なら銀・銅）も生成と同じく足す。`reserveTons`・`annualCapacityTons` は主の鉱物に掛かる。近さの既定は1、`discovered` の既定は `false` |
| `debug.mineral.updateDeposit` | `depositId`、変える欄 | 豊かさ・埋蔵量・年の産出量・近さ（`accessibility`）などを変える |
| `debug.mineral.discover` | `depositId` | 発見済みにする |
| `debug.mineral.removeDeposit` | `depositId` | 鉱床を取り除き、空になった地区も除く。鉱山は記録を残して止める（`active: false`）。鉱山の ID は配列の長さから振られ（`createOperation`）、蒸気機関の設置などが鉱山の ID を持つためである。製錬所は作り直す |

### 5.4 鉱山（Economy）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.mines.open` | `depositId`、`burgId?`、`marketId?` | 鉱床に鉱山を開き、その ID を返す。近さ・発見の条件を見ない。市場を省くと鉱床のセルを覆う市場、町を省くとその市場の最寄りの町を選ぶ。町か市場を書いた時は、印 `anchor` を付け、`reanchorOperations()` が市場を戻さないようにする（外すのは `debug.unpin` の `command: "debug.mines.open"`）。止まった鉱山のある鉱床では、新しく開かずにその鉱山を動かす。製錬所は作り直す |
| `debug.mines.close` | `mineId` | 鉱山を止める（`active: false`） |
| `debug.mines.update` | `mineId`、`workers?`、`drainage?`、`technology?`、`fuelAccess?`、`ignoreMarketPrice?`、`pin?` | 鉱山の値を決める。`ignoreMarketPrice` は、値崩れによる採掘の停止を外す |

- `pin: true` の時、`workers` は `basicEmployment.ts` も `reanchorOperations()` も上書きしない。0人の固定もできる。
- `ignoreMarketPrice` は、固定した時だけ意味を持つ。`pin: true` の無い `ignoreMarketPrice` は失敗にする。`pin: false` は `workers` と `ignoreMarketPrice` の印を外す。
- 固定した鉱山は、年の雇用の割り当て（`reconcileAnnualBasicEmploymentWorkers()`）から外れ、市場の成人を使わない。
- 印は `MineOperation.debugPin`（`workers`・`ignoreMarketPrice`・`anchor`、どれも真偽値）に持つ。
- **近さは探鉱で書き直されることがある。** 鉱山の無い発見済みの鉱床は、半年ごとの探鉱（`openDiscoveredAccessibleOperations()`）で近さを道・川・港から計算し直し、0.35以上なら鉱山が開く。既存の探鉱の命令（`economy.mines.prospect`）は、鉱山のある鉱床も含めて計算し直す。近さを保ちたい鉱床には、先に `debug.mines.open` で鉱山を開く。
- **近さは産出にも掛かる。** 採掘の割合（`getMineExtractionFactor()`）は鉱床の `accessibility` を掛けるので、近さの低い既存の鉱床に `debug.mines.open` で鉱山を開いても、ほとんど掘れない。そうした鉱床で掘らせる時は、`debug.mineral.updateDeposit` で `accessibility` も上げる。`debug.mineral.addDeposit` で足す鉱床は、既定で1である。

### 5.5 市場（Economy）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.markets.setStock` | `marketId`、`good`、`units`、`mode?`（`set` / `add`） | 在庫を決める、または足す。出どころ `debug` で台帳に出す |
| `debug.markets.setPrice` | `marketId`、`good`、`price`、`pin?` | 値段を決める |
| `debug.economy.setStateTreasury` | `stateId`、`amount`、`mode?`（`set` / `add`）、`pin?` | 国庫の額を決める、または足す。`setStateCash()` を出どころ `debug` で通す。`pin: true` は、その額を毎日の終わりと月の締めの後に書き戻す（`debugTreasuryPins`、[payment-verification-scenarios.md](payment-verification-scenarios.md) §11）。`debug.unpin` の `id` は国の ID |

主食（`stapleFood` / `stapleCrop`）の在庫の正本は市場の穀倉（`market.foodLedger`）で、`market.goods[id].stock` はその写しである。`debug.markets.setStock` は、主食なら `granaryMoves.ts` を通して穀倉を書き、写しも揃える。ほかの品は `stockMoves.ts` を通す。`market.goods[id].stock` だけを書くと、次の月の同期で戻り、在庫の検査に食い違い（`accountingGap`）が出るためである。

- **主食の `units` は穀倉の量**（`granaryStock()` の読み方。作物の区画のある穀倉は作物ごと、無い穀倉は主食（Grain）の集計）。作物の区画のある穀倉に Grain を書く、区画の無い穀倉に作物を書く、のように穀倉の帳簿と合わない品は失敗にする。足す分は最も新しい区画（age0）に品の値で入れ、輸出に回せる分（`exportable`）も増やす。減らす分は溢れ（overflow）から、次に古い区画から取る。蓄え（food reserve）は守らない。`adjustGranaryForDebug()`（`stapleCropInventory.ts`）が `trackGranary(ledger, "debug", …)` の中で書き、`syncStapleFoodMarketStock()` で写しを揃える。
- **値段の固定は書き戻しで行う。** 値段を書く所は20か所以上あり、行ごと置き換える所もあるので、全てに印を見させない。固定した値段は Economy の slice の `debugPricePins`（`marketId`・`goodId`・`price`）に持ち、月の決済の直後と、毎日の終わり（`registerDayFinalizer`）に書き戻す（`applyMarketPricePins()`）。その日の取引は、その日のうちに動いた値段を見る。外すのは `debug.unpin` の `{ command: "debug.markets.setPrice", id: { marketId, good } }`。
- **国庫の増減は外部との出入り。** `debug.economy.setStateTreasury` は `setStateCash()` で書き、同じ額を `postExternal()` で外部（`external`）に出す。国庫は0未満にできない。

### 5.5.1 凶作（Economy）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.climate.setDisaster` | `stateId`、`stage`（`calm` / `watch` / `active` / `severe` / `recovering`）、`shortfall`（0以上1未満）、`kind?`（`drought`（既定） / `coldHarvest` / `wetHarvest`）、`pin?` | 国の凶作の段と収穫の不足を決める（[famine-relief-and-discontent.md](famine-relief-and-discontent.md) §7、P0）。国の陸のセルの収穫の係数を `1 − shortfall` にし、段を `stage` にする。救済は普段の決まりで払う |

- **年の処理との関係。** 凶作の段と収穫の係数は、年に1回の `ClimateDisasters.settleAnnual()` が決める。印は Economy の slice の `debugDisasterPins` に持つ。
  - その年の処理がまだ走っていない時は、印を置き、次の年の処理がそれを使う。
  - その年の処理が済んでいる時は、その場で書き、年の残りの月の収穫に効く。救済は、その年に払った額を引いた残りだけ払う。
  - `pin: false`（既定）の印は、使った年の処理が外す。`pin: true` の印は、`debug.unpin`（`id` は国の ID）で外すまで、毎年の処理が使う。
- **天候の抽選は止めない。** 年の処理は、印のある国でも天候の抽選をそのまま行い、その国のセルの係数だけを置き換える。乱数の並びは変わらない。
| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.economy.setBurgDiscontent` | `discontent`（0〜100）、`burgId` か `stateId` のどちらか | 町の不満（`burg.discontent`）を書く（[famine-relief-and-discontent.md](famine-relief-and-discontent.md) P5）。`stateId` ならその国の町すべて。一度書くだけで固定しない。次の税の期からは普段の決まりで動く。強訴と一揆の段は書かない。段は普段の決まり（閾値を超えた月の数）で進み、強訴に入れば為政者が普段どおり応える。凶作を2年待たずに、強訴・一揆・離反の流れを見るために使う。書いた町の ID を返す |

- 場面のファイル: [famine-severe.json](../analytics/inputs/scenarios/famine-severe.json)（人口の多い国を `severe`・不足0.4に固定）、[famine-neighbors.json](../analytics/inputs/scenarios/famine-neighbors.json)（さらに隣の国を `active`・不足0.25に固定）。

### 5.6 運ぶ（Economy）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.procurement.order` | `stateId`、`destinationMarketId`、`good`、`units`、`sourceMarketId?`、`ignoreTreasury?`、`ignorePolicy?` | 戦略物資の調達（`StrategicProcurement`）に、新しい用途 `debug` で発注する。届く流れと、品の代金を売る市場の財布に払うこと（`payForProcurement()`、[unpaid-payments.md](unpaid-payments.md) §3.2）は造船・冶金職の発注と同じ |
| `debug.procurement.setPolicy` | `stateId`、`foreignProcurement` | 外国から買う方針（`domesticOnly` / `alliesAndNeutral` / `unrestricted`）を決める |
| `debug.trade.dispatch` | `fromMarketId`、`toMarketId`、`good`、`units`、`mode?`（`caravan` / `instant`） | 荷を運ぶ。`caravan` は隊商を出して、経路の日数をかけて届ける。`instant` はすぐに在庫を移す |

- **用途の値。** 発注の用途（`ProcurementOrderPurpose`、`strategicProcurementTypes.ts`）に `"debug"` を、取引の用途（`Deal.purpose`、`marketTypes.ts`）に `"debugProcurement"` を足す。
- **`ignoreTreasury`。** 国庫が足りない分を、出どころ `debug` で国庫に足してから、普段どおり払う。国庫をマイナスにはしない。売る市場の財布は普段どおり受け取るので、お金の流れは台帳で辿れる。
- **失敗の理由を返す。** 隊商は、経路が無い時だけでなく、次の時にも出ない（`Caravans.spawnStrategicProcurement()` が `null` を返す）。命令はどれで止まったかを返す。

| 理由 | 止まる所 |
| --- | --- |
| `noRoute` | 経路が無い、または距離が0 |
| `notDomestic` | 辺境（Frontier）の時、国内の組でない（`isDomesticTradePair`） |
| `notPermitted` | 日数・温度で運べない品（`isGoodTradePermitted`） |
| `noTransport` | 運ぶ手段が無い、足りない（`MerchantTransportAssets`） |
| `noSupply` | 出どころの市場に在庫が無い |
| `foreignPolicy` | 外国から買う方針で弾かれた（`ignorePolicy` で外せる） |

`debug.trade.dispatch` も同じ理由を返す。在庫が足りない時は、`units` を出どころの在庫までに減らす（湧かせたい時は先に `debug.markets.setStock`）。

- **失敗は命令の失敗として返す。** 世界を変えない命令は commit にならず結果が返らないので、理由はエラーの文に書く（`debug.procurement.order failed: noTransport (source market 2, route land+river)`）。経路の運び方（`land`・`river`・`sea`）も添える。場面のファイルでは、その段の `error` に出る。国庫が足りず `ignoreTreasury` も無い時の理由は `noTreasury`。
- **出どころの在庫は全て使える。** 普段の調達は出どころの在庫の2割を残す（`SUPPLIER_SAFETY_RESERVE_FACTOR`）が、命令は残さない。
- **`ignorePolicy`** は、外国から買う方針に加えて、敵国の禁輸と日数の上限（`maxProcurementDays`）も外す。方針の記録（`StrategicGoodsPolicy`）は作らない・変えない。
- **`ignoreTreasury`** の足し分は、隊商が出た後に国庫へ足す。出なかった時は、お金は動かない。
- **`debug.trade.dispatch` の `caravan`** は、用途 `debug` の発注（行き先の市場の国の名義）で隊商を出すが、お金は動かさない。外国の方針は見ない。
- **主食は運ばない。** 主食の市場の行は穀倉の写しで、行から引くと次の同期で戻る（物が湧く）ため、`debug.procurement.order` と `debug.trade.dispatch` は主食を拒む。

### 5.7 人物（Characters）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.characters.setAffliction` | `characterId`、`kind`、`severity`、`sinceYear?`、`treatment?` | 病気を決める。人物の病気（`Character.affliction`）は一人に一つなので、前の病気は上書きされる |
| `debug.characters.clearAffliction` | `characterId` | 病気を取り除く |
| `debug.characters.setHealth` | `characterId`、`health` | 健康を決める |
| `debug.characters.move` | `characterId`、`burgId` | 住む町を移す。`cell` と `state` を町に合わせる。国籍（`nationalityStateId`）は変えない。住む所の変化で、普段の転居と同じく失われる仕事の約束（`employmentCommitment`）は普段の転居の処理に従う（経路は D4 で特定する） |
| `debug.characters.create` | `burgId`、`age?`、`sex?`、`specializations?` | 人物を作り、その ID を返す。名前などを選ぶ所は、シミュレーションの乱数ではなく、命令の記録の番号から作った別の種で選ぶ（§3.4） |

専門（薬学 `learning.medicine.apothecary` など）は、既存の `setSpecializations` で付けられる。

### 5.8 年の処理と読み出し

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.economy.rerunAnnual` | `gate`（`ANNUAL_GATE` のキー） | その年の処理の済みの印を外す。次の日の処理で、もう一度走る |
| `debug.unpin` | `command`（固定した命令の名前）、`id`（国の ID など、その命令の対象） | §3.3 の固定を外す。値は次の計算で普段の規則に戻る。host が `extensionId: "debug"` で持つ |
| `debug.read` | `extensionId`、`slice` または `path`、`range?` | slice や `pack` の値を読んで返す。`path` は `pack`・`world`・`simulation` から始め、区切りごとに `$名前` を書ける（`pack.burgs.$port.name`）。無い値は失敗にする。世界は変えないので、命令の記録（§8）には残さない。型付き配列と、千を超える配列は、長さ・最小・最大だけを返す。中身が要る時は `range`（始まりと長さ）で切って読む |
| `debug.find` | `kind`、`where`、`order?` | 条件に合う物の ID を一つ返す（§6.2）。世界は変えない |

`debug.read` と `debug.find` は、命令（`dispatchExtensionCommand`）ではなく関数として呼ぶ。世界を変えない命令は commit にならず、`dispatchExtensionCommand` が結果を返さない（`null`）ためである。場面のファイルの中では、ほかの命令と同じ形で書ける。ブラウザでは `window.fmg.debug.read()` / `find()` でも呼べる。

---

### 5.9 船（Shipbuilding）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.hulls.remove` | `hullId` か `stateId` | 国の船を1隻、艦隊から外す（失った時と同じく消す）。`stateId` はその国の最も新しい船。国の造船所が艦隊の目標（`stateFleetTargets`）まで造り直す場面を作る（[shipyard-build-speed.md](shipyard-build-speed.md) §5.1） |
| `debug.fleet.setTarget` | `stateId`、`target` か `shortfall` | 国の艦隊の目標（`stateFleetTargets`）を `target` に、または今の国の船の数（`countStateFleet()`）＋`shortfall` にする。前の目標・新しい目標・今の船の数を返す。国の造船所の無い国は失敗にする（[payment-verification-scenarios.md](payment-verification-scenarios.md) §3.2） |

- 外せるのは国の船だけ。商会の船は Economy が隊商の荷で数えているので外さない。
- 外国への護衛の船（`duty: "overseas"`）は、Economy の遠征が数えているので拒む。
- 完成した船の数（`completedHulls`）と軍の艦隊の補正は戻さない。

### 5.10 戦と為政者（Nobility）

| 命令 | 引数 | すること |
| --- | --- | --- |
| `debug.war.start` | `attackerStateId`、`defenderStateId`、`targetBurgId?` | 2国を戦の最中（`isStateInActiveConflict()`）にする。外交を両方から `Enemy` にし、攻める国に、守る国の町を囲む戦の目標を緊張度100で置く（`committedMonth` は今の月）。町を省くと、攻める国の首都に最も近い守る国の町。`playerDirected` では、プレイヤーの承認（`startPlayerConflict()`）も置く。承認が無いと、計画が目標を捨てるためである。`autonomous` では、攻める国の兵が目標の町に向かった時から戦の最中になる（[war-status-review.md](war-status-review.md) §13）。平和モード（`conflictAutonomy` = `peace`）では失敗にする。前の外交の関係を返す（[war-status-review.md](war-status-review.md) §12） |
| `debug.war.end` | `attackerStateId`、`defenderStateId`、`relation?` | 2国の戦を終える。承認と、互いへの戦の目標（向かう兵の命令も）を `endPlayerConflict()` で取り除き、外交を両方から `relation`（既定 `Neutral`。`Enemy` は選べない）にする。どのモードでも使える。取り除いた目標の数を返す |

| `debug.ruler.setPersonality` | `stateId`、`personality`（`compassion`・`greed` など `CharacterPersonality` の欄の一部、0〜100） | 国の今の為政者（`getRulerId()` の生きている人物）の性格を書く（[famine-relief-and-discontent.md](famine-relief-and-discontent.md) P5。強訴への応えは為政者の慈悲で決まるため、同じ国で応える為政者と拒む為政者を比べる）。能力の写し（`abilityProfile.values`）にも同じ値を書く。固定しない。跡継ぎが立つと跡継ぎの性格になる（計測の道具 auditFamineRelief.mts は国ごとに毎月 `rulerCompassion` を出す）。為政者のいない国は失敗にする。前の値と人物の ID を返す |

- `debug.war.*`・`debug.ruler.*` の持ち主は Nobility（場面のファイルの持ち主の表 `DEBUG_COMMAND_OWNERS` に、2026-12-09 に足した。それまで `debug.war.*` は場面のファイルから `extensionId` を書かないと呼べなかった）。
- 目標は普段の戦の目標と同じく進む。兵が向かい、囲みか戦があれば続き、どちらも無ければ `fmg-war-goal-patience`（既定12か月）で諦める（[war-status-review.md](war-status-review.md) §5.2）。決まった期間だけ戦わせたい時は、`--then` などで `debug.war.end` を流す。

## 6. 場面を流し込む

命令を並べた JSON（以下、場面のファイル）を、順に流せるようにする。

```json
[
  { "command": "debug.technology.setStage", "payload": { "stateId": 3, "technologyId": "mercurialTherapy", "stage": "adopted" } },
  { "command": "debug.mineral.addDeposit", "payload": { "cell": 1234, "commodity": "cinnabar", "discovered": true }, "as": "cinnabar" },
  { "command": "debug.mines.open", "payload": { "depositId": "$cinnabar" }, "as": "mine" },
  { "command": "debug.mines.update", "payload": { "mineId": "$mine", "workers": 40, "ignoreMarketPrice": true, "pin": true } }
]
```

- `extensionId` は、`command` の名前から決める（§4）。`debug.` で始まらない既存の命令（`setSpecializations`、`economy.mines.prospect` など）を呼ぶ時は、`extensionId` を書く。書いた時は、名前から決めない。
- `as` を付けた命令は、返した ID をその名前で覚える。後の命令の引数の `"$名前"` を、その ID に置き換える。
- 途中の命令が失敗したら、そこで止め、何番目の命令がなぜ失敗したかを返す。それまでの命令は元に戻さない。

流し込む入口は二つある。

| 入口 | 形 |
| --- | --- |
| ブラウザ | `window.fmg.debug.run(commands)` |
| `npm run sim` | `--commands scenario.json`。地図を読んだ後に流す。場面のファイルが時間を進める段（§6.1）を持つ時は、その段で進める。`--days` などは、場面のファイルの後に足して進める |

各段の結果（返した ID、`debug.read` で読んだ値、失敗の理由）は、ブラウザでは `run()` が配列で返し、`npm run sim` では `--command-results results.ndjson` に一段一行で書く。

### 6.1 時間を進める段

場面のファイルには、命令のほかに、時間を進める段を書ける。

```json
{ "advance": { "years": 1 } }
```

`days` / `months` / `years` のどれかを取る。普段の Advance Time と同じ経路で進め、乱数も普段どおり引く。これで、§7 のように「場面を作る → 1年進める → 運ぶ → 1年進める → 読む」を一つのファイルに書ける。

### 6.2 地図の ID を条件で引く

命令の引数は地図の ID（`stateId`・`burgId`・`cell`・`characterId`）なので、そのままでは別の地図に使えない。`debug.find` で条件から ID を引き、`as` で名前を付けて後の命令に渡す。

| `kind` | 条件（`where`） | 順（`order`） | 持ち主 |
| --- | --- | --- | --- |
| `state` | `minBurgs`、`hasPort`、`neighborOf`、`notIn`、`form`（統治形態の名。`Monarchy` など）。Shipbuilding が `hasStateShipyard` を足す | `id`、`population`（多い順）、`area`（広い順） | host（D0）・Shipbuilding |
| `burg` | `state`、`port`、`capital`、`minPopulation`、`hasMarket`、`notIn`。Shipbuilding が `shipyard`（`"state"` / `"market"`）を足す | `id`、`population`（多い順） | host（D0）・Shipbuilding |
| `cell` | `state`、`land`（既定 `true`）、`hasBurg`、`notIn`。Economy が `hasDeposit` を足す | `id` | host（D0）・Economy（D2） |
| `deposit` | `commodity`、`primary`、`state`、`discovered`、`exhausted`、`hasMine`、`minAccessibility`、`notIn` | `id`、`richness`（豊かな順） | Economy（D2） |
| `mine` | `commodity`、`state`、`active`、`market`、`burg`、`notIn` | `id` | Economy（D2） |
| `market` | `state`、`burg`、`notIn`。Shipbuilding が `hasStateShipyard` を足す | `id` | host（D0）・Shipbuilding |
| `character` | 住む町・国、生きている成人、病気が無い、専門 | — | Characters（D4） |

- 拡張の記録を探す時は、その拡張が `registerDebugFinder()` で探す関数を登録する。人物は Characters の slice にあるので、D4 で Characters が登録する。ほかの持ち主の種類に条件を足す時は `registerDebugFindCondition()` を使う（Economy の `cell` の `hasDeposit`、Shipbuilding の造船所の条件）。
- 知らない条件の名前は失敗にする（書き違いで全てに合うことを防ぐ）。
- 選び方は決まった順（`order`、既定は ID の昇順）の最初の一つで、乱数は引かない。
- 合う物が無い時は失敗する。人物なら、続けて `debug.characters.create` で作れる（`"optional": true` を付けた段は、失敗しても次へ進む）。

これで、同じ場面のファイルを何枚もの地図で流し、結果を比べられる。

---

## 7. 例: 辰砂から水銀療法まで

確かめたいことは、次の流れである。

1. 辰砂の鉱山が辰砂を掘る。
2. 辰砂が別の国の市場へ運ばれる。
3. その国の薬種商が、梅毒の患者に辰砂で燻蒸する。
4. 次の年、その国の水銀の手に入りやすさ（`mercuryAvailability`）が上がる。
5. 薬学の人物の健康の上限が下がる。

場面のファイルの中身:

| # | 命令 | 目的 |
| --- | --- | --- |
| 0 | `debug.find`（国 A・国 B・国 B の港町・国 A の陸のセル・国 B の人物2人） | 場面に使う ID を引く（§6.2） |
| 1 | `debug.technology.setStage`（国 A と B、`mercurialTherapy`、`adopted`） | 両国で水銀療法を実践させる。前提の四体液説（`humoralTheory`）と薬種調合術（`apothecaryCompounding`）、その前提も連鎖して上がる |
| 2 | `debug.technology.setStage`（国 B、`germTheory`、`locked`） | 置き換える知識が無いことを確かにする。後のヒ素系化学療法（`arsenicalChemotherapy`）も連鎖して `locked` になる |
| 3 | `debug.burg.setPopulation`（国 B の港町、人口を大きく） | 梅毒の圧力を上げる |
| 4 | `debug.mineral.addDeposit`（国 A のセル、`cinnabar`、`discovered: true`） | 辰砂の鉱床を置く |
| 5 | `debug.mines.open` と `debug.mines.update`（`workers`、`ignoreMarketPrice`、`pin: true`） | 掘り続けさせる |
| 6 | `debug.procurement.setPolicy`（国 B、`alliesAndNeutral`） | 外国から買えるようにする |
| 7 | `setSpecializations`（`extensionId: "characters"`、国 B の人物に薬学） | 曝露を見る人物を置く |
| 8 | `debug.characters.setAffliction`（国 B の人物に `greatPox`） | 治療を受ける人物を置く |

その後、時間を進める段（§6.1）を挟み、次のどちらかで辰砂を国 B へ運ぶ。

- **商人の取引で運ばれるかを見る。** 何もしない。運ばれなければ、取引の側の課題（Phase 4 の「残ったこと」）がそのまま見える。
- **運ばれた後を確かめる。** `debug.procurement.order`（国 B の市場へ辰砂）か `debug.trade.dispatch` で運ぶ。

もう1年進めた後に、`debug.read` で次の値を読む。

- 国 B の水銀療法の材料の記録（`mercurialTherapySupply`）の、材料の足りた患者の数（`suppliedPatients`）。
- 国 B の `medicalDoctrine.mercurialTherapy`。
- 人物の健康と、病気の治療の欄。

---

## 8. 記録と見分け

- **置き場所。** host のデバッグの状態を、`SimulationContext` の省略可能な欄 `debug?: { log, pins }` に持つ。土地の利用（`landUse`）と同じ形の、host が持つ欄である。拡張の slice（`simulation.extensions.<id>`）には置かない。`extensionId: "debug"` は命令の名前の置き場所で、拡張ではないためである。D0 で、セーブの読み書きと、データの持ち主の一覧（`dataFieldOwnership.ts`）に足す。
- **命令の記録。** 世界を変えた命令は、`debug.log` に年・日・命令の名前・引数を一行ずつ足す。どの命令も host の `defineDebugCommand()`（[debugState.ts](/src/simulation/debug/debugState.ts)）で包んで登録し、包みが `changed: true` の時に記録する。拡張も、この関数を import して使う。`debug.read` と `debug.find` は世界を変えないので書かない。命令を使わない地図には、この欄は現れない。
- **God mode の印を兼ねる。** [regeneration-after-start.md](./economy/regeneration-after-start.md) §3.7 の God mode の印と同じ役を持つ。God mode を実装する時は、この記録に合わせる。
- **台帳。** 物とお金の増減は `stockMoves.ts`・`granaryMoves.ts`・`accounts.ts` を通し、出どころ `debug` で出す。在庫の検査（`stockMoves.node.test.ts`、物の収支の `accountingGap`）は、出どころを問わず「記録された増減と実際の増減の差」を見るので、出どころ `debug` で記録すれば食い違いにならない。お金は、湧かせた額を外部（`postExternal`）にも出し、口座の種類の合計が閉じるようにする（D3）。
- **計測。** `npm run sim` は、`debug.log` のある地図を読んだ時、そのことを出力の頭に書く。
- **設定オフの結果。** 命令を呼ばなければ何も変わらない。golden の一致（`goldenParity.node.test.ts`）は崩れない。

---

## 9. 検証

- 命令ごとに、値が変わることと、形を壊す入力を拒むことのテスト。
- `debug.technology.setStage` で上げると前提の技術が全て `adopted` 以上になり、下げると後の技術が `locked` になること。命令の後、全ての国の全ての技術で `prerequisitesMet()` の規則が成り立つこと。
- 下げた後、時間を進めても例外が出ず、普段の判定でまた上がれること。
- `pin` を付けた値が、計算し直す所で保たれ、`debug.unpin` の後に戻ること。
- 命令が乱数を引かないこと（命令の前後で乱数の状態が同じ）。
- 場面のファイル: `as` / `"$名前"` の置き換え、`extensionId` を書いた既存の命令、時間を進める段、途中の失敗の報告、`optional`。
- `debug.find` が決まった順で同じ ID を返すこと。
- `debug.markets.setStock` で主食を書いた後、次の月の同期で戻らず、在庫の検査に食い違いが出ないこと。
- `debug.procurement.order` が、隊商の出ない理由（§5.6 の表）を返すこと。
- 置き換える知識を下げた時、置き換えられる側の `supersededYear` と `abandonment` が消えること。
- §7 の場面を Node で流し、1年後に国 B の `suppliedPatients` が0より大きくなること（運ぶのは `debug.procurement.order`）。

---

## 10. 実装の順番

| Phase | 内容 | 依存 |
| --- | --- | --- |
| D0 | 枠組み。`SimulationContext.debug`（セーブ・`dataFieldOwnership.ts`）、`defineDebugCommand()`、出どころ `debug` の定数、場面のファイル（`window.fmg.debug.run`、`npm run sim -- --commands`・`--command-results`、時間を進める段）、`debug.read`・`debug.find`。**済み（2026-12-06、§13）** | なし |
| D1 | host の命令の登録（`extensionId: "debug"`）、技術（§5.1）と国・町（§5.2）。固定の印の仕組み。**済み（2026-12-06、§14）** | D0 |
| D2 | 鉱床と鉱山（§5.3・§5.4）。**済み（2026-12-06、§15）** | D1（固定の印） |
| D3 | 市場・国庫と運搬（§5.5・§5.6）、調達の用途 `debug` と失敗の理由。保存則の検査が出どころ `debug` を外部との出入りとして数えること（最初に物とお金を湧かせる Phase）。**済み（2026-12-06、§16）** | D0 |
| D4 | 人物（§5.7。作る命令を含む）、年の処理のやり直し（§5.8） | D0 |
| D5 | §7 の場面で、辰砂から水銀療法までを確かめる | D1〜D4 |

D1 だけでも、技術の段階を変えて試す場面に使える。

---

## 11. 決めること

1. **段階を下げた時、できた物を取り除くか。** 今の案（§5.1）は、命令では取り除かず、次の年の普段の処理に任せる。普段の処理が取り除かない物（工場、兵科など）は残る。D1 では取り除く指定（`removeDerived`）を足さなかった（§14）。できた物の多く（工場・鉱山の設備など）は拡張の slice にあり、host の命令からは触れないためである。要る時は、拡張ごとの取り除く命令（D2 以降）として足すかを決める。
2. **画面を作るか。** 今の案は、命令と場面のファイルだけで、画面を作らない。よく使う命令（技術の段階、在庫）を、技術ツリーの横の欄や市場の画面から呼べるようにするかを、D1〜D3 の後に決める。

---

## 12. 採らなかった案

- **前提の技術を飛ばして上げる・下げる指定（`cascade: "none"`）。** 前提より進んだ技術を持つセーブは普段の進行では生まれず、そのセーブで各システムがどう動くかを全て見直すことになる。前提のつながりは常に連鎖させる（2026-12-06、ユーザーの決定）。
- **普段の不変条件を守る、制限つきの命令。** 段階を下げられないと、段階の違う場面を試すたびに地図を最初から作り直すことになる。デバッグの用途では、全てのことを制限なくできるようにする（2026-12-06、ユーザーの決定）。
- **在庫を足す命令だけで済ませる。** 運搬を飛ばせば水銀療法の効果は確かめられるが、鉱山から隊商までの流れは確かめられない。鉱山・運搬の命令も持ち、在庫の命令は近道として併せて持つ。
- **確かめたい場面を含む地図を生成で作る。** 地図の生成は乱数で決まり、辰砂の鉱床の位置や、国の技術を狙って作れない。小さな地図（Map scope）は役に立つが、場面の細部は命令で作る。

---

## 13. Phase D0 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [debugState.ts](/src/simulation/debug/debugState.ts) | `SimulationContext.debug`（`log`）、`appendDebugLog()`、`defineDebugCommand()`、`DEBUG_EXTENSION_ID`（`"debug"`）、`DEBUG_LEDGER_CHANNEL`（`"debug"`）、セーブの検査 `assertValidDebugState()`、新しい地図で消す `resetDebugState()` |
| [debugRead.ts](/src/simulation/debug/debugRead.ts) | `debugRead()`。型付き配列と千を超える配列は長さ・最小・最大に縮める |
| [debugFind.ts](/src/simulation/debug/debugFind.ts) | `debugFind()`、`registerDebugFinder()`。host の `state`・`burg`・`cell`・`market` |
| [debugScenario.ts](/src/simulation/debug/debugScenario.ts) | `runDebugScenario()`。`as` / `"$名前"`、命令の持ち主（`DEBUG_COMMAND_OWNERS`）、時間を進める段、`optional` |
| [host.ts](/src/simulation/host.ts) | `SimulationHost.runDebugScenario()`。進めた後、経済の月の決済を待つ |
| [app.ts](/src/app.ts)・[fmg.d.ts](/src/types/fmg.d.ts) | `window.fmg.debug`（`run`・`read`・`find`） |
| [sim.mts](/scripts/sim.mts) | `--commands`・`--command-results`。命令の記録のある地図を読んだ時に知らせる。場面が失敗したら終了コード1 |
| [simulationContext.ts](/src/context/simulationContext.ts)・[worldArchive.ts](/src/runtime/worldArchive.ts)・[dataFieldOwnership.ts](/src/runtime/dataFieldOwnership.ts)・[timeEngine.ts](/src/generators/timeEngine.ts) | 欄の型、セーブの検査、データの持ち主（`simulation.debug`、topic `simulation.clock`）、新しい地図での消去 |

設計から変えたこと:

- **`debug.read` と `debug.find` は関数にした。** 世界を変えない命令は commit にならず、`dispatchExtensionCommand` が結果を返さないため（§5.8）。
- **記録は `SimulationExtensionAPI` の口でなく、命令を包む関数で取る。** `defineDebugCommand()` が、変化のあった命令だけを記録する。拡張は host の関数を直に import する（ほかの host の関数と同じ）。API を広げずに済み、記録し忘れも起きない。
- **host の命令の登録（`extensionId: "debug"`）は D1 へ移した。** D0 では、世界を変える命令が一つも無いためである。
- **出どころ `debug` は定数だけ。** 保存則の検査に組み込むのは、初めて物とお金を湧かせる D3 で行う。

確かめたこと:

- **命令を使わない地図は変わらない。** HEAD（117985baa）と D0 の作業で golden の地図を0日・30日・365日進め、節ごとの hash が全て一致した。golden の保存値（`__golden__/node.json`）との検査は HEAD でも失敗しており（0日目から `simulation.cells` などが違う）、D0 とは関わらない。
- **Node**（[debugScenario.node.test.ts](/src/simulation/debug/debugScenario.node.test.ts)）: golden の地図で、国を探す → 試しの命令で名前を変える → 2日進める → 読む → 町を探す、を流した。記録は1行で、セーブと読み込みの後も残った。
- **`npm run sim -- --commands`**: 港を持つ国 → その港町 → その市場を探し、3日進めて、`pack.burgs.$port` を読めた。
- **ブラウザ**（新しい地図、Economy と Characters あり）: `window.fmg.debug.run()` で港町を探し、1日進めて、`pack.burgs.$port.name` を読めた。まだ無い `debug.mines.open` は「登録されていない」で止まり、失敗の理由が返った。
- テスト（[debug.test.ts](/src/simulation/debug/debug.test.ts)）: 変化のあった命令だけの記録、名前の検査、セーブの検査、読み出しの縮め方と `range` と無い値、検索の条件・順・知らない条件・合う物の無い時・拡張の登録、場面の名前の置き換え・持ち主・`optional`・止まり方・進める段の検査。

---

## 14. Phase D1 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [debugTechnology.ts](/src/simulation/debug/debugTechnology.ts) | `debug.technology.setStage`・`setWorld`・`setDiffusion`・`setAbandonment`。§3.2 の連鎖（前提を `adopted` へ、後の技術を `locked` へ）と、置き換える知識を下げた時の `supersededYear`・`abandonment` の消去 |
| [hostDebugCommands.ts](/src/simulation/debug/hostDebugCommands.ts) | `debug.state.setContactMobility`・`setMedicalDoctrine`・`debug.burg.setPopulation`・`debug.unpin` と、host の命令の登録 `registerHostDebugCommands()` |
| [debugState.ts](/src/simulation/debug/debugState.ts) | 固定の印 `SimulationContext.debug.pins.states[id]`（`contactMobility`・`medicalDoctrine`）、`setStateDebugPin()`、印を外す処理の登録 `registerDebugUnpinHandler()`、セーブの検査 |
| [host.ts](/src/simulation/host.ts) | `createSimulationHost()` で host の命令を登録し、`dispose()` で外す |
| [technologyProgress.ts](/src/generators/technologyProgress.ts) | `writeStateMedicalDoctrines()` が、固定の印のある国では印の値を書く |
| [debugScenario.ts](/src/simulation/debug/debugScenario.ts) | `debug.unpin` の持ち主を `debug` に |

設計から変えたこと・決めたこと:

- **固定は誤った知識の設定に関わらず効く。** 誤った知識の設定（`fmg-technology-erroneous-knowledge`、新しい地図では `on`）が `off` の世界では、年の処理は人の交わりと医療の教えを消すが、固定した値は書く。人の交わりがあると、Characters は梅毒の判定を始める（§3.1 の「制限は掛けない」）。
- **`debug.unpin` の結果の topic は host の分だけ。** 拡張の値の固定を外す時の topic は、D2 で拡張の印を足す時に決める。
- **段階を下げた時にできた物は取り除かない**（§11 の1）。

確かめたこと:

- **前提の規則は、普段の世界でも全ては成り立っていない。** golden の地図は、読み込んだ時点で国1・2に17件の違反がある（`cornedPowder` が `blackPowder` 無しで上がっているなど）。開始時の段階の設定（`seedTechnologyStartProfile()`）が、火薬の伝統・海の補正（`applyGunpowderTraditionBias()`・`applyMaritimeStartBias()`）や時代の先端で、前提を見ずに段階を置くためである。誤った知識の設定を後からオンにした時も同じことが起きる（国2の `mercurialTherapy` が `apothecaryCompounding` 無しで置かれた）。§9 の「全ての国の全ての技術で成り立つこと」は、命令が新しい違反を増やさないことで確かめた。開始時の違反を直すかは別に決める。
- **Node**（[hostDebugCommands.node.test.ts](/src/simulation/debug/hostDebugCommands.node.test.ts)、golden の地図）: 水銀療法を上げると四体液説・薬種調合術が `adopted` 以上になる。細菌説を `locked` にするとヒ素系化学療法も `locked` になり、水銀療法の `supersededYear`・`abandonment` が消える。前提の無い段階・無い技術・Neutrals は拒む。乱数の状態は命令の前後で同じ。`basicMetallurgy` を全ての国で `known` に下げて1年進めても例外は無く、違反も増えない。固定した人の交わりは年の処理の後も、セーブと読み込みの後も残り、`debug.unpin` の後の年の処理で戻る。固定しない医療の教えは年の処理で戻る。町の人口は `SimulationContext.burgs` と人口構成に届く。
- **`npm run sim -- --commands`**: 人口の多い国で `overseasTradingPosts` を `adopted` にすると `fleetLogistics` も連鎖して上がり、人の交わり0.8の固定が1年後も残った。

---

## 15. Phase D2 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [mineDebugCommands.ts](/src/extensions/economy/debug/mineDebugCommands.ts) | `debug.mineral.addDeposit`・`updateDeposit`・`discover`・`removeDeposit`、`debug.mines.open`・`close`・`update`。印を外す処理（`debug.mines.update`・`debug.mines.open`）と、`debug.find` の `deposit`・`mine`・`cell` の `hasDeposit` |
| [mineralResources.ts](/src/extensions/economy/generators/mineralResources.ts) | 産出量の表を `BASE_ANNUAL_CAPACITY_TONS` として関数の外へ出し、`getDebugDepositDefaults()` を足した。生成の結果は変わらない |
| [mineralResourcesTypes.ts](/src/extensions/economy/generators/mineralResourcesTypes.ts) | `MineOperation.debugPin`（`MineDebugPin`） |
| [mineOperations.ts](/src/extensions/economy/generators/mineOperations.ts) | `openForDebug()`。`reanchorOperations()` は `anchor` の鉱山を動かさず、`workers` の固定を書き換えない。`produceMonth()` は `ignoreMarketPrice` の鉱山で値崩れの停止を外す |
| [basicEmployment.ts](/src/extensions/economy/generators/basicEmployment.ts) | 労働者を固定した鉱山を割り当てから外す |
| [extensionStateSlices.ts](/src/runtime/extensionStateSlices.ts) | `debugPin` のセーブの検査 |
| [debugFind.ts](/src/simulation/debug/debugFind.ts) | `registerDebugFindCondition()`（ほかの持ち主の種類に条件を足す） |
| [simulation.ts](/src/extensions/economy/simulation.ts) | Economy の登録と外し |

設計から変えたこと:

- **`debug.mineral.removeDeposit` は鉱山を消さず止める**（§5.3）。鉱山の ID は配列の長さ+1で振られ、蒸気機関の設置（`SteamInstallation.mineOperationId`）や研究の記録が鉱山の ID を持つ。鉱山を配列から抜くと、次に開く鉱山と ID が重なる。命令が足す鉱床・地区・鉱山の ID は、最大の ID+1 とした。
- **市場を書いて開いた鉱山には印 `anchor` を付ける**（§5.4）。付けないと、次の再配置（`reanchorOperations()`、探鉱の周期と月の決済で走る）で、鉱床のセルを覆う市場へ戻るためである。
- **`debug.find` に、拡張が条件を足す口を作った**（§6.2）。`cell` は host の種類なので、Economy は `registerDebugFinder()` ではなく `registerDebugFindCondition()` で `hasDeposit` を足す。

残ったこと:

- 取り除いた鉱床の鉱山に製錬所の在庫（`heldIngots`）があれば、製錬所を作り直す時に消える。D3 で、台帳には出さないと決めた（§16）。
- `debug.read` の `path` で配列を辿る時、区切りは ID ではなく配列の位置である（鉱山12は `mineOperations.11`）。`as` で受けた ID をそのまま `path` に書けない。ID で引く書き方を足すかは、D5 で §7 の場面を書く時に決める。

確かめたこと:

- **Node**（[mineDebugCommands.node.test.ts](/src/extensions/economy/debug/mineDebugCommands.node.test.ts)、golden の地図）: 人口の多い国の、町も鉱床も無いセルに鉄の鉱床を足し、鉱山を開いて労働者40人・`ignoreMarketPrice` で固定した。命令は乱数を引かない。1年後も40人のままで、埋蔵量が減った。セーブと読み込みの後も印は残り、`debug.unpin` の後の年の割り当てで人数が変わった。市場を書いて開いた石炭の鉱山は、2か月後も同じ市場にあった。鉱床を取り除くと、鉱山は止まった記録として残った。`pin` の無い `ignoreMarketPrice` と、知らない鉱物は拒んだ。
- 既存のテスト（`basicEmployment`・`mineOperations`・`mineralResources`・`smelterOperations`・`extensionStateSlices`・`debug.test.ts`）は変わらず通った。
- **`npm run sim -- --commands`**: §7 の前半。人口の多い国のセルに辰砂の鉱床（発見済み）を足し、鉱山を開いて固定すると、1年で辰砂を約6トン掘った（年の産出量15トン × 採掘の割合。燃料0.65・排水0.75が効く）。埋蔵量は2325トンから2319トンへ減り、市場4に届いた。

---

## 16. Phase D3 の結果（2026-12-06）

作ったもの:

| ファイル | 中身 |
| --- | --- |
| [marketDebugCommands.ts](/src/extensions/economy/debug/marketDebugCommands.ts) | `debug.markets.setStock`・`setPrice`、`debug.economy.setStateTreasury`、`debug.procurement.order`・`setPolicy`、`debug.trade.dispatch`。値段の固定 `debugPricePins` と書き戻し `applyMarketPricePins()`、値段の印を外す処理 |
| [stapleCropInventory.ts](/src/extensions/economy/generators/stapleCropInventory.ts) | `adjustGranaryForDebug()`（穀倉の足し引き、出どころ `debug`）。`lint:money-writes` の穀倉の書き込みの数を 27 → 30 にした（3行とも `trackGranary` の中） |
| [strategicProcurement.ts](/src/extensions/economy/generators/strategicProcurement.ts) | `debugDispatch()`（発注と運搬。支払いの有無だけが違う）、`setForeignProcurementForDebug()`。取引の用途 `debugProcurement` |
| [caravans.ts](/src/extensions/economy/generators/caravans.ts) | `spawnStrategicProcurementWithReason()`。`spawnStrategicProcurement()` はその隊商を返すだけにした（普段の動きは同じ） |
| [strategicProcurementTypes.ts](/src/extensions/economy/generators/strategicProcurementTypes.ts)・[marketTypes.ts](/src/extensions/economy/generators/marketTypes.ts) | 発注の用途 `debug`、取引の用途 `debugProcurement` |
| [simulation.ts](/src/extensions/economy/simulation.ts) | 登録と外し。月の決済の直後と日の終わりに `applyMarketPricePins()` |
| [extensionStateSlices.ts](/src/runtime/extensionStateSlices.ts) | `debugPricePins` のセーブの検査 |

設計から変えたこと・決めたこと（§5.5・§5.6 に書いた）:

- **値段の固定は書き戻し**にした。その日の取引は、その日に動いた値段を見る。
- **主食の `units` は穀倉の量**で、蓄えも削れる。
- **主食は運ばない**（`debug.procurement.order`・`debug.trade.dispatch`）。
- **失敗の理由はエラーの文**に書き、経路の運び方を添える。理由に `noTreasury` を足した。
- **取り除いた鉱床の製錬所の在庫は台帳に出さない**（§15 の残り）。製錬所の在庫は市場の在庫でも穀倉でもなく、在庫の検査の外にあるためである。
- **`debug.unpin` の topic は足さない**（§14 の残り）。印を外しても値は変わらず、次の計算で変わる時はその計算が topic を出す。

見つかったこと（普段の動き。この Phase では直していない）:

- **川の区間のある経路では、戦略物資の隊商が出ない。** golden の地図の市場2→1以外の組の一部は、経路に川（`river`）があり、出す市場に空いた川船（`river-barge`）が無いので、運べる容量が0になる（陸の荷車・荷馬車は空いている）。普段の造船用の発注（市場4→3、帆布）も同じ所で止まり、発注の記録には `noRoute`（`procureUnits()` が隊商の出ない理由を全て `noRoute` にする）と残る。調べた結果は下の「川の区間のある経路の調査」に書いた。
- **辰砂は陸の長い経路を運べない品と判定される。** 1袋の値が8と安く、運賃に見合う日数の上限（`getGoodMaxTradeDurationDays()` の値の密度による上限）を超える経路では `notPermitted` になる。5市場の組20通りのうち、8通りがこれで止まった。§2 の「辰砂がほかの市場へ運ばれなかった」の原因の候補である。

確かめたこと:

- **Node**（[marketDebugCommands.node.test.ts](/src/extensions/economy/debug/marketDebugCommands.node.test.ts)、golden の地図）: どこにも無い品を市場に500湧かせて100減らすと、在庫の台帳に出どころ `debug` で +400 が出た。国庫に1000足すと、お金の台帳に国 +1000・外部 −1000 が出た。主食（作物の区画）を穀倉に5000足して1か月進めると、全ての穀倉のその作物の増減が記録された増減（出どころ `debug` の5000を含む）と一致した。固定した値段は1か月後も同じで、`debug.unpin` で印が消えた。在庫の無い品の発注は `noSupply` で、国庫0の発注は失敗の理由を返した。
- 既存のテスト（`strategicProcurement`・`strategicProcurementPolicy`・`caravans`・`stapleCropInventory`・`foodCoLoad`・`stockMoves.node`・`moneyAccounts.node`・`extensionStateSlices`）は変わらず通った。
- **`npm run sim -- --commands`**: 市場2に辰砂を40置き、国1が国庫0で `ignoreTreasury`・`ignorePolicy` の発注（20）をすると、国庫に不足分 291.21 が出どころ `debug` で足されて隊商が出た。続けて `debug.trade.dispatch`（10）も隊商で出た。2か月後、市場1の辰砂は30になり、2つの発注は `fulfilled` になった。5市場の全ての組に1ずつ運ぶと、20通りのうち9通りで隊商が出た。止まった11通りは `noTransport`（経路 `land+river`）が3、`notPermitted` が8だった。

### 川の区間のある経路の調査（2026-12-06）

golden の地図を1年進め、普段の発注で隊商が出なかった時の理由と、出す市場の輸送手段を数えた。

- 普段の造船用の発注（市場4→3、帆布（Sails）、0.01単位）が1年に1047回試みられ、全て `noTransport` だった。毎回、陸の車両は空いていて、空いた川船が0隻だった。試みは2〜5か月目に月に約270回あり、その後は無い。
- **市場4に川船はある。** 商用の荷のために、川船は毎月1〜3隻作られている（2か月目の終わりに空きが5隻）。
- **川船は商用の荷の分しか作られない。** 川船の数は `takeRiverBargeTarget()` が決め、数えるのは商用の積み出しが記録した不足（`recordRiverBargeShortfall()`）と、川の荷を積んで待つ隊商（`loading`）である。戦略物資の経路（`spawnStrategicProcurementWithReason()`）は、川船が無い時に不足を記録せず、待たずに止める。作られた川船は待っている商用の荷が先に使うので、戦略物資の発注が空いた川船を見ることはまず無い。river-vessels-and-downstream-trade.md §10 で商用の経路に不足の記録を足した時に、戦略物資の経路が漏れた。
- **確かめ方。** 計測の中だけで、戦略物資の経路が川船の無い時に不足を1スロット（出す市場・月ごとに1回）記録するようにすると、1か月目に川船の注文が増え、3か月目に造船用の発注が届いた（1年で2件。記録しない時は0件）。隊商が出ない試みは506回に減り、3か月目からは無かった。

直し方の候補:

1. **不足の記録を足す。** 戦略物資の経路でも、川船が無い時に運ぶ荷の積載量を記録する。発注は1日に何度もやり直されるので、同じ発注の分を周期の中で重ねて数えない工夫が要る。
2. **商用と同じく待たせる。** 荷を船着き場へ下ろして川船を待つ（`awaitVessel`）。支払いと発注の状態（`inTransit` の前の段）を足す必要があり、変更が大きい。

**1を採った（2026-12-06）。**

| 場所 | 中身 |
| --- | --- |
| [caravans.ts](/src/extensions/economy/generators/caravans.ts) | `spawnStrategicProcurementWithReason()` は、経路に川があり出す市場に空いた川船が無くて `noTransport` になった時、その市場と荷の積載量（`riverShortfall`）も返す。使われなくなった `spawnStrategicProcurement()` は外した |
| [strategicProcurement.ts](/src/extensions/economy/generators/strategicProcurement.ts) | 普段の発注（`procureUnits()`）は、`riverShortfall` があれば `recordStrategicRiverShortfall()` で記録する。デバッグの命令（`debugDispatch()`）は失敗の時に世界を変えない約束なので記録しない |
| [merchantTransportAssets.ts](/src/extensions/economy/generators/merchantTransportAssets.ts)・[marketTypes.ts](/src/extensions/economy/generators/marketTypes.ts) | 不足は帳簿の `strategicRiverShortfallSlots` に、要求（行き先の市場・品・用途）ごとの最大値で持つ（やり直しで重ならない）。`takeRiverBargeTarget()` は、要求ごとに川船を1隻以上（160スロットで1隻）数え、読んだら消す。待っている商用の荷と同じ数え方である |

確かめたこと:

- `merchantTransportAssets.test.ts` に、同じ要求を50回記録しても1隻、ほかの要求（200スロット）と合わせて3隻になることを足した。
- golden の地図を1年進めると、造船用の発注（市場4→3、帆布）は3か月目に届き、1年で2件届いた（直す前は0件）。隊商が出ない試みは1047回から506回に減った。物とお金の収支の検査（`stockMoves.node`・`moneyAccounts.node`）は通った。
- 普段の冶金職の発注は、直す前は1件届き（陸＋川）、直した後は1回 `noTransport` で止まった。どちらもその1回しか試みが無く、市場4の川船を造船用の隊商が先に使った、時期のずれと見ている（確かめてはいない）。

#### 理由の記録と荷の下限（2026-12-06）

- **理由 `noRiverBarge`。** 発注の記録（`ProcurementOrderBlockedReason`、造船所へ返す `ShipbuildingProcurementBlockedReason`）に足した。経路に川があり、出す市場に空いた川船が無くて隊商が出なかった時に残す。それ以外で隊商が出なかった時は、今までどおり `noRoute`。
- **荷の下限 `belowRiverCargoMinimum`。** 蒸気以前（`isOneWayRiverCraftEra()`、`coastalSteamNavigation` が `adopted` でない国）の川船は、下流で解体して1回で使い切る。そこで、川の区間のある経路の発注は、運ぶ商会の運賃が、川船1隻を組む大工の賃金以上になるまで出さない。
  - 運賃: 陸揚げの値段に含まれる運賃（`getTransportCost()`）× 単位数。国の発注には、商用の取引の売り値と買い値の差のような儲けが無いので、川船を組んで運ぶ商会の儲けを運賃で測る。
  - 賃金: `getRiverBargeWages()`（`transportAssetOrders.ts`）。川船の仕事（6人月、`requiredWorkPoints`）× 大工の1人月の賃金（`wagePerWorkPoint()`）。賃金は働いた分だけ払われ、早く仕上がれば残りは戻るので、大工が川船に縛られる期間の日割りになっている。材木は着いた所で半分が戻り、荷主のものではないので数えない。
  - 蒸気以後は、川船が到着地の市場に残って使い切らないので、下限を設けない。
  - 下限に届かない候補は飛ばし、ほかの候補（陸だけの経路など）を見る。どれも出なければ、理由 `belowRiverCargoMinimum` で発注の記録を残す。蓄えのための発注（造船）は、不足が溜まって下限を超えた時に出る。決まった量の発注（冶金職）は、量が下限に届かなければ出ない。
- **数（golden の地図）。** 川船1隻の賃金は0.7〜1.2、1単位あたりの運賃は約0.8〜2.9なので、下限は帆布で約0.5〜1単位になる。発注は1回0.01〜0.27単位なので、2年間、川の区間のある経路の発注は1回も出なかった（隊商が出ない試みも0回）。造船用の帆布（市場3）は0.05単位の不足の記録が残るが、市場3の帆布の在庫は1.29で、造船所の1年の需要0.4を上回っており、造船は困っていない。
- **気をつけること。** 1年の需要が下限より小さい品は、地元で足りない時、川の経路ではいつまでも届かない。商用の川船に相乗りできれば下限は要らないが、今は戦略物資は自分の隊商でしか運ばない。

#### 隊商が出ない試みの直し方（提案、まだ直していない）

試みが多い理由: 国の造船所は毎日（`shipbuilding.tick`、`cadence: { every: 1 }`）、造船所ごとに需要を知らせる（`notifyStrategicProcurementDemand`）。同じ市場の造船所が3つあれば1日3回、`procureToReserve()` が全ての市場への経路で候補を作り、取引を作り、隊商を出そうとする。隊商の側は、輸送手段を見る前に経路の移動の計算（`bakeCaravanTravelLegs()`）をする。

1. **輸送手段を先に見る。** `spawnStrategicProcurementWithReason()` で、輸送手段の容量の検査を `bakeCaravanTravelLegs()` より前に置く。結果は変わらず、失敗の時の計算が減る。
2. **川船が無いと分かっている時は取引を作らない。** `procureUnits()` で、川の区間のある候補は、出す市場に空いた川船が無ければ、取引と発注を作らずに不足を記録して `noRiverBarge` とする。川船の空きは帳簿を見るだけで分かる。
3. **造船所の材料の発注を月に1回、船体ごとにまとめる。** 造船所に関わる直し方（やり直しの周期、需要を市場ごとにまとめること）は、造船が数年がかりの仕事で材料が起工した時に分かることを前提に [shipyard-hull-material-orders.md](shipyard-hull-material-orders.md) で設計した。

勧める順: 1と2（振る舞いが変わらないか、変わっても理由が正しくなるだけ）、次に3。

1と2は [shipyard-hull-material-orders.md](shipyard-hull-material-orders.md) §8（Phase H1、2026-12-06）で入れた（`checkStrategicDispatch()`）。

そのほかに見つかったこと:

- 止まった発注の記録は、需要が満たされても残る（帆布の0.05単位の例）。前からの動きである。

次の作業: D4（人物 §5.7、年の処理のやり直し §5.8）。
