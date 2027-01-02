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
| `fmg-technology-arrivals` | 外国からの伝来 | 技術の伝来、鉄砲伝来 | 値なし（オン） | オン（`off` で止まる） | [technology-path-japan.md](plan/technology-path-japan.md) §5.4 |
| `fmg-technology-arrival-years-per-border` | 隣の国へ伝わる年数 | 伝来の速さ | 値なし（3年） | 3年 | [technology-path-japan.md](plan/technology-path-japan.md) §5.4 |
| `fmg-burg-uprisings` | 強訴と一揆 | 町の蜂起、民の蜂起 | 値なし（オフ） | オフ | [famine-relief-and-discontent.md](plan/famine-relief-and-discontent.md) §4.8 |
| `fmg-burg-defection` | 町の離反 | 町の独立、寝返り | 値なし（オフ） | オフ | [burg-defection.md](plan/burg-defection.md) §5 |
| `fmg-war-goal-patience` | 戦の目標を待つ月数 | 戦の目標の期限 | 値なし（12か月） | 12か月 | [war-status-review.md](plan/war-status-review.md) §5.2 |
| `fmg-war-rear-burden` | 後ろの町の戦の負担 | 後方の戦の負担、銃後の負担 | 値なし（0.3） | 0.3 | [war-status-review.md](plan/war-status-review.md) §5.3 |

## 地図を作る時の設定

`world.options` に保存され、作った後は変わらない。

| 識別子 | 呼び名 | ほかの呼び名 | 新しい地図 | キーの無い地図 | 設計書 |
| --- | --- | --- | --- | --- | --- |
| `economyRegionProfile` | 経済の地域 | 地域の校正、経済の地域プロファイル | `europe1300` | `europe1300` | [economy-region-profile.md](plan/economy-region-profile.md) |

## 実在地形の設定

[earthRegions.ts](../src/data/earthRegions.ts) の `EarthRegion` に、実在地形ごとに書く。画面の設定は無い。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `japan-islands` | 日本列島 | 列島だけの日本 | `japan`（日本）と同じ範囲で、大陸・済州島・鬱陵島・樺太を海にした実在地形 |
| `excludedLand` | 海に変える陸 | 陸の除外 | 読み込む時に海として扱う陸の範囲（緯度・経度の輪） |
| `secondRainSeason` | 2つ目の雨の季節 | 季節風の雨 | 年の雨に混ぜる、もう1つの風の向きと割合。`japan-islands` だけが持つ（[japan-terrain-climate-20261223.md](analytics/japan-terrain-climate-20261223.md) §7.2） |
| `rainMoisture`（`EarthRegion`） | 地域の湿り気 | 雨の倍率 | 海からの風の湿り気と斜面の雨の倍率（省くと1）。`japan-islands` だけが持ち、1.4（[inland-rain-20261226.md](analytics/inland-rain-20261226.md) §7.1） |
| `seasonalAmplitudeOffsetC` | 夏と冬の差の補正 | 季節の振れ幅 | 月ごとの気温の、夏と冬の差の半分に足す値（°C）。年の平均は変わらない。`japan-islands` だけが持つ（[staple-crops-japan.md](plan/staple-crops-japan.md) §6.1） |

