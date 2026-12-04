# 浮いた資産・債権の帰属設計（統治形態別の復帰と引き継ぎ）

- 作成日: 2026-12-04
- 状態: 2026-12-04 にレビューの指摘を反映し、同日に §4 の 1〜5 と 6 の一部（子がいない時）を決めた。§4 の 6 の子が複数いる時は史料の調査待ち（§4.1）。同日、T23 と T24（§5 の 1〜3）を実装した。
- 関連する文書:
  - 再生成と保存則: [regeneration-balance.md](regeneration-balance.md)
  - 残る課題の一覧: [settlement-remaining-tasks.md](settlement-remaining-tasks.md)（T19〜T24）
  - 統治形態と財政の史料・設計: [polity-fiscal-regimes-historical.md](../../analytics/polity-fiscal-regimes-historical.md)、[state-treasury-department-budget.md](../state-treasury-department-budget.md)
  - 先行する決定: [settled-questions.md](../settled-questions.md)（「衰えて一覧から外れるギルドの会館の金庫をどこへやるか」）、[heirless-estates.md](../heirless-estates.md)、[rightsOwnership.ts](../../../src/extensions/economy/generators/rightsOwnership.ts)

## 1. 背景と問題

普段の進行（市場の統合・領域の塗り直し、鉱山の移動、護衛・駆除契約の終了や中断、戦争による全町の喪失）と、編集操作・再生成（市場・町・国・州の個別削除、国の統合、再生成）において、元の持ち主を離れたお金・商品・債権・建造途中の資材が次のいずれかになっている箇所がある。

1. **消滅（無記録の消失を含む）**:
   - **普段の進行**: 護衛・駆除契約の辞退・死亡・任務失敗・掲示失効で契約の預け金（`EscortActiveContract.escrow`、`CullActiveContract.escrow`）が消え、負傷時の出費（`escort.injury`、`cull.injury`）の受け取り先も無い。市場の統合で委託穀物（`consignedGrain`）・教区の穀物（`parishGrainStore`）・返す容器（`returnableContainerLedger`）が消え、鉱山の移動で精錬所の未販売の地金（`heldIngots`）が消える。
   - **編集操作**: 市場の個別削除（`Markets.removeMarket`）は隣に市場があっても現金・在庫・農村の家計を `market.removed` で捨てる。国の削除（`removeState`、[worldRuntime.ts](../../../src/runtime/worldRuntime.ts)）は国の記録を `{ i, removed: true }` に置き換えるため、家政の財布（`householdPurse`）・部門の財布（`departmentBalances`）・国債が台帳を通らず消え、国庫（`state.treasury`）も参照が外れて消える（保存して読み直すと `simulation.states` から再び結ばれて死蔵になる）。また、編集で発注元の国が消えた後に交易の海外遠征が帰港すると、元手（`OverseasExpedition.buyCost`、`purpose === "trade"`）と利益が消える。
2. **死蔵**:
   - **編集操作**: 国の統合（`mergeStates`）と町の削除（`removeBurg`）は元の記録に `removed = true` を立てるだけなので、お金と債務が残ったまま二度と使われない（`readMoneyBalances()` は `removed` も数えるため決済報告の残差には出ない）。`removeState` や州の削除（`removeEntity("province")`）で `{ i, removed: true }` に置き換わった州の領主の財布（`lordPurse["province:<id>"]`）も、持ち主のいないキーとして残る。
   - **普段の進行**: 戦争（`captureBurg`）で町をすべて失った国は、`state.removed` が立たず、町 0 の生きた国のまま国庫などを持ち続ける。
3. **偏り・置き去り**: 農村が複数の市場に分かれる時に最初の 1 市場が農村の家計（`ruralHouseholdWealth`）を全額取る（T19）。また農村セルが別の市場へ移っても農家の自家亜麻（`gardenFlaxStock`）・自家羊毛（`homeWoolStock`）が元の市場に残る（T22）。

経済の保存則（[regeneration-balance.md](regeneration-balance.md) §4.1）を普段の進行でも編集・再生成でも成り立たせるため、「持ち主を離れた資産・債権を誰へ移すか」の規則を統治形態（`state.form`）と既存の権利モデルに合わせて整理する。ゲーム仕様の選択に関わる箇所は §4「決めること」にまとめる。

