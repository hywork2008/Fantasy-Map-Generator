# 浮いた資産・債権の帰属設計（統治形態別の復帰と引き継ぎ）

- 作成日: 2026-12-04
- 状態: 設計の案。コードは変えていない。
- 関連する文書:
  - 再生成と保存則: [regeneration-balance.md](regeneration-balance.md)
  - 残る課題の一覧: [settlement-remaining-tasks.md](settlement-remaining-tasks.md)（T19〜T24）
  - 統治形態と財政の史料・設計: [polity-fiscal-regimes-historical.md](../../analytics/polity-fiscal-regimes-historical.md)、[state-treasury-department-budget.md](../state-treasury-department-budget.md)
  - 先行する決定: [settled-questions.md](../settled-questions.md)（「衰えて一覧から外れるギルドの会館の金庫をどこへやるか」）、[heirless-estates.md](../heirless-estates.md)、[rightsOwnership.ts](../../../src/extensions/economy/generators/rightsOwnership.ts)

## 1. 背景と問題

市場の統合・個別削除・領域の塗り直し、鉱山の移動、契約の中断、町や国の消滅、および再生成において、元の持ち主を離れたお金・商品・債権・仕掛品が次のいずれかになっている箇所がある。

1. **消滅**: 誰の口座・在庫にも移らず消える（市場の個別削除 `Markets.removeMarket`、護衛・駆除契約の没収時の取り置き `escrow`、滅亡国の海外遠征の元手 `OverseasExpedition.buyCost`、統合時の委託穀物 `consignedGrain`・教区の穀物 `parishGrainStore`・返す容器 `returnableContainerLedger`、移動した精錬所の未販売の地金 `heldIngots` など）。
2. **死蔵**: `removed = true` になった国や町の記録の上にお金が残る（`readMoneyBalances()` は `removed` も数えるため決済報告の残差には出ないが、経済の中で二度と使われない）。
3. **偏り・置き去り**: 農村が複数の市場に分かれる時に最初の 1 市場が農村の家計（`ruralHouseholdWealth`）を全額取る（T19）、または農村セルが別の市場へ移っても農家の自家亜麻（`gardenFlaxStock`）・自家羊毛（`homeWoolStock`）が元の市場に残る。

経済の保存則（[regeneration-balance.md](regeneration-balance.md) §4.1）を普段の進行でも再生成でも成り立たせるため、「持ち主を離れた資産・債権を誰へ移すか」の規則を統治形態（`state.form`）と既存の権利モデルに合わせて定める。

## 2. 帰属の一般原則

既存の 2 つの決定——ギルド会館の金庫の復帰（[guildKnowledge.ts](../../../src/extensions/economy/generators/guildKnowledge.ts) の `passOnDecayedHallTreasury`）と、相続人の無い遺産の帰属（[heirless-estates.md](../heirless-estates.md)）——および [polity-fiscal-regimes-historical.md](../../analytics/polity-fiscal-regimes-historical.md) の統治形態別の金庫構造を一般化し、次の 4 原則とする。

### 2.1 優先順位（4 段）

1. **機能の後継（合流・承継）**: 同じ役割を引き継ぐ主体がある時は、そこへそのまま移す（同じ町の最大技術ギルド、中心を引き継ぐ市場、併合・領土継承した国 `successorState`）。
2. **土地と住民への追随（属地）**: 市場や国の所有物ではなく、その土地の農家・町民・教区に属する財は、セルや町の移動先へ人口比で移す。
3. **特許・統治権の持ち主への復帰（統治形態別）**: 後継の団体が無い公的資産・特許事業（ギルド会館、後継市場の無い市場の純資産、廃絶した町の公庫など）は、それを認可・支配していた上位の財布へ統治形態（`state.form`）に従って戻す（§2.2）。
4. **外部（`external`）への計上**: 無人の孤島で国も町も市場も無いなど、上の 1〜3 の受け皿が世界に 1 つも無い時、または物理的な破壊・腐敗（戦火の焼失、難破、傷み）である時だけ、台帳にチャネルを出して経済の外へ出す。無言で捨てない。

### 2.2 統治形態別の復帰先（特許の復帰と公金の承継）