## 地域ごとの農業

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `fieldCropping`（`ECONOMY_REGION_DATA`） | 耕地100の作付け | 作付けの表 | 耕地100に対する1年の作付けを、気候帯ごとに持つ表。二毛作の分だけ合計が100を超える。`japanSengoku` だけが持つ（[staple-crops-japan.md](plan/staple-crops-japan.md) §4.2） |
| `grainUse`（`ECONOMY_REGION_DATA`） | 穀物の使い方 | 精米と酒の割合 | 主食の熱量のうち飲む割合と、食べ物・飲み物にした後に残る割合。無い地域はパンとエール（[staple-crops-japan.md](plan/staple-crops-japan.md) §6.3） |
| `brewingGrains`（同上） | 醸造の穀物 | 酒の穀物 | 市場が醸造のために取り置く穀物。日本は米 |
| `mainStaple`（同上） | 主な穀物 | 主食の穀物 | 地図の始まりの蔵に入る穀物。日本は米、無い地域は小麦 |
| `eatsBread`（`ECONOMY_REGION_DATA`） | 粉をひくか | パンを食べるか | `false` の地域（日本）では、どの作物も粉にせず、製粉所も石臼も使わない（[staple-crops-japan.md](plan/staple-crops-japan.md) §6.5） |
| `ironSandCapacityFactor`（`ECONOMY_REGION_DATA`） | 砂鉄の量の倍率 | 砂鉄の鉱床の能力 | 砂鉄の鉱床1か所が1年に出す量を、共通の値の何倍にするか。日本は3（[salt-iron-fuel-japan.md](plan/salt-iron-fuel-japan.md) §3） |
| `ironSandDistricts`（`EarthRegion`）、`ironSandOreTons`（`ECONOMY_REGION_DATA`） | 砂鉄の産地 | 鉄の産地 | 実在地形 `japan-islands` で鉄を持つ13か所と、合わせた1年の鉱石の量。この地図では乱数の鉄の鉱床を使わない（[iron-production-japan.md](plan/iron-production-japan.md) §3） |
| `mintsFrom`（`ECONOMY_REGION_DATA`） | 貨幣を造り始める時代 | 造幣の始まり | その地域の国が金銀の貨幣を造り始める時代（`historicalPeriod`）。日本は `maritimeEra`（1600年ごろ）で、それより前は地金を貨幣にしない（[money-nengu-japan.md](plan/money-nengu-japan.md) §3.2） |
| `landTaxHarvestShare`（`MarketSettings`） | 現物の年貢 | 年貢の割合、本年貢 | 主な主食の収穫のうち、土地の領主が現物で取る割合。日本0.33、ほかは0（[money-nengu-japan.md](plan/money-nengu-japan.md) §3.1） |
| `drinkFollowsGrainPrice`（`ECONOMY_REGION_DATA`） | 酒が米の値段に従うか | 酒の量 | 町が飲む量を、米が安い月に増やし、高い月に減らす。日本だけが使う（[clothing-light-sake-japan.md](plan/clothing-light-sake-japan.md) §4.3） |
| `goodRoles`（`ECONOMY_REGION_DATA`） | 品の役の表 | 代わりの品 | 共通の品がヨーロッパでする役を、その地域ではどの品がするか。例: `Beer` の役は日本では `Sake`（[clothing-light-sake-japan.md](plan/clothing-light-sake-japan.md) §3） |
| `disabledUntil`（`REGION_GOODS`） | 後の時代に来た品 | 使えるようになる時代 | その時代より前は使わない品。日本のビール・蝋燭・たばこ |
| `laterGoods`（`ECONOMY_REGION_DATA`） | 後から並んだ品の量 | 後の時代の蝋燭 | 地域の品（日本の灯明の油）と並んで使われるようになった共通の品の、1人1年の量。時代ごとに持つ（[clothing-light-sake-japan.md](plan/clothing-light-sake-japan.md) §4.5） |
| `TECHNOLOGY_PATHS`（`technologyPath`） | 技術の道筋 | 技術の年表、日本の技術史 | 地域ごとに、技術が何年からどの段階かを持つ年表。新しい地図の始まりの段階を決める。日本の地図だけが持つ（[technology-path-japan.md](plan/technology-path-japan.md) §4.1） |
| `Matchlock` | 火縄銃 | 鉄砲、種子島 | 日本の銃の品。100挺で1ロット。`steamEra` からは `Muskets` に代わる（[technology-path-japan.md](plan/technology-path-japan.md) §5.3） |
| `firearms`（`ECONOMY_REGION_DATA`） | 地域の銃と兵1人の量 | 銃の数え方 | 国の兵が持つ銃の品と、1人が1年に使う火薬・弾の量。日本だけが持つ（同） |
| `herds`（`ECONOMY_REGION_DATA`） | 地域の牛の群れ | 牛の数 | 耕牛のほかに置く牛（乳牛・肉牛）と、牛の群れで暮らす人の有無。日本はどちらも無し（[unused-goods-japan.md](plan/unused-goods-japan.md) §3） |
| `labourDaysPerHectare`（`StapleCropProfile`） | 作物の人日 | 農作業の日数 | 1 ha・1作の、耕起から脱穀までの人日。日本の作物だけが持つ。無い作物は共通の30人日（[staple-crops-japan.md](plan/staple-crops-japan.md) §6.4） |
| `getFieldSownShare` | 1年に植える割合 | 作付けの回数 | 耕地1 ha が1年に植えられる ha 数。1を超えると二毛作がある |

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