## 2. 帰属の一般原則

既存の 2 つの決定——ギルド会館の金庫の復帰（[guildKnowledge.ts](../../../src/extensions/economy/generators/guildKnowledge.ts) の `passOnDecayedHallTreasury`）と、相続人の無い遺産の帰属（[heirless-estates.md](../heirless-estates.md)）——および [polity-fiscal-regimes-historical.md](../../analytics/polity-fiscal-regimes-historical.md) の統治形態別の金庫構造を一般化し、次の 4 段の優先順位とする。

### 2.1 優先順位（4 段）

1. **機能の後継（合流・承継）**: 同じ役割を引き継ぐ主体がある時は、そこへ移す（同じ町の最大技術ギルド、中心を引き継ぐ市場、統合先・領土継承先の国 `successorState`）。
2. **土地と住民への追随（属地）**: 市場や国の所有物ではなく、その土地の農家・町民・教区に属する財は、セルや町の移動先へ人口比で移す。
3. **特許・統治権の持ち主への復帰（統治形態別）**: 後継の団体が無い公的資産・特許事業（ギルド会館、後継市場の無い市場の純資産、廃絶した町の公庫など）は、それを認可・支配していた上位の財布へ統治形態（`state.form`）に従って戻す（§2.2）。
4. **外部（`external`）への計上**: 無人の孤島で国も町も市場も無いなど、上の 1〜3 の受け皿が世界に 1 つも無い時、または物理的な破壊・腐敗（戦火の焼失、難破、傷み）である時だけ、台帳にチャネルを出して経済の外へ出す。無言で捨てない。

### 2.2 統治形態別の復帰先（特許の復帰と公金の承継）

[polity-fiscal-regimes-historical.md](../../analytics/polity-fiscal-regimes-historical.md) §2〜§3 と [state-treasury-department-budget.md](../state-treasury-department-budget.md) §1〜§3 に基づき、既存の `getTownLordAccount`（[rightsOwnership.ts](../../../src/extensions/economy/generators/rightsOwnership.ts)）を第 1 段（町が存続する時）とし、町や国そのものが消える時の第 2 段・第 3 段を次の表で定める。

| 統治形態（`state.form`） | 史実の金庫の主役 | ① 町の中の団体・市場が消える時（町は存続） | ② 町そのものが廃絶する時（`burg.removed`） | ③ 国が消滅・統合される時の家政財布（`state.householdPurse`） |
| --- | --- | --- | --- | --- |
| **Monarchy**（君主制） | 王権（王領・特権）と封建領主の重層 | 首都は国庫（`state.treasury`）。ほかの町はセルの土地の領主（`NobleHolding` → 領主の `Character.wealth` または `lordPurse`、無ければ州の `lordPurse`、王領のみなら `state.treasury`） | セルの土地の領主 → 無ければ国庫（`state.treasury`） | 承継国の `state.treasury`。承継国が無ければ生存する旧君主個人の `Character.wealth`（§4 の 2） |
| **Republic**（共和制） | 都市・共和国の公庫（合議、元首私財は薄い） | 町の金庫（`burg.treasury`） | 共和国の中央公庫（`state.treasury`） | 公職に付く公金なので、承継国の `state.treasury` |
| **Theocracy**（神権制） | 教会会計（Camera・司教座・聖職禄） | 世俗の土地領主がいればその領主、無ければ国の教会庁（`departmentBalances.ecclesiastica`、無ければ `state.treasury`） | 国の教会庁（`ecclesiastica`）→ 無ければ `state.treasury` | 教会会計に戻すため、承継国の `ecclesiastica`（無ければ `state.treasury`） |
| **Union**（連合） | 構成領邦・自治都市ごとの会計（中央は薄い） | 町の金庫（`burg.treasury`） | 同じ州が生きていれば州都の `burg.treasury` または州の `lordPurse`（`province:<id>`）→ 無ければ中央の `state.treasury` | 公職に付くため、承継国の `state.treasury` |
| **Anarchy**（無政府・軍閥） | 首領と従士の軍資金（中央の統治機構が無い） | 町の金庫（`burg.treasury`。`isCommuneForm` により町単位の自治扱い） | 首領個人の `Character.wealth`。首領が生きていなければ国庫（`state.treasury`）（§4 の 2） | 承継国の `state.treasury`。承継国が無ければ生存する首領個人の `Character.wealth`（§4 の 2） |
| **無所属（`state === 0`）** | 自由都市・村落共同体 | 町の金庫（`burg.treasury`）※注 | セルの属する市場の農村の家計（`ruralHouseholdWealth`） | — |

