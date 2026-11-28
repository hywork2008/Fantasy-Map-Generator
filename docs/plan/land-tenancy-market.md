# 耕す権利の売り買い (Land Tenancy Market) 設計

2026-11-28 設計（ユーザーの決定「土地の売り買いを入れる。土地を治める層は変えない。耕す権利を足す。すべておすすめの案どおり」）。凶作の土地へお金が戻る道として、農家が耕す権利（地代を受け取る権利）を外の買い手に売る形を入れる。

## 状態

- 2026-11-28、設計。実装はまだ。
- 2026-11-28、ユーザーの決定: 今は実装せず見送る。気候・天候が全て平年の時の経済全体の校正を先に済ませ、その後、必要に応じて設計を見直し、実装する。
- [settled-questions.md](settled-questions.md) の「商人の穀物の運びで、買う側の土地のお金が戻らないのは直すべきか」（2026-11-27、直さない）を、この設計で開き直した。品の取引でお金を戻す形（帰りの荷）は採らないままにする。土地を手放してお金を得る道だけを足す。

## 1. 問題

1. 凶作の土地では、農家と町の家が穀物を買うお金を、他の市場の商人と農家へ払う。その後、買う側の土地へお金が戻る道が無い（[grain-integration-20261126.md](../analytics/grain-integration-20261126.md) §14〜§15・§23）。
   - 30か月目に、買う側の市場6の町と農家のお金は、運びの無い時より34,882少ない。売る側の市場9は34,772多い。
   - 36か月目まで差は縮まない。
2. 史料では、飢饉の間に貧しい農家は土地を質に入れたり手放したりして、要るお金を作った（§2）。シムには、農家が持ち物を手放してお金を得る道が無い。
3. 凶作はセルの単位で来るので、同じセルの中に買い手がいない事が多い。買い手は、凶作を免れた隣のセルや離れた町の人になる。
4. 土地の台帳（`NobleHolding.shares`、セルの持ち分を basis points で持つ）は、土地を治める領主の層だけを持つ。農家が耕す権利の層が無い。

## 2. 史料

1. **飢饉の時の売り買いの数**: 自由地の売り買いの記録（feet of fines）では、穀物の値段と売り買いの数が、どちらも1316年に頂に達した。増えたのは値の低い小さな土地の売りで、小さな農家が困って売った事を示す（A reappraisal of the freehold property market in late medieval England）。
   - 小作の土地（customary land）の売り買いも、飢饉の間に大きく増えた（Davies & Kissock 2004 の引く研究）。
   - Suffolk の荘園では、飢饉の頃に、売り手も買い手も土地の少ない人の売りが多かった（Winslow 1341 の論文の引く研究）。
2. **誰が買ったか**: 1350年より前の自由地の売り買いは、小さな土地持ち（下級の聖職者を含む）が多かった。地元の外の買い手・売り手のある売り買いは1300年代の後半に増え、頂の1380年代でも全体の14%だった。外の買い手には、ロンドンの商人（68%）と職人（21%）が多い（Bell & Brooks, Medieval Property Investors）。
   - Codicote では、町の自由な町屋の借り手が22区画・16エーカー余りを買い集めた（Kershaw 1973 の引用）。
3. **治める層は変わらない**: 小作の土地は、荘園の裁きの場で、領主の許しを得て渡した。渡す時には、領主に料（fine）を払った（Briggs, Mortgages and the English peasantry、1317年11月の Heacham の質入れで6 d）。買い手は同じ領主から土地を持つ。
4. **土地の値**: 1200〜1300年代の土地の値は、年の地代の約10倍（10年分）で、利率は約10%（Habakkuk 1952 を引く Clark、Curtler）。年12 d の地代の権利が9 s で売れた例は、9年分（利率11.11%）にあたる。
5. **入りの料**: 料の額は、時と所で大きく違った。Wargrave では1248〜1348年の277件のうち、66 s を超える料は5件だけだった。Taunton などの Winchester 司教の荘園では、空いた土地の取り合いで、領主は料を上げ続けた（1330年に £13 6 s の例、Titow 1962）。料は交渉で決まった（Winslow の論文）。飢饉の年の料の額の系列は、まだ見つけていない。
6. **質入れ**: 土地を売らずに、質に入れてお金を借りる道もあった（Briggs）。