[polity-fiscal-regimes-historical.md](../../analytics/polity-fiscal-regimes-historical.md) §2〜§3 と [state-treasury-department-budget.md](../state-treasury-department-budget.md) §1〜§3 の通り、統治形態ごとに「公の富と権限がどの財布に宿るか」が異なる。既存の `getTownLordAccount`（[rightsOwnership.ts](../../../src/extensions/economy/generators/rightsOwnership.ts)）を第 1 段（町が存続する時）とし、町や国そのものが消える時の第 2 段・第 3 段を次の表で定める。

| 統治形態（`state.form`） | 史実の金庫の主役 | ① 町の中の団体・市場が消える時（町は存続） | ② 町そのものが廃絶する時（`burg.removed`） | ③ 国が滅亡・統合される時の家政財布（`state.householdPurse`） |
| --- | --- | --- | --- | --- |
| **Monarchy**（君主制） | 王権（王領・特権）と封建領主の重層 | 首都は国庫（`state.treasury`）。ほかの町はセルの土地の領主（`NobleHolding` → 領主の `Character.wealth` または `lordPurse`、無ければ州の `lordPurse`、王領のみなら `state.treasury`） | セルの土地の領主 → 無ければ国庫（`state.treasury`） | 旧君主が生きていれば王室の手元金として旧君主の `Character.wealth` へ。不在なら承継国の `state.treasury` |
| **Republic**（共和制） | 都市・共和国の公庫（合議、元首私財は薄い） | 町の金庫（`burg.treasury`） | 共和国の中央公庫（`state.treasury`） | 公職に付く公金なので個人へは渡さず、承継国の `state.treasury` |
| **Theocracy**（神権制） | 教会会計（Camera・司教座・聖職禄） | 世俗の土地領主がいればその領主、無ければ国の教会庁（`departmentBalances.ecclesiastica`、無ければ `state.treasury`） | 国の教会庁（`ecclesiastica`）→ 無ければ `state.treasury` | 教会会計に戻すため、承継国の `ecclesiastica`（無ければ `state.treasury`） |
| **Union**（連合） | 構成領邦・自治都市ごとの会計（中央は薄い） | 町の金庫（`burg.treasury`） | 同じ州が生きていれば州都の `burg.treasury` または州の `lordPurse`（`province:<id>`）→ 無ければ中央の `state.treasury` | 公職に付くため個人へは渡さず、承継国の `state.treasury` |
| **Anarchy**（無政府・軍閥） | 首領と従士の軍資金（公私の境が無い） | 町の金庫（`burg.treasury`） | 首領（`getRulerId`）が生きていればその `Character.wealth`、不在なら元帥府（`marshalcy`）または `state.treasury` | 首領が生きていればその `Character.wealth`、不在なら承継国の `state.treasury` |
| **無所属（`state === 0`）** | 自由都市・村落共同体 | 町の金庫（`burg.treasury`）※注 | セルの属する市場の農村の家計（`ruralHouseholdWealth`） | — |

> **※注（無所属の自由都市）**: 今の `getTownLordAccount` は `state === 0` の町で `null` を返し、ギルド会館の金庫が `guild.hallDecayed` で消える。自由都市は自治コミューンそのものなので、`Republic` と同じく自分の `burg.treasury` へ戻す。

## 3. 資産・債権ごとの帰属設計

### 3.1 市場に関わる資産・在庫・債権（統合・個別削除・領域変更・組み替え）

