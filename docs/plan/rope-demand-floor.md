# 綱の作る下限

日付: 2026-12-06

関連:

- [craft-demand-calibration.md](craft-demand-calibration.md)（§5 の Ropes の行、綱職人の人数）
- [forest-tar-kilns.md](forest-tar-kilns.md)（窯の Tar の下限は、綱の下限から来る）
- [town-demand-coverage.md](town-demand-coverage.md)（町の区分購入から綱を外した）
- 計測: [forest-tar-kilns-20261206.md](../analytics/forest-tar-kilns-20261206.md)（問題）、[rope-demand-floor-20261206.md](../analytics/rope-demand-floor-20261206.md)（案Aの R2）

状態: 案Aを実装し、R1・R2 を終えた（2026-12-06）。§6 は決定済み。

## 1. 問題

町は、綱（`Ropes`）を「1人年0.002巻」の下限（`annualLotsPerPerson`）まで作る。ところが、その綱を家計は買わない（`residualWeight` 0）。綱の使い道は造船・川船・市場の間の出荷だけで、どれも注文で動く。そのため、下限で作った綱は売れずに市場に残る。

e2bebd4a7（森のタール窯と筏の見直しの後）の4枚の地図、36か月の計測:

| 地図 | 綱 1年目 作る量 / 使う量 | 綱 3年目の使う量 | 綱 36か月目の在庫 | Tar 1年目 作る量 / 使う量 |
| --- | --- | ---: | ---: | --- |
| 2101 | 454 / 18 | 23 | 466 | 311 / 183 |
| 2102 | 941 / 163 | 144 | 957 | 584 / 368 |
| 2103 | 492 / 46 | 41 | 479 | 299 / 178 |
| 2104 | 608 / 212 | 126 | 580 | 396 / 256 |

- 町は1年目に、下限の在庫3か月分（`CALIBRATED_RESERVE_MONTHS`、`calibratedReserveFactor`）まで綱を作る。窯はその材料の Tar を焼く。
- 2年目からは在庫が3か月分を超えているので、町は綱をほとんど作らない。綱の在庫は、3年目に使う量の4〜20年分になる。
- 窯の Tar の下限（Tar の行の `annualLotsPerPerson` = 0.002 × 0.6）も、この綱の下限から来ている。1年目に窯が焼いた Tar の多くは、売れない綱の材料になった。

綱にタールを足す前（[town-demand-coverage-20261206.md](../analytics/town-demand-coverage-20261206.md) の after-*、b02a40003 に町の区分購入の変更）でも、36か月目の綱の在庫は 541〜1,119 巻あった。前からある問題である。

計測の出力（Git の管理外）: `docs/analytics/raw/forest-tar-kilns-20261206/kilns-{2101..2104}.json`。条件は [town-demand-coverage.md](town-demand-coverage.md) §5 と同じで、`forestTarKilns` は既定の `"on"`。

## 2. 今の決まり

### 2.1 綱の校正の行（`craftDemandCalibration.ts`）

| 項目 | 値 |
| --- | --- |
| `provenances` | `householdPerCapita`、`strategicOrder` |
| `annualLotsPerPerson` | 0.002（1巻450 kg で、1人年0.9 kg） |
| `fixtureLotsPerMonth` | 1.5（基準の町 9,000人 × 0.002 ÷ 12） |
| `residualWeight` | 0（町の区分購入では買わない） |
| `householdPurchase` | 無し（家計の下限の購入も無い） |
| 業種の割合 | 内陸 0.3・港 0.5（木工の中で綱に回す手間） |

[craft-demand-calibration.md](craft-demand-calibration.md) §5 は、綱職人の人数（`ropemaking` の枠、町の人1,000人に0.5〜2人、港は2倍）から、1ロットの労働量と下限を決めた。「造船が無い時、綱と帆は内陸の家計の分（`householdPerCapita`）だけ」としている。下限は、職人に仕事を与える値でもある。

その後、[town-demand-coverage.md](town-demand-coverage.md) で町の区分購入を校正の被覆にそろえ、綱は区分から外れた（目録の `utilities: 1` → 0）。家計の分として作る綱を、家計が買う道は無い。

### 2.2 帆の行（比べる相手）

帆（`Sails`）の行は `strategicOrder` だけを持ち、`annualLotsPerPerson` を持たない。下限は `fixtureLotsPerMonth` 0.05（基準の町9,000人で月0.05ロット）を、町の人数に比例させたものである。造船の注文が正本で、下限は帆職人が技を失わない程度の小さな値である。

### 2.3 綱の使い道

| 使い道 | 量 | 動き方 |
| --- | --- | --- |
| 造船 | 建造10点あたり2巻（`MATERIALS_PER_TEN_BUILD_POINTS`）。ガレオン船1隻で12巻 | 造船の発注（`strategicOrder`） |
| 川船（筏） | 1隻0.2巻、その0.8を川下で回収（`RIVER_BARGE_ROPE_COILS`、`RIVER_BARGE_ROPE_RECOVERY_SHARE`） | 市場に在庫がある時だけ使う任意の材料 |
| 蒸気船 | 1隻2巻（`Steamship` のレシピ） | 造船 |
| 市場の間の出荷 | — | 値段の差 |
| 家計 | なし | — |