## 都市の水と自然減

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `waterSecurity`（`Burg`） | 水の安全度 | 飲み水の安全、水質 | 0〜100。低いほど水を介する病気で人が死ぬ。Economy が無効なら値は無い（[epidemic-cholera-and-water-security.md](plan/epidemic-cholera-and-water-security.md) §7） |
| `waterborneDeathRatePerYear` | 水系感染症の死亡率 | 水の病死、疫病死 | 水の安全度から決まる、町の人の年の死亡の割合。赤痢・腸チフスなど。1830年からはコレラも含む |
| `metropolitanLoad` | 大都市の過密の負荷 | 過密の汚染 | 12,000人を超える町の、人の多さによる水の汚れ（0〜1、対数） |
| `intakeMixingShare` | 取水と排水の混合 | 井戸と汚水溜めの混合 | 飲み水を、町の排水が入る所から取る割合（0〜1）。川の町で高く、放流の規制で下がる |
| `birthDeficitRate`（`Burg`） | 出生の不足 | 都市の自然減、都市の墓場効果、都市墓場説 | 大きな町で、生まれる子が死ぬ人より少ない分（年の割合、0〜0.005）。水の病死は含まない。`megacity` の地図だけにある（[megacity-food-import-economy.md](plan/megacity-food-import-economy.md) §4.8） |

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
| `homeCheeseStock` | 農家の冬のチーズ | 冬のチーズの取り置き | 農村の家が、乳の出る3〜10月に、乳の出ない11〜2月の分として市場に出す前に残すチーズ（市場ごと）。市場の在庫には入らない（[homeCheese.ts](../src/extensions/economy/generators/homeCheese.ts)） |
| `homeWoolKeepMonths` | 取り置く月数 | `HOME_WOOL_KEEP_MONTHS`（前の定数） | 家が取り置く、家の羊毛の月の必要量（`woolNeedLots`）の月数。設定で、新しい地図での既定は6 |
| `householdTextiles` | 持っている割合（毛布・衣服） | 持っている量、`h` | 町の家が持っている毛布と衣服が、要る数の何割か（町ごと、0〜1）。毎月の「届く割合」（買えた量 ÷ 月の必要量）と区別する |
| `coldExposure` | 寒さ | — | 町の人がその月にどれだけ寒かったか（0〜1）。薪の不足・薄い毛布と衣服を合わせ、月の気温で重みを付ける |
| `bodyReserve` | 体の蓄え、体力 | `n`、弱さの元 | 町の人がどれだけ食べてきたか（町ごと、0〜1）。足りない月に減り、足りた月に戻る。低いと、寒さ・悪い水・子供の病気の死が増える（`weaknessDeathMultiple`）。尽きた後は0より下（-2.5まで）も数え、長い飢えの死を決める。農村は土地の足りる家（`ruralBodyReserve`）と足りない家（`ruralPoorBodyReserve`）で別に持つ |
| `hungerDeathRate` | 長い飢えの死亡 | 飢え死に、`FAMINE_RATE_SCALE`（前の定数） | 飢えが一番深い時に1年で死ぬ割合。村や家で飢えが招く病気を含み、流民とその病気は含まない。設定で、既定は0.6 |
| `hungerDeathStartMonths` | 飢えて死に始めるまでの月数 | 死が始まる線 | 体の蓄えが尽きた後、食べられない月がさらに何か月続くと死に始めるか。設定で、既定は2.5 |
| `landPoorFamilyShare` | 土地の足りない農家 | 貧しい農家、小作人の半分 | 自分の土地だけでは食べていけない農家の割合。先に飢える。設定で、既定は0.5 |
| `landPoorBoughtShare` | 買うパンの割合 | — | 土地の足りない農家が、働いて得るパンの割合。設定で、既定は0.6 |
| `landPoorBearablePrice` | 耐えられる値段 | 穀物の高い時（`isDearth()`） | 穀物の値段が平年の何倍まで、賃金でパンを買えるか。長い飢えが数えられるのも、これを超えた時だけ。設定で、既定は1.3 |
| `townPoorShare` | 日銭で暮らす人 | 町の貧しい人、その日稼ぎ | 町の人のうち、蓄えが無く日々の稼ぎで食べる人の割合。主食が高いと買える量が減り、先に飢える。体の蓄えを別に持つ（`Burg.poorBodyReserve`）。設定で、既定はヨーロッパ0（分けない）・日本0.5 |
| `townPoorBoughtShare` | 日銭で暮らす人が買う主食 | — | 日銭で暮らす人が自分のお金で買う主食の割合。残りは仕事に付く賄い。設定で、既定は0.6 |
| `famineRefugees` | 流民 | 飢えて町へ逃げた人、避難民 | 飢えて村を離れ、町で施しを受ける農村の人（セルごとに1組）。町と農村のどちらの人口にも入らない。不満で離れる大人（逃散、`famineFlight.ts`）と区別する |
| `hungerFlightRate` | 飢えて町へ逃げる割合 | — | 飢えが一番深い時に、土地の足りない農家の何割が1年で町へ逃げるか。設定で、既定は0.2 |
| `refugeeDeathRate` | 流民の死亡 | — | 流民のうち1年に死ぬ割合。小屋の病気を含む。設定で、既定は0.5 |
| `refugeeMealShare` | 流民への施し | — | 町の家が流民に買って渡す主食の、普段の量に対する割合。教区の施し（`grainChurchAlms`）と区別する。設定で、既定は0.5 |
| `refugeeAlmsKeepMonths` | 施しの前に残す食費 | — | 町の家が流民に施す前に残す、自分たちの食費の月数。設定で、既定は1 |
| `refugeeSicknessRate` | 流民が運ぶ病気 | 流民からうつる病気 | 流民が住民と同じ数いる時に、町の住民が1年に病気で死ぬ割合。流民の住民に対する比（`Burg.refugeeCrowding`）に比例する。設定で、既定は0.05 |
| `farmGrainCarryoverMonths` | 農家の穀物の持ち越し | 農家の蓄え、`RURAL_HOUSEHOLD_FOOD_RESERVE_YEARS`（前の定数） | 新しい収穫が入る時に農家に残す食べ物の月数。市場の持ち越し（`stapleCarryoverMonths`）と区別する。設定で、既定は3 |
| `getTownWorkCapacity()` | できる仕事 | 働き手への効き | 弱ったり寒かったりする町の職人と大工が、普段の何割の仕事をできるか（1〜0）。人数ではない |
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

