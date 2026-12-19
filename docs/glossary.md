# 用語集（日本語の呼び名と識別子）

文書の日本語の呼び名と、コードの識別子を結ぶ表。使い方の規則は [AGENTS.md](../AGENTS.md) の「文書の用語」。

- 載せるのは、呼び名がゆれやすい語や、日本語からコードを探しにくい語だけ。
- 「ほかの呼び名」は、既存の文書を検索する時に使う。新しく書く時は「呼び名」を使う。
- FMG 全般の英語の用語は [upstream/domain/glossary.md](upstream/domain/glossary.md)。

## 世界の設定

地図ごとに保存される。キーの一覧は [worldSettings.ts](../src/simulation/worldSettings.ts) の `WORLD_SETTING_KEYS`。「新しい地図」は、ブラウザなどの実行環境に値が保存されていない時の既定。「キーの無い地図」は、`worldSettings` はあるがそのキーが無い地図。

| 識別子 | 呼び名 | ほかの呼び名 | 新しい地図 | キーの無い地図 | 設計書 |
| --- | --- | --- | --- | --- | --- |
| `fmg-long-distance-trade` | 遠距離交易 | 長距離交易、遠隔地交易（一般の意味で使う文書もある） | `on` | オフ | [long-distance-merchant-reach-capital.md](plan/long-distance-merchant-reach-capital.md) |
| `fmg-money-supply` | 通貨の供給 | お金の量、貨幣供給、通貨供給 | `on` | オフ | [money-supply-mint.md](plan/money-supply-mint.md) |
| `fmg-caravan-raids` | 隊商の襲撃 | キャラバンの襲撃 | 値なし（襲われる） | 襲われる（`off` で止まる） | [goods-physical-units.md](plan/goods-physical-units.md) §12.7 |
| `fmg-technology-erroneous-knowledge` | 誤った知識 | 誤った医療、迷信の医療 | `on` | オフ | [technology-tree-and-erroneous-knowledge.md](plan/technology-tree-and-erroneous-knowledge.md) §8.4 |
| `fmg-technology-erroneous-abandonment-rate` | 誤った知識の廃れの速さ | 廃れの率 | 値なし（0.05/年） | 0.05/年 | [technology-tree-and-erroneous-knowledge.md](plan/technology-tree-and-erroneous-knowledge.md) §5.3 |
| `fmg-burg-uprisings` | 強訴と一揆 | 町の蜂起、民の蜂起 | 値なし（オフ） | オフ | [famine-relief-and-discontent.md](plan/famine-relief-and-discontent.md) §4.8 |
| `fmg-burg-defection` | 町の離反 | 町の独立、寝返り | 値なし（オフ） | オフ | [burg-defection.md](plan/burg-defection.md) §5 |
| `fmg-war-goal-patience` | 戦の目標を待つ月数 | 戦の目標の期限 | 値なし（12か月） | 12か月 | [war-status-review.md](plan/war-status-review.md) §5.2 |
| `fmg-war-rear-burden` | 後ろの町の戦の負担 | 後方の戦の負担、銃後の負担 | 値なし（0.3） | 0.3 | [war-status-review.md](plan/war-status-review.md) §5.3 |

## 誤った知識（技術グラフ）

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `humoralTheory` | 四体液説 | 体液病理説、ガレノス医学 | 誤った知識。瀉血の前提 |
| `therapeuticBloodletting` | 瀉血 | 放血、刺絡 | 誤った知識。病人の回復を遅らせ、悪化を早める |
| `numericalClinicalMethod` | 数量的臨床観察 | 数量的方法、臨床統計 | 瀉血を置き換える知識（Louis、1835年） |
| `abandonment` | 廃れ | 放棄の割合 | 古い実践をやめた人の割合（0〜1）。段階は下げない |
| `medicalDoctrine` | 医療の教え | 治療の流儀 | 国が書き出す、誤った医療の実践の割合（`State.medicalDoctrine`） |
| `mercurialTherapy` | 水銀療法 | 辰砂の燻蒸、水銀の塗り薬 | 誤った知識。梅毒の悪化を抑えるが、水銀中毒で健康と命を削る |
| `germTheory` | 細菌説 | 病原菌説 | 病気は微生物が起こすという知識。四体液説を置き換える |
| `arsenicalChemotherapy` | ヒ素系化学療法 | サルバルサン、アルスフェナミン（`arsphenamine`） | 水銀療法を置き換える知識（1910年）。梅毒を治す |
| `miasmaTheory` | 瘴気説 | ミアズマ説 | 誤りだが役に立つ知識。町に汚物を片付けさせるが、下水を川へ流して下流の飲み水を汚す |
| `mercurialTherapySupply` | 水銀療法の材料の記録 | 薬種商の水銀 | Economy が国・市場ごとに残す、梅毒の患者の数と、`Mercury` / `Cinnabar` が足りた患者の数。翌年の水銀の手に入りやすさになる |
| `greatPox` | 梅毒 | 大痘瘡 | 性で移る慢性の病気。成人だけがかかり、大きな町・港・人の交わりの多い時代ほどかかりやすい |
| `contactMobility` | 人の交わり | 人の行き来 | 国の中で見知らぬ人と交わる度合い（0〜1、`State.contactMobility`）。時代と戦争で決まる |
| `venerealDiseasePressure` | 梅毒の圧力 | 性病の圧力 | 町の大きさ × 人の交わりで決まる、梅毒のかかりやすさ（0〜1） |

