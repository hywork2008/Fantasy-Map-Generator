# 稀な支払いを確かめる場面

状態: 完了（2026-12-08）。P1〜P3 と国庫の固定（§11）

関連設計:

- [unpaid-payments.md](unpaid-payments.md) — 確かめたい支払い（§3.3・§3.4）
- [simulation-debug-commands.md](simulation-debug-commands.md) — デバッグ命令（`debug.<対象>.<動作>`）と場面のファイル（§6）。この設計は、その命令を足す
- [shipyard-build-speed.md](shipyard-build-speed.md) §5.1 — 国の艦隊の目標（`stateFleetTargets`）

## 1. 問題

[unpaid-payments-20261208](../analytics/unpaid-payments-20261208.md) の計測では、world の4枚の36か月で、次の支払いが一度も起きなかった。

- 国の船の材料の代金（国庫 → 造船所の市場、`shipbuilding.materials`）と、国が調達した造船の材料を市場が国から買う支払い（`procurement.shipbuildingSale`）。国の造船所が艦隊の目標に届いていて、起工しない。
- 家畜の群れの運び賃（`payDepartureFreight()` の `drove`）。

起きる地図ができるまで生成を繰り返すのは運任せで、できた地図も計測の4枚と比べられない。地図の生成は変えず、計測に使っている地図の上で、命令で場面を作る。

## 2. 方針

- **地図を作った後に、命令で場面を作る。** デバッグ命令（simulation-debug-commands.md）と場面のファイル（同 §6）を使う。同じ場面のファイルを、`debug.find`（同 §6.2）で ID を引いて、計測の4枚のどれにも流せる。乱数を引かないので、同じ地図と同じ場面からは同じ結果になる。
- **地図の生成の設定は作らない。** 生成の設定は、乱数の引き方が変わって地図全体が別の物になり、計測の地図と比べられない。生成の時の設定は場面ごとに要り、増え続ける。simulation-debug-commands.md §12「確かめたい場面を含む地図を生成で作る」と同じ理由である。
- **計測のスクリプトにも場面を流せるようにする。** 支払いの額はお金の台帳（`setMoneyLedger`）で見るので、`npm run sim -- --commands` だけでは足りない。計測のスクリプトが地図を読んだ後に `host.runDebugScenario()` を呼ぶ。

## 3. 国の艦隊が目標に足りない場面

### 3.1 今の決まり

- 国の造船所は、国の町のうち首都か城塞（`capital` / `citadel`）の造船所（`determineOwner()`）。
- 国の船の目標（`stateFleetTargets[stateId]`）は、生成の時に艦隊の決まりの数で保存する。古い地図は読み込んだ時の国の船の数、後で生まれた国は生成の決まりで足す（`ensureStateFleetTargets()`）。毎月は計算し直さない。
- 国の造船所は、国の船（修理中を含む）と起工中の船の数（`countStateFleet()`）が目標に足りない間だけ起工する（`getStateFleetShortfall()`）。
- 今ある命令 `debug.hulls.remove` は、国の船を1隻外す。何隻外せば起工するかは地図によるので、場面のファイルに書けない。外した船の分、運ぶ力も変わる。

### 3.2 命令 `debug.fleet.setTarget`（Shipbuilding）

| 引数 | すること |
| --- | --- |
| `stateId` | 国 |
| `target` | 目標を決める |
| `shortfall` | 目標を「今の国の船の数＋`shortfall`」にする。`target` とどちらか一方 |

- 結果に、前の目標、新しい目標、今の国の船の数を返す。
- 国の造船所が無い国は失敗にする（目標を足しても誰も造らない）。
- 目標は毎月計算し直さないので、固定（`pin`）は要らない。

船を外す（`debug.hulls.remove` に `count` を足す）案は採らない。船を外すと運ぶ力と港の泊まりが変わり、確かめたい支払いのほかの数字も動く。目標を上げる方が、世界を変える所が少ない。

### 3.3 国を引く条件（Shipbuilding が `registerDebugFindCondition()` で足す）

| `kind` | 条件 | 意味 |
| --- | --- | --- |
| `state` | `hasStateShipyard` | 国の造船所を持つ |
| `burg` | `shipyard`（`"state"` / `"market"`） | その持ち主の造船所の町 |
| `market` | `hasStateShipyard` | 国の造船所の町を含む市場 |

### 3.4 場面のファイル