| 資産・債権・記録 | 起きる場面 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **農村の家計**（`FoodLedger.ruralHouseholdWealth`） | 市場の統合・領域変更・組み替え | 統合で 2 市場以上に分かれると最初の 1 市場が全額取る（T19）。新設市場へは翌月まで遅延（`pendingFarmMoves`） | **移動したセルの農村人口の割合**で、塗り直し前の残高スナップショットから一度に各移動先市場の `foodLedger` へ分ける。どの市場にも入らないセルの分は、旧中心町の家計（`BurgMarketLedger.householdWealth`）へ移す |
| **農家の自家亜麻・自家羊毛**（`Market.gardenFlaxStock`、`homeWoolStock`） | 領域の塗り直し・組み替え | 統合（`absorbMarketHoldings`）では移るが、領域変更では元の市場に残る（T22） | 農村の家計と同じく、**移動したセルの農村人口の割合**（または該当産出セルの割合）で移動先の市場へ分ける |
| **市場の現金・商会の運転資金・在庫**（`balance`、`tradeWorkingCapital`、`goods`） | 市場の個別削除（`Markets.removeMarket`） | 隣に市場があっても `market.removed` で全額・全量を捨てる（T24） | 塗り直しで領域を引き継ぐ市場がある時は、`dissolveMarket` と同じく引き継ぐ市場へ吸収させる。**最後の 1 市場を消した時**（引き継ぐ市場が無い時）は、①出資者の持分（`characterPrincipal`）を生存中の人物の `Character.wealth` へ返し、②残りの現金と運転資金を中心町の領主（§2.2 の ①）へ戻し、③棚と穀倉の在庫だけ `market.removed` で台帳に出して閉じる |
| **委託穀物**（`FoodLedger.consignedGrain`） | 市場の統合・組み替え | 吸収先に `foodLedger` があると消え、他市場のキーも古いまま（T20） | 吸収先の `consignedGrain` へ合算し、全市場の `consignedGrain` のキー（輸出元の `marketId`）を新しい市場番号へ付け替える。預かり市場と輸出元市場が同じ市場になった分は自己委託なので `consignedGrain` から外す（穀物自体は既にその市場の穀倉にある） |
| **教区の十分の一税の穀物・施しの取り置き・領主の取り分の累計**（`parishGrainStore`、`parishAlms`、`parishAlmsPending`、`lordsDuesAccrual`） | 市場の統合・組み替え | 吸収先に `foodLedger` があると消える（T20） | 吸収先の `foodLedger` へ合算する（`parishAlms` は 12 か月の枠ごとに足す） |
| **返す容器の台帳**（`Market.returnableContainerLedger`） | 市場の統合・組み替え | 引き継がれずに消える（T20） | 空樽・貸し出し中の樽・輸送中の樽（`circulation`、`orchardCasks`、`wineCasksInService`、`beerCasksInService` と累計）を吸収先の市場へ合算する |
| **委託中の手工業品・干し草**（`craftConsigned`、`ruralHayConsignedLots`） | 市場の統合・組み替え | `absorbMarketHoldings` で合算済み | 今のまま吸収先へ合算し、[regeneration-balance.md](regeneration-balance.md) §4.1 の検査対象に加える |
| **町の作業場の掛け**（`BurgMarketLedger.craftCredit.owed`） | 町が別の市場へ移る時 | 債権者番号を持たず、今の `burg.market` へ返す | 町を受け取る新しい市場が引き継ぐ（今の挙動を仕様とし、検査対象に加える） |
| **家畜の来歴ロットと枝肉**（`slice.livestockLots`、`slaughter.portions`） | 市場の統合・組み替え | `marketId` と `locationId: "market:<番号>"` が古いまま残り、個別屠畜の来歴検査で落ちる | ロットと出荷記録の `marketId`・`locationId`・`ownerId`（`fleet:<番号>:…`）を引き継ぎ先の市場番号へ付け替える（物理在庫ではないので商品総量には足さない） |

### 3.2 採掘・精錬・塩・輸送手段の注文

| 資産・債権・記録 | 起きる場面 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **精錬所の未販売の地金**（`SmelterOperation.heldIngots`） | 鉱山の市場・町の移動（毎月の `reanchorOperations` と組み替え） | `SmelterOperations.generate()` が `relocated` 判定で `heldIngots` を捨てる（T21） | 精錬所の設備に積まれた地金なので、**精錬所に残したまま新しい `marketId` へ引き継ぐ**（以後の月で新しい所属市場の値段が床を超えたら放出される） |
| **塩田の所有権・番号と塩の荷**（`Saltworks`、`SaltShipment`、`claims.salt`） | 市場の組み替え | `SaltLogistics.generate()` が塩の荷を消し、所有者を国に戻し、番号を振り直す | 組み替えでは作り直さず、各塩田の `marketId` と `SaltShipment` の発着市場だけを付け替える（民間の持ち主と `claims.salt` の債権者番号を保つ） |
| **輸送手段の建造注文**（`TransportAssetOrder` の `reservedWages`・`reservedMaterials`） | 市場の統合・組み替え・注文の取り消し | 統合では `marketId` を付け替えるが、再生成では `clear()` で消える | 組み替えでも消さずに引き継ぎ先の市場へ `marketId` を付け替える。経済全体の初期化（§4.3）や注文の取り消しでは、未払いの `reservedWages` を発注市場の `balance` へ、未使用の `reservedMaterials` を市場の棚へ戻してから閉じる |
| **商船と商船の建造注文**（`waterAssets`、`MerchantVesselOwnership`、`merchantHullOrders`） | 市場の統合・組み替え | 統合は商船のある市場を避ける。再生成は `waterAssets` を消す | 母港の町（`homeBurgId`）の新しい所属市場へ `waterAssets` と `merchantHullOrders` のキーを付け替える。`MerchantVesselOwnership` で `ownerKind === "market"` のものは新しい市場番号へ書き直す |