> **※注（無所属の自由都市の扱い）**: [guildKnowledge.ts](../../../src/extensions/economy/generators/guildKnowledge.ts) のコメントは「free territory → town」としているが、今の `getTownLordAccount` は `stateId === 0` で `null` を返し、ギルド会館の金庫が `guild.hallDecayed` で消える。`getRightOwnerAccount` は生きた国（`liveState`）を前提にしているため、これを通さず、`getTownLordAccount` で生きた無所属の町（`burg.state === 0`）には直接 `postBurgCash` を使う町の口座を返す。

## 3. 資産・債権ごとの帰属設計

### 3.1 市場に関わる資産・在庫・債権（統合・個別削除・領域変更・組み替え）

| 資産・債権・記録 | 起きる場面 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **農村の家計**（`FoodLedger.ruralHouseholdWealth`） | 市場の統合・領域変更・組み替え | 統合で 2 市場以上に分かれると最初の 1 市場が全額取る（T19）。新設市場へは翌月まで遅延（`pendingFarmMoves`） | **移動したセルの農村人口の割合**で、塗り直し前の残高スナップショットから一度に各移動先市場の `foodLedger` へ分ける。どの市場にも入らないセルの分は、旧中心町の家計（`BurgMarketLedger.householdWealth`）へ移す |
| **農家の自家亜麻・自家羊毛**（`Market.gardenFlaxStock`、`homeWoolStock`） | 領域の塗り直し・組み替え | 統合（`absorbMarketHoldings`）では移るが、領域変更では元の市場に残る（T22） | 農村の家計と同じく、**移動したセルの農村人口の割合**で移動先の市場へ分ける |
| **市場の個別削除**（`Markets.removeMarket`、編集操作） | ① ほかに市場が残る時<br>② 最後の 1 市場を消す時（市場数 0） | 隣に市場があっても `market.removed` で現金・運転資金・在庫・穀倉・農村の家計をすべて捨てる（T24） | **① ほかに市場が残る時**: `dissolveMarket` と同じ選び方（塗り直し後に旧中心町のセル `next[center.cell]` を取った市場、無ければ旧領域のセルを最も多く引き継いだ市場）へ吸収させ、農村の家計・自家繊維・食料はセル移動先の各市場へ分ける。<br>**② 最後の 1 市場を消す時**: 下の「最後の 1 市場を消す時の手順」で清算する |
| **委託穀物**（`FoodLedger.consignedGrain`） | 市場の統合・組み替え | 吸収先に `foodLedger` があると消え、他市場のキーも古いまま（T20） | 吸収先の `consignedGrain` へ合算し、全市場の `consignedGrain` のキー（輸出元の `marketId`）を新しい市場番号へ付け替える。預かり市場と輸出元市場が同じ市場になった分は自己委託なので `consignedGrain` から外す（穀物自体は既にその市場の穀倉にある） |
| **教区の十分の一税の穀物・教区の施し金・領主の取り分の累計**（`parishGrainStore`、`parishAlms`、`parishAlmsPending`、`lordsDuesAccrual`） | 市場の統合・組み替え | 吸収先に `foodLedger` があると消える（T20） | 吸収先の `foodLedger` へ合算する（`parishAlms` は 12 か月の枠ごとに足す） |
| **返す容器の台帳**（`Market.returnableContainerLedger`） | 市場の統合・組み替え | 引き継がれずに消える（T20） | 空樽・貸し出し中の樽・輸送中の樽（`circulation`、`orchardCasks`、`wineCasksInService`、`beerCasksInService` と累計）を吸収先の市場へ合算する |
| **委託中の手工業品・干し草**（`craftConsigned`、`ruralHayConsignedLots`） | 市場の統合・組み替え | `absorbMarketHoldings` で合算済み | 今のまま吸収先へ合算し、[regeneration-balance.md](regeneration-balance.md) §4.1 の検査対象に加える |
| **町の作業場の掛け**（`BurgMarketLedger.craftCredit.owed`） | 町が別の市場へ移る時 | 債権者番号を持たず、今の `burg.market` へ返す | 町を受け取る新しい市場が引き継ぐ（今の挙動を仕様とし、検査対象に加える） |
| **家畜の来歴ロットと枝肉**（`slice.livestockLots`、`slaughter.portions`） | 市場の統合・組み替え | `marketId` と `locationId: "market:<番号>"` が古いまま残り、個別屠畜の来歴検査で落ちる | ロットと出荷記録の `marketId`・`locationId`・`ownerId`（`fleet:<番号>:…`）を引き継ぎ先の市場番号へ付け替える（物理在庫ではないので商品総量には足さない） |