## 町の不満と一揆

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `burg.discontent` | 町の不満 | 都市の不満、民の不満 | 町（近郊の農村の人を含む）の不満（0〜100）。税の期ごとに決まる |
| `burg.reliefGrievance` | 救済の不足 | 救済への不満 | 凶作の救済が、民の期待より少なかった分（0〜1）。12か月、不満を増やす |
| `petition`（`burg.unrestStage`） | 強訴 | 訴願、直訴 | 不満の高い町が為政者に訴える段。為政者は施しを足すか拒む。合法の訴願も含めてこう呼ぶ |
| `uprising`（`burg.unrestStage`） | 一揆 | 蜂起、反乱 | 町と近郊が国へ人頭税・領主の取り立て・売上税を払わない段。塩の租税反乱（`saltPolicy.revolt`、国ごと）とは別 |
| `getBurgBonds()` | 町の紐帯 | 町の連帯、町のつながり | 同じ国の町の組ごとの結び付き（0〜1）。近郊が接するか同じ市場で、同じ文化・信仰ほど強い |
| `contagionShift` | あてられる | 一揆の伝染、巻き込まれ | 一揆の町と紐帯のある町の、一揆に入る線と収まる線が下がること |
| `burg.unrestInvitedBy` | 誘い | 一揆への誘い、加勢 | 一揆の町に誘われ、不満が溜まりきらなくても一揆に加わること。誘った町を残す |
| `burg.defection` | 離反 | 独立、離脱 | 長引いた一揆の町が近郊と共に国を離れること。`kind` は自治（`autonomy`）か寝返り（`defection`） |
| `autonomy`（`burg.defection.kind`） | 自治 | 独立、自治都市、コミューン | 国を持たない町になること。`independentGovernance.form` は `free_commune` |
| `defection`（`burg.defection.kind`） | 寝返り | 内応、離反（狭い意味） | 食べ物に余裕のある敵対する隣の国に移ること。元の国とは直ちに `Enemy` になる |
| `independentGovernance.leagueId` | 町の同盟 | 都市同盟、一揆の同盟 | 共に自治になった町の組。攻められた町に民兵を送り、編入は同盟ごと |

## 市場の交易のお金（`MarketTreasury`）

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `tradeWorkingCapital` | 商会の運転資金 | 商会の資本、商人の元手 | 商会が交易に使うお金 |
| `tradeCapitalLocked` | 荷に固定した資金 | 途中の荷の資金 | `tradeCapitalPaid` が真なら支払い済みの原価（現金ではない）。それ以外は `tradeWorkingCapital` の内側の予約 |
| `tradeEscrow` | 取り置き | 預かり | 輸入側の市場が、途中の荷のために `balance` から先に出したお金 |

## 口座の外のお金

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `EscortActiveContract.escrow`、`CullActiveContract.escrow` | 契約の預け金 | 護衛・駆除の預け金 | 護衛や駆除の契約を受けた時、国庫から先に出して完了まで契約の記録に置くお金。市場の「取り置き」（`tradeEscrow`）と区別する |

## 農村の家の羊毛

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `homeWoolStock` | 家の取り置きの羊毛 | 家の取り置き、手元の羊毛 | 農村の家が、刈った羊毛を市場に出す前に、家の衣服と毛布のために残す羊毛（市場ごと）。市場の「取り置き」（`tradeEscrow`、お金）と区別する |
| `homeWoolKeepMonths` | 取り置く月数 | `HOME_WOOL_KEEP_MONTHS`（前の定数） | 家が取り置く、家の羊毛の月の必要量（`woolNeedLots`）の月数。設定で、新しい地図での既定は6 |
| `isClosedWoolMarket`、`getWoolOpenMarketIds` | 閉じた市場（羊毛） | 港でない市場 | 羊毛を地図の外へ出す港の市場（`getWoolExportPortIds`）でなく、そこへ羊毛を運べる取引の道も無い市場。2026-12-19 までは「港を持たない市場」だった（[labor-per-good.md](plan/labor-per-good.md) §10.23） |

