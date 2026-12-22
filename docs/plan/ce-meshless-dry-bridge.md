# CE meshless 堀・谷に架ける橋（陸橋）

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-22 |
| 状態 | 判断 1〜4 は確定（§7、2026-12-22）。着手は [ce-meshless-natural-fort-terrain.md](ce-meshless-natural-fort-terrain.md) の段階 N4（地形・城・道の後）。コードは変えていない |
| 対象 | メッシュなし（meshless）だけ |
| 親 | [ce-meshless-natural-fort-terrain.md](ce-meshless-natural-fort-terrain.md) §7、[ce-meshless-real-castle-references.md](ce-meshless-real-castle-references.md)（§11 のセゴビアの橋） |
| 関連 | [bridge-skew-policy.md](bridge-skew-policy.md)（河川の橋の角度）、[ce-meshless-fort-approach-consistency.md](ce-meshless-fort-approach-consistency.md)（生成した砦の城門の前の橋） |

---

## 0. 結論

- 水の無い堀や谷に架ける橋を**陸橋**と呼び、今の橋の型（`VectorBridge`、`connections.bridges`）を広げて表す。河川の道（`riverAnchor`）を省略できるようにし、省略した橋を陸橋とする。
- 陸橋も、道（`roadPathId`）を必ず持つ。道は橋面の高さで渡る。
- 保存データの版（`version: 8`）は上げない。今までの保存データはそのまま開ける。
- 3D は、河川の橋と同じ部品（`createTownBridgesAt` → `createModularBridge`）で描く。新しいモデルは作らない。
- 地形は変えない。橋脚の足元は、橋の下の一番低い地面から決める。
- 陸橋で河川を渡ることは、検証で禁じる。河川の橋の角度の規約（`AGENTS.md`「河川と橋の角度」）の抜け道にしないため。

## 1. 今の形と足りない所

| 橋の表し方 | 使う所 | 堀・谷の橋に使えない理由 |
| :--- | :--- | :--- |
| `VectorBridge` | 河川と、町の水堀（`auto-moat-bridge`） | `riverAnchor` が必ず要る。`bridgeGeometry` は、岸をちょうど1組渡ることまで確かめる |
| 城の部品の橋（`FortGateWorks.bridges` → `KitBridge`） | 生成した砦の城門の前 | 描く時に作り、保存しない。参照の城は城の計画を持たない |
| 押し出しの配置（`display.provenance: "massing"`） | 参照の城 | 地面から立つ箱なので、下が埋まる |

## 2. 保存データの形

`VectorBridge` を次のように広げる。

```ts
export interface VectorBridge {
  id: string;
  roadPathId: string;
  /** Absent on a dry bridge: it spans a ditch or a valley, not a river. */
  riverAnchor?: CurveAnchor;
  from: CurveAnchor;
  to: CurveAnchor;
  /** A dry bridge's walking surface at each end, in the relief's metres; a river bridge takes its level from its banks. */
  deckMeters?: [number, number];
  structure: "stone" | "timber";
  dryLandingMeters: number;
  editPolicy: VectorPath["editPolicy"];
}
```

- `riverAnchor` と `deckMeters` は、どちらか片方だけを必ず持つ。
- 橋面の高さは保存する。片方の端が建物の途中の階のことがあるため（セゴビアでは城の側）。
- 橋脚の高さは保存しない。地形を直した時に、足元が付いて来るようにするため。
- 陸橋を含む保存データは、この変更より前のアプリの検証では断られ、開けない。陸橋の無い保存データには影響しない。

### 2.1 `riverAnchor` を読む所の扱い

テストを除く22のファイルが `riverAnchor` を読む。型を省略できるようにすると、扱いの無い所は型の検査で見つかる。扱いは3種類に分かれる。