## 市場の値段

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `initializeMarketPrices` | 値付け | 値段の計算 | 毎月、品ごとに需要と在庫から目標の値段を決め、値段をそこへ近づける処理（markets/priceInitialization.ts） |
| `relaxMarketPrice`、`PRICE_ADJUSTMENT_RATE` | 近づけ | 値段の動き、値段の遅れ | 値段を毎月、目標との差の4割だけ動かす |
| `LAPLACE_PRICE_SMOOTHING` | 比の足し | ラプラスの平滑化 | 需要 ÷ 在庫の比の両方に足す5。在庫0 でも値段が無限にならない |
| `getLocalTradePriceMultiplier`、`applyLocalTradePriceBias` | 町の倍率 | 地元の補正、地元の在庫の補正、局所バイアス | 値付けの後に全ての品の値段に掛けていた0.75〜1.45 の倍率。在庫 ÷（人口 × 品の重み）の押しと、市場と品ごとに固定の擬似乱数の偏り（`getMarketBias`）の和。2026-12-21 に消した（[arms-stockpile.md](plan/arms-stockpile.md) §9.13 H13） |
| `applyMarketPressure` | 売り買いの押し | 市場の圧力 | 売り買いの量で値段を少し動かす処理 |
| `collectLandedCostFloors` | 届ける費用の下限 | 輸入の費用の下限 | 延べ棒を作る所の無い市場で、値付けの目標を下げない値。いちばん安い産地からの値段・税・運び賃・港の費用・関税（[arms-stockpile.md](plan/arms-stockpile.md) §9.13 H15） |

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

