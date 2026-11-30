# 国庫の蓄えを収入の年数で決める (State Reserve Scale) 設計

2026-11-17 設計。[per-capita-income-scale.md](per-capita-income-scale.md) §5.3 の開始時の配分のうち、国庫の分。根拠は [income-scale-20261117.md](../analytics/income-scale-20261117.md)。

## 状態

- 実装済み（2026-11-17）。計測は [state-reserve-20261117.md](../analytics/state-reserve-20261117.md)。国庫は81万 → 29万（収入の約1.1年分の見込み）、差は家計と市場へ移り、GDP はほぼ同じ。新しく作った地図では1年目の支出の山が無く、国庫は収入の約1.0年分（毎月余りの25%しか使わない遅れによる）。`src/simulation/__golden__/node.json` を更新、browser.json は未更新。
- 2026-11-21: 備えの収入を直近12か月の平均にし、開始時の国庫の2.5を1.4にした（[state-reserve-annual-income.md](state-reserve-annual-income.md)）。

## 1. 問題

- 国が余りを使い始める額は、「年の収入 × 2年」と「人口 × `stateTreasuryPerPopulation`（8）」の大きい方。地図2103では人口の項が効き、国庫は年の収入の約3.2年分に張り付いた。
- 開始時の国庫（人口 × 8）はこの額より約30万多く、1年目にその差を使うのが公共の支出の山（63万、2年目以降28万）になった。

## 2. 変更

- 設定 `stateReserveFloor`: `incomeOnly`（新、既定）/ `perHead`（今までの決まり）。
- 設定 `stateReserveYears`: 既定0.75年（仮値）、0.25〜3年。`incomeOnly` で、使い始める額 = 年の収入 × この年数。
- `incomeOnly` で新しく作る地図は、開始時の国庫を人口 × 2.5 × 年数（8 ÷ 3.2年）にし、8との差を家計の開始時の額へ移す。国が持つお金の合計と、物価の基準（`getMoneySupplyDemand`）は変わらない。
- 保存済みの地図は開始時の国庫を持っているので、1年目に新しい額まで使い下げる。

## 3. 未確定事項

- 年数0.75の根拠。中世の王の国庫が年の収入より小さく、前借りで賄ったという理解は史料で確かめていない。
- 2.5（1年分の1人あたりの国庫）は地図2103の1枚から出した値。