国の造船所の材料の支払い（unpaid-payments.md §3.4）を確かめる。`docs/analytics/inputs/scenarios/state-yard-short.json` に置く。

```json
[
  { "command": "debug.find", "payload": { "kind": "state", "where": { "hasStateShipyard": true }, "order": "population" }, "as": "state" },
  { "command": "debug.find", "payload": { "kind": "burg", "where": { "state": "$state", "shipyard": "state" } }, "as": "yard" },
  { "command": "debug.find", "payload": { "kind": "market", "where": { "burg": "$yard" } }, "as": "yardMarket" },
  { "command": "debug.fleet.setTarget", "payload": { "stateId": "$state", "shortfall": 1 } },
  { "command": "debug.economy.setStateTreasury", "payload": { "stateId": "$state", "amount": 5000, "mode": "add" } },
  { "command": "debug.markets.setStock", "payload": { "marketId": "$yardMarket", "good": "Sails", "units": 0 } }
]
```

- 艦隊の目標を1隻上げ、国庫を足して、国の造船所が起工して材料を買う場面にする。造船所の市場の帆を0にして、国の調達（`purpose: "shipbuilding"`）が帆を他の市場から運び、着いた時に市場が国から買う流れ（`sellToMarket()`）も通す。
- 国庫が足りない場面は、国庫を0にする版（`state-yard-no-funds.json`）で作り、造船所の列が `insufficientFunds` で止まることを確かめる。
- 帆を運べない地図（運ぶ手段が無い・国内に帆が無い）では、調達の発注が止まった理由（`blockedReason`）を `debug.read` で読んで記録する。帆を足す市場を `debug.markets.setStock` で決める版も置ける。

## 4. 家畜の群れ

### 4.1 調べたこと

world-2101 の90日で、荷が出るたびに家畜（`liveAnimal`）を数えた。

| 荷 | 家畜無し | 家畜と他の品 | 家畜だけ |
| --- | ---: | ---: | ---: |
| 町の荷 | 2,669 | 155 | 0 |
| 交易の荷 | 290 | 37 | 5（船を使う経路） |
| 国の調達 | 9 | 0 | 0 |

- 群れ（`departDrove()`、車の割り当てが無い荷）は一度も出なかった。群れになるのは、陸だけの経路で、荷が全て家畜の時だけである。町の荷は一度に多くの品を運ぶので、家畜だけの荷にはまずならない。
- 家畜は田舎の牧場から隊商を通らずに市場の在庫に入る（`rural.harvest`）。「家畜の足りた田舎の町」から群れが出る流れは無い。家畜の足りた市場から足りない市場へ運ぶのは交易の荷で、陸の運び賃は予約の時に払い済みである（`payFreight()`）。家畜の多い町の隣に家畜の少ない町を置いても、確かめたい支払い（町の荷と国の調達の群れ）は通らない。
- 一方、町の荷の155件は家畜を他の品と一緒に運んでいた。陸では家畜は車の枠を取らずに歩く（`getRouteCargoSlotsPerUnit()` が0）のに、運び賃は車の持ち主（市場の中心の町の家、雇った車は出る町の家）に入っている。

### 4.2 案: 歩く家畜の陸の運び賃を追い手に払う

`payDepartureFreight()` で、陸の区間を歩く家畜（`walksOverland()`）の陸の分は、車があっても、荷の出る町の家（追い手）に払う（`byWay` の `drove`）。家畜だけの群れは、今の決まり（§3.3）と同じになる。

- 地図を作らずに、計測の4枚で毎月起きる支払いになる（2101 で90日に155件）。
- 交易の荷の陸の運び賃は予約の時に払うので、この案は町の荷と国の調達だけに効く。交易の荷の家畜の行き先は、`payFreight()` の受け取り手と一緒に別に決める。

### 4.3 家畜だけの群れの場面

家畜だけの町の荷は自然には出ないので、単体のテスト（carrierFreight.test.ts の群れのテスト）で確かめる。場面で作る時は、市場の在庫に家畜を足し（`debug.markets.setStock`）、国の調達で家畜を陸で運ばせる（`debug.procurement.order`、国庫が運び賃を払う）。

## 5. 計測の入口

`scripts/auditCarrierFreight.mts` に `--commands scenario.json` を足す。地図を読んで設定を当てた後に `host.runDebugScenario()` を呼び、各段の結果を出力の先頭の行（`header`）に入れる。命令を使った地図には印（simulation-debug-commands.md §8）が残るので、出力に印の有無も書く。

