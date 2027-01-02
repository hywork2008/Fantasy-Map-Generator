# 経済の校正と検証の手順

経済の数値や計算式を変えた時に、観測用の出力を作り、複数の地図で決まった月数だけ時間を進めて（Advance Time）、変える前と比べる手順をまとめる。2026-12-19〜20 の家畜の塩・野生の獲物の校正（[livestock-salt-shortage.md](../plan/livestock-salt-shortage.md) §8・§10、[wild-salt-limit-20261220.md](../analytics/wild-salt-limit-20261220.md)）で行った手順を元にしている。

## 1. 全体の流れ

1. 決まっていることを確かめる（§2）。
2. 変える前の状態を量る。足りなければ観測だけの段（例: S0）を先に行う（§6）。
3. 数値や計算式を変え、テスト・golden・lint を通す（§3）。
4. 地図を作る時の状態が変わるなら、計測の地図を作り直す（§4）。
5. 観測のスクリプトを書く（§5）。
6. 前（変える前のコード）と後（変えたコード）を、同じ地図の組・同じ月数で走らせる（§6）。
7. 集計のスクリプトで、前と後を同じ数え方で比べる（§7）。
8. 記録を書き、設計書に進み具合と決めること（案）を書く（§8）。

一度に変えるのは1つの決めごとにする。結果を見てユーザーが決め、次の変更に進む。

## 2. 始める前に

- [settled-questions.md](../plan/settled-questions.md) と、前の記録（`docs/analytics/` の同じ話題の md）を検索し、決まったことの範囲を確かめる。
- 設計書（`docs/plan/`）の「ユーザーの決定」と「決めること（案）」を読み、今回の変更がどの決定に当たるかを確かめる。
- `npm run economy:impact -- <品か設定>` で影響先と過去の記録を引き、一緒に見る品を決めて記録に書く（[economy-causal-map.md](economy-causal-map.md) §1）。
- 用語は [glossary.md](../glossary.md) に従う。識別子は初出で併記する。

## 3. 変える

- **値の置き場所:** 調整する値は、Simulation settings（`src/simulation/marketSettings.ts` の `MarketSettings`、既定値と範囲）に置く。決まった値（史料の値など）は、コードの定数として置く。
- **コメント:** 値・式には根拠（史料や設計書の節）をコメントで書く。
- **前の決まり:** 誤りと分かった前の決まりは、選べる形で残さない。
- **テスト:** 変えた振る舞いを確かめるテストを足すか直す。

関係するテストだけを走らせる:

```sh
npx vitest run src/extensions/economy/generators/<変えたファイル>.test.ts
```

golden（シミュレーションの基準の出力）を更新し、コミットで理由を書く:

```sh
NODE_OPTIONS=--max-old-space-size=1536 npm run test:sim-golden -- --env node --update
npm run test:sim-golden -- --update   # browser。スクリプトが自分で Vite を起こすので、5173 番で開発サーバーを動かしておかない
```

lint を通す（AGENTS.md「lint の確認」）:

```sh
NODE_OPTIONS=--max-old-space-size=6144 npm run lint
```

`npx tsc --noEmit -p .` を単独で走らせると、メモリが足りずに止まる。

## 4. 計測の地図

### 4.1 地図の組

- 標準の4枚は world-2101・2103・2104・2113（町378〜687、陸のセル1,905〜3,546）。36か月で20〜40分かかる。
- 一番新しい組は、ヨーロッパも日本も `docs/analytics/raw/measurement-maps-20270102/`（コミット 78d1e82e5 のコードで作成、[measurement-maps-20270102.md](../analytics/measurement-maps-20270102.md)）。36か月の基準の計測が `run/` にある。どの組がどのコードで作られたかは、各記録の「地図」の節にある。
- 日本の標準の3枚は world-4103・4105・4106（2026-12-31 から。前は4102・4103・4104）。東北に自分の市場がある地図を選んだ。作り方は §4.2 の `--local-storage` を `docs/analytics/japan-staples-20261223/storage-japan.json` に替える。36か月で約2分。作り直した時は、[north-market.mts](../analytics/japan-famine-20261231/north-market.mts) で40%以上であることを確かめる（[famine-mortality-japan.md](../plan/famine-mortality-japan.md) §9.1）。
- 地図に確かめたい場合（内陸と海辺、塩湖など）が無い時は、`--scope` で小さな地図を作る（AGENTS.md「計測に使う地図の大きさ」）。

### 4.2 作り直すかどうか

地図を作る時に決まる状態（群れ・野生の獲物・初めの在庫・値段など）が変わる変更では、地図を作り直す。保存した地図を読む時には、これらは置き直されない。違うコードで作った地図どうしは比べられない。

作り方（1枚ずつ。`fmg:small` は Vite の開発サーバーを1つしか起こせない）:

```sh
out=docs/analytics/raw/measurement-maps-YYYYMMDD
mkdir -p $out
for s in 2101 2103 2104 2113; do
  npm run fmg:small -- $out --scope world --seed $s \
    --local-storage docs/analytics/barilla-20261108/storage-warm.json --wait-extensions > $out/gen-$s.log 2>&1
done
shasum -a 256 $out/*.fmg
```

