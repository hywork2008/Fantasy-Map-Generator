# レイヤーの登録表を1つにする（U3 の詳しい設計）

## 状態

- 2026-12-05 立案。[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U3 の詳しい設計。同日、§7 の5つを決めた。同日 **L1 完了**（§5 の L1 の結果）。同日 **L2 完了**（§5 の L2 の結果）。同日 **L3 完了**（§5 の L3 の結果）。同日 **L4 完了**（§5 の L4 の結果）。同日 **L5 完了**（§5 の L5 の結果）。同日 L6 の範囲を「ドラッグを止め、Layers の画面からドラッグの文言を消すだけ」に狭めて **L6 完了**（§5 の L6 の結果）。§5 の段はこれで全部終わった。同日、一覧に入れていなかった `erase` を §8（L7）として立案し、§8.5 の3つを決めて **L7 完了**（§8.6）。
- 数字と行番号は 2026-12-05 の `feature/upstream-docs-202612`（`946d534a9`）で数えた。

## 1. 目的

FMG のレイヤー（`terrs`・`regions`・`cults` などの SVG の `<g>` と、Layers の画面のボタン `toggleX`）の定義が、今は7か所に分かれている。1つのレイヤーを足すのに7か所を同じ様に直す必要があり、1か所を忘れても気付けない。upstream の規則（レイヤーは順番つきの1つの一覧で、順番が重ね順・初期化の順・描画の順を兼ねる）に倣い、定義を1つの一覧にまとめ、ほかはそこから作る。

この一覧の `erase` を、U4（世界を差し替える時の後始末）の継ぎ目にする。

## 2. 今の定義の場所

| # | 場所 | 持っている物 |
| --- | --- | --- |
| 1 | [initViewLayers.ts](../../src/initViewLayers.ts) `createViewLayers()` | `#viewbox` の下の `<g>` 38個と子の `<g>` を DOM の順（＝重ね順）に作る。初期の `display: none`。`viewContext` への登録 |
| 2 | 同 `bindViewLayersFromSvg()` | 保存した SVG（`.map`）から同じ `<g>` を選び直す。古い保存に無い層（`coastalHabitats`・`underground`・`combatDeaths`・`frontierForts`・`railways`・`calendar`）を足し、位置のずれた層（`enclosure`・`terrs`・`routes`・`combatDeaths`）を正しい位置へ動かす。`#markets` → `#marketsLayer` の改名 |
| 3 | [viewLayerService.ts](../../src/services/viewLayerService.ts) `getLayerNodeByToggleId()` | ボタンの id → `<g>` の対応（32個） |
| 4 | [store/layerState.tsx](../../src/store/layerState.tsx) `DEFAULT_LAYERS` | Layers の画面のボタン 39個の名前（JSX）・ショートカット・説明・並べ替えのキー |
| 5 | [controllers/layers.ts](../../src/controllers/layers.ts) の `toggleX` 39個と `TOGGLE_REGISTRY` | ボタンを押した時の動き。スタイルの編集の対象（`editStyle("terrs")` など） |
| 6 | 同 `paintSvgMapLayers()`・`drawHybridSvgOverlays()` | 地図を描く時に、表示中の層を描く順と描画関数 |
| 7 | [buildDeckLayers.ts](../../src/renderers/webgl/buildDeckLayers.ts) `WEBGL_LAYER_TOGGLES` | WebGL（deck.gl）が描く層のボタン id（22個） |

ほかに、層の id を並べている所:

- `getDefaultPresets()`（同 `controllers/layers.ts`）: 表示の組み合わせ（political など13個）。
- `load.ts` の旧形式の `.map` の読み込み（1150 行あたり）: SVG の中身から、どのボタンが入っていたかを推し量る。
- `PresentationData.activeLayers`・`layerOrder`: 保存データ。ボタンの id をキーにする。

## 3. 今の3つの順番

今は「順番」が3つあり、どれも別々に書かれている。

| 順番 | 決めている所 | 中身 |
| --- | --- | --- |
| 重ね順 | `createViewLayers()` の DOM の順 | 海 → `enclosure` → 陸 → 質感 → 湖 → バイオーム → … → 経路 → 氷 → 降水 → 紋章 → アイコン → ラベル → 戦死 → 軍 → 標識 → 辺境の砦 → 霧 → 定規 → デバッグ |
| 描く順 | `paintSvgMapLayers()` の if の並び | 地形の形と溶岩 → 質感 → 高さ → バイオーム → … → 経路 → 気温 → 人口 → 氷 → 降水 → 危険 → 地下 → 戦死 → 囲まれ具合 → ラベル → 町のアイコン → 軍 → 外交 → 標識 → 辺境の砦 → 拡張のフック → 定規。紋章は描かない（押した時だけ描く） |
| 画面の順 | `sortLayers()` | 名前の ABC 順 |

Layers の画面でボタンをドラッグすると、`reorderLayers()` が画面の順を `layerOrder` に保存し、`syncSVGLayersOrder()` が SVG の層を**画面の順に全部並べ直す**。画面は ABC 順なので、1回ドラッグすると重ね順が ABC 順に近い物に変わる。§7 の D2 で、画面は ABC 順のまま並べ替えをさせず、重ね順の並べ替えは別の表示（L6）で行うことにした。

## 4. 一覧の形

### 4.1 置き場と層

`src/renderers/layers.ts`（新設、描画の層）に一覧を置く。U1 の層の規則で描画は UI（`store`・`controllers`）を import できないので、一覧には React の部品も UI の関数も入れない。

- 名前は文字列で持ち、画面の下線（`<u>B</u>iomes`）は名前とショートカットから作る（ショートカットの文字の、名前の中の最初の出現に下線を引く）。今の 39個はどれもこの規則で今と同じ表示になる（ショートカットの文字が名前に無い `Emblems`（Y）・`Ice`（J）・`Lakes`（Q）と記号のショートカットは下線なし。今と同じ）。
- ボタンを押した時の動き（`toggleX`）は UI の層の `controllers/layers.ts` が一覧から作る。
- `DEFAULT_LAYERS` は `store/layerState.tsx` が一覧から作る。

### 4.2 1つの項目

```ts
interface MapLayerDef {
  /** SVG の <g> の id。保存データと拡張が使うので変えない。 */
  svgId: string;
  /** 親の <g>。省略は #viewbox。"svg" は #map の直下（凡例・暦など）。 */
  parent?: string;
  /** 子の <g>（湖の種類、経路の種類など）。 */
  children?: readonly string[];
  /** 作った時に display: none にするか。 */
  hidden?: boolean;
  /** ボタン。無い層（海・陸・海岸線・霧・デバッグなど）は省略。 */
  toggle?: {
    id: string;             // "toggleHeight"。保存データのキーなので変えない
    label: string;          // "Heightmap"
    shortcut: string | null;
    tooltip: string;
    sortKey?: string;
    isSolid?: boolean;
    styleElement: string;   // Ctrl+クリックで開くスタイルの対象（"terrs"）
    webgl?: boolean;        // WebGL が描く層（WEBGL_LAYER_TOGGLES）
    offMode: "clear" | "hide"; // 消す時に中身を捨てるか、隠すだけか
    redraw: "always" | "ifEmpty"; // 点ける時に描き直すか、空の時だけ描くか
  };
  /** 地図を描く時の描画。省略は描かない。 */
  draw?: (world, view, services) => void;
  /** 中身を捨てる。U4 で、この層のキャッシュもここで捨てる。 */
  erase?: (view) => void;
}
```

一覧の並びを**重ね順**とする（`createViewLayers()` の今の DOM の順と同じに書く）。

SVG の層を持たないボタン（WebGL だけの `toggleSeaCurrents`・`toggleOceanCurrents`・`toggleWinds`、外交の印 `toggleDiplomacy`）も一覧に入れ、`svgId` の代わりに `kind: "webglOnly" | "badge"` で区別する。`#viewbox` の外の `#scaleBar`・`#vignette`（index.html にある `#map` の直下の `<g>`）は `parent: "svg"`・`static: true` とする。

### 4.3 一覧から作る物

| 作る物 | 今の場所 |
| --- | --- |
| `<g>` の作成と `viewContext` への登録 | `createViewLayers()` |
| 保存した SVG からの選び直しと、無い層の追加・位置の直し | `bindViewLayersFromSvg()`。古い保存の個別の直しは「一覧の位置に無ければ一覧の位置へ入れる」の1つの規則にする |
| ボタン id → `<g>` | `getLayerNodeByToggleId()` |
| `DEFAULT_LAYERS` | `store/layerState.tsx` |
| `WEBGL_LAYER_TOGGLES` | `buildDeckLayers.ts` |
| `toggleX` の大半と `TOGGLE_REGISTRY` | `controllers/layers.ts` |
| `paintSvgMapLayers()` の描く順 | 同 |

`viewContext` の型（`ViewContext` の `terrs`・`regions` などのプロパティ）は、ほかのコードが `viewContext.terrs`・`view.terrs` の形で約 730 か所読んでいるので残す。一覧から作るのは中身だけにする。

### 4.4 ボタンの動きの型

今の `toggleX` 39個を読むと、ほとんどが次の組み合わせだった。

| 型 | 点ける時 | 消す時 | 層 |
| --- | --- | --- | --- |
| 描き直す・捨てる | 描く | 中身を捨てる | States・Borders・Provinces・Rivers・Routes・Military・Markers・FrontierForts・Underground・Zones |
| 空なら描く・捨てる | 空の時だけ描く | 中身を捨てる | Height・Temperature・Biomes・Cells・Grid・Coordinates・Cultures・Religions |
| 描く・隠す | 描く（または空の時だけ） | 隠す（中身は残す） | Ice・Relief・Emblems・Labels・Texture・Compass |
| 見せる・隠す | 見せるだけ | 隠すだけ | Lakes・ScaleBar・Vignette |
| 描いて見せる・隠して捨てる | 見せて描く | 隠して捨てる | CoastalHabitats・Danger・CombatDeaths・Enclosure |

共通の動き（Ctrl+クリックで点いている時はスタイルを開くだけ、消えている時は点けてから開く。WebGL の時は WebGL へ任せる）は1つの関数にする。次は型に収まらないので、一覧に `toggle.custom` で今の関数をそのまま登録する。

- `toggleHeight`（高さの編集中は消せない）
- `togglePrecipitation`・`togglePopulation`（点ける・消すの動きのアニメーション）
- `toggleCultures`・`toggleReligions`（文化・宗教が無い時は点けない）
- `toggleGrid`（点けた時に格子の大きさを計算する）
- `toggleLabels`・`toggleBurgIcons`・`toggleEmblems`（拡大の段階に合わせた表示の直し、3D のラベル）
- `toggleRulers`・`toggleDiplomacy`、WebGL だけの3つ

今の `toggleX` の間の小さな違い（Ctrl+クリックの判定を描く前にするか後にするか、ボタンを消してから捨てるか捨ててから消すか）は、共通の関数に揃える。画面で見える違いは無いはずだが、§6 で層ごとに確かめる。

### 4.5 拡張の層

拡張の公開口（`addLayers` の `svgLayers`、`registerLayerToggle`・`registerLayerElement`・`registerDrawLayerHook`、`registerWebglLayers`）は**変えない**。経済の拡張が9層を使っている。内部では、拡張が足した層を一覧の後ろへ足す形にし、本体の層と同じ関数（ボタン id → `<g>`、並べ替え）で扱う。

## 5. 進め方

各段は単独でマージでき、画面の動きと保存データを変えない。

| 段 | 内容 | 確かめること |
| --- | --- | --- |
| L1 | 一覧（データだけ）を作る。`getLayerNodeByToggleId()` と `WEBGL_LAYER_TOGGLES` を一覧から作る。`layerIsOn` の置き場を移す（下記）。一覧と、`createViewLayers()` の DOM・`DEFAULT_LAYERS`・`TOGGLE_REGISTRY` が食い違わないテストを足す | 型・テスト |
| L2 | `createViewLayers()`・`bindViewLayersFromSvg()` を一覧から作る | 作った直後の `#map` の SVG の文字列が前と同じ。旧形式の `.map`（`tests/fixtures/demo.map`）を読んだ後の層の並びが前と同じ |
| L3 | `DEFAULT_LAYERS` を一覧から作る | Layers の画面の表示（名前・下線・説明・並び）が同じ |
| L4 | 描く順を一覧の別の欄（`drawOrder`）から作る（§7 の D3、今の描く順を保つ） | 全部の層を点けて描いた SVG の文字列が前と同じ |
| L5 | `toggleX` を一覧から作る | 全部のボタンを SVG と WebGL の両方で点けて消す。Ctrl+クリック |
| L6 | ボタンのドラッグ・アンド・ドロップを止め、Layers の画面からドラッグに関する文言を消す（2026-12-05 に範囲を狭めた。重ね順の並べ替えの表示は作らない） | ドラッグできないこと。画面の説明にドラッグの文言が無いこと |

L1 では、層が点いているかの判定（`layerIsOn`、今は UI のストア `useLayerState` を読む `store/layerUtils.ts`）を、一覧の横に `PresentationData.activeLayers` を読む形で置き、UI の層より下のファイル（`io` 3・描画 2・`renderCoordinator`）をそちらへ替える。U1 の許可リスト（[layer-allowlist.json](../../scripts/layer-allowlist.json)）の `layerUtils` の 6 件が消える。ボタンを押した時はストアと `PresentationData` を同じ呼び出しの中で書くので、値は同じになるはずだが、読み込みの時の写し（`hydrateActiveLayers`）の順番を確かめる。

L1 のテストは、L2〜L5 の間に一覧と残りの場所がずれないための物で、L5 の後は一覧から作る物だけになるので消す。

L6 は、当初は重ね順の並べ替えの表示（Layers の画面の切り替えスイッチか、別の編集用のダイアログ）を作る予定だったが、2026-12-05 に「ドラッグを止め、ドラッグの文言を消すだけ」に狭めた。重ね順を使う人が変える手段は無くなる。古い地図に保存された `layerOrder`（今までは画面の順＝ドラッグで並べ直した重ね順）は、読み込みの時に重ね順として SVG へ当てる今の動きを残す。

### L6 の結果（2026-12-05）

- Layers の画面（[LayersTab.tsx](../../src/ui/components/tabs/LayersTab.tsx)）のボタンから `draggable` とドラッグの処理を外した。ドラッグでだけ呼ばれていた `reorderLayers()`（[store/layerState.tsx](../../src/store/layerState.tsx)）も消した。
- ドラッグの文言（"drag to raise or lower the layer"・「ドラッグで上下します」）を、一覧のボタンの説明 30 個、経済の拡張のボタンの説明 9 個（[economy/index.tsx](../../src/extensions/economy/index.tsx)）、多言語化のファイル（en・ja の `layersTab.layersListTip`・`layersTab.toggleTip`・`layersTab.tooltips.*`、各 35 か所）から消した。Rulers の "drag to move"（地図の上の定規を動かす操作）は層の並べ替えではないので残した。
- 残したこと: 古い地図の `layerOrder` を読み込みの時に当てる `hydrateLayerOrder()`・`syncSVGLayersOrder()` はそのまま。その地図を読むと、Layers の画面の並びも保存の順（ABC 順でない）になる。今までと同じ動きである。
- 確かめたこと: 開発サーバーで、Layers の画面の 39 個のボタンに `draggable` が無く、ボタン・一覧・画面の下の説明にドラッグの文言が無いこと（Rulers の "drag to move" だけ）。`tsc --noEmit`・biome、en・ja の JSON の読み込み、テスト（[layers.test.ts](../../src/renderers/layers.test.ts)・`deckDataAdapters.test.ts`・`src/i18n` の3つ、計 67 件）が通った。

### L5 の結果（2026-12-05）

- ボタンを押した時の動きは、一覧のボタンの欄 `action`（[renderers/layers.ts](../../src/renderers/layers.ts)）に持たせた。`action` は §4.4 の型を表す `MapLayerToggleAction` か `"custom"` である。
  - `redraw`: 点ける時に `"always"`（描く）・`"ifEmpty"`（`emptySelector` に合う要素が層に無い時だけ描く）・`"never"`（見せるだけ）。
  - `offMode`: 消す時に `"clear"`（中身を捨てる）・`"hide"`（隠すだけ）・`"hideAndClear"`（両方）。
  - 25 個が型に収まった。描き直す・捨てる 10（States・Borders・Provinces・Rivers・Routes・Military・Markers・FrontierForts・Underground・Zones）、空なら描く・捨てる 4（Temperature・Biomes・Cells・Coordinates）、空なら描く・隠す 2（Ice・Relief）、描く・隠す 1（Compass）、描く・隠して捨てる 5（Texture・CoastalHabitats・Danger・CombatDeaths・Enclosure）、見せる・隠す 3（Lakes・Scale Bar・Vignette）。
  - `"custom"` は §4.4 に挙げた 14 個（Height・Precipitation・Population・Cultures・Religions・Grid・Labels・Burg Icons・Emblems・Rulers・Diplomacy と WebGL だけの3つ）で、今の関数を [controllers/layers.ts](../../src/controllers/layers.ts) の `CUSTOM_LAYER_TOGGLES` に置いた。
- 共通の動きは `toggleListedLayer()`（同）の1つにした。WebGL の時は WebGL へ任せ（`toggleWebglManagedLayer()`）、点いている時の Ctrl+クリックはスタイルを開くだけ、消えている時は点けてから開く。描画と中身を捨てる関数は L4 の `SVG_LAYER_PAINTERS` に `clear` を足して使う。`TOGGLE_REGISTRY` は一覧から作る（読み込みの時に、`"custom"` の関数か描画関数が無ければエラーにする）。
- ほかのファイルが直接呼ぶ `toggleStates()` など 20 個は、`toggleListedLayer()` を呼ぶだけの関数として残した（`toggleLayerById()` は生成中に何もしない等の条件を足すので、置き換えると動きが変わる）。`controllers/layers.ts` は 1504 → 1179 行。
- **変わったこと**: `toggleCombatDeaths`・`toggleEnclosure` の一覧の `styleElement` を外した。スタイルの編集（`styleElementGroups.ts`）にこの2つの要素が無く、SVG の時は今までも Ctrl+クリックでスタイルを開かなかった。WebGL の時だけ、点いている層の Ctrl+クリックがスタイルの画面を（選べない要素で）開いていたが、今は SVG の時と同じく消すだけになる。ほかに一覧の `styleElement` が編集で選べない層（Danger・Underground・Frontier Forts・Coastal Habitats と WebGL だけの3つ）は、今の動きのまま残した。
- 確かめたこと:
  - 開発サーバーでシード 424242 の地図を作り、SVG と WebGL の両方で、39 個のボタンをそれぞれ「押す・押す・Ctrl+押す・Ctrl+押す・押す」と押した。押すたびに、点いているか・スタイルの画面で選ばれた要素・層の `display` と `fmg-layer-hidden`・層の中身のハッシュを記録し、前のコード（L4 のコミット）と比べた。違いは上の「変わったこと」の WebGL の2つだけだった。ページのエラーは前後で同じ（`/api/health` の 404 と、前からある React のキーの重複の警告）。
  - テスト [layers.test.ts](../../src/renderers/layers.test.ts): L1 の「WebGL のボタンの集合が合う」テストは、§5 のとおり消した（L1 のテストはこれで全部消えた）。`emptySelector` が `redraw: "ifEmpty"` のボタンにだけあることを足した。`npx vitest run --changed`（30 ファイル 168 件）と `tsc --noEmit`・biome・`scripts/lint-architecture.ts` が通った。

### L4 の結果（2026-12-05）

- 描く順は、一覧のボタンの欄 `drawOrder`（[renderers/layers.ts](../../src/renderers/layers.ts)、10 刻み）に持たせた。`drawOrder` のあるボタン 32 個と、拡張の描画のフック（`EXTENSION_LAYERS_DRAW_ORDER` = 320。辺境の砦と定規の間）を `drawOrder` の順に並べた物が `MAP_LAYER_DRAW_STEPS` である。`drawOrder` の無いボタン（Lakes・Emblems・Scale Bar・Vignette と WebGL だけの3つ）は、今までどおり `paintSvgMapLayers()` では描かない。
- `paintSvgMapLayers()`（[controllers/layers.ts](../../src/controllers/layers.ts)）は `MAP_LAYER_DRAW_STEPS` の順に、点いている層の描画関数を呼ぶ。描画関数と計測の名前（`measureGenerationStep` の名前。今と同じ）は、同じファイルの `SVG_LAYER_PAINTERS`（ボタン id → 描画関数）に置いた。§4.2 の `draw` を一覧に入れなかったのは、一覧を読むファイル（`initViewLayers.ts`・`viewLayerService.ts` など）から描画の部品すべてを import すると、循環 import になる恐れがあるためである。`drawOrder` があって描画関数が無い時は、エラーにする。
- 先頭の海岸線・湖（`FeaturesRenderer`）と溶岩（`LavaFlowsRenderer`）、湖の表示の直しは、ボタンに関係なく毎回描く物なので、今までどおり `paintSvgMapLayers()` の先頭に置いた。
- `drawHybridSvgOverlays()`（WebGL の時に SVG で描く層）は、層ごとに見せる・隠すの直しが混ざっているので変えていない。風配図（Compass）を描く処理だけ `drawCompass()` にまとめた。
- 変わったことは無い。
- 確かめたこと:
  - 開発サーバーで、シード 424242 の地図を作り、全部のボタンを点けて `paintSvgMapLayers()` を1回呼んだ後の `#map` の SVG の文字列（3,009,802 文字）を前後で比べた。SHA-256 が同じだった。描画の部品が呼ばれた順と、変わった `<g>` の順も同じだった。前のコードで別に読み込み直しても同じハッシュになるので、この比べ方で違いが分かる。
  - テスト [layers.test.ts](../../src/renderers/layers.test.ts) に、`drawOrder` と拡張のフックの位置が重ならないことを足した。[svgSnapshot.test.ts](../../src/services/svgSnapshot.test.ts) も成功した。

### L3 の結果（2026-12-05）

- `DEFAULT_LAYERS`（[store/layerState.tsx](../../src/store/layerState.tsx)、529 → 212 行）は `MAP_LAYER_TOGGLES` から作る。名前の下線は新しい `layerButtonName()`（同）が名前とショートカットから作る（§4.1 の規則）。`LayerConfig` の形（`name` が React の部品）は、拡張の公開口（`addLayers`）が使うので変えない。
- 変わったことは無い。
- 確かめたこと:
  - 前後のコードで、Layers の画面に並ぶ物（`setLayers(DEFAULT_LAYERS)` で ABC 順に並べた後の 39 個の id・名前の HTML・ショートカット・説明・`sortKey`・`isSolid`）を JSON に書き出して比べ、同じだった。
  - テスト [layers.test.ts](../../src/renderers/layers.test.ts): L1 の「一覧と `DEFAULT_LAYERS` が合う」テストは、`DEFAULT_LAYERS` が一覧から作られるようになったので消し、下線の規則のテスト（先頭・途中・末尾の文字、ショートカットの文字が名前に無い時、記号のショートカット、ショートカットが無い時）に替えた。

### L2 の結果（2026-12-05）

- `createViewLayers()` と `bindViewLayersFromSvg()`（[initViewLayers.ts](../../src/initViewLayers.ts)、536 → 229 行）は一覧から作る。一覧に足した欄: 子の `<g>` の `hidden`・`className`・`inView`（`ViewContext` に入る子）、層の `inView: false`（`fogging-cont`・`vignette`）、`attrs`（`fogging-cont` の `mask`）、`pin`。
- `bindViewLayersFromSvg()` の古い保存の個別の直し（6 つの層の追加と 4 つの層の位置の直し）は、次の2つの規則にした。
  - 保存に無い層（子の `<g>` を含む）は、一覧で前にある層のうち保存にある物の直後に作る。
  - `pin` の層（`enclosure`・`terrs`・`routes`・`combatDeaths`）は、一覧の隣の層の前（`"before"`）か後（`"after"`）へ戻す。ほかの層は保存の順（使う人がドラッグで並べ替えた順かもしれない）を保つ。
- **変わったこと**（どれも、選び直した後の順を起動の時に作る順に揃える向き）:
  - 今までは選び直すたびに `terrs` を `biomes` の直後へ動かしていたので、`coastalHabitats` が `terrs` より上になっていた（起動の時は下）。書き出し（`withOffscreenSvgExport`）が写しの SVG を選び直す時も同じだった。`terrs` を `coastalHabitats` の直後に置くようにしたので、選び直しても起動の時と同じ順になる。
  - 古い保存に無い `underground`・`frontierForts` を、`#viewbox` の一番上ではなく一覧の位置（`danger` の後、`markers` の後）に作る。
  - 古い保存に無い層は、今までは `ViewContext` に空の選択が入るだけだった（`tests/fixtures/demo.map` では `danger`）。今は作る。
- 確かめたこと:
  - 起動の時の `#map` の SVG の文字列が前と同じ（jsdom で前後のコードの `outerHTML` を比べた）。
  - 起動の時の SVG を選び直した後、`tests/fixtures/demo.map` の SVG を選び直した後の層の並びと `ViewContext` の前後の違いが、上の「変わったこと」だけ。
  - 開発サーバーで地図を作り、層を点けて `.fmg` に保存し、読み込み直した後の層の並び・点いている層・層の中の要素の数が同じ。`demo.map` を読んだ後は保存の順を保ち、足りない層が一覧の位置にある。ページのエラーは無い。
  - テスト [layers.test.ts](../../src/renderers/layers.test.ts): L1 の「起動の時の SVG と一覧が合う」テストは、起動の時の SVG が一覧から作られるようになったので消し、選び直しのテスト（起動の時の SVG を選び直しても文字列が変わらない、古い保存の足りない層の位置・`pin`・保存の順を保つこと）に替えた。

### L1 の結果（2026-12-05）

- 一覧は [src/renderers/layers.ts](../../src/renderers/layers.ts) の `MAP_LAYERS`（46 項目。`#viewbox` の下 38、`#map` の直下 4（`scaleBar`・`vignette`・`legend`・`calendar`）、SVG を持たないボタン 4）。ボタンは 39 個。L2 で、`#vignette` が HTML ではなく `#map` の直下の SVG の `<g>`（index.html にある）だと分かったので、`kind: "svg"` に直した。
- `getLayerNodeByToggleId()`（[viewLayerService.ts](../../src/services/viewLayerService.ts)）と `WEBGL_LAYER_TOGGLES`（[buildDeckLayers.ts](../../src/renderers/webgl/buildDeckLayers.ts)）は一覧から作る。
  - **変わったこと**: 今までの対応表に無かった `toggleZones`・`toggleFrontierForts` も `<g>` を返すようになった（漏れていた）。この2つは、ボタンを点けた時の表示の直し（`setLayerVisibility`）と、WebGL から SVG に戻した時の表示の揃え、ドラッグでの並べ直しに入るようになる。どちらも消した時は中身を捨てるので、見た目は変わらない。
- `layerIsOn` は、UI の層より下のファイル 6 個（`io/auto-update.ts`・`io/export.ts`・`io/load.ts`・`renderers/emblem-renderer.ts`・`renderers/three-d-renderer.ts`・`runtime/renderCoordinator.ts`）が新しい [runtime/layerVisibility.ts](../../src/runtime/layerVisibility.ts)（`PresentationData.activeLayers` を読む）を使う。UI の部品は `store/layerUtils` のまま。U1 の許可リストから 6 件が消えた（64 → 58 件）。
  - ストアと `PresentationData` が同じ値になることの確かめ: ストアの `activeLayers` を書くのは `toggleLayer`・`setAllActiveLayers`（どちらも同じ呼び出しの中で `patchPresentation` に写す。`WorldRuntime.execute` は同期で、生成中も即座に適用する）と `hydrateActiveLayers`（`PresentationData` からの写し）だけで、`setState` を直接呼ぶ所は無い。`.fmg` を読んだ直後から `syncPresentation` が写すまでの間は、ストアが古く `PresentationData` が新しいので、新しい方を読む方が正しい。
- テスト [layers.test.ts](../../src/renderers/layers.test.ts): 一覧と `createViewLayers()` の DOM の並び・子・初期の表示、`DEFAULT_LAYERS` の名前（下線の規則を含む）・ショートカット・説明・並べ替えのキー、WebGL のボタンの集合が一致すること。

## 6. 確かめ方

- **シミュレーション**（U3 の §4.0 の点検）: `erase` が描画用でないデータ（`pack`・拡張の状態）に触らないこと。層を全部点けて消した後に `npm run test:sim-golden` が一致すること。表示中の層で計算を変える所が無いかを、`layerIsOn` を読む生成・時間進行のコードの grep で確かめる。
- **描画**: L2・L4 は SVG の文字列の前後の比較（`withOffscreenSvgExport` で全部の層を描いた物）。
- **保存**: 層の表示と順番を変えて `.fmg` に保存し、読み込んだ後に同じであること。旧形式の `.map` も同じ。
- **ボタン**: L5 は Playwright で全部のボタンを押し、層の `<g>` の中身と表示を前後で比べる。

## 7. 決めること

2026-12-05 に次のとおり決めた。

- **D1 一覧の置き場**: `src/renderers/layers.ts` に、React と UI を含まない一覧を置き、画面の名前の下線はショートカットから作る（§4.1）。→ 案のとおり。
- **D2 画面の順とドラッグ**: 今は画面が ABC 順で、ドラッグすると重ね順が画面の順に並べ直される（§3）。
  - 案 a: 今の動きを残す（本設計の範囲では変えない）。
  - 案 b: 画面を重ね順で並べ、ドラッグを重ね順の入れ替えにする（upstream と同じ。画面の並びが変わる）。
  - → **どちらでもなく**（2026-12-05、L6 でさらに狭めた。§5 の L6 を見る）: 画面は ABC 順で並べ、ABC 順の時は（標準の状態では）ボタンの並べ替えをさせず、SVG の重ね順も変えさせない。重ね順の変更は別の機能として足す。保持している順番でボタンを表示し、ドラッグ・アンド・ドロップで位置を変えると重ね順に反映する。表示は、Layers の画面の切り替えスイッチで重ね順の表示に替える形か、別の編集用のダイアログにボタンを並べる形のどちらかで作る（L6）。
- **D3 描く順**: 今は重ね順と描く順が違う。
  - 案 a: 描く順も一覧の順にする（upstream と同じ）。L4 で SVG の文字列が変わらないことを確かめ、変わる層だけ順番の指定を残す。
  - 案 b: 描く順を一覧に別の欄で持ち、今の順を保つ。
  - → **案 b**。
- **D4 ボタンの動きの揃え方**: §4.4 の小さな違いを共通の関数に揃える。→ 案のとおり揃える。
- **D5 一覧の外に残す物**: `getDefaultPresets()` の組み合わせと、旧形式の `.map` の読み込みでボタンを推し量る処理は、一覧に入れずに残す（前者は層の定義でなく組み合わせ、後者は U7 の移行の置き場の話）。→ 案のとおり。

## 8. 層の中身を捨てる `erase`（L7、2026-12-05 立案）

§1 で U4（[upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U4 の方式 1.）の継ぎ目にするとした `erase` は、L1〜L6 では一覧に入れなかった。ここで設計する。

### 8.1 今の後始末

| 場面 | 今の処理 | 層の中身 |
| --- | --- | --- |
| 生成・作り直し・高さの編集の確定・Transform・Submap | `undraw()`（[main.ts](../../src/main.ts)） | `#viewbox` の下の `path, circle, polygon, line, text, use, foreignObject.fmc, #texture > image, #zones > g, #armies > g, #ruler > g` を1つのセレクタで消す。ほかに `<defs>` の path 等、`#coas`、注記、霧、deck.gl を消す |
| `.fmg` の読み込み（`world.replace`） | `renderFullWorld`（[renderCoordinator.ts](../../src/runtime/renderCoordinator.ts)）が `OceanLayers()` と `drawLayers()` を呼ぶだけ | **消さない**。描き直す層（点いている層）だけ中身が替わる |
| 旧形式の `.map` の読み込み | 保存した SVG に丸ごと替え、`bindViewLayersFromSvg()` で選び直す | 替わる |

`.fmg` の読み込みで、消えている層に前の地図の中身が残る。2026-12-05 に開発サーバーで確かめた。

- 手順: 種 777 の地図を作り、Ice と Relief を消した（どちらも消す時に隠すだけの型、§4.4）。その後に `tests/fixtures/sim-golden.fmg`（種 424242）を読み込み、Ice と Relief を点けた。
- 結果: 点けた後の `#ice`・`#terrain` の中身は、読み込む前（種 777）と同じだった。今の地図で描き直すと中身は違う（`#ice` は空、`#terrain` は 1,120,232 文字ではなく 175,016 文字）。点ける時は「空の時だけ描く」ので、**前の地図の氷と地形のアイコンが表示される**。
- 同じ型の Emblems・Labels・Compass・Lakes も同じになるはずだが、確かめていない。

### 8.2 案

1. **一覧の欄**: 層ごとに `erase?: (view) => void` を持たせる（§4.2 のとおり）。中身は、その層の描画の部品の `clear()` を呼ぶこと。
   - 描画の部品を一覧から直接 import すると、一覧を読むファイルと描画の部品の間で import が輪になる。輪になっても、関数の中で参照する（`view => IceRenderer.clear(view)`）なら読み込みの順で壊れない。L4 で描画関数を一覧に入れなかった理由（輪の恐れ）も、この書き方なら避けられる。
   - 2つ以上の部品が描く層（`labels` は州名と町名、`lakes` は湖と溶岩、`icons` は町のアイコンと錨）は、両方の `clear()` を呼ぶ。
   - `clear()` の無い層（`ocean`・`landmass`・`compass`・`fogging-cont`・`ruler`・`debug`）は、今の `undraw()` のセレクタをその層に当てる既定の `erase` にする。外交の印（`#diplomacyBadges`）は `clearDiplomacyBadges()` と同じく要素ごと消す。
   - `#map` の直下の層（`scaleBar`・`vignette`・`legend`・`calendar`）は、今の `undraw()` も消さないので `erase` を持たない。
2. **全部を消す関数**: 一覧の順に全部の `erase` を呼ぶ `eraseMapLayers(view)` を一覧の横に置く。点いているかに関係なく全部の層を消す。拡張が足した層（一覧に無い `#viewbox` の子）は、今の `undraw()` のセレクタで消す（拡張の公開口は変えない、§4.5）。
3. **呼ぶ所**: `undraw()` の層のセレクタを `eraseMapLayers()` に替える（`<defs>`・`#coas`・注記・霧・deck.gl の後始末は `undraw()` に残す）。`.fmg` の読み込みでも、描き直す前に呼ぶ。これで 8.1 の不具合が直る（呼ぶ所は 8.6 で `renderFullWorld` から読み込みの処理へ移した）。
4. **キャッシュ**: 描画の部品のモジュールのキャッシュを `erase` で捨てるのは U4（その 5. の分類の後）で行う。今の `clear()` が既に捨てている物（`HeightmapRenderer` の `activeLabeledContours`）は、`undraw()` から呼ばれるようになる。

### 8.3 変わること

- `.fmg` の読み込みの後、消えている層に前の地図の中身が残らなくなる（不具合が直る）。
- 生成・作り直しの後、`undraw()` のセレクタが消さずに残していた物（中身の無い `<g>` など、`clear()` が消す物との差）が消える。描き直す層は同じ結果になるはずである。消えている層の DOM の形が変わり、旧形式の `.map` に書き出す SVG がその分変わる。
- シミュレーション: `clear()` は DOM と描画のモジュールの変数だけを触り、`pack` やシミュレーションの状態を触らない（L7 で全部の `clear()` を読んで確かめる）。

### 8.4 確かめ方

- 生成: 前後のコードで、種 A の地図から種 B へ作り直した後の `#map` の SVG の文字列を比べる。違いが 8.3 の物だけであること。
- 読み込み: 8.1 の手順で、点けた後の `#ice`・`#terrain` が今の地図で描き直した物と同じになること。前後のコードで、読み込んだ直後の `#map` の SVG を比べる。
- `npm run test:sim-golden`（ブラウザと Node）が一致すること。

### 8.5 決めること

2026-12-05 に、D6〜D8 はどれも前者（一覧の項目に置く・`.fmg` の読み込みでも消す・各層の `clear()`）に決めた。

- **D6 `erase` の置き場**: 一覧の項目に、描画の部品の `clear()` を関数の中で呼ぶ形で持たせる（8.2 の 1.）か、L4 の描画関数と同じく `controllers/layers.ts` の表に置くか。前者は §4.2 のとおりで、U4 で読み込み・生成の側（`runtime`・`io`）から呼べる。後者は一覧がデータだけのまま残るが、`runtime` から `controllers` を呼ぶことになる。
- **D7 `.fmg` の読み込みでも消すか**: 8.2 の 3. の後者。消すと 8.1 の不具合が直る。消さないなら、`undraw()` の置き換えだけにする。
- **D8 消す物の基準**: 各層の `clear()`（8.2 の 1.、トグルで消す時と同じ物を消す）にするか、今の `undraw()` のセレクタを層ごとに分けて当てるか。後者は `undraw()` の後の DOM が今と全く同じになり、8.1 の氷（`path`）と地形のアイコン（`use`）も消えるので、`.fmg` の不具合も直る。ただし `erase` が `clear()` と別の物になり、U4 でキャッシュを捨てる所が2つに分かれる。

### 8.6 L7 の結果（2026-12-05）

- 一覧（[renderers/layers.ts](../../src/renderers/layers.ts)）の項目に `erase` を足した。32 の層が描画の部品の `clear()` を呼ぶ（`labels` は州名と町名の2つ、`coastline` は `FeaturesRenderer`（海岸線・湖・`<defs>` の陸と水）、`lakes` は溶岩）。外交の印は `#diplomacyBadges` を要素ごと消す。描画の部品は `index.ts` を通さず各ファイルから import し、関数の中でだけ参照するので、輪の import になっても読み込みの順で壊れない。
- `eraseMapLayers(view)`（同、`renderers/index.ts` からも出す）は、一覧の順に全部の `erase` を呼んだ後、今までの `undraw()` のセレクタを `#viewbox` 全体に当てる。セレクタは、`erase` の無い層（海・陸・方位図・定規・デバッグなど）、拡張が足した層、`clear()` が残す物（降水の層の風の矢印の文字など）を、今までどおり消すために残した。
- 呼ぶ所:
  - `undraw()`（[main.ts](../../src/main.ts)）: セレクタの代わりに `eraseMapLayers()` を呼ぶ。
  - `.fmg` の読み込み（[io/load.ts](../../src/io/load.ts) の `loadChunkedWorldArchive()`）: `world.replace` のコミットが成った直後、描き直し（次のフレームの `renderFullWorld`）の前に呼ぶ。風の矢印は層の描画では描かれず、生成が気候の段の後に描く物なので、同じ所で `redrawPrecipitationWindDirections()` を呼んで今の地図の物に描き直す。コミットに失敗した時は消さない。
  - 8.2 の案の `renderFullWorld` では呼ばない。`renderFullWorld` は生成（`world.generate`）の後にも走り、生成の途中で描いた物（風の矢印、段ごとの確認で描いた高さの地図）を消してしまい、Precipitation を点けても風の矢印が出なくなったため。
- **変わったこと**:
  - `.fmg` の読み込みの後、消えている層に前の地図の中身が残らない。8.1 の手順（種 777 の地図から `sim-golden.fmg` を読む）で、`#ice`・`#terrain`・`#landHeights`（Height は消えている）の前の地図の中身が無くなり、点けると今の地図の物が描かれる。点いている層でも、前の地図の州名（`stateLabel3`〜`17`、読み込んだ地図の国は2つ）と、今の地図に無い町のアイコン・町名・錨が残っていたのが無くなった。風の矢印は前の地図の物から今の地図の物になった。
  - 生成・作り直しの後は、消えている人口の層（Population）の中の空の `<g id="rural">`・`<g id="urban">` が無くなる（`PopulationRenderer.clear()` が消す。点けると描画の部品が作り直す）。ほかは同じ。
  - `undraw()` が `HeightmapRenderer.clear()` を通るので、等高線のラベルの状態（`activeLabeledContours`）も捨てる。
- 確かめたこと:
  - 開発サーバーで、前のコードと後のコードの `#map` の SVG の文字列を比べた。作り直し（種 777 の地図で Ice と Relief を消し、種 424242 へ作り直す）は、上の Population の空の `<g>` だけが違った。読み込み（同じ地図から `sim-golden.fmg` を読む）は、上の前の地図の中身が無くなったことだけが違った（地形のアイコンは置き方に乱数を使うので、描くたびに文字列が変わる）。ページのエラーは前後で同じ（`/api/health` などの 404 と接続の拒否）。
  - テスト [layers.test.ts](../../src/renderers/layers.test.ts) に、隠した層と拡張の層の中身を `eraseMapLayers()` が消すことを足した。このテストと [svgSnapshot.test.ts](../../src/services/svgSnapshot.test.ts) が通った。
  - `npm run test:sim-golden -- --env all`: ブラウザと Node の両方で 0・30・365日がゴールデンと一致した（ゴールデンの読み込みは上の `.fmg` の読み込みの経路を通る）。ブラウザと Node の 0日・30日の `simulation.extensions.economy` の違いは前と同じ。
  - `tsc --noEmit`・biome・`scripts/lint-architecture.ts`・`npm run lint:sim-boundary`（時間進行から届くモジュールは 932 のまま）が通った。
- 残したこと（U4）: 描画の部品のモジュールのキャッシュを `erase` で捨てること（2026-12-05 に [world-teardown.md](world-teardown.md) の T3 で行った、§8）。生成の経路では今までどおり `undraw()` が消すだけで、生成の途中に描いた物が消えている層に残る（今の世界の物なので古くはない）。