**最後の 1 市場を消す時の手順（`Markets.removeMarket` で市場が 0 になる場合）**:
1. **未払い工賃と取り置きの回収**: 輸送手段の建造注文の未払い工賃（`reservedWages`）と市場の取り置き（`tradeEscrow`）があれば、先にその市場の現金（`balance`）へ戻す。
2. **債務（`claims`）の返済**: 市場の現金から払える範囲で債権者へ返す（農家の穀物・干し草・農村産品の未払いは農村の家計へ、十分の一税の未払い `titheGrain` は教区の `lordPurse` へ、町の委託売掛 `claims.craft` は各町の `burg.treasury` へ、塩の未払い `claims.salt` は塩田の持ち主の口座へ）。払いきれない残額と、農家の塩の未払い（`ruralSaltReceivable`）は貸し倒れ・免除として閉じたことを記録する。
3. **残った市場の現金**: 中心町の領主口座（§2.2 の ①）へ移す。
4. **商会の運転資金（`tradeWorkingCapital`）と人物の出資元本（`characterPrincipal`）**: `returnIdleCapital` と同じ比率（運転資金が元本合計より少ない時は `marketPrincipal` と各 `characterPrincipal` の比率で縮減）で生存中の出資者の `Character.wealth` へ返し、市場自身の取り分を中心町の領主口座へ移す（§4 の 3）。
5. **農村の家計（`ruralHouseholdWealth`）**: 旧領域内の生きた町の家計（`BurgMarketLedger.householdWealth`）へ人口比で移す。町が 1 つも無ければ国の預かり口座（`custody:<stateId>`）、国も無ければ `market.removed` で `external` に出す。
6. **実物の商品と容器**: 棚の在庫（`goods`）・穀倉（穀物と `parishGrainStore`）・農家の自家亜麻と自家羊毛（`gardenFlaxStock`、`homeWoolStock`）・返す容器の台帳（`returnableContainerLedger`）・途中の荷・建造注文の `reservedMaterials` は、受け取る市場が無いので `market.removed` で台帳（`external`）に出して閉じる（教区の施し金 `parishAlms` はお金自体は `lordPurse` にあるため枠の記録だけ閉じる）。

### 3.2 採掘・精錬・塩・輸送手段の注文

| 資産・債権・記録 | 起きる場面 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **精錬所の未販売の地金**（`SmelterOperation.heldIngots`） | 鉱山の市場・町の移動（毎月の `reanchorOperations` と組み替え） | `SmelterOperations.generate()` が `relocated` 判定で `heldIngots` を捨てる（T21） | 精錬所の設備に積まれた地金なので、**精錬所に残したまま新しい `marketId` へ引き継ぐ**（以後の月で新しい所属市場の値段が床を超えたら放出される） |
| **塩田の所有権・番号と塩の荷**（`Saltworks`、`SaltShipment`、`claims.salt`） | 市場の組み替え | `SaltLogistics.generate()` が塩の荷を消し、所有者を国に戻し、番号を振り直す | 組み替えでは作り直さず、各塩田の `marketId` と `SaltShipment` の発着市場だけを付け替える（民間の持ち主と `claims.salt` の債権者番号を保つ） |
| **輸送手段の建造注文**（`TransportAssetOrder` の `reservedWages`・`reservedMaterials`） | 市場の統合・組み替え・注文の取り消し | 統合では `marketId` を付け替えるが、再生成では `clear()` で消える | 組み替えでも消さずに引き継ぎ先の市場へ `marketId` を付け替える。経済全体の初期化（§4.3）や注文の取り消しでは、未払いの `reservedWages` を発注市場の `balance` へ、未使用の `reservedMaterials` を市場の棚へ戻してから閉じる |
| **商船と商船の建造注文**（`waterAssets`、`MerchantVesselOwnership`、`merchantHullOrders`） | 市場の統合・組み替え | 統合は商船のある市場を避ける。再生成は `waterAssets` を消す | 母港の町（`homeBurgId`）の新しい所属市場へ `waterAssets` と `merchantHullOrders` のキーを付け替える。`MerchantVesselOwnership` で `ownerKind === "market"` のものは新しい市場番号へ書き直す |