## 3. 決まり

### 3.1 層の分け方

1. **治める層**（今のまま）: 土地の領主（`NobleHolding.shares`）、Province、国。売り買いで変えない。
2. **耕す権利の層**（新しく足す）: セルごとに、耕す権利のうち外の持ち主が持つ割合（basis points）を持つ。持ち分の無い残りは、その土地の農家のもの。
3. 耕す人は変わらない。外の持ち主は、同じ農家に貸して地代を受け取る。作物・収穫・働き手・農家の食べる量は変えない。動くのはお金だけである。
4. 領主の取り分（地代と使用料・十分の一税、[lords-share.md](lords-share.md) §2.2）は、今まで通り土地の領主と教区へ払う。外の持ち主への地代は、その後に農家の財布から払う。

### 3.2 売る時

1. 毎月の食べ物の精算の後に、市場の農家が要る穀物をお金不足で買えなかった時（`ruralSupplied < ruralNeed` のうち、お金の足りない分）に売る。
2. 売る量は、買えなかった分の`landSaleCoverMonths`（既定3か月、仮値）分の代金に当たる持ち分とする。
3. どのセルの持ち分から売るかは、市場の農村のセルに、農村の人口で分ける（`lordsDues.ts` の地代の分け方と同じ）。
4. 1つのセルで外の持ち主が持てる割合は、`landSaleMaxShare`（既定0.5、仮値）までとする。上限に達したセルからは売らない。

### 3.3 値段

1. 持ち分の年の値は、そのセルの農家の、直近12か月の現金の所得（`lordsDuesAccrual` の所得をセルに人口で分けた分）から、領主の取り分と十分の一税を引いたものに、持ち分を掛けて決める。
2. 値段は、年の値 × `landYearsPurchase`（既定10年、史料 §2の4）とする。
3. 凶作の時に値段が下がるかは、史料が見つかるまで入れない（§8の2）。買い手のお金が足りない時は、値段を下げずに、売れる量を減らす。

### 3.4 買い手

1. 買い手の順:
   1. 同じ市場の町の家々
   2. 道のりの近い市場の町の家々と市場の商家（`MerchantTradeCapital` の市場の家）。近い順に並べる。
2. 遠さの上限は`landBuyerReach`（既定`neighbours`）で選ぶ。
   - `sameMarket`: 同じ市場だけ。
   - `neighbours`: 道で`landBuyerReachDays`日（既定2日、仮値）までの市場。
3. 町の家々は、蓄えを超えたお金（`getUrbanHouseholdSpendable`）のうち、`landBuyerSpendShare`（既定0.5、仮値）までで買う。商家は、蓄えを超えた元手で買う。
4. 凶作の市場の町の家々も買い手になれる。ただし、自分の町の家が食べ物を買えていない月は買わない。
5. 外の買い手の割合（地元の外の市場の買い手の売り買いの数の割合）は、計測で史料の14%以下と比べる（§7）。値を合わせ込まない。

### 3.5 その後の地代

1. 売った時の年の値を、決まった額の地代（年の額）とする。中世の現金の地代は決まった額で、凶作の年にも下がらなかった。
2. 毎月、地代の12分の1を、農家の財布から持ち主へ払う。
   - 町の家々の持ち分は、その町の家の財布に入れる（`creditHouseholdWealth`）。
   - 商家の持ち分は、その家の元手に入れる。
3. 農家の財布に足りない分は払わない。次の月に持ち越さない（[lords-share.md](lords-share.md) §2.2の4 と同じ）。
4. これが、凶作の後に、売った土地から外へお金が出て行く道になる。売った時に入ったお金を、先の年の地代で返していく形である。

### 3.6 入りの料

1. 売る度に、値段の`landEntryFineShare`（既定0.05、仮値）を、買い手がそのセルの土地の領主に払う。
2. 受け取り先は、地代の受け取り先と同じ（セルの持ち分で領主に分け、王の持ち分と、誰の持ち分でもない分は国庫へ。土地の台帳の無い国は州の領主の財布へ）。