## 6. 進め方

| Phase | 内容 |
| --- | --- |
| P1 | `debug.fleet.setTarget` と find の条件（§3.2・§3.3）、計測のスクリプトの `--commands`（§5）、テスト。**済み（2026-12-08、§8）** |
| P2 | 歩く家畜の運び賃（§4.2）。ユーザーの決定の後。**済み（2026-12-08、§9）** |
| P3 | 場面のファイル（§3.4）を world の4枚で36か月流し、国の材料の支払い・市場が国から買う支払い・`insufficientFunds`・群れの運び賃を記録する。**済み（2026-12-08、§10）** |

## 7. 決めること

1. 艦隊を足りなくする方法: 目標を上げる（推奨、§3.2）か、船を外すか。
2. 歩く家畜の陸の運び賃を、車の持ち主でなく追い手に払うか（§4.2）。**決定（2026-12-08）: 車が関わらないなら追い手に払う。**
3. simulation-debug-commands.md §5.6 の「売り手の町への支払い（`postBurgCash`）」は、unpaid-payments.md §3.2 で売る市場の財布に変わった。この設計の P1 で直す。
4. 国庫不足の造船所を場面で作る方法（§10）。**決定（2026-12-08）: 国庫の固定を足す（§11）。** 案は、国庫の固定（`debug.economy.setStateTreasury` に `pin` を足し、値段の固定 `applyMarketPricePins()` と同じく毎日と月の締めの後に書き戻す）か、場面のファイルで時間を進める段（`advance`）と国庫を0にする段を繰り返すか。固定は国庫の出入りを `debug` で打ち消し続けるので、台帳では外部との出入りが毎日出る。今は golden の地図のテストで確かめているので、作らない選択もある。

## 8. Phase P1 の結果（2026-12-08）

決めること1は、P1 の依頼に合わせて推奨の案（目標を上げる）で実装した。決めること3は直した。

- **命令。** `debug.fleet.setTarget`（src/extensions/shipbuilding/debug/hullDebugCommands.ts）。`target` と `shortfall` の両方か、どちらも無い時、国の造船所が無い国は失敗にする。命令の名前の `fleet` は Shipbuilding の命令として扱う（`DEBUG_COMMAND_OWNERS`）。国の造船所の判定は `determineOwner()` を使い回すため、shipyardQueue.ts から出した。
- **find の条件。** §3.3 の3つを `registerDebugFindCondition()` で足した。造船所の候補（`getShipyardCandidates()`）は登録の時に関数で渡す。`shipyard` に `"state"` / `"market"` 以外を書くと失敗にする。
- **場面のファイル。** `docs/analytics/inputs/scenarios/state-yard-short.json`（§3.4）と `state-yard-no-funds.json`（国庫を0にする）を置いた。
- **計測のスクリプト。** `scripts/auditCarrierFreight.mts` に `--commands scenario.json` を足した。設定を当てた後、台帳を見始める前に流すので、場面で足したお金（出どころ `debug`）は数えない。出力の先頭の行に `commands`・各段の結果（`scenario`）・世界が記録した命令の数（`debugCommands`、§8 の印）を書く。場面が失敗したら止める。
- **simulation-debug-commands.md。** §5.6 の売り手の町への支払いを売る市場の財布（`payForProcurement()`）に直し、§5.9 に `debug.fleet.setTarget`、§6.2 に Shipbuilding の条件を足した。

golden の地図（tests/fixtures/sim-golden.fmg）で `state-yard-short.json` を流すと、国1・造船所の町3・市場3が引かれ、目標が60から61になった。国の造船所は1日目から起工し、帆が無いので35日目から `insufficientMaterials` で止まり、105日目から国庫が造船所の市場へ材料の代金（`shipbuilding.materials`）を払った（240日で約117）。240日までに調達の支払い（`procurement.strategic`・`procurement.shipbuildingSale`）は出なかった。帆がどこから入ったかは P3 で調べる。

テスト: hullDebugCommands.node.test.ts（golden の地図）。失敗にする場合、場面のファイルで国の造船所が起工すること、国庫を0にして帆を戻すと `insufficientFunds` で止まること（材料は国庫より先に確かめるので、帆を戻す）。

## 9. Phase P2 の結果（2026-12-08）

