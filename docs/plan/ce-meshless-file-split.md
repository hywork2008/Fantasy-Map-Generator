# メッシュなしCEの大きなファイルの分割案

状態: 第1段は完了（2027-01-01）。第2〜4段は高速化の後。動作は変えない。基準の計測は [ce-meshless-performance-baseline-20270101.md](../analytics/ce-meshless-performance-baseline-20270101.md)。

## 調べて分かったこと

- 700行を超えるファイルは28。中身は、1つの関数が数百行あるものと、役割の違う関数が集まったものに分かれる。前者は関数を段階に切る必要があり、手間がかかる。
- **生成で時間のかかる処理の多くは、既に小さいファイルに分かれている**（`facilityLotSteps`、`tanneryRowSteps`、`riverBridges.ts`、`townWallOutlines.ts`）。高速化は、下の分割の全部を待たずに始められる。

## 分ける順番

### 第1段: 生成の本流

| ファイル | 行数 | 今の形 | 分け方 |
| --- | ---: | --- | --- |
| `generation/pipeline.ts` | 784 | `skeleton` 1つで625行。12月に28回変更 | `urbanSteps` と同じ形の `skeletonSteps/` を作り、入力の準備、市壁と城の場所、道の探索と作成、中心の広場と教会、市外の施設、記録に分ける |
| `generation/editorInput.ts` | 809 | `vectorInputFromEditor` 1つで698行。12月に29回変更 | 土地の広さの見積もり、地図の範囲、海岸と川のある敷地、平らな敷地に分ける |
| `generation/civic.ts` | 1,023 | 役割の違う関数の集まり | 配置の計画、広場と教会、広場の周りの小路、墓地に分ける |
| `generation/input.ts` | 1,012 | 同上 | FMG の道と川の取り込み、FMG の町の入力、合成した敷地の入力に分ける |

結果（2027-01-01）: 入口のファイルは名前と公開する関数を保ち、中身を役割ごとのフォルダーへ移した。

| 入口 | 行数の前後 | 移した先 |
| --- | --- | --- |
| `pipeline.ts` | 784 → 151 | `skeletonSteps/`（入力の準備、市壁と橋、城、道、中心、市外の施設、記録） |
| `editorInput.ts` | 809 → 45 | `editorSite/`（設定の解決、必要な土地、地図の範囲、敷地の調整、入力の作成、平らな敷地） |
| `civic.ts` | 1,023 → 250 | `civicSteps/`（配置の計画、場所探し、小路、墓地） |
| `input.ts` | 1,012 → 37 | `siteInput/`（線の補助、FMG の水・道・橋、合成した敷地） |

基準の18の町に加え、FMG の町・海岸・砦・修道院などの146条件の入力を分割前のコードと比べ、うち59条件は町の生成まで行い、すべて一致した。

### 第2段: 画面のパネル

| ファイル | 行数 | 分け方 |
| --- | ---: | --- |
| `VectorGenerationPanel.ts` | 1,048 | 入力欄、生成の実行、結果と時間の表示 |
| `VectorEditorPage.ts` | 912 | 窓の配置、耕作地の欄、旧形式の取り込み、パネルの接続 |
| `VectorTerrainSculptPanel.ts` | 903 | 筆の入力欄、地図の操作、水の編集 |
| `VectorWorkbench.ts` | 772 | 道具の欄、選んだ線の編集欄、地図の操作 |

### 第3段: 砦と地形

`fortFacilities.ts`（1,406行。施設の一覧、郭の中の道、配置）、`fortApproach.ts`（1,215行。基準値、検査、計画、可否の判定）、`heightmapHydrology.ts`（1,669行。等高線、湖、川）、`heightmapEngine.ts`（1,405行。地形の操作、浸食）、`castleAssembly.ts`・`castleOutposts.ts`・`terrainHydrology.ts`。

### 第4段: 3Dの描画

`view3d.ts`（`mountVector3d` 624行）と `reliefStreets.ts`（`vectorStreetSurface` 662行）。3Dの反映の約1秒を縮める作業と重なるので、その前に行う。

### 分けないもの

`naturalFortGround.ts` の `COUNTRIES`（540行）のようなデータの表は、長くても役割が1つなので残す。`terrainArchetypes.ts` も、地形の型ごとの定義が並ぶだけなので後回しにする。

## 確かめ方

1つのファイルを分けるごとに、次を行う。

1. `npm run ce:meshless-perf -- --compare docs/analytics/ce-meshless-stage-baseline-20270101.json` で、18の町の生成結果が基準と同じことを確かめる。
2. 関連するテスト、型検査、lint を通す。`input.ts` は FMG の町を通るが、1の町に FMG の町は無いので、`fmgRiverSites.test.ts` などのテストで補う。
3. 元のファイル名を `src`・`scripts`・`docs` で検索し、場所を指すコメントと文書を直す。

分割と高速化は別のコミットにする。

## 決めたこと

第1段だけ先に行い、高速化へ移る（HY、2026-12-31）。