### 3.7 国の制度

制度（`regimeFor` の`FeudalRegime`、台帳の無い国は「台帳なし」）ごとに、次の4つを持つ。Simulation settings で制度ごとに変えられる。

| 項目 | 既定 | 理由 |
|---|---|---|
| 外の市場の者が買えるか | 買える | 1300年ごろのイングランドで外の買い手がいた（§2の2） |
| 他の国の者が買えるか | 買えない | 史料をまだ確かめていない（§8の4） |
| 教会が買えるか | 買えない | イングランドの1279年の死手法（教会が許しなく土地を得る事を禁じた） |
| 入りの料の率 | `landEntryFineShare` | §3.6 |

制度ごとの違いは、史料を確かめてから既定を分ける（§8の4）。当面は全ての制度で同じ既定とする。

## 4. データと保存

1. 経済の slice に`tenancyClaims`を足す。セルの番号ごとに、外の持ち主の持ち分の一覧を持つ。
   - 持ち主: `{ kind: "burgHouseholds", burgId }` か `{ kind: "marketHouse", marketId }`
   - `basisPoints`: 持ち分（10,000 = セルの耕す権利の全て）
   - `annualRent`: 決まった年の地代
   - `month`: 買ったシムの月
2. 古いセーブには無く、無い時は全て農家の持ち分とする。
3. 町が消えた時は、その町の家々の持ち分を農家に戻す。商家が消えた時も同じ。
4. 毎月、市場ごとに次を記録する（計測と画面用）。
   - 売った持ち分
   - 売り買いの数（地元・外の市場の別）
   - 入ったお金
   - 払った入りの料
   - 外へ払った地代
5. 経済の拡張の中で閉じる。土地の領主を読む所は、`lordsDues.ts` と同じ道を使う（`lint:sim-boundary`・`lint:architecture`）。

## 5. 設定（Simulation settings）

| 設定 | 既定 | 範囲 | 意味 |
|---|---|---|---|
| `landTenancySale` | `on` | `on`・`off` | `off` は前の決まり（売り買いしない） |
| `landYearsPurchase` | 10 | 5〜30、1刻み | 値段は年の値の何年分か |
| `landSaleCoverMonths` | 3 | 1〜12、1刻み | 買えなかった分の何か月分を売るか |
| `landSaleMaxShare` | 0.5 | 0.1〜1、0.05刻み | 1つのセルで外の持ち主が持てる割合 |
| `landBuyerReach` | `neighbours` | `sameMarket`・`neighbours` | 買い手の遠さ |
| `landBuyerReachDays` | 2 | 1〜20、1刻み | `neighbours` の道の日数 |
| `landBuyerSpendShare` | 0.5 | 0.1〜1、0.05刻み | 買い手が使える、蓄えを超えたお金の割合 |
| `landEntryFineShare` | 0.05 | 0〜0.5、0.01刻み | 入りの料（値段の割合） |

制度ごとの3つの許し（§3.7）は、制度の表として同じ画面に置く。日本語・英語の文を足す。

## 6. 段階

1. **段階1: 同じ市場の売り買い。** `tenancyClaims`、売る時（§3.2）、値段（§3.3）、同じ市場の町の家々の買い（§3.4、`sameMarket`）、地代（§3.5）、入りの料（§3.6）、保存（§4）、設定（§5）。関連テストと golden。
2. **段階2: 近い市場の買い手。** `neighbours` と商家の買い。道の日数は、穀物の商人の運び（`grainArbitrage.ts`）と同じ道の見積もりを使う。
3. **段階3: 国の制度。** §3.7 の表。
4. **段階4: 画面。** Market Overview に、市場ごとの外の持ち主の割合、入ったお金と外へ払った地代を示すタブを足す。
5. **段階5: 計測**（§7）。

## 7. 計測