## 美術品の財産と宮廷画家

設計は [art-collections.md](plan/art-collections.md)。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `artCollections` | 財産（美術品と宝飾の） | コレクション、蔵 | 国・人物・領主が買って持ち続けている美術品と宝飾。品ごとの点数と、買った時の代金 |
| `namedArtworks` | 名のある作品 | — | 宮廷画家が描いた絵の記録。題・画家・年・持ち主の移り変わり |
| `courtPainter`・`courtPainterPay` | 宮廷画家 | お抱え絵師 | 国に多くて1人の画家と、国庫から払う1年の手当 |
| `recordUnfilledOrder()` | 注文（美術品の） | — | 領主や教会が頼んだが市場に無かった分。使用に足し、工房が見て作る |

## 鉱床と鉱山

設計は [mineral-resource-system.md](plan/mineral-resource-system.md)、[mineral-earth-composition.md](plan/mineral-earth-composition.md)。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `MineralDeposit` | 鉱床 | 鉱脈、deposit | 地図を作る時に置く、金属や鉱物の量（`yields` の埋蔵量 `reserveTons` と年の能力 `annualCapacityTons`）を持つ場所 |
| `MineOperation` | 鉱山 | 採掘、mine | 鉱床を掘る仕事。市場（`marketId`）と、人を雇う町（`burgId`）に属す |
| `SmelterOperation` | 炉 | 製錬所、smelter | 鉱石を木炭で延べ棒にする仕事 |
| `accessibility`（`MineralDeposit`） | 到達性 | アクセス性 | 鉱床のセルの道・川・港の有無から出す 0.35〜1 の値。地図を作る時に開く線は 0.5 |
| `surveyEvidence`（`MineralSurveyEvidence`） | 探鉱の手がかり | 露頭、兆候 | 鉱床が持つ、国の探鉱で見つける手がかり。鉄の露頭（`ironOxideOutcrop`）・銅の露頭（`copperOxideOutcrop`）・沼鉄（`bogIron`）などがある |
| `mining_town`（`burg.group`、`MINING_TOWN_GROUP`） | 鉱山の町 | 鉱山町、Bergstadt | 大きな鉱山を開く時に鉱床のセルに作る町。人口では自動に選ばれない種類（`explicitOnly`） |
| `getMineHaul()` | 鉱山の運び賃 | 運搬費、haulage | 鉱山の産物を売る所まで運ぶ道筋と距離。設定 `fmg-mine-haulage-freight` がオフなら0 |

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
| `timber-palisade`（`TownWallStyle`） | 丸太の柵 | 木柵、パリセード | 人口 500 人未満の町の木の市壁。通路も塔も無い |
| `timber-towered`（`TownWallStyle`） | 櫓つきの木の壁 | 木の市壁の発展型 | 人口 500 人以上の町の木の市壁。板の通路・物見櫓・櫓門を持つ |
| `kind: "water"`（`VectorGate`） | 水門 | water gate | 川が市壁を通る所。浅い川はアーチと格子、深い川は塔と防材で閉じる（[ce-meshless-water-gates.md](plan/ce-meshless-water-gates.md)） |
| `water-gate.boom` | 防材 | 鎖、boom | 深い川を閉じるため、岸の塔の間に浮かべる鎖つなぎの丸太 |
| `mining-works.*`（`miningWorks.ts` の `reserveMiningWorks`） | 鉱山の作業場 | 作業場の区画 | CE meshless の鉱山の町が町の縁の外に置く、竪坑・選鉱場・製錬所・炭小屋（[ce-meshless-mining-town.md](plan/ce-meshless-mining-town.md)） |
| `mine-lane:<n>` | 鉱山の小路 | — | 町から出る道と作業場をつなぐ幅 3 m の道 |
| `feature:civic-palace`（`VectorFeature["kind"] === "palace"`） | 王宮・庁舎 | 首都の庁舎 | 城を持たない首都の広場に、教会の反対側に置く王宮または庁舎（モデル `medieval-town-hall`） |
| `compound:camp-street:*`（`fortCompound.ts` の `layCampStreets`） | 軍営の通り | 軍営内の道 | 道路沿いだけでは兵舎が並びきらない時に、城門近くから区画の奥へ通す幅 4 m の道 |