### 3.3 口座外の契約エスクロー・海外遠征・後援（国家と人物の間）

| 資産・記録 | 起きる場面 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **護衛・駆除契約の取り置き**（`EscortActiveContract.escrow`、`CullActiveContract.escrow`） | ① 人物の辞退・死亡・任務失敗（`forfeit`）<br>② 掲示の失効・町喪失（`refund_half`） | ① 国庫から引いたままどこにも戻らず消える（T23）<br>② 半額だけ国庫へ戻り、残り半額が消える（T23） | ① 雇われ側の不履行・失敗なので、預けていた取り置きは**全額を発注元の国庫（`state.treasury`、国が滅んでいれば §3.4 の承継先）へ戻す**<br>② 雇い主側の都合・掲示失効による途中終了なので、半分を発注元の国庫へ戻し、**残り半分は着手手当として受託した人物の `Character.wealth` へ払う**（人物が既に死亡していれば全額を国庫へ戻す） |
| **駆除の負傷による出費**（`threatCullHire.ts` の `applyInjury`） | 駆除での負傷 | `character.wealth` から引いた分がどこにも入らず消える（T23） | 治療・養生の支払いとして、契約地の**町の家計（`BurgMarketLedger.householdWealth`）**へ入れる（町が無ければ農村の家計） |
| **航海中の海外遠征の元手**（`OverseasExpedition.buyCost`） | 航海中に発注元の国が滅亡（`state.removed`）した時 | 帰港時に船だけ返し、`buyCost` と利益はどこにも入らず `profit: 0` で終わる（T23） | 帰港した港市場（`portMarketId`）の中心町を今治める国（承継国）があればその国庫へ入れ、無所属の港になっていれば§2.2 の ① に従い**その港町の領主口座（自由都市なら `burg.treasury`）**へ入れる（難破・海賊による喪失は今まで通り `external` への損失） |
| **後援の預託枠**（`PatronageDeposit` の蒸気ポンプ試験燃料 `fuelTrial`） | `minerals` の再生成 | 鉱山番号が振り直され、別の鉱山に付くか消える | 鉱山のセル（または鉱床 ID `depositId`）で新しい `mineOperationId` へ付け替える。鉱山自体が無くなった時は、年次決済で期限切れとして落とす（既に支払い済みの後援費なのでお金の移動は起きない） |

### 3.4 町や国そのものが消える時（死蔵の解消）