| 種類 | 例 | 陸橋の扱い |
| :--- | :--- | :--- |
| 形を求める | `bridgeGeometry`・`structureMassing.ts`・`terrain.ts` | 岸の代わりに `deckMeters` と谷底を使う |
| 河川に付いた橋を探す・消す | `ledger.ts`・`features.ts`・`paths.ts`・`mapCrop.ts`・`generationFingerprint.ts` | 河川の条件に当てはまらないものとして残す。道が消えた時は一緒に消す |
| 河川の橋だけを数える | `ceImportVerify.ts`（橋の無い河川の交差） | 数えない |

## 3. 検証

`bridgeGeometry` に陸橋の道筋を足す。

| 確かめること | 値 |
| :--- | :--- |
| 長さ | 2 m 以上、時代の上限（`resolveBridgeCrossingLimit`）以下 |
| 幅 | 道の幅。1〜40 m（部品の範囲） |
| 橋の上で道が曲がらない | 河川の橋と同じ（`bridge-bent`） |
| 橋面の勾配 | 10% 以下 |
| 河川 | 橋の床が、河川（`role: "river"`）の水面と、`riverPathId` を持つ水域に重ならない |
| 高さ | 橋面が、橋の下の一番低い地面より 2 m 以上高い（部品の下限） |

- 高さは起伏に依るので、地形を直した後に満たさなくなることがある。文書は断らず、警告を出して橋を描かない。
- 河川でない水域（湖、ボディアム城のような水堀）を渡ることは許す（判断 3）。

## 4. 描画と道

- **3D**: `createTownBridgesAt` に、水面の代わりに谷底の高さを渡す。この関数は橋脚の足元を「水面 − 深さ」で決めるので、水面に「一番低い地面 + 2 m」、深さに 2 m を渡すと、足元が一番低い地面になる。橋面は「岸の高さ + 0.95 m」で決まるので、岸に「橋面 − 0.95 m」を渡す。
- **試した結果**（2026-12-22、コードを変えずに計算だけ）: セゴビアの橋（長さ 22.8 m・幅 4 m）で、石は2径間、木は4径間になった。足元 959.5 m、手すりの頂 978.0 m（橋面 977 m + 0.95 m）、描画の命令は2〜3個。
- **2D・書き出し**: 今の橋の面（`kind: "bridge"`）と同じ道筋で出る。
- **道の高さ**: 道の高さの列（親の設計書 §6.3）の中で、橋の区間は橋面の高さにする。橋の区間には、道の土工を掛けない。

## 5. 範囲

- 生成した砦の堀切の橋は、今の城の部品から陸橋へ替える。
- CE の画面で橋を置く・直す操作は、後で決める（判断 2）。
- 参照の城で使えそうな所: ガイヤール城（堀を挟んで向き合う門）、ボディアム城（水堀の木橋）、ボイニツェ城（空堀）。

## 6. 終わりの条件

- セゴビアの橋の下にアーチの口が見え、道が橋面の高さで渡る。
- 生成した砦の堀切の橋が陸橋になり、2D と 3D で同じ所に出る。
- ほかの参照の城の保存データが変わらない。
- テストは2つに絞る。正しい陸橋が通り、河川を渡る陸橋が断られること。橋脚の足元が一番低い地面、橋面と道が保存した高さになること。

## 7. 利用者の判断（2026-12-22 確定）

| # | 判断 | 決めた案 | 採らなかった案 |
| :--- | :--- | :--- | :--- |
| 1 | 保存の形 | **B**: `VectorBridge` の `riverAnchor` を省略できるようにする | A: 新しい項目 `environment.dryBridges` を足す |
| 2 | 最初に作る範囲 | **A**: 型・検証・表示まで。セゴビアの橋で確かめる | B: 画面の操作まで続けて作る |
| 3 | 河川でない水域 | **A**: 渡ってよい。河川だけ禁じる | B: 水域はすべて禁じる |
| 4 | 陸橋の上の道 | **B**: 道の高さも合わせる。地形・城・道の作り直しの後に行う | A: 最初は扱わない |
