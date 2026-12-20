# 木炭の値と、製錬・鍛冶の木炭の量（Charcoal Value 1300）

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-20 |
| 状態 | 案（判断 14・15 が未定） |
| きっかけ | [castle-valuation-from-materials.md](castle-valuation-from-materials.md) §9.4 の判断 10（案 A：史料から外れた品を `Charcoal` から1品ずつ直す） |
| 関連 | [lime-fuel-prices-1300-20261220.md](../analytics/lime-fuel-prices-1300-20261220.md) §2.4、[farm-labour-calibration.md](farm-labour-calibration.md) §14〜§15（製錬の木炭と `SMELTED_METAL_REPRICING`）、[iron-uses-1300.md](iron-uses-1300.md)、[tools-iron-1300.md](tools-iron-1300.md) |

## 1. 問題

- 木炭（`Charcoal`、50 kg の袋）の値は3で、1300年ごろのイングランドの値段の約50〜90倍である。材料の Wood（1袋に 0.0385 pile ≒ 0.04 SP、`CHARCOAL_WOOD_PER_LOT`）の約78倍で、ゲームの中でも合わない。
- 一方、製錬・鍛冶が使う木炭の**量**は史料の1〜2桁少ない。製錬は鉱石1 t に1袋（`smelterOperations.ts` の `CHARCOAL_PER_ORE_TON = 1`）で、史料では鉄1 t に木炭約5.3 t（106袋）。値の高さが量の少なさを埋めている。
- このため、値だけを下げると製錬の燃料がほぼただになり、延べ棒の値（`SMELTED_METAL_REPRICING`：1.25 ×（鉱石 + 木炭）÷ 0.8）の前提も崩れる。量を直すと、木炭を焼く Wood（森の木）の消費が大きく増える。

## 2. 史料

確かさの印: 【直読】本文を読んだ、【二次】他の著者の引用・検索の要約、【推計】ここで計算した。1 SP ≒ 123 d（小麦換算、[prices-1300-20261119.md](../analytics/prices-1300-20261119.md)）。

### 2.1 値段

- 木炭1クォーター 5½ d（1291〜1300年）、6 d（1301〜10年）。Rogers, *A History of Agriculture and Prices* 第1巻 表 VII【直読】。
- 1クォーター ≒ 282 L（Winchester の bushel 35.2 L × 8）【二次】。木炭のかさ密度 200〜300 kg/m³（FAO）【二次】で、1クォーター 56〜85 kg、中心 約70 kg【推計】。
- 0.08 d/kg、50 kg の袋で約4 d ≒ **0.033 SP**（0.026〜0.044）【推計】。
- 炭焼きの手間: Byrkeknott（ダラム、1408〜09年）で木炭1 dozen（12 seam、1 seam ≒ 50 kg）に手間賃2 s、運び6 d（Arribet-Deroin 2010）【直読】。1袋に約2 d（0.016 SP）【推計】。木は領主の林から出し、代は払っていない。

### 2.2 製錬の木炭

| 場所・年 | 木炭 ÷ 鉄 | 出典 |
| --- | --- | --- |
| Byrkeknott 1408〜09 | 約5.3（週に木炭4 dozen ≒ 2.4 t、ブルーム約5.9個・約520 kg の鉄で約4.6） | Arribet-Deroin, *Archéologie médiévale* 40（2010）【直読】 |
| Tudeley（ケント）1329〜54 | 約7.8。木炭は支出の48〜49% | *Archaeologia* の Tudeley の会計【直読・要約】 |
| 実験（Tylecote、Sim & Ridge） | 7〜15 | 【二次】 |

- 鉄の値段: エドワード3世の時に Leeds 城の修理で1 cwt 約7 s（約1.65 d/kg）（Salzman）【直読・要約】。[meat-salt-iron-wood-1300-20261120.md](../analytics/meat-salt-iron-wood-1300-20261120.md) の108 lb 3 s 10¾ d〜4 s ½ d（約0.96 d/kg）とあわせ、鉄1 t ≒ 7.8〜13.4 SP。ゲームの `Iron Ingot` は8。
- 木炭5〜8 kg × 0.08 d = 0.4〜0.65 d で、鉄の値段の25〜40%。Tudeley で木炭が支出の約半分だったことと合う【推計】。

### 2.3 そのほかの金属と鍛冶

- 錫: 錫1 t に木炭約2〜4 t（Pryce 1778年、中世ではない）【二次・推計】。
- 銅: ファールン（1640〜80年）で銅1 t に木炭約20〜30 t（工程の全体）【二次・推計】。
- 鉛: 野焼き炉（bole）は木炭でなく薪を使った（Salzman）【直読・要約】。
- 鍛冶（ブルームから棒鉄・製品）: 中世の帳簿で製品1 kg あたりの木炭は見つからない。ブルームを鍛えると50%以上が減る（Byrkeknott）【直読・要約】。
- 火薬の木炭の割合: 調べていない。

## 3. 今のゲーム

