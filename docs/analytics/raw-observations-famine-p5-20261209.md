# 凶作のある一揆と離反の計測の所在とハッシュ（2026-12-09）

[famine-relief-and-discontent.md](../plan/famine-relief-and-discontent.md) §18 の計測。全量の JSONL は Git 管理外の `docs/analytics/raw/` に置く（8本で5.7 MB）。

- 地図: world-2101・2103・2104（`docs/analytics/raw/normal-weather-20261128/maps`）、world-2113（`docs/analytics/raw/unpaid-payments-20261208/maps`）。
- コード: c957bd32d と、まだコミットしていない war-status-review.md の W1〜W3 の変更。2113 の2本は、`--then` の直し（`optional` の失敗で止めない）と新しいデバッグ命令の後に流し直した。新しい命令は使っていない。
- 場面: [famine-by-form.json](inputs/scenarios/famine-by-form.json)（形態ごとに町が3つ以上ある最も大きい国を `severe`・不足0.4に固定）、23か月目の後に [famine-by-form-end.json](inputs/scenarios/famine-by-form-end.json)（固定を外す）。
- 設定: `fmg-burg-uprisings=on`、`fmg-burg-defection=on`、`fmg-caravan-raids=off`。地図の設定 `conflictAutonomy` は `playerDirected`（新しい地図での既定値）と `autonomous`。

| ファイル（docs/analytics/raw/） | バイト数 | SHA-256 |
| --- | ---: | --- |
| famine-p5-20261209/famine-autonomous/r-2101.jsonl | 852074 | `e10e8cf96ad26f029d063072c97ac0652a35c3d1c3671cdd1f71511181b35328` |
| famine-p5-20261209/famine-autonomous/r-2103.jsonl | 657648 | `4cec026a1e13c50124906096fe6c92bee653734d8fbce7717454509546bc86ec` |
| famine-p5-20261209/famine-autonomous/r-2104.jsonl | 779936 | `7b360d5d50d4ea88dd5dcd4694fa1eb2408ffb14804eb9928eba9d8b3320fe38` |
| famine-p5-20261209/famine-autonomous/r-2113.jsonl | 609703 | `300394f532c11a50ed69205b3d9c4ae55b914a5a47bc620dd14132811219edcb` |
| famine-p5-20261209/famine-playerDirected/r-2101.jsonl | 846271 | `58500491b69062d2c3a806ca3a42612792f6e87af3b7426736ff85e3f0cc7527` |
| famine-p5-20261209/famine-playerDirected/r-2103.jsonl | 654244 | `7476ba12639b59295866068dd8b2071cc29fc01fec7a4c08d2b634a02c03c6bf` |
| famine-p5-20261209/famine-playerDirected/r-2104.jsonl | 775445 | `a7977cc8597a52509eb4e1da297c23735de137d0696d2ad8bb364cd13937fb4c` |
| famine-p5-20261209/famine-playerDirected/r-2113.jsonl | 631834 | `6f7332f66fc9593b56bbaa31246ae80ada956eb4973ea347c2214fea76f02fa7` |

## 決めること18〜20を入れた後（[famine-relief-and-discontent.md](../plan/famine-relief-and-discontent.md) §20）

- コード: 87cad79e0 と、まだコミットしていない決めること18・19の変更（一揆の既定オン、離反の不満の線）とデバッグ命令。場面と設定は上と同じ。8本で6.0 MB。
- 2113 の2本は、上の流し直しと同じバイト列になった（共和制と連合の国が無く、離反が起きないため）。

| ファイル（docs/analytics/raw/） | バイト数 | SHA-256 |
| --- | ---: | --- |
| famine-p5-20261209/famine-after-autonomous/r-2101.jsonl | 878282 | `c44750760f6470fd131a1ae0c415f8b51b69514d68996806f0a22b218db8df49` |
| famine-p5-20261209/famine-after-autonomous/r-2103.jsonl | 677808 | `8638e103d93502dca416d2f3342080880b9e8f7aae5331f1b22d078e5e9b7b36` |
| famine-p5-20261209/famine-after-autonomous/r-2104.jsonl | 804128 | `8c3523138e3db6a9e3f8ddf978033ec3b78c1282cf8d571818ad0468ae7fa932` |
| famine-p5-20261209/famine-after-autonomous/r-2113.jsonl | 609703 | `300394f532c11a50ed69205b3d9c4ae55b914a5a47bc620dd14132811219edcb` |
| famine-p5-20261209/famine-after-playerDirected/r-2101.jsonl | 872479 | `f342b2df3acd9781aaf590a4523cdbb4eecf204a4566cb1a5d82f14668174e2d` |
| famine-p5-20261209/famine-after-playerDirected/r-2103.jsonl | 674404 | `7dc334589fe03618460bc6cdc6c71f3c34ec8407539521c19cc7f49b3d0439ac` |
| famine-p5-20261209/famine-after-playerDirected/r-2104.jsonl | 799637 | `b09d7f9f9180a1655da918f80756ba6b5c1949f151383ad4f89fea5934a02461` |
| famine-p5-20261209/famine-after-playerDirected/r-2113.jsonl | 631834 | `6f7332f66fc9593b56bbaa31246ae80ada956eb4973ea347c2214fea76f02fa7` |