### 3.3 契約の預け金・海外遠征・後援（国家と人物の間）

| 資産・記録 | 起きる場面 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **護衛・駆除契約の預け金**（`EscortActiveContract.escrow`、`CullActiveContract.escrow`） | ① 人物の辞退（`resignEscortJob`、`resignCullJob`）と事前検査での死亡・不在（`forfeit`）<br>② 任務解決時の戦死（`outcome === "dead"`）と任務失敗（`outcome === "fail"`）<br>③ 掲示の失効・町喪失（`refund_half`） | ①・② どちらも国庫から引いたままどこにも戻らず消える（②は `forfeit` も通らない。T23）<br>③ 半額だけ国庫へ戻り、残り半額が消える（T23） | ①・② 雇われ側の不履行・失敗なので、契約の預け金は**全額を発注元の国庫（`state.treasury`、国が消えていれば §3.4 の承継先）へ戻す**<br>③ 掲示の失効・町喪失も、**全額を発注元の国庫へ戻す**（§4 の 1） |
| **護衛・駆除の負傷による出費**（`escortHire.ts` の `escort.injury`、`threatCullHire.ts` の `cull.injury`） | 護衛・駆除での負傷（`applyInjury`） | `character.wealth` から引いた分がどこにも入らず消える（T23） | **出費自体を無くす**。負傷の効果はクールダウンだけにする（§4 の 1） |
| **航海中の交易遠征の元手**（`OverseasExpedition.buyCost`、`purpose === "trade"` のみ） | 編集操作（`mergeStates`、`removeState`）で航海中に発注元の国が消えた時 | 帰港時に船だけ返し、交易の `buyCost` と利益はどこにも入らず `profit: 0` で終わる（T23） | **交易の遠征（`purpose === "trade"`）に限り**、帰港した港市場（`portMarketId`）の中心町を今治める国があればその国庫へ入れ、無所属の港になっていれば §2.2 の ① に従いその港町の領主口座（自由都市なら `burg.treasury`）へ入れる。植民（`colonizeInitial`）の `buyCost` は出航時の使い切り費用なので戻さず（成立した植民地の所属国だけを港町の今の国へ付ける）、貢納（`tribute`）・略奪（`raid`）は元手 0 |
| **後援の預託枠**（`PatronageDeposit` の蒸気ポンプ試験燃料 `fuelTrial`） | `minerals` の再生成 | 鉱山番号が振り直され、別の鉱山に付くか消える | 鉱山の鉱床 ID（`depositId`）で新しい `mineOperationId` へ付け替える。鉱山自体が無くなった時は、年次決済で期限切れとして落とす（既に支払い済みの後援費なのでお金の移動は起きない） |

### 3.4 町・国・州の消滅と全町喪失（消失と死蔵の解消）