## 市場の間の取引

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `collectGlobalTradeOpportunitiesForGood` の `candidate` | 普通の取引 | 自然な余りの取引 | 自身の需要で足りない市場（羊毛では外国の買い手のいる港も）へ、余った市場から運ぶ取引 |
| `addSpeculativeGlobalTradeOpportunities`、`estimateSpeculativeTrade` | 投機の取引 | 投機、投機的経路 | 需要で足りない市場が無くても、値段の差で運ぶ取引。行き先の値段で売る（2026-12-19 から、[wool-caravan-speculation-20261219.md](analytics/wool-caravan-speculation-20261219.md)） |
| `saleUnitPrice` | 決めた値段 | 知らせの売値、決めた時の売値 | 商家が取引を決めた時の行き先の値段。頼まれた荷はこの値段で払い、押し売りの荷は着いた日の行き先の値段で売る（[labor-per-good.md](plan/labor-per-good.md) §10.25・§10.26） |
| `ruralGoodsReceivable` | 農村の家の品の掛け | 農村の家の掛け | 農村の家が、家の品を現金で払えない分を市場から掛けで取った額（市場の貸し）。上限は農村の家の月の入りの `ruralGoodsCreditMonths` か月分で、翌月から町の品の予算で先に返す（[labor-per-good.md](plan/labor-per-good.md) §10.32） |
| `townGoods`（`claims`） | 町の家の品の掛け | 町の家の掛け | 町の家が、家の品を財布の蓄えを超える分で払えない分を市場から掛けで取った額（町ごと、市場の貸し）。上限は町の家の月の入りの `townGoodsCreditMonths` か月分で、翌月から先に返す。上限を超える分は只で取る（[labor-per-good.md](plan/labor-per-good.md) §10.33） |
| `orderedByImporter` | 頼まれた荷 | 注文の荷 | 自身の需要で足りない市場が頼んだ荷。運んでいる間の値下がりは輸入する市場が負う。印の無い荷は押し売りの荷（投機の取引）で、商家が負う（[labor-per-good.md](plan/labor-per-good.md) §10.26） |

## 再生成

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `repartitionMarkets`（コマンド `regenerate` の `markets`） | 組み替え | 市場の再生成 | 動いている世界で、市場の範囲と所属だけを変える。お金・商品・債権の総量は変わらない（[regeneration-balance.md](plan/economy/regeneration-balance.md) §4.2） |
| `initializeEconomy`（コマンド `regenerate` の `economy`） | 経済の初期化 | 経済の再生成、Tools の Economy | 経済を、新しい地図と同じ手順で開始時の状態から作り直す。消したお金と作ったお金を `external` に出す（同 §14） |
| `external`（`AccountKind`） | 外部 | 経済の外 | 世界の外とのお金の出入りを表す、台帳の口座の種類 |

## 武具と鍛冶の注文

設計は [arms-stockpile.md](plan/arms-stockpile.md)。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `MetallurgAssetLedger`（`ownerKind: "state"`） | 武具庫 | 国の武具、兵の装備の帳簿 | 国が持つ武具・馬具・銃・大砲の目標（`targetUnits`）と使える数（`serviceableUnits`） |
| `MetallurgWorkOrder` | 鍛冶の注文 | Metallurg の作業、作業の注文 | 武具庫と町の道具のために鍛冶へ出す注文。新しく作る注文（`newBuild`）と手入れの注文（`maintenance`）、消耗品の注文（`consumable`）がある |
| `militiaArmsKgPerPerson`、`HOUSEHOLD_IRONWARE_GOODS` の Arms | 民兵の武具 | 家の武具 | 家が置く民兵の武具。住民1人あたりの鉄で数え、家が耐用年数で買い替える |
| `armsBuildUpYears` | 揃える年数 | 武具庫を揃える年数 | 武具庫の足りない分を、毎月 目標 ÷（年数 × 12）ずつ注文して揃える年数 |
| `fixtureLotsPerMonth`、`getCalibratedMonthlyLots()` | 町の下限 | 町の目標、生産の下限、floor | 町の人の数から出す、鍛冶などが毎月作る量の下限。延べ棒の値段の需要（`addCalibratedMetalInputDemand()`）の元にもなる |

## デバッグ命令