## 決めること21を入れた後（[famine-relief-and-discontent.md](../plan/famine-relief-and-discontent.md) §22）

- コード: 87cad79e0 と、まだコミットしていない決めること18・19・21の変更とデバッグ命令。場面と設定は上と同じ。8本で6.0 MB。
- 2101 以外の6本は、上の「決めること18〜20を入れた後」と同じバイト列になった。

| ファイル（docs/analytics/raw/） | バイト数 | SHA-256 |
| --- | ---: | --- |
| famine-p5-20261209/famine-d21-autonomous/r-2101.jsonl | 878129 | `21fa077ea8cd89b41f871a9e4590ac1d750916404cb3e1831aba259bd1c3b8ce` |
| famine-p5-20261209/famine-d21-autonomous/r-2103.jsonl | 677808 | `8638e103d93502dca416d2f3342080880b9e8f7aae5331f1b22d078e5e9b7b36` |
| famine-p5-20261209/famine-d21-autonomous/r-2104.jsonl | 804128 | `8c3523138e3db6a9e3f8ddf978033ec3b78c1282cf8d571818ad0468ae7fa932` |
| famine-p5-20261209/famine-d21-autonomous/r-2113.jsonl | 609703 | `300394f532c11a50ed69205b3d9c4ae55b914a5a47bc620dd14132811219edcb` |
| famine-p5-20261209/famine-d21-playerDirected/r-2101.jsonl | 872653 | `3f1619f3cf6d6c2e6fe0b0f671b89ffdcee91afe488a047777529569fe3f52ab` |
| famine-p5-20261209/famine-d21-playerDirected/r-2103.jsonl | 674404 | `7dc334589fe03618460bc6cdc6c71f3c34ec8407539521c19cc7f49b3d0439ac` |
| famine-p5-20261209/famine-d21-playerDirected/r-2104.jsonl | 799637 | `b09d7f9f9180a1655da918f80756ba6b5c1949f151383ad4f89fea5934a02461` |
| famine-p5-20261209/famine-d21-playerDirected/r-2113.jsonl | 631834 | `6f7332f66fc9593b56bbaa31246ae80ada956eb4973ea347c2214fea76f02fa7` |

## 決めること22を入れた後（[famine-relief-and-discontent.md](../plan/famine-relief-and-discontent.md) §24）

- コード: 87cad79e0 と、まだコミットしていない決めること18・19・21・22の変更とデバッグ命令。場面と設定は上と同じ。8本で6.0 MB。
- 2103 の2本、2113 の2本、`playerDirected` の 2104 は、上の「決めること21を入れた後」と同じバイト列になった。

| ファイル（docs/analytics/raw/） | バイト数 | SHA-256 |
| --- | ---: | --- |
| famine-p5-20261209/famine-d22-autonomous/r-2101.jsonl | 878719 | `9f2d6a0273c07c98fff0aaa991996830f24ca19dcd1673922daddebb2e14dcc0` |
| famine-p5-20261209/famine-d22-autonomous/r-2103.jsonl | 677808 | `8638e103d93502dca416d2f3342080880b9e8f7aae5331f1b22d078e5e9b7b36` |
| famine-p5-20261209/famine-d22-autonomous/r-2104.jsonl | 803317 | `5a52e9d082b1bda6fbf9ddabbd5405c6a249fcb72822f57594544eb39664f3e6` |
| famine-p5-20261209/famine-d22-autonomous/r-2113.jsonl | 609703 | `300394f532c11a50ed69205b3d9c4ae55b914a5a47bc620dd14132811219edcb` |
| famine-p5-20261209/famine-d22-playerDirected/r-2101.jsonl | 872638 | `0ec58962637a0cdb71837898f50f6affb8bf8d709ff0b8381a470a8d8feabbb3` |
| famine-p5-20261209/famine-d22-playerDirected/r-2103.jsonl | 674404 | `7dc334589fe03618460bc6cdc6c71f3c34ec8407539521c19cc7f49b3d0439ac` |
| famine-p5-20261209/famine-d22-playerDirected/r-2104.jsonl | 799637 | `b09d7f9f9180a1655da918f80756ba6b5c1949f151383ad4f89fea5934a02461` |
| famine-p5-20261209/famine-d22-playerDirected/r-2113.jsonl | 631834 | `6f7332f66fc9593b56bbaa31246ae80ada956eb4973ea347c2214fea76f02fa7` |

再実行（地図ごと、`<mode>` は `playerDirected` か `autonomous`、`<dir>` は `famine-<mode>`・`famine-after-<mode>`・`famine-d21-<mode>`・`famine-d22-<mode>`）:

```sh
NODE_OPTIONS=--max-old-space-size=1536 npx tsx scripts/auditFamineRelief.mts docs/analytics/raw/normal-weather-20261128/maps/world-2101.fmg docs/analytics/raw/famine-p5-20261209/<dir>/r-2101.jsonl 48 --commands docs/analytics/inputs/scenarios/famine-by-form.json --then 23 docs/analytics/inputs/scenarios/famine-by-form-end.json --setting fmg-burg-uprisings=on --setting fmg-burg-defection=on --option conflictAutonomy=<mode>
```

8本を同時に流し、1本約35〜45分だった。
