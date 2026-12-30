# 亜麻布の衣服

対象の品: `Linen Garments`・`Linen`・`Flax`・`Ramie Garments`・`Ramie Cloth`・`Ramie`

日本（`japanSengoku`）では、亜麻の役を苧麻（`Ramie`）が受け持ち、同じ仕組みで動く。

## 1. 今の形（2026-12-30）

| 項目 | 値 | 根拠 |
| --- | --- | --- |
| 1揃いの重さ | 亜麻布の衣服2.16 kg。亜麻布2.4 kg、亜麻3 kg から作る | モデル値（[linen-production-and-wardrobe-demand.md](../../analytics/linen-production-and-wardrobe-demand.md)） |
| 必要量（`linenWardrobesPerAdultYear`） | 大人1人 年0.46揃い。衣服の全ての約42% | 仮の値。毛との比0.15 : 0.45 kg を保った（[labor-per-good.md](../../plan/labor-per-good.md) §10.5） |
| 農村の庭の広さの上限（`gardenFibreSquareMetresPerPerson`） | 1人25 m²（日本28） | 農村と町の必要量から出した（§2）。1300年の史料は無い |
| 庭の取れ高（`gardenFibreKgPerSquareMetre`） | 年0.04 kg/m²（日本0.03） | 400 kg/ha。後の時代の記録は約220〜780 kg/ha |
| `Flax` の値 | 0.3（25 kg の束） | 穀物の5.6倍/kg |
| `Linen` の値 | 18（200 kg の梱） | 肌着1枚8 d（1313年）の幅に入るように決めたモデル値 |
| `Linen Garments` の値 | 264（1,000揃い） | （亜麻布12梱 ＋ 仕立て）÷ 0.85 |
| 校正の行 | 史料の0.5〜2倍に入る | 4枚とも0.64〜1.35倍（[town-linen](../../analytics/town-linen-20261230.md) §5） |

値段の決まり:

- `Flax`・`Ramie`: 町が要る量と、在庫の2か月分の比べ（`isGardenFibre()`）。売り買いでは動かない。
- `Linen`: 材料費 ＋ 上乗せ × 需要 ÷（在庫 ＋ 先月使われた量）（`getPricedSupply()`）。
- 作る量は、使用の3か月分の在庫まで（`STOCK_LIMITED_GOODS`、`clothUse.ts`）。

## 2. つながり

```mermaid
flowchart LR
  garden[農家の庭の亜麻] -->|先に自分の分| home[農家が家で織って仕立てる]
  garden -->|余りを売る| market[市場の亜麻]
  field[川沿いの畑の亜麻] --> market
  market --> weaver[町の織り手 Linen]
  weaver --> tailor[町の仕立て屋 Linen Garments]
  tailor --> town[町の家]
```

- **衣服の約9割は、農家が家で作って使う。** 市場の値段が付くのは残りだけで、校正の行は市場の分だけを見ている。
- **要る亜麻の量**（`world-2101`）: 農村の人1人あたり、農家の分が年約0.71 kg、町の分が約0.11 kg。合わせて0.82 kg で、庭にすると約20 m²。寒い市場は衣服を1.2倍使うので、上限を25 m² とした。
- 土地の品としての亜麻（川沿いの畑）は、`world-2101` で年約2,400束しか無く、町の要る量の1割に満たない。
- 庭の仕事の手間と土地は、畑の人手と耕地に数えていない。

## 3. 触る前に知っておくこと

- **必要量（`linenWardrobesPerAdultYear`）を増やすと、庭が足りない限り、作る量は減る。** 庭の亜麻は1年分まで蓄えるので、不足は1〜2年目には見えず、3年目に出る。24か月以下の計測で「足りている」と判断しない。
- **必要量を変えたら、庭の広さを計算し直す。** 1人の庭 = 必要量（揃い）× 3 kg ÷ 取れ高 ×（1 ＋ 町の人 ÷ 農村の人）。
- **亜麻の衣服が足りると、町の毛布が減る。** 町の家が布に使えるのは毎月、財布の5%までで、衣服が先、毛布は残り。貧しい町で毛布の分が残らない（T27）。毛布の行を必ず一緒に見る。
- **亜麻の衣服の不足は、毛の衣服では埋まらない**（毛の不足は亜麻で埋めてよい）。だから、亜麻が足りないと町の衣服の合計が6割で頭打ちになる。
- 値（`Linen`・`Linen Garments`）を上げ下げしても、作る量と衣服の届く割合は変わらない。

採らなかった案:

| 案 | 理由 | 記録 |
| --- | --- | --- |
| 町の仕立ての枠を、毛と亜麻に分ける | 2回試し、町の衣服が10〜12ポイント減った。ただし、当時は枠の半分を農村が買っていた。今の形では試していない | [linen-value-1300](../../analytics/linen-value-1300-20261228.md) §4、[wardrobe-fibre-buying](../../analytics/wardrobe-fibre-buying-20261119.md) |
| `Linen` の値を18から14に下げる | 値段だけが動き、量は変わらない | [linen-rebalance](../../analytics/linen-rebalance-20261229.md) §3 |
| 庭は15 m² のまま、余りだけ売る | 余りが無く、町の衣服は変わらない（55.6 → 55.3%） | [town-linen](../../analytics/town-linen-20261230.md) §4 |
| 庭の亜麻を、市場の材料の流れとして記録する | 市場の需要に数えられ、亜麻の値段が2倍になった | [garden-flax](../../analytics/garden-flax-20261119.md) §2 |

## 4. 修正の履歴

| 日付 | 変えたこと | 理由 | 結果 | 記録 |
| --- | --- | --- | --- | --- |
| 2026-10-23 | `Linen Garments` を足し、`Linen` を材料としてつないだ。`Linen` の値8、衣服130 | 亜麻布が作られず、衣服にも使われていなかった | 亜麻 → 亜麻布 → 衣服の流れができた | [linen-production](../../analytics/linen-production-and-wardrobe-demand.md) |
| 2026-11-19 | 農家の庭の亜麻（15 m²、0.04 kg/m²）を足し、自分の庭から先に使う | 農村の衣服が必要量の58%しか無かった | 農村の衣服73%。毛布19 → 95%。ただし衣服がほぼ全て亜麻になった | [garden-flax](../../analytics/garden-flax-20261119.md)、[garden-first](../../analytics/garden-first-20261119.md) |
| 2026-11-19 | 衣服の必要量を、毛の分と亜麻の分に分けた（亜麻1人0.15 kg） | 毛の上着の無い衣服は、史実と合わない | 毛の衣服が戻った。農村の衣服94% | [wardrobe-fibre](../../analytics/wardrobe-fibre-20261119.md) |
| 2026-11-20 | 値は変えず、史料とは重さで比べることにした | 1揃いと肌着1枚を同じに比べていた | 史料の0.51〜1.02倍 | [linen-garments-1300](../../analytics/linen-garments-1300-20261120.md) |
| 2026-12-17 | 必要量を、大人1人0.46揃い（1人平均 約0.51 kg）に増やした。**庭の広さは15 m² のまま** | 必要量を着数で数え直した | 農家の分だけで庭の上限を超えた（12月30日に判明） | [labor-per-good.md](../../plan/labor-per-good.md) §10.5 |
| 2026-12-18 | 衣服の値を165から123に下げた | 手間を出し直し、値を原価に合わせた | 値どおりでも史料の0.26〜0.53倍になった | [cost-values](../../analytics/cost-values-20261218.md) |
| 2026-12-26 | 布の需要を、実際に市場から引いた量で数えるようにした | 需要が、使う量の4〜7倍に数えられていた | 需要と使用がそろった。衣服の値段はさらに2〜3割下がった | [demand-fixes](../../analytics/demand-fixes-20261226.md) |
| 2026-12-28 | `Linen` 8 → 18、`Linen Garments` 123 → 264。亜麻布の在庫を使用の3か月分までにした | 4枚とも史料の幅の下に外れていた。使われない亜麻布が積もっていた | 1枚は幅に入り、3枚は下の端をまたいだ | [linen-value-1300](../../analytics/linen-value-1300-20261228.md)、[overstock-limits](../../analytics/overstock-limits-20261228.md) |
| 2026-12-29 | 値段の供給に、先月使われた量を足した | T7 で余りが消え、よく売れる亜麻布が品薄と見なされて高くなった | 4枚とも0.62〜1.30倍 | [linen-rebalance](../../analytics/linen-rebalance-20261229.md) |
| 2026-12-30 | 庭を25 m² にし、農家が余りの亜麻を町へ売る。亜麻の値段を在庫と必要量で決める（T23） | 3年目に庭の亜麻が尽き、町に回る亜麻が無かった | 町の衣服56〜60 → 79〜87%。校正の行は変わらない。町の毛布は11〜16ポイント減った。日本の苧麻の値段も3.0 → 1.9倍に下がった | [town-linen](../../analytics/town-linen-20261230.md) |

## 5. 残っていること

- 町の毛布が減ったこと（T27）。町の家の布の予算の分け方の決めごと。寒さと栄養のペナルティを先に作ってから決める（[living-shortfall-penalties.md](../../plan/living-shortfall-penalties.md)）。
- 1300年ごろの庭の広さ・取れ高と、1人あたりの亜麻布の量の史料。読みたい文献: A. F. Sutton, "The early linen and worsted industry of Norfolk", *Norfolk Archaeology* 40（1989）、C. Dyer, *Peasants Making History*（2022）。
- 日本の麻布1反の行の出し直し（麻布の値段が約17%下がった）。
- 肌着1枚の重さ（0.3〜0.6 kg）は仮の値で、校正の行の2倍の幅はこのため。
- 農村の織り手が、亜麻布を織って町へ売る形は無い。史実では、ノーフォーク北東部の Aylsham などが、1300年ごろに亜麻布を売っていた。