- `--local-storage` は経済の拡張（`fmg-extensions`）を有効にするために要る。
- 町の数（ログの `burgs=`）が前の組と同じかを確かめ、SHA-256 を記録に書く。

## 5. 観測のスクリプト

### 5.1 置き場所と書き方

`docs/analytics/<話題>-<日付>/probe.mts` に置く。ひな形は [wild-salt-limit-20261220/probe.mts](../analytics/wild-salt-limit-20261220/probe.mts)。

```ts
const host = createNodeSimulationHost();
await loadWorld(host, bytes);
(host.simulation as any).worldSettings = { ...(host.simulation as any).worldSettings, "fmg-caravan-raids": "off" };
applyConflictAutonomyFromEnv();          // 平和
setMarketSettings({ harvestVariability: 0 }); // 平年の天気
for (let month = 1; month <= months; month++) {
  await advanceWorld(host, { months: 1 });
  // 観測した値を1か月1行の JSON で追記する
}
process.exit(0);
```

- 隊商の襲撃を止め、天気を平年にして、前と後の差が変更だけから来るようにする。
- 出力は1か月1行の JSONL にする。1行目は見出し（地図のファイル名など）にする。

### 5.2 何を記録するか

- 話題の品・仕組みに関わる観測口を全て付け、後から出る問いにも出力だけで答えられるようにする。
  - お金: `addMoneyLedger`（市場の記帳の理由ごと）、`setMarketGoodMoneyObserver`（品ごとの市場のお金）。
  - 国・市場の帳簿: 例 `getStateSaltLedgers`。
  - 在庫と値段: `getMarkets()` の `goods[i]`。
  - セルの表: `getOrCreateFaunaStockTable`、`getOrCreateLivestockFeedTable` など。
- 市場・バイオーム・種類ごとなど、後で分けて見る単位で足しておく。

### 5.3 前と後の両方で動かす

- 前のコードに無い関数は、名前空間の import（`import * as m from ...`）で有無を確かめ、無ければ前の決まりで数える。
- 必ず数ヶ月分を短く走らせて、数字が0や空でないことを確かめる。観測の数え方が合わず、ほぼ0が出ることがある（例: 獲物の生産の合計）。

## 6. 走らせる

### 6.1 前のコード

前のコードは `git worktree` で別の場所に出し、観測のスクリプトを写して走らせる:

```sh
wt=<scratchpad>/base-<短いハッシュ>
git worktree add --detach $wt <前のコミット>
ln -s "$PWD/node_modules" $wt/node_modules
mkdir -p $wt/docs/analytics/<話題>-<日付>
cp docs/analytics/<話題>-<日付>/probe.mts $wt/docs/analytics/<話題>-<日付>/
```

終わったら `git worktree remove --force $wt` で片付ける。

### 6.2 並べ方

- 同時に動かすのは2枚まで。必ず `npm run measure:maps`（[measureMaps.mjs](../../scripts/measureMaps.mjs)）を使い、`&` や `nohup` で並べない（AGENTS.md「重い処理の同時実行の制限」）。
- 1枚の最大メモリは 2.7 GB（world-2104、36か月、ヒープ上限 2048 MB、2026-12-28）。2枚で約 5.4 GB を使うので、始める前に空きを 6 GB ほど用意する。
- 前の組が全て終わってから、後の組を走らせる。計測の間は、テスト・lint・ビルドなどを始めない。

```sh
npm run measure:maps -- --probe docs/analytics/<話題>-<日付>/probe.mts \
  --out docs/analytics/raw/<話題>-<日付> --prefix after- --months 36 \
  <地図の組>/world-{2101,2103,2104,2113}.fmg
```

- 出力は `<out>/after-2104.jsonl`、記録は同じ場所の `after-2104.log`。拡張子は `--ext json` で変える。
- 前のコード（§6.1）を走らせる時は `--root $wt --prefix before-` を付ける。`--probe` は `$wt` からの相対で書く。
- 環境変数（`FMG_CONFLICT_AUTONOMY`、`FMG_SETTINGS` など）は、そのまま観測のスクリプトに渡る。
- 時間がかかるので、Claude Code では `run_in_background` で1回だけ起動する。
- 空きメモリが足りない時や、スワップが 512 MB を超えて増えた時は、自動で1枚ずつになる。
- 1枚でも失敗すると、次の地図を始めずに終わり、残りの地図を表示する。途中保存（`resumableRun.mts`）を使うスクリプトは、同じ引数で残りの地図を走らせると続きから始まる。

### 6.3 組み合わせ

- 前: 前のコミットと、そのコードで作った地図。
- 後: 変えたコードと、地図を作り直したならその新しい地図、作り直さないなら前と同じ地図。
- 月数は36か月を基本とする（1年目は立ち上がりの揺れが大きいので、3年目の12か月で比べる）。長い行方を見る時は60か月。

## 7. 集計

