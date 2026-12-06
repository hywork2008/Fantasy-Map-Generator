# メッシュなしCEの耕作地を後から足す

状態: 実装済み（2026-12-05）。L1〜L4。

## 1. 目的

耕作地（農地の範囲、`environment.landUse`。畑・牧草地・放牧地・荒れ地の区画と、畑の短冊 `furlongs`）は、町の主要な要素（市壁・道・施設・家）を描いた後の余った土地を飾るものである。FMGのBurg Editorのプレビューには無くてよく、CEの画面でも、利用者が地図をSVGなどで出す前に飾りとして足せればよい（利用者の説明 2026-12-05）。

今は市街化（`generateVectorUrban`）の最後の工程（`urban/land-use`）として一緒に作り、一枚の文書にして返す。そのため利用者は耕作地ができるまで待たされる。

[全都市の計測](../analytics/ce-meshless-fmg-20261205.md)（r10、578都市）での耕作地の時間:

| 区画様式 | 都市 | 耕作地の中央値 | 生成全体の中央値 | 全体に占める割合 |
| --- | --- | --- | --- | --- |
| 街道沿いの村（`burgage-village`） | 397 | 113 ms | 265 ms | 42% |
| 町（`compact-medium`） | 172 | 32 ms | 391 ms | 7% |

耕作地を後回しにすると、村では操作が戻るまでの時間がおよそ半分になる。

## 2. 決めたこと（利用者の判断 2026-12-05）

1. **作る時**: 次の2つを設定で選べる。既定は A。
   - A（`background`）: 町を生成したら操作をすぐ戻し、耕作地をバックグラウンドで作って、できたら表示に足す。
   - B（`on-demand`）: 「耕作地を追加」ボタンを押した時だけ作る。
2. **保存・出力**: A では、耕作地ができるのを待ってから保存・出力する。B では、追加ボタンを押して耕作地がまだできていない時だけ待つ。押していなければ耕作地なしで出す。
3. **Undo**: 耕作地を足すことは Undo の1手にしない。代わりに、耕作地の表示を切り替えるトグルを足す。

## 3. 前提の確認

- 耕作地の後に耕作地を読む工程は無い。市街化の指紋（`vectorUrbanFingerprint`）にも入らない。
- 出来上がった町から耕作地を除き、町の記録の敷地（`doc.urban.domain`）で `raiseVectorLandUse` を呼び直すと、市街化の中で作ったものと同じになる。r10 の都市を8つおきに選んだ73都市で、`environment.landUse` の JSON が一致した。
- 森を「周りに広げる」設定は、骨格の段階で短冊なしの農地の範囲を別に作って使う（`pipeline.ts`）。本書はこれを変えない。
- 生成は既にワーカー（`vectorGenerationWorker.ts`）で動く。結果はページで履歴（`VectorDocumentHistory`）に積まれる。今の項目を置き換える `amendTop` はあるが、後の段（Redo）を捨てて項目の鍵も替えるので、耕作地には使わない（§4.2）。

## 4. 設計

### 4.1 生成器（L1）

- 市街化の実行の任意設定 `VectorUrbanRun.landUse`（既定 `true`）を足す。`false` の時は耕作地の工程を飛ばす。耕作地の無い文書になる（`environment.landUse` が無い）。
- 出来上がった町の耕作地を求める関数 `vectorUrbanLandUse(doc)` を足す（耕作地を除いた文書で `raiseVectorLandUse(doc, doc.urban.domain)`）。市街化の無い文書（骨格だけ）では `undefined`。文書に付けるのは `withVectorLandUse(doc, landUse)` で、文書の `revision` は変えない。耕作地は飾りで、町の入力の版ではないからである。
- 既定が `true` なので、CEの画面の外（ce:perf の測り方を除く `generateVectorUrban` の呼び出し、レシピからの再現、テスト）は今のまま。
- ce:perf（`meshlessCityPerformance.ts`）は、市街化を `landUse: false` で測り、その後で `vectorUrbanLandUse` を測る。工程の名前は今の `urban/land-use` を保ち、前後の計測と比べられるようにする。指紋（`fingerprint`）は耕作地を足した文書で取る。

### 4.2 ページ（L2）

