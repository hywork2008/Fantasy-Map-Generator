# 鉄の道具の段階で鉄の品の需要を変える（案D1）の確かめ（2026-12-14）

[iron-distribution.md](../plan/iron-distribution.md) §5 J-1.8 の実装の確かめ。計測の4枚（2101・2103・2104・2113）には、始まりを下げる伝統（nahua・andean・polynesian・arctic・elven）の国が無いので、その国がある小さな地図を作った。

## 1. 地図と走らせ方

- 地図: `npm run fmg:small -- docs/analytics/raw/iron-tools-stage-20261214/maps --scope world --start-seed 3001 --tries 6 --count 3 --max-burgs 500 --local-storage docs/analytics/iron-tools-stage-20261214/storage-fantasy.json --wait-extensions`。設定は [storage-warm.json](barilla-20261108/storage-warm.json) の文化の組を `highFantasy` にしたもの（[storage-fantasy.json](iron-tools-stage-20261214/storage-fantasy.json)、Settlement pattern は Standard、時代は中世の盛期）。
- 使った地図: world-3002（町160、市場5、国13）。エルフの国が3つある。国4 と国12 は互いにだけ接し、国11 は国2（鉄を使う）に接する。world-3004 はエルフの国が1つで隣が無く、world-3005 は下げる伝統の国が無い。
- 走らせ方: `FMG_CONFLICT_AUTONOMY=peace FMG_CARAVAN_RAIDS=off npx tsx docs/analytics/iron-tools-stage-20261214/stageProbe.mts <map> <out.jsonl> 14`（[stageProbe.mts](iron-tools-stage-20261214/stageProbe.mts)）。14か月、平年の天候。
- 出力（Git 管理外）:

  | ファイル | SHA-256 |
  | --- | --- |
  | `docs/analytics/raw/iron-tools-stage-20261214/maps/world-3002.fmg` | `02d0e84962510cd800e487d7f874d020056f5cbd78b4a960ea0c58d9a22db3db` |
  | `docs/analytics/raw/iron-tools-stage-20261214/stage-3002.jsonl` | `a891af9b2a4a33b530034a630d2bd50ec4e254d6f255b7ab7e0e103efcb6f958` |
| `docs/analytics/raw/iron-tools-stage-20261214/iron-samples-3002.ndjson`（§5、sim の項目 `iron`） | `3c3f2b4137a53e0674d1be54bed19a84fe42f9b10fc54e7a353f60ee5befc09f` |
| `docs/analytics/raw/iron-tools-stage-20261214/stage-3002-t1.jsonl`（§4、案T1 の後） | `a68735f563e11f0ba28efcb2813749e5c4dbd4e2032d7290546ec38c6b9adb22` |

## 2. 結果

**段階**: 国4・国12 は14か月を通して `locked`。国11 は1か月目の年の評価で `known` になった（隣の国2 が `diffused`）。冶金の知識の条件と10年の待ちがあるので、14か月では `demonstrated` にならない。

**市場の倍率と需要**（14か月目、月の量。需要は町・農家・家・国の馬の品の和）:

| 市場 | 倍率 | 町の人（国ごと、人口の点） | Nails | Tools | Cauldrons | 農家の Tools |
| --- | ---: | --- | ---: | ---: | ---: | ---: |
| 1 | 1 | 国0 46、国1 77、国6 10、国13 8 | 41.0 | 18.9 | 24.6 | 12.9 |
| 2 | 0.727 | 国4 11、国11 24 ほか 83 | 20.8 | 11.4 | 12.5 | 13.6 |
| 3 | 1 | 国0 1、ほか 85 | 30.0 | 11.4 | 18.0 | 18.6 |
| 4 | 0.012 | 国4 22、国11 7、国12 28 | 0.29 | 0.09 | 0.17 | 0.13 |
| 5 | 0.953 | 国11 5 ほか 98 | 22.9 | 13.2 | 13.7 | 10.5 |

- エルフの国の市場4 は、鉄の品の需要がほぼ無くなった（`locked` の町の人に0、`known` の国11 の町の人に0.1）。市場4 の国の馬の品（Horseshoes）の需要も無い。
- 国に属さない土地の多い市場1（国0 が町の人の3割）は倍率1 のままで、全量を求める（案N1）。
- 市場2 は、エルフの国の町の人の割合だけ減った。