- 集計は `docs/analytics/<話題>-<日付>/summary.mjs` に書く（ひな形は [wild-salt-limit-20261220/summary.mjs](../analytics/wild-salt-limit-20261220/summary.mjs)）。
- 前と後を、同じスクリプト・同じ数え方で集計する。前の記録の数字を使う時は、数え方が同じかを確かめる（違えば記録に書く）。
- 数える式（例: 市場の損得 = 売り − 仕入れ ＋ 在庫の値打ちの変わり）は、集計のスクリプトの冒頭と記録の両方に書く。
- 見る範囲は、3年目（25〜36か月）の合計か、36か月目の値。年の動きを見る時は年ごと。
- 地図ごとに並べる。1枚だけの動きで結論を出さない。
- 始めに決めた、一緒に見る品も同じ表に並べる。見込みと違った動きは、因果の地図の §5 に行を足す。

## 8. 記録

### 8.1 記録の md

`docs/analytics/<話題>-<日付>.md` に書く。節は次のとおり。

1. 変えたこと（識別子と既定値を添える）
2. 地図（作り直したなら、置き場所・作り方・町の数・SHA-256）
3. 走らせ方（観測・集計のスクリプト、地図、月数、前と後のコード、条件）
4. 結果（地図ごとの表。数える式を添える）
5. 確かめていないこと（理由を確かめていない変化、量れなかったもの）
6. 全量の出力（置き場所と SHA-256）

全量の出力（JSONL）は Git 管理外の `docs/analytics/raw/<話題>-<日付>/` に置く（AGENTS.md「観測データの保存」）。

### 8.2 知見のページ

- その品の [economy-knowledge](../economy-knowledge/README.md) のページに、修正の履歴を1行足し、「今の形」を書き換える。無ければ作り、目次に足す。

### 8.3 設計書

- 設計書に、ユーザーの決定（日付）と進み具合（結果の要約、記録へのリンク）と、次の「決めること（案）」を書く。案には推奨を付ける。
- 新しい設計書を作った時は、[docs/plan/CHANGELOG.md](../plan/CHANGELOG.md) に足す。

## 9. 気を付けること

- **golden の更新漏れ:** 品の値などを変えたら、golden も更新する。
- **地図と前のコード:** 違うコードで作った地図どうしは比べられない。
- **アーカイブのハッシュ:** 12か月の golden のハッシュは、`world.notes` で実行ごとに揺れる。地図を比べる時は notes を除いた節で比べる。
- **理由の切り分け:** 地図を作り直した差と、コードの変更の差が混ざる。1か月目の値（群れ・在庫など）を前と後で比べて、作り直しの差の大きさを書く。
- **確かめていないこと:** 確かめていないことは、そう書いて残す。観測を足して答えられるなら、次の計測で足す。

## 10. a99e326aa の検証に当てはめる時

対象: feature/model-valuation のコミット a99e326aa（[castle-valuation-from-materials.md](../plan/castle-valuation-from-materials.md) §4.2 の決定7B）。`goods-generator.ts` の建材の値を変えた。

| 品 | 値 前 → 後 | 材料 前 → 後 |
| --- | --- | --- |
| Ceramics | 4 → 1.5 | Clay 1（変わらない） |
| Lime | 2 → 0.15 | Stone 1 → Stone 0.09 |
| Slaked Lime | 3 → 0.25 | Lime 1（変わらない） |
| Reeds | 1 → 0.05 | — |

- **前のコード:** a99e326aa^（104d55fe6）。3b179cfed から後の経済のコードの変更は、a6a8458f2（塩・野生の獲物）だけで、a99e326aa の前に入っている。
- **地図:** `measurement-maps-20261220` は a6a8458f2 のコードで作ったので、前の地図に使える。品の値は地図を作る時の値段と在庫に効くので、後は a99e326aa で地図を作り直す（§4.2）。
- **golden:** a99e326aa では golden（browser・node）が更新されていない。最初に `npm run test:sim-golden -- --env node` で差を確かめる。
- **見る品:** 変えた4つの品と、それを材料にする品。
  - Lime を使う品: Roman Concrete（Volcanic Ash 1・Lime 1）、Saltpeter（Lime 0.4・Potash 0.3）。
  - Slaked Lime を使う品: 化学の品（Chlorine・Soda Ash との2つの式）。
  - Reeds を使う品: Paper（Hemp 1 か Reeds 1）。
  - Ceramics を使う品: Perfume の式の1つ（Ceramics 0.5）。
  - そのほか Ceramics は、器（`returnableContainers.ts`）や工芸の需要の校正（`craftDemandCalibration.ts`）でも使われる。
- **観測すること（市場ごと・月ごと）:**
  - 値段と在庫。
  - 作った量と、作る人・職人の数。
  - 売り買いの量とお金（`setMarketGoodMoneyObserver`）。
  - 材料（Stone・Clay）の消費。
  - 家・町の買い。
  - 作る人の稼ぎ（値が下がって作る意味が無くなっていないか）。
  - 品の損得の合計（市場の正味）。
- **妥当性の目安:** 設計書 §4.2 の建材の単価（1 t あたりの SP など）と、モデルの市場の値段が合うか。作る人の稼ぎが賃金（[labor-per-good.md](../plan/labor-per-good.md) の1300年の賃金基準）を下回らないか。