- **設定**: 耕作地の作り方（`landUseMode`: `"background"` | `"on-demand"`、既定 `"background"`）と表示（`visible`、既定 `true`）を、ブラウザーに保存する表示の設定（`landUseViewPreferences.ts`、キー `fmg-city-editor:land-use-view`）にする。森の表示の設定（`forestViewPreferences.ts`）と同じ作りで、町の文書には入れない。
- **生成**: 「Generate city」と市街化（develop）は、ワーカーで `landUse: false` として町を作る（生成の依頼 `VectorGenerationTask.landUse`）。ページは町を履歴に積み、操作を戻す。
- **耕作地の係**（`createVectorLandUseJobs`、`vectorLandUseJobs.ts`）: ページに1つ置く。
  - 今の項目（`history.currentEntryKey`）の文書が、市街化があり（`doc.urban`）耕作地が無い時に、耕作地を作る候補になる。A では自動で始め、B では追加ボタンで始める。
  - 耕作地のワーカー（`vectorLandUseWorker.ts`、`startVectorLandUse`）へ文書を渡して `vectorUrbanLandUse` を走らせる。結果は耕作地（`VectorLandUse`）だけを返す。
  - 返ってきたら、作り始めた項目の文書に耕作地を付けて、履歴の `dress(key, doc)` でその項目だけを置き換える。Undo の段は増えず、項目の鍵と後の段（Redo）も保つ。今の項目なら描き直す（描きかけの道と選択は保つ）。項目が履歴から消えていれば結果を捨てる。一度に作るのは1つで、A で今の項目が替わり、その項目に耕作地が無ければ、作りかけを止めてそちらを作る。
  - 耕作地を待つ約束（`whenLandUseReady()`）を持つ。作っている途中なら、終わるか捨てられるまで待つ。作っていなければすぐ返る。
- **保存・出力**: 文書の保存（JSON）、SVG・PNG・GLB の出力、共有（文書・レシピ）の前に `whenLandUseReady()` を待つ。待っている間は耕作地の欄に「耕作地を作成中…」と出す。A では生成の直後から作っているので、常に待つことになる。B では追加ボタンを押した後だけ待つ。
- **編集**: 町を作り直す編集（`reconcileVectorEdit` → `generateVectorUrban`）も、編集のワーカーから `landUse: false` で作る。耕作地は消える。A では係が作り直し、B では利用者がもう一度追加ボタンを押す。道や水だけを動かす編集の耕作地の切り直し（`refitVectorLandUse`）は今のまま。
- **Undo・Redo**: 耕作地は付けた項目に残る。Undo で耕作地の無い項目に戻った時は、A なら係が作る。
- **追加ボタン**: 「耕作地を追加」。B の時に、今の文書が市街化ありで耕作地なしの時だけ押せる。A の時は隠す。
- **作り方の切り替え**: B から A に替えた時、今の文書に耕作地が無ければ作り始める。A から B に替えた時、作っている途中のものはそのまま終わらせる。

### 4.3 表示のトグル（L3）

- 「耕作地を表示」のトグル（既定オン）。オフの時は、2Dの描画（`vectorRenderData` の耕作地の区画と短冊）と3Dの地面の色分けに耕作地を出さない。
- SVG・PNG・GLB の出力も画面の表示に従う。オフなら耕作地なしで出す。文書の保存（JSON）と共有は、表示によらず耕作地のデータを含める。
- トグルは Undo に入らない（表示の設定）。

### 4.4 FMGのプレビュー（L4）

- Burg Editor のプレビュー（`BurgCityPreview.tsx`）は耕作地を作らない（`landUse: false`）。

## 5. 実装の段階

| 段階 | 作業 | 完了の条件 |
| --- | --- | --- |
| L1 | §4.1 の生成器と ce:perf | 全578都市で、`landUse: false` の後に `raiseVectorUrbanLandUse` を足した文書の指紋が r10 と一致する |
| L2 | §4.2 の設定・係・保存と出力の待ち・追加ボタン | 関連テスト。ブラウザーで、生成の直後に操作でき、少し後に耕作地が出ること、Undo の段が増えないこと、保存が待つこと |
| L3 | §4.3 のトグル | オフで2D・3D・SVG に耕作地が無く、JSON には残る |
| L4 | §4.4 | プレビューに耕作地が無い |

## 6. 確認の結果（2026-12-05）

- L1: r11（全578都市）の指紋が r10 と全て一致した（[記録](../analytics/ce-meshless-fmg-20261205.md)）。
- L2〜L3: 関連テスト（`vectorLandUseJobs.test.ts` ほかCEのメッシュなしの画面のテスト）が通った。ブラウザーで、合成の町を「Generate city」で作ると、町は 1.7 s で出て、耕作地は 0.5 s 後に足された。Undo の1回で町の前に戻った（耕作地は段にならない）。表示をオフにすると2Dと SVG の出力から耕作地が消え、保存した JSON には残った。B に替えると新しい町に耕作地は無く、追加ボタンの直後に保存すると、耕作地ができるのを待って耕作地入りで保存された。
- L4: プレビューの生成の依頼が `landUse: false` になることをテストで確かめた（`BurgCityPreview.test.tsx`）。

## 7. 決めていないこと

- 町を作り直さない編集（家1軒を消すなど）の後の耕作地は、今と同じく残す。町の形が少し変わっても作り直さない。
- 骨格だけの生成（「Generate」の骨格の表示）は、今のまま骨格の段階の耕作地を描く。
