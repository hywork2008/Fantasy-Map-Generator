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