| 場面 | 対象となる資産・債権・債務 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **町の削除**（`removeBurg`、編集操作） | ・町の家計（`householdWealth`）<br>・町の金庫（`burg.treasury`）<br>・町のギルド金庫（`GuildKnowledgeStock.treasury`）<br>・作業場の掛け（`craftCredit.owed`）<br>・市場の委託・売掛（`craftConsigned`、`claims.craft`） | `removed` の町と台帳に残ったまま永久に死蔵される | 1. **町の家計**: 住民の散る先である、そのセルの市場の**農村の家計**（`ruralHouseholdWealth`）へ移す（市場が無ければ同じ国の残る町へ人口比）<br>2. **作業場の掛け**: 先に `burg.treasury` から所属市場の現金へ返せるだけ返し、残りは貸し倒れとして記録を閉じる<br>3. **町の金庫の残りとギルド金庫**: §2.2 の ②（統治形態別の町の復帰先）へ移す<br>4. **市場にあるその町の委託品・売掛金**: 売れた時の受取先を §2.2 の ② へ付け替える |
| **国の統合と削除**（`mergeStates`、`removeState`、編集操作） | ・国庫（`state.treasury`）<br>・部門の財布（`departmentBalances`）<br>・家政の財布（`householdPurse`）<br>・海軍の未払い賃金（`navyWagesOwed`）<br>・借りている国債（`publicDebt`、`foreignDebt`、`foreignLoans`）<br>・他国へ貸している外債（他国の `foreignLoans[].creditorStateId`）<br>・国内の貸付の枠（`creditPoolBalance`） | `mergeStates` は元の国に残して死蔵する。`removeState` は記録を `{ i, removed: true }` に置き換え、台帳を通さず消す | `removeState` でも置き換えの前に引き継ぎを走らせる。**承継国**は、`mergeStates` では統合先の国、`removeState` では無し（無主地化）とする。<br>1. **国庫と部門の財布**: 承継国があれば同じ口座へ（`ecclesiastica` の枠が無ければ `treasury` へ）。承継国が無い（`removeState`）時は、旧領に残る町の `burg.treasury` へ人口比で分け、町も無ければセルの農村の家計へ移す<br>2. **家政の財布**: §2.2 の ③ へ移す（承継国があればその `state.treasury`、無ければ生存する旧為政者個人の `Character.wealth`、旧為政者もいなければ 1 と同じ。§4 の 2）<br>3. **海軍の未払い賃金**: `"stateId:burgId"` キーを、母港（`burgId`）を引き継いだ国のキーへ書き換えて合算する。母港が無所属になった時は旧国庫の移管前に払えるだけ払い、残りは貸し倒れとして台帳に記録して閉じる<br>4. **他国へ貸している外債**: 承継国があれば他国の `foreignLoans[].creditorStateId` を承継国へ書き換え、借り手と承継国が同じ国になった分は自己貸付として相殺し `foreignDebt` を再計算する（承継国が無い時は免除・貸し倒れとして台帳に記録して 0 にする。§4 の 4）<br>5. **借りている国債**: `mergeStates` では承継国へ合算する（他国との自己貸付分は相殺）。`removeState` では国内公債・外債とも免除・貸し倒れとして台帳に記録して 0 にする（§4 の 4）<br>6. **国内の貸付の枠**（`creditPoolBalance`）: お金ではなく貸し手の限度額（現金は首都市場にある）なのでお金は動かさず、`mergeStates` では承継国の枠に足し、`removeState` では落とす |
| **戦争で町をすべて失った国**（`captureBurg`、普段の進行） | 上と同じ国の口座と債務 | `state.removed` が立たず、町 0 の生きた国のまま国庫などを持ち続ける | 町も陸セルも 0 になった時点で**滅亡**させる（§4 の 5）。最後の町を奪った国を承継国とし、[conquestDisruption.ts](../../../src/extensions/economy/generators/conquestDisruption.ts) の散逸率を通した残りを、上の国の統合と同じ規則で移す |
| **領主の保持枠の廃止・州の削除**（`NobleHolding.retiredYear`、`removeState` / `removeEntity("province")`） | 領主のまとめ財布（`lordPurse["holding:<id>"]`、`lordPurse["province:<id>"]`） | 州を `{ i, removed: true }` に置き換えると、持ち主のいないキーとして残る | 保持枠が畳まれる時は同じ国の王領（`Monarchy` は `state.treasury`、`Theocracy` は `ecclesiastica`、`Republic`・`Union` は中心町の `burg.treasury` または `state.treasury`）へ戻す。州が消える時は、セルを引き継いだ新しい州の財布（無ければその国の `state.treasury`、国も無ければ残る町の `burg.treasury` → 農村の家計）へ移す |

### 3.5 人物の死亡時の実物所持品と取得原価