ユーザーの決定: 車が関わらないなら、追い手に払うのが当然である。

- **決まり。** `payDepartureFreight()`（src/extensions/economy/generators/carrierFreight.ts）で、荷の品のうち経路の上で車の枠を取らない物（`walksOverland()` で、`getRouteCargoSlotsPerUnit()` が0）は、車が割り当てられていても、陸の分を荷の出る町の家（`byWay` の `drove`）に払う。町の荷・穀物の相乗り・国の調達に効く。交易の荷の陸の運び賃は予約の時に払う（`payFreight()`）ので変わらない。
- **海や川を含む経路の家畜。** 家畜は経路に船があると枠を取る（`getRouteCargoSlotsPerUnit()` が品の枠を返す）ので、陸の区間でも車の枠に数えられている。車が関わるので、今までどおり車の持ち主に払う。
- **テスト。** carrierFreight.test.ts に2件足した。陸だけの経路で布と家畜を車で運ぶと、家畜の分だけ出る町の家に入ること。海を含む経路の家畜は車の持ち主に入ること。
- **golden の地図の3か月。** 町の荷の運び賃のうち `drove` は、1か月目に3.27（陸の277のうち）、2か月目に0.17。3か月目は0。

## 10. Phase P3 の結果（2026-12-08）

記録: [payment-verification-20261208](../analytics/payment-verification-20261208.md)。e7a0a021c で、world-2101・2103・2104・2113 の36か月、4枚を同時に回した（12〜16分）。

- `state-yard-short.json` は4枚とも全段が通った。場面なしでは0だった国の材料の代金（`shipbuilding.materials`、36か月で122〜201）と、市場が国から買う支払い（`procurement.shipbuildingSale`、93〜178）が4枚とも出た。材料の代金は2〜5か月目だけで、上げた1隻分を買い終えたと見る。国の造船所がお金を待った日は0。
- 歩く家畜の運び賃（`drove`）は4枚とも毎月出た（1か月の平均2.0〜6.4、町の荷の陸の運び賃の0.1〜0.2%）。家畜だけの群れは出ていない。
- `state-yard-no-funds.json` では、国庫不足（`insufficientFunds`）で止まった日は4枚とも0だった。国庫を一度0にしても、最初の材料を買う前に月々の収入で戻る。場面のファイルだけでは作れないので、決めること4に残した。
- 調達の品の代金は、国庫から出た額より売る市場が受け取った額が約12%少ない。`payForProcurement()` のコメントでは売上税の分で、場面なしでも同じ割合である。税が払われたかは台帳でまだ確かめていない。

## 11. 国庫の固定（2026-12-08）

ユーザーの決定: 国庫の固定（`pin`）を足す。

- **命令。** `debug.economy.setStateTreasury` に `pin?` を足した（src/extensions/economy/debug/marketDebugCommands.ts）。`pin: true` は書いた額を `debugTreasuryPins`（Economy の slice、`{ stateId, amount }` の配列）に覚える。`pin` を付けずに書くと、前の固定を外す。`debug.unpin` は `{ command: "debug.economy.setStateTreasury", id: <国の ID> }`。
- **書き戻し。** 値段の固定と同じく、月の締めの後と毎日の終わりに書き戻す（`applyMarketPricePins()` を `applyEconomyDebugPins()` に改め、国庫も書き戻す）。書き戻しは `setStateCash()` と `postExternal()` を出どころ `debug` で通すので、お金の収支の検査では外部との出入りになる。日の中では、その日に入った収入を国庫が持つ。
- **保存。** `debugTreasuryPins` を保存データの検査（`validateTreasuryDebugPins()`、src/runtime/extensionStateSlices.ts）に足した。
- **場面のファイル。** `state-yard-no-funds.json` の国庫を `"pin": true` にした。
- **テスト。** marketDebugCommands.node.test.ts に1件足した（固定した国庫が1か月後も0で、`debug` の国庫と外部の出入りが打ち消すこと、`debug.unpin` の後は収入で増えること）。hullDebugCommands.node.test.ts は、毎日国庫を0に書く代わりに場面のファイルの固定を使う。
- **計測。** world の4枚の36か月で、国の造船所が4枚とも国庫不足で止まった（造船所×日で975〜1,004）。日の中の収入で、36か月に59〜110の材料をときどき買えた（[payment-verification-20261208](../analytics/payment-verification-20261208.md) §4.2）。
