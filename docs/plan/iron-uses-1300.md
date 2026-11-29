# 1300年ごろの鉄の主な使い道（Iron Uses 1300）調査

2026-11-29 調査。[iron-deposits-20261129](../analytics/raw/iron-curve-20261129/) の結果で、国内の鉄の生産が足りるかどうかは、鉄の需要（使い道の量）がモデルにあるかで決まる、と分かったため。鉄の鉱床の係数を決める前に、需要の側を決める。

## 1. 結論（今の時点）

- モデルの鉄の使い道は、ほぼ道具（Tools）と武具（Arms、Harnesses、Artillery）、鋼（Steel）、機械部品（Machine Parts）だけである（[goods-generator.ts](../../src/extensions/economy/generators/goods-generator.ts)）。
- 史料の鉄の大きな使い道で、モデルに無いものは、**蹄鉄と釘**（建物と輸送）、**鍋・鉄の三脚・炉の金具**（家庭の台所）、**建物の金具**（蝶番・錠・門の金具）、**輸送の車輪の縁（cart rims）**である。
- したがって、鉄の需要はモデルで少なすぎる可能性が高い。鉄の鉱床や鉱山労働者を先に増やしても、使われない鉄が値下がりするだけになる。
- 量の比は、史料で確かめられていない。下の3の項目を、需要を入れた後に計る。

## 2. 史料（確かめた範囲）

