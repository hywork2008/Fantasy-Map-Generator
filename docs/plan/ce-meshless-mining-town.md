# CE meshless の鉱山の町（`mining_town`）

作成日: 2026-12-23
状態: 実装済み（2026-12-23）。計測は [../analytics/ce-meshless-fmg-20261223.md](../analytics/ce-meshless-fmg-20261223.md)。§8 の判断と §4 の暫定値はユーザーの確認待ち
対象: CE meshless（`src/city-editor/generators/vector/`）、FMG から CE へ渡す町の経済（`BurgSiteEconomy`）、MV の鉱山の作業場のモデル
関連:

- [mineral-earth-composition.md](mineral-earth-composition.md) §4.5（FMG の鉱山の町）、判断 9（CE の形は別の設計書にする）、P6
- [ce-meshless-burg-group-generation.md](ce-meshless-burg-group-generation.md)（集落群 `settlementGroup`）
- [ce-outskirts-workshop-sizes.md](ce-outskirts-workshop-sizes.md)（市外の作業場）
- [../analytics/mining-town-workers-20261222.md](../analytics/mining-town-workers-20261222.md)（鉱山の町の人口と雇い）

## 1. 調べた結果（2026-12-23 の時点）

| 所 | 鉱山の町の扱い |
| --- | --- |
| FMG の町の種類（`burg.group`） | `mining_town`（鉱山の町）がある。人口は（鉱山の人手＋炉の人手）× 2 |
| FMG → CE の受け渡し（`BurgSiteDescriptor`） | `burg.group` は `mining_town` のまま渡る。鉱山・炉の人手や産物は渡らない |
| CE の集落群（`ResolvedSettlementGroup`） | `mining_town` が無い。`fmgSettlementGroup()` が村（`village`）に置き換える |
| CE 単体の設定（`settlementGroup`） | 選べない |
| 施設の需要（`buildPopulationFacilityRequests()`） | 普通の町の職業の割合だけ。職業表の `mining`・`smelting` は 1,000人あたり 0 |
| モデル | 竪坑・選鉱場・製錬所は無い。あるのは手押しの鉱車（`minecart`）と小さな炭置き場（`charcoal-bin`）だけ |

生成のパラメーターも施設も無いので、設計から始める。

## 2. 史料