## CE meshless 城門アプローチ

設計は [ce-meshless-fort-approach-consistency.md](plan/ce-meshless-fort-approach-consistency.md)。

| 識別子 | 呼び名 | ほかの呼び名 | 意味 |
| --- | --- | --- | --- |
| `CastleSiteTerrain`（`castle.siteTerrain`） | 城の立地地形 | 立地地形、Castle site terrain | 城の敷地の下に作る地形（`natural`・`low-hill`・`steep-hill`・`cliff-crag`）。既定 `auto` |
| `FortApproachMode`（`castle.approachMode`） | 城門アプローチ | 入口アプローチ方式、Castle approach | 城門の前の堀・橋・バービカン・登城路の型。既定 `auto` |
| `FortApproachPlan`（`approachPlan`） | 城門アプローチの計画 | アプローチ計画 | 城門アプローチの堀・橋・外バービカンの形と高さ |
| `outerBarbican`（`FortApproachOuterBarbican`） | 外バービカン | 堀外バービカン、橋頭堡 | 城門アプローチの計画が置くバービカン。`kind` が `"barbican-gate"` は橋頭堡型、`"forecourt"` は前庭型 |
| `VectorBridge`（`riverAnchor` なし、`deckMeters` あり） | 陸橋 | 堀・谷の橋、dry bridge | 水の無い堀や谷に架ける橋。橋面の高さを自分で持つ。河川は渡れない（[ce-meshless-dry-bridge.md](plan/ce-meshless-dry-bridge.md)） |
| `outerAbutment` | 橋の外端 | 進入起点、橋台 | 城門アプローチの橋が外側の地面に着く点 |
| `front`（`VectorReliefCastleLandformPart`） | 城門の前の平場 | 首の堀の尾根（`neck`）、門前の平場（`apron`） | 砦の城の立地地形の部品が、城門から進入方向へ頂上の高さのまま伸ばす平らな地面。堀・橋・外バービカンがその上に立つ |
| `CastleOutpost`（`feature:castle:outpost:<k>:<kind>`） | 出郭 | 散らばった城の構え | 登城路の途中に主城の城壁の外で置く構え。床だけを `platform` の土工として保存する（[ce-meshless-fort-scattered-castle.md](plan/ce-meshless-fort-scattered-castle.md)） |
| `generation.ground`（`VectorTerrainTaskSettings`） | 砦の自然の地形の選び方 | — | 砦の地形を引き直すために保存データに残す設定。自然の地形を先に作り、その上に城と道を置く（[ce-meshless-natural-fort-terrain.md](plan/ce-meshless-natural-fort-terrain.md) §12〜§14） |
| `road-grade`（`VectorEarthwork`）の `pathId` | 道の高さの列 | 路盤の高さ | 道に沿って保存した高さ。地面・2D・3D・監査が同じ値を読む（`roadLevelAt`） |
| `fort-road-steep` | 急な砦の道 | — | 勾配の上限を守る道が見つからなかった砦に出す警告 |
| `kind: "gate"`（`CastleOutpost`） | 関門 | 門塔 | 道をまたぐ門塔と左右の袖壁の出郭 |
| `kind: "ward"`（`CastleOutpost`） | 小郭 | 門の内側の小さな郭 | 道を囲む小さな郭の出郭。入る門と出る門、番所 1 棟 |
| `kind: "tower"`（`CastleOutpost`） | 物見塔 | 見張り塔 | 道の脇に立つ塔 1 基の出郭。囲いは持たない |
| `castleOutpostGateWings` | 袖壁 | Wing wall | 関門の門塔から道に直角に左右へ延びる壁。地面が道より 4 m 上がるか 6 m 下がる所まで、または回り込めない急斜面まで届く。地面に沿って段違いに下りる |
| `CASTLE_OUTPOST_STRETCH`（`searchCastleOutposts` の `stretch`） | 守る区間 | ガード区間 | 登城路のうち出郭を置く区間。城門アプローチの構えの 20 m 先から、城門までの高低差の 35% まで下がる所（450 m まで） |
| `castle-outpost-orphan`（`castleOutpostWarnings`） | 道から外れた出郭 | — | 利用者が登城路を直し、道が床を通らなくなった関門・小郭。城を作り直すまで門を描かず、警告とする |
| `BankKind`: `shore` | 河原 | 川辺、砂州、river shore | 川の縁の、小石や小岩の見える自然の岸（[ce-meshless-river-shores.md](plan/ce-meshless-river-shores.md)） |
| `BankKind`: `revetted` | 護岸 | 補強した岸、revetment | 橋・道・家のそばで、町が編み枝・石・コンクリートで補強した岸 |
| `vegetation` | 植生の地域 | 植生プリセット、地域の植生、vegetation region | メッシュなし CE の森・公園・墓地の木の組み合わせ。値なし（既定）は生物群系の木（[ce-japanese-seasonal-trees.md](plan/ce-japanese-seasonal-trees.md)） |
| `grove`（`VectorLandUseKind`） | 林 | 町の近くの林、雑木林、手つかずの土地 | メッシュなし CE の土地利用の1つ。町の近くで耕さず建てず、木が密集した土地（[ce-meshless-town-trees.md](plan/ce-meshless-town-trees.md) §4.3） |
| `townTrees`（`VectorRenderData`） | 町の木 | 空き地の木、庭木、town trees | メッシュなし CE の、区画の庭・店の敷地・空き地に生える木。描く時に決め、都市には保存しない（[ce-meshless-town-trees.md](plan/ce-meshless-town-trees.md)） |
| `mapStyle` | 2D地図のスタイル | 地図のスタイル、色調のプリセット、map style | メッシュなし CE の2D地図の見た目。ブラウザーに保存し、都市の文書には入れない。既定は `standard`（`VITE_CE_MAP_STYLE` で変わる）（[ce-meshless-map-styles.md](plan/ce-meshless-map-styles.md)） |
| `BankKind`: `levee` | 堤 | 堤防、levee、turcie | 水面より低い土地にある町を守る、川沿いの低い盛り土 |
| `show-castle:<id>`（`SHOW_CASTLES`） | 観光名所の城 | show castle、道楽の城 | 近世以降に住まいや見栄えのために建てられた実在の城を、1つの Blender 部品で描く配置（[ce-meshless-show-castles.md](plan/ce-meshless-show-castles.md)） |
| `kind: "scarp"`（`VectorEarthwork`、`feature:castle:scarp`） | 切岸 | scarp、エスカルプ | 砦の外周の城壁の外の地面を、城壁の足元の高さから犬走り・切岸の面・その下の斜面の形で削る土工。削るだけで盛らない（[ce-meshless-fort-castle-scarp.md](plan/ce-meshless-fort-castle-scarp.md)） |
| `bermMeters`（`kind: "scarp"`） | 犬走り | berm | 切岸のうち、城壁の線から平らに残す幅（城壁の厚さの半分を含む） |
| `toeMeters`（`kind: "scarp"`） | 切岸の裾 | toe | 城壁の線の各点から、切岸が削る範囲の外端までの距離。元の地面と切岸の形が交わる所 |
| `feature:castle:neck-ditch:<k>`（`layCastleScarp`） | 堀切 | neck ditch | 城壁の外で地面が下がらず続く所（尾根続きなど）を断つ堀。今の `ditch` の土工で置く |
| `castle-scarp-skipped` | 切岸を置けなかった | — | 砦の切岸を置けなかった時の警告（城壁の輪が作れない、城壁の外の地面がどこも下がらない） |
| `crown`（`VectorReliefRockMassPart`） | 丸い頂 | 丸頂 | 岩体の崖縁の外で、なだらかに落ち始めてから面へつながる部分。`cliffRunMeters` があれば崖の面ではその幅に縮める |