- **今の挙動**:
  - 現金（`PersonalCashAccount`）は、子への等分相続（`settlePersonalEstates`）と、子がいなければ 12 か月後に住んでいた町の家計へ渡す処理（`settleHeirlessEstates`、[heirless-estates.md](../heirless-estates.md)）がある。商会の出資持分（`characterPrincipal`）も出資者が亡くなっていれば市場本体の持分（`marketPrincipal`）へ移る。
  - 詳細レコードの省略（pruning）では `PersonSlot.retainedAssets` に `inventory`・`loadout`・`kit` が退避され、`cancelPerson` は所持品があると拒否する。
  - 一方、**死亡した人物・席の実物所持品（`Character.inventory` / `retainedAssets.inventory`）と取得原価（`characterInventoryCostBases`）には相続・処分の処理が無く、死んだ記録の上に残る**。
- **帰属の案**（詳細は §4 の 6）:
  - 相続する子が 1 人いる時は、所持品と `characterInventoryCostBases`（加重平均）をその子へ引き継ぐ。
  - 子がいない時は、`estateClaimMonths` 経過後に住んでいた町の市場の棚（`market.goods`）へ無償で戻し、`characterInventoryCostBases` の行を消す（§4 の 6）。
  - 子が複数いる時は、統治形態（`state.form`）や身分によって年長の子 1 人への実物の引き継ぎと、売って現金で等分する扱いを分ける。分け方は史料を調べてから決める（§4.1）。

## 4. 決めること（ゲーム仕様の判断）

2026-12-04 にユーザーが 1〜5 を決め、6 は子がいない時だけ決めた。子が複数いる時は史料の調査を待つ（§4.1）。下の各項の「案A」「案B」は決める前の候補の名前で、選んだ方を **決定** に書く。

1. **護衛・駆除の掲示失効（`refund_half`）の残り半分と、負傷出費の行き先**（T23 の前）:
   - 掲示失効: 案A＝半分を国庫へ戻し、残り半分を着手手当として受託した人物（死亡時は国庫）へ払う。案B＝全額を発注元の国庫へ戻す。
     - **決定: 案B**。全額を発注元の国庫（`state.treasury`、国が消えていれば §3.4 の承継先）へ戻す。
   - 負傷出費（`escort.injury`、`cull.injury`）: 案A＝契約地（または現在地）の町の家計へ治療・養生費として入れる。案B＝出費自体を無くす（クールダウンのみ）。
     - **決定: 案B**。`character.wealth` から引く処理を外し、負傷の効果はクールダウンだけにする。
2. **無政府（`Anarchy`）の消えた町の金庫と、消滅国の家政財布（`householdPurse`）の行き先**（T24 の前）:
   - 無政府の町が消えた時: 案A＝§2.2 ①（町単位の自治）と揃えて中央の `state.treasury` へ移す。案B＝公私未分離の軍閥として首領個人の `Character.wealth` へ渡す。
     - **決定: 案B**。首領個人の `Character.wealth` へ渡す。首領が生きていない時は、§2.1 の順に従い国庫（`state.treasury`）へ移す（この受け皿はユーザーの決定に無く、設計で補った）。
       - ここでの無政府（`Anarchy`）は国の形態の区分で、国（`State`）も国庫もある（形態名は Commune・Community・Council・Free Territory・Tribes）。国の無い土地は無所属（`state === 0`）で別に扱う。Anarchy の国庫は為政者の席（`state:<id>:court:ruler`）に付いた軍資金で、首領がいない間も部門への自動配分（`marshalcy` 75%）で従士の維持に使われ、次の首領が席に就くと受け継ぐ。
   - `Monarchy` / `Anarchy` の国が消えた時の `householdPurse`: 案A＝公庫と同じく承継国の `state.treasury` へ移す。案B＝生存する旧為政者個人の `Character.wealth` へ手元金として残す。
     - **決定: 案A、承継国が無い時は案B**。承継国（`mergeStates` の統合先、§4 の 5 の征服国）があればその `state.treasury` へ移す。承継国の無い `removeState` では、生存する旧為政者個人の `Character.wealth` へ残す。旧為政者も生きていない時は、承継国の無い国庫と同じく旧領の町の `burg.treasury` へ人口比で分ける（§3.4 の国の統合と削除の 1。この受け皿は設計で補った）。
3. **最後の 1 市場を消す時の商会の運転資金（`tradeWorkingCapital`）の分け方**（T24 の前）:
   - 案: `returnIdleCapital` と同じく、元本以下なら `marketPrincipal` と各 `characterPrincipal` の比で分け、元本を超える利益部分も通常の利益配分比で出資者・商人メンバー・中心町の領主口座へ分ける。
     - **決定: 案のとおり**。