| 使い道 | 今の量 | 史料の量（見当） |
| --- | --- | --- |
| 製錬（全ての鉱石） | 鉱石1 t に1袋（`CHARCOAL_PER_ORE_TON`） | 鉄: 延べ棒1 t に約106袋（5.3 t）。鉱石1 t（延べ棒 0.8 t）なら約85袋 |
| Tools（500 kg） | Iron 0.5・木炭1袋 | 未確定（§2.3） |
| Horseshoes・Nails・Cauldrons（100 kg） | Iron 0.1・木炭0.2袋 | 未確定 |
| Arms（500 kg）・鎧 | Iron 0.5・木炭1袋 など | 未確定 |
| Bronze（1 t） | Copper 0.5（または Tin 0.5）・木炭1袋 | 未確定 |
| Gunpowder（108 kg） | 木炭0.15袋 | 未確定 |

- 町の木炭の下限（`forgeCharcoalFloor.ts`）と、製錬所の木炭の蓄え（`ensureCharcoalReserve`）は、これらの量から出ている。

## 4. 直し方の案

### 4.1 木炭の値

材料の Wood（0.0385）と炭焼きの手間（0.016）を、材料と手間を値の85%とする決まり（[wage-multiple-1300.md](wage-multiple-1300.md) §4）で割ると、**約0.064**。史料（0.026〜0.044）の約1.5〜2.5倍で、残りの差は Wood の値（史料の0.17〜2.4倍、幅が広い）から来る。

### 4.2 製錬の量と延べ棒の値（鉄の場合）

| | 今 | 案（Byrkeknott） |
| --- | --- | --- |
| 鉱石1 t の木炭 | 1袋 × 3 = 3 SP | 85袋 × 0.064 = 5.4 SP |
| 延べ棒1 t の材料（鉱石2 ÷ 0.8 + 木炭） | 6.25 SP | 9.3 SP |
| `SMELTED_METAL_REPRICING`（× 1.25） | 7.8 → 値8 | 約11.6 |
| 延べ棒1 t の Wood | 0.05 pile | 約4.1 pile（26.5 t） |

- 延べ棒の値は史料の幅（7.8〜13.4）に入るが、上の端に寄る。鍛冶の品（Tools・Arms・Horseshoes・Nails・鎧）の材料費が上がる。
- 森の木の消費は、鉄1 t あたり約85倍になる。森の蓄え（`forestStock`）と木の値段への効きは、計測で確かめる。

### 4.3 そのほか

- 銅・錫・鉛・銀・金の製錬の量は、金属ごとに史料が違う（§2.3）。鉛は木炭でなく Wood を使う。
- 鍛冶の量は史料が足りない。見つかるまでは、今の量を延べ棒の量に比べて据え置くか、鍛冶の分を別に調べるかを決める。

## 5. 決めること（案）

| # | 判断事項 | 推す案（A） | ほかの案（B） | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| **14** | 木炭の直し方 | **A**: 値を約0.064（Wood ＋ 炭焼きの手間）にし、**鉄の製錬**の量を Byrkeknott の値（延べ棒1 t に約106袋）に直す。ほかの金属と鍛冶は、史料をそろえてから1つずつ直す。森の木の消費と鉄の生産量を4枚の地図・36か月で計測する | **B**: 値だけ下げ、量は今のまま（製錬の燃料がほぼただになり、延べ棒の値の前提が崩れるので推さない） | 未定 |
| **15** | 延べ棒の値 | **A**: `SMELTED_METAL_REPRICING` の決まり（1.25 ×（鉱石 + 木炭）÷ 0.8）で出し直す（鉄 約11.6。史料 7.8〜13.4 の中） | **B**: 鉄8のまま（材料費 9.3 が値を超え、製錬が赤字になる） | 未定 |

## 6. 確かめていないこと

- 鍛冶・青銅の鋳造の木炭の量。火薬の木炭の割合。
- Byrkeknott は1408〜09年で、1300年より約100年後。
- 鉱石1 t から延べ棒 0.8 t（`DEFAULT_SMELTING_YIELD`）は、史料の鉱石からの歩留まり（約33%、Tylecote）より高い。ゲームの鉱石は選鉱した後の鉱石とみなし、木炭の量は鉄の量に比べて決める。

## 出典

- [Arribet-Deroin 2010（Byrkeknott）](https://journals.openedition.org/archeomed/13587)
- [Byrkeknott（South Bedburn の郷土史）](https://www.fivenine.co.uk/local_history_notebook/South%20Bedburn/Byrkeknott/byrkeknott__english.html)
- [Some fourteenth-century accounts of ironworks at Tudeley, Kent（Archaeologia）](https://www.cambridge.org/core/journals/archaeologia/article/abs/iisome-fourteenthcentury-accounts-of-ironworks-at-tudeley-kent/2E94B0F3982B7E6CE0BE700B3CFF6F03)
- [Wealden Iron Bulletin 16](https://www.wealdeniron.org.uk/wp-content/uploads/2022/06/Vol2-16-orig.pdf)
- [Salzman, English Industries of the Middle Ages](https://www.gutenberg.org/files/48588/48588-h/48588-h.htm)
- [Rogers, A History of Agriculture and Prices vol. 1](https://archive.org/details/historyofagricul01rogeuoft)
- [FAO: charcoal bulk density](https://www.fao.org/4/x5555e/x5555e03.htm)
- [Winchester measure（Wikipedia）](https://en.wikipedia.org/wiki/Winchester_measure)