## 3. 案

### 案A: 帆と同じにする（推奨）

- 綱の行の `provenances` を `strategicOrder` だけにし、`annualLotsPerPerson` を外す。
- 下限は、帆と同じく基準の町で月0.05ロットの `fixtureLotsPerMonth` にする（今の1.5の1/30）。綱職人が技を失わない程度で、造船の無い内陸の町でも綱が途切れない。
- Tar の行の下限も、綱の下限のタールにそろえる（`fixtureLotsPerMonth` 0.05 × 0.6 = 0.03、`annualLotsPerPerson` を外す）。窯の下限（[forest-tar-kilns.md](forest-tar-kilns.md) §3.2）はこれを読む。
- 造船・蒸気船・川船（在庫がある時）・出荷は、今と同じく注文と値段で動く。

### 案B: 家計が使う綱を作る

- 史料の上では、陸の暮らしにも綱が要った（井戸の綱、荷車の荷を縛る綱、干し草、家畜の綱、鐘の綱、建築の滑車）。家計が下限の分を買う（`householdPurchase`）ようにすれば、作った綱が使われる。
- ただし、今の綱はタールを染み込ませた船の索具である（`ROPE_TAR_PER_COIL`）。陸の綱はタールを塗らないのが普通で、家計が今の綱を買うと、要らないタールまで使うことになる。案Bには、タールを塗らない綱（別の品か、葦の綱のレシピからタールを外す）が要る。
- 1人あたりの量の史料が無い。今の0.9 kgも、職人の人数から逆に出した値である。

### 案C: 在庫の目標の月数だけを下げる

- 綱だけ `CALIBRATED_RESERVE_MONTHS` を短くする。在庫の積み上がりは減るが、売れない綱を作ることは変わらない。採らない。

## 4. 案Aの影響

1. **綱職人の手間**: 下限が1/30になり、内陸の町の綱職人の手間は、注文の無い月はほぼ空く。空いた手間は、ほかの品の利益の順位や、商人の注文（`merchantOrderLots`、空いた手間 `spareLabor` から決まる）に回る。
2. **窯**: Tar の下限も1/30になる。窯の在庫の目標は、引き出し（綱の材料・造船・出荷）と造船の発注の残りでほぼ決まる。
3. **川船の綱**: 綱の在庫が減るので、在庫の無い市場では筏を藤蔓で縛る（綱を使わない）ことが増える。筏の造る数は変わらない。
4. **造船所の始めの在庫**（`shipbuildingInitialStock.ts`）: 生成の時に造船所の市場へ綱を置く。下限とは別で、変わらない。
5. **保存した地図**: 校正の行はコードの定数で、地図に保存されない。読み込んだ地図の綱の在庫（数百巻）はそのまま残り、使われるまで町は綱をほとんど作らない。
6. **造船の無い地図**（Shipbuilding の拡張が無い）: 綱の使い道は川船と出荷だけになり、綱はほぼ下限の分だけ作られる。

## 5. 進め方

| Phase | 内容 | 確かめること |
| --- | --- | --- |
| R1 | 綱と Tar の校正の行（案A）、関わる単体テスト（`craftDemandCalibration.test.ts`、`forestTarKilns.test.ts`、`production-generator.test.ts`） | 関わるテスト |
| R2 | golden の12か月と造船所の監査（730日）、world-2101〜2104 の36か月（e2bebd4a7 の kilns-* と比べる） | 綱・Tar の1年目の作る量と在庫、造船所の材料の待ち、川船が綱を使った割合、綱職人の空いた手間、校正の行（rows.py） |

R1・R2 は済んだ。R2 では world-2102 が倍近い時間がかかるので外し、代わりに world-2106（陸のセル3,343、町683）を作って基準と比べた。結果は [rope-demand-floor-20261206.md](../analytics/rope-demand-floor-20261206.md):

- 36か月目の綱の在庫は 466〜632 巻から 81〜138 巻（3年目に使う量の0.8〜4年分）になった。
- 1年目に窯が焼く Tar は基準の1/4〜1/20になった。
- 造船の使う量と、造船所の材料の待ち（0日）は変わらない。golden の造船所の在庫は注文の分だけになった。
- 綱の無い市場で筏を藤蔓で縛ることが増えた（2106 で筏の綱が半分）。
- 綱職人の空いた手間は数えていない。

## 6. 決めたこと（2026-12-06）

1. **案**: 案A。
2. **下限の量**: 帆と同じ月0.05ロット（基準の町）のままにする。造船所の在庫は注文の分だけになったが、材料の待ちは出ていない。
3. **案Bを後で足すか**: 保留。陸の綱の1人あたりの量の史料が見つかった時に、タールを塗らない綱と一緒に考える。