## 3. 気づいたこと

1. **市場4 の農具の蓄えが下がる**: 14か月目で0.862（ほかの市場は0.85）。市場4 の農家の注文は国11 の分（倍率0.1）だけだが、蓄えは市場の全部の畑の手間に掛かる。`locked` の国の畑も、届かない鉄の農具のせいで手間が増える。倍率が0 の人々には、農具の不足の損（`farmToolShortfallLabour`）を掛けない形が要る。
2. **国の軍の武具庫の Arms は残る**: 市場4 で、1か月目に軍の Arms の吸い込み（`military` 0.05）がある。掛けないことにしたもの（iron-distribution.md §5 J-1.8 の実装）。
3. 市場4 の1か月目の Nails の吸い込み（町 0.08、家 0.23）は、その月の需要（0.85）の内にある。倍率は1か月目が0.036、12か月目は0.012。1か月目には市場4 に国に属さない町（人口の点1.4、倍率1）があり、12か月目には無い。

## 4. 案T1 の後（2026-12-14）

iron-distribution.md §5 J-1.8 の案T1（農具の不足の損に、セルの国の倍率を掛ける）を入れ、同じ地図・同じ14か月を回した。プローブに、市場と国ごとの耕地・畑の手間（`getFarmLaborRequired`）・畑が受ける農具の蓄え（`resolveAgTechStockByCell` の耕地で重みづけた平均）を足した。

14か月目、畑が受ける農具の蓄え（市場の蓄えは 0.846〜0.862）:

| 市場 | 市場の蓄え | 国4（`locked`） | 国12（`locked`） | 国11（`known`） | ほかの国・国0 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 2 | 0.846 | 1 | — | 0.985 | 0.846 |
| 4 | 0.862 | 1 | 1 | 0.986 | 0.862 |
| 5 | 0.854 | — | — | 0.985 | 0.854 |

- `locked` の国の畑は損を受けず、`known` の国の畑は不足の1/10 だけ受ける。
- 市場4 には国に属さないセル（耕地17.8万 ha）があり、時代の始まりの段階（倍率1）で読むので、市場の蓄えのまま損を受ける。そこに住む人の文化は見ていない。
- 鉄の品の需要と市場の蓄えは、§2 とほぼ同じ（市場5 の蓄えが 0.851 → 0.854）。

## 5. 案D3 の物差しの動作確認（2026-12-14）

iron-distribution.md §5 J-1.9 の物差し（sim の項目 `iron` と `npm run iron:metric`）を、同じ地図で確かめた。

- 走らせ方: `FMG_CONFLICT_AUTONOMY=peace npm run sim -- <world-3002.fmg> --months 14 --sample-every-months 1 --samples <out> --sample-detail iron --world-setting fmg-caravan-raids=off`（約34秒）。
- `--metric emptyDays`: 14サンプル、鉄の製錬所の無い市場5、空の割合0.929、足りない市場5。この地図には鉄の製錬所が1つも無く、どの市場も延べ棒がほとんど無い。
- `--metric loss`（年、14サンプルの平均）:

  | 項目 | 値 |
  | --- | ---: |
  | 耕地 | 434万 ha |
  | 畑の手間 | 1億5,934万人日 |
  | 増えた手間 | 230万人日（1.44%） |
  | 平年の収穫 | 130万 t |
  | 減った収穫 | 3,002 t（0.23%） |
  | 増えた手間の値 | 36,486 |
  | 減った収穫の値 | 6,515 |
  | 損の合計 | 43,001 |

- 市場ごとの損は、9,237〜11,297（市場1・2・3・5）と、エルフの国の市場4 の2,303。市場4 の損は国に属さないセルの分で、エルフの国の畑には損が無い（案T1）。
- 空の日の物差しは、延べ棒が無い地図のすべての市場を「足りない」と数えるが、損の物差しでは、14か月の時点の損は畑の手間の1〜2% にとどまる。農具の蓄えが年ごとに下がるので、損はこれから増える。
