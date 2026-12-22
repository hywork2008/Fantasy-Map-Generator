# 城の評価: 現地の調達の手間と煉瓦の換算（2026-12-22）

[castle-valuation-from-materials.md](../plan/castle-valuation-from-materials.md) の判断 13・11（どちらも案 A）を実装し、参照の城・施設・生成した砦の評価を前と後で比べた。

## 1. 変えたこと

| 項目 | 前 → 後 |
| --- | --- |
| 煉瓦の換算（判断 13、`FMG_PHYSICAL_PER_UNIT.brick`・`firebrick`） | 1単位 1.5 m³ → 465 kg ＝ 約0.32 m³（煉瓦積み1 m³ に煉瓦 1.44 t） |
| 石積みの労務（`MASONRY_PER_M3`） | 26人日/m³ → 施工だけの 22.3人日/m³ |
| 現地で採る分（`siteSourcedShare`） | 0 SP → 手間 × 日当（`SITE_PROCUREMENT_DAYS_PER_UNIT`）＋石の運び（`SITE_STONE_HAULAGE_SP_PER_TONNE`） |
| 買う分 | 値 → 値＋運賃（`freightSpPerUnit`、既定は0） |
| 現地で採れない品（鉄・鉛など） | 率を渡せば0 SP になった → 率によらず買う |

現地の調達の手間:

| 品 | 手間 | 根拠 |
| --- | --- | --- |
| 石 | 1 t に約1.45人日 | ハーレック城1286年の石切りの人数の比（約12%） |
| 石灰 | 1 t に2人日 | `craftDemandCalibration.ts` の Lime |
| 木 | 1 m³ に1人日 | 見当。史料は見つからなかった |
| 製材 | 1単位（7.5 m³）に約17.9人日 | 伐り出し＋ `craftDemandCalibration.ts` の Timber。既定の率は0 |
| 煉瓦 | 1単位に1.5人日 | 粘土0.5＋煉瓦1（判断 3・11、[bulk-building-materials-1300.md](../plan/bulk-building-materials-1300.md)）。既定の率は0 |

石の運び 0.019 SP/t: Vale Royal 修道院の1278〜80年の会計で、石切りの賃金 £104、運び £347、荷は約35,400（1荷を約1 t と見る）、石切場まで4〜5マイル。1 t に約2.35 d（1 SP ＝ 123 d）。出典: [Hentland Church Project](http://www.hentlandchurchherefordshire.org/hentland_archaeology_2006.html)（賃金と運びの額・距離）、[Casebook の The History of Freemasonry](https://www.casebook.org/dissertations/freemasonry/stonecut/)（荷の数）。どちらも【二次】の検索の要約で、額と荷の数の期間が少し違うおそれがある。

参照の城の宣言（`REFERENCE_CASTLE_SOURCING`）: ハーレックは石0.9、コンウィは石0.9で運び0（敷地の岩を切り崩した石が大半。[Wikishire「Conwy Castle」](https://wikishire.co.uk/wiki/Conwy_Castle)【二次】）。ほかの城は出どころを確かめておらず、既定の率のままである。

## 2. 走らせ方

`CE_CASTLE_VALUATION_AUDIT=1 npx vitest run src/buildings/materials/castleValuationAudit.cli.test.ts`。前はコミット ac42c430c、後は今回のコード。建材の値は前と後で同じ。

## 3. 結果

### 3.1 1 m³ の内訳（SP）

| 積み方と現地調達率 | 施工 | 現地の調達 | 運び | 買う資材 | 合計 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 石積み 1.0 | 0.401 | 0.067 | 0.042 | 0.016 | 0.526 |
| 石積み 0.9 | 0.401 | 0.060 | 0.038 | 0.040 | 0.539 |
| 石積み 0（運賃なし） | 0.401 | 0 | 0 | 0.257 | 0.658 |
| 煉瓦積み 0（運賃なし） | 0.288 | 0 | 0 | 0.286 | 0.574 |

石の採れない場所の城も、値の是正（判断 9）の後は約1.25倍で済む（判断 11 の案を書いた時の見込みは4倍）。遠い所では、これに運賃が足される。

### 3.2 参照の城と施設（SP）

| 城・施設 | 前 → 後 | 史料 | 労務の割合 前 → 後 |
| --- | --- | --- | --- |
| ハーレック | 8,865 → 9,379 | 13,300〜15,400 | 89% → 83% |
| コンウィ＋町壁 | 19,608 → 19,333 | 23,500〜24,300 | 90% → 90% |
| ガイヤール | 9,711 → 10,282 | 16,200〜19,400 | 90% → 84% |
| ボディアム | 2,921 → 3,091 | — | 89% → 83% |
| バンバラ | 13,331 → 14,117 | — | 90% → 84% |
| `fort.officers-hall`（コーフ城の Gloriette と比べる） | 332 → 349 | 445 | — |
| `fort.gatehouse.twin` | 769 → 811 | — | — |
| パン屋（`urban-market`） | 26.5 → 26.2 | — | — |

生成した砦は2〜6%上がった（例: `highMedieval`・300人 32,162 → 34,022）。様式の順（`motte-bailey` < `bastion-citadel` < `norman-keep` < `concentric`）は変わらない。

**史料の建築費の約3割下である。** V2-2 で合っていたのは、Stone の値が産地の値段の6〜10倍だったためである。差の扱いは、設計書 §9.5 の判断 23 に書いた。

## 4. 確かめていないこと

- 煉瓦の密度（1.8 t/m³）と目地の割合（2割）。見当のままである。
- 木の伐り出しの手間。
- 煉瓦積みの16人日/m³ が、煉瓦を作る手間を含むか。含まないと見て、そのままにした。
- 堀を掘った石を使う城（ガイヤールなど）の運び。
- V2-2 の回帰近似式（守備隊の人口 → 物理量）は物理量なので変わらないが、記録に添えた SP の目安は古い。V3 で計算し直す。