| 消える主体 | 残っている資産・債務 | 今の挙動 | 帰属先（設計） |
| --- | --- | --- | --- |
| **町の廃絶**（`removeBurg` などで `burg.removed = true`） | ・町の家計（`householdWealth`）<br>・町の金庫（`burg.treasury`）<br>・町のギルド金庫（`GuildKnowledgeStock.treasury`）<br>・作業場の掛け（`craftCredit.owed`）<br>・市場の委託・売掛（`craftConsigned`、`claims.craft`） | `removed` の町と台帳に残ったまま永久に凍結（死蔵）される | 1. **町の家計**: 住民の散る先である、そのセルの市場の**農村の家計**（`ruralHouseholdWealth`）へ移す（市場が無ければ同じ国の残る町へ人口比）<br>2. **作業場の掛け**: 先に `burg.treasury` から所属市場の現金へ返せるだけ返し、残りは貸し倒れ償却する<br>3. **町の金庫の残りとギルド金庫**: §2.2 の ②（統治形態別の町の復帰先）へ移す<br>4. **市場にあるその町の委託品・売掛金**: 売れた時の受取先を §2.2 の ②（または離散した職人の農村の家計）へ付け替える |
| **国の統合・滅亡**（`mergeStates`、全土喪失で `state.removed = true`） | ・国庫（`state.treasury`）<br>・部門の財布（`departmentBalances`）<br>・家政の財布（`householdPurse`）<br>・海軍の未払い賃金（`navyWagesOwed`）<br>・国債（`publicDebt`、`foreignDebt`） | `mergeStates` でも征服滅亡でも、軍隊以外は移さず `removed` の国に永久凍結（死蔵）される | **承継国**（`mergeStates` は統合先の国、それ以外は旧首都セルを領有する国 → 無ければ旧領の人口を最も多く引き継いだ国）を決める。<br>1. **国庫と部門の財布**: 承継国の同じ口座へ移す（`ecclesiastica` は承継国に枠が無ければ `treasury` へ）。承継国が無い（無主地化）時は、旧領に残る町の `burg.treasury` へ人口比で分け、町も無ければセルの農村の家計へ戻す<br>2. **家政の財布**: §2.2 の ③（`Monarchy`・`Anarchy` は生存する旧為政者の `Character.wealth`、ほかは承継国の公庫・教会庁）へ移す<br>3. **海軍の未払い賃金**: 母港の町（`burgId`）を引き継いだ国へ移す（母港が無所属になった時は旧国庫の移管前に清算し、残りは消す） |
| **領主の保持枠・州の廃止**（`NobleHolding.retiredYear`、`province.removed`） | 領主のまとめ財布（`lordPurse["holding:<id>"]`、`lordPurse["province:<id>"]`） | キーが残ったまま誰も読まなくなることがある | 保持枠が畳まれる時は同じ国の王領（`Monarchy` は `state.treasury`、`Theocracy` は `ecclesiastica`、`Republic`・`Union` は中心町の `burg.treasury` または `state.treasury`）へ戻す。州が消える時は、セルを引き継いだ新しい州の財布（無ければ国の `state.treasury`）へ移す |

### 3.5 人物の死亡・抹消時の実物所持品

- **お金と商会出資**: 現金（`PersonalCashAccount`）は既に子への相続 → 12 か月後に住んでいた町の家計へ渡る仕組み（[heirless-estates.md](../heirless-estates.md)）があり、商会への出資持分（`characterPrincipal`）も出資者が亡くなっていれば市場本体の持分（`marketPrincipal`）へ移る（[merchantTradeCapital.ts](../../../src/extensions/economy/generators/merchantTradeCapital.ts)）。
- **実物の所持品（`Character.inventory`）**: 人物が名簿から完全に外れる時（相続する子も後継の席も無い時）、持っている商品があれば住んでいた町の所属市場の棚（`market.goods`）へ無償で戻す（遺品整理・市での競売に相当。代金は既に死者の遺産が町の家計へ行くのと対になる）。

## 4. 決めること（実装前の確認）

1. **戦争で滅亡した国の国庫の扱い**: `mergeStates`（平和的な国家統合）では 100% 承継国へ移すのが自然だが、戦争で最後の町が落ちて国が滅亡した時も残った国庫を 100% 征服国へ移すか、[conquestDisruption.ts](../../../src/extensions/economy/generators/conquestDisruption.ts) と同じく一部（`1 - CONQUEST_CONFISCATE_FRACTION`）を戦乱による散逸（`external`）とするか。案: 最後の首都陥落の時点で `applyConquestPhysicalLoot` と同じ散逸率を通し、残りを征服国へ移す。
2. **滅亡した国の国債（`publicDebt`・`foreignDebt`）**: 平和統合（`mergeStates`）では承継国が引き継ぎ、武力征服による滅亡では国内公債（`publicDebt`）は踏み倒し（0 に戻す。元の貸し手である市場の現金は借り入れ時に既に動いているため、追加でお金は消えない）、対外債務（`foreignDebt`）は債権国との関係悪化と引き換えに消すか引き継ぐか。段 4（国の再生成・統合の整備）の前に決める。
3. **進める順序との対応**:
   - **市場の統合・領域変更・精錬所**（§3.1、§3.2）は、[regeneration-balance.md](regeneration-balance.md) の段 2（および T19〜T22）で一緒に直す。
   - **護衛・駆除の `escrow` と海外遠征の `buyCost`**（§3.3、T23）は独立しており、単独の小さな修正として先に閉じられる。
   - **市場の個別削除と町・国の `removed` の死蔵解消**（§3.1 の `removeMarket`、§3.4、T24）は、[regeneration-balance.md](regeneration-balance.md) の段 4（町・国の再生成の整備）と合わせて進める。