1. 地図2103（`docs/analytics/raw/dry-yield-20261125/maps/world-2103.fmg`）、36か月、`FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off`。
2. 4つを同時に走らせる: `landTenancySale` on・off × `grainArbitrage` 既定・off。
3. 読むもの:
   - 3年目の飢えの死（§22 の運びあり420、運びなし331と比べる）。町と農村の別、市場26・3・7・15。
   - 凶作の市場へ土地の売りで入ったお金と、その後に外へ払った地代。月ごと。
   - 町と農家のお金の、運びあり − なしの差（§23 の表と比べる）。
   - 売り買いの数の時の形（史料では穀物の値段と共に1316年に頂）。
   - 外の市場の買い手の割合（史料の14%以下と比べる）。
   - セルごとの外の持ち主の割合の分布と、上限（0.5）に達したセルの数。
4. 生の出力が2 MB を超える時は `docs/analytics/raw/` に置き、SHA-256 を記録する。

## 8. 未確定事項

1. **町の土地（町屋）の売り買い**: 飢えの死の多くは町で出る（§22）。この設計は農家にお金を戻し、町へは農家の町での買い（月5%）と領主の取り分を通して間接にしか届かない。町の貧しい家が町屋（burgage）を同じ市場の豊かな町の家に売る道は、別の設計にする。
2. **凶作の時の値段の下がり**: 売る人が多い年に値段が下がった史料を探す。見つかるまで、値段は年の値の`landYearsPurchase`年分で決め、量だけを買い手のお金で減らす。
3. **入りの料の率**: 料は時と所で大きく違った（§2の5）。飢饉の年の料の系列を探す（Mullan & Britnell の Winchester の荘園、Razi の Halesowen、Smith の Redgrave・Hinderclay）。
4. **制度ごとの許し**: 他の国の者が土地を持てたか。北欧の`odal`（一族の土地を一族が買い戻す権利）、ゲールの`kinLand`、イタリアの共同体（町の市民が郊外の土地を買い、折半の小作に耕させる、[lords-domain.md](lords-domain.md) §3.5の5）。
5. **買い戻し**: 売った農家が、お金が戻った後に買い戻す形を入れるか。北欧の一族の買い戻しの権利と合わせて決める。
6. **質入れ**: 売らずに質に入れて借りる道（§2の6）を入れるか。
7. **領主と教会の買い**: 領主と教会（死手法の許しを得た時）を買い手に足すか。
8. **国が変わった時**: 戦でセルの国が変わった時に、外の持ち主の持ち分をどうするか（そのまま残す、他の国の者の許しが無ければ農家に戻す、など）。
9. **土地の値の年数の時代差**: 1600年に12年分、1688年に18年分（Curtler）。時代（Historical period）で既定を変えるか。

## 9. 根拠

- [A reappraisal of the freehold property market in late medieval England（Continuity and Change）](https://www.cambridge.org/core/journals/continuity-and-change/article/reappraisal-of-the-freehold-property-market-in-late-medieval-england/AADD1AFA8081A101317AE2BCF9ADDA4E)
- [Bell & Brooks, Medieval Property Investors, ca. 1300–1500（Enterprise & Society）](https://www.cambridge.org/core/journals/enterprise-and-society/article/medieval-property-investors-ca-13001500/8C49E706E596B871E36EF1389E3CDDDB)
- [Davies & Kissock, The feet of fines, the land market and the English agricultural crisis of 1315 to 1322](https://www.sciencedirect.com/science/article/abs/pii/S0305748803000409)
- [Briggs, Mortgages and the English peasantry c.1250–c.1350](http://www.its.caltech.edu/~rosentha/events/Briggs-EMGV.pdf)
- [Winslow in 1341（Records of Buckinghamshire 55）](http://www.bucksas.org.uk/rob/rob_55_0_137.pdf)
- [Agricultural History Review vol. X（1962、Titow）](https://www.bahs.org.uk/AGHR/VOLUMES/AGHR10.pdf)
- [Clark, The cost of capital and medieval agricultural technique](https://www.researchgate.net/publication/222450860_The_cost_of_capital_and_medieval_agricultural_technique)
- [Curtler, A Short History of English Agriculture](https://www.gutenberg.org/files/16594/16594-h/16594-h.htm)
- [The Great Famine and Pestilence 1315（Milton Abbas History Group、Kershaw の引用）](https://miltonabbashistorygroup.com/the-great-famine-and-pestilence-1315-1322/)