4. **国が消える（`removeState`）時の国債（`publicDebt`、`foreignDebt`、貸している `foreignLoans`）の扱い**（T24・段 4 の前）:
   - `mergeStates` では承継国へ合算（自己貸付は相殺）でよいが、承継国の無い `removeState` では借り手・貸し手の国自体が無くなる。案: 国内公債（`publicDebt`）と他国から借りていた外債（`foreignDebt`）、および他国へ貸していた外債（他国の `foreignLoans`）をすべて免除・貸し倒れとして台帳に記録して 0 にする（現金自体は借り入れ時に既に動いているため、お金の総額は変わらない）。
     - **決定: 案のとおり貸し倒れにする**。
5. **戦争（`captureBurg`）で町をすべて失った国の扱い**（別タスク候補）:
   - 今のまま生きた国として国庫を残すか、町と陸セルが 0 になった時点で滅亡（最後の町を奪った国が承継し、`applyConquestPhysicalLoot` の散逸率を通した残りを移す）とするか。
     - **決定: 滅亡とする**。町と陸セルが 0 になった時点で国を滅亡させ、最後の町を奪った国を承継国として、散逸率を通した残りを `mergeStates` と同じ規則（§3.4）で移す。
6. **死亡した人物の所持品（`Character.inventory`）と取得原価（`characterInventoryCostBases`）の相続**（別タスク候補）:
   - 子が複数いる時: 案A＝年長の子 1 人へ実物のまま引き継ぐ（端数を出さない）。案B＝住んでいた町の市場へ売って現金にし、`PersonalCashAccount` に入れて等分する。
     - **未決**: 統治形態（`state.form`）や身分によって案Aと案Bを使い分ける。どの形態・身分でどちらにするかは史料を調べてから決める（§4.1）。
   - 子がいない時（`estateClaimMonths` 経過後）: 住んでいた町の市場の棚（`market.goods`）へ無償で戻し、`characterInventoryCostBases` の行を消す。
     - **決定: 案のとおり**（市場に買い取らせて代金を町の家計へ渡す別案は採らない）。

### 4.1 残る調査（§4 の 6、子が複数いる時）

統治形態（`state.form`）と身分ごとに、動産（実物の所持品）を長子 1 人が引き継ぐか（案A）、売って現金で等分するか・子の間で分けるか（案B）を史料で調べる。調べる観点:

- 身分（貴族・聖職者・都市の商人と職人・農民）ごとの動産の相続慣行。土地の相続（長子相続など）と動産の相続が別の規則だった例を区別する。
- 統治形態（君主制・共和制・神権制・連合・無政府）ごとの違い。とくに都市共和国の商人の遺産分割と、封建的な君主制の貴族の家産の違い。
- 人物の身分をゲームのどの値（職業・称号・領主の保持枠 `NobleHolding` の有無など）で見分けるか。

## 5. 進める順序との対応

1. **T23（護衛・駆除の契約の預け金と負傷出費、および交易遠征の帰港先）**: 2026-12-04 に済んだ（[settlement-remaining-tasks.md](settlement-remaining-tasks.md) の T23）。
2. **段 1〜2 と T19〜T22（市場の組み替え、統合の漏れ、農村家計・自家繊維の按分、精錬所の地金）**: 2026-12-04 に済んだ（[regeneration-balance.md](regeneration-balance.md) §10・§11、[settlement-remaining-tasks.md](settlement-remaining-tasks.md) の T19〜T22）。
3. **T24 と段 4（`removeMarket`、`removeBurg`、`mergeStates`、`removeState`、州削除の引き継ぎ）**: 2026-12-04 に済んだ（[settlement-remaining-tasks.md](settlement-remaining-tasks.md) の T24）。君主のいる国は Nobility が削除と統合を拒むため、国の引き継ぎは君主のいない国でしか通らない（同 T24 の「残したこと」）。
4. **全町喪失の国の滅亡（`captureBurg`）**: §4 の 5 で滅亡と決まった。3 の `mergeStates` の引き継ぎを使うので、3 の後に別タスクとして進める。
5. **死亡した人物の所持品の相続**: 子が 1 人・子がいない時は決まった。子が複数いる時は §4.1 の史料調査の後に決め、まとめて実装する。