| 使い道 | 史料の内容 | 確かさ | 出典 |
| --- | --- | --- | --- |
| 蹄鉄・釘（軍事と輸送） | 1300年に、カーライルへ蹄鉄3,000と釘50,000を送った（王の記録、Chancery）。1254年に、ウィールドの蹄鉄30,000と釘60,000を買った（ケント）。1327年に、ロッフィーで蹄鉄1,000を作った | 数量は二次史料による。ウィールドの生産との結びつきは確かめていない | [Industrial districts in medieval England](https://www.tandfonline.com/doi/full/10.1080/00076791.2025.2597763)、[Medieval Iron Industry of the Weald](https://ore.exeter.ac.uk/repository/handle/10871/134341) |
| 蹄鉄の普及 | 13〜14世紀に、鉄の蹄鉄が広く作られるようになった | 定性的 | [Horseshoe](https://en.wikipedia.org/wiki/Horseshoe)、[Ironwork in Medieval Britain](https://api.pageplace.de/preview/DT0400.9781351192262_A31870526/preview-9781351192262_A31870526.pdf)（Goodall） |
| 農具の刃（鋤・鎌・斧） | 多くの農具は、刃や先の部分に鉄が要った。鍛冶は新しい道具と修理で忙しかった | 定性的 | [Medieval Trades](https://www.worldhistory.org/Medieval_Trades/) |
| 鍋・釜（台所） | 14世紀の家財の目録（Escheator の記録）で、ほぼ全ての家に釜（cauldron）があり、値段は約2シリング。材料は鉄・青銅・銅。青銅の鍋（brass pots）と釜の両方がある | 目録の数量は確かめていない（二次史料） | [Medieval London Objects: Cauldron](https://medievallondon.ace.fordham.edu/exhibits/show/medieval-london-objects/cauldron)、[Material Culture of English Rural Households c.1250–1600](https://www.jstor.org/content/oa_book_monograph/jj.14308231) |
| 鉄の三脚・炉の金具（andirons） | 中世のヨーロッパでは、ほぼ全て鉄 | 定性的。14世紀英国の目録の数は未確認 | [Andiron](https://en.wikipedia.org/wiki/Andiron) |
| 鉄の生産の全体 | 1300年ごろのイングランドの鉄の生産は約1,000 t で、スペインなどから多くを輸入した。1300年ごろの輸入の量は未確認 | 二次史料（NAMHO）。原典は確かめていない | [NAMHO Iron and Ironstone](https://www.namho.org/research/SECTION_5_Iron_20131209.pdf) |
| ウィールドの鉄の製品 | 釘、蹄鉄、荷車の縁（cart rims）。質はフォレスト・オブ・ディーンより低い。1327年の王の屋敷・城の修理に、釘・矢じり・鉄の棒・蹄鉄を送った | 二次史料 | [Industrial districts in medieval England](https://www.tandfonline.com/doi/full/10.1080/00076791.2025.2597763) |

## 3. モデルとの対応

| 史料の使い道 | モデルの品 | 状態 |
| --- | --- | --- |
| 道具（農具・大工・鍛冶） | Tools（[goods-generator.ts](../../src/extensions/economy/generators/goods-generator.ts) 1836行付近） | あり |
| 武具・甲冑 | Arms、Artillery、Bullets、Muskets | あり |
| 馬具（馬の金具） | Harnesses | あり（革と鉄） |
| 蹄鉄 | — | **無い**。Horses は実際にあるので、蹄鉄の需要を入れる余地が大きい |
| 釘（建物と輸送） | — | **無い**。木の建物と船に釘が要る |
| 鍋・釜 | — | **無い**。Cauldron の品が無い |
| 三脚・炉の金具 | — | **無い** |
| 蝶番・錠・門の金具 | — | **無い** |
| 荷車の縁・車輪の金具 | —（Wood の車両に含まれるかは未確認） | 要確認 |
| 農具の刃（鋤・鎌） | Tools に含まれるかは未確認 | 要確認 |

## 4. 次に決めること

1. **需要の品を足す**: 蹄鉄（Horseshoes）、釘（Nails）、鍋・釜（Cauldron）、三脚（Andirons）を、鉄インゴットを使う品として入れる。量は、人口と馬の数から決める（人1人・年あたりの鉄の量、馬1頭・年あたりの蹄鉄の数）。
2. **需要の量を史料で決める**: 上の数量（カーライル、1254年の買い、ロッフィーの1,000）は、一時の軍事の量か年の量かを確かめる。年の量が分からなければ、モデル値として明記する。
3. **その後に**、鉱山・精錬所・鍛冶の労働者の割り当てを、需要から決める（今は需要が少なく、割り当ても少ない）。
4. **鉄の鉱床の係数**は、需要を入れた後で測る。

## 5. 未確定事項

- 1300年ごろの鉄の年の使い道の量（イングランド全体）。数量の史料が見つかっていない。
- 蹄鉄と釘の年の量。カーライルの数は1年の量か、戦いの時の量か。
- 鍋・釜の年の量（一世帯あたりの本数）。14世紀の目録の数は、Escheator の記録の編集本で確かめる。
- 輸入の量（スペイン・バルト海）。

## 7. 決定（2026-11-29）と実装

ユーザーの決定。Gemini 4 Neon の回答を基にした推奨を採用した。史料の数量は未確認のモデル値として明記する。

### 7.1 蹄鉄・釘・鍋の量（採用）

| 品 | 量（モデル値） | 作り方 | 需要の分類 |
| --- | --- | --- | --- |
| 蹄鉄（Horseshoes） | 育った馬（繁殖・老馬）1頭・年あたり 0.8 kg（人口あたり約0.085 kg） | 鉄インゴット（100 kgあたり0.1）＋木炭 | 輸送（transport） |
| 釘（Nails） | 人1人・年あたり 0.05 kg | 鉄インゴット＋木炭 | 建設（construction） |
| 鍋・炉金具（Cauldrons） | 人1人・年あたり 0.03 kg | 青銅、または鉄インゴット＋木炭 | 家庭（household） |

- 1人あたりの年の量（`craftDemandCalibration.ts`）と、職人の区分（`occupationalCalibration.ts`）に入れた。蹄鉄は鍛冶、釘と鍋は青銅と金属細工の区分。
- 計測の上では、3品とも数量を単位の lot（100 kg）で持つ。

### 7.2 道具（Tools）の量（採用）

- `townToolsKgPerPerson` を 1.4 kg → 0.8 kg に下げた（[marketSettings.ts](../../src/simulation/marketSettings.ts)）。釘・蹄鉄の分を新しい品に移した。合計は約 0.285 kg／人・年。

### 7.3 大砲（採用）

- 鉄の作り方（鉄インゴット2＋木炭1）は、`highTempFurnace` で解禁する（鋳鉄砲）。
- 青銅の作り方（青銅1＋木炭1）は、条件なし（1300年の地図で使える）。
- 実装: `Artillery` に `recipeTechnologies: ["highTempFurnace", undefined]`。

### 7.4 マスケット銃（案A、採用）

- 鍛鉄の銃身（鉄インゴット）のまま。解禁は `highTempFurnace`。
- 実装: `Muskets` に `recipeTechnologies: ["highTempFurnace"]`。

### 7.5 生産の経路

- 3品は鍛冶の生産の経路（`smithingProductProgram.ts`）に入れた。蹄鉄は輸送、釘は建設、鍋は家庭の需要。
- 旧地図（生成前のコード）には3品が無い。生成し直した地図（2101・2103）で計る。
- 買い手と予算（[ironwareHouseholds.ts](../../src/extensions/economy/generators/ironwareHouseholds.ts)、[ironwareBuyers.ts](../../src/extensions/economy/generators/ironwareBuyers.ts)）:
  - 鍋は、市場の町の家と農村の家の両方が買う（2026-11-29 修正）。必要量は町と農村の人口の合計で数える。生産の下限も、履物と同じく `getMarketBuyerFactor` で農村の分まで広げる（`TOWN_AND_COUNTRY_HOUSEHOLD_GOODS`）。支払いは、食品の家計と同じく人数の割合で分ける（`payForHouseholdGoods`）。町の家は蓄えの上の現金から、農村の家はその月の町での買い物の予算から払う。値段は、他の家計の品と同じく市場の値段。それまでは、町の人口だけで数えた量を、農村の財布だけから払っていた。
  - 釘は市場の町の金庫、蹄鉄は州の農業の予算から買う。
  - 蹄鉄の生産の下限は、市場の育った馬（繁殖・老馬）× 0.8 kg で決める（[horseshoeDemand.ts](../../src/extensions/economy/generators/horseshoeDemand.ts)、2026-11-29 修正）。町の1人あたりの量を「馬の蹄鉄 ÷ 町の人数」として返すので、町の人数に関わらず、市場全体の下限が州の買う量と一致する。それまでは、生産を町の人口×0.00085、消費を馬の数で決めていて、馬の多い地図や少ない地図で在庫が積み上がるか、足りなくなるおそれがあった。行の 0.00085 は、市場が分からない時の代わりの値として残した。
  - 州の農業の予算は、農業技術の投資（[agTechInvestment.ts](../../src/extensions/economy/generators/agTechInvestment.ts)）と1つを分け合う。年の予算は州の金庫の `STATE_BUDGET_SHARE_OF_TREASURY`（0.1）。
  - 蹄鉄は毎月、年の予算の1/12まで使う。年の投資は、来年1年分の蹄鉄の費用（その月の馬の数と値段で計算）を先に取り置き、残りで道具と水利を買う（2026-11-29 修正。それまでは、蹄鉄が毎月、年の予算と同じ額を別に使えた）。
  - 予算の上限は、買い手が払う値段（`customerBuyPrice`、市場の利ざやと通行料を含む）で計算する。それまでは市場の中値で計算していたので、必要量の約9割しか買えなかった。

### 7.6 計測（36か月、2101・2103、作り直した地図）

- 貨幣: 2101 は 1.14、2103 は 1.41 で、3か月目から変わらない。
- 3品は作られている（2101: 蹄鉄 5〜8、釘 5〜7、鍋 1〜4 lot／月）。値段は値の0.4〜1.0 倍。
- 大砲とマスケット銃は、値段の集計に出ていない（技術の条件で止まっている）。
- 鉄の輸入は、2101 で月9、2103 で月12。
- 残る確認: 3品の量が史料に対してどうか（モデル値のため、比べられない）。鍋の生産は 36か月目に落ちている（2101: 3.8 → 0.7）。