設計は [simulation-debug-commands.md](plan/simulation-debug-commands.md)。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `debug.*`（`defineDebugCommand()`） | デバッグ命令 | デバッグ API、debug コマンド | 世界の値を一つずつ直に変える命令。普段の不変条件（段階を下げない、保存則など）を守らない。技術の前提のつながりだけは守る |
| `runDebugScenario()` | 場面のファイル | シナリオ、場面 | デバッグ命令と時間を進める段を並べた JSON。`window.fmg.debug.run()` と `npm run sim -- --commands` で流す |
| `SimulationContext.debug` | 命令の記録 | debugLog、God mode の印 | 世界を変えたデバッグ命令の一覧。地図と一緒に保存し、計測の時にその地図を見分ける |
| `SimulationContext.debug.pins`（`pin: true`） | 固定の印 | pin、固定 | デバッグ命令で書いた値を、毎年・毎月の計算し直しで戻さないための印。`debug.unpin` で外す。host の値は `debug.pins` に、拡張の値はその拡張の slice に持つ |

## CE meshless 集落群・拠点複合体

設計は [ce-meshless-burg-group-generation.md](plan/ce-meshless-burg-group-generation.md)。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `SettlementGroup`、`burg.group` | 集落群 | グループ、burg group | FMG の 9 種集落分類（既定 `"auto"` で解決） |
| `compound`（`src/city-editor/generators/vector/compound/`） | 拠点複合体 | 特殊 4 種、複合体 | `fort`・`monastery`・`caravanserai`・`trading_post` を扱う独立生成エンジン |
| `fort` | 砦 | 城塞拠点、要塞 | 守備隊・軍営を中心とし一般住宅街区を持たない軍事拠点 |
| `monastery` | 修道院 | 修道院複合体 | 内郭回廊と外郭 *curia* を中心とする宗教拠点 |
| `caravanserai` | 隊商宿 | ハン、キャラバンサライ | 中庭型本館・大厩舎・囲い場を中心とする街道交易宿 |
| `trading_post` | 交易所 | 商館、木柵交易所 | 木柵郭・倉庫・船着場・季節野営からなる交易拠点 |
| `hamlet` | 小村 | 端村 | 1 列トフトのみの最小農村集落（〜100 人） |
| `coreHousedPopulation`（`doc.urban.report.coreHousedPopulation`） | 中核収容人口 | 非住宅収容人口 | 城郭・軍営・修道院・隊商宿・交易所・季節野営が直接収容する人口 |
| `supportHuts`（`compound/supportHuts.ts`） | 門前支援小屋 | 支援小屋、丸太小屋 | 拠点複合体の門前・柵外に 1 棟＝1 戸で置くごく少数の一般住宅 |
| `camp`、`seasonalCamp`（`VectorUrbanCompoundEntry["role"]`） | 城外軍営・季節野営 | 軍営、野営地 | 城外・柵外で兵員や季節交易民を一時収容する非一般住宅区画 |
| `curia`、`CuriaUse`（`Monastery.buildings[*].use`） | 外郭 | 外庭、curia | 修道院の境内のうち回廊の外。平修士宿舎（`lay-dormitory`）・巡礼宿坊（`hospitium`）・施療院（`infirmary`）と修道院墓地が並び、境内の塀が囲壁になる |
| `MonasteryProfile`（`Monastery.profile`） | 修道院の外観区分 | 信仰別の外観 | 修道院集落の修道院を、どの信仰・時代の外観で描くか（`latin`・`orthodox`・`protestant`・`classical`・`islamic`・`dharmic`・`eastAsian`・`folk`） |
| `compound-han-*`（`doc.environment.inns`、`kind: "caravanserai"`） | 隊商宿の本館・第2宿 | ハン | 隊商宿集落の中庭型の宿。80・200・380 人の 3 段の大きさ |
| `feature:stockade`（`VectorFeature["kind"] === "stockade"`） | 木柵郭 | 柵内、交易所郭 | 交易所の木柵で囲まれた中庭。商館・倉庫・宿舎・鍛冶場・桶屋と隅櫓を持つ |
| `feature:civic-palace`（`VectorFeature["kind"] === "palace"`） | 王宮・庁舎 | 首都の庁舎 | 城を持たない首都の広場に、教会の反対側に置く王宮または庁舎（モデル `medieval-town-hall`） |
| `compound:camp-street:*`（`fortCompound.ts` の `layCampStreets`） | 軍営の通り | 軍営内の道 | 道路沿いだけでは兵舎が並びきらない時に、城門近くから区画の奥へ通す幅 4 m の道 |