Agricola『De re metallica』（1556年、Hoover 訳、[Project Gutenberg 38015](https://www.gutenberg.org/ebooks/38015)）から取った寸法と働き方:

| 対象 | 記述 | 使い方 |
| --- | --- | --- |
| 竪坑の小屋 | 竪坑の上に巻き上げ機を据え、雨よけの小屋を建てる。隣に、坑夫頭と働き手が住み、鉱石を置く家を別に建てる（5巻） | 竪坑小屋と番小屋の2棟を1つの敷地に置く |
| 馬の巻き上げ機 | 40フィートの梁16本を円錐に組み、直径50フィートの円をつくる。こけら葺きで、竪坑に向く面だけ開く。馬2頭、深い竪坑では4頭（6巻） | 円錐の屋根の直径 約 15 m |
| 製錬所 | 炉は普通6基を1つの壁に並べる。壁の長さ52フィート、高さ15フィート。炉の前は21.5フィートと9フィートの2間、後ろにふいごの間（9巻） | 建物 約 15.5 × 14 m、炉6基 |
| 勤務 | 1日を7時間の3交代に分ける。夜番は必要な時だけ（4巻） | 作業場1つの人手は交代の全員で数える |

1つの竪坑・選鉱場・製錬所に働く人の数は、確かな史料を見つけられなかった。§4 の人数は**モデルの暫定値**である。

## 3. 生成の形

普通の町と同じ都市エンジン（`generation/pipeline.ts` → `urban.ts`）で、住宅と町の店を密な街区（`compact-medium`）に置く。鉱山の仕事は、町の縁の外の**作業場の区画**に集める。拠点複合体エンジン（`compound/`）は使わない（住民の大半が普通の家に住むため）。

- 施設の割合が町の特徴なので、鉱山の町では建物の生成（`mode`）をいつも施設あり（`medieval-facilities`）にする。小村（`hamlet`）が区画の型を固定するのと同じ扱い。
- 市壁は FMG の町の旗（`burg.walls`）か、CE 単体の設定に従う。
- 町から出る道の、家並みの先に**鉱山の小路**（`mine-lane:<n>`、幅 3 m）を道と直角に出し、両側に 28 × 22 m の敷地を並べる。
- 敷地の割り当て: 製錬所は水際に近い所（水が無ければ風下）、炭小屋は製錬所の近く、竪坑は鉱脈の線（シードで決まる向き）に沿って並べ、選鉱場は竪坑の近く。
- 敷地は水面・道・市壁・ほかの敷地と重ねない。敷地の中の高さの差が 5 m を超える所には置かない。

## 4. 施設の数

### 4.1 鉱山の仕事

人手 `C` から数を出す。端数は四捨五入し、鉱山か炉があれば各種類を1つ以上置く。

| 施設（`population-facility:mine:<kind>:<n>`） | モデル | 数 |
| --- | --- | --- |
| 竪坑（`shaft`） | `mining-works.shaft-whim` | 鉱山の人手 × 0.75 ÷ 45 |
| 選鉱場（`dressing`） | `mining-works.ore-dressing` | 鉱山の人手 × 0.25 ÷ 30 |
| 製錬所（`smelting`） | `mining-works.smelting-house` | 炉の人手 ÷ 40 |
| 炭小屋（`charcoal`） | `mining-works.charcoal-barn` | 製錬所2棟に1つ |

人手の出どころ:

1. FMG 連携: 町の経済（`economy.mining`、§5）の、満員の鉱山と炉の人手。町に属す鉱山が止まっていても、施設は残っているので満員の値を使う。
2. `economy.mining` が無い時（CE 単体、古い保存データ）: 人口 ÷ 2 を、鉱山 58%・炉 42% に分ける。58:42 は、計測した FMG の鉱山の町8つの満員の人手の合計（鉱山 6,400人、炉 4,670人）の比。

町の大人より人手が多い時（鉱山がほかの町から人を雇う時）は、人口 × 0.67 を上限にする（FMG の鉱山の町の大人の割合）。

### 4.2 町の店と工房

普通の町の職業の割合（`occupations.csv`、1,000人あたり）に次の係数を掛ける。鉱山の町では大人の約 75% が鉱山と炉で働くので、町の外へ売る手仕事は成り立たず、鉱夫の暮らしと道具の仕事が残る。係数は**モデルの暫定値**。

| 職種 | 係数 | 理由 |
| --- | ---: | --- |
| 鍛冶（`smithing`） | 3 | つるはし・鉄のくさびの打ち直し |
| ろうそく・獣脂（`chandlery`） | 2 | 坑内の灯り |
| 縄（`ropemaking`） | 2 | 巻き上げの縄 |
| 樽・桶（`cooperage`） | 1.5 | 鉱石と水の桶 |
| 馬具（`saddlery`） | 1.5 | 巻き上げの馬、駄馬の隊 |
| パン・ビール・肉・粉（`baking`・`brewing`・`butchery`・`milling`） | 1 | 食べ物は減らない |
| 靴・革の小物（`shoemaking`・`leatherGoods`） | 0.8 | |
| 仕立て・指物・陶器・石灰（`tailoring`・`joinery`・`pottery`・`limeAndTile`） | 0.5 | 日用の分だけ |
| 皮なめし・魚・金物（`tanning`・`fishmongery`・`metalwares`） | 0.4 | |
| 織物（`weaving`） | 0.2 | 布は買い入れる |
| 毛皮・金細工・刃物・弓・ガラス・本・印刷・計器 | 0 | 大きな町の仕事 |

ギルドの会館は、金属（`metallurgy`）の1棟だけを置き、鉱夫と製錬工の組合の会館とする。

## 5. FMG から渡す値

`BurgSiteEconomy` に省略できる `mining` を足す（`src/services/burgSiteEconomy.ts` と CE の型の写し）。

```ts
mining?: {
  /** Mines that belong to the burg: crews in real people at full staffing. */
  mines: { type: string; commodities: string[]; crewPeople: number }[];
  /** Furnaces that belong to the burg. */
  smelters: { crewPeople: number }[];
};
```

- 町（`burgId`）に属す動いている鉱山・炉だけを入れる。1つも無ければ省略する。
- 町の種類にかかわらず渡すが、CE が使うのは集落群が `mining_town` の時だけである。近くの町が鉱山を抱える時の作業場は、この設計の範囲外とする（普通の町の出力を変えない）。
- 古い保存データには無い。CE は §4.1 の2の値を使う。

## 6. CE の設定

| 所 | 変更 |
| --- | --- |
| `ResolvedSettlementGroup`・`RESOLVED_SETTLEMENT_GROUPS` | `mining_town` を足す。CE 単体でも、集落群の選択から選べる |
| `fmgSettlementGroup()` | FMG の `mining_town` をそのまま返す |
| `vectorHandoffSettings()` | 町の区画（`compact-medium`） |
| `vectorCityRequest()` | 鉱山の町は、建物の生成を施設ありに固定する |
| 生成パネル | 鉱山の町では建物の生成の選択を固定し、理由を表示する |
| 地図の広さ | 作業場の区画が入るまで広げる |

## 7. MV のモデル

4つとも `mining-works.*`、作製は Claude Opus 5.6、`low` と `high`。敷地 28 × 22 m に収まる。資材（`materials`）は [model-viewer-materials-guide.md](../model-viewer-materials-guide.md) に従う。

| モデル | 中身 |
| --- | --- |
| `mining-works.shaft-whim` | 円錐の屋根の馬の巻き上げ機、竪坑小屋、番小屋、ずり山 |
| `mining-works.ore-dressing` | 選り分けの小屋、砕き台、洗い樋、沈殿池、鉱石の山 |
| `mining-works.smelting-house` | 炉6基の石の建物、煙突、鉱滓の山 |
| `mining-works.charcoal-barn` | 荷車の入る炭小屋 |

選鉱場に水車の搗鉱機（stamp mill）は付けない。FMG の鉱山の町には川の無い町があるため、水車は必ずしも回せない。

## 8. 決めたこと

ユーザーの確認を待たずに、次の案で実装した。変える時はこの表を直す。

| 判断 | 採った案 | 採らなかった案 |
| --- | --- | --- |
| 1 | 都市エンジンに作業場の区画を足す | 拠点複合体エンジンに5つ目を足す（住宅街を別に作る必要がある） |
| 2 | 作業場は町の縁の外に集める | 街区の中に混ぜる（煙・騒音・ずりがあり、敷地も大きい） |
| 3 | 人手は満員の値 | 今の雇い（値段で月ごとに 0.2〜1.5倍に動き、町の形が毎月変わる） |
| 4 | 鉱山の町は施設ありに固定 | 建物の生成の既定（施設なし）に従う（作業場が1つも出ない） |
| 5 | 作業場を置ききれない分は `offMap`（地図の外）と報告 | 街区に置く |

## 9. 検証

1. 単体テスト: 施設の数と割合、敷地が水・道・互いと重ならないこと、FMG の値の受け渡し、CE 単体の生成。
2. `npm run ce:perf` で新しい地図の全都市を生成し、成否・時間・鉱山の町の作業場の数・砦（`fort`）の成否を記録する。鉱山の町でない都市の出力が変わらないことを確かめる。
