# 追加したドキュメント

2027-01-02

- docs/plan/ce-meshless-japanese-privies.md - メッシュなしCEの日本の町と村に厠・雪隠・東司を置く調査・設計・記録。一乗谷の敷地の隅の便所・江戸の惣後架・東福寺の東司の史料と確かさ、Blender製のモデル7個、町家・裏長屋・武家屋敷・農家・旅籠・寺での数と場所の決め方、2Dの屋根、確認の結果、残る点
- docs/plan/ce-meshless-woods-and-fields.md - メッシュなしCEの町の外の森と農地の配分の設計案。`Forest` の3つの選択肢を、自然の地形と、農地の割合のスライダー（両端が全て森・全て農地）に再編する。川沿い・点在・大きな森などの並べ方を1枚の点数の重みで作り分ける方法、町ごとに変える自動の決め方、市壁の中の木の設定、試作の結果、判断4点
- docs/plan/market-extent-and-town-fuel.md - 史実の人口を入れた地図で大都市が2〜3年目に減る3つの原因（買った量の絶対値で上がる薪の値段、町の金庫の不足で家計に届かない工房の利益、広すぎる市場）と対策の設計案。薪から買い付けの圧力を外す案、市場の範囲の3案（今の規則の値を変える・運賃で届く範囲で決める・市場の中の輸送費を入れる）と史料との差、市場を増やす前に要る速さ・メモリ・輸入の経路の直し、進め方6段階、決めること5点

2027-01-01

- docs/plan/art-collections.md - 買うと消える美術品と宝飾を、国・人物・領主が持ち続ける財産（`artCollections`）に変え、相続させ、戦中の国や貧しくなった人物がお金に困ると手放す設計案。宝飾・織物・絵の現金への替えやすさの違い（ヨーロッパと日本）、国ごとに多くて1人の名のある画家、1460年から後の死後の値上がり、段階4a〜4d、決めたこと4つを記録。4a〜4d を全て実装した。
- docs/plan/artworks-patronage.md - 美術品（絵・彫刻・タペストリー）を、余りの多さではなくパトロンの注文で作る形にする設計書。1300年ごろの前払いと注文（ドゥッチョ、ダティーニ）、足利将軍家の美術品での支払いなどの史料を集め、転売と死後の値上がりは後の時代のものと分けた。段階1（領主の注文 `lordArtShare`、既定0.5）と段階2（教会の注文 `churchArtPiecesPerMillion`、既定5.8）は実装・計測済み。次は段階4（名のある画家と財産としての美術品）、段階3（前払い）の順。
- docs/plan/ce-japanese-seasonal-fields.md - メッシュなしCEの日本の都市の農地を月で変える設計と記録。1500年頃の田と畑の割合・収穫の月・稲架の史料、月ごとの水田（水・苗・青い稲・金色の稲穂・稲架掛け・土）と畑の姿、Blender製の稲と稲架、畦と棚田、描画の時間、残る点
- docs/plan/ce-japanese-town-models.md - メッシュなしCEの区画の文化圏が日本の時に、町家・農家・武家屋敷・納屋と蔵・店と仕事場・寺社・井戸を Blender で作ったモデル61個で描く設計と記録。モデルの一覧と作り方、区画の大きさに合わせた選び方・伸縮・向き、寺社の境内の並べ方、遠近での細かさの切り替え、家が約3,130棟の町での描画の時間、残る点
- docs/plan/ce-meshless-file-split.md - メッシュなしCEの大きなファイルの分割案。700行を超えるファイルの中身、生成の本流・画面のパネル・砦と地形・3Dの描画の4段の順番、第1段の結果、分けないもの、生成結果が変わらないことの確かめ方
- docs/plan/ce-meshless-ground-covers.md - メッシュなしCEの3D表示で単色だった地面（街区・裏庭・教会・墓地・公園・修道院・市場・道・下地）を、草・土・菜園・石畳の絵で描く設計。用途ごとの見た目の表、面を少数のメッシュにまとめる方法、月の設定に合わせた冬の見た目、描画と再生成の時間の前後の比較、残る点
- docs/plan/ce-meshless-japanese-capital-town.md - メッシュなしCEの日本の Plot pattern に、京都のような碁盤目の都（`jp-capital-town`）を足す設計と記録。1町（約120 m）四方の街区と街路の史料、屋敷と町家の割り方、屋敷の建物、街区を長く囲む築地塀と門・町家の裏の塀の並べ方、Blender で作った塀・門・主屋のモデル11個、確認の結果、残る点
- docs/plan/ce-meshless-japanese-castle-town-review.md - メッシュなしCEの城下町（中世後期・人口5,000人）へのレビュー18点の判定と対応の記録。城を町の格子の街区に置くこと、水堀・惣構・鍵の手・土の地面、時代に合わせた天守と土蔵、五重塔の人口、寺の木、屋敷の土塀と門、惣構の土居と木戸、四角い田畑、木橋、遠景の霞の色、48件の確認、残る点
- docs/plan/ce-meshless-japanese-pagodas.md - メッシュなしCEの日本の町に五重塔と三重塔を建てる調査・設計・記録。1500年ごろに町にあった塔の史料、町の格（都・城下町と港町・ほかの町）と人口で決まる条件、本堂と塔を並べる敷地と場所の選び方、Blender製のモデル、2Dの塔の屋根
- docs/plan/ce-meshless-japanese-patterns-review.md - メッシュなしCEの城下町以外の日本の7パターンへのレビューの判定と対応の記録。パターンごとの城の既定、街区の中の城、堀と川のつながり、村の生成の失敗の原因、曲がる道、環濠の取水路と木戸、柴垣、裏地の菜園、寺内町の本山、確認と残る点
- docs/plan/ce-meshless-japanese-plot-patterns.md - メッシュなしCEの区画の作り方（Plot pattern）に日本の戦国〜近世初頭の村と町を足す調査・設計。一乗谷・小牧・郷上・大和の環濠集落などの史料と確かさ、日本用のパターン（第1期4つ・第2期3つ）と寸法、「区画の文化圏」で一覧を入れ替える画面、今の区画エンジンでの試算、住宅の様式・水田などの不足、段階と判断、短冊型の町割（`jp-strip-town`）と、溝で囲む屋敷の村（`jp-clustered-village`）・環濠の村（`jp-moated-village`）・城下町（`jp-castle-town`）・街道の町（`jp-road-town`）・寺内町（`jp-temple-town`）・構のある町（`jp-enclosed-town`）・惣構・日本の施設・水田・住宅の様式 `japanese` の実装の記録
- docs/plan/ce-meshless-japanese-shrines.md - メッシュなしCEの日本の町の神社の調査・設計・記録。1500年代の町の神社の史料と確かさ、2Dの社殿の屋根、松を主にした境内の木立、町に1社の総鎮守（`main-shrine`）と拝殿のモデル、高い所・山際・水辺を選ぶ置き方、確認の結果、残る小社と寺の鎮守社
- docs/plan/ce-meshless-japanese-town-composition.md - メッシュなしCEの日本の町に武家地と裏長屋を増やす設計と記録。城下町の武家地と借家の割合の史料、海洋時代以降も城のある町を城下町型で開くこと、城の周りの武家地、約30 m 四方の屋敷、時代ごとの長屋の割合、長屋のモデル4個、258件の確認
- docs/plan/ce-meshless-town-trees.md - メッシュなしCEの町の木の設計と記録。庭の木の本数・位置・種類を区画ごとに変え、空いた街区・店の敷地・郊外の空き地にバイオーム由来の木を生やす。町の近くに木の密集した林の土地（`grove`）を残し、田畑をその周りに作る。密度と離れの数値、日本の町の樹種、2Dと3Dを同じ木にしたこと、描画の時間、残る点
- docs/plan/ce-tree-trunk-feet.md - Blender製の木の根が瘤や杭のように地表に出て見えることについて、実物の写真と文献で確かめた結果と直し方。幹の下部を地面へ滑らかに広がる1枚の皮（`Builder.bole`）に作り直した29種の形と記録
- docs/plan/food-plants-candidates.md - 商品に足すかを決める植物（木の実・野菜・香りの植物）の候補の一覧。クルミは中世ヨーロッパで主に油として熱源になったこと、1480〜81年のロンドンの関税の帳簿から数えた輸入（ホップ約0.85%、ニンニク約0.1%、キャベツ0）、商品・家で食べる分・不作の年の食べ物・足さないの4つの分け方、ヨーロッパと日本の候補、決めたこと4つ（クルミとホップを商品にし、野菜は菜園の分とし、不作の年の木の実は後で扱う）を記録。
- docs/plan/food-plants-goods.md - クルミ（F1）・菜園の野菜と農家が食べる木の実（F2）・ホップ（F3）・不作の年の木の実（F4）を足す設計書。クルミは林檎や葡萄を押しのけないよう別枠の木とし、油は今の `Oil` に入れる案、ホップの費用がビールの値の約2〜4%であること、ホップのビールを別の品にする案、段階ごとの終わりの条件と着手する時に決めることを記録。未着手で、overstock-investigation-tasks.md の作業の後に続けるかを決める。

2026-12-31

- docs/plan/ce-meshless-map-base-ground.md - メッシュなしCEの2D地図と3D表示で何も描かれず白く残っていた所を無くす下地の設計。バイオーム由来の草地、町の土、城の周りの草地を全ての面の下に敷く。先に敷く方法と後から隙間を埋める方法の速度の比較、確認の結果、残る点
- docs/plan/ce-meshless-map-styles.md - メッシュなしCEの2D地図の見た目と色調をプリセットで変える設定（`mapStyle`）の設計。利用者が示した古い都市図の色合いに合わせた羊皮紙のスタイル。要素ごとの色の読み替え、紙の染みと粒の作り方、3D表示の裏の描き直し、確認の結果、残る点
- docs/plan/ce-meshless-show-castles.md - 近世以降に道楽や見栄えのために建てられ、今は観光名所の6城（ノイシュヴァンシュタイン・ホーエンツォレルン・シャンボール・シュノンソー・カルザン・ボイニツェ）を Blender で作り、メッシュなし CE の参照の城の簡易モデルと置き換え、ランドマークの一覧と MV に加えた記録。選び方、モデルの作り、置き方、直した不具合、残る点
- docs/plan/ce-meshless-town-churches-and-squares.md - 市壁のある町の教会の数と、広場・主教会・墓地の並びの設計。人口と住宅の様式から教区教会の数を決めて街路沿いに置き、広場の位置・形・向きを町ごとに変えて幹道に合わせる。史料で分かったことと仮定、48都市と川沿いの144件の前後の計測、残る点
- docs/plan/ce-meshless-wall-clearance-ground.md - メッシュなしCEの市壁の外の空き地の地面の設計。壁の線分ごとの四角形で出ていた縁のギザギザを丸い帯に替え、草地と踏まれた土を2Dと3Dで描き、川沿いの草地と色・植生を統合する。史料、決めたこと、48都市の確認と再生成の時間、残る点
- docs/plan/ce-meshless-water-gates.md - メッシュなしCEで川が市壁を通る所の水門の3Dモデルの設計。Blenderで作った時代別のアーチの径間と岸の塔、格子、巻き上げ機、深い川の防材、木の市壁用の径間を、開口の幅と通路の高さに合わせてCEが組む。48都市の水門の寸法、部品の一覧、史料と仮の値、確認の結果、残る点
- docs/plan/famine-mortality-japan.md - 日本の飢饉の死者を、弘前藩（天明）・仙台藩（天保）などの史料に合わせる設計書。町の財布が食費の約10か月分以上あり、町が飢えなかった（死者0.03%）ので、町の人に日銭で暮らす人（`townPoorShare`、日本の既定0.5、ヨーロッパは0）を分けた。史料、目安、結果、残ることを記録。同日、飢えた農家が町へ逃げて施しを受け、死ぬか収穫の後に帰る流民（`famineRefugees`）を足した。3枚で死者12.4〜13.0%、町の住民6.9〜7.3%、逃げた人は農村の4.3〜4.7%。さらに流民が町の住民へうつす病気（`refugeeSicknessRate`）を足し、町の住民の死者は8.0〜8.4%。60・40・90%は25.1%で、日本の上限を30%に決めた。東北だけを仙台藩と同じ不作にした計測（人口-8.2%と-24.0%、史料は-19〜20%）と、差が市場の範囲によることを記録。日本の計測の標準の地図を、東北に市場がある4103・4105・4106に替えた。
- docs/plan/great-famine-mortality.md - ひどい不作が続いた時の死者を、大飢饉（1315〜17年）の史料（人口の10〜15%、町は5〜10%）に合わせる設計書。史料と同じ重さの不作でも死者が0.13〜0.36%しか出ないのは、農家の蓄えが収穫の直前でも約9か月分あり、農村に飢えの死と貧しい家が無いためであることを計測で確かめた。死の率だけを上げると町が死に過ぎるので、農家の持ち越し・貧しい農家・農村の体の蓄え・長い飢えの死の順に直す案C、合格の条件、段階 G0〜G5、決めたこと7つ（2026-12-31、全て推奨案）を記録。同日、G0〜G5 を実装・計測し、ヨーロッパの3枚で死者10.7〜11.7%になった。その後、町へ逃げる流民を入れて合わせ直し（10.3〜11.6%）、残る課題を §11 にまとめた。

2026-12-30

- docs/plan/ce-meshless-walled-city-medieval-fixes.md - 市壁ありCityを48都市生成した調査の推奨案の設計。斜面の水堀を空堀にして川の水面が地面より高くなる不具合を直し、離れた城を自動では選ばず、川の守りを深さで水門と鎖に分け、浅い川沿いを市壁で閉じ、対岸に町の住宅を置かず、中世の City の既定を裏庭のある区画にする。市壁の外の橋へ門と道を通し、市壁に接する城に市外へ出る裏門を作る。堀は海の中に掘らず、陸側だけにして両端を海へ開く。中世初期の港町の川に木橋を架ける。川の曲がり角でも水車小屋を岸に合わせて置く。原因、決めたこと、数値の根拠、前後の計測
- docs/plan/living-shortfall-penalties.md - 町の家の食料・薪・毛布・衣服の不足を、病気と死亡という同じ物差しで比べるための設計書。毛布と衣服の持っている割合と、体の蓄え（弱さ）を町ごとに持ち、今ある寒さ（`coldExposure`）・疫病・子供の死に足す案。`world-2101` の町ごとの計測（毛布は町の人の51%でほぼ100%、40%でほぼ0%）、史料の目安、お金の分け方の案A〜E（T27）、段階P0〜P5、判断1〜6を記録。P0（理由ごとの死と、町の1年の入りの観測）と P1（寒さの死の率を設定 `coldElderDeathRate`、既定0.1に下げた）と P2（毛布と衣服の持っている割合 `householdTextiles` と、寒さへの足し込み）、P3（体の蓄え `bodyReserve` と弱さ）、P4（町の布のお金の分け方。生きるのに要る物を先に買う案E に決定）を終えた。P5（弱った職人と大工の仕事が減り、町がさらに貧しくなる輪。`hungerWorkLoss`・`coldWorkLoss`）も終え、全ての段が済んだ。
- docs/plan/mv-blender-variable-kits.md - 区画や地形で形が変わる MV モデル（木骨以外の住宅・町家・店の家・裏の作業場・水車・風車・橋・修道院）を、Blender で作った部品を CE が区画に合わせて組む方式（住宅キットと同じ）で作り直す設計。対象と今の作り、物ごとの部品と組み方、進め方（V1〜V6）、戻しにくい選択（Blender 化の数え方と採用 ID、陰影、店の奥）と未確定事項

2026-12-29

- docs/plan/ce-building-height-from-model.md - CE の建物の高さは保存せず、モデルから取る方針。高さの違いで箱を描く照合と、高さの保存をやめた結果（H1、2026-12-29）、平面が合わない時の扱い（H2 案）、城壁の塔と門を中間部で伸ばす作り方（H3 案）

2026-12-28

- docs/plan/ce-biome-blender-trees.md - メッシュなし CE の森に出る残りの16樹種（トウヒ・シラカバ・シデ・アカマツ・モミ・ベイスギ・ハンノキ・ナナカマド・カナリアマツ・オリーブ・ナツメヤシ・アンブレラソーン・サクサウール・ギョリュウ・カポック・オオバヒルギ）と、墓地・公園の5樹種（イチイ・イトスギ・コノテガシワ・インドボダイジュ・シダレヤナギ）、果樹3種（リンゴ・セイヨウナシ・プラム）を Blender 版に置き換えた記録。墓地の木が二重に描かれていた不具合の直しと、400 m 以遠の木を Blender 版から自動で作る簡素な殻に替えて全景の描画を速くした記録も含む。作り方、季節の姿、遠景の色合わせ、負荷、残る樹種の順番。
- docs/plan/overstock-investigation-tasks.md - 在庫が余っても作るのを止める仕組みの無い品、または止める基準が大きすぎる品の調査のタスクリスト。止める仕組みを足した品（単品の武具19・亜麻布・木材・大青・火山灰）と、残りの品（ワイン・林檎酒・ほかの染料と果実・陶器・毛の布・鍋・延べ棒・校正の行の無い加工品・日本の品）の計測値、調べること、終わりの条件を記録。
- docs/plan/wine-buyers.md - ワインの在庫が毎年増える問題（[overstock-investigation-tasks.md](overstock-investigation-tasks.md) T1）の計画。需要を市場の全員でなく、産地の外の町の豊かな家・産地の町・葡萄を作る農家・領主の家に分け、払えた分だけ取り、市場へ出す量を売れた量の12か月分までにする案。3年目に農村がほとんど買えていない計測、史料、決めること2つを記録。

2026-12-27

- docs/plan/ce-japanese-seasonal-trees.md - メッシュなし CE に Blender 製の桜（エドヒガン）・楓・銀杏・欅を加え、森と公園の木の組み合わせを選ぶ「植生の地域」（`vegetation`。日本の里山・山地・花と紅葉の名所）を設ける設計と、負荷の計測
- docs/plan/ce-meshless-river-shores.md - メッシュなし CE の3D表示の河原・護岸・堤の設計。勾配・曲がり・橋・道・家との近さと時代で岸の種類と材料を決め、起伏のある町は地形に直接塗り、平地の町は水際の斜面を足す。調べた事実と仮定、残る点。
- docs/plan/timber-town-walls.md - 木の市壁（`wallMaterial: "wood"`）を量塊から Blender の部品に替える設計。人口 500 人未満は丸太の柵、500 人以上は通路・物見櫓・櫓門のある木の壁。型の選び方、材質、部品、残る点。

2026-12-26

- docs/plan/ce-meshless-crop-fields.md - メッシュなし CE の3D表示で、耕地（`landUse`）を立体にする試作の設計。冬作は小麦、春作は短冊ごとに大麦・オーツ麦・ソラマメ、休閑は畝のある土と雑草、枕地は踏まれた草地。Blender の素材、時代別の草丈、距離別の描画、史料と仮定、残る点。
- docs/plan/ce-meshless-forest-floor.md - メッシュなし CE の3D表示の森の地面。鳥瞰では間引いた木の樹冠をその月の木の色で描き、近くでは落ち葉・針葉・土・岩・下草にする。色の決め方、描き方、Blender の素材、`dense` の樹冠を本数を変えずに広げた規則（`forestStand.ts`）。

2026-12-24

- docs/plan/ce-meshless-unwalled-irregular-town.md - メッシュなし CE の市壁のない町（`wall === "none"`）を、円形の敷地からでなく、不揃いな多角形の街区を幹道に沿って丸ごと足して作る設計案。CE mesh-first の市壁なしと TownGeneratorTS を手本に、幹道を先に通して広場を街区の1つにし、縁だけ家を間引く。初版（短冊形区画を幹道沿いに並べる方式）は試作が却下されたので取り下げ、作り直した試作と、却下された案を落とす指標を記録。判断 1〜4 は案 A で確定し、P0〜P5 を実装し、縁の行き止まりの街路を切り詰め、手動の道にした街路の作り直しを直した
- docs/plan/clothing-light-sake-japan.md - 日本（戦国時代）の衣服・灯り・酒の設計書。麻を主にした衣服（1人 約1反）、荏胡麻の油の灯り、米の値段で飲む量が変わる酒（1,000 L に米 約1.4トン）、日本だけの品7つ（酒・苧麻・麻布・麻の衣服・藍・灯明の油・荏胡麻。`goodRoles`）と、後の時代に来たビール（`laterDrinks`）、3枚の計測、農家が町で買い物をしなくなる不具合（`ruralTownNeedPerHead`）の直しを記録。
- docs/plan/iron-production-japan.md - 日本（戦国時代）の鉄の生産の設計書。乱数の鉱床では延べ棒の最大62%が北海道で作られ、中国地方が0だったため、史実の砂鉄の産地13か所に鉱床を置き（`ironSandDistricts`・`ironSandOreTons`）、日本の延べ棒の値段を売れた量でなく在庫の月数で決めた（`ironPricedByStock`）。史料（能登谷 2019 の製鉄遺跡、新井 1999・2000）、3枚の計測（値段が米の約5倍から約3.2倍）、町へ向かう隊商を取り消すと使い終えた材料が在庫に戻る不具合の発見（直した。[town-haul-return-20261225.md](../analytics/town-haul-return-20261225.md)）を記録。
- docs/plan/money-nengu-japan.md - 日本（戦国時代）の貨幣と年貢の設計書。十分の一税をやめ、米の収穫の33%を領主が現物で取る（`landTaxHarvestShare`）。売れない分は村に戻す。1600年ごろまで国の造幣をしない（`mintsFrom`）、金と銀の値、史料（山国荘の本役と加地子、北条氏の田500文、1569年の金銀の法令）、3枚の計測、残っていることを記録。
- docs/plan/salt-iron-fuel-japan.md - 日本（戦国時代）の塩・鉄・燃料の設計書。史料（新井 1999・2000 の鉄の生産量と鉄価、兵庫北関の塩、岩手の1881年の薪炭、西谷 2023 の鍬の値段）、1人の塩10 kg・薪 約0.85 m³、砂鉄の量3倍（`ironSandCapacityFactor`）、延べ棒・塩・薪・木炭の値、3枚の計測、残っていることを記録。
- docs/plan/technology-path-japan.md - 日本の技術史と火薬・銃の解放の設計書。同日、判断 1〜8 を全て案 A で確定し、T0（不具合）・T1（年表の仕組みと火薬の年表）・T2（第1〜5期の技術の年表）・T3（火縄銃・硫黄・硝石・弓兵）・T4（シミュレーション中の伝来、弓兵の持ち替え、硝石の輸入）・T5（作物の収量を約12%上げる校正のやり直し、農家の始まりのお金の不具合の発見）を実装。四圃輪作が日本の収量を約12%底上げしていたことも記録。技術の一覧と時代の区切りは共用し、地域ごとに「何年からどの段階か」の年表（技術の道筋 `technologyPath`）を足す案。日本の地図の計測（1550年に銃兵 約1.9万人、火薬の生産0、日本の文化は20か国中2か国）、Conlan 2010 の傷の記録（1600年に飛び道具の傷の80%が銃）、ヨーロッパの側の不具合4つ、開始の年ごとの兵の数を記録。
- docs/plan/tools-iron-japan.md - 日本（戦国時代）の道具と農具の鉄の設計書。農具を耕地1 ha に年0.4 kg（`farmToolKgPerHectare`、共通0.1）、町の道具を町の1人に年0.3 kg（`townToolsKgPerPerson`、共通0.8）にした。史料（正徳6年の潮江村の農具の表、『農具便利論』の平鍬の重さ、古代の鍬先、西谷 2023）、木炭の値段が上限に張り付いて鉱山が人を減らしていた原因と直し（`pricedByStock`）、砂鉄の産地の能力を3,000トンに戻したこと、3枚の計測、道具の値段が史料より安いことなど残りを記録。
- docs/plan/unused-goods-japan.md - 日本（戦国時代）で使わない品の設計書。羊・豚・毛織物・乳製品・獣脂・肉・革靴・蹄鉄・ぶどう酒などを止め（`JAPAN_UNUSED_GOODS`）、牛を働く牛だけにした（`herds`）。史料（岩元 2023 が引く宣教師クラッセ、1877・1886年の牛馬の数）、3枚の計測（GDP と第1次産業の割合が幅に入り、衣服の供給が約34%減った）、次の段階に渡すことを記録。
- docs/plan/wages-rice-price-japan.md - 日本（戦国時代）の賃金と米の値段の設計書。基準の判断3・5に沿って、`japanSengoku` の賃金の倍率（`wageSubsistenceMultiple`）を7、米の値を1（大麦0.5・小麦0.6・雑穀とそば0.5・大豆0.8）にし、3枚の計測で1日の賃金が玄米 約5.6 kg、米の値段が約1 SP になったこと、費用が値を超える12品、賃金を変えても残る町の食料の不足（近畿が米の代金を払い続けて市場のお金が尽きる）を記録。

2026-12-23

- docs/plan/ce-meshless-mining-town.md - FMG の鉱山の町（`mining_town`）を CE meshless で村でなく鉱山の町として生成する設計書。集落群に `mining_town` を足し、鉱山と炉の人手（`economy.mining`）から竪坑・選鉱場・製錬所・炭小屋の数を出して町の縁の外に並べ、町の店の割合も変える。MV に作業場のモデル4つ（`mining-works.*`）を足す。同日に実装し、`ce:perf` で8つの鉱山の町を確かめた（[ce-meshless-fmg-20261223.md](../analytics/ce-meshless-fmg-20261223.md)）。[mineral-earth-composition.md](mineral-earth-composition.md) の判断 9 の CE と MV の分
- docs/plan/closed-habitat-life-support.md - 閉じた施設で n 人が暮らすための酸素・水・食料・養分・電力・排熱の必要量を NASA の基準値から計算し、Biosphere 2 の不足（畑の面積、光、土の呼吸、コンクリートの CO₂ 吸収）と、備蓄型 luxury bunker の弱点（外気と燃料への依存）を評価する設計書。完全版バイオスフィア（`biosphere`）から循環を外した3等級のバンカー（`hybrid`・`recycling`・`stockpile`）の設備構成を DE でランダム生成する段階 H1 を実装。次は DE の複数階（段階 H2）
- docs/plan/economy-calibration-standard-japan.md - 日本（戦国時代）の経済の校正の基準の設計書。基準の年（1500〜1550年）、場所（京都・奈良）、価値の物差し（1 SP ＝ 玄米465 kg、1 kg ＝ 6文）、合格の幅（0.5〜2倍）、指標（人口・耕地・GDP・米の値段・人夫と大工の賃金ほか）の案と、史料（斎藤・高島 2020、Bassino ほか、水鳥川 2019、歴博の物価データベース）、史料の食い違い、判断 1〜8（全て案 A で確定）を記録。実在地形 `japan` の乾燥・気温・人口の問題（[japan-terrain-climate-20261223.md](../analytics/japan-terrain-climate-20261223.md)）も挙げた。同日、日本列島だけの実在地形 `japan-islands` と、2つ目の雨の季節（`secondRainSeason`）を実装。
- docs/plan/economy-region-profile.md - 経済の校正を地域ごとに分ける設計書。日本の戦国時代の値を足すとヨーロッパの1300年の校正に混ざる経路10（共通の品物の表・需要・作付け、時代別の表、プリセットの戻し漏れ、次の地図への設定の引き継ぎ、資源の配置の乱数、保存した地図の移行、設定の控え）を記録。地図ごとの設定 `economyRegionProfile`（`europe1300`・`japanSengoku`）と差分の表で分ける案、ヨーロッパが変わらないことを確かめる試験 G1〜G4、段階 R0〜R5、判断 1〜8 を記録。同日、判断 1〜8 を全て案 A で確定し、段階 R0（固定値の試験 `europeBaseline.test.ts` と、新しい地図の比較 `npm run economy:baseline`）と R1（設定・保存・読み込みと Generation タブの選択。`japanSengoku` は R4 まで選択肢に出さない）、R2（市場の設定の既定・プリセット・実行環境の鍵・控えを地域ごとに分ける）、R3（1人あたりの需要と作付けを地域ごとに読む）、R4（品物の値・レシピ・日本だけの品・使わない品と、保存した地図の移行を地域ごとに分ける）を実装。鯨と馬の肉の史料（[whale-horse-meat-20261223.md](../analytics/whale-horse-meat-20261223.md)）と、判断 9〜11（全て案 A で確定）を追加。
- docs/plan/population-japan.md - 日本（戦国時代）の人口の設計書。`japan-islands` の人口が目標（約1,430万人）の約0.1倍なのは、食料でなく土地の評点（`rankCells()`）のためであること、地方ごとの割合（鬼頭 1996 と慶長3年の石高）との違い（近畿が約半分、東北が約2倍）、1,000年前の関東の水脈の図と比べて、人の一番多いセルが香取海か利根川・荒川の低湿地の中にあることを記録。地方ごとの人口の表・関東の水域と低湿地・川の点の上限・高地・町・北海道の案と、判断 1〜7（同日、全て案 A で確定・実装・計測し、基準の人口・耕地・収量・1人の生産が幅に入った）
- docs/plan/staple-crops-japan.md - 日本（戦国時代）の主食と作付けの設計書。史料（西谷 2023、水鳥川 2019、『親民鑑月集』の田1町の経営と1反の人数、重松 2022）から、耕地100に対する作付けの表（暖かい地方136・寒い地方109、二毛作を含む）、収量、1人の穀物（約217 kg）、農作業の案を記録。日本の地図は夏と冬の気温の差が半分で約6.4 °C 足りず、東北で稲が育たないことも挙げた。同日、判断 1〜9 を全て案 A で確定し、段階 J0（`seasonalAmplitudeOffsetC`。日本列島の夏と冬の差を実際に合わせる）、J1（`fieldCropping`。二毛作を含む作付けの表と、日本の作物の値）、J2（`grainUse`・`brewingGrains`・`mainStaple`。1人の穀物 約217 kg、米の酒、米で始まる蔵）、J3（`labourDaysPerHectare`。作物ごとの農作業の人日）、J4（`eatsBread`。日本では粉をひかない）、J5（`foodClimateCalibrationJapan.json`。経済を使わない時の収量の日本の表）を実装。

2026-12-22

- docs/plan/bulk-building-materials-1300.md - [castle-valuation-from-materials.md](castle-valuation-from-materials.md) の判断 9（嵩張る建材の値を産地の値段へ下げ、重さで運賃を出す）の設計書。1300年ごろの石（荒石 5〜20 d/t、Vale Royal の石切り 約230 t/人・年）・煉瓦（Hull 1303〜05 の1,000個 約3 s）・粘土・石灰・葦の値段と、町の石積みの量（町の人1人・年 10〜100 kg の見当）を調べた。値だけを下げると、町の石積みの需要（町の人1人・年 約0.7 kg）と石切りの量（12 t/人・年）が史料の1〜2桁少ないために建材がほぼただになる。このため、値（Stone 0.08・Clay 0.01・Brick 0.07・Lime 0.02・Slaked Lime 0.035・Reeds 0.01）、石切りの量、煉瓦の手間、町の人1人・年の石積みの需要（設定 `townMasonryKgPerPerson`）、重さで運賃を出す品（`MEASURED_SLOT_GOODS`）、住宅の評価、保存した地図の扱いを一緒に直す案と、判断 1〜7 を記録。同日、判断 1〜7 を全て案 A で確定し、段階 B1（値・石切りの量 150 t・煉瓦の手間・石工の人数 × 石工1人・年の t による町の石積み・荷の枠・住宅の評価・保存した地図の版 7 の段）を実装。同日、段階 B2 を4枚・36か月で計測し（[bulk-building-materials-20261222.md](../analytics/bulk-building-materials-20261222.md)）、値の小さい品の客の値段が0に丸まって市場の金が NaN になる不具合を直したこと、煉瓦の工房が建設の要る量を見ずに要る量の2〜3%しか作らないこと、石切場の無い町が石を使わず石が余ることを記録し、判断 8〜10 を追加。同日、判断 8〜12 を全て案 A で確定・実装・計測し、煉瓦の需要を町の建設の要る量から出すこと、同じ市場に石切場があれば石を使えること、客の値段を小数4桁で持つこと、農家が要る量だけ粘土を掘ること（`clayPits.ts`）、石切場が在庫の足りない分だけ切ること（`QUARRY_STOCK_MONTHS`）を記録。同日、段階 B3 と、[castle-valuation-from-materials.md](castle-valuation-from-materials.md) の判断 11・13・23 と段階 V3（砦の評価額）を実施。
- docs/plan/ce-meshless-dry-bridge.md - メッシュなし CE で、水の無い堀や谷に架ける橋（陸橋）を、今の橋の型 `VectorBridge` の `riverAnchor` を省略できるようにして表す設計。版は上げず、3D は河川の橋の部品（`createModularBridge`）に谷底の高さを渡して描く。河川を渡ることは検証で禁じる。判断 1〜4 は確定（B・A・A・B）。ce-meshless-natural-fort-terrain.md の段階 N4 として実装済み（2026-12-23）。砦の城門の前の堀の橋と、セゴビアの橋が陸橋になった
- docs/plan/ce-meshless-natural-fort-terrain.md - メッシュなし CE の砦（`fort`）を「平野に城のための山を建てて後から削る」作り方から、「地形モードの仕組みで自然の地形を先に作り、城に向く場所を探し、地形に沿って城と道を置く」作り方へ替える設計案。実在の城18か所・今の砦36枚・地形モード24枚を同じ物差しで測り（`radial` 実在 0.12・砦 0.42、土工なしで勾配 15% 以下の道が通るのは実在 15/15・砦 18/36）、合格の基準にした。順番は地形（N1）→ 城（N2）→ 道（N3）→ 橋（N4）。判断 1〜5 はすべて案 A で確定し、N0（監査 `naturalFortTerrainAudit.cli.test.ts`）と N1（砦の自然の地形 `buildNaturalFortGround`）、N2（城の場所の探索 `findNaturalFortSite`、地面に沿う城 `castle.footing`）、N3（勾配の上限を守る道 `fortRoads.ts` と、保存した1つの高さの列。自然の地形を既定にし、切り替え `fortGround` と前の生成の処理を削除、2026-12-23）を実装
- docs/plan/town-house-valuation-1300.md - 町の家の集落の評価額に労務を足し、砦と同じ数え方に揃える設計書。1300年ごろの家1軒の建築費（小屋£2、York の長屋£5〜6.9、職人の家£10〜15）と労務の割合（約半分）・木の量の史料、標準の家の建材と労務の表、4枚の地図の試算（1軒 約2.6 → 9.5 SP）と、判断 1〜6 の案を記録。城の評価で小麦（123 d）と銀（148 d）の換算が混ざっていることも扱う。同日、判断 1〜6 を全て案 A で確定・実装し、4枚の地図で計測した（[town-house-valuation-20261222.md](../analytics/town-house-valuation-20261222.md)）。
- docs/plan/town-wall-valuation-1300.md - 町の城壁と城塞の評価額を、住宅の値への割増（15%・25%）から、壁の長さ・材料・労務の積み上げに替える設計書。カーナーヴォンの町壁（734 m、約£3,500）による石積みの手間の校正（10人日/m³）、人口1,500人未満の木の柵と土塁、砦の近似式による城塞、4枚の地図の試算（国の合計 1.4〜1.6倍）と、判断 1〜7 の案を記録。同日、判断 1〜7 を全て案 A で確定・実装・計測し（[town-wall-valuation-20261222.md](../analytics/town-wall-valuation-20261222.md)）、CE の城壁との長さの差を判断 8 として追加。FMG から渡した町196か所では見積りの0.81倍（既定）・0.97倍（施設あり）で、2026-12-23 に補正しない（案 B）で確定。

2026-12-21

- docs/plan/mineral-earth-composition.md - [charcoal-value-1300.md](charcoal-value-1300.md) の判断 22 で残した、銅の鉱山と炉が少ない理由を調べ、地図生成（`MineralResourcesModule.generate()`）の鉄と銅の量の比を地球（USGS Mineral Commodity Summaries 2026 の埋蔵量、鉄 : 銅 ＝ 88.8、銀 : 金 ＝ 9.24）に合わせ、実在地形の地図（`options.earthRegion`）に現実の鉱山の位置と推定の埋蔵量を置く設計（設計中）。4枚の地図で鉄 : 銅が 6.5〜20 と地球より銅が多く、銅の鉱床に鉱山が開かない（到達性 0.35、鉄だけの露頭の決まり `openKnownSurfaceDeposits`、鉄でない鉱床に探鉱の手がかりが無い）ことが銅の少ない理由だったこと（[copper-deposits-20261221.md](../analytics/copper-deposits-20261221.md)）、地図ごとの銅の掛け直し・銅の露頭・銀と金・現実の鉱山の表（USGS MRDS と斑岩銅のデータ、中世の鉱山は史料の生産の量から）の案、段階 P1〜P4 と決めること4つを記録。判断 1〜4 を案 A で確定して P1（`applyEarthReserveRatios`、`copperOxideOutcrop`）を実装し、計測で銅の延べ棒が −72% になったこと（[copper-earth-20261221.md](../analytics/copper-earth-20261221.md)）を記録。ユーザーの要望で、大きな鉱山を開く時に鉱床のセルに鉱山の町（`burg.group` の `mining_town`）を作り、道と川の水運でつなぐ設計（§4.5、判断 5〜11、すべて案 A で確定）と実装（`foundMiningTown`、`foundMiningTownsForOperations`、運び賃 `getMineHaul`、近道の小道 `Routes.connectTrail`）、判断 8（市場の中心まで運ぶ）で鉱山の町の鉱山が止まり、判断 10・11（近い町への道筋と駄馬の直線の安い方、遠回りなら小道を敷き直す）で掘るようになった計測（[mining-towns-20261221.md](../analytics/mining-towns-20261221.md)）を記録。鐘と鋳物の青銅の史料（Hong ほか 1996 の14世紀の世界の銅、教区の鐘の数と重さ）から Bronze の下限を町と田舎の1人・年 0.003 kg（`bronzeCastingsKgPerPerson`）にし（判断 12）、鉱山の町の人口に炉の人手を入れ（判断 13、[mining-town-workers-20261222.md](../analytics/mining-town-workers-20261222.md)）、造幣所が銅を買わないようにした（判断 14）計測（[bronze-castings-20261222.md](../analytics/bronze-castings-20261222.md)）を記録。判断 12・14 の後の銀・金の減りが、炉の雇いの重みで銀・金を 1,000分の1 に数えることから来ると調べ、判断 15 を案 C（銀・金の延べ棒は値段で雇う）で実装した計測（[silver-decline-20261222.md](../analytics/silver-decline-20261222.md)）、その後の物価の水準と副産物の鉛の計測（[coinage-price-level-20261222.md](../analytics/coinage-price-level-20261222.md)）、村の教会の鉛を教区の十分の一税で買う判断 16（案 B、`parishLeadKgPerPerson`）とその計測、原料の値段の均しの見直しとして届ける費用の下限を銅・錫・鉛の延べ棒に広げた判断 17 とその計測（[landed-floor-metals-20261222.md](../analytics/landed-floor-metals-20261222.md)）、1300年ごろの金属の産出の比を調べ、地図生成のオプション `mineralDepositMode`（史実・ランダム）を足した判断 18 とその計測（[deposit-mode-20261222.md](../analytics/deposit-mode-20261222.md)）

2026-12-20

- docs/plan/castle-valuation-from-materials.md - CE の城（`CastleKitInput`・`FORT_FACILITY_CATALOG`・参照の城の `VectorCityDocument`）および MV 単体モデル（`ModelMaterialSpec`）から必要な建材量と価値（SP）を算出する設計書（設計確定・V2-1/V2-2 完了：2026-12-20、判断 1〜5 は案 A、判断 6・7 は案 B で確定）。物理的な建材・労務表（層 1：`PhysicalMaterialBill`）と FMG 単位・価値評価層（層 2：`siteSourcedShare`・設定可能な `laborDailyWageSp` 既定 `0.018 SP/人日`）の 2 層に分離し、家具・工具などの内装用資材（`furnishings`）を建材（`structure`）とは別枠で計上、加工対象品・在庫は除外する。V2-1 として `src/buildings/materials/`（`types.ts`・`valuation.ts`・`castleValuation.ts`）と単体テストを実装。V2-2 として `goods-generator.ts` の `Lime`（`0.15`・`Stone: 0.09`）・`Slaked Lime`（`0.25`）・`Ceramics`（`1.5`）・`Reeds`（`0.05`）を是正し、CLI 監査 `castleValuationAudit.cli.test.ts` による参照 23 城（ハーレック 12,600 SP・労務 63%、コンウィ 27,999 SP、ガイヤール 13,862 SP）、コーフ城 Gloriette 独立検証（`fort.officers-hall` 504 SP vs 史料 445 SP）、生成砦の人口・様式別計測と V3 近似式を [castle-valuation-v2-2-20261220.md](../analytics/castle-valuation-v2-2-20261220.md) に記録。MV モデル作製時の作業指示書（[docs/model-viewer-materials-guide.md](../model-viewer-materials-guide.md)）を新設
- docs/plan/charcoal-value-1300.md - 木炭（`Charcoal`）の値が1300年ごろの約50〜90倍で、製錬・鍛冶の木炭の量が史料の1〜2桁少ないことを、値（Wood ＋ 炭焼きの手間で約0.064）と鉄の製錬の量（Byrkeknott 1408〜09年の鉄1 t に木炭約5.3 t）から直す案（判断 14・15 が未定）。2026-12-21、銅（金属1 t に木炭 20〜39 t）・錫（約3 t、1778年）・鉛（木 約1.7 t）・銀（1297年の Devon で鉛の約0.7〜1%）の製錬、鍛冶・青銅の鋳造（中世の値は見つからない）、火薬（割合 75 : 10 : 15 を単位に直しておらず木炭が半分・硝石が約9倍）の史料と、銅・錫・鉛の値段（史料の銅・錫はゲームの約5倍）を §2.3・§2.4 に、案を §4.3 に、判断 16〜20 を §5 に追加し、同日すべて案 A で実施（金属1 t の木炭の表、木炭の値が3の保存した地図は1袋、`Copper Ingot` 35.2・`Bronze` 40.9 と1つのレシピ、火薬のレシピを重さの割合に、`Copper Wire`・`Marine Steam Engine` の値を材料に合わせた）。同日、4枚・36か月で計測し（[metal-charcoal-20261221.md](../analytics/metal-charcoal-20261221.md)）、炉は木炭で止まらず延べ棒も減らなかった一方、Bronze が銅の不足でほぼ作られなくなり、作った品の値段の元が全てのレシピの平均で、市場の高い Bronze を数えて Tools・Cauldrons・Arms・Harnesses・Sculptures の値段が 34〜140% 上がったことを記録し、判断 21・22 を追加し、同日案 A で実施（作った品の値段の元を全ての品で在庫のある組の安い方にした）。計測（[price-basis-20261221.md](../analytics/price-basis-20261221.md)）で鍛冶の品の値段と小さな武具の作る量が判断 16〜20 の前の水準に戻ったことを記録。

2026-12-19

- docs/plan/livestock-salt-shortage.md - [labor-per-good.md](labor-per-good.md) §10.39 の続き。家畜の塩が足りなくても家畜の数・乳・肉が変わらず帳簿に残すだけ、自然の塩は0という今の決まりに対し、ユーザーの考え（足りない時の罰と、塩舐め場などの自然の塩の仕組みが要る。家畜に要ると言われる量は草の塩の上の足し塩ではないか）に沿って設計。史料で、牛の20 kg は古代の足し塩で、体が要る塩の全体（餌の乾物の Na 0.06〜0.10%、馬は体重と汗から）はその約7分の1であること、草の Na が海から10〜20 km で急に減ること、乳を出す牛は1〜3週で塩が尽き乳と体重が減ること、中世イングランドの荘園の会計に家畜の塩の購入が見つからないことをまとめた。モデルの家畜で試算し、今の買う量はどの家畜でも体が要る量を上回り、足りなくなるのは塩が尽きた市場の乳を出す牛と働く馬であると記録。体が要る量と足し塩を分けること、セルごとの自然の塩（海までの距離・乾いた土地・塩舐め場）、餌の不足の「痩せた家畜」と同じ形の塩の借りと乳・肉・馬・産まれる数・売り・死への効き目、設定、段階 S0〜S4、決めること5つを記録

2026-12-18

- docs/plan/ce-meshless-fort-castle-scarp.md - CE meshless の砦（`fort`）で、山の上の城の周りが平らに均されてテーブルマウンテンのように見え、城壁の外に平らな地面が広がって高所の防御の利点が消える問題の設計書（同日、判断 4 点をすべて推した案 A で確定）。独立生成 48 枚の実測で、尖塔（`pinnacle`）以外は城壁の外 10 m の落差が 3 m 未満の所が城壁の 64〜88%、35° 以上の崖までの距離の中央値が 29〜121 m（山岳 76 m）であることを記録し、原因を丸い頂（`rock-mass.crown`、比高の 10% を落差の約 3.2 倍の幅で全周に付ける）・崖縁の伸ばす向きと段の背骨の食い違い・段を載せる扇形の面・メサの 1.8 倍の崖縁・城壁が決まった後に山を見直す処理が無いことと特定。山を城に合わせる方針で、手当て A（丸い頂を段を載せる面だけにする `crown.cliffRunMeters`、崖縁を背骨に沿わせる、メサを城に合わせて縮める）と、手当て B（外周の城壁の足元の高さから犬走り・切岸の面・切岸の下の斜面を決め、裾 `toeMeters` で止める削るだけの新しい土工 `scarp`、城門の前の除外区間、尾根続きの側の堀切）、合成の順・水辺・描画・計測・段階 K0〜K5 を定める。城門へ続く道の上下の振れは別の設計書で扱うとし、分かっていることを §13 に記録。同日、K0 として監査 `fortCastleScarpAudit.cli.test.ts` で独立生成の砦 60 枚の城壁の外の地面と登城路の高さを測り、城壁の線から測ると外 10 m が 3 m 未満しか下がらない所が組ごとに 75〜96%、外 10 m の地面が城の床より高い所（段の床が山の頂に掘り込まれる形、§3.5 として追加）が 15〜51%、逆に 5 m 以上登る登城路が 59 枚中 16 枚であることを §14 と [ce-meshless-fort-castle-scarp-k0-20261218.md](../analytics/ce-meshless-fort-castle-scarp-k0-20261218.md) に記録。同日、K1 として岩体の丸い頂を崖の面で幅 6 m に縮め（`crown.cliffRunMeters`、保存した地図は今までと同じ式）、段状の城の崖縁を背骨に沿わせ、`mesa` の崖縁を城に合わせて縮め、崖までの距離が山岳 88 → 57 m・`mesa` 135 → 48 m に縮んだ一方、城壁のすぐ外 10〜20 m の平らな地面は残り切岸で落とす必要があることを §15 と [ce-meshless-fort-castle-scarp-k1-20261218.md](../analytics/ce-meshless-fort-castle-scarp-k1-20261218.md) に記録。同日、K2 として切岸の土工（`kind: "scarp"`）の型、高さ（`terrain/scarp.ts` の `scarpHeight`：犬走り・面・下の斜面、裾・除外区間・水面の下限、格子の索引）、段の床・盛土の後で路盤整形の前に掛ける合成の順、文書の検証（`validScarp`）、段階ごとの値 `CASTLE_SCARP_SPECS` を入れ、単体の検査 7 件とともに §16 に記録（生成への組み込みは K3）。同日、K3 として切岸と堀切を生成に組み込み（`generation/castleScarp.ts` の `planCastleScarp`・`layCastleScarp`、`layVectorCastleWorks` で路盤整形の前に置き、城の作り直しでも置き直す）、裾の決め方・登城路に沿う除外区間・入隅で近くの城壁の形をすべて掛けること・堀切を城の内側に入れないことを設計から改め、独立生成 59 枚で城壁の外 10 m が 3 m 未満しか下がらない城壁が組の中央値 0〜2%、崖までの距離 4 m、城壁の内側の変化と検証・水辺・城門アプローチの違反 0 になった一方、生成時間（−3〜+25%）と削る深さ（山岳の中央値 65 m）が残ったことを §17 と [ce-meshless-fort-castle-scarp-k3-20261218.md](../analytics/ce-meshless-fort-castle-scarp-k3-20261218.md) に記録
- docs/plan/ce-meshless-fort-scattered-castle.md - [ce-meshless-fort-site-and-terrain-redesign.md](ce-meshless-fort-site-and-terrain-redesign.md) §9.4 の段階 N4（散らばった城）の設計書（同日、判断 4 点を推した案 A で確定）。城の構成要素が外周の城壁（`steppedCastleCurtain`）1 本の区画の中にしか置けず、登城路（`strongholdAscentRoute`）が門も囲いも無い 1 本の道である今の形に対し、ホッホオスターヴィッツ城を理想像として、主城（頂の主郭と段）は今の城壁 1 本のまま、その外の登城路沿いに出郭（`CastleOutpost`：関門 `gate`・小郭 `ward`・物見塔 `tower`）を置いて登城路が順にくぐる形を定める。対象の城と登城路の守る区間、段階別の数と間隔、乱数を使わない候補探索（`planCastleOutposts`：関門は道の両側の地面の差と袖壁の端、小郭は道の勾配が緩い区間の床）、`platform` の土工（`feature:castle:outpost:<k>:<kind>`）としての保存と城の作り直しでの置き直し、路盤整形（`gradeCastleApproach`）を床に合わせる規則、文書の城壁・城門・CS の取り込みを変えない契約と水辺の城壁の規則の当て方、3D・2D の描画、計測の指標、段階 N4-0〜N4-4 を記録。同日、N4-0 として候補探索（`castleOutposts.ts`）と監査 `fortOutpostN4Audit.cli.test.ts` で独立生成の砦 44 枚の登城路を測り、関門を石段の踊り場に置けるようにする・小郭を先に選ぶ・道の高さを路盤整形の後で読むの 3 点を改めて、急な区間を除く山岳 10 / 11 で関門・小郭が 2 以上、高地 13 / 13 で 1 以上になったことと、39 枚中 15 枚では城門の下の登城路が石段より急に落ちて出郭では直らないことを [ce-meshless-fort-scattered-castle-n4-0-20261218.md](../analytics/ce-meshless-fort-scattered-castle-n4-0-20261218.md) に記録。同日、N4-1 として出郭の型（`CastleOutpost`）・id・`platform` の土工としての保存と読込・文書の検証（`castleOutpostProblems`）・キャッシュの鍵を入れ、§12 に記録。同日、N4-2 として出郭を生成に組み込み（`layCastleOutposts`：路盤整形 → 計画 → 床 → 床に合わせた路盤整形 → 仕上がりの地面で床が水平かの確認）、除外（`castleOutpostReserve`）を地物の予約に入れ、探索を 35〜50 ms に縮め、段状の城の作り直しが `offset-split` で止まる不具合を直して、独立生成の 44 枚で §8 の基準（描画以外）をすべて満たしたことを §13 と [ce-meshless-fort-scattered-castle-n4-2-20261218.md](../analytics/ce-meshless-fort-scattered-castle-n4-2-20261218.md) に記録
- docs/plan/ce-meshless-real-castle-references.md - CE meshless で自然な砦・城を生成するため、ヨーロッパ〜中東の実在の城の周りの地形を公開の標高データから写した参照の城の保存データを作る設計書。2026-12-18 にウェブで確かめた各国の DEM の規約（イングランド・ウェールズの OGL、フランス IGN LiDAR HD の Etalab 2.0、オランダ AHN4 の CC0、スペイン PNOA の CC BY 4.0、バイエルン・ザクセン・テューリンゲンの DGM1、チェコ DMR 5G、中東を覆う Copernicus GLO-30）と使わないもの（FABDEM、TanDEM-X、OSM の形）を記録。地形は既存の格子の部品（`VectorReliefLatticePart`）1枚、城は手で描いた壁の道（`role: "wall"`）と押し出しの配置（`display.provenance: "massing"`）で低品質に描き、平面と高さは LiDAR の DSM − DTM から取る。立地の型（`FortTerrainArchetype`）ごとの城の候補（ケリビュス城・エディンバラ城・ケーニヒシュタイン要塞・ガイヤール城・ブルタングなど、中東はクラック・デ・シュヴァリエなど）、取得と変換のスクリプト `bakeCastleReference.mjs`（案）、監査 `fortCastleScarpAudit` と同じ指標で生成と比べる手順、段階 R0〜R5 を定める。同日、判断 4 点をすべて推す案 A で確定し、R0 として規約を確かめ直した（ウェールズは今は全て OGL、Copernicus GLO-30 は全文を読み第7条に賠償の条項と第6条の出典・免責の文の義務があることと地表面であること、スコットランド Phase 5 は OGL v3 で AWS から取れること）。対象の城を16か所（ヨーロッパ12、中東4。`cuesta-crest` はビーストン城）に決め、座標・図枠・タイルを §6 に、取得を試した結果（IGN WMS-R・PDOK WCS・swisstopo STAC・AWS S3 は取れ、EA の WCS は 429）と R1 で決めること（`geotiff` の依存、EA とザクセンの取得方法）を §11 に記録。2026-12-19、R1 として取得と変換のスクリプト `scripts/bakeCastleReference.mts`（IGN WMS-R・PDOK WCS、`geotiff` を追加）と城の一覧 `src/city-editor/data/references/castles/index.json` を作り、ガイヤール城とブルタングの 601 × 601 点の参照の保存データ（1.75 MB・1.37 MB）を CE で開いて元の DTM と向き・位置が合うことを確かめ、起伏の検証の格子の上限を `MAX_RELIEF_LATTICE_POINTS`（640 × 640）に上げたことと、EA・ザクセンの取得が R3 に残ることを §11 に記録。同日、R2 として部品の置き方 `scripts/castleReferenceParts.mts` と城ごとの `<id>.parts.json` を足した。LiDAR の無反射と水面の高さから水域、手でなぞった幕壁・門・押し出し、AHN の穴から家を作る。ガイヤール城（セーヌ川、幕壁3・門3・押し出し3）とブルタング（水堀7水域、家287軒、土の塁は地形のまま）を城の水辺の規約の違反 0 で焼き、CE の 3D で確かめ、3D の地面の段々を R4 前の課題として §11 に記録。同日、R3 として取得の方法（スコットランド・ウェールズの COG、swisstopo の STAC、EA のタイルサービス）、BNG・LV95 の座標の変換、平らな DSM から家を取る `planar-roofs` を足し、ケリビュス城・ペイルペルテューズ城・エディンバラ城・ベッリンツォーナ・コーフ城・バンバラ城・ハーレック城・ボディアム城・ビーストン城を焼いて計11か所（13 MB）にしたこと、ザクセンの配信が応答せずケーニヒシュタイン要塞を保留したこと、CE が手で描いた壁にも塔を立てて押し出しの塔と二重になることを §11 に記録。同日、3D の地面の段々の原因を調べ、`renderData.ts` で 1 m に細かくしたセルが隣と頂点を共有せず法線と色が 4 m 角で途切れること（四角い継ぎはぎ）と、自然の斜面でもいつも低い方の対角線を選ぶこと（鋸歯）の2つであることを、細かくしない描き方と中心の高さで対角線を選ぶ描き方で確かめ、手当ての案4つとともに §11 に記録。同日、案1〜3を `renderData.ts` に入れ（細かくしたセルの頂点を隣・基本の格子と共有、細かくしたセルを 1 m の自然の傾きで着色、切土に触れないセルは中心の高さに近い対角線）、細かい高さの共有と対角線の中心の求め方で描画のデータ作りの時間を元と同程度か短くし（生成した砦で 1,438 → 1,009 ms）、継ぎはぎと鋸歯が消えたことを Chrome で確かめたことを §11 に記録。同日、旅行誌の記事の26城を規約と取得の方法で A〜C に分けて §6.3 に記録し（A はコンウィ城、B はホーエンツォレルン城・ホーエンヴェルフェン城・ボイニツェ城など8件で順に足す）、コンウィ城を町の城壁と河口込みで焼き、壁の上と塔の屋根を家と読まないよう家の取り方を直したことを §11 に記録。同日、LGL Baden-Württemberg の Open GeoData（DGM1 の XYZ と DOM1 の GeoTIFF、2 km タイル、dl-de/by-2-0）の取得の方法 `lgl-bw` を足し、ホーエンツォレルン城（`pinnacle`、稜堡の幕壁と棟の押し出し）を焼いたことを §3.1・§6.1・§6.3・§11 に記録。同日、BEV の配信に届かないためザルツブルク州の ALS DGM・DOM 1 m（CC BY 4.0、市町村ごとの約 950 MB の zip、MGI / GK M31）の取得の方法 `salzburg-als`（範囲の並列読み出し `cachedParallel`、座標の変換 `mgiM31`）を足し、ホーエンヴェルフェン城（`mountain-pass`、2重の幕壁）を焼いたことを §3.1・§6.1・§6.3・§11 に記録。同日、スロバキア ÚGKK SR の ALS 第2周期 DMR 6.0・DMP 2.0（0.5 m、CC BY 4.0、ロットごとの zip）の中の GeoTIFF だけを ZIP64 の中央ディレクトリから範囲の並列読み出しで取る取得の方法 `slovakia-als` を足し、ボイニツェ城（`summit-crag`、2重の幕壁と棟の押し出し）を焼いたことを §3.1・§6.1・§6.3・§11 に記録。同日、スロベニア GURS の CLSS 2023–2025 の DMR・DMP（0.5 m の格子の LAZ、CC BY 4.0）を `laz-perf` で読む取得の方法 `slovenia-clss` を足し、図枠の端まで続く湖が水にならない不具合を直して、ブレッド城（`escarpment-edge`、湖と崖の上の城）を焼いたことを §3.1・§6.1・§6.3・§11 に記録。2026-12-22、グアイタの塔（サンマリノ）は 1 m 級のデータが領内に無く中止し、セゴビアのアルカサルを IGN の MDT05（5 m、CC BY 4.0、WCS の ArcGrid）の取得の方法 `ign-es-mdt05` で、旧市街の全体が入る 2,000 m の図枠・5 m 間隔で試作し、市壁（約 3,030 m）と前庭の擁壁・門5・城の棟を IGN の航空写真 PNOA（CC BY 4.0）からなぞり、地形は変えずに橋と中庭を前庭の高さの構造物として建てたこと（`topElevationMeters`、高さは推定）を §3.1・§6.1・§6.3・§11 に記録
- docs/plan/ce-meshless-terrain-mode.md - CE meshless の `GENERATE` ウィンドウに `Generation mode: Terrain`（`GenerationSettings.mode`: `"terrain"`）を追加する設計書（同日、判断 5 点をすべて推奨案 A で確定）。集落群（`SettlementGroup`）を「建造物付きの Terrain」と位置づけ、従来の「地形無しで河川を先に固定し後から 1:6 の谷や岸で削る」順序を反転し、FMG 方式の heightmap（標準 `129×129` `VectorReliefLatticePart`、共通化 `heightmapEngine.ts`）を先に生成・侵食して低い溝や窪みから海・湖・蛇行河川を導出する `heightmapHydrology.ts` と、`VectorRelief` の `channelMode: "follow-heightmap"`・`shoreMode: "heightmap-level"`・`waterLevels` による崖と谷壁の保全、4 カテゴリ 12 種の地形アーキタイプ（`alluvial-plain`・`rolling-hills`・`river-confluence`・`omega-meander`［Ω 字曲流と中央高台］・`deep-gorge`・`lakeside`・`escarpment-cliff`・`isolated-crag`・`mountain-range`・`coastal-pass`［テルモピュライ型の海岸隘路］・`mountain-pass`・`coastal-headland`）、集落群適性マトリクス、3D 崖細分の一般化、`GENERATE` ウィンドウ UI 統合、計測指標と Phase T0〜T5、将来の手動地形編集・手動城郭配置ロードマップを記録。同日、Phase T0 として型定義・バリデーション、`heightmapEngine.ts` 抽出（新規 6 プリミティブ・MFD/マスク侵食・`129×129` ビルダー）、`fortTerrain.ts` 互換整理、`coast.ts` / `terrain.ts` の `follow-heightmap` / `heightmap-level` 対応を実装し、関連テスト 6 ファイル 47 件と `npm run lint` を全通過したことを §11 に記録。同日、Phase T1 として `heightmapHydrology.ts`（パディング付き Marching Squares による海・湖＋中島ポリゴン抽出、`minDepressionDepthMeters` による高地窪地湖検出、Barnes Priority-Flood と自然集水・DP 谷底吸着・非逆流 `sill` 流出の 3 モード河川導出、`WidthStation` 付き 3 次ベジェ `VectorPath` 生成、`pathSurface`・`validateVectorDocument` 保証）と単体テスト `heightmapHydrology.test.ts` を実装し、関連テスト 4 ファイル 39 件と `npm run lint` を全通過したことを §12 に記録。同日、Phase T2 として全 12 種アーキタイプ設計図（`terrainArchetypes.ts`：テルモピュライ型 `coastal-pass` の侵食マスク・高度帯保全含む）、Terrain モード生成器（`terrainGeneration.ts`：単独生成＋FMG 129×129 補間アップサンプリング＋気候連動・急崖/水域除外森林パッチ・`extractSteepSlopePolygons`）、`dispatch.ts` / `vectorGenerationWorkerClient.ts` / `editorCity.ts`（`vectorTerrainRequest`）統合、および `terrainGeneration.test.ts`（12 種 × 3 シード＝36 通り・形態特性・水系/森林/FMG 切替）を実装し、関連テスト 5 ファイル 38 件と `npm run lint` を全通過したことを §13 に記録。同日、Phase T3 として `renderData.ts` の自然崖（`rock-mass` なし）1 m 級 3D 細分一般化（`NATURAL_CLIFF_CELL_GRADE`・上限 `4000` セル）と自然崖ケバ `naturalCliffHachures`・等高線切替 `niceTerrainContourInterval`（`2/5/10/20 m`）および水域上の等高線除外、`documentSvg.ts` の計曲線（5 倍間隔・`data-vector-contour-index="true"`）描き分け、`heightmapHydrology.ts` の河川リボン頂点上限保護を実装し、新設 `renderData.terrain.test.ts` を含む関連テスト 4 ファイル 20 件と `npm run lint` を全通過したことを §14 に記録。同日、Phase T4 として `editors.en.json` / `editors.ja.json` 多言語キー追加、`VectorGenerationPanel.ts` への `Settlement` / `Terrain` モード切替・`terrainType` / `terrainReliefClass`・`Generate terrain` 統合、`VectorCitySettingsPanel.ts` への Terrain 専用 7 設定・`Relief scale` / `forest` 連動・集落用設定の無効化、`VectorEditorPage.ts` の `Walls` タブ隠蔽と `Terrain` タブ自動選択、`settingSupport.ts` と `ce-meshless-parity.json` の `mode` パリティ更新（`equivalent` / `T4`）を実装し、`VectorGenerationPanel.test.ts`・`VectorCitySettingsPanel.test.ts`・`settingSupport.test.ts`・`editorMessages.test.ts`（4 ファイル 39 テスト）と `npm run lint`（`lint:i18n` 含む）を全通過したことを §15 に記録
- docs/plan/ce-meshless-terrain-sculpting.md - [ce-meshless-terrain-mode.md](ce-meshless-terrain-mode.md) §9 の第 2 段階（手動起伏調整・地形スカルプト）の設計書（同日、判断 1〜4 を確定）。2D SVG の Canvas 化やライブ編集を行わず **3D ビュー直接スカルプト専用**（2D から開始時は自動 3D 切替＋真上視点ボタン、ドラッグ中 `< 8 ms` 局所頂点パッチ＋確定時フル再構築）とし、meshless 全文書共通の `129×129` `VectorReliefLatticePart` 編集（平坦文書は新設、複合軟質パーツは統合、`rock-mass` は保護＋明示ベイク、確定時 `0.1 m` 丸め・1 ストローク = 1 Undo）、7 種ブラシ（`raise`・`lower`・`smooth`・`flatten`・`steep`・`erode`・`ramp`）、`VectorRelief` の `waterSources`（`VectorWaterSource`：流量 `discharge` に応じた最小ヒープ Fill-Spill 水収支シミュレーションで少水量時は蒸発平衡の閉鎖湖、大水量時は `sill` 溢水から川幅拡幅付き流出河川を連鎖形成）と `floodLevelMeters`（指定標高以下水没＋3D 半透明水位プレビュー）、水源未配置時の `retrace-existing` / `drainage` / `keep-rivers`（手動・固定河川 100% 保護、都市文書は制限）、森林追従、`coastal-pass` 境界自然化、`TOOLS > Terrain` タブ統合と排他調停、計測指標と Phase S0〜S4 を記録。同日、Phase S0 として `terrainGeneration.ts` の `classifyReliefRange` / `applyTerrainWoodland` 公開、`terrainSculpt.ts`（7 種ブラシ・ストローク補間・減衰 3 種・水域保護・全 meshless 文書共通 `129×129` 格子抽出/統合/確定・`rock-mass` 保護＆ベイク・全体平滑/侵食）と単体テスト `terrainSculpt.test.ts`（10 件）を実装し、関連テスト 3 ファイル 26 件と `npm run lint` を全通過したことを §11 に記録。同日、Phase S1 として `VectorRelief` 型・バリデーション拡張（`VectorWaterSource`・`waterSources`・`floodLevelMeters`）、`heightmapHydrology.ts` のセルマスク抽出・中心線河川化ヘルパ公開、`terrainHydrology.ts`（3 パス収束 Fill-Spill 水源シミュレーション・指定標高水没・4 モード統合水系再計算・手動/固定河川保護・都市文書保護・森林再計算）、`coastal-pass` の `smoothstep` 境界自然化、および単体テスト `terrainHydrology.test.ts`（7 件）を実装し、関連テスト 6 ファイル 50 件と `npm run lint` を全通過したことを §12 に記録。同日、Phase S2 として `sculptPreview.ts`（影響 BBox 局所頂点/法線/色パッチ・48 分割ブラシリング＋`plateau`/`ramp`・クリック選択可能な水源ピン＆波紋・水没基準面プレビュー・平坦ライブメッシュ）、`scene3d.ts`（`hasReliefTerrain` 付与）、`view3d.ts`（左ドラッグスカルプト＋`Alt`/右/中カメラ共存・`frameTopDown`）、`VectorPresentationPanel.ts`（`ensure3dView` 等の橋渡し API）、および単体テスト `sculptPreview.test.ts`（3 件）を実装し、関連テスト 5 ファイル 25 件と `npm run lint` を全通過したことを §13 に記録。同日、Phase S3 として `editors.en.json` / `editors.ja.json` 多言語キー追加、`VectorTerrainSculptPanel.ts`（2D→3D 自動切替・7 種ブラシ・水源配置/流量/削除・指定標高水没リアルタイムプレビュー・水系/森林再計算・全体補助操作・`[`/`]`/`Esc` ショートカット・`1 ストローク = 1 Undo`）、`VectorObjectPanel.ts` / `VectorLandmarkPanel.ts` / `VectorEditorPage.ts`（`TOOLS > Terrain` タブ追加とツール間排他調停）、および単体テスト `VectorTerrainSculptPanel.test.ts`（6 件）を実装し、関連テスト 5 ファイル 47 件と `npm run lint`（`lint:i18n` 0 件含む）を全通過したことを §14 に記録。同日、Phase S4 として結合監査 `terrainSculptAudit.test.ts`（ダブ平均 `0.068 ms`・3D 頂点パッチ平均 `3.755 ms`／最大 `6.562 ms`・Fill-Spill 最大 `6.92 ms`・水系再計算中央 `84.71 ms`・谷底誤差 `0.040 m`・手動/固定河川 100% 保持）、`terrainHydrology.ts` の TS2367 型修正、Playwright Chrome 3D 検証で発覚した `sculptPreview.ts` の WebGPU 非対応 `THREE.LineLoop` → 閉じた `THREE.Line` 修正、実ブラウザ 3D/2D 通し目視検証（`consoleErrors: []`・Fill-Spill `0 rivers, 1 lakes`→`1 rivers, 2 lakes`・水位面 `32 m`・2D SVG 輪郭 `851` 本同期）、関連 Vitest 8 ファイル 43 件および `npm run lint` 全通過を確認し、Phase S0〜S4 全工程完了を §15 に記録

2026-12-17

- docs/plan/labor-per-good.md - [town-employment-and-poor.md](town-employment-and-poor.md) §7.3 N2。町の職人の品の1ロットの労働を1品・1 kg あたりの人日に直して一覧にし（`scripts/auditLaborPerLot.mts`）、職人とサービス業の作業の速さ・受ける回数の史料と比べた。蹄鉄・釘・鍋・白鑞の手間が史料の約7〜19倍遅く道具は速いこと、紡ぎの手間がどの品にも無いこと、サービス業は1日の量の史料が無く回数と値段だけが分かることを記録し、決めることを挙げた

2026-12-16

- docs/plan/ce-meshless-fort-site-and-terrain-redesign.md - CE meshless の砦（`fort`）保存データ（`temp/001.debug/1216/ce-vector-20261216-205401.json`）の 3D 鳥瞰図で発覚した 3 つの構造的不具合（①都市用の巨大円形ドメイン `site.domain`［半径 298.4 m］・原点ハブ `node:9`・放射状 `auto-road` による山腹の道路網と城の端部追いやり、②`rock-mass.access[2]` の未接続つづら折り `switchbackLine` による南斜面の巨大な 4 本の切れ込み、③`fortCompound` / `layCampStreets` による急斜面への軍営小道・建物配置）を解析し、`fort` の敷地・中心配置・地形生成を再設計する計画書（設計確定・判断 1〜4 確定。UI 再構成を先行実施後に着手）。城（主郭 `castlePoint`）を地図中心 `[0, 0]` 付近に据えて `covers()` 制約を撤廃し、都市の円形下書き（`site.domain` / `compound-support` / `landUse`）と原点収束 `auto-road` を廃止して山麓街道（`foothillHub`）＋登城路 1 本へ再編、`rock-mass.access` への事前つづら折り刻印を廃止して確定した登城路にのみ最小限の路盤整形を行う方式、`fort` 選択時の FMG 人口上限（`FORT_MAX_POPULATION = 1000`）適合と軍営の急斜面禁止（勾配 15% 超除外）、計測指標 5 種と Phase R0〜R5、[ce-meshless-fort-stepped-castle.md](ce-meshless-fort-stepped-castle.md) P5 との連携を定める
- docs/plan/ce-meshless-ui-panel-reorganization.md - CE meshless（`VectorEditorPage.ts`）が mesh-first（`CityEditorPage.ts`）のフローティングウィンドウ基盤（`.ce-panel`）を使わず、幅 310px の単一 `<aside>` にファイル保存・生成・都市設定・選択情報・オブジェクト配置など 15 以上の UI を無秩序に縦積みし、生成操作でも上下往復を強いている問題を解消する UI 再構成設計書（設計案・判断 3 点確認待ち。砦再設計に先行実施）。`floatingWindow` の共通モジュール抽出、画面全体ビューポート化と mesh-first 準拠の 6 ウィンドウ（`GENERATE`・`DOCUMENT`・`TOOLS`・`INSPECTOR`・`OBJECTS`・`HISTORY`）への責務分離、`GENERATE` 最上部への主要項目（生成ボタン・`Settlement group`・`Target population`・`Seed`）集約と `fort` 人口上限連動、`Settlement group` 重複解消、選択種別に応じたコンテキスト型 `INSPECTOR`、Phase U0〜U4 を定める

2026-12-15

- docs/plan/ce-meshless-fort-stepped-castle.md - CE meshless の砦（`fort`）の城を 1 枚の平面（区画の高さ `baseMeters` と平場 `platform` が 1 つ）で建てるため、比高の高低差のすべてを城の外の登城路が受け持ち、登り口の尾が地図の端で切れると城が岩体から外れる（[ce-meshless-fort-steep-stronghold-relief.md](ce-meshless-fort-steep-stronghold-relief.md) §23 の残った不具合 1）課題に対し、城を立体で構築する設計書（設計確定・未実装）。頂部から城門へ下る背骨（`CastleSpine`）に沿って並ぶ段（`CastleTier`：主郭・二の郭・外郭・門郭の 1〜7 段、擁壁で接する段の差 2.5〜12 m、翼壁で囲む通路でつなぐ段の差 40 m まで）、構成要素ごとの土台（`CastleFoundation`：岩の切り出し・切り土・基壇・擁壁、切り土 3〜8 m・盛り土 10〜14 m まで）、段の間の通り道（`CastleTierLink`：坂・石段・門の通路）、段違い・傾斜の城壁と翼壁、`platform` の土工としての段の保存と `face` の追加、背骨の向きの規則 `gateReachable` と「門郭を下げる → 背骨を曲げる → 石段 → 段階を下げる」の順で城を斜面の下へ延ばす不具合 1 の直し方、3D の基壇・擁壁・石段の部品と 2D の描き方、計測の指標、段階 P0〜P6 と判断 4 点（2026-12-15 に推した案で確定）、外部レビューの反映（土工の合成順・城の型の変更で段を残す・胸壁の向き・`frameScale` 不変の判定など）を定める。S 設計の §9 を置き換える。同日、P0 として S 設計 H6 の監査 `fortReliefH6Audit.cli.test.ts` に §11 の指標（`tierCount`・`castleInnerClimbMeters`・`castleOuterClimbMeters`・`maxTierStepMeters`・`maxFoundationMeters`・`summitAreaShare`・`castleRenderFloats` など）を足して今の平面の城の 114 本を測り、高地 36 本・山岳 37 本全件で段の数が基準に届かないこと、基壇・擁壁の上限を超える 48 本はすべて部品の裾が原因であること、城の土台の外面が 14 m を超える 21 本が川・海・FMG の地形だけで起きることを [ce-meshless-fort-stepped-castle-p0-20261215.md](../analytics/ce-meshless-fort-stepped-castle-p0-20261215.md) に記録。同日、P1 として段の型と規則（`castleTiers.ts` の `CastleTier`・`tierFloor`・`tierBed`・`splitTierRange`・`tierStepKind`・`foundationHeightMeters`、段の id `feature:castle:tier:<n>:<role>`、下の段から入れる保存と読込）、`platform` の `face`、段の検査（`castleTierProblems`：id・順・役割・重なり・0.05 m を超える隙間）、城の作り直しで段を残す処理とキャッシュの鍵を入れ、土台の高さを部品の足元から数える（裾は数えない）と決めて、上限を超える例が 48 本から 6 本（すべて FMG）になったことを [ce-meshless-fort-stepped-castle-p1-20261215.md](../analytics/ce-meshless-fort-stepped-castle-p1-20261215.md) に記録。同日、P2 として段の計画 `planCastleTiers`（背骨に沿って 2.5〜12 m の段差で段を足し、床が成り立たない所は通路でつなぐ）と構成要素の配置 `placeCastleComponents` を `castleTierPlan.ts` に入れ、監査で今の城に試しに段を足して、山岳 37 本のうち 35 本で 3 段ができ、全本で建物がすべて床に収まったこと（生成への組み込みは城壁と一緒に P3 へ移した）と、川・海の地形で城の床が岩体の頂部より低くなるのは海岸の仕上げ（`coast.shape`）と川の谷の岸が岩体を削るためであることを [ce-meshless-fort-stepped-castle-p2-20261215.md](../analytics/ce-meshless-fort-stepped-castle-p2-20261215.md) に記録。同日、P3 として段の計画を区画の選定に組み込み（段を城の `platform` として保存、外周の城壁を段の床の外形の和に、城門を最も低い段に、3D で段ごとに区切った城壁と境の塔・胸壁・石段、施設を段の床に置き直し）、114 本のうち 66 本が段の上に建ち、生成エラー・文書の検証・城門アプローチ・水中の城壁の違反がすべて 0 件だったことと、山岳で 3 段になったのは 10 本で P4 で主郭を小さくして直すことを [ce-meshless-fort-stepped-castle-p3-20261215.md](../analytics/ce-meshless-fort-stepped-castle-p3-20261215.md) に記録
- docs/plan/per-person-needs.md - [town-employment-and-poor.md](town-employment-and-poor.md) §7.3 N1。雇用を需要から積み上げるための、1人あたりの必要量の一覧。食べ物・飲み物・衣服・住まいと燃料・灯り・家の道具の今の量、誰の分か（町・市場の全員）、変わり方（気候・地域・豊かさ、年代は経済の設定のひな形）、作る・扱う人、定数と設定の場所を表にした。必要量が十数か所に分かれ単位と範囲がそろわないこと、町のエール・パン・衣服の量が町の職人の手間に結び付いていないことを記録し、欠けている必要量（家具・木の器・繕い・生の魚・洗濯・運び・奉公・聖職など）と確かめる史料を挙げた。§5・§6 で史料を調べ、§7 で決め方（家の持ち物は在庫 ÷ 耐用年数、衣服・靴の基準と子ども・貧しい家の割り引き、サービス業の扱う量の3つの道、年代で切り替えるのは肉だけ）を決めた（2026-12-17）
- docs/plan/town-employment-and-poor.md - [town-purse-intra-month.md](town-purse-intra-month.md) P5 の続き。町の職人の人手の使われ方から失業率を求め、税を払わずエールを飲まない貧しい家の割合を出す仕組みの計画。今の人手・サービス業・家計の決まりと、表示用の就業の帳簿の単位が混ざっていることを記録。史料（1381年の人頭税の職業、奉公人の割合、日雇いの働く日数、都市の貧しい家の割合、エールと所得）をまとめ、作業 E1（町の就業の帳簿）・E2（就業者と失業者を史料に合わせる）・E3（貧しい家の割合）・E4（エールと所得）を記録（計画中）

2026-12-14

- docs/plan/ce-meshless-fort-steep-stronghold-relief.md - CE meshless の砦（`fort`）の要害地形（`fortStrongholdRelief`）が丘陵程度のなだらかな地形しか作らない原因（アーキタイプの山の高さ 30〜54 m、格子ごとに高低差を 110 m へ縮める `FORT_STRONGHOLD_MAX_TOTAL_RELIEF_METERS`、`Relief scale` を弱める係数 0.65、約 19 m 間隔の格子と熱侵食、勾配 14% の登り口必須と麓までの高低差 14〜46 m を好む探索、未使用の 80 m 上限、地形を作ってから地点を探す順序）を実測とともに記録し、城の位置・頂部の高さ・断崖と登り口の方位を先に決める要害の設計図（`StrongholdBlueprint`）、柔らかい格子に重ねて `max` で合成する岩体の部品（`rock-mass`）、比高の段階（`FortReliefClass`：丘・高地・山岳、城の比高の基準 25〜320 m）、新しいアーキタイプ 4 種（`crag-and-tail`・`cuesta-crest`・`mesa`・`pinnacle`）、車道・騾馬道・石段を組み合わせる登城路と予算、崖縁に沿う城壁・段丘の複郭・門前台地の軍営、3D の崖の細分と 2D の崖記号、計測の指標と合格基準、段階 H0〜H6 と確定待ちの判断 6 点を定める設計書（未実装）。[ce-meshless-fort-stronghold-terrain.md](ce-meshless-fort-stronghold-terrain.md) の §4.4・§4.6・§5.2・§5.3 を置き換える
- docs/plan/ce-meshless-fort-stronghold-terrain.md - CE meshless のデフォルト設定から集落群 `fort`（`settlementGroup === "fort"`）を生成する際、`settingsRelief()` が `undefined` を返し `applyCastleSiteLandform()` が城の直下だけ局所丘を後付けするため周辺が平地・緩斜面になる課題に対し、因果を「広域要害地形 → 要害地点探索 → 麓街道・登城路 → 城壁・アプローチ」へ逆転させて「天然の要害」を作る設計書（未実装）。中世ヨーロッパ城郭類型に基づく 8 種の要害アーキタイプ（`spur-fort`・`summit-crag`・`ridge-crest`・`mountain-pass`・`river-bend`・`escarpment-edge`・`coastal-headland`・`lowland-moated`）と環境別重み、FMG `HeightmapGenerator` 方式（`Hill`・`Range`・`Trough`・`Pit`・`Gorge`・`Escarpment`）の CE スケール純粋関数生成器＋軽量水理・熱侵食（`65×65` `VectorReliefLatticePart`、JSON 約 25〜30 KB、`frameScale` 不変・`elevationRelief` 連動・河川/海岸/FMG 17×17 合成）、ハード制約と 6 指標の要害探索 `evaluateFortStrongholdSite`、城門前面局所ブレンド整形と `verifyFortApproach` / `wallWaterViolations` 整合、独立設定 `fortTerrain`（既定 `"auto"`）、Phase T2 ゲート未達時のみの最終手段として公開 DEM（Copernicus DEM GLO-30 / SRTM）サンプリング計画（T-DEM）、Phase T0〜T6 と確定待ちの設計判断 5 点を記録
- docs/plan/town-purse-intra-month.md - [iron-distribution.md](iron-distribution.md) §5 J-1.11 から切り出した、町の金庫（`burg.treasury`）の月の途中の不足の調べ。鍛冶の Tools が目標の半分ほどにとどまるのは町の金庫の不足で、町の金庫は月末にはほとんど空でないが、約3割の町・月で生産の途中に空になり、作り残した品の9割は Leather Goods・Boots・Barrels であること、職人の掛けの貸し手の市場の貸せる金が3年目にほぼ尽きること、`guild.surplusShare` は年の締めで快適な水準を超える町の金庫を市場と国へ移す区分でギルドへの払いではないことを記録。町ごとの調べ（P1）を行っている（調査中）

2026-12-13

- docs/plan/ce-meshless-fort-approach-consistency.md - CE meshless の砦（`fort`）で城門アプローチ（`FortApproachMode`）・城の立地地形（`CastleSiteTerrain`）・バービカンが破綻する不具合（2D は様式のバービカン `plan.defensiveGates`、3D は `approachPlan` の外バービカン `outerBarbican` を描く食い違い、堀の縁との 2.5 m のすき間による回り込み、進入路の合流先の街道へのかぶさり、`crag-viaduct` の橋面が城門の高さのまま外へ伸びて外バービカンが塔になる高さの不一致、成り立たない組み合わせの許容）の原因を記録し、型ごとの成立条件、立地地形×城門アプローチの組み合わせ表（◯・△・×）と「地形を先に合わせ、駄目なら城門アプローチを替える」解決の順・替える順・診断（`castle-approach-incompatible`・`castle-approach-fallback`）、城門の前の地形の形（首の堀 `neck`・門前の平場 `apron`）と城門の向きの規則、橋と高さの規則 H1〜H6、バービカンの型（橋頭堡型・門前型・前庭型）と規則 B1〜B8、2D・3D を一本にする `resolveFortGateWorks`、自動検査 `verifyFortApproach` と組み合わせの一斉検査、段階 A0〜A5 と確定待ちの判断 4 点を定める設計書。同日、確定待ちの判断 4 点を推した案（両方を明示して × の時は立地地形を優先・× の選択肢は選べなくする・外バービカンの `kind` の値は変えない・`natural` × `crag-viaduct` は ×）に決めて §12 に記録。同日、A0 として検査 `checkFortApproach`・`fortApproachGeometry`・`verifyFortApproach`（`validation/fortApproach.ts`）と、立地地形×城門アプローチ×seed 3 本の 105 本を数える観測 `fortApproachAudit.cli.test.ts`（環境変数 `CE_FORT_APPROACH_OUT`）を作り、違反 0 件が 9 本だけで、報告の不具合 1〜5 がそれぞれ §9・B1/B2・B3〜B5/B7・B6/H5/H2/§6・§5.1 の違反として数えられた結果を §14 と [ce-meshless-fort-approach-a0-20261213.md](../analytics/ce-meshless-fort-approach-a0-20261213.md) に記録。初版の §2 で 2D の描画を mesh-first の `castleSvg.ts` としていた誤りを直した。同日、A1 として城門の前の構造物を決める `resolveFortGateWorks` を作り、3D の城の部品と 2D の面（`castleGateWorkSurfaces`）が同じ結果を描くようにして、一斉検査の §9 の違反が 72 本から 0 本になったことを §15 に記録。同日、A2 として外バービカンを堀の外側の縁に置いて橋がその中に下りるようにし、奥行を道の直線区間から外門の先の 6 m を引いた所までに詰め、ほかの道から 3 m 離すようにして、B1〜B5・B7 の違反が 0 本になったこと（105 本、seed 8 本の 280 本でも 0 本）を §16 に記録。同日、A3 として城の立地地形の部品に城門の前の平場（`front`）を足し、城門を進入方向に面した辺に置いて、H1〜H5・B6・§6 の違反が 0 本になり、残る違反が §5.1 の 12 本だけになったこと（seed 8 本の 280 本でも §5.1 の 32 本だけ）と、平場の先の登城路が急になった残りの課題を §17 に記録。同日、A4 として §5.1 の表と §5.3 の替える順を生成の側に移し、明示の城門アプローチが立地地形で成り立たない時に替えて診断 `castle-approach-incompatible` を出すこと、立地地形 `auto` で城門アプローチを明示した時に ◯ の地形を選ぶこと、設定パネルで × の選択肢を選べなくすることを入れ、一斉検査の違反が 105 本・280 本とも 0 本になったことを §18 に記録。測った地形で替える `castle-approach-fallback` は §13 へ見送り。同日、A5 として代表の 5 組を 2D・3D で撮り、登城路が城壁の足元に沿って走る不具合（`ascentRoute` の城の本体の縁が城壁の内側にあった）を直して規則 R1（`approach-road-along-curtain`）を足し、`graded-ramp` の城門の前の平場を小さくして、一斉検査の違反が 105 本・280 本とも 0 本になったことを §19 に記録。設計書 1（ce-meshless-fort-structure-and-relief.md）§4.1 から本書へリンク
- docs/plan/ce-meshless-fort-interior-facilities.md - CE meshless の砦（`fort`）城壁内に配置する軍事用施設全 16 種（居住・収容系: `fort.keep-tower.*`・`fort.officers-hall`・`fort.barracks.*`・`fort.curtain-barracks.module`・`fort.gatehouse.*`、兵站・軍事機能系: `fort.stables`・`fort.granary`・`fort.armory-smithy`・`fort.chapel`・`fort.infirmary`・`fort.well-cistern`・`fort.guard-post`、高低差・進入路系: `fort.viaduct-pier.module`・`fort.stone-bridge.module`・`fort.drawbridge-span`・`fort.barbican-gate`）のカタログ、実効床面積単価（兵舎系 `7 m²/人`・士官系 `14 m²/人`）と人口帯別（10〜2,000 人）の施設組み合わせルール、Gemini 向けフォールバック量塊描画仕様、および Claude が本書単体で Blender（`bpy` → `.glb` + 共有 KTX2 + `fortFacilityManifest.json`）による 3D モデルを作製・差し替えできるようにする座標系・原点・基礎スカート（地上 `-2.0 m` / 橋脚 `-20.0 m`）・LOD・MV 登録の独立仕様書（Phase M1〜M3）
- docs/plan/ce-meshless-fort-structure-and-relief.md - CE meshless の `burg.group === "fort"` を「`town` / `city` の砦版（城壁内部が軍事施設に限られる独立要害）」として再設計する構造・地形・高低差の設計書。歴史上の城・要塞の面積と収容力および FMG の `fort` 人口範囲（既定 10〜1,000 人・倍率変更時最大 ~2,000 人）を踏まえ、正方形固定・4 段階面積上限（18,000 m²）を撤廃した自由形状城壁（`terrain-hugging`・`polygonal`・`garrison >= 300` の標高段差付き複郭 `multi-ward`）と連続的な面積拡張（最大 ~40,000 m²）、`vectorCastleGlacis()` の `castle-landform` 裾野除外を `fort` にも適用することによる丘への飲み込み解消、ルーマニアのコルヴィン城（Corvin Castle）型の高架石造橋＋跳ね橋や平地外堀の固定石橋・跳ね橋・バービカンを自動選択または明示固定できる `FortApproachMode` と城門前面の入口アプローチ敷地先行確保（幅 16〜24 m × 奥行 25〜55 m）、支援小屋既定 0 軒・城内収容優先としつつ `fortCompound.ts` の城外軍営配置機構を安全弁・将来の城下町拡張余地として温存する方針と Phase F0〜F5・確定判断 3 点を記録
- docs/plan/iron-distribution.md - [iron-supply.md](iron-supply.md) の続き。鉄の量と積もりを直した後に残る、鉄鉱石と延べ棒の運ぶ形の問題の計画。iron-supply.md で入れた決まりと既定値（鉱床の倍率と合金の分離の技術、製錬所の入札、人手の決め方、`mineralExports`、金属の荷）、計測の決まりと比べる元（I26）を1か所にまとめた。製錬所の無い市場の鉄鉱石の値付けの需要は前の月に運び出した量で、思惑の取引と輪になること、遠い市場が運び手の無い月に1か月空になることを記録。ユーザーの決定（案S2: 持ち出しを需要に足すのを鉱山・製錬所のある市場に限る、I26 の結果を受け入れる、運び手が足りなくなる理由を調べる）と、作業 J1（案S2 の実装と I27）・J2（運び手の調べ）を記録（計画中）

2026-12-12

- docs/plan/ce-meshless-castle-placement-variants.md - メッシュなし CE（`src/city-editor/generators/vector/`）の城と市壁の配置が現行では「3. 跨ぎ型」と「5. 城内孤立型」に偏っている原因（`CASTLE_PROTRUSIONS = [0.3, 0.45, 0.6]`・`out === 0 || out === curtain.length`・`detachedVectorCastleSite` の既存起伏依存・二重市壁の `!inner` 制限）を整理し、史実で多い順（**4. 内接 `inner-wall` → 1. 分離 `detached` → 2. 外接 `outer-wall` → 3. 跨ぎ `straddling` → 5. 城内孤立 `interior`**）の 5 パターン（`CastlePlacementMode`）と地形・時代・二重市壁・同心円計画による自動選択重み・フォールバック、および Elevation 設定とは独立した城専用の立地地形オプション（`CastleSiteTerrain`: `auto`・`natural`・`low-hill`・`steep-hill`・`cliff-crag`、Elevation が `flat` 以外のときや FMG の粗いセル標高から城周辺だけ逸脱して自然の要害の丘・崖を `VectorRelief.parts` に局所合成する方針）をまとめた設計書。後方互換・UI 整理・Phase P1〜P5・決めること 4 点（1〜4 すべて案Aで確定）を記録し、Phase P1〜P5 を実装（完了）

2026-12-11

- docs/plan/arms-stockpile.md - [iron-supply.md](iron-supply.md) §18 で延べ棒の値段の需要の約2/3に買い手がいないと分かり、そのうち武具（Arms）・馬具（Harnesses）の町の下限に史料の根拠が無いことを受けた設計。ユーザーの見立て（平時は戦時への備えの期間）に沿い、平時の武具の需要を毎月の下限ではなく蓄えの目標で表す。今の武具庫（`MetallurgAssetLedger`）が兵1人に延べ棒0.5 kg しか数えていないこと、手入れが年9.6% であることを記録し、近世の史料（1558年の武具の法、1591年の民兵96,000人、デヴォンの武具の数、鎧の重さ）からの見積もりで、武具庫を兵1人10 kg・耐用年数25年・揃える年数10年に直す案、家が買う民兵の武具（住民1人0.056 kg）、民の馬の馬具、町の下限を消して延べ棒の値段の需要を注文と買い入れの材料にする案を記録。設定5個、決めること5個（設計中）
- docs/plan/nobility-roster-ui-and-domain-governance.md - `Characters Overview > Organizations & families` の `countries` 一覧への `Form`・`Culture`・貴族制種別表示追加と国家画面の貴族階級別（7階級）一括作製ボタン＋件数表示（`baron`・`knight` 家は件数過多のため常時無効化＋`BULK_NOBILITY_TIER_HARD_CAP = 50` 安全弁、`master-20261022-v1` 世界での `ensureHoldingsLedger()` 連携）、地図右クリック（`MapContextMenu`）から国境のある領地を解決して地域キャラクター一括作製画面（`RosterPresetPanel` 自動展開・対岸領地切替バナー・`fmg:open-region-roster-bulk-create`）へ遷移する戦争準備導線、中世ヨーロッパ史料に基づく貴族の領地経営アクション16種（堤防・灌漑・排水・穀物倉救荒・都市衛生道路・特権開墾・強制開墾・農具投資・市場特許・水車独占・臨時課税・地代改定/減免・賦役金納化・森林規制・盗賊討伐・荘園裁判）と FMG 既存指標の変化量・`NobleHoldingGovernanceState`・ヒステリシス付き5段階反抗エスカレーション（`compliant` → `grumbling` → `evasion` → `taxRefusal` → `uprising`）、および統治体制別（`FeudalRegime` 11種と非封建政体）戦争手順と制度違反を含む領主の開戦4類型（`declare_foreign_war`・`launch_undeclared_invasion`・`declare_domestic_feud`・`launch_domestic_raid`、`getWarProcedureRule()`、`ConflictOrigin` の `lord_declared` / `lord_unauthorized` 拡張、`DomainFeud`、主君カウンタープレイと外交エスカレーション）、Phase 1〜6 と決めること8点を記録。2026-12-12、コード照合レビューおよび Claude レビューを反映して前提課題 P1（`refreshStateHoldings()` の全再生成による `holdingId` 非保持）・P2（`RosterSelection` への `roleIds` 未実装と `slotIds` 時の `limit: 25` バイパス）・P3（`conflictAutonomy` 3値契約）を整理し、§1.4 地理スコープ解決（`organizationIds`）・§3.1 既存 `domainFiscalPolicy` / `burgDiscontent` との棲み分け・§4 年次持続 floor＋`max` 合成と `forestStock` / `postRuralHouseholdCash()` 修正・§5.1 `state.civilUnrest` 除外・§6.5 防御側認可と猶予抑止を改訂、§8 を Phase 1a/1b/2〜6 に再編し、§9 決定事項1〜8（列幅揃えバッジ、50席ずつ段階一括作製＋P2修正、共有セル年次 floor＋`max`＋協調出資、地理判定＋2段階隣国離反、Phase 1a→1b→P1/割当修正→統治状態順、全陸地領地有効＋陸路国境限定、`conflictAutonomy` 3値明文化、賠償金・権利移譲主軸＋ガード付きセル移動）を確定した

2026-12-10

- docs/plan/house-kit.md - `mv:rank` の1・2位の町の住宅（`house.regional`・`house.polygon`）を、区画の歪んだ形のまま部品のキットで作る設計。3都市の区画を集計し、凸でない外形のほとんどが 1 cm 格子の数 cm の段差を持つ四角形で、そのために多くの家が平らな草葺き屋根になっていることを示した。外形を整え（0.25 m 未満の辺と 10° 未満の曲がりを除く）、水平な棟と壁に沿う軒の屋根を掛ける作り方を Blender で2つの街区（127 棟）に試作し、直角から 30° ずれた区画でも見た目に問題が無く、四角形に揃える必要は無いと判断。寄棟は街区の端だけ、棟の向きの揃え方、張り出しは通り側だけ、Blender の部品と TS の役割分担、組み込みと段階を記録。同日、段階1として外形の整理（`src/utils/roofOutline.ts`）を量塊の生成・壁と屋根の面・住宅の型の判定に入れ、3都市で平らな屋根の家を 232 棟から 2 棟に減らした結果を§7に記録。同日、段階2として試作を `src/buildings/houses/kitHouses.ts` に移し、`house.polygon` の Opus のバリアント（水平な棟と軒・葺き厚、通り側だけの張り出し、凹んで見える戸と窓、木骨、煙突）として CE で採用、MV で作者を選べるようにした結果を§8に記録。同日、段階4として隣と接する辺（境界壁）を量塊に記録し（`src/city-editor/generators/terraceRoofs.ts`）、列の棟を揃え、寄棟は空いた端だけ、境界壁は窓も軒も無しにした結果（3都市で隣どうしの棟が約 8 割平行）を§9に記録。同日、張り出しを境界壁に出さないようにした（量塊・`house.regional` から kit への切り替え・kit の歪んだ区画）結果を§10に記録。同日、段階3として参照の町家から Blender の部品（戸・2連と4連の窓・店の跳ね上げ戸・持ち送り、`assets-src/models/house_parts.py` → `src/buildings/houses/kitParts.json`、頂点の陰影と役割の色）を作り、kit の壁の木骨（隅柱・jowl・貫・面で切った筋かい・間柱）と部品の並べ方を書き直し、MV に参照の区画の3軒の長屋を足した結果を§11に記録。同日、7つめとして樽工房（`dedicated-cooperage`、削り馬・長鉋・組みかけの樽・鉄の籠の火で曲げる樽・積んだ側板・箍・完成品の樽）を作って CE の採用を切り替えた結果を§12に記録。同日、HY の確認で、窓の脇の通し柱と柱の間ごとの間柱の割り付け、窓の下を通す貫、通り側へ下げて吊る店の庇と壁に差した方杖で支える台に直し、妻の木骨と壁ごとの乱数を足して§11に追記。同日、木骨の家を張り出しや境界壁の有無を問わずすべて kit で描き、木骨の店の家（`opusWorkhome.ts` の Atlantic・northern-urban）も kit の店先付きの家に置き換えた（壁ごとの軒の出・張り出す階の数・遠景の簡略・乱数の種の指定を足した）結果を§12に記録
- docs/plan/iron-supply.md - [shipyard-nails-supply.md](shipyard-nails-supply.md) §10.5 で鉄の供給が史料（国内の生産、1人・年0.17〜0.22 kg）の1/4〜1/10と分かったことを受けた調べと設計（設計中）。SV3 の4枚で、鉄の能力の約8割（2103）を持つ1次の鉱床が見つかっておらず、動くのは小さな砂鉄だけであること、年1回の国の探鉱（`prospectForState()`）は誰の国でもないセルしか探さず、2026-08-16 に Fix 2 の自動の `prospect()` を置き換えた時に国の中の鉱床を見つける道が無くなったことを記録。探鉱で自分の国の中も探し開く時に小道を引く案Aと、地図を作る時に国の中の露頭のある鉱床を知られているとする案Bを推し、鉱山の燃料と製錬所の木炭の係数（案C）は計測の後に回した。決めること3個と Phase I1〜I3 を記録
- docs/plan/jetty-house-reference.md - 段階3の部品の元にする、CE の制約を考えない張り出し付き町家（14〜15世紀イングランド、列の端の店）の参照モデル。York の Lady Row、Tewkesbury の Abbey Lawn Cottages と 88 Church Street を出典に、寸法・架構（根太の張り出し・bressummer・持ち送り・密な間柱・jowl の柱頭・陸梁と真束の妻）・店の跳ね上げ戸・平瓦・煙突を記録。スクリプトは `assets-src/models/reference/jetty_town_house.py`
- docs/plan/mv-blender-models.md - CE の 3D で多く描かれる MV のモデルから順に Blender の `bpy` スクリプト（`assets-src/models/`）で作り直す作り方。小さく数の多い物は頂点の色に陰影と風化を焼き付けた JSON（`src/buildings/blender/models/`）にして MV・CE が同期で読み、元のファミリーに edition `blender` のバリアントを足して `CE_ADOPTION` で採用を切り替える。1つめとして、`npm run mv:rank` の3位の墓標（`medieval.plain-stone-grave-marker`）を史料に基づく頭石・足石・土盛りで作り（808 三角形）、CE の採用を切り替えた結果と、次の候補・残した物（墓標の形の変化、時代ごとの墓、屋根付きの墓地の門の通路）を記録。同日、HY の依頼で時代ごと（中世後期・盛期中世・中世前期・大航海時代）の順位の取り方と中世後期の順番を決め、1つめとして町の井戸（`well.medieval`、石の井筒・巻き胴・割り板葺きの屋根）を作って CE の採用を切り替えた結果を§6に記録。同日、2つめとして小さな醸造所（`medieval.ale-brewhouse`、石の醸造所・炉の煙突・棟のルーバー・薪と樽の小屋）を作って CE の採用を切り替えた結果を§7に記録。同日、3つめとして皮なめし場（`dedicated-wet-tannery`、板張りの穴の列・石灰の穴・樹皮の小屋・削ぎの台の小屋・乾燥小屋）を作って CE の採用を切り替えた結果を§8に記録。同日、4つめとして墓地の高い石塀（`cemetery.high_stone_wall`、荒石の段積み・サドルバックの笠石の 4 m の区間）を作り、CE が塀を引き伸ばさず 4 m ごとに並べるようにして採用を切り替えた結果を§9に記録。同日、5つめとして錫・真鍮の金物工房（`dedicated-metalwares`、張り出しのある店の家・下ろした台の品物・門と庭・鋳造の炉と鋳型・大車輪で回す旋盤のある作業場）を作って CE の採用を切り替えた結果を§10に記録。同日、6つめとして鍛冶場（`dedicated-smithy`、Newington の発掘に基づく石の土台・塗り壁・石の板の屋根・煙出し・直角の炉 2 つと梃子のふいご・石の台の金床・燃料置き場・編み垣の庭）を作って CE の採用を Opus 版から切り替えた結果と、木骨の壁の共通部品 `frame.py` を§11に記録。2026-12-11、HY の指摘で、樽（鉄のたが 4 本）・桶・割った薪の山（支えが無ければ尾根の形）・袋・荷車を共通の部品 `props.py` にして各モデルの小物を差し替えた結果を§13に記録。同日、HY の依頼で順位順の作り直しを再開し、馬で回す粉ひき小屋（`dedicated-horse-mill`、木骨の小屋・立て軸と冠歯車・腕木 2 本と馬の輪・伝動軸と面歯車・櫓の上の上掛けの石臼）を作って CE の採用を Opus 版から切り替えた結果を§14に記録。同日、魚屋（`dedicated-fishmongery`、下ろし台と石の魚台の平屋の店・脇門・ニシンの樽と塩の荷造り場・開き台・干し鱈の棚）を作って CE の採用を Opus 版から切り替えた結果を§15に記録。同日、市場の青物の露店（`market-produce-stall`、方杖付きの柱 4 本・縞の亜麻布の覆い・架台の板・林檎と玉ねぎと豆の籠・キャベツ・韮葱・手秤）を作って CE の採用を切り替えた結果を§16に記録。同日、市場のパンの露店（`market-bread-stall`、§16 の露店の骨組み・トゥルトと白いパンと小麦のパン・パンの籠・布を掛けた籠・手押し車）を作り、覆いの染めた布だけを MV と CE の色の選択で色替えする `tint` を足して、CE の採用を切り替えた結果を§17に記録。同日、石灰と瓦の作業場（`dedicated-lime-tile-yard`、土を盛った 2 本煙道の瓦窯・坂と引き出し口のある丸い石灰窯・草葺きの乾燥小屋・煉瓦の格子積み・型打ち小屋・粘土の穴・燃料と焼いた品）を作って CE の採用を Opus 版から切り替えた結果を§18に記録。同日、HY の指摘で樽工房の窓の黒い板を外して中が見えるようにし、`framed_wall` の Low で開いた窓の下の壁が抜けていたのを直した（§19）。同日、皮なめし場の Low と High の高さの違い（2.8 cm）で CE が箱を描いていたのを直し、平面が同じなら高さもそろうことを確かめるテストを足した（§20）。2026-12-29、順位の続き（33 番目以降）の固定形状 7 つ、肉屋・刃物屋・墓地の回廊・屋根付きの墓地の門・墓地の十字架・穀物とチーズの台・屋根付きの市の十字架を作り、CE の採用を切り替えた結果を§23〜29に、共通部品（`masonry.py`・`burgage.py`）と、残した物を§30に、Low と High をそろえた布と小間物の屋台を§31に、墓守の家（`medieval.stone-cottage`）を実寸 6 × 5 m で入る墓地にだけ置くようにした配置の規則とモデルを§32に記録 2026-12-29 大きい町の教会（`town-church-large`、中世後期 49 番目）を追加（§33）。外形・高さ・入口は変えず、陰を落とさない部品の指定（`casts`）を `common.py` に足した。
- docs/plan/ship-value.md - 造船の速さ（[shipyard-build-speed.md](shipyard-build-speed.md)）と運び賃（[freight-per-km.md](freight-per-km.md)）を史料に合わせた後も、船の値（`buildPointsRequired × SHIP_VALUE_PER_BUILD_POINT` 8）が2026-07のままで、材料の費用 C（スループ約170）が船の値（80）の約2倍、余りの船で町の家が1隻ごとに約90を失い、帆1組が1 t で値の大半が決めた人手であることを受けた設計。史料（*Anne* 1416 の約30 s/トン、*Grace Dieu*・Canynges の約54〜59 s/トン、費用の内訳で帆6〜10%・索具20〜27%・賃金は船体の45〜50%、*Anne* の帆布・綱・鉄の量と約20人日/トン、船大工の日給は農の働き手の約3倍）を記録し、シムの品の値で積み上げると約1.5〜1.8/トンで史料の約3〜5/トンの1/2〜1/3になることを示した。船の値を材料と人手の積み上げ ÷ 0.85 から出すこと（約2.1/トン）、材料を型ごとの表に持ち帆船は載貨重量に比例させガレーは100 t の船体に当てること、帆1組を200 kg・値10・1人・月にし Cloth を0.08ロットにすること、Nails を造船の材料に足すこと、船大工の賃金（町の賃金 × 3、`fmg-shipwright-wage-multiple`）を船の持ち主が材料と同じ2.5点ごとに一括で払うこと、蒸気船は値640のまま、保存した地図の書き換え、運び賃は荷の値の史料で決めたまま船の値で合わせない前提を記録。Gemini のレビューの指摘をコードで確かめて入れ、決めたこと6個（推奨案）と Phase SV1〜SV3 を記録（設計確定）
- docs/plan/shipyard-nails-supply.md - [ship-value.md](ship-value.md) §13.3 の残った課題（SV3 で鉄の鉱山・製錬所の無い5市場の造船所が Nails を待ち、2市場は33〜34か月続いた）の調べと設計（設計中）。world-2103・2104 の6か月の観測（`scripts/auditYardNails.mts`、交易の観測に `belowFlowBudget` の売り手の余り・買い手の不足・流れの予算 `flowBudgetUnits` を足した。記録は [yard-nails-20261210.md](../analytics/yard-nails-20261210.md)）で、Nails の需要は工房と交易に入っていること、町の鍛冶は Iron Ingot が届いた月には足りる Nails を作ること、鉄の無い市場には Iron Ingot が届かず（買い手の不足3〜13台に対し売り手の流れの予算 `exportBudget` が0）Tools も作れない月があること、Nails は交易の届く範囲と荷の決まりで届かないことを記録。案A（Iron Ingot を交易の需要に足す）と案B（鉄の市場に Nails を注文する）を採らず、案C（引き出しを品ごとに分ける）と案E（木釘）を後に回し、材料の届かない市場では国以外の船体を起工しない案D（`answerKeelViability()`、届く見込みは鉄の工房で見る D1 か造船所の待ちで見る D2）を推した。鉄の不足は流れの予算に月の生産が入らないことを手掛かりとして別に記録。決めること4個と Phase N1〜N2 を記録
- docs/plan/town-wall-period-variants.md - CEで表示する市壁を、古典古代（`classicalAntiquity`）から大航海時代（`ageOfExploration`）までの時代ごとの型（`TownWallStyle`案: `roman`・`late-roman`・`high-medieval-square`・`high-medieval-round`・`late-medieval`・`artillery`）に揃え、W05・W06の石の面に継ぎ目が無い問題を含めて石積みの見た目を刷新する計画。既存モデルとの互換性を考えない前提で、塔・門はBlenderの`bpy`スクリプトで作りglTF・KTX2で書き出し（接続点・平面形・LOD・`manifest.json`）、幕壁はCEが線に沿って断面を押し出して作る方式を推奨。Blenderの使い方・リポジトリを分けるか・FMGからCEを分けるかの検討、決定事項の推奨案、段階P0〜P7。同日、P0 として中世後期の D字形の塔（`late-medieval.d-tower`）を Blender のスクリプト（`assets-src/fortifications/`）から `.glb`・KTX2（`npm run assets:fortifications`、`public/models/fortifications/manifest.json`）を経て MV と CE の中世後期の町まで通し、置き場と手順、三角形・大きさ・読み込み時間・焼き付けの時間の測定、プラグインの時間制限と背景モードの `.blend` の扱い、`BatchedMesh` による遠近の段階の切り替え、残した物を§12に記録。同日 P1 として、部品の一覧を `src/buildings/fortifications/fortificationManifest.json` に移して石積みの KTX2 を部品の間で共有し（`.glb` 81 KB）、一覧の検査（`fortificationManifest.test.ts`）、時代から型を選ぶ表（`townWallStyle.ts`）、接続点に合わせた配置と 2D・量塊の D字の平面形、塔の選択、メッシュなしの CE の描き直し、焼き付けの短縮（265→約190秒）を入れ、結果を§13に記録。同日 P2 として、方形の側防塔（`late-medieval.square-tower`）と双塔の門（`late-medieval.gatehouse`、通路の接続点）を Blender で作り、幕壁を線に沿って押し出す仕組み（`townWallCurtain.ts`、線の長さと世界の高さの UV、凸壁と持ち送りの割り付け）、型ごとの塔・門・幕壁の選択、石積みの明るさの調整を入れ、中世後期の町を新しい型だけで描くようにした。結果と型を足す手順を§14に記録。同日 P3 として、石積みを材質ごとの設定にしてローマの切石（`roman-ashlar`）を焼き付け、瓦屋根の方形の塔（`roman.square-tower`）と二連のアーチの門（`roman.gate`）、ローマの幕壁の断面（`ROMAN_CURTAIN`、型ごとの断面と材質の表）を入れ、古典古代の町を新しい型で描くようにした。結果を§15に記録。同日、窓と矢狭間を LOD0 で壁を切り抜いて凹ませる形（奥だけ暗い、貫通なし、Boolean で作る）に作り直し、§15.5 に記録。同日 P4 として、煉瓦の帯の入った石積み（`late-roman-mixtum`、材質の設定に段の並びを足した）を焼き付け、U字形の塔（`late-roman.u-tower`）と方形の双塔の門（`late-roman.gate`）、古代末期の幕壁の断面（`LATE_ROMAN_CURTAIN`）を入れ、古代末期・中世前期の町を新しい型で描くようにした。結果を§16に記録。同日 P5 として、割石積み（`high-medieval-rubble`）を焼き付け、背面の開いた方形の塔（`high-medieval.square-tower`）・円塔（`high-medieval.round-tower`）・方形の門塔（`high-medieval.gate-tower`）・双円塔の門（`high-medieval.twin-round-gate`）を木の張り出しと板葺きの屋根付きで作り、盛期中世の幕壁の断面（`HIGH_MEDIEVAL_CURTAIN`）を入れ、盛期中世の町を方形か円塔の型で描くようにした。結果を§17に記録。同日、焦げ茶一色に見えた木部を、板の材質（`timber`）を焼き付けて部品の2つめの材質（`trim`）として描く形に作り直し、腕木・梁の端・鎧戸を足して§17.2に記録。同日 P6 として、粗面仕上げの砂岩（`rusticated-sandstone`）を焼き付け、低い円形の砲塔（`artillery.roundel`）と2つの砲塔に挟まれた門（`artillery.gate`）、砲眼の開いた厚い胸壁の幕壁の断面（`ARTILLERY_CURTAIN`）を入れ、大航海時代以降の稜堡式でない町を新しい型で描くようにした。結果を§18に記録

2026-12-09

- docs/plan/burg-defection.md - [famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P4 で、慈悲の無い為政者の町の一揆が凶作の間収まらないことが分かった後の、ユーザーの決定（決めること17: 不満が長引いた一揆の町が、国を離れて自治になるか、食べ物に余裕のある敵対する隣の国に寝返って編入され、内乱・戦争・領土の変更へ広がる）による設計（設計中）。今ある町と土地の持ち主が変わる道（征服 `captureBurg()`、国を持たない町の編入 `applyBurgIncorporation()`、辺境の編入と集計の作り直し `recomputePoliticalAggregates()`）、シミュレーションに国を作る道が無いこと、戦争の起き方（外交の表と戦略の計画の緊張、`historicallyOwn`）を整理し、自治（国を持たない町 `state 0` と `independentGovernance`）、寝返り（`Enemy`・`Rival`・`Suspicion` で凶作でなく売れる穀物のある国、直ちに `Enemy`）、内乱へのつなぎ（12か月に町の3割が離反した国を `civilUnrest`・正統性40・軍の不満+20）、設定 `fmg-burg-defection`（既定オフ）、Phase D1〜D2 と決めたこと6個を記録。ユーザーの追加（町どうしの紐帯・連帯、周りの一揆にあてられる、一揆の町からの誘い）を町の紐帯 `getBurgBonds()`、あてられる（線が最大15下がる）、誘い（不満 80 − 30 × 紐帯で加わる `burg.unrestInvitedBy`）、紐帯でつながる一揆の町が共に離れること、自治の町の同盟（`independentGovernance.leagueId`、民兵の加勢と同盟ごとの編入）として記録。D1 の実装（burgDefection.ts の `settleBurgDefections()`、時の刻みの系 `economy.burgDefection`、`applyDefectionCivilUnrest()`、`recomputePoliticalAggregates()` の公開、国を持たない町の編入で離れた近郊のセルも戻すこと、設定 `fmg-burg-defection` 既定オフ）と、売れる穀物が季節で変わるため、国の町が商う市場も数え、収穫を12か月待つ（`waitForGrain`）ようにしたこと、凶作を固定した共和制の国で一揆が誘いで国の町のほぼすべてに広がり、2101 は30か月目に7町が隣の国へ寝返り15町が自治の同盟になり、2103 は8町が自治の同盟になり、両国が内乱に入り、集計が新しい国境と合ったこと、減免で応える為政者の国（2104）は離反しなかったこと、首都以外の町がまとめて離れること、D2 へ残したことを記録（D1 済み）。D2 の実装（国を持たない町を元の国が武力で取り戻す目標 `planRebelReclaims()`、年代記 `states[0].diplomacy` に `Enemy` を書かない、町を落とすと離れた近郊のセルも移す `transferCellsToState()`、自ら離れた町は元の国の兵に門を開けない、自治の町の元の国への心が不満に従う `settleAutonomyMood()`、12か月以内に離れた町は動かない、`stateHistory` の国はみな取り戻しを狙える、観測のスクリプトの `--option`）と、戦の計画が `playerDirected` の地図では取り戻しが起きないこと、`autonomous` の world-2101 の48か月で元の国が寝返った町と自治の町を取り戻す目標を持ち12町を攻め落として取り戻したこと、凶作でない国でも戦だけで町の不満が3年で一揆の線を越え、離反が国境を大きく変えたこと（P5 で見る）を記録（D2 済み）
- docs/plan/ce-meshless-burg-group-generation.md - メッシュなし CE（`src/city-editor/generators/vector/`）を共通基盤（`VectorCityDocument`・地形/水/道路・3D・UI）としつつ、生成エンジンを **2 エンジン・論理 3 系統（都市・農村エンジン［①都市系・②農村系］＋拠点複合体エンジン［③拠点複合体系 `src/city-editor/generators/vector/compound/`］）** へ分離し（屋内平面は既存 DE `src/dungeon-editor/` が分担、CE–DE データ連携は範囲外）、FMG の `burg.group` 全9種（`capital`・`city`・`town`・`fort`・`monastery`・`caravanserai`・`trading_post`・`village`・`hamlet`）に対応する都市生成オプションと生成方式の設計書。現行実装（`vectorHandoffSettings`・`FORT_GARRISON_SHARE = 0.54` による `fort` への一般住宅街・一般工房・一般教区教会混入、`monasteryCountFor()`・`religiousHousesFor()` による `monastery` 未生成、`raiseVectorInns()` の経済/交通量依存による `caravanserai` 未生成と欧州農村化、`trading_post` の農村トフト化）の棚卸し、4特殊群の史料と人口・収容数検証、新型 `SettlementGroup`（既定 `"auto"`）とディスパッチャ（`dispatch.ts`・段階移行用 `COMPOUND_ENABLED_GROUPS` と `vectorUrbanAlgorithm()` 同期）・2段階生成（`skeleton`/`develop`）および共有レシピ（`share.ts` / `vectorRecipeWorker.ts` における `u.baseEnvironment` 復元）・`GenerationSettings` / `VectorGenerationSettings` / `VectorCityChoices` / UI 連携（`VectorGenerationPanel.ts`・`VectorCitySettingsPanel.ts`）・厳格バリデーション（`types/vector/urban.ts`・`validation/document.ts`・`validation/generation.ts`・`validation/urban.ts`［`vector-urban-compound-v1`・`compound-hut.*` 規則・`u.report.coreHousedPopulation`＋`u.compound.housingTargetPopulation` 分離・`u.baseEnvironment` 復元・`allocateVectorResidents` 引数更新］・`validation/fabric.ts`・`urbanCapacity.ts`・`mapCrop.ts` 同期・`wallShape.ts`・`validation/environment.ts`・`vector/monastery.ts`・`vector/inn.ts`）および `ce-meshless-parity.json` 更新、`handoffSettings.ts`（G0 非変更）・`editorInput.ts` 整理、境界条件（人口 0・`descriptor.burg.dwellings` 非使用・2,000 超村・`hamlet` 上限 100 人統一・無道路基準軸・遅延 `landUse`・`frameScale`・旧 `settlement === "fort"` 打ち消し分岐の撤去）と `"auto"` 解決規則、全9種の比較表と空間ゾーニング・非循環 1 パス収容式（1 棟＝1 戸支援小屋上限と超過時 `unplacedPopulation` 計上）・橋梁角（`bridgeSkewPolicy.ts`）・専用囲壁/木柵の水際検査（`detectWallWaterViolations` 拡張）・3D/MV 資産接続（`facilityMeshes.ts`・`friaryMeshes.ts`・`castleKit.ts`）、Phase G0〜G6 と観測規約（`packLand <= 3500`, `burgs <= 700`, `docs/analytics/raw/`）・City Simulator 互換（`PEOPLE_PER_DWELLING = 5` 最大剰余法展開と `ceImport.ts` 店舗分離・`mapCeFacilityToShopType`）・設計上の決定事項 D1〜D9 確定・第1〜5回（Opus 指摘およびサブエージェント再レビュー R5-1〜R5-4 含む）レビュー対応記録および [docs/glossary.md](../glossary.md) への用語登録を記録
- docs/plan/ce-meshless-widened-frame.md - メッシュなしCEで川下に置き切れなかった皮なめし場（`trade-workshop.dedicated-wet-tannery`）が川上の地図の端に置かれたことの原因（`bankRuns` が河口の有無を問わず川上の岸線を作り、`reserveTanneryRow` が理由を問わず川上へ回していた）と、地図の端に達した時は未配置（理由 `"frame"`）で終える修正（W0、実装済み）を記録。未配置にならないよう生成の前に地図を広げるオプションと、地図の大きさだけを変えて同じ seed と設定で生成し直すと郊外も含めて同じ町になることを要件とし、今の地図の大きさの決まり方（平らな自前の敷地・合成した敷地・FMGの町、`ownFrame`）、地図の大きさで変わる入力の合成と市街化の約40ファイル、生成の範囲を地図の大きさから切り離す方針、W1〜W4 の段、決めること5つ（「同じ町」の範囲、オプションの形、城壁のある自前の敷地の地図、生成の範囲の上限、保存済みの町）を記録。同日、決めること5つの答え（端で切れた物は先まで続け、耕作地と森は変わってよい・人口から決めた町の半径に掛ける倍率を地図の大きさの欄にする・城壁のある自前の敷地も広げてよい・上限は設定で変えられ既定は町の半径の10倍・保存済みの町は今の形のまま残す）と、上限を倍率とは別の生成の範囲とする方針を§5・§6に記録。同日、W1 として地図の大きさだけを変えた時に地図の中で変わる物を工程ごとに数える比べ方（`frameW1.cli.test.ts`、生成の入力の倍率 `frameScale` と市街化の観察の口 `VectorUrbanRun.inspect`）を作り、入力を同じにしても骨格と市街化の地図の中の物がほぼ全て変わること、地図の大きさを読む所の三つの分類（地図の外の候補を捨てて次を選ぶ所、地図の大きさを町の大きさの代わりに使う所、地図の大きさで探す範囲が決まる所）と、決めること6（生成の範囲で丸ごと生成してから地図で切るか、一つずつ直すか）を§9に記録。同日、決めること6を案1（生成の範囲で丸ごと生成してから地図で切る）に決め、生成の範囲を2倍にしても生成の時間と文書の大きさがほとんど変わらない計測、W2 の流れ（生成の範囲の決め方、FMG の窓、倍率1の地図の大きさを残すこと、出来上がった文書を地図で切る処理）と決めること7〜10（地図の端にまたがる物、地図の外の住民、編集後の生成し直し、FMG側の変更）を§10に記録。同日、決めること7〜10をすべて推奨の案（はみ出す施設は未配置・地図と重なる街区は残して描く時に切る・地図の外の住民は別の数で報告・同じ町になるのは設定と seed から生成した時だけ・FMG は生成の範囲の窓で書き出す）に決め、§10.3に記録。同日、W2 のうち自前の敷地・合成した敷地の分（生成の範囲の上限 `frameLimit`、文書の枠の `townExtentMeters`・`mapExtentMeters`・`rangeExtentMeters`、出来上がった文書を地図で切る `cropVectorCityToMap`、川と水域は切らないこと、切った文書のレシピを断ること）を実装し、倍率を変えても地図の中で変わる物が地図の端にまたがる物だけになった結果を§10.4に記録。同日、W2 の残り（村の小路を除く街区の作り方の版を v70〜v76 に上げたこと、FMG が窓を町の半径の10倍まで広げて書き出す `getHandoffSiteDescriptor` とメッシュありの CE が町自身の窓 `frame.townExtentMeters` を読むこと、書き出しの時間の計測、村は地図が生成の範囲のままであること、FMG の町で見つかった地図で切る処理の直し）と、窓の狭い FMG の町の倍率1の地図で未配置 `"frame"` が増えることを§10.5に記録。同日、W3 として、残った差が地図の端で切ったことによるものだけだったこと（比べ方の直し）、綱の工房の `urban-domain` の原因（町の土地との和で小道の縁がそろえられる）と直し、36件で倍率によらず地図の中が同じになった確かめを§11に記録。同日、FMG の都市のプレビューの範囲を市壁の直径の倍率（`cityPreviewWallScale`、既定1.5）にし、CE へ渡す窓で生成した町から切り出す作り方を§12に記録。同日、W4 として CE の生成のパネルに地図の倍率（`frameScale`）と生成の範囲（`frameLimit`）の欄、文書に残す値（`context.frameScale`・`context.frameLimit`）、未配置 `"frame"` の案内を足し、村には倍率を効かせないことなどを§13に記録
- docs/plan/geojson-importer.md - 史実ヨーロッパの百年戦争（1337 年開戦、および 1360・1380・1420〜1429・1435・1453 年等の節目）を再現するため、別 SVG ではなく既存の実在地形テンプレート `EUROPE_REGION`（Natural Earth 10m＋実標高 DEM の `FMGE` ラスタ）を基盤とし、その経緯度座標系へ直接重ねられる汎用 GeoJSON（`RFC 7946` / `EPSG:4326`）インポーターの設計書を追加。Cliopatria（CC BY 4.0、Encyclopedia に出典と加工内容を明記）や Wikidata（CC0）等のデータソース・ライセンス方針（GPL-3.0 / CC BY-SA 除外）、標準スキーマ（`state`/`province`/`burg`/`culture`/`religion`/`marker`・`RelationKey`）と外部属性マッピング・年フィルタ、3 種の座標変換（`options.earthRegion`・`getTemplateLatitudeSpan()` 判定・`georefLonLatToMap()` を使う `earth-region` / `map-coordinates` / `fit-bounds`）、穴あき・`MultiPolygon` 個別パート正味面積対応 Point-in-Polygon と同一陸塊 BFS 沿岸補間・小島救済・海洋優先都市スナップ、`PackedGraph` の 0 番要素不変条件と依存順に沿った `States` / `Routes` / `BurgModule.specifyImported()` / `Provinces` 再計算・対称外交構築・参照整合クリーンアップ、コマンド外側からの `runSettlementsRebuild()` 呼び出し、`lint:sim-boundary`・`lint:world-writers`（型付きコマンド `world.importGeoJson`）・`lint:architecture`・`lint:i18n` に適合するモジュール分割、Phase G0〜G4 と決めること 7 件、および初回レビュー（R1-1〜R1-14）・修正レビュー（R2-1〜R2-4）の反映を記録。2027-01-02 の再レビュー（R3-1〜R3-13）で、Relations history への年表の取り込み（`chronicle`、Phase H）、戦史カタログの不足、地図は `europe` が最小であること、窓を動かした地図の座標変換の修正、分割後のファイルの場所を反映し、決めることは 10 件になった。同日、1337 年から時間を進めると史実と同じ年月日に出来事が起こる「予定の出来事」（§4.5、Phase H2）と、出来事の一覧 docs/data/hundred-years-war/（48 件）を追加。同日、Phase H1（過去の年表の取り込み）と H2（予定の出来事）、G0（座標変換と割り当て）、G1（読み込みと取り込み前の見込み）、G2（地図への適用と巻き戻し）、G3（取り込みの画面、翻訳、事典の出典）、G4（Cliopatria から 1337 年・1454 年の国境を切り出すスクリプトと補正表、都市の人口、`europe` での検証、1337 年・1454 年のファイルの同梱）を実装
- docs/plan/war-status-review.md - [famine-relief-and-discontent.md](famine-relief-and-discontent.md) の P5 の計測で、`autonomous` の地図では兵が届かない戦の目標が何年も残り、その国の町がすべて戦の強さ（`warIntensity`）の上限で不満を受けて一揆になること、地図の生成の `Enemy` だけで国の5〜7割が戦時体制になること（経済の校正が平和モードを要した理由）が分かった後の設計。経済の「戦の時」（`stateHasEnemy()` を無くして `stateHasActiveConflict()` に寄せ、造船所・技術・開拓の写しも）を実際の戦の最中（`isStateInActiveConflict()`）に合わせること、包囲も戦闘も無い戦の目標を待つ月数で諦め、同じ月数休ませること（`StrategicGoal.committedMonth`・`restingUntilMonth`、設定 `fmg-war-goal-patience` 既定12か月）、町の戦の強さを前線の町（戦の相手の兵が100以内）は上限2.5、後ろの町は上限 × 0.3（設定 `fmg-war-rear-burden`）にすること、決めたこと3個（ユーザーの決定）と Phase W1〜W2 を記録。W1 の実装（テストの戦を本当の戦の最中で作る `startTestWar()`、シミュレーションの golden の書き直し）を記録（W1 済み）。計測の道具（2国を戦わせるデバッグ命令 `debug.war.start`・`debug.war.end`、計測の道具の `--setting`・`--option` を確かめて先頭行に残す共通の部品 `scripts/lib/worldRunOptions.mts`）と、大きい地図の計測を遅くしていた `getHoldingsLedger()` の直しを記録（§12）。W2 の計測（4枚36か月で、戦時体制の国と、戦だけの一揆が大きく減ったこと。戦の最中の国が12か月ごとに地図全体で一斉に付いたり消えたりすること、待つ間の戦時、前線の町の広さが残ること）を記録（§11）。W3（決めたこと4・5: 諦めた目標の休みを待つ月数の0.5〜1.5倍に散らす、`autonomous` では目標に兵が向かっているか着いている時だけ戦の最中にする `isGoalUnderWay()`、前線と後ろの町の一揆を分けて出す観測）を記録（§13）。W3 の計測（4枚36か月で、戦の最中の国 × 月が W2 の4〜6割、戦の最中の国が入れ替わり、一揆が0）を記録し、終わりの条件を満たした（§14）

2026-12-08

- docs/plan/carrier-freight-payment.md - 造船の採算（[shipbuilding-viability.md](shipbuilding-viability.md) §7.2、§8.5 の1）で残した、町と自分の市場の間の荷（船の積んだ枠の86〜95%）の運び賃を誰も払っていないことと、交易の荷の運び賃が運んだ船の持ち主でなく積み出す市場の中心の町の家に入ること（`payFreight()`）に対して、今の決まり、world の4枚で町の荷の海の運び賃が払われている交易の荷の海の運び賃の約3〜7倍（取引の値の約5〜12%）という見積もり、史料、決めること（範囲・払う者・受け取る者・交易の荷の運び賃の行き先・造船の費用）、F1〜F3 の進め方を記録。ユーザーの決定（陸・川・海すべて、町の荷は町が払う、受け取るのは運んだ物の持ち主で雇った車は荷の出る町、交易の荷の海の分は船が出る時に船の持ち主へ、穀物の相乗りは輸入する市場が払う、商会の船の材料は母港の町の家が払う）、F2 の実装（`payDepartureFreight()`、`seaFreightUnitCost`、`payerBurgId`・`insufficientFunds`）、F3 の結果（払えたのは町の荷で約92%、町の財布は36か月目に2.5〜5.5%減、人口・物価・起工の数は変わらず、取引の値は5〜15%減）を記録（完了）
- docs/plan/city-simulator-facilities.md - City Simulator（`src/city-simulator/`）の施設種類を CE の施設体系（`populationFacilityRequests.ts` / `occupations.csv` / `urban.wells` / `environment.*`）に基づいて 5 業種から 14 業種（`service` 8種: `bakery`・`butcher`・`well`・`market`・`tavern`・`craft`・`church`・`park`、`industry` 3種: `guild`・`mill`・`warehouse`、`nuisance` 3種: `smithy`・`tannery`・`kiln`）へ拡充する設計書。`trade-workshop.dedicated-wet-tannery` が `shop` 部分一致で `market` に誤分類され川下の皮なめし場へ大量の住民が向かっていた問題を解消し、皮なめし場や窯などの悪臭・騒音施設を「関係者以外無用（`visitWeight: 0`、荷車のみ往来）・強い快適性低下（`disamenityRadiusMeters` / `disamenityPenalty`）」としてモデル化する方針を記録
- docs/plan/construction-wages.md - [economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した、町の建築（`ConstructionOperations`）が雇う石工・大工の賃金を誰も払っていないことに対して、町の家は町ごとに財布が1つなので町の家が払うとお金が動かないこと、ユーザーの決定（町の家の家賃を受け取る町の金庫 `burg.treasury` が家主として払う、払えない分は人手の係数を下げて建築が遅れる）、実装（`payConstructionWages()`、`construction.wages`、働く実人数 × `getSubsistenceWage()`）、テスト、計測（[construction-wages-20261208](../analytics/construction-wages-20261208.md)、world の4枚の36か月で賃金は1か月3,663〜4,996で町の工房の賃金の約半分、建築の引き出しは11〜26%増え進みは変わらず、町の工事は3〜4割減）、残したことの扱い（§7: 建築の賃金を工業の建築の手間として GDP に数える `getConstructionLabourIncome()` と段 `production:construction`、町の工房の賃金が3〜4%減ったのは建築が先に町の金庫から払うためで、町の家に入った賃金が家賃として金庫に戻って一部打ち消すこと）を記録（完了）
- docs/plan/famine-relief-and-discontent.md - [state-facility-payments.md](state-facility-payments.md) §7 に残した、行き先の無い干ばつの救済（`climate.disasterRelief`）に対して、救済の額と手段（減免・施し・穀物の買い付け）を統治形態（`state.form`）・時代（`historicalPeriod`）・為政者の慈悲（`compassion`）で変え、お金の行き先を決める設計（設計中）。今の決まり（固定額8・18、町の不満 `burg.discontent` の増減と効き目、国を越えない移住、国をまたぐ市場と市場ごとの農村の財布、蜂起が無いこと）、史実の目安（4つの手当て、形態ごとの傾向、モラル・エコノミー、逃散・強訴・一揆）を整理し、期待と受けた割合の差と、国境・同じ市場で見える他国の救済との差を不満の項（`reliefGrievance`）にすること、逃散と越境（`destinationStateIds`）、町ごとの強訴と一揆の段（`burg.unrestStage`）、設定（`fmg-famine-relief-base-cover`・`fmg-cross-border-migration`・`fmg-burg-uprisings`）、Phase P0〜P5 と決めること12個を記録。Gemini のレビューで、今ある食べ物の手当て（町の値下げの補助 `food.townRelief`、教区の施し `parishAlms`、農村の家は払えなくても食べ物を受け取ること）、凶作の売り止め（`grainDearthEmbargo`）、商人の穀物の運び、税を集める単位を足し、ユーザーの決定（Gemini の推奨案）を記録。決定は次のとおり。額は不足の穀物の量 × 平常の値段 × 救う割合。規制は入れない。`applyRelief()` を無くし、物の不足を和らげるのは在庫から実際に運ぶ穀物の買い付けだけにする。施しは町の家と農村の家に分ける。減免は年1回決める枠を毎月の税で使う。逃散はセルの人口から引き年2%まで。強訴への応えは段に入った時の1回で、折れたら不満を15下げる。一揆を鎮める仕組みは入れない。`fmg-burg-uprisings` は P4 で既定オフ、P5 の後にオン。P0 の実装（デバッグ命令 `debug.climate.setDisaster`、slice の `debugDisasterPins`、年の処理の国ごとの部分を `settleStateHarvest()` に切り出し、場面のファイル `famine-severe.json`・`famine-neighbors.json`・`famine-check.json`）と、world の4枚で指定した国が2年続けて `severe` になり、今の救済が国の大きさによらず288（国庫の1〜2%）だったことを記録。§3.4 に文献での確認（統治形態と時代の大小の順。共和制が最も大きいこと、中世の君主制はもっと小さく大飢饉の時に有力者が施しを減らしたこと、神権制の根拠が弱いこと、連合は州ごとだったこと、近世の君主制の伸びは主に規制と教区の救貧税でプロイセンの穀物倉は軍のためだったこと、ローマの配給は首都の常の配給だったこと）と、仮値の見直しの案（決めること13）を記録。P1 の実装（famineRelief.ts の救う割合・不足の量と平常の値段・払い手・穀物の買い付け `relief.grainPurchase`・施し `relief.alms`・人頭税の減免の枠、`climate.disasterRelief` と `applyRelief()` を無くした、設定 `fmg-famine-relief-base-cover` 既定0.2、決めること13は案の値で実装）と、world の4枚で不足0.4の国の救済の額が国庫の約2倍になり国庫のあるだけを払って受けた割合が0.05〜0.07になったこと、運んだ穀物は不足の約1%であること、減免を年の人頭税までに抑えたこと、町ごとの税の差し引きを P4 に移したこと、決めること14（国庫から出す救済の上限）を記録。ユーザーの決定（案C、上限を統治形態ごとに持つ。共和制0.6・連合0.5（町ごと）・神権制0.4・君主制0.25・無政府0）と実装（`FormReliefNorm.treasuryShare`）、world の4枚で上限のとおりに払い、2年で神権制の国庫は初めの65〜83%、君主制は減免で人頭税が入らず33〜36%になったこと、受けた割合は形態によらず0.03〜0.05だったことを記録。P2 の実装（reliefGrievance.ts の町の近郊・期待と受けた割合の差・町ごとの救済の不足 `burg.reliefGrievance`、町の不満の項 `RELIEF_DISCONTENT_GAIN_MAX`、`debug.find` の国の条件 `form`、観測のスクリプト `scripts/auditFamineRelief.mts`、場面のファイル `famine-by-form.json`・`famine-relief-p2.json`）と、world の4枚の13か月で救済の不足は形態ごとに付いたが、受けた割合が金庫の上限で0.01〜0.05に抑えられ、期待の大きい共和制と神権制ほど不満が上がり（平均3〜13、最大19）、40を超える町が無かったこと、決めること15（期待と受けた割合の尺度）を記録。ユーザーの決定（案A、基準 `fmg-famine-relief-base-cover` の既定を0.03にし `e_ref` を基準と同じ値にする）と、計り直しで君主制と神権制は受けた割合が期待とほぼ同じになり、国庫の小さい共和制と連合の貧しい町に救済の不足が残ったが、不満は最大4にとどまったこと、決めること16（救済の不足による不満の増え方）を記録。ユーザーの決定（案A、`RELIEF_DISCONTENT_GAIN_MAX` を4から8に上げる）と、world の4枚の25か月で、救済の不足が1の共和制は25か月で町の91〜100%が不満40を超え、連合は貧しい町の5〜25%が超え、期待どおりに救済した君主制と神権制は超えなかったこと（P2 済み）を記録。P3 の実装（burgHinterlands.ts の近郊と町から見える他国の重み、救済の不足に他国との差 `g_foreign` を足し比べた国を町に残すこと、famineFlight.ts の逃散と越境の組、移動の列の `destinationStateIds`、`state.emigration`、設定 `fmg-cross-border-migration` 既定オン、場面のファイル `famine-border.json`）と、world の4枚の25か月で国境の町が隣の国の救済と比べ、国庫を0にした神権制の国から逃散6.41と越境0.82が出て隣の国に入ったこと、君主制は減免で受けた割合が期待の約6割に保たれて不満が40に届きにくいこと、越境は行き先の町の引き受けで出る人の1割余りにとどまること（P3 済み）を記録。P4 の実装（burgUnrest.ts の強訴と一揆の段 `burg.unrestStage`、為政者の応えの施しと、決めること17で足した人頭税の12か月の減免 `burg.pollTaxRemittedUntil`、collectTaxes() で一揆と減免の町と近郊の人頭税を除き一揆の町の売上税を町の金庫に戻すこと `uprising.withheldSalesTax`・`state.uprisingWithheld`、設定 `fmg-burg-uprisings` 既定オフ、観測のスクリプトの `--setting`・`--then`、場面のファイル `famine-uprising.json`・`famine-uprising-end.json`）と、共和制の国を国庫0・`severe` に固定した3枚の48か月で、12〜14か月目に強訴、15〜19か月目に一揆が起き、減免で応えた国（2104）の一揆65町は凶作の後に全部収まり、拒んだ国は収まりが遅いか（2101、23町のうち9町）、天候で凶作が続いて収まらなかった（2103）こと、塩の出し手の口座 `salt.owner` が国庫を負にする別の問題を見つけたこと、決めること17（ユーザーの決定: 減免と、長引いた一揆の町の離反。[burg-defection.md](burg-defection.md)）を記録（P4 済み）。P5 の文献での確認（§3.5。天保の飢饉の頃でも一揆は全国で年に約40件、大きな一揆は飢饉の最も悪い年、強訴は要求が通ると解散するのが大半、凶作の一揆が国を離れた例は見つからない）と、凶作を形態ごとに2年固定した world の4枚48か月の計測（§18。凶作でない国と君主制・神権制は静かで、救済の足りない共和制と貧しい連合では国の町のほとんどが一揆になり、収まった一揆は無く、すべて一揆に12か月の離反で終わった）、計測の道具の `--then` の直しと新しいデバッグ命令、決めること18〜20（`fmg-burg-uprisings`・`fmg-burg-defection` の既定値と離反の条件、一揆の広がり）を記録。ユーザーの決定（決めること18〜20は案A。`fmg-burg-uprisings` を既定オン、離反に入る町に不満が今の一揆の線以上であることを足す `getUprisingLines()`、広がりは今のまま）と、同じ条件の計り直しで結果が変わらず、一揆に12か月いた町はみな線以上で離れ、線を下回って離れた町は紐帯で共に離れた町だったこと、決めること21（共に離れる町の条件。ユーザーの決定は案A、線を下回った町は組に入れない）を記録（§20〜§21）。決めること21の後の計り直しで離反が82町から77町に減っただけだったこと（一揆の町と強くつながる町の線は誘いで50まで下がり、一揆の収まる線とほぼ同じになる）と、決めること22（離反の線を80か65に固定するか。ユーザーの決定は案A、80に固定し `getUprisingLines()` を無くした）を記録（§22〜§23）。決めること22の後の計り直しで、離反が60町に減り、収まった一揆が18になり、2101 の共和制は国の町の3分の2が残ったが、飢えが続く 2103 の共和制と 2101 の連合では町のほとんどが離れたことと、決めること23（`fmg-burg-defection` の既定値。ユーザーの決定は案A、既定オフのまま）と、P5 の終わりと別の作業として残したことを記録（§24〜§26、P5 済み・実装済み）
- docs/plan/fmg-hardcoded-text-i18n.md - 表示言語を日本語にしても FMG の画面・通知・地図の上の文字が英語のまま出ることに対して、React の部品に直書きした英語（103ファイル・約1,000か所、翻訳を一度も使っていないダイアログ20個）、React の外の通知 `tip()`（約330）・ダイアログの題（約130）・確認のダイアログ、生成器が世界に書く英語（バイオーム名・国の形・マーカーの説明など）を調べた結果と、画面の文字列を訳語の一覧に置き、保存データの英語は変えずに表示の時に訳し、新しく保存する物には識別子を書き、生成器は i18n を読まない方針、直書きを拾う検査（`lint:i18n`、減る方向だけの許可リスト）から始める I0〜I5 の段、決めること6つ（生成器が書く名前、地図の上の文字と書き出す絵、検査の拾い方、開発用の画面、upstream 由来の文、地方の役職名の仮訳）を記録。同日、Gemini のレビューを確かめて反映し、説明の吹き出し `data-tip`（78ファイル・約1,025か所）とボタンの一覧・トーストを数に足し、`lint:sim-boundary` が `src/i18n/` をコアから禁じていること、操作のコードがダイアログを開く時に渡す題がほとんど使われていないこと、すぐ消える通知は呼んだ時の言語で出す範囲、決めること7（訳語のファイルを分けるか）と、決めること1〜6の推奨を記録。同日、決めること1〜6を推奨案で、7を案B（最上位の区画ごとにファイルを分ける）で決め、I0 として直書きを拾う検査 `lint:i18n`（構文木、`scripts/i18n-allowlist.json` に 2,484 か所・112 ファイル）と `dialogs.*` の `dialogs.en.json`・`dialogs.ja.json` への分割を§9に記録。同日、I1 として翻訳を一度も使っていない20ダイアログと `SelectionDialog.tsx` を訳語の一覧へ移し、検査に `tip` の属性と略語の除外を足し、許可リストが 2,151 か所・91 ファイルになったことと、I4・I5 に残した物を§10に記録。同日、I2 として直書きの多い12ファイルを訳語の一覧へ移し、検査に条件の式の文字列を足し、国・州の形などの選択肢を I5 で使い回せる `formNames` に置いたこと、許可リストが 1,182 か所・83 ファイルになったことを§11に記録。同日、I3 として残りの83ファイルを訳語の一覧へ移して許可リストを空にし、共有の部品の区画 `components.*`、`Trans` で訳した説明、`FrontierStatusPanel` の書き直し、I4・I5 に残した物を§12に記録。同日、I4 として `lint:i18n` を `.ts` と通知・確認の関数の文へ広げ、88ファイル・607か所を新しい区画 `messages.*`（`messages.en.json`・`messages.ja.json`）へ移し、部品が読まないダイアログの題を消し、シミュレーションのコアからの通知をキーと値で渡して画面の側で訳す形（`SimulationMessage`）にしたこと、画面の案内とサーバーの誤りの訳、`GenerationPipeline.` の付いた英語の誤りの修正、残した物を§13に記録。同日、I5 として生成器が書く名前（国と州の形、文化と宗教の型、バイオーム、町と道のグループ、職種・御用契約の分野）を生成器の英語と一致する時だけ表示の時に訳す `src/i18n/generatedNames.ts`、凡例の題とバイオームの項目を描く時に訳すこと、開拓の状態・所領の方針と工事・地形の手順の訳、訳さなかった物と残した物を§14に記録
- docs/plan/fmg-i18n-remaining-text.md - fmg-hardcoded-text-i18n.md の I0〜I5 で残した英語を調べた結果と方針。シミュレーションのコアの操作が返す結果の文（16ファイル・178か所、`PlayerCharacterPanel` などが `tip()` にそのまま渡す）、検査（`lint:i18n`）が拾わない `.ts` の画面の文字列（セル情報・船の状態・Charts Overview の指標・生息地・水利の吹き出しなど）、画面に出る例外、決めること1の一覧の外の保存データ（川の種類・称号の終わった理由・研究の席の名前・生息地・教会のメモ・外交の年代記）、CSV のファイル名に付いた `GenerationPipeline.` の誤りを記録。結果は英語の文と並べてキーと値を返して画面の側で訳す方針、J0〜J4 の段、決めること6つ（結果の訳し方、外交の年代記、称号の終わった理由、教会のメモ、宗教の形の入力の欄、職種の英語の表示）とその推奨を記録。Gemini のレビューを確かめて反映し、6つとも推奨案で決定（結果は `SimulationMessage` を再利用、訳しが要る埋め込みの値は識別子で渡す、称号の終わった理由は `formatOfficeExitReason` とまとめて画面と CSV に通す、教会のメモは既定の英語と一致する時だけ訳す）。都市の下見の例外・宗教の形の欄・職種の英語の名前を J0 に割り振った。同日、J0 として CSV のファイル名・列の見出しと国の形の区分の表に残った `GenerationPipeline.` の誤り、訳語の無いレイヤーのプリセット4つ、保存の催促、Craft Calibration の職種の英語の名前、宗教の形の入力の欄を直し、都市の下見の例外は画面に出ていなかったことを§7に記録。同日、J1 として操作の結果の文を移し、`SimulationMessage` の値に決まった名前（メッセージ）と生成器が保存した名前（`SimulationGeneratedName`）を置ける形、コアの `resultMessage`・`resultError` と画面の `translateActionResult`、Economy の13ファイル・178か所の `messages.economyActions.*` への移動、画面に出ないので移さなかった Characters の4か所と英語のまま渡す値を§8に記録。同日、J2 として §2.2 の表の物（Cell Info の値と吹き出し、生息地の名前 `habitats.*` と `getHabitatLabel`、船の状態と造船所、Charts Overview の指標・実体・題、地図の上の水利の吹き出し、交易の詳細の輸送、借金の交渉の注意書き）を訳語の一覧へ移したこと、Goods Distribution は既に訳されていたこと、J2 に残した物（`mapInteraction.ts` ほか）を§9に記録。同日、J2 の残りとして WebGL の吹き出し（`messages.mapPick.*`）、訳語の無かったレイヤー6つ、タイルの書き出し、交易の詳細の出航の理由、下水・電力網の吹き出し、各画面の知らせを移したこと、外交の年代記・戦いの名前・CSV の見出し・既定の地帯の名前などを英語のまま残した理由を§10に記録。同日、J3 として川の種類（`formNames.riverTypes`、`getRiverNameLabel`）、研究の席と護衛の役割の名前、称号の終わった理由（`titleEndReasons.ts` の `reasonKey` と、`formatOfficeExitReason` をまとめた `formatTitleEndReason`）、教会の既定のメモ（`CHURCH_PROFILE_NOTE`）を表示の時に訳すようにしたことを§11に記録。同日、J4 として `lint:i18n` が通知の関数と属性に渡す配列の要素（`.join()` を通す物を含む）を拾うようにし、拾った物が0件のままであることを§12に記録
- docs/plan/market-stock-draw-payments.md - [unpaid-payments.md](unpaid-payments.md) §5 に残した、市場の在庫から代金無しで引く使い手について、world-2101・2103 の12か月で在庫のチャネルと品の流れの区分ごとに引き出しの値を数えた洗い出し（町の建築と宿屋が1か月約2,210〜4,000で最も大きく、葬式約262〜533、国の軍の注文の品約18〜74、樽約100〜155、軍の物資0）、造幣（貨幣の量の既定 "on" で払われている）と製錬（賃加工）は払われていること、薪・泥炭は代金無しで市場に入り代金が農村の家に入るので引き出しの代金も在庫の持ち主に払う方針、国の軍の注文の品で国の支え・市場の買い取り・代金無しの引き出しが重なっていることと案 A・B、Phase M1〜M3、決めること4つを記録。Gemini のレビューで足した点（冶金の国の調達を着いた時に市場が買う、注文の材料の `stateFunded`、干し草の預けた分、造船と冬の屠畜の薪、建築の引く順、葬式の香、樽の2回の引き出し）、ユーザーの決定（薪・泥炭は農村の家へ、建築は町の家、国の軍の注文の品は案 A で国が市場から買い国の工房の支えを外す、葬式は払える分だけ）、M1・M2 の実装（`payForStockDraw()`・`creditStockOwner()`・`payForDrawnStock()`、`construction.materials`・`metallurg.purchase`・`military.supplies`・`procurement.metallurgSale`）、M3 の計測（[stock-draw-payments-20261208](../analytics/stock-draw-payments-20261208.md)、建築で町の家が1か月1,918〜3,483を払い約95%が薪で農村の家へ、建築の引き出しは16〜28%減ったが進みは変わらず、国の冶金の注文の残りは1〜17%増）を記録（完了）
- docs/plan/payment-verification-scenarios.md - [unpaid-payments.md](unpaid-payments.md) の計測で、world の4枚の36か月に国の船の材料の支払い・国が調達した造船の材料を市場が買う支払い・家畜の群れの運び賃が一度も起きなかったことに対して、地図の生成を繰り返さず、計測の地図の上でデバッグ命令と場面のファイルで場面を作る設計。国の艦隊の目標を上げる命令（`debug.fleet.setTarget`、`shortfall` で今の船の数＋N）と国の造船所で国・町・市場を引く条件、国の造船所の材料と調達の場面のファイル、計測のスクリプトの `--commands` を記録。world-2101 の90日で群れが一度も出ず、家畜は牧場から隊商を通らずに市場に入り、家畜を他の品と運ぶ町の荷（155件）では歩く家畜の運び賃が車の持ち主に入っていたことから、歩く家畜の陸の運び賃を追い手（荷の出る町の家）に払う案、Phase P1〜P3、決めること3つを記録。P1 の実装（`debug.fleet.setTarget`、find の条件 `hasStateShipyard`・`shipyard`、場面のファイル `state-yard-short.json`・`state-yard-no-funds.json`、`scripts/auditCarrierFreight.mts` の `--commands`）と、golden の地図で国の造船所が起工して105日目から材料の代金を払ったこと、simulation-debug-commands.md §5.6 の支払い先の訂正を記録。ユーザーの決定（車が関わらないなら歩く家畜の陸の運び賃は追い手に払う）と P2 の実装（`payDepartureFreight()` で車の枠を取らない家畜の陸の分を `drove` へ、海や川を含む経路の家畜は今までどおり）、P3 の計測（[payment-verification-20261208](../analytics/payment-verification-20261208.md)、world の4枚の36か月で国の材料の代金と市場が国から買う支払いが出たこと、歩く家畜の運び賃が毎月出たこと、国庫を一度0にしても月々の収入で戻り国庫不足の場面は作れなかったこと）と、決めること4（国庫不足の場面の作り方）を記録。ユーザーの決定（国庫の固定を足す）と実装（`debug.economy.setStateTreasury` の `pin`、`debugTreasuryPins`、`applyEconomyDebugPins()`）、固定した場面で国の造船所が4枚とも国庫不足で止まったことを記録（完了）
- docs/plan/state-facility-payments.md - [economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した、国の施設（薬屋・病院・ダム・堤防・電信・化学の工場・発電所など約20種）の費用を国庫から引くだけで行き先が無く（`debitTreasury()`、`chemMed.spend`）、材料も代金無しで引く（`consumeNamed()`）ことに対して、ユーザーの決定（費用は施設の町の家への賃金、材料は引く時に国庫が市場の買い値で別に払う、干ばつの救済は別に扱う）、実装（`debitTreasury()` の町の引数、`consumeNamed()` の `payerStateId`、`consumeForSmelting()` の `paidChannel`、`chemMed.materials`）、テスト、計測（[state-facility-payments-20261208](../analytics/state-facility-payments-20261208.md)、world の4枚の36か月で費用は国の総計24,522〜26,973、施設を作る1か月目が最も大きく、材料の代金は費用の約3%）、残るもの（干ばつの救済、技術の教え・水銀の療法・蒸気の代金無しの引き出し、実験の工房の寄進）を記録（完了）
- docs/plan/uneaten-live-animal-payment.md - [economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残した、馬・駱駝など食べない家畜（`isUneatenLiveAnimal()`）を市場が代金無しで受け取り（`takeUneatenLiveAnimals()`）、売れる月数分を超えた分を代金無しで農場へ戻す（`rural.farmReturn`）ことに対して、ユーザーの決定（受け取りは農場の売り値で払い払えない分は付け、戻す分は農場がその時の売り値で買い戻し、払えない分は市場に残す）、実装（`payForUneatenLiveAnimals()`・`returnUneatenLiveAnimals()`、`buyRuralGood()` から切り出した `getFarmgateIntakePrice()`・`payFarmsForRuralGoods()`、`rural.liveAnimalPurchase`・`rural.liveAnimalReturn`）、テスト、計測（[uneaten-live-animals-20261208](../analytics/uneaten-live-animals-20261208.md)、world の4枚の36か月で受け取りの代金は1か月491〜750、戻しはほぼ1か月目に保存の在庫をまとめて戻す分だけで買い戻しは7,964〜13,625、最初の実装の値段が高すぎたので今の在庫の値段に直した）を記録（完了）
- docs/plan/unpaid-payments.md - 運び賃の後に [economy/navy-wage-rounding.md](economy/navy-wage-rounding.md) §8 に残った、誰も払っていない支払い5つ（穀物の相乗りの主食の代金、国の調達の運び賃と品の代金の行き先、家畜の群れの運び賃、国の船の材料、余りの船の材料と船）に対して、今の決まりとユーザーの決定を記録。決定は、相乗りは着いた時に輸入する市場が原価で払う、国の調達は運び賃を運んだ物の持ち主へ・品の代金を売る市場の財布へ、群れの運び賃は出る町の家へ、国の船の材料は国庫が使う時に市場へ払い、国が調達した造船の材料は着いた時に市場が国から買う、の5つ。あわせて、実装（`payCoLoadPrice()`、`payForProcurement()`、`payDepartureFreight()` の国の払い手と `drove`、`payerStateId`、`sellToMarket()`、余りの船の `insufficientFunds`）、テスト、残る代金無しの引き出し（冶金・軍・建築・造幣・製錬）、world の4枚の計測（相乗りの主食の代金は1か月830〜1,720、国の造船所と家畜の群れの支払いは起きなかった。計測の遅い world-2106 を world-2113 に替えた）を記録（完了）

2026-12-07

- docs/plan/city-simulator.md - メッシュなし CE の施設配置（`generatePopulationFacilities`）に店舗の徒歩圏・収容人数・住民の快適性評価を追加すると自動生成が遅くなること、および将来の手動配置による都市シム化を見据え、独立サブシステム **City Simulator**（`src/city-simulator/`、URL: `http://{host}:{port}/Fantasy-Map-Generator/city-simulator/`）として切り出す設計書。○□☆の市壁・幅付き道路グラフ・住宅／店舗ドットの空間モデル、道路距離ベースのキャパシティ割当と快適性評価（`evaluateCoverage` / `SHOP_SPECS`）、次ホップ表による「Zombies Aren't Real」風の住民ドット移動と道路流量・混雑度ヒートマップ（`stepSimulation`）、CE の `CityDocument` との双方向接続方針、および段階 1〜2 の最小プロトタイプ実装状況を記録
- docs/plan/freight-per-km.md - 造船の採算の V2 で、船の値に対する海の運び賃が史料の約1/5だったことを受けた設計。照合の運び賃（`getTransportCost()`）は経路の長さを地図の対角線で割っていて、1 km あたりの運び賃が地図の大きさに反比例し、係数 0.5 も史料で合わせていなかった。これを km あたり（地図の単位 × `distanceScale`）にする。史料（Masschaele の陸:川:海 ≒ 8:4:1 と陸の穀物1 km 約0.25%、ボルドーのワインとバルト海の穀物の遠い海の運び賃）を記録し、陸を穀物1 km で値の0.25%（world の地図の約3.7倍）、海の係数を0.1から0.05にする（ユーザーの決定）。両方をシミュレーションの設定（`landFreightPercentPerKm`・`seaFreightFactor`）にし、前の式は残さない。運び賃を使う所、商人の穀物の運びの既決の行との関係、Phase F1〜F3（world の4枚の36か月で前後を比べてから造船の採算の V3 へ）を記録
- docs/plan/merchant-yard-material-supply.md - 造船の速さを年30点にした後の golden の地図で、商会の造船所（町35、市場2）が1,095日のうち1,065日 Tar と綱を待って進みが0点のままだったことに対して、商会の造船所の材料がどの需要（町の工房の作る量、森の窯の目標、市場の間の交易の需要、国の調達）にも入っていない原因（[shipbuilding-merchant-material-procurement.md](shipbuilding-merchant-material-procurement.md) §2.4）を整理し、月の見通しに商会の船体を入れて市場ごとの不足にまとめ、川船の材料と同じく工房と窯の目標に足し、交易の需要にも足して商人に運ばせる案A（推奨）と、市場の金庫で払う発注の案B、国が払う案Cを比べた設計。案Aに決めた。需要は総量で持って交易にそのまま足し、工房（作る量の上限と順位）と窯（国の発注の残りと足し合わせる）は読む時に在庫を引くこと、造船所ごとの3か月の枠を市場の発注・自分の列・余りの船の列の順に配ること、進み＋貯めた仕事で起工中を判定して自由都市も数えること、Wood は造船所の森で伐れる分を引くこと、読み込んだ直後の空白、影響6つ、Phase M1〜M3 と決めたこと5つ、M1〜M3 の結果を記録（M2 の golden の監査で、町35はガレオン船を1隻造り、材料の待ちは1,065日から213日になった。M3 の world の4枚では、待ちが小さな市場の造船所1〜2か所の帆と綱に集まり、町の工房の働き手が足りず交易でも届かないことを決めることとして残した）
- docs/plan/shipbuilding-viability.md - 船を造る前に、造る費用と船があることで出る利益を比べ、利益が費用を明らかに上回る時だけ起工し、利益が怪しいか費用が上回る時は造船を計画しないためのユーザーの方針（造船の赤字額、船の利益、遅れの機会損失、判定、すでに使われている船の記録から市場の環境ごとの利益を計った統計を目安にすること）を受けた設計（設計中）。今の決まり（国の船は艦隊の目標、市場の注文の船は海の荷が船を待った時、商会の自分の列と余りの船は稼ぎを見ずに造り、材料は誰も払わない。運び賃は荷を積み出す市場の中心の町の家に入り、船の持ち主に入らない。国の船は商人の荷を運ばない。航海で失われても船は30日の修理の後に戻る。船ごとの稼ぎの記録は無く、商会の船に維持費は無い）を整理し、計算の流れの案、船ごとに記録すること、統計を分ける環境の軸、遅れの機会損失の使い道、Phase V1〜V4 と決めたこと5つを記録。利益は1隻増やした時に増える運び賃（既存の船の平均でなく、船が無くて待った荷の分）とし、遅れの機会損失はこれに含める。費用は判定のためだけに計算し支払いは運び賃の行き先と組で別に決める。1隻増やした時に増える運び賃は、港の船を待った荷の運び賃と1隻が1年に運べる量の小さい方とし、その港の直近の記録を使って、記録が無い時は環境ごとの統計を使う（ユーザーの決定）。回収の年数は設定（`fmg-shipyard-payback-years`）で、既定値は V2 の後に決める。運び賃は積んだ時に払い終わるので、失った航海の分は引かず、修理の日は運べる量に入れる。船を待った荷は積む枠の数だけで品を持たないので、取引の段で観測し、積めなかった在庫が翌月また出る分を数え直さないよう荷の組ごと・月ごとに確かめる。統計は港に船を待った荷があった環境の中で出す。船の稼ぎは運び賃の海の区間の分だけとし、同じ不足で何隻も起工しないよう起工中・注文中・空荷で向かう船の運べる分を不足から引く。運び賃は物価で動かず材料の費用は動くので、C と P の尺度、型の選び方、港の単位、直近の記録の月数は V2 の後に決める（§3.3）。自分の森の Wood を費用に数えるかは V2 の表を見て決める。判定は25%点の利益が費用以上なら起工（倍率は掛けない）。国の船は対象外。市場の注文を取り下げた後の再注文の間隔と余りの船の扱いは V3 の記録で決める。V2〜V4 の結果（運び賃を km に比例させた後、町と自分の市場の間の運び賃を払わない荷が船を待った量は交易の荷の1〜36倍あり、これも P に入れて港の直近12か月の記録を保存データに持つこと。待つ月が出たり消えたりして25%点はほぼ0になるので平均を使うこと。判定を入れると約710件の起工のうち26件しか起工せず、運ぶ量・人口・物価は変わらず、待つ荷が一部の地図で2〜3倍になること）と、判定（`fmg-shipyard-viability-check`、新しい地図で既定オン）と回収の年数（`fmg-shipyard-payback-years`、既定5年）の設定を記録（完了）
- docs/plan/shipyard-build-speed.md - 造船所1か所の仕事が年2点（`SHIPYARD_BUILD_POINTS_PER_YEAR`）でガレオン船に30年かかり、golden の地図で4年回しても材料の待ち無しに船体が1隻もできないことに対して、史料（契約のスループ4〜7か月、ブレーメンのコグ約1年、ガレー6〜12か月、メアリー・ローズ約18か月、スペインのガレオン船約2年、蒸気船 Great Western 進水まで13か月）から年30点にする案A（推奨）と型ごとに年数を持つ案Bを比べた設計。案Aに決めた。速くすると国の造船所と商会の造船所の自分の列が上限なく船を増やすので、国の船は生成の時の艦隊の決まりの数を目標にして生成の時に保存し（初期艦隊を置かない地図も普通の決まりの数、古い地図は読み込んだ時の数）、修理中と起工中の船も数え、目標に届いた国の造船所の空いた仕事は商会の注文と余りの船に回し、商会の自分の列は港の泊まりに入る最大の型までにして母港の船を航海中も含めて数え、材料を引き出す単位を0.5点から2.5点（約1か月）にし、見通し・次の船の先買い・初期在庫を目標までの船に合わせる。影響8つ、設定（`shipyardBuildPointsPerYear`、鍵 `fmg-shipyard-build-points-per-year`、既定30）、Phase S1〜S3 と決めたこと15個、S1・S2 の結果（S2 の golden の監査で、国の造船所は目標で止まり、船を外すと目標まで造り直した。生成の時の艦隊が港の泊まりの数を超えて母港を置くので、商会の造船所は起工しなかった）と、港の泊まり（`computePortCapacity()`）を約3.3倍にして生成の艦隊を段ごとの泊まりの8割までに置く見直しを記録。S3 の world の4枚で、国の造船所は目標で止まり、商会の造船所は36か月で11〜44隻を造り、造船の綱・帆を町の工房と森の窯がほぼ埋めた
- docs/plan/shipyard-material-pricing.md - world-2104 の市場7の商会の造船所が綱を待ったのに町の工房が採算の判断で作らなかったことに対して、綱・帆・Tar の値段の需要（`calculateGoodDemand()`）が家計と工業の係数の無いこれらの品で常に0で、造船所の需要（国・国以外とも）が値段に入らず、在庫が0でも値段が材料の費用＋上乗せ×1で頭打ちになる原因を整理し、造船所が次の1か月に使う材料（国の船体は残りの材料、国以外は3か月の枠の材料から、年の仕事の点÷12の分。Wood は除く）を加工品の値段の需要に足した設計と実装（`ShipyardPriceDemand`）。world の4枚で、商会の造船所の材料の待ちは 2104 で79日から7日、2103 で558日から162日になり、2101・2106 の村の造船所の待ちは変わらなかったことを記録

2026-12-06

- docs/plan/dom-free-generation.md - [upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U2 6. の詳しい設計。生成の流れを世界の初期値・準備・段の一覧・段の確認・コミット・描画・地図ができた後の処理・その完了の受け手の8つに分け、段の一覧を `lint:sim-boundary` の入口に足すと禁じたモジュールは許可済みの `viewContext` だけで、残りは `**` 31 か所と誤検出 1 か所であること、一時的なスクリプトで Node の生成から保存・30 日の進行まで DOM の失敗無しに通り Node の中では同じ種から同じ地図になることを記録した。ブラウザと Node が違いうる所（`**`、起伏のアイコンの描画が生成の乱数を使うこと、土地利用と経済の決済の期の始め直しが UI の層の受け手にあること、Node が `fmg:generate-post-core` を出さないこと）、準備を `generationPrepare.ts` へ移して `SimulationHost.generate()` を足す案、G1〜G6 の段、決めること5つ（`**` の扱い、描画の乱数、Node のキャンバスの大きさ、Node での PNG の高さの地図、完了条件の比べ方）を記録
- docs/plan/forest-tar-kilns.md - Tar の家計の行を外して綱のレシピにタールを足した後、Tar が町の職人の枠を持たず利益の順位で負け続けて golden の綱が年149巻から12巻に減ったことに対して、[forest-glasshouses.md](forest-glasshouses.md) と同じ作りで、市場の松の森（`pack.cells.canopy` の `conifer`・`mixed`）の農家がタールを焼き、町の綱の下限・綱と造船と川船と市場の間の出荷の引き出し・造船の発注の残りから決めた在庫の目標まで焼いて川船の材料の不足を足し、窯のある市場では町の工房の4つの経路（校正の目標、国の注文の段、材料を先に作る経路、利益の順位）から Tar を外す設計。海軍輸出と商人の注文を数えない理由も記録。フィンランドの史料（農民の副業、1樽に木5〜6 m³、農家1戸の年の上限24樽）、設定（`forestTarKilns`・`tarKilnBarrelsPerHousehold` 既定10・`tarKilnReserveMonths` 既定3）、Phase T1〜T3 と決めること4つ（1戸の量、窯の木炭、窯の無い市場、手間）を記録
- docs/plan/load-migration.md - [upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U7 の詳しい設計。移行とそれに近い処理が `.map` の `auto-update.ts`・`.map` の取り込み・`.fmg` の復号・拡張の保存データの型・`normalizeLoadedWorld()`・拡張の `fmg:world-loaded`・読む側の補いの7か所に分かれ、FMG の `VERSION` が 1.125.1 のまま変わらず `.fmg` の移行の版に使えないこと、`.fmg` の本体の移行が版を見ずに形で判定していること、拡張の保存データが版を持たず `migrate` を通らないこと、経済の商品の一覧の移行 61 個が読み込みのたびに走ること、月の決済や画面の中で古い形を補う所があることを記録し、形の変換・読み込み後の移行・修復・派生データ・設定の取り込みの5つに分けた一覧、本体と拡張の版の区画と読み込み後の移行の版の案、M1〜M6 の段、決めること5つと、M1（固定データ6つで実際に動く移行の記録。一度移行して保存した世界ではどの移行も動かないこと、`master-character-opening.fmg` で経済の移行が失敗すること）の結果を記録
- docs/plan/options-sections.md - [upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U5 第1段の詳しい設計。`OptionsState` の設定の値 141 を、upstream の判定に時間進行を足して地図（地図に保存している 45、ブラウザにだけある 24）・生成 47・アプリ 21・スタイル 4 に分けた一覧と、`OptionsState` と地図の両方にある二重の値 45 を記録し、`culturesSet`・`fireSpiritsEnabled`・`gremlinsEnabled`・`maxWarDisparityRatio*`・`romanceDiversity*` が地図に書かれず、時間進行の `culturesSet` がブラウザの値を読むこと、`romanceDiversity*` の欄が効かないこと、Units Editor が読み込んだ地図の値を見せないこと、`.fmg` と `.map` で写す項目が違い読み込みがブラウザの鍵を書き換えることを記録した。地図の側だけを正とし `OptionsState` を次の生成の要望にする O1〜O5 の段と、決めること3つ（読み込みの後の生成の欄、古い地図の値の埋め方、生きたまま変える範囲）を記録
- docs/plan/options-three-sections.md - [upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U5 第2段の詳しい設計。第1段の後も、時間進行が読む `heightExponent`・`distanceUnit`・人口と兵と技術の切り替えなど、ブラウザにだけある地図の値が `OptionsState` に 24、その外に経済の較正の切り替え（`applyCalibration`）と貴族の人物の偏り（`nobilityCharacterGenerationBias`）があり、同じ `.fmg` がブラウザによって違う結果になること、鍵と好みが `localStorage` の同じ名前の空間にあること、Node の `--settings` が `OptionsState` に届かないこと、`world.options` が境界で検査されないことを記録し、`map`・`generation`・`app` の3区分とスタイルの置き場、鍵、一生、境界の検査、守ること4つの形、K1〜K7 の段、シミュレーションへの影響、決めること9つ（地図の値の形、生きたまま変える欄が要望を書くか、拡張の設定の置き場と古い地図での埋め方、設定の取り込みの置き場、検査の作り方、ブラウザの保存の形、スタイルの4つ、拡張の公開口、鍵の無い地図の値を次の地図に引き継ぐか）を記録
- docs/plan/rope-demand-floor.md - 町が綱を校正の下限（1人年0.002巻）まで作るのに、家計は綱を買わず（`residualWeight` 0）、使い道は造船・川船・出荷の注文だけのため、1年目に下限の3か月分（454〜941巻）を作って窯もその材料の Tar を焼き、36か月目の綱の在庫が3年目に使う量の4〜20年分残ったことに対して、帆（`Sails`）と同じく注文を正本にして下限を基準の町で月0.05ロットにし（案A）、Tar の下限もそれにそろえる設計。下限が綱職人の人数から決まった経緯（craft-demand-calibration.md §5）、家計が陸の綱を買う案B（タールを塗らない綱が要り、量の史料が無い）、在庫の月数だけ下げる案C、案Aの影響6つ、Phase R1〜R2 と決めること3つを記録
- docs/plan/shipyard-hull-material-orders.md - 国の造船所が毎日・造船所ごとに材料の需要を知らせ、調達が1回0.01〜0.14単位の発注を毎日やり直し（golden の地図で1年1047回、川船が無く全て出なかった）、蒸気以前の川の経路の荷の下限（運賃が川船1隻の賃金以上）にも届かず、同じ市場の造船所の需要を足さず、未充足の回数（`priorityCycles`）を日で数えていたことに対して、造船が数年がかりの仕事で材料が起工した時に分かりロスも無いことから、船の型を起工した時だけ選ぶようにし（今は作っている途中でも毎日選び直す）、Shipbuilding が月に1回船体の残りの材料を知らせ、Economy が国・市場・品ごとにまとめて先の期間の仕事の分を発注し、川の経路の下限は今の船体の残りまで量を増やして満たし、止まった発注は月に1回だけやり直す設計。今の作りとの違い、決めること4つ（先の期間の既定値、届いた材料の置き場所、次の船体の材料、商会の造船所の列）と Phase H0〜H4 を記録
- docs/plan/simulation-debug-commands.md - 水銀療法の材料をブラウザで確かめた時、辰砂の鉱山が生成の時に開かず、開いても辰砂が運ばれず、薬学の人物もいなかったように、確かめたい場面を地図の生成だけでは作れず、技術の段階も下げられないので地図を最初から作り直すしかないことに対して、世界の値を一つずつ直に変えるデバッグ命令（`debug.<対象>.<動作>`）をそろえる設計。不変条件（段階を下げない、保存則、鉱山の近さの条件、国庫と外国から買う方針）を守らずに全てを制限なくできるようにしつつ、技術の前提のつながりだけは守って上げる時は前提を、下げる時は後の技術を連鎖して変え、毎月計算し直す値には固定（`pin`）を持たせ、乱数を引かず、技術・国・町・鉱床・鉱山・市場・運搬・人物・年の処理・読み出しの命令の一覧、命令を並べた場面のファイル（時間を進める段、条件で地図の ID を引く `debug.find` を含む）をブラウザと `npm run sim -- --commands` から流す方法、命令の記録（`SimulationContext.debug`、God mode の印を兼ねる）、辰砂から水銀療法までを確かめる場面の例、Phase D0〜D5 と決めること2つを記録。統治形態を変える `debug.state.setForm`、為政者の性格を書く `debug.ruler.setPersonality`、町の不満を書く `debug.economy.setBurgDiscontent` を足し、場面のファイルの持ち主の表に `debug.war.*`・`debug.ruler.*`（Nobility）を足したことを記録（[famine-relief-and-discontent.md](famine-relief-and-discontent.md) P5）
- docs/plan/technology-tree-and-erroneous-knowledge.md - 技術グラフが表の技術概要でしか見られず、火薬・冶金から銃が取れるつながりが技術の側から見えないこと、医療の技術がすべて正しい知識として扱われていることに対して、`3d-force-graph` で x 軸を時代に固定し、分野を x 軸の周りの角度に置いて y・z を力学に任せる 3D の技術ツリーのダイアログ（`technologyTree`。2D の段組みを自前と `@dagrejs/dagre` で比べた Phase 0a の結果と、3D に改めた経緯を含む）、Good の `requiredTechnology` と軍の兵科の `requiresTechnology` から集める解禁の一覧、および当時は正しいと信じられた誤った知識（`validity: "erroneous" / "wrongButUseful"`）を同じ評価器で広め、置き換える知識（`supersededBy`）の採用で段階を下げずに実践の割合（`abandonment`）だけを廃れさせる仕組みの設計。四体液説・瀉血・水銀療法（梅毒 `greatPox` を新設、近世は辰砂の燻蒸）・瘴気説（誤りだが衛生に役立つ）と、それを置き換える数量的臨床観察・細菌説・ヒ素系化学療法の7ノード、効果を `medicalDoctrinePolicy.ts` に一本化して `medicalCareScales()` に掛ける方法、Phase 0〜4と決めること6つを記録
- docs/plan/town-demand-coverage.md - 大航海時代に始めた golden の地図で、生成の時に造船所の市場へ置いた帆を最初の月に町の区分購入が買い、造船所が始めから帆を待っていたことに対して、[craft-demand-calibration.md](craft-demand-calibration.md) で決めて市場の値段の需要にだけ入っていた校正の被覆（`consumerCoverageForCategory`、帆・武器・馬具・長靴・道具などの区分の被覆を0）を町の区分購入と工房の需要にも使い、外れた品の分だけ区分の目標量を縮め（`buildDemandTargetScale`）、1人あたりで校正した品は区分購入を月の量までにする設計。被覆だけを変えると区分に残った Tar が買い尽くされて造船所の待ちが183日から1644日になった副作用、被覆の変わる14品の表、範囲外（目録の被覆を直に読む所）、4枚の地図の36か月の計測の方法と、未確定事項（Tar の供給、始めの帆の材料、1人あたりの品の家計の行き先、市場の値段の需要）を記録

2026-12-05

- docs/plan/ce-meshless-deferred-land-use.md - メッシュなしCEの耕作地（`environment.landUse`）が市街化の最後の工程として一緒に作られ、村では生成時間の42%を占めて操作が戻るのを待たせていたことに対して、町の主要な要素を描いた時点で操作を戻し、耕作地をバックグラウンドで作って Undo の段を増やさずに足す（既定）か、追加ボタンで作るかを選べるようにし、保存・出力は作成中の耕作地を待ち、表示のトグルを足す設計。後から作っても同じ耕作地になることの確認と、L1〜L4 の段階を記録
- docs/plan/ce-meshless-river-bank-walls.md - メッシュなしCEで片岸の川沿いの町の円い市壁が川に掛かり（Abegunoduで水上の壁20%）、Burg Editorのプレビューは施設の配置（`facilityLayout`）が無くFMG連携と違う形になっていたことに対して、プレビューの既定を medieval-facilities にし、川と平行な最大幅の両端から川岸へ直角に壁を下ろして川沿いを開け、囲む土地を超えないよう壁を縮め、端を川の中に基礎を建てて伸ばし、対岸は郊外とする設計。R1〜R4の実装と計測、閉じた壁のままの稜堡式・町の堀・内側の市壁・町の一部を囲う壁への適用（R5）の決めること、提案のみの2件を記録
- docs/plan/ce-workhome-exposed-sides.md - MVのTrade Workhomes（Opus版）の左右の壁が界壁（`party-wall`）として窓も軸組もなく、CEで角地・列の端や隣家が低い時にのっぺり見えることに対して、メッシュなしCEの3D表示の時に隣の住宅・施設から左右の側面ごとに見え始める階を判定し、見える側面だけに仕上げごとの軸組・隅石・押縁・小窓・煙突の張り出しを描く設計。保存データは変えない。決めること5件、S1（モデルとMV）・S2（CEの判定）の実装と計測、残るS3（CEの画像での確認）を記録
- docs/plan/grain-milling-methods.md - 町の粉の不足（world-2201・2203で欲しい量の34〜38%、地図全体の水車・風車は史料の約5〜9%）を町の水車の数を増やすだけで埋めず、適した川の無い町・風車を建てる財の無い町を考えて、主食をパン・粥・エールの形で食べ、パンの粉を水車・風車・役畜の臼・手臼の安い順に挽き、挽けない分は粥で食べる設計。臼1組の挽く量・数・働き手（Langdon、Holt）、食べ方（Dyer、Campbell & Overton）の史料を確かめの段（A・B・C）付きで整理し、町と村の水車の数を需要と置ける場所から決める形、パンで食べたい割合などの設定、将来の暮らしの満足への入力としてパンで食べられなかった割合などの記録、決めること9件と段階 P0〜P5 を記録。同日 P0: 家の手臼が挽いた穀物の約2割（Langdon 1994）、回転式の手臼1時間約4 kg（Peacock 2013 ほか）、手臼の禁止（セント・オールバンズ1331・1381）、パンの穀物は主に小麦・粥は燕麦と豆・粥は補いで低い身分（Dyer 2023）を確かめ、作物ごとのパンにする割合・町のパンで食べたい割合0.9・粥の減りは量を変えない、の提案を§7に記録。同日 P1: 振る舞いを変えず、粉挽きの記録（`monthlyMilling`、粉屋は臼1組に1.15人の仮値で、雇用は組合の分野 `baking`）と食べ方の記録（`dietForms`）を足し、world-2201 で町の粉屋が E1 の76%（風のよい月は1,000人あたり1.8〜1.9人）、町はパンで食べたい分の45%を粥で食べることを§8に記録。2026-12-06、決めること1〜11を Gemini の推奨案で決めて§5に記録し、P2: `townFlourShare` を `townBreadDietShare`（既定0.9）に置き換え、製粉はパンにする作物の割合で引き、町は粉の後に手臼（`handQuernKgPerHour` 4、領主の水車の町では挽けなかった分の0.25まで、`handQuernSuppression` `lordMills`）、残りを粥で食べる形にし、world-2201 でパンの粉のうち水車・風車が82.2%（Langdon 約8割）、町の主食の粥37.8%を§9に記録。同日 P3: 町の水車・風車・馬の臼の数を、町のパンの需要と川の上限・年の平均の風（`windmillMinMeanUtilization` 0.4）・町の人口（`millMinTownPeople` 300）から一度決めて保存し（`townMills`）、馬の臼の馬を家畜の目標に足す形を§10に設計・実装し、world-2201 で町の臼が水車551・風車496・馬の臼5、パンの不足31% → 4.5%、粉屋が E1 の1.36倍（挽きすぎ）を§11に記録。同日、粉の在庫の上限を町のパンの粉の需要の月数（`flourStockDemandMonths`、既定1）にし（§12.1）、P4: 村の水車・風車を市場の農村のセルの作物のパンの需要と川・風から一度決めて保存し（`villageMills`）、農村は村の臼 → 手臼 → 粥で食べる形（お金と物は動かさない）を§12に設計・実装し、world-2201 で地図全体の人604人に臼1組・水車と風車の比1.97・パンの粉のうち臼98.7%（史料は約8割）を§13に記録。同日、案A（臼のある所でも家でパンの分の `homeQuernShare` 0.2を手臼で挽き、禁止の所は `handQuernSuppressedShare` 倍、臼の数と町の買う粉はその残り）と案C（臼の数を決める時だけ1組を月 `millPlanSacksPerMonth` 73袋で数える）を§14に記録・実装し、world-2201 で人427人に臼1組、パンの粉のうち臼94.7%を記録。同日、禁止の下の手臼の割合（`handQuernSuppressedShare`）の既定を0.25から0.75に上げ（§15、将来は為政者の規則に従うかを満足から決める）、world-2201 で人475人に臼1組、パンの粉のうち臼84.7%・手臼15.3%を記録。同日 P5: CE の施設の配置で、経済の数があれば粉屋の工房（馬の臼のモデル）の数を `economy.mills.horse` にし、経済の無い所は人口の数のままとすることを§16に記録。同日、レビューを反映し、製粉で複数の作物をまとめて引く形、粉の在庫の上限の禁止の数え方、農村の人のいないセルの町に馬の臼を置かないことなどを§17に記録。同日、描く川の無い農村のセルでも流量20以上（`villageBrookMinFlux`）の小川に村の水車1組を置く規則を§18に記録・実装し、world-2201 で水車と風車の比1.96 → 4.33、臼1組あたりの人503人を記録。同日、決めること 7 を改めて村の粉屋を農村の働き手に数え（狩りと同じ毎月の決まった仕事、国の雇用一覧に「製粉」の列）、world-2201 で求める4,227人のうち割り当て2,466人（58%）を§19に記録。同日、案A（村の粉屋を畑より先に全員取り、畑の手の不足は助け合い・季節の雇いに回す）にし、割り当て4,227人（全員）を§19.4に記録。同日、臼の数を、臼を決める設定が変われば全て決め直し、年ごとに `millReplanTolerance`（既定0.15）を超えて違う町・市場だけ建て直す形を§20に記録・実装し、world-2201 の24か月で年の変わり目に19市場のうち7・8市場の町の臼が数組変わることを記録
- docs/plan/layer-registry.md - [upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U3 の詳しい設計。FMG のレイヤーの定義が `createViewLayers()`・`bindViewLayersFromSvg()`・`getLayerNodeByToggleId()`・`DEFAULT_LAYERS`・`toggleX` 39個・`paintSvgMapLayers()`・`WEBGL_LAYER_TOGGLES` の7か所に分かれ、重ね順・描く順・画面の順の3つの順番が別々に書かれていることに対して、`src/renderers/layers.ts` に React と UI を含まない1つの一覧を置いてほかを作る形、ボタンの動きの5つの型と型に収まらない物、拡張の公開口を変えないこと、`layerIsOn` を `PresentationData` を読む形へ移すこと、L1〜L5 の段と確かめ方、決めること5つ（置き場、画面の順とドラッグ、描く順、ボタンの動きの揃え方、一覧の外に残す物）を記録
- docs/plan/ocean-current-gyre-climate.md - [暖流・寒流による気温補正](ocean-current-temperature-correction.md) の P6（架空の地図向けに、FMG の海流の水温と基準の差を陸へ広げる D 方式）の前提「海流が西岸境界流を作ること」が、今の海流（風の帯の外力と線形の抵抗だけの LBM、β効果なし、帯の中で風の応力の回転が0）では満たされないことに対して、LBM に地図の中央を0とする β 項（Stommel の境界層の幅 100 km に合わせる）と上下の壁、なめらかな風の帯を足す西岸強化（設定`oceanCurrentDynamics`、既定`"wind-drag"`）と、基準の海面水温を定常まで移流・緩和した偏差を風下へ遠く届くように陸へ広げる D 方式（`oceanCurrentClimateMode: "simulated"`）の設計。`temp` を読まずに作って再計算で重ならないようにする生成の順の分割、流れを読む航路・湾の囲まれ具合への影響、合成の箱の海での試作の合格の目安（P6-0）、`atlantics` で B 方式のラスタに合わせる校正（P6-5）、決めること4つを記録
- docs/plan/town-flour-share.md - 製粉（`settleMilling`）の作る粉に使い道がほとんど無く（world-2201 の12か月で挽いた1,673袋のうち使われたのは0.8袋、パンは0）、粉の在庫の上限で製粉が止まり、水車の数が経済に効かなかったことに対して、町の家が主食の1か月の必要量のうち設定`townFlourShare`の割合を市場の粉で買い（粉1袋はレシピの穀物0.134 wainにあたる。足りない・払えない分は穀物）、売上を主食の売上として市場に入れる設計。水車1基が月に挽く量も、Langdon（臼1組が年250〜500 quarter）から設定`millSacksPerMonth`（既定110袋、1は前の決まり）にする。割合の既定は、world-2201 の12か月で0〜1の5通りを計った後、Langdon の風車・水車の割合0.8とした（町の主食の約49%が粉になり、水車の稼働88%）。粉の値段が元の穀物より安かった（地元の在庫の補正が毎月掛かり目指す値の約65%で落ち着く）ので、粉の値段を穀物の小売の値段 × 0.16（元の穀物の1.19倍、`settleFlourPrice`）に結んだ（§6）
- docs/plan/upstream-architecture-adoption.md - upstream の FMG 2.0 の設計（[architecture.md](../upstream/architecture/architecture.md)・[CONTEXT.md](../upstream/CONTEXT.md)）のうち、コードの取り込みではなく規則と仕組みを取り入れる改善計画。シミュレーション・コア分離・`WorldRuntime`・`PresentationData`・読み込み時の修復の版数など既に同等の物を整理し、残りの差を、依存の向きの全層の lint（U1）、`main.ts` の生成の段の宣言化と `report`（U2）、レイヤーの登録表の一本化（U3）、世界の差し替え時のキャッシュの後始末とメモリ（U4）、設定の3区分と二重の値（U5）、描画の文字列化（U6）、移行の置き場（U7）、高さの生成器からの canvas の除去（U8）、編集の担当モジュールへの移動（U9）、`@/` の別名への一括の書き換え（U10）に分け、upstream に無いシミュレーションへの影響の点検（§4.0）、進める順・計測と、同日に決めた5つ（層の割り当て、一括の書き換え、設定の3区分への作り直し、メモリの目安は計測の後、生成を DOM 無しで回すことを目標に含める）を記録
- docs/plan/watermill-stream-capacity.md - FMGの上流の小川（測った水面の幅0.2〜0.6 m。共有の川幅は最小幅2 mに切り上げ）の町で、水車の欲しい数が建物の数で決まって川の太さを見ず、輪が水に入らず置けない警告（`watermill-unplaced`）が14都市で出ていたことに対して、臼1組の力と水車の形式ごとの流量・落差を調べ、測った水面の幅から水理幾何（w = 3.5·Q^0.5）で流量を推定し、0.05 m³/s 未満は0台、それ以上は 0.17 m³/s ごとに1台を川ごとの上限として欲しい数を抑え、細い川の輪の幅を縮める設計。経済の水車の数と落差は変えない
- docs/plan/world-teardown.md - [upstream-architecture-adoption.md](upstream-architecture-adoption.md) の U4 の詳しい設計。FMG のページから届くモジュールの状態 591（時間進行から届く物 310）を、確かめてから使うキャッシュ・確かめの足りないキャッシュ・保存すべき状態・地図ごとに初期化すべき状態・ページの寿命の物・処理の途中だけの作業領域の6つに分け、世界の入れ物（`worldContext`・`pack`・`grid`・`simulationContext`）が差し替えても同じ物のままなので、それをキーや同一性で確かめるキャッシュ（港の一覧・収穫の重み・作物の気候など）と年に一度の判定（地下の生態）が別の世界の値を使うこと、別々のプロセスでの継続は一致し保存すべき状態は見つからなかったこと、日付を合わせた別の世界をはさむと結果が変わること（原因は未特定）を記録し、`WorldRuntime` から呼ぶ後始末の登録口（`registerWorldTeardown`）の案、T1〜T6 の段、決めること5つを記録

2026-12-04

- docs/plan/economy/orphaned-asset-attribution.md - 普段の進行（市場の統合・領域変更、鉱山の移動、護衛・駆除契約の終了や中断）と編集操作・再生成（市場・町・国・州の削除、国の統合、再生成）で持ち主を離れたお金・商品・債権・建造途中の資材が消滅・死蔵・偏在していたことに対して、ギルド会館の金庫の復帰と無相続人遺産の決定および統治形態（`state.form`）別の財政構造に基づき、①機能の後継への引き継ぎ、②土地と住民への属地移動、③統治形態別の特許・公金の復帰先（君主制・共和制・神権制・連合・無政府・自由都市）、④受け皿が無い時・物理損耗のみ外部（`external`）へ計上する4段の原則と、口座外のお金（建造注文の `reservedWages`、契約の預け金 `escrow`、交易遠征の元手 `buyCost`）の精算先・未決事項を整理した帰属設計
- docs/plan/economy/regeneration-after-start.md - 再生成の機能は地図を作り直すために作られ、時間が進んだ世界では積み上がった歴史を消すか歴史と食い違い、World Configuratorでバイオームを変えても経済に知らせず地図上の特産品が古いまま残ることに対して、再生成の動きを固定せず、人物として遊ぶ・試験と校正・物語のメモ帳・もしもの歴史などの使い方に応じ、対象・範囲・歴史の扱い・合わなくなった物の扱い（残す・置き換える・売り払う・移す・処分する・捨てる）・時間・お金・記録・乱数の軸の組み合わせとプリセットから選べるようにし、置き換えの量を収穫の月数・金額・カロリー・働きの量・使い手の率などから選ぶ規則と、保存則を外すGod modeを整理した機能設計の案
- docs/plan/economy/regeneration-balance.md - 市場・生産・経済全体などを個別に再生成すると、お金・債権・在庫が引き継がれず、1か月おきに3回の市場の再生成でお金の総額が33%増えた（地図2101）ことに対して、再生成の入口を棚卸しし、「組み替え」（総量を保つ）と「初期化」（増減を外部との出入りとして記録する）に分け、市場の再生成を既存の新設と統合の引き継ぎで組み替えにする設計。守ること4つの検査と進める順、決めることを記録

2026-12-03

- docs/plan/economy/navy-wage-rounding.md - 国の軍艦の乗員の日給が、国庫は4桁・母港の町の家計は2桁で丸められ、25か月で492・415コイン（地図2201・2203）のお金が生まれていたことに対して、0.01コインに満たない端数を繰り越して両側を同じ額で動かし、国庫が払えない賃金を未払いとして残してお金が入ったら払う設計。実装と計測、行き先の辿れない支払いの残りの候補（§8）を記録

2026-12-02

- docs/plan/economy/advance-time-economy-pipeline.md - Advance Time の経済処理が複数のファイルに分かれ、二重計上と計上漏れが起きやすいことに対して、月次決済を1本の段の一覧（`MONTHLY_SETTLEMENT_STEPS`）にまとめ、決済の種類を型で分け、お金・債権・在庫の書き込みを台帳に出る関数に通し、決済報告（`MonthlySettlementReport`）と保存則のテストで見張るリファクタリングの計画。Phase 0〜6の結果と、次の校正フェーズへ持ち越す決済の中の月の読み方（§9）を記録

2026-12-01

- docs/plan/economy/20261201-balance.md - 経済バランスの残りの課題3つ（農村の町予算、非食用の役畜の余った仔馬、`Tar`の窯の木炭と`Resin`）について、地図2201・2203の25か月の計測、史料の確認、案の比較と、農村の町予算の実装（案1D・対策S1・S1b-rev2）の結果を記録
- docs/plan/economy/livestock-era-and-tech-hybrid.md - [goods-balance-and-byproduct-audit.md](economy/goods-balance-and-byproduct-audit.md) §4.2 のハイブリッド方式（開始時の `HistoricalPeriod` を下限とし、国家の農業・畜産技術習得と市場の実施肥ストックで上位段階へ緩やかに引き上がる）の詳細設計。Tier 0（中世 c.1300: 牛 177 kg・羊 20 kg・獣脂率 0.029）〜 Tier 3（近代）の連続進行度 `progress ∈ [0, 3]` を [bridgeSkewPolicy.ts](../../src/utils/bridgeSkewPolicy.ts) と同じ 4 層構成（新設 `src/utils/livestockHusbandryPolicy.ts` → `technologyProgress.ts` → `hostCore.ts` → 新設 `livestockBodyPolicy.ts`）へ一本化し、既存 Era 1 `fourCourseRotation`（待機年数 5/10 年を追加、Tier 0→1）・新設 Era 4 `selectiveLivestockBreeding`（選択的品種改良、Tier 1→2）を世代交代レート上限（年最大 +0.04）で滑らかに追従させ、Tier 2→3 は化学肥料フラグ直読みを禁じる既存原則に従い市場の実施肥ストック（`fertilizerStock` / `nitrogenFertilizerStock`）で駆動する。履物・蝋燭需要は畜産研究と切り離して開始時代下限のみ連動、牛皮は現行 1 頭 1 枚を維持し、牧草収量倍率（`1.00×→1.45×→2.10×→2.85×`）・既存 `floweringForageArea` のクローバー/冬根菜分離接続（冬根菜は冬ギャップ月へ直接充当）・干草労働補正（`0.5/M + 0.5`）・二重適用ゼロの `MarketSettings`（`livestockEraScaling` / `livestockEraFloor`）と `england_1600` プリセット、Phase 1 実装ステップ・検証計画を定義

2026-11-30

- docs/plan/economy/goods-balance-and-byproduct-audit.md - 羊毛校正と同一の地図2枚（`s2201-k2.8-opt2`・`s2203-k2.8-opt2`、`woolExport: "barterAndCoin"`、25か月）で全228商品の需給・在庫・腐敗・流通を監査した作業指針。皮革・獣脂が腐敗設定ありでも2年目に在庫急増・供給の17〜48%廃棄となっている原因（[slaughter.ts](../../src/extensions/economy/generators/slaughter.ts) の屠畜生体重が18世紀スコットランド基準固定で1300年体重と+43%乖離、および下流の靴・革の品・獣脂蝋燭が資金制約で充足率34〜60%に留まる点）と、史料上の未反映用途（造船グリージング・農家自家製ディップ蝋燭・毛織物縮絨石鹸・役牛/水車潤滑・農耕牛馬具・鞴・羊皮紙）、ならびに獣脂・体格の1300年代 vs 1500年代以降の時代差を「開始西暦プリセット」「畜産・肥育研究（四輪作・品種改良）」「ハイブリッド」の3方式で整理し、豆類（`Peas`/`Broad Beans`）・鶏初期在庫・石材・木炭・小麦粉・消費0加工品・農村売れ残り・粘土逆ボトルネックまでの Phase 1〜3 作業順を記録
- docs/plan/ce-windmill-siting.md - メッシュなしCEの風車を、卓越風の風上に市壁・家並みなどの風を遮る物が無い所（モーレンビオトープの高さと距離の規準）、皮なめし場の風下でない所、高い所に置く。市壁の裏に市壁を向いて立つ風車と、皮なめし場の風下の風車を無くす

2026-11-28

- docs/plan/land-tenancy-market.md - 商人の穀物の運びの後、凶作の市場の町と農家のお金が運びの無い時より少ないまま3年の間戻らず（地図2103の30か月目に市場6で34,882少ない）、農家が持ち物を手放してお金を得る道が無いことに対して、土地を治める層（土地の領主・Province・国）は変えず、セルごとに耕す権利の層を足し、農家が要る穀物をお金不足で買えなかった月に、その権利の持ち分を同じ市場と道で近い市場の町の家々・商家に、年の値の10年分（Habakkuk・Clark）で売り、その後は決まった額の地代を払い、入りの料を土地の領主に払う設計（設定`landTenancySale`ほか）。史料（1316年の売り買いの頂、1350年より前は地元の小さな土地持ちが多く外の買い手は1380年代の頂でも14%）と比べる計測、未確定事項（町屋の売り買い、凶作の時の値の下がり、入りの料の率、制度ごとの許し、買い戻し、質入れ、領主と教会の買い、国が変わった時、年数の時代差）を記録。同日、実装を見送り、平年の天候での経済全体の校正の後に見直すと決めた
- docs/plan/wool-closed-market.md - 今のコードの world の地図4枚で羊毛が4枚とも史料の0.32〜0.48倍で幅の下にあり、羊の頭数が羊毛の売れ方と関わりなく農村の1人あたりで決まって1人1.57〜1.92頭になり、売れ残りが続き値段が値の0.6〜0.8倍にあることに対して、ユーザーの方針（輸出に頼らず、外との行き来が閉ざされた島の中で供給と需要が釣り合い、緩やかな人口の増えに需要と供給が合う）で、既定を閉じた市場とし、市場ごとの羊毛の値段 ÷ 値の12か月の平均で羊の目標の倍率を年に最大0.05ずつ動かす設計（設定`woolHerdBalance`ほか）。輸出は選べる形にし、余りだけを出し、払いを銀（`coin`、地図の貨幣が増える）か、輸出する国が作れない品（`barter`、外との貸しで地図の外の品を港に入れ、貨幣は増えない）から選ぶ。計測（4枚、36か月と60か月）、未確定事項（閉じた市場の羊毛を輸出の時代の史料と比べるか、入れる品の一覧、肉と乳の需要との合わせ方、群れの下限と動きの根拠）を記録

2026-11-27

- docs/plan/ce-meshless-castle-overhaul.md - メッシュなしCEの城を、立地（市壁と一体の外周の城・中心の城・町の外の独立の城）、立地と市壁で決める様式（町の中に稜堡式の城塞を置かない）、FMGの`fort`の群に当たる城が主の砦の町、MVの汎用の組み立て式の城の部品の4点で作り直す。自然な起伏のP8gの残り（町の外の城と登城路）を移した

2026-11-26

- docs/plan/grain-price-integration.md - 主食の値段が市場ごとの収穫とほぼ完全にそろい（r −0.98）、地図2103の36か月目にどの市場も買う必要が無く市場の間の穀物の流れが0で、市場の間の値段の差が距離によらず同じ（ln 約0.3）であることに対して、史料（Clark: 土地の値段は国の値段で動き、輸送による差は約15%まで）に合わせ、値段の収穫の充足を運び賃（陸・川・海）で重みを付けた近くの市場の収穫で測る案（案A、設定`staplePriceReachShare`、既定0.15）と、値段の差で穀物を運ぶ案（案B）を比べた
- docs/plan/harvest-weather-variability.md - 干ばつが国の平均の雨（乾き）で雨1,000 mm 未満の国の収穫を毎年平均3〜8%下げ（大半は前触れの「注意」の段階から）、凶作を含む平均に合わせた収穫と二重に数え、イングランドの雨で20%以上下がる年がほぼ無く、干ばつの下げが平年の収穫に入って畑の広さと養える人の上限まで動かすことに対して、平年の収穫を天気で変えず、地図を作る時に気温と雨の近い隣のセルを高い山・風の帯・海で区切って分けた気候のゾーン（種から250 km 以内、20,000 km² 未満はまとめる、地図2103で78）ごとの年の天気（標準偏差1、前の年を0.1残す、隣のゾーンと相関約0.4でつなぐ）とセルの雨で決まるゆれ（600 mm 以上で標準偏差18%、400 mm で30%、250 mm 以下で60%（モロッコ・スペイン・オーストラリアの現代の研究の値を中世にも使う）、灌漑で軽く、下限0で平均を保つ）で、その年の収穫だけを上下させる設計（設定`harvestVariability`、既定1、0〜2）。史料（Campbell と Ó Gráda の標準偏差17.8%、ひどい凶作6〜7年に1度、凶作の続きやすさ1.2〜1.3倍）に合わせ、段階は記録と救済だけに使う。雨の多い土地も0.18のまま（長雨の凶作の研究）、豊作の余りは今の蓄えと値段の道に乗せて計測で確かめ（中世の値段の弾力性 −0.5〜−0.8）、冷えは史料（イングランド1 °C で小麦3.5〜5%、アイスランド15%）で平年の収穫の倍率の道に一本化する案。未確定事項（脱穀の人手、冷えの校正）を記録
- docs/plan/ce-meshless-natural-relief.md - メッシュなしCEの起伏（P8）を、セルの板・区画の用地・道路の回廊を踏襲せずに作る。地面を変えるのは土工（モット・堀）だけとし、建物は表の街路に合わせた水平な床と谷側の土台、道路は勾配の上限を守る縦断と水平な横断で地面にめり込ませる。モット・アンド・ベーリーと丘の上の城を通常の生成で作る

2026-11-25

- docs/plan/dry-pastoral-diet.md - 新しい穀物の量で収穫の低い乾いた所（雨約330 mm）の畑の大人が住む大人の101〜130%になることに対して、雨が多すぎる土地と同じく雨が少なすぎる土地でも乳と肉の割合で穀物を下げる案を見積もり、乾いた所の家畜が食べ物の4〜9%しか出せず、今の牧畜の暮らしの分（約0.27）の方が強いため、案のままでは穀物の割合がほとんど変わらないと記録。史料（ジャジーラの200〜300 mm の農牧、メセタの約350〜430 mm でパンとワイン・乾いた畑で作付け1 ha 約400〜900 kg・約9〜11人/km²、遊牧の乳と肉）から、シムの乾いた所の雨では中世の人は穀物を主に食べ、シムの乾いた側の収穫（約150〜170 kg）が史料の2.5〜5倍低いと記録。家畜の数を先に調べる案・雨の少ない側の収穫を史料で確かめる案と、未確定事項（暮らしの分と家畜の表のつながり、火山の土）を記録
- docs/plan/dry-side-crop-yield.md - 乾いた所（雨約310〜350 mm）の収穫が作付け1 ha 約160 kg で史料（アッティカ約400 mm で小麦約625 kg・大麦約770 kg、カスティーリャ約350〜430 mm で種を引いて約400〜900 kg、メソポタミア北部とシリアの大麦200〜350 mm で約400〜500 kg）より2.5〜5倍低い原因が、ECOCROP の雨の`min`から`idealMin`（今の多い肥料の畑の最適）までの直線をそのまま収穫に掛けていることであることから、昔の少ない手入れの畑の満作の雨を`min + (idealMin − min) / 3`にし、小麦の下限を300 → 250 mm（シリアの安定区分）にし、灌漑の目標と Crop climate guide の濃い帯を満作の雨に合わせる設計。地図2103の見積もりで乾いた所は約160 → 約390〜440 kg、畑の大人は住む大人の110〜130% → 約60〜70%、500〜700 mm の帯は4〜12%上がる。降水量は100 mm の整数のまま残し、生成で切り捨てた残りが0.5以上のセルの印（`grid.cells.precHalf`）を足して、農業・初めの人口・気候の月の値・表示だけが50 mm の刻みで読む設計。決定（技術で満作の雨を動かさない、小麦の下限250 mm、ほかの作物は確かめない、休閑は扱わない）と未確定事項（凶作と干ばつの二重の数え、50 mm の刻みの範囲）を記録
- docs/plan/grain-ration-1300.md - シムの1人の穀物（平均152 kg/年、町200 kg・農村145 kg）が1299年の家計（約294 kg）の0.52倍で、市場の穀物が余って傷み、教区の十分の一の穀物が農家の売り分を押しのけることに対して、Campbell の c.1300 の値（穀物から1日1,500 kcal、全体の75〜80%、作ってから食べるまでの残り58%、Schofield 2023 で確かめた）から、要る量を「全体の kcal × 穀物の割合 ÷ 残りの割合」（370 kg × 割合、農村は今の割合で平均約270 kg）にする設計（設定`townGrainDietShare`、既定0.75）。1ロットの重さと日給の物差しは切り離して変えない。未確定事項（町の割合、地図の生成、損失の二重の数え、収穫が足りない間、エールの麦芽）を記録
- docs/plan/ce-meshless-compact-block-improvements.md - 既存の `compact` / `compact-medium` を対照群として凍結したまま、複製した別 Plot pattern（`compact-v2` / `compact-medium-v2`）を新設し、数千〜2 万人のボリュームゾーンを対象に 5 課題（穴空き街区の最短スリット切断、角地先取りと横通り回復、街区中央の私有裏庭・進入小路付き共同中庭、通り抜け街路と街区長、施設配置上限と裏列貫通回避）を実装して A/B 検証する計画（C0〜C5）

2026-11-24

- docs/plan/lords-domain.md - 史料の領主の収入（直営地の利益約30%・地代約37%・使用料約13%・十分の一税約20%）の元にシムでは持ち主が無く、土地の台帳がセルの広さの割合しか持たず、同じセルの中の鉱山・水車・塩田を持つかどうかの差を表せないことに対して、普通の土地はセルの割合で持って領主の持ち分の耕地を直営地（既定は1279年の百戸邑調査の31.8%のうち自分で耕す3分の2）と貸した土地に分け、直営地の取れた物を領主の蔵に入れて家で使い売らせ、鉱山・塩田・水車・市は1つずつの権利として持ち主・経営者・根拠・取り分を付ける設計（案B）。王と領主の権利の争いは後の段。未確定事項（作男の働き手、直営地の割合の地域差、直営地の羊、ほかの制度の鉱山の持ち主、区画の形、渡しと橋、市の使用料、争いの出来事、人物を作った席）を記録

2026-11-23

- docs/plan/garden-vegetables-pulses.md - 1299年の家計の野菜（1人約12 kg 分）に当たる品がシムに無く、豆が肉の代わりとして数えられず、屠った肉が全て食べられることに対して、案A（家の菜園の野菜を、市場に出さず運ばず蔵に置かない家の中の品とし、見なしの値で籠と GDP に入れる）と案B（家が買えない肉のたんぱく質を豆で埋め、肉を財布のある家と町に回す）を合わせる設計。先に3年目の台帳で豆の積もりを確かめる
- docs/plan/goods-annual-balance.md - 羊毛の輸出を止めた後の農家の売れ残り（約1,080ロット/年）が収支の記録に入らず、品の収支を全ての品について同じ物差しで並べる手段が無いことに対して、直近12か月の品ごとの供給（取れた・加工でできた・地図の外から・売れ残り）と使い道（そのまま使った・加工の材料・地図の外へ・失われた）と需要を、世界と国ごとに economy slice の台帳に記録し、ゲーム中の Chart（値と量の切り替え）と計測のスクリプトが同じ関数で読む設計。未確定事項（作られる品の需要、国の変わり、市場ごとの収支）を記録。§2.6 で主食の穀物の倉（収穫・売れ残り・家の食べた分・傷み・市場の間の船と隊）を台帳に直接足し、在庫の増減を倉から読む決まりを追加
- docs/plan/lords-share.md - 史料では1300年ごろの領主（俗人と教会）が国の所得の5分の1未満・農村の所得の約3分の1を受け取ったが、シムには地代・十分の一税の受け取り手がほぼ無く、組織と家族の台帳の貴族の席も史料の地主の家の1%未満であることに対して、農村の家から地代・使用料・十分の一税を大領主・騎士と郷紳・教会の家（人物を作った席は持ち金、作っていない席は国ごとのまとめた財布）へ払わせ、家の者の食べ物・馬・衣服・灯り・上等品・建築に使わせる設計。騎士・郷紳・教会の席を台帳の見積もりに足す。払いの割合・使い道の割合・家の数は史料で確かめる
- docs/plan/merchant-production-orders.md - 町の工房の手の約9割が使われず、町が作る衣服・毛布・毛の布の量が自分の市場の需要と人口あたりの上限で決められ、他の市場へ売るために作る決まりが無いことに対して、商人が買い手の市場の足りない量を、作る費用と運ぶ費用と税の和が値段より十分安い、手の余った作り手の市場に毎月注文し、その分を国の注文と同じく上限の上に足して作る設計。設定`merchantProductionOrders`・`merchantOrderShare`・`merchantOrderLaborShare`・`merchantOrderMinMargin`。未確定事項（商人の前払い、注文の品の広げ、作った品の取り置き）を記録
- docs/plan/surplus-closure.md - 作られる品の一部（羊毛・薬草・蜜蝋・馬、糸車・彫刻・タペストリーなど）が使われず積もり、需要の多くが1人あたりの決まった量でお金と結びつかず、高額品の買い手が町の金庫と人物（377人）だけで消費の約0.7%しかないことに対して、シミュレーションの調整の前に、人口1,000人・1年の静かな表で、最低限の衣食住の籠・籠を作る工程から余る品・余りから作る嗜好品とその需要を解き、作られる品が全て使われる釣り合いを先に求める設計。未確定事項（籠の基準の家計、余る富の受け取り手、家計の階層、地図の外との出入り）を記録
- docs/plan/wool-cloth-village-trade.md - 町の毛の布の工房が、羊の多い市場では布の売れ残りで値段が値の約0.7倍に下がって利益で止まり、羊の少ない市場では羊毛が無く材料で止まり、その間の毛の布の取引の組の99%が大商会の届く範囲で止まる（73%は50日の上限超、27%は小さな村の限り）ことに対して、毛の布と毛布を生の羊毛と同じく村の限りから外す設計。日数の上限は変えない。未確定事項（50日を超える組の史料、小さな町の毛布の工房の元手）を記録。§7〜10で、1300年ごろの安い布が1,000〜3,000 km 運ばれた史料、モデルの毛の布の運ぶ費用（値の約2〜3.5%）と国境の税（約23%、史料の約2〜3倍）を調べ、大商会が普通の毛の布を設定`woolClothMaxTradeDays`（既定90日、50は前の決まり）まで運ぶ決まりと、国境の税の手がかりを記録
- docs/plan/workshop-step-count.md - 町の工房の手の約9割が使われず、693町のうち634町が工房の回の上限（人口で決まる `maxSteps`）で月を終え、372町では保存の段（保存食・ビール・樽）が回を使い切って利益の順の段に回が残らないことに対して、保存の段の手を使った1回と、利益の順の段で調整の表のある品の手を使った1回を、町の回の数に数えない（品の数 × 4 回まで）設計。調整の表の無い品の回と品の順番（1ロットあたりの利益）は変えない（T40）

2026-11-22

- docs/plan/rural-town-payment-share.md - 財布の薄い市場（地図2103の20・21・23・27・28）で、農家の月の町の予算を市場の在庫の品（長靴・蝋燭・チーズ・エール、人あたりほぼ決まった額）が先に全て取り、町の家の入りの約6割にあたる町への払い（職人・粉屋・鍛冶・市）が0になって、町の財布が空・食料の予算の不足・金庫0が集まることに対して、予算のうち設定`ruralTownPaymentShare`（既定0.3、0は前の決まり）の比を町への払いに残し、在庫の品はその残りまでしか買わない設計。未確定事項（比の根拠、町の工房の売れた品の代金が町の金庫に入り町の家には賃金だけが入ること）を記録
- docs/plan/town-workshop-profit.md - 町の工房の売上を通行税にした後、工房の利益（3年目に約10.2万）が町の金庫に残り、町の家には賃金だけが入って町と農村の家が薄くなり、利益は年に一度の移しで市場と国に行くことに対して、町ごとに工房の月の入り（委託の精算・市場への売り）と払い（材料・賃金・親方の取り分）の差し引きを積み、工房の払いの2か月分を超えて持つ分まで、設定`townWorkshopProfitShare`（既定1、0は前の決まり）の比を毎月町の家に払う設計。町の市の手数料は配らない。未確定事項（既定1の根拠、赤字の積みの下限、親方と職人の家の分け方）を記録
- docs/plan/trade-buyer-credit.md - 市場の間の取引で、買い手の市場の枠（現金 − 借り − 予約済みの荷）が、農家への借り（現金の約7倍）のために現金が薄く、枠の関門まで来た組の約半分を止めることに対して、枠に市場の商人の掛け（設定`tradeBuyerCreditMonths`、既定1、市場の月の平均の農家からの買いの月数、0は前の決まり）を足す設計。農家から買わない新しい市場には掛けが無い。未確定事項（月数の根拠、掛けを市場の売りで決めるか）を記録
- docs/plan/workshop-toll-war-subsidy.md - 平時の国の入り（GDPの2.7%、1290〜1320年の平時の王の入りの約3倍）の約3分の2が町の工房の売上にかかる国の売上税（王国で0.15）で、工房の利益をほぼ0にしていることと、戦の時の臨時の税（人頭税の1.15倍）が史料の動産税の約8分の1しかないことに対して、町の工房の売上は市場の通行税（設定`craftSaleToll`、既定0.01）を払い、敵のある王国は家の財布から戦の年の動産税（町1/10・農村1/15を年に、設定`warSubsidyUrbanShare`・`warSubsidyRuralShare`）を取る設計。平時の動産税は足さない。未確定事項（通行税の率の根拠、動産と現金の違い、王国以外の形、国や領主ごとの税率）を記録
- docs/plan/ce-meshless-roadside-burgage-village.md - 市壁のない短冊形区画の村を、円形の下地を使わず、街道に張り付く四角形の街区・隙間の小路・裏小路・2段目の街区・周りの畑の順に作る（Plot pattern に `burgage-village` を加える）

2026-11-21

- docs/plan/soap-value-1300.md - 柔らかい石鹸の値6（主食 kg で史料の約2.9倍、値段で約5倍）と、牛の値を下げた後に獣脂より安い材料になった作り方「牛1頭 + 炭酸カリウム0.3」に対して、Rogers の1282〜97年の石鹸（1ポンド1 d 弱）から値を2にし、牛の作り方を除き、1樽の獣脂を1 → 0.5（脂約45%、モデル値）、灰汁を同じ比で減らす設計。白い石鹸は黒い石鹸の2倍の比を保ち12 → 4。未確定事項（脂の割合、白い石鹸の1300年の値段、獣脂の値段が床にあり毎月約1万樽が傷むこと）を記録
- docs/plan/tallow-supply-and-farm-uses.md - 獣脂の値段が床（史料の約0.13〜0.26倍）で屠畜で出る量の約半分が傷むことに対して、屠畜の獣脂を18世紀末の太らせた家畜の生体重5%から、Lawes & Gilbert のばらの脂（牛4.6%・痩せた羊4.5%）に食べる分と煮出しの歩留まりを掛けた2.9%にし（設定`tallowLiveWeightShare`）、農家が屠畜の獣脂から羊の塗り薬（羊1頭年0.03 kg、1279〜80年・1318年）と荷車の油（馬1頭年1 kg、Morden 1335〜36年）を先に残す設計（設定`sheepSalveTallowKg`・`cartGreaseTallowKg`）。計測で値段が床に残った原因（副産物の値付けが在庫を1か月の使う量と比べ、在庫は12か月分まで残る）に対して、獣脂・革・凝乳酵素を在庫と使う量の6か月分の比で値付けする決まりを足した（設定`byproductPriceStockMonths`）。未確定事項（1300年の家畜の獣脂、歩留まり、塗り薬の重さ、水車と役牛の油、外への出口の減り、在庫の月数6）を記録
- docs/plan/start-money-scale.md - 貨幣の量が1人あたり史料の0.17〜0.53倍で幅の下にあり、2倍の試しで値段が動かなかったことに対して、開始時の持ち手の硬貨に掛ける倍率を地図作成の設定にする設計（設定`startMoneyScale`、既定1、1〜3、0.5刻み）。新しい地図の経済の作成の最後に一度だけ掛け、読み込んだ地図には掛けない。未確定事項（既定の値、払いで数えるサービス、市場の金庫にたまるお金）を記録
- docs/plan/state-reserve-annual-income.md - Balance history の国庫が1年目に約半分まで落ちることに対して、原因が国の備えをその月の収入で決めていたため収穫期に売上税が落ちると備えも落ち、開始時の国庫を余りとして使ったことであることから、備えを直近12か月の収入の平均で決め、新しい地図の開始時の国庫を年の収入に合わせて人口1点 × 1.4 × 年数（前は2.5）にする設計。未確定事項（年数0.75の根拠、1.4が地図1枚の値、収穫期の売上税の落ち込みの妥当さ）を記録
- docs/plan/town-household-reserve.md - 町の食料の予算の不足（3年目に要る量の約2.4%、冬から春）に対して、町の家が職人とサービスに使う前に残す取り置きを、始まりの現金の決まった額から、その町の食料（市場の主食の小売の値段）と平均の月の燃料の代金の月数にする設計（設定`urbanHouseholdReserveMonths`、既定6、0〜12）。計測で、前の取り置きは3年目の値段で食料の約5か月分あり、3か月でも6か月でも不足は減らなかった（不足は入りが食料に足りない町で出る）。既定は前に近い6か月。未確定事項（月数の根拠、続けて足りない小さな町）を記録
- docs/plan/wool-domestic-trade.md - 町の毛布が要る量の約2割で町の工房が羊毛の不足で止まることに対して、港の羊毛の輸出の前に内陸の市場の使う量の月数を残し（設定`woolExportDomesticMonths`、既定12）、同じ国の市場の間の取引は売上税の代わりに通行税を払う設計（設定`domesticTradeToll`、既定0.02。市場の通行税・城壁税・橋の税は値の約1%以下、Masschaele、Northampton 1301年）。計測で利益の止まりは無くなったが、羊毛は内陸へほとんど運ばれず、止めているのは買い手の市場のお金の枠と届く範囲だった。未確定事項（通行税の根拠と行き先、取り置きの分け方、買い手の市場のお金）を記録

2026-11-20

- docs/plan/economy-calibration-standard.md - 経済の校正が終わらないことに対して、基準の時代をイングランド1290〜1320年（無ければ1250〜1347年、それも無ければモデル値として比べない）、合格の幅を主食 kg で史料の0.5〜2倍とし、対象を家畜・羊毛・亜麻布の衣服・GDP・貨幣・肉と塩と鉄と薪の表に閉じ、全行が幅に入るか許容を書いたら終える決まり。物価と家計の値の時代の調べ（品の値の大半は時代を決めずに置いた値で、1500年ごろは比べの物差しに入っていた）を根拠とする
- docs/plan/firewood-pricing.md - 薪の値段が値の約0.3（史料の0.05〜0.68倍）で、原因が値段の需要（町の人ごとの係数）が市場から実際に出る量の3〜4%しかなく、木こりが引き出し量の6か月分の在庫を持つので値段が下限に向かうことであることに対して、薪の値段の需要を木こりと同じならした引き出し量にし、在庫を6か月分で割って値段を決める設計。前の決まりは残さない。未確定事項（1300年ごろの薪の量、そだの重さ、開墾の木の燃やし捨て）を記録
- docs/plan/rent-and-services-1300.md - 1人あたりの GDP が史料の0.41〜0.55倍で、サービスが GDP の約3%（1300年の割合10%の0.14〜0.17倍）しかないことに対して、シムに既にある品を動かさない払い（農村の家の町での払い、町の家計の払い、農村への公共の賃金、町の工事の賃金。3年目で約120万）を受け取った側の所得としてサービスに数え、農村の家に1299年の家賃と穀物の比で帰属の家賃を数える、記録だけの設計（設定`ruralImputedRent`、既定0.1）。見込みは小麦1人約389 kg（史料の0.53〜0.65倍）で、サービスは1300年の割合とほぼ同じになり、残る不足は農業と工業にある。教会の十分の一税・奉公人・運送の利幅・町の家賃の流れは決まりにしない。未確定事項（1299年の家賃に地代を含むか、Broadberry の列の年と部門の定義、十分の一税の仕組み、船）を記録
- docs/plan/salt-credit-reserve.md - 不足の輸入と7か月の備えの後も塩の値段が史料の1.08〜2.12倍で、夏に市場の金庫が農村への穀物の未払いを抱えて塩を掛け（要る量の3か月分）だけで買い、備えの積み増しの約2/3（年約20万袋）が止まって在庫が約6か月分で止まり、春に在庫が尽きることに対して、掛けの上限を備えと同じ7か月分にする設計（設定`saltCreditMonths`）。家畜の掛けは変えない。未確定事項（掛けの期間の史料、春の国の間の流れ、値段の下がり方）を記録
- docs/plan/salt-season-trade.md - 塩の値段が値の約3倍（史料の1.83〜3.58倍）で、年の作れる量は需要を上回るのに冬に年約41.5万袋が足りず、原因が国の間で塩を売り買いしないことと市場の備え（3か月分）が塩田の止まる冬（約7か月）より短いことであることに対して、自分の国の製塩所を先に使い足りない分を自分の注文を済ませた国の製塩所から輸入として買い（設定`saltImports`、既定shortfall）、市場の備えを7か月分にする（設定`saltReserveMonths`）設計。未確定事項（地図の外の塩、季節の値動きの史料、夏の掛けの上限）を記録
- docs/plan/tools-iron-1300.md - 鉄の延べ棒の値段が値の2.5倍（史料の2.3〜2.5倍）で、原因が町の道具の目標（町の人1人・年0.02組、1組500 kg で延べ棒10 kg）から来る値段の需要（月約1,180 t、使う量の約40倍）であることに対して、目標を1300年ごろのイングランドの鉄（1人約0.2 kg、国内の生産約1,000 t）から農家の道具を引いて、町の人1人・年1.4 kg（設定`townToolsKgPerPerson`）とし、木炭の目標を道具に合わせる設計。鉄の供給（大きい鉱床が見つかっていない、掘る割合0.3〜0.57）は計測の後にする。未確定事項（輸入の量、道具に入らない鉄、鉱山）を記録
- docs/plan/wool-export.md - 羊毛の値段が値の約0.49で、基準の幅（同じ時期の安い等級の羊毛 小麦の21〜24倍の0.5〜2倍）から外れ、原因が農家から市場に入りきらない羊毛（年約1,600ロット）の買い手の無さであることに対して、港のある市場で外国の商人が需要の2か月分を超えた羊毛を買い、代金をお金（銀）で金庫に入れる設計。地図の外からお金を入れない決まりの、羊毛だけの例外。港の羊毛の値段は輸出の値段を下限にし、内陸の余りは交易で港へ運ぶ。設定`woolExport`（既定staple）・`woolExportPriceShare`（既定1）。未確定事項（関税、輸出の値段、輸出の上限）を記録。§7（2026-11-23）で、輸出が港に残す量が前の月の材料の使いで決まり、羊毛の無い月の後に次の羊毛を全て出すこと、地図の中の値段が輸出の値段を超えても出すことから、`woolExport` の既定を `off` にした
- docs/plan/ce-meshless-geometry-foundation-performance.md - CE meshless の生成を、ステージ構成は変えずに共通の幾何処理（多角形演算・占有判定・検証）を作り直して速くする

2026-11-19

- docs/plan/garden-flax-hemp.md - 衣服が需要の55%で、羊毛（1人年約0.9 kg、史料と合う）は全て使われ、亜麻は川沿いの資源のセルだけで1人年約0.009 kgしか採れず、農村の家の手仕事が材料で止まることに対して、農家が庭で亜麻・麻を育てて自分の亜麻布・麻布の衣服にし、量を「羊毛と市場の布で満たされない衣服の繊維」と「人数 × 庭の面積 × 取れ高」の小さい方とする設計（設定`gardenFibreSquareMetresPerPerson`・`gardenFibreKgPerSquareMetre`、仮値）。未確定事項（取れ高と庭の面積の史料、耕地との数え分け、亜麻と麻の分け方、余りの売り、紡ぎの人手、毛布）を記録
- docs/plan/livestock-values-1300.md - 家畜の値が1300年ごろの値段の4〜6倍（羊5.9・牛4.9・豚4.1倍、馬は約1/4）で、1人あたりの GDP と日給に比べても4〜8倍高い（シムの所得は主食で見て史料の約半分〜2/3）ことに対して、牛1・羊0.17・豚0.5・山羊0.17・馬41（25頭）に決め直す設計。鶏は小数2桁の丸めで値段が0になるので livestock-head-unit.md の段階1の後にする。今の既定の値のままの品だけを移行で変える。未確定事項（丸めの刻み、山羊、豚の種類、鶏）を記録
- docs/plan/seasonal-home-textile-labour.md - 家の織物の人手が、1年中同じ量の日数を置いて最も空きの少ない月（繁忙の月）に収まる倍率まで縮められ、要る人手の約43%しか取り置かれないことに対して、1年に要る日数を月ごとの空き（畑の暦の残りと畑の外の働く日）に比例させて置く設計。繁忙の月は0、冬は多くなる。作る側は1年の換算の人手を毎月同じに使い、空いた月に紡いだ糸・布を蓄えるとみなす。移住・労働の放出への影響と、未確定事項（月ごとの日数の史料、糸と布の蓄え、男女の分け、子の紡ぎ）を記録
- docs/plan/wardrobe-fibre-mix.md - 庭の亜麻を先に使うと衣服がほぼ全て亜麻布になり（毛の衣服1,028 → 52ロット）、市場に入る羊毛が3分の1になったことに対して、衣服の1揃いを毛の分と亜麻の分に分け、庭の亜麻は亜麻の分だけを先に満たす設計（設定`wardrobeWoolShare`、仮値0.75）。シムの羊毛（1人0.70 kg）で毛布を満たすと衣服の毛の布は約0.33 kgで、衣服の量（1人年1 kg、史料未確認）を史料の毛の布（1人0.6〜0.7 kg）に合わせて約0.55〜0.65 kgに直す案を推奨。未確定事項（衣服の量、毛と亜麻の分け方、羊毛の0.70と0.84の差、麻の扱い）を記録
- docs/plan/wool-chain-prices-1300.md - 羊毛が市場の間を動かないのは、羊毛の値（1 kg あたり Grain の4倍、出典の無い幅から）が重さに比べて安く、運ぶ費用が値段の2〜4割になるためであることに対して、羊毛の値を1300年ごろの安い布の値段（小麦の17〜26倍）から逆算した Grain の12倍（13 → 39）にし、毛の布・衣服・毛布・上等の布と衣服の値を材料 + 倍率5の賃金 + 利幅で決め直す設計（Wool Cloth 215、Wool Garments 315、Wool Blankets 18）。今の既定の値のままの品だけを移行で変える。未確定事項（国内の羊毛の値段の史料、小麦と Grain、上等の布、羊の値）を記録
- docs/plan/ancient-to-early-modern-model-tasks.md - 古代ローマ〜大航海時代の街中・戦場の建造物・乗り物・兵器で MV に未登録のものを洗い出し、渡し船・中世の戦場・古代ローマ・中世の船・町の残りの順に追加する
- docs/plan/ce-outskirts-workshop-sizes.md - 町の外の作業場（皮なめし・樽屋・鍛冶・窯場・陶工・馬の粉ひき・綱打ち場）の大きさを史料と照らし、綱打ち場を置けるようにすることと、鍛冶の作り直しから進める
- docs/plan/opus-ropewalk.md - MV の綱打ち場（task 56）を、綱打ちの手順の記述から組み直した Opus 版にする（麻の小屋・紡ぎ車・撚り板・杭・撚り子・後ろ橇）

2026-11-18

- docs/plan/raw-good-processing-demand.md - 羊毛が在庫1か月分に満たないのに値の0.30だったのは、生の産物の値段の需要が町の工房の作り方で使う量を数えていなかったためで、前の値段の決め以降に作り方が使った量を需要の下限に入れる設計。
- docs/plan/rural-goods-farmgate-payment.md - 羊毛・亜麻・蜂蜜など土地の一般の産物が、代金を払われずに市場の在庫に入り（`addRuralOutput`）、農家が自分の羊毛を買い戻していることに対して、市場に入る時に農家渡しの値段（市場の値段の0.8）を金庫から払い、足りない分は未払いに積んで主食の後に返す設計。市場が買う量は需要の数か月分から在庫を引いた分までとし、超えた分は農家の手元に残す。チーズ（市場に入る量が搾れる乳の約6.5倍ある食い違い）は後にする。
- docs/plan/staple-price-harvest-coverage.md - 主食の値段の充足率が、次の収穫まで持つ在庫をその四半期の残り1〜3か月の需要と比べていたため、ほぼ全ての月で下限0.8にあることに対して、比べる需要を次の収穫まで（`getHarvestBridgeReserve`）と平年の持ち越し（既定1か月）にし、不足の時は King の法則で上げ（上限3.0）、余りの時は弾力（既定−0.5、下限0.5）で下げる設計。今の決まりは grain-storage-life.md §3.5 と食い違う誤りなので残さない。
- docs/plan/alps-terrain-tiles.md - アルプス周辺を Japan と同じ四分木タイルで3D表示する。全域は Terrarium、細かい段はスイス（swissALTI3D）だけで始める
- docs/plan/ce-burgage-plot-fabric.md - 今の住宅用の街区の切り方を残したまま、史料に基づく短冊形区画（burgage plot）で街区を作るオプションを加え、施設は区画を1〜3筆合わせて置く
- docs/plan/ce-town-trade-rear-works.md - 町の中の専用作業場（パン焼き・鉄器・刃物・ガラス・魚・肉）を、短冊形区画では表の店舗兼住宅と同じ区画の裏の作業場に分け、魚屋・肉屋は市場の列の店にする
- docs/plan/model-viewer-rename-and-catalogue-facets.md - BVをModel Viewerに改名し、種類・年代・地域・用途の属性で一覧を絞り込む

2026-11-17

- docs/plan/sheep-domestic-wool.md - 刈った羊毛（1人年約0.9 kg）が毎月全て使われ、衣服と毛布を毛で作るのに要る約2.8 kgの約1/3しかなく、羊の頭数が土地ではなく目標（農村1人1.3頭、根拠「国内の羊毛約0.84 kg」の出し方は未記録）で決まることに対して、刈り取りと輸出の史料から国内の羊毛の量を照らし（概数では1人約1.7〜2.1 kg）、羊の頭数の目標を国内の羊毛の需要から決め、土地・冬の飼料・牧夫の人手と荒蕪地の放牧で支えられるかを計測する設計（設定`domesticWoolKgPerPerson`）。未確定事項（0.84 kgの出し方、衣服の量と歩留まり、羊毛の値段、輸出の群れ）を記録
- docs/plan/state-reserve-scale.md - 国が余りを使い始める国庫の額が人口あたり8の下限に張り付き、年の収入の約3.2年分になり、開始時の余りを1年目に使う山ができたことに対して、使い始める額を年の収入の年数（既定0.75年、設定）だけで決め、新しい地図の開始時の国庫をその額ほどにし、差を家計へ移す設計。
- docs/plan/textile-basket-scale.md - 家計の布が籠の比で主食の0.10倍（籠0.63）で、衣服は需要の57%・毛布は11%しか使われず、需要を全て満たしても値段の側に約4倍の不足が残ることに対して、量の不足の原因を財布（手持ちの月5%）・作る量・家の手仕事に分けて数え、財布が原因なら収入に対する布の割合で決め直し、その後に Cloth・Garments の基準の値（史料の幅10〜50倍の下端）を見直す設計。未確定事項（衣服の量の根拠、亜麻と毛の分け方、靴の区分、自家消費の値）を記録
- docs/plan/wage-multiple-1300.md - 1300年代のイングランドの実質賃金（日給1.25〜1.79 d、小麦約3.8〜5.4 kg）から賃金の倍率を約5とした時に、費用が値段を超える12品（Ink・Lime・衣服など）の人手の値の出し方を調べ、手間の誤っている品は人手の値を、手掛かりの無い品は値を直してから倍率を上げる設計。
- docs/plan/fmg-cell-interior-relief.md - セル内の平地と山の境を、標高とは別の山麓線として持つ
- docs/plan/fmg-cell-valleys.md - FMG の川に沿って、実在の谷の横断面から寸法を取った谷・峡谷を3Dに彫る
- docs/plan/japan-local-war-terrain.md - Japanテンプレートの戦闘窓だけ実在DEMで3D表示し、解像度とLODを調整で決める
- docs/plan/japan-terrain-tiles.md - 日本全体から局地までを四分木タイルで3D表示し、画面外のタイルを破棄する
- docs/plan/war-campaign-mesh.md - 戦争用に徒歩7日の窓だけをFMGメッシュで3D表示する

2026-11-16

- docs/plan/dairy-demand.md - チーズの需要（1人年25 kg、根拠なし、全ての土地で同じ）が搾れる量（1人約8 kg相当）の約3倍で、値段が上限に張り付いても需要が減らないことに対して、基準を1300年代（黒死病の前の状態）と決め、需要を「人数 × 伝統の量（市場の圏内で搾れる乳の長い平均）× 値段の弾力（既定−0.8、基準の値段は作る費用から）」とし、動物性の食べ物の合計に腹持ち・栄養の上限を置く設計（設定`dairyDemand`・`dairyTraditionHalfLifeYears`・`cheesePriceElasticity`、今の決まりも選べる）。未確定事項（εの根拠、栄養の上限、バター、羊の数、乳の季節、肉・飲み物とそろえるか）を記録
- docs/plan/dairy-supply-use.md - 搾れる牛乳（1人年79 L）の約93%が使われず、牛乳は需要の1%・チーズは2%しか満たされないのは、市場へ出すチーズが土地の人口点あたり月0.1ロット（1人年約1.2 kg）の固定の上限で抑えられ、農家の自家用チーズが飢饉の時しか食べられないためであることに対して、市場へ出す量を需要の不足で決め、農家が自分の牛乳とチーズを主食と同じく自家消費する設計（設定`cellCheeseSale`・`ruralDairyUse`、今の決まりも選べる）。未確定事項（チーズ25 kgの根拠、バター、乳の季節、子に飲ませる乳）を記録
- docs/plan/dnd/cr-distribution.md
- docs/plan/dnd/danger-calculation.md
- docs/plan/dnd/density-knobs.md
- docs/plan/dnd/lich-servitors.md
- docs/plan/dnd/monster-nature.md
- docs/plan/dnd/replenishment.md
- docs/plan/dnd/superstition-coefficients.md
- docs/plan/household-basket-scale.md - 賃金の倍率を1.5〜14に変えても1人あたりのGDPが主食の1.8年分（史実5〜6年分）のまま変わらず、量の需要の決まりは既に史料に基づくことに対して、Phelps Brown & Hopkinsの家計の籠（穀物20%・肉魚25%・乳製品12.5%・飲み物22.5%・燃料灯り7.5%・布12.5%、主食の5倍）で区分ごとに比べ、乳製品約1/9・飲み物約1/4・肉約1/2.6の不足を量と値段に分けて数える設計。未確定事項（農村の家への当てはめ、住居とサービス、籠の重みの原典）を記録
- docs/plan/per-capita-income-scale.md
- docs/plan/state-currency-and-exchange.md - 国家通貨・為替・改鋳
- docs/plan/workshop-to-firm.md - 中世の工房・商会から近代の企業へ経済主体が移る台帳

2026-11-15

- docs/plan/dnd/fantasy-world-agenda.md
- docs/plan/dnd/magic-agrarian-economy.md
- docs/plan/dnd/table-background.md
- docs/plan/draught-feed-value.md
- docs/plan/fodder-value.md
- docs/plan/hay-catch-up.md
- docs/plan/livestock-feed-shortfall.md
- docs/plan/livestock-lean-condition.md
- docs/plan/rural-work-year.md
- docs/plan/settled-questions.md

2026-11-14

- docs/plan/byproduct-farmgate.md - 屠った家畜の皮・獣脂・凝乳酵素が代金なしで市場の在庫に入り、家畜を育てた農家に副産物の値打ちが届かないことに対して、中世の牛を育てる農家と肉屋が皮を市で皮なめしに売ったことから、副産物が在庫に入る時に市場の値段の農家の取り分（肉と同じ0.8）を市場のお金から農村の家計に払う設計（設定`byproductFarmgate`、今の決まりも選べる）。未確定事項（肉屋の取り分、傷んだ分への先払い）を記録
- docs/plan/character-reserve.md - 人の手持ちのお金が増え続けるのは、全ての身分が生活費の5年分まで使わずに貯めるためであることに対して、史料（エドワード3世のバルディ・ペルッツィ家への借金、アランデル伯の6万ポンドの現金という例外、Dyerの貴族の「やりくり」、ジェノヴァの商人の遺言の現金の少なさ、Briggsの村の小さな貸し借り）から、5年分の現金の蓄えはどの身分の典型でもなく、王と貴族は使い切って借り、商人は出資と品に回したことを確かめ、蓄えの年数を身分ごとの設定（既定0〜0.5年、−5〜10年で、負の値は後で入れる借金の上限、それまでは0扱い）とする設計（設定`characterReserve`、今の決まりも選べる）。未確定事項（王と貴族の借金、例外的に貯める人、手当の出どころ）を記録
- docs/plan/guild-master-workshop.md - ギルドの親方が鍛冶だけに、鍛冶の技のある全ての町に置かれ、その儲けが地図の作った品の儲けの2〜3%しか無く、ギルドの金庫からの決まった手当を払えずお金が0になることに対して、中世のギルドの長が自分の工房の稼ぎで暮らしたことから、町と職ごとの儲けの30%（設定`guildMasterWorkshopShare`）が親方の生活費に届く所に、どの職でも親方を置き、その取り分を町の金庫から払い、届かなくなった親方は退く設計（設定`guildMasterSeat`・`guildMasterIncome`・`guildMasterRetireRatio`、今の決まりも選べる）。未確定事項（鍛冶の技、1年目の儲け、退いた親方の暮らし）を記録
- docs/plan/guild-spending.md - 町の家計が年ごとに減るのは、ギルドが作った品の売上の35%を受け取り、町の金庫が快適な水準を下回った時にしか払い戻さないため、ギルドの金庫に年約13万が溜まって戻らないことに対して、中世のギルドと兄弟団が会費を祝宴・礼拝堂の灯り・葬式・救済・施しに使ったことから、毎月、親方の手当の1か月分（設定`guildReserveMonths`）を超えた金庫の8%（設定`guildSpendRate`）をその町の家計に払う設計（設定`guildSurplusUse`、今の決まりも選べる）。未確定事項（品として買う分、地代、新しいギルドの元手）を記録
- docs/plan/hay-plan-herd.md - 1年の売り方を直した後も3月に餌の1〜1.5割が足りないのは、干し草の刈り取りをその月にいる頭数（夏は売り減らした養える数の約6〜7割）で計画し、1月の子で戻る冬の頭数の分を作らないためであることに対して、中世の荘園が冬に養う家畜の数に合わせて干し草を刈ったことから、干し草を家畜の種類ごとに今の頭数と養える数の大きい方で計画する設計（設定`hayPlanHerd`、今の決まりも選べる）。未確定事項（刈り取りの人手、1年目）を記録
- docs/plan/heirless-estates.md - 死んだ人のお金が、名簿に生きている子がいない時は「知らない相続人のために」遺産のまま残り、年約2千ずつ増え続けたことに対して、中世の遺言の無い死者の動産が教会の管理で親族と葬式・ミサ・施しに分けられたことから、死後12か月（設定`estateClaimMonths`）子が継がない遺産を住んでいた町の家計に渡す設計（設定`heirlessEstate`、今の決まりも選べる）。未確定事項（寡婦の分、教会の会計）を記録
- docs/plan/herd-offtake-spread.md - 1年目に長靴と革の品の在庫が尽き革の値段が上がったのは、飼う家畜が毎月「残りの余りの12分の1」を売り、1年で余りの約65%しか売れず、持ち越しの分が加わる2年目から市場に入る牛が約1.5倍になる（1年目は2年目の約6割）ためであることに対して、中世の荘園が冬に養えない家畜をその年の秋に屠ったことから、余りを1月の更新までの残りの月数で割って売り切る設計（設定`herdOfftakeSpread`、今の決まりも選べる）。未確定事項（秋に多く屠る季節の形、南半球の更新の月）を記録
- docs/plan/state-budget-income.md - 支配者と中央の役人のお金が1年目で0になるのは、手当の元の国の予算の収入が人頭税の分だけで国の金庫の0.1%に満たず、売上税・関税が入らないためであることに対して、予算の収入に売上税と関税を足し、王家の財布に支配者の手当の下限まで国の金庫から入れる設計（設定`stateBudgetIncome`、今の決まりも選べる）。未確定事項（ギルドの親方の手当、軍の費用の割合）を記録
- docs/plan/urban-harvest-help.md - 冬を越す頭数の干し草に要る日数の約27%が、干し草の月が穀物の刈り入れと重なって農村の大人の手が埋まるため足りず、町の人は穀物の刈り入れに大人の5〜15%が出るだけで干し草には出ず、出ても町の工房の働き手が減らないことに対して、1388年のケンブリッジ法と1563年の職人規制法が刈り入れと干し草の時に職人を畑に出させたことから、町の大人の半分（設定`urbanHarvestHelpShare`）までを同じ市場圏の穀物の刈り入れと干し草の不足に回し、出た日数だけその月の町の工房の働き手を減らす設計（設定`urbanHarvestHelp`、今の決まりも選べる）。未確定事項（手伝いの賃金、刈り入れに要る職の除外、町への分け方）を記録
- docs/plan/wax-export.md - 教区の灯りを入れた後も、蜜蝋が採れた量の約2割（地図2102で年約0.3万）ずつ蝋燭を作らない市場に溜まり、値段は基の値の約1.7倍と高いままだったことに対して、中世のハンザの町がノヴゴロド・プロイセンの蜜蝋をブルッヘ・ロンドンへ運んだことから、蜜蝋を皮・獣脂と同じ港の積み出しに加え、傷む決まりからは外す設計（設定`beeswaxExport`、今の決まりも選べる）。未確定事項（港の無い市場、外の品の値の上限の分け合い、小さな使い道）を記録
- docs/plan/wax-pricing.md - 蜜蝋を積み出しても在庫が増え続け、在庫の多い市場ほど値段が高かったのは、作り方も分布も無い蜜蝋が毎月の値付けのどの段にも入らず、市場ごとの固定の偏りの掛け算と買われる時の値上げだけで値段が上限へ上がるためであることに対して、革・獣脂と同じく在庫と町の蝋燭の目標の蜜蝋の量で値付けし、買われる時の押しから外す設計（設定`beeswaxPricing`、今の決まりも選べる）。未確定事項（下限でも余る蜜蝋、家の灯りの需要）を記録
- docs/plan/wax-tithe.md - 蜜蝋を在庫と需要で値付けしても、下限の値段で在庫が年約1,300個（採れる量の約13%）増え続け、傷まない蜜蝋には傷む決まりが合わないことに対して、中世の教会に蝋を納めた蝋の地代（Wachszinsige）と蜂の巣の十分の一税から、毎月、使い道の12か月分（設定`waxKeepMonths`）を超えた蜜蝋の10%（設定`waxTitheRate`）を、お金を動かさず教会に納めて在庫から出す設計（設定`waxSurplus`、今の決まりも選べる）。未確定事項（納める先の置き場所、蜂蜜の十分の一税）を記録
- docs/plan/bv-workhome-facade-variation.md - MV の Workhome を、内部構造を持たない外観だけの Opus 版にし、区画の間口に合わせて建てる（2026-11-18 に全面改訂）

2026-11-13

- docs/plan/byproduct-disposal.md - 使い道と地図の外への出口を置いた後も、獣脂が地図2102で年約18万樽、革が年約10万枚積み上がり、物々の交易では地図で作れない品の需要が出せる量の上限になったことに対して、毎月全ての市場で、革と獣脂の在庫のうち使い道の12か月分（設定`byproductKeepMonths`）を超えた分の10%（設定`byproductExcessSpoil`、0で今の決まり）が傷んで在庫から出る設計。中世の皮革職人の傷んだ皮は肥料と膠になった。未確定事項（獣脂がもつ月数、肥料と膠の品、下限の値段）を記録
- docs/plan/byproduct-export.md - 皮と獣脂と替えて入る品が塩に偏り、塩田・塩坑の卸を約21%減らしたことに対して、足りない品（在庫の月数）から選ぶ決まりを試したが、塩は在庫をいつも1〜3か月分に保つため常に足りない品になり約28%減と悪くなった。持ち帰る品を、その市場に地図の中から届く量が使い道の5%未満の品に限り（§7.3）、塩田の卸は輸出なしとほぼ同じに戻ったが、出せる獣脂は年約6万樽に減った。香辛料・絹の贅沢の値の需要を見返りに入れた（§7.4）が、出せる獣脂は年約6.4万から約6.7万樽で、地図で作れない品の需要が物々の交易の上限になると記録
- docs/plan/candle-split.md - 蝋燭が一つの品で、作り方が油・蜜蝋・獣脂のどれでも同じ値になり、家の灯りの値（2.4）にすると教会と貴族の蜜蝋の蝋燭も安くなり、獣脂の値段に蝋燭の需要が入らなかったことに対して、家の灯りの獣脂の蝋燭（Tallow Candles、獣脂1樽から、基の値2.4、町と農村の家の需要）を新しい品にし、蝋燭（Candles）を蜜蝋か油の蝋燭（基の値14、町の人1人年0.1 kgの仮値と贅沢の需要）とする設計。1338年の獣脂の蝋燭1ポンド1.5ペンス、1374年の蜜蝋8ペンス、蜜蝋はほぼ宗教と王侯の家だけで使われた（Rogers）。保存した地図は一方向の移しとする。未確定事項（蜜蝋の蝋燭の量、油の灯り、家で作る獣脂の蝋燭）を記録
- docs/plan/church-wax.md - 蜜蝋の蝋燭を分けた後、蜜蝋の蝋燭が贅沢の需要だけで年254個（目標の約1割）しか買われず、蜜蝋が積み上がったことに対して、ロンドンの教区の教会委員の会計（祭壇と復活祭の灯りの蝋を年に約170ポンド作り直した）から、教区の灯りを町と農村が目標まで買う品とし、1人年0.05 kg（設定`waxCandleKgPerPerson`）とする設計。未確定事項（修道院と大聖堂、宗教の違い、値段が上がった時の替え）を記録
- docs/plan/fuel-price-share.md - 暖房と煮詰めの塩田が熱あたりの値段の安い燃料から全量を買い、泥炭の基の値が熱あたり木材と同じため、値段のわずかな違いで市場の燃料が木材から泥炭へ一度に切り替わり、泥炭の採れる量が1か月に最大約1.2万俵の山と谷を作ったことに対して、木材と泥炭が熱あたりの値段の−k乗（設定`fuelPriceElasticity`、既定4）で熱の分を持ち、足りない分を安い方から買う設計（設定`fuelChoice`、今の決まりも選べる）。未確定事項（塩田の1袋の値段、泥炭を採る量、炉の形）を記録
- docs/plan/peat-cut-plan.md - 木材と泥炭を値段で分けた後、泥炭を掘る量が「使った量の平滑（1/6）× 6か月 − 在庫」のため冬の後に使った量の約2倍に跳ね、在庫が積み上がって値段が下がり、泥炭の分がさらに増えたことに対して、泥炭は春に1年分を掘ったことから、使った量を1年の平滑（1/12）で数えてその6か月分まで掘る設計（設定`peatCutPlan`、今の決まりも選べる）。未確定事項（掘る月を春に限ること、6か月分の目安）を記録

2026-11-12

- docs/plan/byproduct-export.md - 革の仕上げを入れた後も獣脂が出た量の約半分（地図2102で年約24万樽）積み上がり、物が地図の外へ出るのが海軍の船の交易だけだったことに対して、中世のスコットランド・アイルランドが皮と獣脂を低地地方へ出して毛織物・ワイン・塩と替えたことから、港のある市場が副産物の在庫のうち使い道の6か月分（設定`byproductExportReserveMonths`）を超えた分を毎月その2割（設定`byproductExportShare`）まで外の商人に売り、お金は入れずに同じ値の外の品（その市場で高く足りない作った品・贅沢の品）と替える設計の案（設定`byproductExport`、今の決まりも選べる）。未確定事項（港の無い市場の余り、入れる品の選び方、外の値段、船の枠、羊毛）を記録
- docs/plan/currying-tallow.md - 長靴・革の品・蝋燭の値を史料に合わせた後も、獣脂が出た量の約6割（地図2102で年約28万樽）積み上がったことに対して、革屋が鞣した革に油と獣脂を擦り込んだ（牛の獣脂と鱈の肝油を等しく、甲革は脂15〜23%）ことから、長靴・革の品・馬具を作る時に革1枚あたり獣脂2 kg（設定`curryingTallowKgPerHide`、0で今の決まり）を市場から買い、在庫や財布が無い時も作るのは止めない設計。見込みは積み上がる獣脂の約2割。地図の外へ売る出口は、入るお金の釣り合いを決める必要があるため別に設計する。未確定事項（中世の量、魚の油の品、外への出口）を記録
- docs/plan/household-goods-values.md - 農村の人の分の長靴・革の品・蝋燭の代金が、下限の値段でも農村の家計の入りの約1.7倍だったことに対して、基の値を穀物の重さ（基の値1 = 穀物465 kg）で史料と比べた。材料（獣脂・蜜蝋・皮）は史料と同じ桁だが、長靴は1足穀物163 kgで1313年の靴6ペンス（約20 kg）の約8倍、革の品は約15〜30倍、蝋燭の14は蜜蝋の蝋燭の値段で家の灯りの獣脂の蝋燭の約6倍、モデルの賃金は穀物で日雇いの約1/4〜1/5と読んだ。長靴を約1、革の品を約0.2にし、蝋燭を獣脂の蝋燭（家と農村）と蜜蝋の蝋燭に分け、今の値も設定で選べるようにする案。未確定事項（小麦・獣脂の値段の確認、革の品の1点の値、賃金の穀物の量、作り手の利幅）を記録
- docs/plan/ce-meshless-pre-acceptance-improvements.md
- docs/plan/ce-meshless-tanners-row.md

2026-11-11

- docs/plan/byproduct-history.md - 副産物の値段を在庫で決めても革・獣脂が下限に張り付き積み上がり続けたことに対して、家畜の値に副産物の値を返す前に、中世のヨーロッパで皮と獣脂が余ったかを史料で確かめた。皮はスコットランド・イングランドの関税のかかる主な輸出品で、アイルランドは13世紀に年40万〜45万枚を輸出でき、獣脂と皮の輸出を禁じた時代もあり、余って値が崩れたとする史料は無かった。モデルの牛1頭の獣脂（約18 kg）と1人年の獣脂（約2.6 kg）は1711年のイングランドの獣脂の蝋燭（1人年約2.6 kg）とほぼ同じで、余るのは蝋燭の需要が町の人だけの1人年1 kg（仮値）で、革の仕上げ・車軸の獣脂と地図の外へ売る出口が無いためと読んだ。使い道を直してから値を家畜に返す方針と、未確定事項（家畜の値に占める皮・獣脂の割合、中世の蝋燭の量、外への出口の量、羊・山羊の獣脂）を記録
- docs/plan/byproduct-prices.md - 革がほぼ全ての市場で基の値の3倍（上限）に張り付き、獣脂は在庫が4.7倍になっても動かなかったことに対して、毎月の値付けがセルに分布のある品と作り方のある品だけを通し、家畜をつぶした時に出る品（革・獣脂・凝乳酵素）はどちらにも当たらず、在庫に入る時は値段を動かさず買われる時だけ上げるため、値段が上がる一方だったと洗い出し、副産物を在庫と材料の需要で値付けする段に入れ、町が目標を買う品（長靴・革の品・蝋燭）の値付けの需要を買う量の目標にする設計の案（設定`byproductPricing`、今の決まりも選べる）。市場ごとの測り（地図2102、12か月）で、在庫の重みを付けても革は52市場のうち49で上限だった。未確定事項（下限に張り付いた副産物の捨て方、家畜の値段への返し、測りの値段の重み）を記録
- docs/plan/candle-demand.md - 獣脂が出た量の約4%しか使われず積み上がったことに対して、蝋燭の需要が町の人だけの1人年1 kg（仮値）で、作った蝋燭が1人年約0.1 kgだったと洗い出し、履物と同じに町の需要の床へ市場の農村の人の分を足し（設定`candleDemand`、今の決まりも選べる）、1人年の量を既定1 kg（設定`candleKgPerPerson`、1711年のイングランドの獣脂の蝋燭が1人年約2.6 kg、1784年のピットの貧しい家が1人約0.9 kg）、農村の家が浸して作る手間を農村の人1,000人に0.5人の村の蝋燭作り（設定`ruralChandlersPerThousand`）として市場の町の蝋燭職人に足す設計の案。未確定事項（中世の量、油・蜜蝋との分け方、獣脂の他の使い道と外への出口、値付けの材料の需要）を記録
- docs/plan/footwear-capacity.md - 履物を全ての人に広げた後も長靴が見込みの需要の約5%しか作られなかったことに対して、長靴の手間が靴屋1人の月に約1足（町の人だけ年0.25足に合わせた値）で、農村の靴屋がおらず、革の品が帯・袋・手袋の職人でなく靴屋に割り当てられていたと洗い出し、手間を1日に約1足とし（設定`bootsLabor`、今の決まりも選べる）、革の品を帯・袋・手袋の職人へ移し、農村の人1,000人に2人の靴屋を足す（設定`ruralShoemakersPerThousand`、仮値）設計の案。交易の入れ物と普段の鞄の革の需要は、樽・麻の袋・籠が主で、ヨークの発掘でも靴が最も多く、袋屋は靴屋の約1%（Swanson）だったため新しい需要は置かず、スペインの山羊の皮袋（ワインの陸の入れ物）は羊・山羊の皮の財と合わせて考える。未確定事項（村の靴屋の人数、山羊の皮袋、夏の傷み、革の値段）を記録
- docs/plan/leather-uses.md - 革の在庫が1年分の約3倍に積み上がり（地図2102で36か月に802万）、使い道が出た皮の約2%だったことに対して、長靴の需要が町の人（地図の約1割）だけの1人年0.25足で、農村の人の履物も靴以外の革の品も無いと洗い出し、履物を町と農村の全ての人に中世1人年1足・近世2足（17世紀末のキングの見積もり1人年約2足、Riello）、1ロット20足に革2枚とし、靴以外の日用品の新しい品「革の品」を履物の革の半分（18世紀の靴作りが革の60〜70%、Riello）置き、6〜8月に鞣されない皮が傷んで肥料と膠になる（竹之内、中世の皮革職人の夏）設計の案。中世の既定で需要が出る皮とほぼ釣り合う見込み。未確定事項（中世の足数の史料、羊・山羊・子牛の皮、肥料と膠の品、鞣しの時間、ほかの副産物）を記録
- docs/plan/rural-town-spending.md - 農村の家計の財布がお金の合計の約40%を持ち、入りの約20か月分で止まったことに対して、農村が町で使う額が財布の毎月5%（`RURAL_HOUSEHOLD_TOWN_SPEND_SHARE`）と決まり、値段も買う品も見ないためと洗い出し、月の必要額（市場の家の品の需要 × 値段と、在庫を持たない払い × 賃金の水準）と、財布の蓄えの目標（既定3か月分、四季の支払日の1季）に対する財布の比の弾力（多い側1、少ない側0.5）で使う額を決め、在庫を持たない払いの量は史料の数が無いため始めの月の今の決まりの額に合わせ、町で使う払いと市場の品の払いを一つの月の額にする設計の案。今の決まりも設定で選べるようにする。計測（北緯30°の地図2枚、24か月）では、農村の家計が持つお金が約40%から6〜10%になり、四半期の月にお金が初めの10%を下回る市場が2〜4割から1〜2割、農家への未払いがお金を上回る市場が約3〜8割から1〜2割になった。家の品の払いが既定で無いこと（`householdGoodsPayment`が`free`）も洗い出した。未確定事項（払いの量の史料、目標の月数と弾力、農村が買う品の範囲、国の公共の支出の直しの順、家の品の払いの既定）を記録

2026-11-10

- docs/plan/drink-price-allocation.md - 樽が作り過ぎで値が下がっても作られ続け、蜂蜜酒が12〜15%しか満たされないのに値段で作り手も需要も動かなかったことに対して、町の飲み物の需要が1人年何Lの量とワインの土地の度合いだけで決まり、値段の弾力（`applyPriceElasticity`）も他の飲み物への移りも無いと洗い出し、飲み物を液体の総量と値段による配分（好み × 値段の比の多項ロジット、代わりやすさσ）に分け、度合い・森の割合・水の危険を好みに移す設計の案。作る量の床（樽職人）は在庫の月数か利幅で止める方針だけを記し、未確定事項（σの史料、総量の基準、好みの持ち方、人の範囲、床の止め方）を記録
- docs/plan/grape-season-and-wine-country.md - 市場の生の葡萄・干し葡萄の需要が満たされず、ワインの土地（ワイン8 L、町のエールが少なく蜂蜜酒が無い）を市場に葡萄が入ったかで決めていたためどこにも無かったことに対して、ワインの土地を市場のセルで葡萄が実ったかで決め、その度合いを過去12か月に作ったワインとワインの土地の1年の需要の比（`getWineCountryShare`）とし、ワインの需要・町のエール・町の蜂蜜酒をこの比で移す設計。生の葡萄の需要はワインの土地の町の人だけに、葡萄の実った月に45日分を置き、セルの残りを市場へ送る。計測（北緯30°の地図2枚、24か月）では、全てか無しかの判定はワインの需要が約6倍、エールが約1/3になったため取らず、度合いの形でワインを飲んだ量が約45%増え、エールは6%減、生の葡萄の足りない分は約8割減った。未確定事項（干し葡萄の市場の需要、葡萄畑が無くなった市場、果物の無い市場のワイン）を記録
- docs/plan/raisin-trade.md - 市場の干し葡萄の需要が16〜20%しか満たされないことに対して、売り物にする前に、どれだけ遠く・長く運べたかを史料で調べた。中世の海の道（ジェノヴァ・ポルトガルからフランドル・ロンドン、ヨーク・ハル）、17世紀のマラガ（年約1,600 t、10月から積む）、ザキントスの小粒の干し葡萄（9月から翌年初め）、クリスマスから四旬節に食べ春に値が倍になったこと、11か月の保存試験、1629年に積まれたまま約1,300 tが腐ったことから、運べる距離は長く、もつのは次の収穫まで（約1年）で暖かく湿った月に傷むと読んだ。葡萄畑のセルがワインの前に町の1年分の干し葡萄を干して市場へ出し、市場の干し葡萄を毎月1.5%（設定`fmg-raisin-storage-loss`）× 気温と湿りの倍率で傷ませ、1年分を超えた在庫を傷ませ、需要を町の人だけに10〜3月は1.5倍・4〜9月は0.5倍で置く設計。計測（北緯30°の地図2枚、24か月）では、干し葡萄が16〜20%から70〜72%、生の葡萄が11〜14%から46〜49%になり、ワインが8〜13%増え、傷みは食べた量の約8%で4〜8月に多かった。未確定事項（傷みの率、1人あたりの量、小粒と大粒、葡萄畑の無い市場への運び）を記録
- docs/plan/vintage-and-orchard-yield.md - 中世の果物の飲み物（ワイン1%、シードル19〜24%）が足りなかったことに対して、セルの葡萄からワインを作る量をチーズと同じ少しの売り物の上限から、シードル・ペリーと同じ市場の需要と1年分の在庫・樽の上限に替え（樽を引き、ワインの樽の記録に入れる）、葡萄・林檎・梨の1 haの収穫を史料に合わせて上げる設計（葡萄0.36→1.56 t/ha、約12 hL/ha、1800年ごろのフランスの平均12〜15 hL/ha。林檎0.48→3 t/ha、1970年のヘレフォードシャーの6〜7.5 t/haの半分）。計測（北緯30°の地図2枚、24か月）では、ワインが44〜52%になり、シードルは果樹園のある市場の需要の上限で変わらなかった。未確定事項（中世の収穫の史料、労働の日数、1人あたりの面積、梨、果物の無い市場の需要、生の葡萄）を記録
- docs/plan/vintage-casks.md - 収穫の月にセルの搾りが市場の樽を引き、エールの樽が足りなくなったことに対して、葡萄・林檎・梨が実った市場が次の収穫の空の樽（1年分から中身のある樽を引いた分）を取っておき、足りない分を樽職人の需要に入れる設計（`getVintageCaskEmptiesTarget`）。計測（北緯30°の地図2枚、24か月）では、樽の不足が無くなり、ワインが77〜78%、エールの足りない分が約半分になったが、樽職人が2.7倍作り在庫が積み上がり、蜂蜜酒が12〜15%に落ちた。未確定事項（作り置きの史料、他の市場からの樽）を記録
- docs/plan/vintage-labour.md - ワインの足りない分の8割が葡萄畑のある市場の中にあり、セルの加工の労働の上限で搾る量が止まっていたことに対して、葡萄・林檎・梨の1荷（1 t）の加工の労働が荷が物の量になる前の値（1 kgに約1.5人・日）のままだったと分かり、ドウロの踏む作業（7人で5 tを4時間、最大3日）などの史料から1荷に大人3人・日（`CELL_FRUIT_PROCESSING_WORK_DAYS_PER_LOT`）とし、年140日の働ける日数で人口の点に直す設計。計測（北緯30°の地図2枚、24か月）では、ワインが43〜47%から71〜72%、シードルが19〜24%から41〜51%になったが、エールを飲んだ量が23〜25%減った。ワインの土地の度合いでエールの需要が下がったことと、収穫の月にセルの搾りが市場の樽を引き、樽職人が増えずエールの樽が足りなくなったためである。未確定事項（干し葡萄の労働、ほかの食べ物の労働、収穫の月の働ける日数、樽の作り置き）を記録
- docs/plan/bv-town-church-tiers.md
- docs/plan/ce-meshless-gate-ribbon-growth.md

2026-11-09

- docs/plan/craft-book-credit.md - 町の石鹸が需要の約6割まで増えた後、町のお金が5〜9月に約35%減って職人が材料を買えず夏から秋に下がったことに対して、市場の商人が市場のお金（農家・塩の作り手・町の委託の品への払いを除く分）から町のお金に掛けで貸し、職人の材料と賃金を払う設計（ワールドの設定`fmg-craft-credit-months`、既定3か月で四季の支払日の1季、町のお金が月の払いの2か月分を超えた分で返す、利息なし）。近世イングランドの掛けの経済（Muldrew 1998）と四季の支払日の勘定、中世末の勘定（Past & Present 272）の史料。計測（北緯30°の地図2枚、24か月）では、初めの町の家計が貸す形は家計の蓄えを超える分が少なく石鹸が0.3〜0.6ポイント、市場が貸す形は1.1〜2.2ポイント増えた。市場のお金も2月の37万から7月の0.3万へ減って夏には貸せず、町のお金の不足の元は市場のお金の減りと見られる。未確定事項（掛けの月数、利息、借りたお金の使い道、貸し手、市場のお金の減り）を記録
- docs/plan/grain-quarter-day-payment.md - 市場が収穫の穀物の掛けを毎月の売り上げと現金から先に農家へ返し、夏に町の産物を現金で買えず町のお金が5〜9月に減ったことに対して、掛けを四季の支払日（3・6・9・12月）だけに返す設計（`grainRepayment`、既定`quarterDays`、`monthly`も選べる）。近世イングランドの掛けの勘定と四季の支払日の史料（Muldrew 1998）。計測（北緯30°の地図2枚、24か月）では、町の石鹸が約4ポイント増え、2年目の町のお金の4〜9月の減りが37%から24%になった。穀物の掛けは一年中10万〜25万残る。未確定事項（商人の払いの時期、支払日に足りない時）を記録
- docs/plan/harvest-cash-reserve.md - 市場が収穫の買い取り（5〜7月に約35万）のお金を蓄えず、2〜4月に余りとして払い出していたことに対して、次の4か月に前の年の同じ月に農家へ払った額を、余りの払い出しの前に残す設計（`harvestReserveMonths`、既定4か月）。収穫の直後に小農が売った史料（Thompson 1971）。計測（北緯30°の地図2枚、24か月）では、春の大きな払い出しは1年目の初めの市場のお金だけで、2年目は払い出しが月2〜4千と小さく、町の石鹸は変わらなかった。未確定事項（月数、初めの1年、掛けの貸し手、`marketPayout`の中身）を記録
- docs/plan/soap-by-period.md - 臭くて汚い中世に町の石鹸が1790年代の量で求められ、石鹸が炭酸カリウムのほぼ全部と食糧の貨幣を使い、獣脂とオリーブの石鹸が同じ値段だったことに対して、町の石鹸の量をHistorical periodで1790年代の5〜30%に減らし（盛期中世10%）、オリーブの作り方を軟らかい石鹸から外して白い石鹸だけにする設計（保存データの移行つき）。洗濯は灰汁の煮洗い、ブリストル1192年、カスティーリャ石鹸、Hughsonの灰色・黒い石鹸の値段などの史料。計測（北緯30°の地図2枚、24か月）では、町の石鹸の買い物が約12%、石鹸の炭酸カリウムと灰が87〜88%減り、町のお金の4〜9月の減りが24%から20%になった。容器の灰は石鹸の1%程度で、石鹸は容器を支えていなかった。未確定事項（中世の量、織物の石鹸と灰汁、牛の作り方）を記録
- docs/plan/ce-meshless-feature-parity.md

2026-11-08

- docs/plan/barilla-soap.md - バリラがガラスにしか使われず取れた市場に積み上がったことに対して、石鹸の5つ目のレシピを油0.65樽とバリラ0.38樽（1688年のマルセイユの布告の油3から石鹸5、『百科全書』の油約315リーヴルにアリカンテのソーダ200リーヴル）とし、石鹸の値段をガラスと同じく市場が材料を持つレシピ（無ければ作れるレシピの最も安いもの）から作る設計。保存した地図は`migrateBarillaSoapRecipe`で足す。セビーリャの王立の石鹸工場（1423〜1811年）とトリアーナのカスティーリャの石鹸の史料。計測の途中で、材料の需要もまだ世界が知らない材料のレシピ（ガラスのソーダ灰、石鹸の苛性ソーダ）を選び、炭酸カリウムの材料の需要が0だった誤りを直した（§3.4）。計測（北緯30°の地図2枚、24か月）では、石鹸の値段が約25〜30%下がって積み上がりが半分以下になり、2103でバリラの石鹸が年17〜18樽作られた。バリラの遠くへの取引は、炭酸カリウムがどの市場にもあって輸入の需要が生まれず、起きない。未確定事項（オリーブの石鹸、油の財、石鹸の質、石灰、季節、バリラの遠くへの取引）を記録
- docs/plan/barilla.md - 暖かい港の町も木の灰の炭酸カリウムでガラスを作り、暖かい海岸にガラスに使えるアルカリが無かったことに対して、塩生植物の灰`Barilla`（樽120 kg、値打ち0.45）を平均気温14℃以上の干潟・海岸の砂丘・乾いた土地の海岸の資源とし、ガラスの3つ目のレシピ（ガラスの砂1、バリラ1.6樽）を足す設計。ムラーノのレヴァントの灰（1255年〜）、スペイン南東のバリラ（1560〜1610年、アリカンテ75%）、アルカリの量（炭酸カリウム65%、バリラ20%、ケルプ10%）、ケルプの値段（1770年代に1トン8ポンド）の史料。ガラスの値段を、レシピの平均でなく、市場が持つアルカリのレシピ（無ければ作れるレシピの最も安いもの）から作り、まだ世界が知らないソーダ灰のレシピが「ガラスの砂だけ」として値段に入っていた誤りを直す。計測（北緯30°の地図2枚、24か月）では、14〜18℃の市場の町が年15〜24樽のバリラでガラスを作り、値段を直すとガラスの買い物が約20%減った。未確定事項（バリラの値段、石鹸、ケルプ、ヴェネツィアの灰の取り決め、クリスタッロ、灰の質、バリラの行き先、ガラスの量の比べ直し）を記録
- docs/plan/castile-soap.md - バリラの石鹸のレシピを足しても材料の需要が最も安い炭酸カリウムのレシピから取られ、バリラが遠くへ運ばれなかったことに対して、油とバリラ（工業のソーダ灰の後はソーダ灰0.12樽）の白い固い石鹸を、柔らかい石鹸と別の財`Castile Soap`（値打ち12で`Soap`の2倍、贅沢品の`fine`の段、タグ`luxury`・`ritual`）にする設計。`Soap`の油とバリラのレシピは除き、保存した地図は`migrateCastileSoapGood`で足す。サントンジュの白い石鹸2.5ソルと黒い石鹸1.25ソル（1778〜1781年ごろ）、1637年のイングランドの石鹸の値段、セビーリャの王立の石鹸工場の値段、トリアーナの石鹸の輸出、共和暦5年のマルセイユのソーダとバリラの輸入、1809年からのルブラン法のソーダの史料。計測（北緯30°の地図2枚、24か月）では、バリラの取れる市場で年15〜25樽作られたが、町の家計は買わず（`fine`の段で酒・香・茶より割合あたりの値段が高い）、バリラの遠くへの取引は起きなかった。未確定事項（値打ちの比、種の油、柔らかい石鹸の油、斑の石鹸、白い石鹸の需要、柔らかい石鹸の買い物の減り）を記録
- docs/plan/town-soap.md - カスティーリャ石鹸が贅沢品の段の中で酒や茶と割合あたりの値段で比べられて町の家計に買われず、町の石鹸の買い物が史料の量の約1,000分の1だったことに対して、町の人1人あたり年2 kgの石鹸（ワールドの設定`fmg-town-soap-kg`、1793年のイギリスの石鹸の物品税40万ポンド余りから1人あたり2.0〜2.6 kg、1846年の小冊子の労働者4ポンド・職人12ポンド・裕福な家30ポンド）を、町の暮らし向き（贅沢品の予算の普通の段より上の割合、小さい町30%〜首都70%）で白い石鹸と柔らかい石鹸に分け、町の家計が市場の家計の需要として取る設計。白い石鹸の無い分は柔らかい石鹸で補い、農村の人は自分で煮る。2つの石鹸は贅沢品の予算と品の需要の割合から外し、値段は家計の需要と在庫から決め、取引の蓄えに市場ごとの需要と材料（ほかの材料を持つ市場だけ）を足す。計測（北緯30°の地図2枚、24か月）では、町の石鹸の買い物が約70〜110倍になったが需要の約1割で止まり、2103でバリラが市場の間を年約12樽運ばれた。未確定事項（白と黒の割合、固い獣脂の石鹸、工業の石鹸、炭酸カリウムの量、石鹸の作り手の数、油の生産の減り）を記録
- docs/plan/ce-meshless-block-fabric-scaling.md
- docs/plan/ce-meshless-growth-generation.md

2026-11-07

- docs/analytics/ce-meshless-m3-20261107.md - メッシュなしCEのM3を完了。明示的な接続グラフ、通行門・水門と開口、共通規約に従う橋、二重壁と実幅の壁間道路、v1／v2からv3への移行を実装。共通橋APIの絶対上限を30度へ修正し、関連18ファイル156件・実ブラウザーの候補採用と保存再読込を確認。M4への境界を記録
- docs/analytics/ce-meshless-m4-20261107.md - メッシュなしCEのM4を完了。FMG／合成／手動入力、測量済み水域・固定交差・共有branchの保持、骨格・領域・接道、生成所有と再生成保護、native v4・段階表示を実装。依存追加の寸法、関連113件、実画面の採用・保存再読込を記録。次はM5の施設先行・残地住宅
- docs/analytics/ce-meshless-m5-20261107.md - メッシュなしCEのM5を完了。接道小路・用途、共通需要による施設先行と入口予約、残地住宅、人口容量と不足、native v5と正しい段階表示を実装。関連118件と実画面の施設28件→住宅99棟、採用・Undo・保存再読込を記録。次はM6の依存更新・部分再生成
- docs/analytics/ce-meshless-m6-20261107.md - メッシュなしCEのM6を完了。変更に依存する自動配置の部分更新、固定・手動所有、橋の取付再評価、施設の剛体移動・固定、専用Workerのjob照合と取消、候補採用・一括履歴を実装。関連94件と実画面の122件保持・5件再配置を記録。次はM7の表示・出力・共有・複製変換
- docs/analytics/ce-meshless-m7-20261107.md - メッシュなしCEのM7を完了。共通形状の2D／3D・SVG／PNG／GLB、native v6・文書／入力共有、原本付き旧CE複製と復元を実装。関連165件、実画面・出力・共有・903建物の複製と全量出力のSHA-256を記録。次はM8
- docs/analytics/ce-meshless-m8-20261107.md - メッシュなしCEのM8を実装。接道する9敷地・予約地・地区制約、固定と活動、FMG高さ・Freeform造成／資産／敷地高・元文書復帰、native v7を追加。関連128件と実画面・SVG／GLB・共有の検証、全量出力のSHA-256を記録。次はM9
- docs/analytics/ce-meshless-m9-20261107.md - M9の検証・改善と公開判断を完了。初期生成Worker・取消・履歴照合、3Dローカル原点・選択・実寸計測を実装。関連238件、固定3規模、ブラウザーとbuild結果を記録。制約を明示して試験運用継続と判断
- docs/analytics/ce-meshless-m9-followup-20261107.md - M9追試。施設探索を要求ごとに配分し、住宅の接道不足と探索打ち切りを分けた。固定3規模を再計測し、詳細機能は確認できた項目だけ受け入れ、型検査を通した。公開区分は試験運用のまま
- docs/analytics/ce-meshless-m9-frontage-20261107.md - 5,000人の接道不足を折り返し小路で解消。実寸住宅のまま未収容0人、施設223/294、固定ケース46.09秒。500人と1,000人は直線小路のまま。公開区分は試験運用のまま
- docs/analytics/ce-meshless-m9-speed-20261107.json - 固定3規模の生成時間。骨格の近傍判定と、街区辺に触れない敷地の領域差の省略。5,000人19.67秒、バイト数と直列化SHA-256は接道計測と同じ。10秒には届かず、公開区分は試験運用のまま
- docs/analytics/ce-meshless-m9-speed-20261107.md - 上記JSONの記録。500人2.66秒、1,000人2.91秒、5,000人19.67秒。未収容0人、施設223/294。次は残る詳細機能と公開区分
- docs/plan/ale-cask-repricing.md - 町の家計の収入の調査で、エールの値（1 kgで穀物の1.1倍）が主食と比べて史料の約1.7倍あったことに対して、エールの値を2.4から1.5（町で1ガロン1ペンス、小麦1クォーター6シリング）に、醸造が赤字にならないように樽の値を2から0.1（木材と樽屋の賃金の原価に利幅）に下げる設計。量を家の暮らし向きで分ける案は、史料が無く、町の平均の量が史料と合うのでやめた。樽1つの労働量（モデル約30日、史料約1日）の差は未確定事項に残した。同日、4枚・48か月の計測（エールは需要の83〜99%まで飲まれ、エールの値段は1.85〜2.13、樽は0.10〜0.12で原価を下回らず、預かりの値打ちは4〜6割減、需要を基準の値で買う代金は収入の55〜62%、`pay`では需要の11〜21%でほとんど増えない）を§4.1に追記
- docs/plan/ce-meshless-city-editor.md
- docs/plan/ce-meshless-release-acceptance.md - 追試後の固定3規模、受け入れた詳細機能と残り、型検査成功後も試験運用を継続する次作業を記録
- docs/plan/cold-land-clay.md - 粘土が「気温8℃以上で、海岸か川」にだけあり、平均気温0〜4℃の市場の9割以上に粘土が無かったことに対して、気温の条件を外し、ツンドラ・高山ツンドラ・氷河（森・湿地・砂漠の無い寒い土地）を除く海岸と川に粘土を置く設計。ノヴゴロドの地元の土器と近くの良い粘土、フィンランドの氷河の粘土とトゥルクの地元の煉瓦、粘土と燃料の無いアイスランドの輸入の焼き物を根拠にした。保存した地図は移行`migrateColdLandShoreDeposits`で条件だけを替える。計測（シード2102・2103、12か月）では、寒い市場で陶器を地元で作るようになり、8℃以上の市場は変わらない。追記: ガラスの砂（`White sand`）も同じ条件にした（森のガラスの渓流と湖の砂、ヴァルトフィアテルとテューリンゲンの森、スモーランド、モスクワ近くのドゥハニノ）。寒い市場でガラスの砂を掘るようになったが、ガラスは炭酸カリウムが少なくてほとんど増えない。未確定事項（保存した地図の配置、寒い森の土地の炭酸カリウムの量）を記録
- docs/plan/data/ce-meshless-m9-coverage.json - 5,000人の施設・住宅の観測を更新し、防御・港湾・景観・造成の受入項目と未受入項目を分けた
- docs/plan/forest-glasshouses.md - 寒い市場の地元のガラスが、町のガラス職人の割り当て（町の人1,000人に0.3人、1荷27人月）と小さい町で月約0.03荷になって止まっていたことに対して、森のセルのある市場で農村の人が森のガラス小屋を動かす設計。小屋は年2,500 Fmの木材で約3.6 tのガラス（Waldglasの1 kgに約1 Rm、2,000〜3,000 Fm）、38人（1763年リーゼンゲビルゲ、木こりを含む）で1荷59人月、木材は森のセルから切り、ガラスの砂だけを市場で買い、炭酸カリウムは自分の木の灰から取る。在庫を町の下限の1か月分か使う量の3か月分まで作り、小屋のある市場では町はガラスを作らない。計測（シード2102・2103、12か月）では、0〜4℃の市場の地元のガラスが6荷から30〜57荷に、国の船の持ち帰りが26〜36%減った。未確定事項（農村の人の1%の上限、暖かい土地のソーダガラス、レシピの炭酸カリウムの量、季節と小屋の移動）を記録。2026-11-08、領主の森の権利と小屋の地代（ロレーヌの特許状、1703年パッサウ、ハラッハ伯）、技術の隠匿と職人の囲い込み（ムラーノ1291年、アルターレ、シュペッサルト1406年の取り決め）、森の再生とガラスの消費（1406年の34週、シュペッサルトの小屋10と村の人口による荒廃、1615年イングランドの木の燃料の禁止）、港の町のソーダガラスの史料を§2.1〜2.4に追記。小屋の数を立っている森17,000 haに1つとし（農村の人の1%を外した）、港の町はガラスを作り続ける（v2）。計測では、森の上限は効かず、小屋の木材は森の再生の約0.01%で、港の町のガラスが年17〜47荷戻った。未確定事項（地代と特許、技術の伝わり方、塩生植物の灰、木の燃料の禁止）を追記。同日、ガラス職人の家（§3.5、v3）を追加。家の数までしか小屋は動かず、家は年4%増え、暇な家は年25%出て行き、足りない市場へ移る。家の20%以上を持つ国は出国を禁じる。計測では始めの家が作る量の5〜7倍と多く、36か月で小屋のガラスが5〜11%減った。始めの家を、始めの12か月は森の上限まで小屋を動かし、その間のならしたガラスの引き出しの一番高い月で決めるとした（v5。始めの3か月の平均のv4は家が足りなかった）。36か月の小屋のガラスはv2の93〜100%
- docs/plan/honey-forage-lands.md - 蜂蜜酒の前に蜂蜜の取れる土地を調べ、森のバイオームだけだった蜂蜜を、草原（寒冷ステップ・荒れ地・サバンナ）・低木地（地中海・乾燥低木地）・耕地のタグに同じ量で広げる設計（ウクライナの森林ステップとステップ、リューネブルクの荒れ地、イベリアの史料）。泥炭地・湿地・ツンドラ・砂漠は取れないまま。保存した地図は既定のままなら`migrateHoneyForageLands`で直す。あわせて、採取を月0.04から0.6樽/1,000人（1人あたり年約1.5 kg、1750年代ガリシアの巣箱0.28/人 × 正味5.5 kg）、値を4から1.5（1350年ごろ蜂蜜1 kgで穀物の3.9倍、Rogers）にし、家計の蜂蜜1人あたり年1 kg（Craneの推測2 kgと砂糖もあった家の0.3 kgの間、ワールドの設定`fmg-household-honey-kg`）を足す。地中海と乾燥低木地は、ルシヨン（1856年、巣箱0.11/人）とムルシアの史料（Lemeunier 2011）から森の1/3にする
- docs/plan/low-habitability-site-bonus.md - 町のエールの不足の約4割が泥炭地の市場にあり、居住適性3の泥炭地が川・海岸・港・低地の足し算の加点でタイガ並みの密度（温帯の落葉樹林の1/5.5、史料の北方は約1/40）と町の人の割合13%（フィンランド約2.8%）になることに対して、A（立地のプラスの加点に重みmin(1, 居住適性/H)をかける地図生成の設定`siteBonusFullHabitability`、既定25で泥炭地1/52・内陸の湿原は空、居住適性25以上は不変）とB（市場の森の割合が5%未満の町のエールを300 Lから農村の48 Lへ比例して下げるワールドの設定`fmg-treeless-town-ale-woodland`、アイスランドのblanda・シェトランドのbland・ウェールズの乳製品の史料）を設計。Hごとの密度の表、影響、計測の段階、未確定事項（タイガの居住適性、土の器、乳製品の需要）を記録
- docs/plan/mead.md - 蜂蜜の量を史料に合わせた後に残る採取の約11%に対して、財`Mead`（1,000 Lの樽、蜂蜜1に水4で蜂蜜1.667樽と樽0.4、値打ち4.5でエールの3倍/L）を加える設計。需要は、ワインの産地の外の町の大人1人あたり年5 L（1620年代のモスクワ国の酒場の客1人あたり4.4 L、Liseitsev 2020、ワールドの設定`fmg-town-mead-liters`）で、農村は家計の蜂蜜の中で自家製とする。値段の比はヴォログダ1626年3.1倍・モジャイスク2倍・ポーランド3〜7倍、造り方はドモストロイと13〜14世紀のイングランドの写本。保存した地図は`migrateMeadGood`で足す。未確定事項（器と粘土、ワインの産地の蜂蜜酒、造る市場の少なさ）を記録。同日、2枚・12か月の計測（12か月目に需要の68〜76%が飲まれ、蜂蜜の在庫の積み上がりは約1/3〜2/3に減り、蜂蜜の値段は値打ちの0.26倍から0.4〜0.6倍に戻る）を§4に追記
- docs/plan/returnable-drink-containers.md - 飲み物のレシピが樽の取り替えの分だけを使い、飲まれた後に戻った樽を帳簿に数えるだけで在庫に戻さず、器が樽だけだったことに対して、市場ごとの器の循環（空の器・詰めた樽・送った樽、空の器の詰め直しに新品の5%の洗浄と修理の費用、ワールドの設定`fmg-container-reuse-cost`、1回の往復で樽4.8%・陶器とガラス6%が失われる、1か月の詰める量の2倍を超えた空の器を在庫へ戻す）と、エール・シードル・ペリー・蜂蜜酒・ワインの樽・陶器・ガラスのレシピ（エールはガラス無し）を、取り替え・洗浄・新品の器の費用で選ぶ設計。Trumanの1743年の樽の損失と1760年の樽の数（Pryor 2015）、Bassの国内の樽の再利用、アンフォラの重さ、Gamoのビールの器の使用年数2.3年を根拠にした。未確定事項（樽の失われる割合、瓶の使用年数、寒い土地の粘土、襲撃で失われた器）を記録。同日、2枚・12か月の計測（エールの需要を満たした割合は92〜93%で不変、樽は失われる1つにつき約20回詰め直し、新しく買った樽は0.04%、陶器は樽の足りない市場でエールの約0.5%、ガラスは使われない）と、計測の途中で直した2点（ワインの器の枠の先の扱いを樽に残す、値段の元の材料の費用を最も安い器で取る）を§3.4・§4に追記
- docs/plan/wood-ash-potash.md - 寒い森の土地のガラスが炭酸カリウムで止まると見て調べ、ガラスを止めていたのは職人の贅沢品の需要の割り当てで、灰と炭酸カリウムは使う分だけ作られ、値と物量が史料から外れていた（灰1 kgが穀物の15倍、炭酸カリウム1樽に灰75 kg）ことに対して、炭酸カリウム1樽の灰を24袋（灰の10%）、灰1袋の値を0.012（穀物の0.09倍）、炭酸カリウム1樽の値を0.9（穀物の3倍）にし、灰を木材から作るレシピと灰の建設の需要をなくして、町の家計の炉の灰を市場が使う量の3か月分まで買う（`hearthAsh`）設計。ジェファソンの1795年の灰とパールアッシュの値、ニューイングランドの灰450〜500ブッシェルで1トン、リトアニアとリガの灰の輸出、ドイツの灰焼きの炉の灰を根拠にした。計測（シード2102・2103、12か月）では、炭酸カリウムが20〜45%、石鹸が約40%増えた。未確定事項（ガラスの職人の割り当て、森の灰焼きと開墾の灰、煮詰める燃料）を記録
- docs/plan/ce-meshless-release-acceptance.md

2026-11-06

- docs/analytics/ce-enclosed-guild-hall-t1b-20261103.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/analytics/ce-facility-block-allocation-20261106.md - 5,000人の施設配置・住宅補填を通常条件と広場／2階上限で確認。郊外の敷地不足29件を解消し、川なしで配置できる269施設を全配置。コア61セルの維持と87セルまでの補填、固定入力・全量出力のSHA-256・確認範囲を記録
- docs/analytics/ce-facility-frontage-20261106.md - 提供共有URLで施設正面を接する街路に揃え、入口通路を短い垂直接続へ修正。斜め配置169→0件、通路間交差31→0件、最長79.87→5.22 mを確認。実CEの靴工房・寺院周辺画像、回帰入力、比較出力のSHA-256を記録
- docs/analytics/ce-facility-frontage-shoemaker-20261106.png - 実CEで小路に沿った靴工房と短い入口通路を確認した画像
- docs/analytics/ce-facility-frontage-temple-20261106.png - 実CEで寺院周辺の長い交差通路が解消されたことを確認した画像
- docs/analytics/ce-facility-placement-performance-20261106.md - 施設付き生成をCPU計測し、入口接続候補の全件検証と遠い形状の交差判定を削減。5,000人の計算時間28.8秒→5.8秒、配置・住宅・メッシュ・道路の出力一致と関連17件成功を記録
- docs/analytics/ce-market-guild-legacy-baseline-20261104.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/analytics/ce-meshless-m0-20261106.md - メッシュなしCEのM0を完了。16機能群・52ソースの経路とセル依存、文書union・専用履歴の境界、11固定ケース、曲線精度・領域演算・索引・bundleの実測と橋APIの上限等の不足、関連33件成功、M1への引継ぎを記録
- docs/analytics/ce-meshless-m0-baseline-20261106.json - M0の既存幾何・解析基準・橋API・索引・bundle計測。11固定ケースの準備状況と既知の不足3件、環境・負荷、61入力ファイルのSHA-256を保存
- docs/analytics/ce-meshless-m1-20261106.md - メッシュなしCEのM1を完了。専用文書v1・解析的曲線と安定anchor・参照を保つ分割・専用履歴・native IO・方式分岐と文書プレビューを実装。旧状態復元・遅延読込・閉じた文書の解放、関連69件・実ブラウザーの保存再読込とM2への引継ぎを記録
- docs/analytics/ce-meshless-m2-20261106.md - メッシュなしCEのM2を完了。プリセット寸法・面積・角丸、参照位置を維持する曲線変換、折れ線・フリーハンド・ベジェ編集、可変幅の2D表示、固定と接続の一括更新、v1からv2への移行を実装。関連64件と実ブラウザーの保存再読込を確認し、M3への境界を記録
- docs/analytics/ce-workhome-trades-legacy-baseline-20261104.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/ce-facility-block-allocation.md - 施設配置の再出発方針と3作業の状態。通常生成・方式分離・人口別BV／仮敷地・保存と共有・不足住宅分のコア拡張まで実装。5,000人で川なしの269施設を全配置し、必要1,112戸の充足と郊外追加敷地を確認。次は川あり都市と実画面の確認
- docs/plan/ce-medieval-facility-district-packing.md - CEのmedieval-facilitiesにおける用途街区の選定、施設配置後の残地再分割、必要時の非直交建物外形、空地密度の計測と段階的な実装条件を設計
- docs/plan/ce-meshless-city-editor.md - 既存CEと共存するメッシュなし都市生成・編集を設計。市壁の寸法・縦横比、自由描画・ベジェ、接続・可変川幅・施設先行・互換性を整理。M0・M1に続き、M2の描画・プリセット操作・幅付き2Dを関連64件と実ブラウザーで確認。次はM3の接続・門・橋・二重壁
- docs/plan/data/ce-dedicated-bakehouse-v1.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-dedicated-cooperage-v1.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-dedicated-smithies-v1.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-dedicated-tannery-v1.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-medieval-market-hall-v2.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-medieval-trade-forms-v1.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-medieval-workhome-equipment-v1.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-medieval-workhome-shells-v2.json - 再利用するBVモデルの仕様・回帰検証に必要な固定資料を旧作業ブランチから移植
- docs/plan/data/ce-meshless-m0-cases.json - メッシュなしCEのM0固定入力11種類。市壁・曲線・二重壁間道路・可変川幅・橋・河岸施設・FMG固定交差・穴付き領域・段階表示・Undo／job・文書形式の座標、寸法、期待値と受入条件
- docs/plan/data/ce-meshless-m0-inventory.json - メッシュなしCEのM0移行一覧。16機能群の52ソース参照、セル依存、共有／置換方針、実装段階、固定ケースと受入条件を対応付け
- docs/plan/market-goods-settlement.md - 町の産物が市場の金庫の現金で買い取れる分しか売れずに消え（値打ちの約4分の3）、家計が市場から取る飲み物と食品の代金を払っていないことに対して、売れ残りを市場が預かって売れた後に払う委託（設定`craftSalePayment`）と、家計が市場の値段で代金を払う方式（設定`householdGoodsPayment`）を設計。払う人の分け方、預かりが売れたとみなす順番、未払いの払いの順番、組合の取り分、市場の解散、計測の段階を整理。同日、S2の計測（家計が手元の現金から払うと町の人口が12〜16%減り、蓄えを超える分から払うとエールが需要の1〜2割しか飲まれず、委託だけでは未払いが4年で20万〜52万に積み上がる）と、既定を委託・家計は払わない（払わずに取った預かりの品は町に払わない）とする決定、v3の計測（エールは需要の75〜96%、未払いは積み上がらない）と町の家計の収入の調査へのリンクを追記
- docs/plan/medieval-urban-calibration-targets.md - 人口別施設数・面積の目標値を旧作業ブランチから移植
- docs/plan/medieval-urban-calibration-targets/demand-and-labor.csv - 人口別施設数・面積の目標値を旧作業ブランチから移植
- docs/plan/medieval-urban-calibration-targets/occupations.csv - 人口別施設数・面積の目標値を旧作業ブランチから移植
- docs/plan/medieval-urban-calibration-targets/sources.csv - 人口別施設数・面積の目標値を旧作業ブランチから移植
- docs/plan/ce-facility-block-allocation.md
- docs/plan/ce-meshless-city-editor.md

2026-11-05

- docs/plan/crop-acreage-shares.md - セルごとに主作物1つと豆類1つを選ぶ今の作付けが、燕麦の少なさ・1300年のじゃがいも・市場ごとの醸造用の穀物の偏りを生んでいることを整理。作物ごとの作付けの割合を史料から決め、史料の無い地域は醸造の需要を満たす作物・主食の順で決める決定を記録。Campbellのイングランド直営地1250〜1349年の割合（小麦33.7%・燕麦31.3%・大麦15.0%など）を確認し、他の地域の史料・セルへの表の当て方・時代の条件・食べる順・影響する計算・段階S0〜S5を設計

2026-11-03

- docs/plan/bv-ships-models.md - ShipsのCodex単一版5船種とOpusガレオンLow／Highを監査・計測。品質根拠、索具の負荷と結合時の消失リスク、展帆／畳帆・砲門開閉・旗の独立入力、部品構成、CEの寸法・保存・荷役と制作順を整理。Opus比較表の「この品質のみ利用可能」という誤表示を修正。関連22件・実BV成功、未変更2箇所の型エラーを記録。続くS1でSloop Highの8部品・両品質の展帆／畳帆・索具保持と資源所有・BV選択を実装。既存Low/defaultとCE採用を維持し、関連15件・実BV・計測で検証。続くS2でCaravel8部品・Carrack13部品のHighと両品質の畳帆を実装。共有船体・船楼・帆装と索具処理、前後帆の干渉回避、BV追加・共通表示、関連29件・実BV・負荷を記録。続くS3でCodex Galleon High16部品、両作者・両品質の帆×砲門4状態、Opus6部品を実装。旧3形状・CE defaultを維持し、実開口・蓋の被覆・砲身格納・全28門・船首支持・解放を関連41件と実BVで検証。状態別負荷と派生元を記録。その後、左舷砲門の不要な面内回転を上方向を保つ取付基底へ修正し、左右全門の姿勢と閉蓋を関連17件で検証。さらにユーザー指定でCEを先行接続し、生成停泊船は畳帆・砲門閉、ブラシ船は展帆・砲門閉で保存・描画。旧形式補完・状態別共有・2Dを関連43件と実CEの保存／再読込・3Dで検証。次はBarge High
- docs/plan/ce-freeform-building-placement.md - F4として、自由造形の台帳へ手動と同じ検証で建物を自動配置する処理を実装。文書パネルのボタンから `house:mediterranean` をドームの頂上側へ置き、既存の敷地を数に含めて1回48棟まで足す。水・重なり・勾配・道は既存の拒否のまま飛ばす。開いたときの再生成と、FMGの街路・川・城壁の変換はしない。`autoPlace.test.ts` 4件と日英キーの一致1件が成功。画面は micro 300 m で配置、2回目の停止、3D、台帳JSONの保存と読み戻しを確認した。段階表はF4で終わる。彫刻の筆の画面は作っていない。同日、F4後のレビュー修正（型検査・敷地索引の使い回し・Alt微調整・玄関の道へのレベル合わせ・足跡の最大勾配）と、実3Dでの1,877棟の確認（描画呼び出し13、建物追加による劣化は測れず）を§19に記録し、チャンクLODは製品に入れない判断とした
- docs/plan/ce-medieval-market-scene.md - 中世1250〜1450年頃の市場を文化財機関・博物館・自治体と翻訳史料で調査。内陸広場・街路・河川港・海港・布会館前の立地と売場形態を整理し、BV Medieval 06の2種×2品質の出力を実測。CEカタログ未登録・default不在・Freeform品質投影の不足、荷役と通路を残す配置、商品追加、保存・負荷・M0〜M4の受入条件を設計。同日M0として06のCE手動配置・Low／High選択・品質別実測足跡・通常CE／Freeformの品質保存を接続。関連59件、UI同期調整後1件、実CEの2D／3D配置・移動・回転・品質変更・Undo／Redo・保存再読込、Biomeを確認。未変更2箇所の型エラーを記録。続くM1で通常CEのプラザ1区域へ最大6店を明示配置。実境界の出口・井戸迂回・住宅と街路の予約・減店・保存と履歴・削除参照を接続。関連49件と市場5件、実CEの6店・再実行・Undo／Redo・保存再読込・通常生成都市の3Dを確認。続くM2で海港／河川港の背後地へ最大6店を配置し、貨物通路・クレーン全旋回域・桟橋・倉庫を保護。共通配置・港種別保存・港水没時の屋台と敷地整理を接続。関連54件、実CEの中央6＋港6・履歴・保存再読込・3D、日英キーとBiomeを検証。占有済み港の0店維持と、高さ場港への自動荷役は追加しない制約を記録。続くM3で魚の無屋根台・木造小屋・パン屋台・穀物／チーズ台をLow／Highで追加。15世紀図像を追加確認し、3配色のBV／CE選択・通常／Freeform保存、新規広場と港の品揃えを接続。既存06の出力を維持し、関連64件・実BV／CE・資源解放・負荷比較を確認。12店の三角形は約37%減、描画単位は2から6へ増。続くM4で矩形の市場街路・会館前・Freeform区域を明示配置し、既存3会館のCE登録、区域と活動・ロックの台帳保存、開場／閉場、6種の遠景を接続。入口・所有参照・ロック・LODのピッキングと解放を関連103件、実CE／BVで検証。12店の遠景は1,356三角形、全閉場は木造小屋148三角形。M0〜M4完了、次はFMG由来の実都市への適用確認
- docs/plan/bv-ships-models.md
- docs/plan/ce-medieval-market-scene.md

2026-11-02

- docs/plan/bv-composite-models.md - Medieval 37ガラス職人会館のHighを既存の会館本体・東側外階段・寸法契約で作製。用途部品のみ追加し、既存4職種とLowの形状を維持。関連16件・実BV・負荷計測を記録し、次のMedieval 38の印刷工房と印刷工ギルド会館を明記。同日、Medieval 38の印刷工房・印刷工会館も共通印刷機と既存上屋・会館基盤でHigh化し、関連22件・型検査・実BVを検証。完成画像PNGの保存・参照をやめる方針と既存参照の削除を記録し、次をMedieval 39の楽器職人会館とした。同日、Medieval 39も共通会館基盤・リュートfactory・独立ハープでHigh化し、関連23件と実BVを検証。次をMedieval 40の砂置場とした。同日、Medieval 40砂置場を6部品でHigh化。既存Lowの空籠の負荷を特定し、共通上屋・High手押し車・Low樽を再利用して19,932三角形・13メッシュとした。関連8件・型検査・実BVを検証し、次をMedieval 41の正教会修道院とした。同日、Medieval 41正教会修道院を共通修道院部品・丸アーチ・ドラム／ドーム／鐘楼・中庭側入口でHigh化し、CE三品質へ接続。Low/default形状を維持し、関連35件・型検査・実BVを検証。次をMedieval 42の隊商宿とした。同日、Medieval 42隊商宿を共通石造開口・階段・槽・屋根面で8部品のHighへ対応。空の共通給餌槽で干し草50,400三角形を省き、50,070三角形・9メッシュとした。関連10件・型検査・実BVを検証し、次を樹木43を除くMedieval 44の納骨堂とした。同日、Medieval 44納骨堂と共通納骨棚を既存cemeteryファミリーのHighへ対応。教会の石造開口・扉・共通瓦屋根を再利用し、棚は2部品を単独展示と建物内で共用。Low/defaultとCE既定を維持し、関連16件・型検査・実BVを検証。次を同44のPreaching cross calvaryとした。同日、同44のPreaching cross calvaryを3部品・740三角形のHighへ対応し、実際の両面彫り込みと石造支持を検証。墓地High登録を共通一覧へまとめ、既存納骨堂・棚の形状を維持。関連13件・型検査・実BVを記録し、次をMausoleum domeとした。同日、同44のMausoleum domeを共通アーチ・曲面壁・中空ドーム・扉・共通石材で5部品のHighへ対応。関連8件・型検査・既存6形状・実BVを検証し、コーニス上面のちらつきを解消。次をStupa chortenとした。同日、同44のStupa chortenを形態資料に基づくチベット風の6部品でHigh化。面取り石材に表面色指定を追加し、13輪相輪・開いた月輪・頂部支持を検証。関連12件・型検査・既存8形状・実BVを記録し、次をCremation pyre platformとした。同日、ユーザー指示で44の残りを保留し、45の3住居を共通の階・張り出し構造でHigh化。実開口・吹き抜け・二方向支持と共通階段・商店設備・屋根／煙突を実装し、関連23件・型検査・実BVを検証。46・47の既存Highを確認し、次を未対応の門楼の調査とした
- docs/plan/ce-freeform-building-placement.md - Terrainの3D地面にBVの建物を位置・方位つきで置き、建物ごとに平らな敷地を作って重なりを禁じ、水平な道と階段で立体的な都市を造る設計。既存の高さ場・pad・川の回廊・向き付きCityElementを調査し、台帳（ベクター）を正本にして高さ場を派生物にする方針、足跡のMove／Rotate操作と検証、ライブラリ選定（rbushのみ採用、three-mesh-bvh・constrainautor・martini等は理由付きで不採用または保留）、CPUチャンクとインスタンスによる低負荷描画、ボロノイ無しの最終形への段階F0〜F4を整理。同日F0として、正面は既定でローカル+Z・例外はコメントのあるモデルだけ、足跡は軸平行箱、方位からCityElement.rotationへの変換を一本化し、rbushと分離軸で敷地の重なりを、DDAで地面の当たりを実装。2,400 m・3段階LOD・低品質住宅2,000棟をApple M4で測り、定常フレームの95パーセンタイルは編集0.8 ms・全体2.6 ms、移動1回の検証は0.026 ms。GPU変位は不要、影の作り直しは64 msのため定常フレームから外し、mediumの既定は変えない。次をF1（既存の高さ場へ置く操作、ドームのテンプレート、Undoと保存）とした。同日F1として、既存の高さ場へ地域住宅とカタログを含むBVの建物を二重のワイヤーフレームで置き、Tab／Shiftの回転、方位の吸着、ホイール、重なりの拒否、Undo／Redo、JSONの保存と読み直しを2Dと3Dで確認した。ドームは1,200 mで半径450 m・高さ40 m、勾配0.35以下の面積割合は1、0.15以下は0.7119140625。セル標高の変換はcoarse 16 m・標本2 mでRMS 0.0165444176382557 m・最大0.15298514708834343 m。平坦な地面の敷地は斜面の長さ0として台帳が受け付ける。同日F2として、折れ線の道を既存のCityDocumentのwaysへ保存した。坂道は荷車10%と登城路8%の縦断、段付きは踊り場最小3 m・蹴上げ0.17 m・踏み面0.30 m・1列3 m以内を動的計画法で決め、踊り場と階段は保存して読み直しでも解き直さない。橋は斜角の上限を超えず、川の上の屈曲は拒み、自動では曲げない。入口は最寄りの道へ短い段付きの道でつなぐ。敷地は道と重ねない。関連27件と、高さ場へ変換した画面での描画・確定・取消・入口の接続・Undo・3D表示を確認した。次はF3（ボロノイ無しのFreeformCity）。同日F3として、台帳 `FreeformCity`（`format: "fmg-freeform-city"`、版1）を正本にし、編集中は空メッシュの `CityDocument.freeform` へ投影した。新規はドームで図枠を1,200 mまでとし、保存は台帳だけ、読み込みで投影し直す。変換は高さ場またはセル標高から地面を作り、道・調査済みの川・公園／畑／森を写し、既存の敷地・建物・道・川の回廊も残す。城壁・門・城・生成済みの街区・段丘・坂路は台帳に場所が無いので写さない。2Dはセルを描かず、3Dは川の水面と土地利用を足す。川と土地利用は折れ線で描き、川が敷地を横切るときは拒む。彫刻の筆は型だけで画面は作っていない。関連テストは `freeformCity.test.ts` 6件が成功し、その前に `commitPlacement.test.ts` 4件、`commitWay.test.ts` 5件、`cityEditorFile.test.ts` 3件が成功した。画面は micro 300 m で陰影・川・土地利用・建物・3D・台帳JSONの保存と読み戻しを確認した。次はF4（自動配置。別の設計）
- docs/plan/guild-halls-and-urban-trades.md - 生成時の正式ギルド会館の約9割が職人0人で、立地点数だけで首都に立ち、3年で解散して同じ場所に開き直されること、町の手工業の大半（保存食・ビール等）が業種も労働量の較正も無く1ロット1,000人月で数えられ、CEの職人街の多くが「業種なし」になることを観測から整理。会館の開設に実務者3人以上と時代の条件を課し、建設の石工・大工を実務者に数えるC1〜C3、較正の無いレシピ財の労働量（初期見積もり付き）・既存業種への追加・食品加工と醸造の2業種・CEへの業種の無い職人の内訳・職人街の位置の規則のD1〜D5、段階・観測の指標・未決事項を設計
- docs/plan/urban-craft-staffing.md - 町の職人の数を決める仕組みが無く、利益の順の生産ループの結果でしか職人が生まれないため、皮革・ガラス陶器・石工・計器の実務者がどの規模の町でも0人、生成直後はどの業種もほぼ0人であることを観測。最大の町でも靴は需要と皮があるのに順位で負け、工房の労働力は較正の無い保存食（1ロット1,000人）が使い切り、道具・石灰・陶器は原料が届かず、なめしは仕事として無いことを診断。イングランド人頭税1379〜81年の都市部の職業構成（Clark）、ヨークの市民登録（Swanson）、パリ1292・1297年の課税台帳（Sussman）、モンペリエ・トゥールーズの肉屋、ニュルンベルク1363年の親方、フランクフルト1387年から人口1,000人あたりの職人数を求め、業種の人数の表（暮らしに要る分と外へ売る分）、利益の順より先に地元の需要の職人を付ける段、較正の無い財の労働量、なめしの労働、地図生成時の職人と技術ストックとNPCの配置、段階S0〜S6・確かめ方・未決事項を設計。同日、決定事項（就業者の割合0.45をSimulation設定に、地元の分だけ、上限1.5倍、鍛冶は修理で残す、食品加工・醸造・パンを業種に）を記録し、S0としてClarkの表6・Swansonの表1:1と表3:3・Sussmanの表4と表16を直接読み、Dyerの大工・ボワローの『職業の書』を加えて確認範囲を整理。皮革43人・繊維40人・パン12人・醸造12人・食品加工10人・木工10人・冶金9.5人など業種の中の仕事ごとの人口1,000人あたりの人数と、工房2.5人から出す業種のある町の大きさの表を確定。214財・91レシピを監査し、皮革・冶金・木工・石工・本の足りない仕事、使い道の少ない素材（皮・ミョウバン・染料・錫・鉛・銅・蜂蜜など）、加える財の案と段階Rを追加。同日、S1として業種の表を中の仕事ごとの27行（史料・時代と技術の条件・ワインの地域の人数付き）にし、生産の上限を業種の合計で取るようにし、就業者の割合をワールドの設定`fmg-craft-employment-share`（既定0.45、Simulation設定の画面）にし、業種victualling・brewing・bakingをEconomy・ホスト・CEに加えた（財の割り当てはS2）。3業種の会館は職人がいなければ閾値に届かない点数にし、60か月の観測（手工業5〜13%増、職人0人の業種は変わらず、生成時の3業種の会館0）を§10.1に記録
- docs/plan/ce-freeform-building-placement.md

2026-11-01

- docs/plan/bv-composite-models.md - FriaryのUltra樹木・詳細井戸による負荷を調査し、複合施設の部品境界・独立品質・BV表示・CE計画と資源所有を設計。P0植栽Low、P1井戸Low・台帳、P2独立factory、P3住宅系9モデルの部品化・構成と貯蔵樽共通化、P4 Friary Highの開口付き外殻・交差屋根・回廊・鐘架まで完了。CEのModel quality設定に応じたLow／High採用・再生成も接続。実CEの対象がAbbeyと確認し、Abbeyの詳細外殻・回廊・石造交差塔もHigh化して設定へ接続。付属の木と井戸もCE品質へ追従させ、採用一覧に実依存元を記録。P5としてSalisburyのLow／Highを形状維持で12部品へ分割し、BV単体表示・台帳・材質結合に対応。全体Highで未詳細化の参事会室を部品Lowと明記し、検証・負荷比較を記録。その後、既存GothicDetailKit等を再利用して参事会室Highを実作製し、開口・窓・扶壁・屋根・回廊への通路と、Lowおよび他11部品の形状維持を検証。ギルドホールの共通基盤は変更・重複実装しない方針を確認。CologneのLow／Highも形状維持で12部品化し、部品factory・材質結合と計測署名をSalisburyと共通化。Highの62→7メッシュ、15関連テストと実BVの検証を記録。Notre-DameもLow／専用Highを形状維持で11部品化し、共通factoryで型と部品品質の上書きに対応。周歩廊は全体HighでもLowと明示し、BVの部品選択肢にも品質を併記。104→10メッシュ、関連15件と実BVの検証を記録。放射状礼拝堂の窓14枚の位置・向きを実際の壁面へ修正し、Cologneを含む窓の収まりと他10部品の不変性・関連7件・実BVを検証。周歩廊を実際のHighへ作り直し、開口・上層窓・環状屋根、既存側廊への接続、礼拝堂との床・屋根の重複除去を共通処理で実装。関連10件・実BVを検証し、未対応Medieval 36のHigh制作への復帰を明記。今後の接合は連続した母体へ付属物を埋め込み、小型部品への交換で隙間が残らない方式を基本とするユーザー指針を記録（Notre-Dameの修正指示ではない）。Medieval 36を4部品・7,148三角形・5メッシュでHigh化し、共通梯子と既存CEのLow互換IDを維持、関連8件と実BVを検証。次は共通会館基盤によるMedieval 37と明記
- docs/plan/ce-harbor-cranes-and-cargo-berths.md - 港湾クレーン制作前に中世・近世の固定岸壁施設・専用基礎・浮きクレーン・艀の史料を調査。CEの船とクレーンの独立配置、2Dと3Dの腕長不一致を確認し、荷役係留と待機、船の荷口、固定半径・高さ・水深・荷下ろし経路を結ぶ契約と実施順序を整理。同日、P1／P2の基本実装（平坦な海港の荷役岸壁予約・固定半径と喫水／索具／進入路検査・艀への代替・2D／3D寸法共有・保存）と実CEでの表示確認を追記。P3として中世クレーン2種のBV High・4部品・BVのCE寸法構成・CEの品質切替と資源解放を実装し、検証記録を追加。Coast + Portでの設置候補・基礎形状・旧方式の細街路と2D描画を修正し、7固定入力と実画面の検証を追記
- docs/plan/bv-composite-models.md
- docs/plan/ce-harbor-cranes-and-cargo-berths.md

2026-10-31

- docs/plan/fmg-seasonal-precipitation.md - FMGの年降水・日数比例の月別配分・既存季節風と利用者を監査し、気象庁8地点の平年値と現実の雨季・冬雨・二峰性を比較。年総量を保つ気候帯・風上水分供給・地形による季節配分、循環依存を避ける共有地理、データ契約・キャッシュ・表示・旧保存、CEの降水受け渡しと乾季候補、製塩への直接影響と農業・水系の後続、P0〜P4とX01の完了条件を設計。同日P0〜P4を実装し、正本Reader・表示・旧保存・CE・3樹種の乾季応答と全LOD、製塩回帰、初期係数の構造検証と関連19ファイル成功を§12に記録。観測への実地形フィットと農業水収支は後続
- docs/plan/livestock-meat-sales.md - 家畜の取り分が代金の無いまま市場に入り、獣脂と革だけになって肉が消え、農村に家畜の収入が無いため家畜の塩が買えない問題について、財`Meat`を加え、町の家計が買った肉の代金の80%を農村へ払う方針を設計。1300年頃のイングランドの家畜と小麦の値段、1頭の肉の量、固定入力の取り分と町の需要、家畜の値段の校正と切り離す理由、売れ残りの肉と`herdDiet`の重なり、秋の保存食と塩、計測（L0）・実装（L1）・重なり（L2）・保存（L3）・84か月の確認（L4）の段階を整理。同日、仮値の了承とL0の計測（取り分は町の需要の3〜8倍、代金は町の収入の約4分の1、`herdDiet`との重なりは2〜7%、町の少ない市場13は肉だけでは塩をまかなえない）を§4.1に追記。同日、L1（財`Meat`を1 wainの単位で追加、`slaughter.ts`での町の購入と農村への支払い、主食の代金の残りの10%の上限）の実装と24か月の結果（家畜の塩の不足は2年目41%減、主食の充足はほぼ不変）を§4.2に追記。同日、L2（年の肉の記録`market.meatSales`、`herdDiet`から町に売った肉を差し引く）と24か月の結果（農村の主食の必要は0.08%増）を§4.3に追記。同日、L4（84か月）で見つかった肉の値段が在庫0で上がる不具合の修正、家畜の塩の不足が前半に減り後半に戻る結果、町にお金の少ない市場で肉が売れないことと群れの増加・干し草の収入の減少という2つの理由を§4.4に追記
- docs/plan/market-founding-viability.md - 残る塩の不足が出た市場24・25・27が、シミュレーション中に昇格した500〜1,100人の村1つを中心に1万〜2.6万人の農村が付いた町の無い市場で、農村の千人あたりの財布がほかの市場の10分の1から40分の1しかない問題について、昇格した村は地図の生成と同じ間隔を守る時だけ市場を開くこと（M1）、農村の1人あたりの財布が全市場の中央値の20%（仮値）未満の月が12か月続いた市場を畳み、金庫・掛け・在庫・運送中の塩を消さずに隣の市場へ引き継ぐこと（M2）を設計。ブラクトンの市場の間隔の目安、市場の外で物々交換と現物の10分の1税で暮らす自給の地域（M3、別の設計書）、段階と84か月の確認を整理。同日、間隔の倍率・畳む割合・月数をワールドに保存するSimulation設定にし、M1（昇格の時の間隔の判定、世界の誕生にも適用）とM2（畳む判定と、金庫・掛け・在庫・農村の財布・運送の資産の引き継ぎ）を実装して、84か月の結果（新しい市場は10から1、家畜の塩の不足は7年間0、人の塩の不足は30〜72%減、M2は運送中の荷が毎月あるため一度も畳まない）を§4.1に追記。同日、畳む市場の運送中の荷について、新しい取り引きを止めて荷が着いてから畳む店じまい（既定）と、すぐに畳んで荷を取り込み先に付け替える引き継ぎをSimulation設定で選べるように実装し、使い終わった運送の予約を数えていた誤りを直して、84か月の結果（市場18が73か月目・71か月目に市場13へ取り込まれ、お金・掛け・貸しの合計は不変）を§4.2に追記
- docs/plan/salt-untaxed-value.md - 塩の値0.45（穀物の3.5倍/kg）が近世フランスの重い塩税の地方の値段に当たり、税の無い値段とモデル自身の作る費用（約0.5倍）の約7倍で、製塩所に払う額の約86%が国の利益として家計の収入の約20%を見えない税として取り、農村の大きい市場の町を貧しくしていた問題について、値を0.08（0.62倍）にし、重い塩税は`saltPolicy.taxRate`に任せる方針を設計。卸値・小売りの式を変えない理由、古い保存の移行、国の財政などの影響、実装（V1）と84か月の確認（V2）の段階を整理。同日、V1（値0.08、0.45からの移行）の実装と、V2（84か月）の結果（値段は仕入れ値の1.1〜1.3倍、掛けは返済、家畜の塩の不足は6割余り減で残りは製塩所の能力、国の給与は年24万から4〜5万に減、農村の大きい貧しい市場は良くならない）を§4.1・§4.2に追記。同日、煮詰めの人手を中世の平釜に合わせたこと（salt-supply-calibration.md §3.15）に伴い、値を0.04（穀物の0.31倍/kg）にし、0.45と0.08からの移行と84か月の結果（値段は仕入れ値の1.07〜1.23倍、家畜の塩の不足は6割以上減、国の金庫は不変）を§4.3に追記
- docs/plan/fmg-seasonal-precipitation.md
- docs/plan/livestock-meat-sales.md
- docs/plan/market-founding-viability.md
- docs/plan/salt-untaxed-value.md

2026-10-30

- docs/analytics/bv-apple-tree-lod-20261030.json - BVリンゴ4品質の三角形・属性配列サイズ・寸法・材質数、Metal GPUの品質巡回と資源解放、実BVの採用表示の計測値
- docs/analytics/bv-apple-tree-lod-20261030.md - F01リンゴの実BV4品質・単木3視点・果実と葉の近景・オリーブとシナノキの同尺度比較、上面投影の面向き修正、関連105件と既存型エラー、再現手順を記録
- docs/analytics/bv-cacao-tree-lod-20261030.json - BVカカオ4品質の描画量・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV採用表示を計測
- docs/analytics/bv-cacao-tree-lod-20261030.md - F07カカオの短い幹と5本の横枝・大きな全縁葉・幹や太枝に付く縦筋の果実、実BV4品質・単木3視点・近景・レモンとイチジク比較、関連147件と既存型エラー、再現手順を記録
- docs/analytics/bv-chestnut-tree-lod-20261030.json - BVヨーロッパグリ4品質の描画量・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV採用表示を計測
- docs/analytics/bv-chestnut-tree-lod-20261030.md - F06ヨーロッパグリの広い冠・長い鋸歯の単葉・細い刺のいが、実BV4品質・単木3視点・近景・ナラとリンゴとの同尺度比較、関連140件と調整後7件、既存型エラーと再現手順を記録
- docs/analytics/bv-coffee-tree-lod-20261030.json - BVアラビカコーヒー4品質の描画量・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV採用表示を計測
- docs/analytics/bv-coffee-tree-lod-20261030.md - F08アラビカの対生葉・横枝と節の赤い果実群、実BV4品質・単木3視点・近景・カカオとレモン比較、関連156件と修正後9件・既存型エラー、再現手順を記録
- docs/analytics/bv-date-palm-orchard-reuse-20261030.json - E02既存ナツメヤシ4品質の寸法・描画量・果実マーカーと位置一致・作者と派生元、実BV採用表示・Metal資源解放、mediumのNodeとChromiumの差を計測
- docs/analytics/bv-date-palm-orchard-reuse-20261030.md - E02ナツメヤシの条件付き景観再利用、園地樹形・果実近景・雌雄と樹齢の残課題、外接幅とlow上面投影の修正、実BV4品質・比較・関連12件・既存型エラーと再現手順を記録
- docs/analytics/bv-fig-tree-lod-20261030.json - BVイチジク4品質の三角形・属性配列サイズ・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV4品質の採用表示を計測
- docs/analytics/bv-fig-tree-lod-20261030.md - F04イチジクの低い太枝・3裂と5裂の葉・葉腋付近の実、実BV4品質・単木3視点・近景・リンゴとインドボダイジュとの同尺度比較、関連126件と既存型エラー、再現手順を記録
- docs/analytics/bv-fruit-tree-catalog-20261030.json - P6の新規8樹種32品質と既存2樹種8品質の採用版・作者・派生元・寸法・LOD・保存計測値とSHA-256を現行登録と照合した最終台帳
- docs/analytics/bv-fruit-tree-catalog-20261030.md - P6の最終採用版・寸法と描画量、既存2種の条件付き再利用、単木検証の範囲、V01ブドウの後続要件とCE果樹園接続への引継ぎを総括
- docs/analytics/bv-lemon-tree-lod-20261030.json - BVレモン4品質の三角形・属性配列サイズ・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV4品質の採用表示を計測
- docs/analytics/bv-lemon-tree-lod-20261030.md - F05レモンの小型常緑樹・光沢のある楕円葉・黄色い楕円果と先端の突起、実BV4品質・単木3視点・近景・イチジクとオリーブとの同尺度比較、関連133件と既存型エラー、再現手順を記録
- docs/analytics/bv-olive-orchard-reuse-20261030.json - E01既存オリーブ4品質の寸法・描画量・作者と派生元・果実マーカー数と位置一致、実BV採用表示とMetal GPU資源解放を計測
- docs/analytics/bv-olive-orchard-reuse-20261030.md - E01オリーブの景観用老木としての条件付き再利用、園地樹形・果実近景・描画予算の未対応範囲、BV外接幅の修正、実BV4品質・3視点・近景・比較、関連11件と再現手順を記録
- docs/analytics/bv-pear-tree-lod-20261030.json - BVセイヨウナシ4品質の三角形・属性配列サイズ・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV4品質の採用表示を計測
- docs/analytics/bv-pear-tree-lod-20261030.md - F02セイヨウナシの縦長の栽培樹形・洋ナシ形の果実、実BV4品質・単木3視点・近景・リンゴとオリーブとの同尺度比較、関連112件と既存型エラー、再現手順を記録
- docs/analytics/bv-plum-tree-lod-20261030.json - BVセイヨウスモモ4品質の三角形・属性配列サイズ・寸法・材質数、Metal GPUの品質巡回と資源解放、実BV4品質の採用表示を計測
- docs/analytics/bv-plum-tree-lod-20261030.md - F03セイヨウスモモの上向きの分岐・鋸歯葉・紫の卵形果実、実BV4品質・単木3視点・近景・リンゴとセイヨウナシとの同尺度比較、関連119件と既存型エラー、再現手順を記録
- docs/analytics/tree-phenology-t0-20261030.md - T0の32樹種×温帯・地中海・熱帯の12か月の姿の表と、落葉を年較差の位置で判定する変更、経済の作物暦の収穫月が全月生育可能な気候で5〜6月に偏る所見と描画側の補い方、再現手順を記録
- docs/analytics/tree-seasonal-t1-apple-beech-20261030.md - T1のリンゴ5姿・ブナ3姿×4品質の三角形数・mesh数・外接寸法、変更前と一致する既定の姿のハッシュ、冬枝・開花・紅葉の目視所見と不採用にした方式、実行したテストを記録
- docs/analytics/tree-seasonal-t2-recolour-20261030.md - T2の配色・部品の除去による16樹種の季節の姿の方式、樹種×姿×品質の三角形数、全樹種の目視所見とOpus版mediumの修正、品質間の明るさの測定（差は夏の葉から存在）、実行したテストを記録
- docs/analytics/tree-seasonal-t3-bare-20261030.md - T3の12樹種の冬枝の描き方と樹種ごとの特徴、冬と既定の姿の三角形数・幅・高さ、全138版の既定の姿のハッシュ一致、目視所見とシダレヤナギの修正、実行したテストを記録
- docs/analytics/tree-seasonal-t4-bloom-20261030.md - T4の6樹種の花の形と置き場所、遠景の混色、樹種×品質の三角形数、果実の位置だけでは花が少ない・細い花が見えない等の試行と修正、実行したテストを記録
- docs/analytics/tree-seasonal-t5-fruit-layer-20261030.md - T5の共通の結実層の構成、オリーブ・ナツメヤシの新しいeditionとヨーロッパグリの割れたいが、既存7果樹の果柄の移動、版×姿×品質の三角形数、割れたいがの面の向き等の試行と修正、全138版の既定の姿の一致確認、実行したテストを記録
- docs/analytics/tree-seasonal-t6-orchard-forms-20261030.md - T6の果樹園の栽培形4キー（開心形のオリーブ、ナツメヤシの結実雌木・雄木・若木）の樹形と根拠、姿×品質の三角形数と外接寸法、雄木の開花の判定、古いマーカーが残った等の試行と修正、全146版の既定の姿の一致確認、実行したテストを記録
- docs/analytics/tree-seasonal-t7-ce-month-20261030.md - T7の記述子の月・月別気温・多年生作物の収穫重み、CEの表示の月とキャッシュキー・prototypeの数え方・集合林冠の配色、実際のFMGの町での月の切り替え（三角形数・geometry数の巡回）と所見、実行したテストを記録
- docs/plan/bv-tree-seasonal-appearance.md - BV全32樹種の1年を通じた姿を落葉・開花・葉・未熟果・結実・収穫後・紅葉の7種に整理し、樹種ごとの必要な姿（全81、既存32・新規49）と配色・表示だけで作れるものと冬枝・花・結実層の制作が要るものを区別。骨格の乱数を姿に依存させず層と配色を切り替える生成器の契約、既定の姿の出力不変、月別気温と多年生作物の収穫重みから姿を決める判定、果実を後から加える共通の結実層（オリーブO02・ナツメヤシD02）、栽培形 olive_orchard／date_palm_orchard、CEの記述子・表示の月・キャッシュキーと予算、T0〜T7の段階と後続課題X01〜X05を設計。同日T0として32樹種のプロファイルと判定関数（treePhenology.ts）・3地点の12か月表を実装し、落葉の年較差による判定、季節のある気候で収穫時期を気温の目印から決める方式とX06を追記。同日T1としてリンゴとブナに姿の引数・冬枝・花・秋の配色を実装し、BVの姿の選択、既定の姿の不変テスト、冬枝を不透明の枝とする決定と開花の遠景の方式を§13に追記。同日T2として配色と部品の除去による16樹種の季節の姿（seasonalLooks.ts）と描ける姿の一覧によるBV表示を§14に、夏の房の明るさの課題をX07に追記。同日T3として冬枝を残る12樹種へ展開し、全14落葉樹のbare、Opus版の冬の扱い、全138版の既定の姿の一致確認を§15に追記。同日T4としてセイヨウナシ・セイヨウスモモ・ヨーロッパグリ・アラビカコーヒー・ナナカマド・ナツメヤシの花の層、葉より先に咲く樹種の冬の骨格の利用、細い花を樹冠の色で表す方式、リンゴの遠景の混色の調整を§16に追記。同日T5として共通の結実層（fruitLayer.ts）、オリーブ・ナツメヤシの結実層のedition（drupes・bunches）とCE採用の切り替え、ヨーロッパグリの割れたいが、既存果樹の果柄を果実へ移す方式を§17に追記。同日T6として果樹園の栽培形 olive_orchard・date_palm_orchard と、D03の雄木・若木を別の樹種キーとする決定、雄木の開花を作物の時期に合わせる判定を§18に追記。同日T7として記述子の date・月別気温・perennialHarvest、CEの表示の月、姿を含むキャッシュキー、集合林冠の季節の配色を§19に追記し、T0〜T7を完了
- docs/plan/calibration-peace-mode.md - 地図の生成で作られた敵対の関係だけで経済側が戦時とみなし、固定入力の20か国が戦時体制に入っていた問題について、`conflictAutonomy`に戦争が起こらず戦時経済にも入らない校正用の`peace`を加える仕様を設計。戦争の開始・進行・戦時の判定・戦時体制の扱い、外交関係を書き換えないこと、計測スクリプトの環境変数による上書き、単体テストと固定入力での確認を記載
- docs/plan/fmg-biome-unregistered-bv-tree-tasks.md - U03のヨーロッパシデ（Carpinus betulus）4品質・BV登録・中欧大森林への混交を追加。既存ブナ・ナラの候補と用途別植栽・寒冷fallbackを維持し、関連91件、Metalの森林9条件、実BV、同尺度比較、3種の有限予算・資源解放を確認。23樹種92品質枠と次の中欧のマツ類、型チェックの既存fogControlsエラーを記録。同日U04のヨーロッパアカマツ（Pinus sylvestris）4品質・BV登録・中欧大森林混交と2D／3Dの針葉樹分類を追加。関連92件、実BV、森林9条件、既存針葉樹との同尺度比較、4樹種の有限予算・資源解放を確認し、24樹種96品質枠、初期U01〜U04完了と次のR01地域別樹種調査を記録
- docs/plan/fmg-crop-climate-bv-fruit-tree-tasks.md - Crop climate guideの多年生12作物とBVを照合し、未登録の食用果樹6種とカカオ・コーヒーの計8樹種32品質枠、既存オリーブ・ナツメヤシの再利用、植物資料・制作基準・登録と作者・検証・段階別完了条件を計画。ブドウと天然ゴムの対象境界とCE果樹園配置の後続課題を整理。同日P0・P1／F01リンゴの4品質・BV登録・作者と派生元・実BVとMetal表示を実装・確認し、関連105件、25樹種100品質枠、既存fogControls型エラーと次のセイヨウナシを記録。同日F02セイヨウナシの4品質・BV登録・作者と派生元を追加し、実BV・Metalの単木3視点・近景・リンゴ比較、関連112件と資源解放を確認。26樹種104品質枠、F02完了と次のF03セイヨウスモモを記録。同日F03セイヨウスモモの4品質・BV登録・作者と派生元を追加し、実BV・Metalの3視点と近景・リンゴとセイヨウナシ比較、関連119件と資源解放を確認。27樹種108品質枠、F03とP2完了、次のF04イチジクを記録。同日F04イチジクの低い太枝・裂葉・葉腋付近の実を持つ4品質とBV登録を追加し、実BV・Metalの3視点・近景・リンゴとインドボダイジュ比較、関連126件と資源解放を確認。28樹種112品質枠、F04完了と次のF05レモンを記録。同日F05レモンの小型常緑樹・楕円葉・黄色い楕円果を持つ4品質とBV登録を追加し、実BV・Metalの3視点・近景・イチジクとオリーブ比較、関連133件と資源解放を確認。29樹種116品質枠、F05完了と次のE01オリーブ評価を記録。同日E01の既存オリーブ4品質を単木の景観用老木として条件付き再利用可と評価し、園地樹形・果実本体・園地予算をO01〜O03に分離。BVの外接幅9→10.1 m、説明と回帰検証を修正し、関連11件・実BV・Metalの資源解放、E01とP3完了、次のF06ヨーロッパグリを記録。同日F06ヨーロッパグリの4品質・BV登録・作者と派生元を追加し、実BV・Metalの単木3視点・いがと葉の近景・ナラとリンゴ比較、関連140件と調整後7件・資源解放を確認。30樹種120品質枠と主対象6種24品質枠の追加完了、次のE02ナツメヤシ再利用評価を記録。同日E02ナツメヤシの既存4品質を評価し、条件付き景観再利用とD01〜D03、外接幅とlow上面投影の修正、実BV・Metal資源解放・関連12件、mediumの実行環境差と既存型エラーを記録。E02とP4を完了し、次のF07カカオへ引き継ぎ。同日F07カカオの4品質・BV登録・作者と派生元を追加し、実BV・Metalの単木3視点・幹生果の近景・レモンとイチジク比較、関連147件と資源解放を確認。31樹種124品質枠と新規7種28品質枠の完了、次のF08アラビカコーヒーを記録。同日F08アラビカコーヒーの4品質・対生葉と節の果実群・BV登録を追加し、関連156件の成立と修正後9件、実BV・Metal資源解放を確認。新規8樹種32品質枠とBV全体32樹種128品質枠を確定。P6の採用版・寸法・保存計測の照合台帳とV01後続要件を記録し、P0〜P6完了と次のCE果樹園接続計画へ引継ぎ。同日§18に季節の姿と結実層の設計（bv-tree-seasonal-appearance.md）への参照を追加。同日O01・O02・D01・D02を完了とし、D03に姿の登録済みと配置の残りを追記
- docs/plan/fodder-purchase-demand-cap.md - 市場が農村の余った草を需要に関係なく金庫のお金で全部買い上げ、草の余る市場の農村と町にだけお金が入っていた問題について、この1年に餌として売れた量と在庫から買い上げの上限を決める方針を設計。記録が無い市場の始め方、実装（F1）と84か月の確認（F2）の段階を整理
- docs/plan/livestock-salt-cash-share.md - 家畜の塩が農村の財布の全額まで買え、現金が入った年に町で使うお金を先に取っていた問題について、1か月の支払いを財布の5%（仮値）までにする方針を設計。背景の計測、1頭あたりの塩の量の見直しを後続とすること、実装（S1）と84か月の確認（S2）の段階を整理
- docs/plan/salt-price-pressure.md - 塩の値段がほとんどの市場で基準の約3倍に張り付き、農村の人の塩の支払いを大きくしている問題について、`priceSalt`の在庫の圧力の式を整理。品不足か在庫の目標の決め方による見かけかを確かめる計測（P0）、在庫目標に合わせる案・原価に基づく上限の案・変えない案、実装（P1）と84か月の確認（P2）の段階を整理
- docs/plan/salt-supply-calibration.md - 塩の生産が人の需要の6割余り（1人年2.25 kg）しか無く、値段が張り付いて農村の財布を塩が先に取っている問題について、人・牛・羊の塩の量と近世フランスの強制購入の量を史料と照らし、品不足の主な原因が生産の側にあるとみた。製塩所ごとの生産の制限の計測（Q0）、直し方の実装（Q1）と84か月の確認（Q2）の段階を整理
- docs/plan/saltworks-fuel-procurement.md - 泥炭地の市場8で木材が1度も入らず、State 10の煮詰め式の製塩所22か所の生産がずっと0で、市場8・16の塩が基準の約3倍になっていた問題について、泥炭・自分の市場の木材・隣の市場の木材・他の製塩所の塩の4つの手段を、外へ出るお金に市場の苦しさに応じた割増しを掛けた実効の費用で製塩所ごとに選ぶ方針を設計。財`Peat`の新設と暖房での利用、計測（F0）・塩の購入（F1）・泥炭（F2）・木材の運び込み（F3）・84か月の確認（F4）の段階を整理
- docs/plan/start-provisioning.md - 地図の生成の直後の冬に、住居（町385か所すべて0）・塩・衣服の在庫が無く、町のお金が平等すぎる等、人々が持っていないとおかしいものを固定入力で調べた結果を整理。世界の誕生の時に一度だけ、住居を1（スラムの町は0.85）、塩を需要の3か月分、衣服と毛布を買い替えの3か月分置く方針と、他の財・貧富の差・食糧の帳簿の確認を後続として設計
- docs/plan/bv-tree-seasonal-appearance.md
- docs/plan/calibration-peace-mode.md
- docs/plan/fmg-biome-unregistered-bv-tree-tasks.md
- docs/plan/fmg-crop-climate-bv-fruit-tree-tasks.md
- docs/plan/fodder-purchase-demand-cap.md
- docs/plan/livestock-salt-cash-share.md
- docs/plan/salt-supply-calibration.md
- docs/plan/saltworks-fuel-procurement.md
- docs/plan/settlement-village-unregistered-bv-objects.md 開拓村のCE 3D表示に必要なBV未登録オブジェクト
- docs/plan/start-provisioning.md

2026-10-29

- docs/plan/bv-model-authorship-ce-adoption.md - BVのモデルを複数のAIが品質の段階ごとに作る状況に対し、作者の登録表（AuthorId）、系統・段階・作者で一意な版id、土台にした版（basedOn）と作業履歴（credits）、CE側の採用表と採用表経由の生成・キャッシュキーを設計。現状の作者表記の揺れ（6種）とimport文にしか残っていない採用（ガレオン船・市壁・バシリカ神殿・樹木）を整理し、BVの「CE採用」表示、CEの作者一覧、文書形式を変えない方針、検査、作者の名寄せなど4つの未決事項、A0〜A4の段階を記載。同日、作者の統一・lowと作者なしのCodex化・Claude 5.5 MediumのOpus化を決定し、A0（Author型と表記の統一）、樹木のA1（版の表、Codexの旧mediumの復元）・A2（CEの採用表と版idのキャッシュキー）・BVの採用表示を実装して、確認結果を§10.1に追記。同日A3として船・市壁・バシリカ神殿を版の一覧と採用表に移し、CEの生成とキャッシュキーを採用表経由にして、BVの採用表示と確認結果を§10.2に追記。同日A4としてCEに「3Dモデルの作者」欄を追加し、描画中の版の集め方と確認結果を§10.3に追記。同日、CEが描く残りのBVモデル（中世21ファイル・住宅・設置物・井戸・置場・樽と木箱・墓地・修道院・城塞の建物・橋）を版の一覧と採用表経由に移し、§10.4に追記。同日、ライムのOpus版high（独自の枝構造）とその軽量版（房ごとの楕円体）、同じ作者の複数版を区別するeditionとBVの選択欄を追加し、§10.5に追記。同日、トウヒのOpus版highを追加し、輪生枝・外側だけの針葉・垂れる櫛状の小枝による樹形に作り直して、§10.6に追記
- docs/plan/ce-forest-biome-tree-lod-tasks.md - CE森林LOD向けに標準29バイオームの対応台帳とBV全20樹種×4品質の作製台帳を追加。既存2樹種の8品質枠と残る18樹種の評価・縮約作製72枠を区別し、無立木・人工植栽・温度分岐・混交林、作者とCE採用、形状・接地・LOD切替・資源解放、F0〜F5の実施順序と性能確認、次に着手するトウヒ・シラカバを整理。同日F0の20樹種計測・固定比較条件・制作基準と、F1-2のトウヒ／シラカバ4品質化を実施し、実BV・Metal GPUの森林レイヤー9条件、関連64件の検証、比較画像と次の作業を追記。同日F1-3のベイスギ・モミ4品質化、highの枝葉に沿うmedium、既存Opus ultraと新作Codexの作者分離、単木・林・実BV・森林18条件の比較と関連79件の検証を追記。同日F2-1のナツメヤシ・アンブレラソーン4品質化、傾いた羽状葉の房の当てはめ、森林内の樹形比維持、実BV・森林18条件と関連86件の検証、8樹種32品質枠の進捗と次のサクサウール・ギョリュウ・オリーブを追記。同日F2-2のサクサウール・ギョリュウ・オリーブ4品質化、緑枝・花・葉群の当てはめとcoverage調整、実BV・森林27条件と関連74件の検証、11樹種44品質枠の進捗と次のカポック・オオバヒルギを追記。同日F3-1のカポック・オオバヒルギ4品質化、板根・支柱根・気根の保持、葉群を分けるmediumの当てはめ、実BV・森林18条件と関連84件の検証、13樹種52品質枠の進捗と次のハンノキ・ナナカマド・カナリアマツを追記。同日F3-2のハンノキ・ナナカマド・カナリアマツ4品質化、複数幹・露出根・実・幹の針葉束の保持、実BV・森林27条件と関連96件の検証、16樹種64品質枠の進捗と次の用途別4樹種を追記。同日F4-1の用途別4樹種4品質化、pixel LODと既存用途の維持、実BV・公園36条件と関連123件の検証、全20樹種80品質枠の実装完了、ヤナギhighの目安超過と最終受入の残作業を追記。同日F4-2／F4-3の30文化の用途別選択、29バイオームの明示方針、無立木4種の生成・2D・3Dへの伝播、カスタム入力の優先順位とBV表示の一致、関連244件とMetal公開描画6条件の確認、次の混交林予算判定を追記。同日F5-1の候補・チャンク単位の混交林予算判定、有限の詳細予算と非採用時の簡略木の復元、集合林冠の対象分離、関連34件とMetal混交6状態の確認、次の品質・簡略化・影の組合せ確認を追記。同日F5-2の品質3段階・郊外簡略化・影・3視点・予算構成によるMetal GPU 108条件、予算内と品質優先例外の区別、関連41件とgeometry／texture解放の確認、次の都市全体性能測定を追記。同日F5-3／F5-4の固定3都市・実CE描画48条件、採用モデル検索のフレーム内共有による中都市操作p95 37.1／38.7→26.4／27.6 ms、全条件33 ms以内、2,304フレームの描画数量一致と関連34件、次の保存・切替・Undo/Redo確認を追記。同日F5-5の実CEでのバイオーム・保存・読込・履歴12状態、保存JSONの完全復元と表示品質・作者情報の分離、関連45件の確認、次の既存2樹種基準画像と残る最終受入条件を追記。同日F1-1のシナノキ・イチイ採用8モデルの再計測、共通尺度・CE prototypeでの基準9画像、実BVの採用と旧medium比較版、関連20件と資源解放、密度・外接幅の差と次の温帯／寒帯バイオーム確認を追記。同日ユーザー指定により確認画像の永続保存・Git収録を完了条件から外し、一時的な目視確認と所見・計測値・再現手順の記録へ変更。関連作業記録の画像リンクと画像ハッシュ一覧への依存を解消。同日F1-4の温帯／寒帯6バイオーム・温度境界・3視点の54条件、配置不変・斜面接地・樹冠余白・採用IDと関連74件、一時画像の削除を確認し、次の乾燥地／草原の適用確認を追記。同日F2-3の乾燥地等9バイオーム・疎密・3視点の54条件、森林化の明示範囲と保護セル・用途別植栽、関連155件と一時画像の削除を確認し、次の熱帯／水辺／高地／火山の接地確認を追記。同日F3-3の熱帯／水辺／高地／火山10バイオーム・冠水林温度境界・平地／斜面の72条件、地下の根を持ち上げる地表基準の修正、水域排他・関連49件・一時画像の削除を確認し、次の最終受入と残課題整理を追記。同日F5-6の80採用モデル再計測、29バイオーム台帳照合と17樹種の条件付き受入、公園24条件の実GPU計測、関連46件、T01・T02の切替外観とT04のOpus採用不一致、公園予算・植生回復等の別課題を整理し、次の外観調整を追記。同日ユーザーの訂正によるシラカバCodex採用確認と、シナノキ・イチイのlow樹冠配置・medium被覆の校正、144比較・260本の林・実BV・関連64件を確認し、20樹種の条件付き受入完了と次の公園全域予算を追記
- docs/plan/fmg-biome-unregistered-bv-tree-tasks.md - FMGのバイオーム設計とBV登録20樹種を照合し、未登録のブナ類・ナラ類・シデ類・中欧のマツ類4群を追加タスク化。処理済み20樹種を除外し、樹種選定が必要な6調査項目、標準29バイオームの確認範囲、4品質・BV登録・作者とCE採用・描画確認の完了条件、次に着手するブナ類を整理。同日U01のヨーロッパブナ（Fagus sylvatica）4品質・BV登録・明示2バイオームのCE森林混交を実装。関連134件とMetal GPUの森林9条件・実BVを確認し、21樹種84品質枠、型チェックの既存fogControlsエラー、次のナラ類を記録。同日U02のヨーロッパナラ（Quercus robur）4品質・BV登録とブナを維持する森林混交を追加。関連90件、Metalの森林9条件、実BV、ブナとの同尺度比較と有限予算・資源解放を確認し、22樹種88品質枠と次のシデ類を記録
- docs/plan/livestock-world-birth-herds.md - 「動物は無から作らない」を、進行中にその種のいない土地に現れる・繁殖できない頭数から増えることと定義し直し、世界誕生時点の群れを対象外とした。今のコードの違反（進行中の新規の群れ、初回の取り出し時の群れ、端数の群れの繁殖）の洗い出し、牛を含む家畜を世界誕生時点に整った土地利用の収容力の1.0倍で置く方針、既存のセーブの補正の置き換え、計測（B0）・初期化（B1）・違反の修正（B2）・144か月の確認（B3）の段階を整理
- docs/plan/tree-medium-canopy-lobes.md - ライム・イチイのmediumを、Codexの球24個の版からhighの枝構造に合わせた楕円体の房へ作り直した記録。目的（形の一致・角ばった陰影の解消・三角形の削減）、楕円体の当てはめ方、樹冠全体の形に沿った法線、頂点AO、色むら、埋もれた面の削除、各パラメーター、CEと同条件の描画比較による調整手順、三角形数（2,446→1,888／1,827）、旧版の扱いを整理。同日ベイスギ・モミへ適用し、平たい枝葉の固定水平長軸に沿う楕円体近似と、同条件比較・品質別作者の扱いを§8へ追記。同日F2-1のナツメヤシ・アンブレラソーンへの適用、羽状葉の傾きに沿う任意Quaternion、coverage調整、単木・林の比較と作製記録への参照を§9に追記。同日F2-2のサクサウール・ギョリュウ・オリーブへの適用、疎らな緑枝・葉と花の別近似、林の比較によるcoverage調整と作製記録への参照を§10に追記。同日F3-1のカポック・オオバヒルギへの適用、掌状複葉の層とロゼットの分割近似、coverage調整と根の保持、作製記録への参照を§11に追記。同日F3-2のハンノキ・ナナカマド・カナリアマツへの適用、葉群・実・針葉束の当てはめ、林でのcoverage調整とlowの形の保持、作製記録への参照を§12に追記。同日F4-1の用途別4樹種への適用、高さ帯・扇・広い葉群・垂れ枝の当てはめ、イトスギlowとヤナギmediumの調整、公園比較と作製記録への参照を§13に追記。同日確認用画像を一時出力とし、永続保存・Git収録は不要であることを明記。同日§14にシナノキ・イチイの最終校正、highの4扇に基づくイチイの当てはめ・coverageとlowの樹冠配置、作者履歴の保持、固定比較・実BV・所見の記録を追記
- docs/plan/unsold-harvest-household-store.md - 市場が買わなかった収穫が消えていた問題について、出したセルの農家の蓄えに上限（目標＋1年分）まで戻し、目標を超えた余りは年15%（仮値）ずつ減らす方針を設計。読み込み後の数年の都市の主食の落ち込みの原因、実装（H1）と84か月の確認（H2）の段階を整理
- docs/plan/tree-medium-canopy-lobes.md - ライム・イチイのmediumを、Codexの球24個の版からhighの枝構造に合わせた楕円体の房へ作り直した記録。目的（形の一致・角ばった陰影の解消・三角形の削減）、楕円体の当てはめ方、樹冠全体の形に沿った法線、頂点AO、色むら、埋もれた面の削除、各パラメーター、CEと同条件の描画比較による調整手順、三角形数（2,446→1,888／1,827）、旧版の扱いを整理。同日ベイスギ・モミへ適用し、平たい枝葉の固定水平長軸に沿う楕円体近似と、同条件比較・品質別作者の扱いを§8へ追記。同日F2-1のナツメヤシ・アンブレラソーンへの適用、羽状葉の傾きに沿う任意Quaternion、coverage調整、単木・林の比較と作製記録への参照を§9に追記。同日F2-2のサクサウール・ギョリュウ・オリーブへの適用、疎らな緑枝・葉と花の別近似、林の比較によるcoverage調整と作製記録への参照を§10に追記。同日F3-1のカポック・オオバヒルギへの適用、掌状複葉の層とロゼットの分割近似、coverage調整と根の保持、作製記録への参照を§11に追記。同日F3-2のハンノキ・ナナカマド・カナリアマツへの適用、葉群・実・針葉束の当てはめ、林でのcoverage調整とlowの形の保持、作製記録への参照を§12に追記。同日F4-1の用途別4樹種への適用、高さ帯・扇・広い葉群・垂れ枝の当てはめ、イトスギlowとヤナギmediumの調整、公園比較と作製記録への参照を§13に追記
- docs/plan/wet-region-pastoral-economy.md - 多雨地（穀物の雨の適性が低いセル）の主食の一部を乳・肉で賄い、群れの目標と牧夫を増やす方針と、主食だけのセルで労働で賄える面積まで耕地を広げる上乗せをやめる方針を設計。史料の目安、計測（M0）・上乗せの修正（M1）・牧畜の割合（M2）・確認（M3）の段階を整理
- docs/plan/wild-animal-capture-domestication.md - 群れが目標を下回るセルで、同じセルの野生の動物のうち家畜の祖先にあたる種（イノシシ→豚、野生馬・半野生馬→馬）を秋に捕まえて群れに加える仕組みを設計。牛・羊を対象外とする史実の根拠、野生の群れの種の割合、不足・野生・人手による上限、狩猟・捕獲の権利が領主に属す土地を除く方針表、狩猟の取り分への影響、計測（C0）・権利（C1）・実装（C2）・144か月の確認（C3）の段階を整理

2026-10-28

- docs/plan/ce-forest-surroundings.md - CEの全耕作地・郊外の森林化を設計。共通の森林領域と農地の排他、固定要素・道路・水域・防御用地の保護、2Dの面＋林縁、3Dの樹木・簡略樹冠とチャンク・LOD・総量予算、非同期農地の復活防止、保存・共有・履歴、段階別実装と固定入力による計測を整理。同日F0の固定3都市を計測し、林縁方式のSVG要素79〜85%減、詳細樹木の全域利用回避、128 m近景・256 m遠景、初版の数量制限と実GPU計測の引継ぎを記録。同日F1の森林用地・共有輪郭・農地排他・キャッシュ無効化、文書v6／共有v4、生成・履歴への継承を実装し、関連131件と固定小都市の確認結果を追記。同日F2の2D面・林縁・内部模様・全域樹木・品質別上限・幾何再利用・静的SVGを実装し、関連75件と比較画像・計測を追記。同日F3の3D林床・樹冠・軽量立木・LOD・チャンク・予算・影と資源の制御を実装し、関連25件と固定2都市の確認を追記。同日F4の景観適用・取消、密度と表示設定のUI／保存、操作フレームによる自動品質・計測表示を実装し、関連30件と実ブラウザーでの確認、F5への校正引継ぎを追記。同日F5のMetal GPUによる固定3都市の比較、遠景樹冠・カメラ更新・軽量計測APIの調整、影あり／高品質住宅の切分け、関連8件と条件付きの33 ms目標達成、予算維持と追加校正の条件を追記。続く高品質住宅の最適化で近景LOD・再利用・仕様によるprototype共有を実装し、中都市の森林適用約48→2.3秒、操作p95最大26.3 ms、関連39件の検証と残作業を追記。同日BV treesを高品質の近景へ接続し、画面内の優先・簡略木の置換と復元・予算内の詳細化・滑らかな陰影、関連36件と4植生の比較を追記。同日都市部と郊外の農地・森林の簡略化を独立した自動／無効の表示設定に分離し、関連61件とMetal GPUでの独立切替・比較画像を追記
- docs/plan/livestock-herd-restocking-purchase.md - 土地利用が整う前の小さい草地で群れが置かれ、収容力を大きく下回るセルが自然増だけで追いかけている問題（E1-5 §7.72）について、不足のセルの農家が春の家畜市で地元の市場から家畜を買い入れる仕組みを設計。売るセルは買わない条件、不足の一部ずつの年ごとの上限、在庫・農村の財布による制限と比例配分、ロットの年齢層の引き継ぎ、支払いと財の流れの記録、肉・羊毛の供給と価格への影響、計測（P1）・実装（P2）・144か月の確認（P3）の段階を整理
- docs/plan/livestock-lot-ledger-performance.md - 長期実行が月数のほぼ2乗で遅くなる原因の家畜のロット台帳について、取引ごとの全ロット走査と、市場のロット・出荷・出口の集計が消えずに増える点を計測値で整理。結果を変えない索引（L1）、48か月の再計測（L2）、古いロットの統合と出所記録の削除（L3）の段階と、world.notesを除くgoldenのセクション比較による確認方法を設計
- docs/plan/rust-simulation-core.md - 分離済みのシミュレーション・コアと地図生成を、1つのRustクレートからWASM（ブラウザ・Node）とネイティブ（計測用CLI）にビルドし、システム単位で段階的に置き換える設計。列のゼロコピー受け渡し、エンティティ表、TSのスケジューラとの混在、JSの数値の意味と決定的な数学関数の移植、並列化でも結果が変わらない縮約、golden・並走検査によるビット一致、校正中のシステムを後回しにする順序、R0（遅さの原因が計算かメモリかの計測）〜R6の段階と判断基準を整理
- docs/plan/tick-growth-measurement.md - World固定入力の長期実行で月が進むほど遅くなる原因を特定する計測の計画・手順書。48か月の1本の実行で、月ごとの所要時間、tickラベル別のtotal/self時間、序盤と終盤の伸び率、都市・市場・隊商・台帳などの件数の推移、2か月分のCPUプロファイルを取り、伸びた処理と件数を対応づける。出力形式・判定方法・計測用Macでの手順・計測が結果を変えないことの確認を整理

2026-10-26

- docs/plan/ce-building-height-controls.md - 単独CEの高さ分布を既定とし、従来の一定階数への切替、都市全体・セル別の階数と屋根を含むm上限を追加。厳しい方の適用、人口容量と増階・描画の共通判定、セルの分割と結合・入力への継承、保存・共有・Undo/Redoと検証を整理。一般建物を対象とし固有施設は別扱い
- docs/plan/ce-building-height-variation.md - 高さ分布を実装。詳細表示を集約用の粗区画から再分割する初版を撤回し、従来の住宅配置と敷地形状を維持するよう修正。低層化に必要な面積を実容量から校正してコアのセル数を増やし、FMGの敷地充填率と区画寸法で帳尻を合わせない方針、固定境界・保存と共有・回帰検証を追記
- docs/plan/ce-regional-building-appearance.md - 一般住宅のBV詳細モデルを実測敷地・各階高から生成し、非等方な引き伸ばしと屋根勾配の丸めを除去。累積張り出し、店舗・工房兼住宅、板葺き・スレート・芝土・鉛板の描画、矩形適合と用途によるfallback、比較画像・関連テスト・固定1都市の負荷と残作業を§15へ記録。同日、街路・敷地内通路に向ける妻入り/平入りの選定、建物・水域・城壁等の遮蔽判定、実BV住宅によるクリック輪郭を実装し、§16に記録。同日、煙突の塞がった2本の円柱を中空の排煙口へ直し、建物規模・用途による1口/2口、地域別の筒・開口・笠と拡大画像を§17へ記録

2026-10-25

- docs/plan/ce-bastioned-fortress-city.md - CEの都市外周を稜堡・幕壁・堀・ラヴリン群へ置き換え、内側に市街全体を収める設計。防御用地の先行予約、門と橋の到達性、人口容量、地形・FMG連携、保存形式v5と旧レシピ互換、2D・3Dの共通計画、独立城塞との共存、段階別の実装と受入条件を整理。2026-10-25にB0〜B5の初版を実装。同日、起伏の縦断、川・海岸での水門と水際開口、兵舎と弾薬庫の専用区画を追加した。水堀は平らな内陸に限る。市壁と城塞の共有壁、第三外郭、地下通路、射界は後続 同日、第1次の火砲寸法校正を追加。稜堡・幕壁・外郭・空地の実寸下限、350 mの側防距離検査、校正値と史料値の区別、旧レシピ互換とv3共有、迫撃砲・施条砲への限界を整理
- docs/plan/ce-building-height-variation.md - CEのFMG連携・単独生成で住宅の階数が揃う経路を調査し、用途・地区別の分布、通りのまとまり、人口不足時の選択的増階、各表示モードの階数計算、階高の微差、旧保存と共有の互換、段階別の実装・検証を設計。史料の確認事項と生成用の仮比率を区別し、12棟の調査入力による現行処理の確認結果を記録
- docs/plan/ce-cell-elevation-presets.md - 3Dの川面を、接する陸からの低さで描画時に決める。既定は1 m下（陸100 mなら川面99 m）。スライダーの端では川面0 mで、これまでの溝に戻る。川面は上流が最も高く、下流へ上がらず、陸を越えない。中央が高い地形では川面は中央の高まりに乗らない

2026-10-24

- docs/plan/ce-cell-elevation-presets.md - CEの単独生成で陸セルがすべて標高1 mになる状態に、平面・山の斜面・中央高・中央低・谷のプリセットを加え、FMGのHeightmap編集に相当する上げ・下げ・ならしのブラシでセル標高を塗る。川は接する陸セルの川床が下流へ上がらない向きに直し、上がる陸セルは川床まで下げる。高さ場モードとは別の地面で、既定の平面とFMGから写した標高は変えない。高低差のスライダー（1〜8倍）は、12〜80 mに抑えた振幅を倍率で拡大する。スライダーを離すか「高低差を更新」で、生成済みの地図の陸の標高だけを書き直し、街路・区・建物・城壁は残す
- docs/plan/ce-terrain-field-mode.md - CEのセル標高(約50 m)より細かい高さ場を基盤地形`field`として加え、街区・建物の配置は既存のまま崖の上の城塞を3Dで描く設計。高さ場・Voronoiセル・敷地の3層を標本化でつなぐ解像度の分離、Landscape outline型の部品とテンプレート(岩山・尾根の先端・蛇行の岬・崖の縁)による生成とFMGとの整合、勾配の区分と切土・盛土を釣り合わせた敷地の造成、FMG同様の規則格子とチャンク・LODによる描画、格子1・2・4・8 mごとの頂点数・誤差の見積もりと計測(M0)で既定の格子と対象の規模(micro〜small、medium・largeは計測次第)を決める手順。2026-10-24にM0〜T5を実装。`npm run ce:terrain-perf` では見込みの格子のメッシュ構築が500 ms未満（1,200 m・1 mで81 ms、約144万頂点）で継ぎ目p95は0.3 m未満。1フレームの時間は未計測のため既定の格子は見込みのまま、高さ場を選べる上限は small（1,200 m）。medium・largeは対象外。headless Chromiumで岩山の生成（等高線・ケバ・3D）とBVの崖上城塞サンプルを開き、コンソールエラーは無かった
- docs/plan/ce-terrain-layers.md - CEの高さの持ち主をセルから外し、自然の地面(高さ場)・川の回廊(中心線・幅・下流へ単調に下る川床の縦断・土の岸か石の護岸)・用地(多角形のsummitを持つpad、縁は崖・斜面・擁壁)・城の台地・道の縦断の層に分ける設計。川を用地より先に重ね、用地から回廊と道の帯を差し引くことで、用地の縁を川岸に沿わせ、セルの外周の壁が川の上に立つ不具合をなくす。水面は回廊の縦断から直接決め、高さ場モードではセルの標高の編集を用地の作成に読み替える。L0(cellsモードの壁を水面で切り抜く小修正)〜L4の段階と、新しい地形ツールを作らない理由を整理。2026-10-24にL0〜L4を実装。回廊とpadは `terrain.features` に保存し、川床の高さ場への焼き込みは止めた。cellsモードは川・水路の多角形で擁壁三角形を切り抜く。BVに段々の川の確認用サンプルを追加
- docs/plan/winter-livestock-slaughter-and-preservation.md - 冬前の選択的屠畜と肉保存の史料確認、地域/種別の適用範囲、群れ・飼料・解体副産物・保存工程・所有会計の契約、校正待ち係数と実装順序を設計

2026-10-23

- docs/analytics/economy-e0-baseline-20261023.md - E0の§4.0基準表（出典範囲/基準なし）、固定2入力12か月の食料・一次生産・繊維の現状判定表と実決済観測の範囲を記録
- docs/analytics/economy-e0-comparison-20261023.json - E0基準観測のProvince/World派生比較。食料決済・一次生産・繊維・家計残高の集計と入力/ソースハッシュ
- docs/analytics/economy-e0-diagnostics-20261023.md - 都市作業の計画/実行の停止理由と主因、繊維の実決済の未充足内訳、市場別判定と製造/委託賃金の分離を記録
- docs/analytics/economy-e0-diagnostics-catalogues-20261023.json - 固定.fmgの保存商品カタログを無移行で抽出した入力カタログ対応表。入力ハッシュ付きで商品IDを照合
- docs/analytics/economy-e0-diagnostics-comparison-20261023.json - E0診断の固定2入力派生比較。旧観測との経済結果一致と市場別の計画/実行診断
- docs/analytics/economy-e0-food-boundaries-20261023.md - セル内食料の実収穫・加工と市場搬入の境界、食料台帳の対象人口、新市場17の初回決済スキップの継続観測を記録
- docs/analytics/economy-e0-fresh-processing-20261023.md - Fish/Game/Shellfishの加工記録の欠測補完、同一入力比較、E0完了条件の照合表を記録
- docs/analytics/economy-e0-planner-home-20261023.md - 計画診断unknownの停止箇所、家内作業の材料/労働/予算/丸め制約、E0の完了判定と未モデル化項目の持越しを記録
- docs/analytics/inputs/salt-s0-aligned-20261023/ - 同一年比較に使用した1300年・High MedievalのProvince seed101とWorld seed102の固定入力アーカイブ、および共通生成設定を保存
- docs/analytics/raw-observations-20261023.md - Git管理外にした全量観測JSONの一覧、バイト数、SHA-256と再生成の方針
- docs/analytics/raw/economy-e0-*-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。E0各段階のProvince/World全量観測、6 MB前後の派生比較3件、1301年1月の継続観測
- docs/analytics/raw/salt-s0-aligned-province-101-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。1300年・High Medievalの新規Provinceを12か月観測したSalt S0基準。初期プロファイルと実決済ごとの台帳を記録
- docs/analytics/raw/salt-s0-aligned-world-102-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。同じ1300年・High Medievalの新規Worldの12か月観測。Provinceと同じ年月・尺度・設定・実装で比較
- docs/analytics/raw/salt-s0-province-101-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。Standard・populationRate1000のprovince-101を590年1月から12か月進めた塩の品別フロー・実決済ごとの国家台帳・輸送と入力/ソースハッシュ
- docs/analytics/raw/salt-s0-world-102-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。Standard・populationRate1000のworld-102を1929年1月から12か月進めた同形式の塩観測。provinceと保存年が異なる条件を明記
- docs/analytics/raw/salt-s1-province-101-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。S1後のProvince固定入力の正式12か月観測。無所属も含む需要分母、加工履歴と家畜の補給仮定を明記
- docs/analytics/raw/salt-s1-world-102-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。同じ設定・期間のWorld固定入力のS1後の観測。家計/家畜の不足を分離して保存
- docs/analytics/raw/salt-s2-province-101-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。S2後のProvince固定入力の正式12か月観測。実決済ごとの生産方法・労働・Wood消費を追加
- docs/analytics/raw/salt-s2-world-102-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。同期間・設定・実装でWorld固定入力を進めたS2正式観測。生産制約による不足と入力/ソースハッシュを保持
- docs/analytics/raw/salt-s3-province-101-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。S3後のProvince固定入力の正式12か月観測。実支払と製塩ステップの保有者別現金変化を追加
- docs/analytics/raw/salt-s3-world-102-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。同期間・設定・ソースのWorld固定入力の正式S3観測。現金移転・不足・物量照合用フローとハッシュを保持
- docs/analytics/raw/salt-s5-province-101-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。通常自動判断でProvince固定入力を12か月観測したS5回帰結果。税・密売・義務未達・反乱・議会判断を追加
- docs/analytics/raw/salt-s5-world-102-20261023.json - Git管理外（ハッシュはraw-observations-20261023.md）。同期間・設定・ソースでWorld固定入力を進めたS5年次観測。自動政策が発動しなかったことも含めて保持
- docs/analytics/salt-s0-aligned-comparison-20261023.json - 同条件の2世界の派生比較集計、生成コマンド・条件の一致検証、固定入力/観測出力のハッシュと物量照合残
- docs/analytics/salt-s0-baseline-20261023.md - Salt S0の用途別史料・基準なしの範囲、旧2世界の観測と人口/物量境界を記録。同日追補で原典・原研究の採否、1300年の共通設定による比較、S0完了と次のS1を明記
- docs/analytics/salt-s1-comparison-20261023.json - 固定2入力のS0/S1比較。人口分母の違い、国家住民/無所属の内訳、家畜の補給、物量照合残と観測ハッシュを保存
- docs/analytics/salt-s1-demand-20261023.md - 無所属の取得経路、固定加工枠から実投入見込みへの置換、放牧5種の暫定補給計画と自然控除、保存互換・テスト・12か月比較、S1完了と次のS2を記録
- docs/analytics/salt-s1-population-coverage-20261023.json - S1の人口境界監査。固定した1300年の2世界で対象外人口は無所属住民であり、有効国家内の市場未割当は0人であることを確認
- docs/analytics/salt-s2-comparison-20261023.json - 同じ固定入力のS1/S2派生比較。労働・Wood実使用、方法別生産、家計区分、観測ハッシュと物量照合残を保存
- docs/analytics/salt-s2-production-20261023.md - 製塩の共通労働・燃料・天日季節・内陸地質の接続、暫定係数、12か月の不足増加と残課題、検証、S2完了と次のS3を記録
- docs/analytics/salt-s3-comparison-20261023.json - 固定2入力のS2/S3比較。実支払、保有者別現金純増減、人口区分、物量照合残、観測ハッシュを保存
- docs/analytics/salt-s3-finance-20261023.md - 家計購入・製塩賃金/燃料・卸/国際購入/運賃の決済、価格と出力の方針、12か月の現金保存と不足、S3完了と次のS4を記録
- docs/analytics/salt-s4-ownership-20261023.json - Province固定入力で4区分の既存所有者を割り当てた1か月の検証。国営移行、変更後/決済後の保存再読込、口座残高、現金保存とソースハッシュを保持
- docs/analytics/salt-s4-ownership-20261023.md - 私営・都市・教会・国の口座帰属、市場画面の所有者選択、旧保存の国営移行、失効参照と決済時所有者の扱い、検証、S4完了と次のS5を記録
- docs/analytics/salt-s5-comparison-20261023.json - 通常固定2入力のS3/S5年次比較。政策の非発動、供給・支払・現金保存・物量照合残と観測ハッシュを保存
- docs/analytics/salt-s5-policy-20261023.md - 専売営業権、財政/性格と議会、実税と徴税請負、密売・義務未達・不満・租税反乱の接続、政策比較と年次観測、S5完了と次のE0残作業を記録
- docs/analytics/salt-s5-policy-cases-20261023.json - Province固定入力の通常/税50%の12か月比較と、初期政治不満を明記した1か月の義務/反乱ストレス検証。保存・現金・イベント・ソースハッシュを保持
- docs/plan/ce-terrain-grading-layer.md - CEの高さをセル属性から基盤地形・造成フィーチャー(台地・堀・坂・道路回廊)・道路縦断の3層へ分け、崖の上の城塞や登城路を自動生成と統合する設計。P0として地形モデルを導入しFortSiteを移植(地面・高さは変更前と一致、FortSiteの基礎高の見落としを修正)。P1として城のセル全体を平らな台地(崖の縁または土の斜面)にする保存可能な造成と検査欄の操作を追加。P2として道の縦断を勾配上限(荷車10%・路地15%・小道25%)付きで解き、地形を道に合わせて切土・盛土し、崖をまたぐ道を止める処理を追加。P3として崖の台地の城門から崖の裾を巻いて下る石造の登城路(勾配8%、つづら折り)の自動配置、保存、2D・3D描画を追加。G1として生成の設定で城の地盤(崖・斜面と高さ)を選べるようにし、生成し直しても編集した台地と登城路を作り直し、登城路は登る人の右側を城壁に向ける。P4として丘の起伏から擁壁で区切った段々の町を作り、路地と段のある街路を石の階段で段に上げる処理(段の高さ4 m、階段は蹴上げ16 cm)を追加。2026-10-24、セルの標高をセル中心の円錐から水平なセルに改め、隣のセルとの段差は1:3の土手が収まれば土手、収まらなければ擁壁とした(道路の造成が円錐を削って尖塔が残る不具合とtempleの埋没を修正)
- docs/plan/historical-economy-production-consumption-circulation.md - 2026年10月追加の経済計画と最新追補を照合し、生活必需品の需要・予算、生産・実支払賃金、資本回収・輸送を接続する作業を再構成。食料優先と土地・月別労働・複合生産の補正を含む配分原則、材料余剰時の判定順、E0で確定する史実の桁の基準、食料と一次生産(牧草地・群れ・採毛)の規模を独立段階とした作業順、成果物付きの完了条件と比較観測・関連テストの方針を整理
- docs/plan/wool-products-and-sheep-husbandry.md - 羊毛製品の追加を確定方針として、Gemini回答の用途・史料を照合。普通の羊毛衣料・毛布からの実装順、共有牧草地・年齢別採毛・農村の加工供給の見直し、同一入力12か月の実頭数・土地要求・羊毛・衣服需要の監査を記録

2026-10-22

- docs/analytics/goods-physical-units-observation-20261022.json - 同じStandard設定のprovince-101を酒樽変更前後で36か月ずつ進めた、Ink・Linen・Beer・果物と果実酒の生産・消費・在庫・照合・出発の集計と入力ハッシュ
- docs/analytics/rennet-historical-yield-and-price.md - T13の中世レンネット購入支出、18世紀の抽出法、1916年の相対力価と1919年の数量付き費用を照合し、現行レシピの25 L/Cattle市場頭と未確定の単価・胃からの換算を監査
- docs/plan/ce-manual-city-authoring.md - CE手動編集のセル境界由来の細街路・仕上げ後の枠付近の道路・共有時の再生成を調査し、手動補完ポリシー、選択区域の仕上げ、文書共有と生成条件共有の分離、実装順序と受入条件を設計
- docs/plan/ce-regional-building-appearance.md - CEの2D・3D共通の地域別屋根・壁パレット、既存BV住宅と簡易マッシングのベンチマーク、街区の色別SVG集約、軽量描画とBVの分担・導出と保存・実装順序を設計
- docs/plan/character-wealth-lifecycle.md - 人物の遅延生成・詳細削除・死亡・相続から現金口座を独立させ、初期資金の配分と抽象家計の分割、通貨量の保存、旧セーブ移行・削除前精算を定義する設計
- docs/plan/goods-physical-units-remaining-tasks.md - goods-physical-units.md の §29 までの「残る課題」を後続の対応と照合し、輸送・レシピ・需要・史料・計測・基本単位移行の未対応事項、完了条件、対応済み項目、進める順を整理したタスクリスト
- docs/plan/master-character-generation-compatibility.md - 全拡張ONの固定masterを基準に、初期人物の種類・人数・兼任・所持金・家族構成を選択生成で再現するプロファイル、初期予算・乱数再生・家族集計・移行・差分検証の設計

2026-10-21

- docs/plan/arms-theft.md - 長い間売れない Arms・Muskets・Artillery の市場の在庫が、都市の不満が高いか治安が悪いと盗まれる設計(在庫の年齢で盗まれやすさを決め、盗まれた量を都市ごとに累計して、武装蜂起のリスク要素として持つ)
- docs/plan/ce-3d-friary.md - CEのFriaryの生成済み形状から教会・鐘楼・開放回廊・門・庭・井戸を組み立てるBV共通モデル、接地・統合描画・更新と検証の設計
- docs/plan/ce-3d-parks-cemeteries.md - CEの公園・墓地の2D配置を共有する3D地表・樹木・文化別施設、BV共通モデル、接地・更新・インスタンス描画・検証の設計
- docs/plan/ce-rural-field-layout.md - 中世欧州の開放耕地・囲い込みから近現代の圃場整備・近郊園芸を踏まえ、CE郊外の農地領域をセルから独立させ、耕作しやすい区画・農道・面積配分・時代別形状と検証を設計
- docs/plan/gothic-romanesque-building-tasks.md - BV向けにゴシック建築10件・ロマネスク建築10件の著名建築を整理した、再現の重点・増改築への注意・参考資料・完了条件付きタスクリスト
- docs/plan/medieval-european-model-tasks.md - BVとCE施設一覧の照合に基づく、中世〜大航海時代の欧州向け3Dモデル追加候補42項目の優先順位付きタスクリスト

2026-10-20

- docs/plan/child-labour-history.md - 子どもの労働力の時代ごとの変遷を史料(Horrell・Humphries・Weisdorf の 1570〜1861 年の働く割合、子どもの賃金の比 60% → 40%、ローマ・中世・江戸の奉公の年齢、工場法と義務教育、米国 1880〜1930 年、ILO 1996 年)で調べ、子ども 1 人を大人の何人分と数えるかを時代ごとに見積もった(中世〜近世 0.11〜0.13、1750〜1830 年 0.07、1830〜1880 年 0.04、以降 0 へ)。都市の手工業が子どもと老人を含む総人口を働ける量としていることへの修正案
- docs/plan/goods-physical-units.md - 商品の単位を中身(基本の単位: 液体は L、1 つずつ扱う物は個数、ばら物は kg)・荷姿(アンフォラ・樽・瓶・麻袋・木箱・タンク船・ばら積みなど、時代・文化・技術で選ぶ容器)・取引(容器の数でまとめた荷)の 3 層に分ける設計。同じ品を場所ごとに違う量で読んでいる所、個数の語なのに値が 1 個の値でない品、量の定義のない単位の語、積荷の枠、釣り合わないレシピを抽出し、容器に入る量の計算、荷の重さとかさからの積荷の枠、市場どうし(B2B)と小売(B2C)を段で分ける扱い、古い保存の読み替えを提案(goods-unit-scale.md の「単位はロット、表示だけ読み替え」の前提を改める)。2026-10-21追補: 史料16群の出典・適用範囲、容器の再使用と取引条件、実用内容量/風袋/積付容積の分離、日当比による値付けと単位移行の分離、全207品目の基本単位を整理
- docs/plan/livestock-head-unit.md - 家畜の市場の1 headを実物の1頭にする設計。2026-10-21に移行kを現行の物量契約(馬25、他1)から確定し、価格から逆算した頭数案を撤回。史料の日当比での価格再校正と単位変換を分離し、単位の大きさに依存している市場の式(価格の丸め・取引による価格の動き・平滑化・価格の需要の配分・積荷の下限)を全品目で単位に依らない形にし、カタログと古い保存を読み替える
- docs/plan/modular-hill-fortress.md - クラックを原型とする内郭・石造斜面・外郭の塔と壁・門・登城路の組み立て、CEセル標高への接地、時期の切り替え、BVと編集可能な確認用サンプル
- docs/plan/port-freight-remaining-tasks.md - port-freight-queue-and-warehouses.md の §10.18 までで対応していない課題(倉敷料・港での売却・隊商を港で分ける・船の注文のきっかけ・陸の出荷の回数・失われた隊商の車両と馬・Horses の単位・武器と弾の国の注文・季節・仮の値の校正・CE の描画・未決と計測)のタスクリストと進める順の案

2026-10-19

- docs/calibration/farmland-area-pilot-20261019.json - 経済有効の3世界・10年ずつの耕地統計、学習・検証の分離、都市側配分で悪化した研究モデルの評価と入力・実装ハッシュ
- docs/plan/ce-road-network-normalization.md - CE道路の同一edge重複・孤立・折り返しを調査し、物理区間と路線の分離、接続済み網への追加、需要と新設延長による採否、平滑化前の経路正規化を提案
- docs/plan/character-generation-presets.md - 国家元首・首脳・軍事指揮官・領主・越境宗教組織の聖職者・御用商人・ギルド長等を種類別/組織別に選択生成するプリセットと、役職定員・兼任・新規人数の設計
- docs/plan/farmland-area-estimation.md - sim:serverの年次耕地観測、5年統計、経済無効時の静的推定の校正・独立世界による評価・純粋推論を分けたAPIとFMG/RE/CEへの接続設計
- docs/plan/long-distance-merchant-reach-capital.md - 遠距離交易を止めている商会の到達範囲(支店があれば本拠の範囲を問わない、高額品は 90 日まで、外地の商館)と運転資金(対価のない 8% の利益の廃止、市場間の代金の決済、commenda 型の出資、動かない荷の取り消し)の見直し(approach-commerce-quarters.md §10 の候補 (2) と §4.5 で見つかった資本の関門)
- docs/plan/luxury-value-demand.md - 高額品の需要を個数ではなく予算と価格帯(並・上・極上)で決め、人物の生活費・余剰の一部で居住都市の市場から高額品を実際に買う設計。計測で、買い手のお金は足りているのに安い毛皮・香が需要を満たし、価値 20 以上の品が都市に一度も買われていないことを示した(initial-wealth-calibration.md §5.4 の対応)
- docs/plan/money-supply-mint.md - 長期の計測(修正後 50 年でお金が 37% 減、1 人あたり半分、金庫が 0 の都市 8 割)を受け、造幣で実際のお金を出す・摩耗と国外への支払いで減らす・物価を通貨量に合わせる・国内への支払いを消さず家計へ・国庫の抱え込みの上限・対価のない生成の除去を設計(long-distance-merchant-reach-capital.md R1 より先に行う)
- docs/plan/port-freight-queue-and-warehouses.md - 史料(運賃積み・ヴェネツィアのガレー船の船腹・ロンドンの Legal Quays の荷揚げ待ち・浅草御蔵・大坂の蔵屋敷・Bryggen・Fondaco など)に基づき、陸は車両を雇い足して運賃を上げ、海は港で船を待つ(どの市場の船でも運賃で積む・高い荷から積む・期限を過ぎた荷は港で売る・空いた船の回航)。港を持つ都市に倉庫の収容力を持たせ、交易と荷待ちで増やし、CE は型(商人の家・岸の倉庫の列・商館・大倉庫・船渠)と敷地を岸の背後に描く(long-distance-merchant-reach-capital.md §17 の後継)
- docs/tools/farmland-research.md - 耕地観測・期間集計・モデル作成・独立世界での評価を別コマンドで実行する手順

2026-10-18

- docs/plan/craft-wage-subsistence-scale.md - 生産の賃金(労働点 1 = 1,000 人・月に約 1 SP)を地元の穀物価格で測った生活費 × 倍率にそろえ、都市の家計が食費を払えるようにする設計(money-scale-calibration.md §8.3 の残課題)
- docs/plan/economy-balance-levers.md - 農業労働・食料・お金の校正で決めた係数のうち、崩すと校正前のいびつな状態(都市の飢え・首都への富の集中・農繁期の人手不足)が再現でき、為政者の政策として出せるものの一覧(今の値・校正前の値・崩した時の結果・政策としての読み)
- docs/plan/farm-labour-calibration.md - 農業労働の年間日数・収穫月の集中・1 ha あたりの労働・脱穀の時期を史料で確認。収穫と脱穀を収穫月に詰め込んでいること、月の労働能力が一律であること、脱穀が量に比例しないことを示し、作業配分の分割・収穫月の能力・労働の充足率の校正案を提示
- docs/plan/grain-storage-life.md - 市場の穀物在庫を9か月で捨てる設定を史料で見直し、Age3(9か月〜、期限なしで少しずつ傷む)を足し、上限を12か月・傷みを気候で変える。赤道直下の「四半期の供給が均等」という前提を作物暦に置き換える
- docs/plan/rural-food-labor-audit.md - 農家の穀物の蓄えと購入、Megacity の労働の送り出し、農繁期の労働を史料と実装で監査。漁村・牧畜の住民を全員穀物で食べる人として数えていること、Megacity で都市に定着する人が0人であること、労働の不足が収穫を減らさないこと、降水の補正の単位違い、季節の出稼ぎが未実装であることを報告し、修正の順序を提案

2026-10-17

- docs/plan/approach-commerce-quarters.md - 門ごとの物流(占有率・流入出・貨物区分)と史料調査に基づき、CE の市場通り・商人区・職人区・門前宿・家畜市・資材置き場の配置を物流に従わせる改善案
- docs/plan/approach-traffic-observatory.md - Advance Time で地図を進めて流通網の区間・都市の出入り口ごとの交通量を時系列収集し、どの門が発展しやすいかを CE の郊外生成と照合して測る仕組み(sim:server 拡張・出入り口台帳・実験定義・レポート)
- docs/plan/building-record.md - 城・修道院・住宅・水車を後から含められる建造物の正本。測量メートルの平面から CE の粗い 3D と上面 SVG、DE の文書を導く。第1弾は中世ラテン・ヨーロッパの城 9 件。現行の DungeonDocument は正本にしない
- docs/plan/ce-3d-building-massing.md - CE建物の3D属性(階数・各階の用途・屋根・材質)、three.jsでの3D表示、LOD簡略版をFMG 3D/REへ配置。同日補強: 今回はCE単体のM0–M3。建物と構造物は保存せず導出時に属性を付ける
- docs/plan/ce-3d-water-boundary.md - CEの3D水面。陸と非陸を文書から描画時に導く
- docs/plan/estuary-port-pair-relocation.md - 河口の港町の寄せ過ぎ(セル外・海上への再配置、海上の橋)の改善案(取り下げ)
- docs/plan/fmg-harbour-model-before-after.html - fmg-harbour-model.md を実装した場合の before / after の図解
- docs/plan/fmg-harbour-model.md - 港を独立した存在にし、都市・港・航路の生成順序を固定する(estuary-port-pair-relocation.md の後継)
- docs/plan/initial-wealth-calibration.md - 国家・都市・人物の開始時の富を定常期の統計から逆算する調査。現状はお金が家計から国庫へ一方向に流れて定常状態がなく逆算できないため、出入りの計測→循環の是正→逆算の順序を示す
- docs/plan/medieval-european-nobility-holdings.md
- docs/plan/money-scale-calibration.md - 価格(人数尺度)と定額のお金(人口点尺度)の桁ずれを、価格は据え置き定額のお金に係数 K(populationRate 比例)を掛けて揃える設計(initial-wealth-calibration.md §8.5 の対応)
- docs/plan/road-surface.md - 街道と都市内幹道の路面。時代・文化圏・経済力から描画時に導く。CE 3D が最初の消費者

2026-10-16

- docs/plan/simulation-channel-server.md
- docs/plan/simulation-core-separation.md
- docs/plan/wind-aspect-climate-variability.md - セル別の季節風・日変化、斜面方位による気温補正、小氷期

2026-10-15

- docs/plan/fmg-city-context-audit.md
- docs/tools/fmg-city-audit.md

2026-10-12

- docs/plan/waterfront-town-proximity.md

2026-10-11

- docs/plan/map-server.md
- docs/plan/river-port-lab.md

2026-09-15

- docs/city-editor/random-generation.md

2026-09-13

- docs/simulation/funeral-rites.md

2026-09-11

- docs/plan/characters/craft-skills-expansion.md
- docs/plan/neutral-burg-incorporation.md - 中立都市の統治機構・NPC政治姿勢および国家編入（平和的・武力的・第三国介入）
- docs/plan/war-fervor-and-weariness.md

2026-09-09

- docs/plan/data/races.md - 種族データCSVのimport/export手順

2026-09-08

- docs/plan/characters/relationship-compatibility.md

2026-09-07

- docs/plan/characters/arcane.md - High/Dark Fantasy の Arcane（第10スキルにしない）と種族耐久
- docs/plan/characters/court-favorite.md
- docs/plan/characters/military-war-record.md
- docs/plan/characters/occupation-epithets.md
- docs/plan/characters/prestige.md
- docs/plan/characters/skill-specializations.md
- docs/plan/long-lived-race-population-and-roster.md - 長寿種族の初期人口・軍事均衡・Fast-Forward後の名前付き人物肥大の調査と4層補償方針
- docs/plan/unscrupulous-merchant-goods-market.md - 悪徳商人による市場の操作

2026-09-06

- docs/plan/advance-time-history-mode.md
- docs/plan/characters/character-expression-revision.md
- docs/plan/fanatic-player-sacrificial-conflict.md - 狂信者の宗教結社プレイ、国家間工作・兵器後援・聖戦と奉納の設計
- docs/plan/marshal-player-unauthorized-war.md
- docs/plan/underground-realm-and-supernatural-areas.md
- docs/plan/world-history-depth.md

2026-09-05

- docs/plan/fictional-map-feature-gaps.md - フィクション地図と比較した際に欠けている地図要素8項目の概要と掘り下げポイント
- docs/plan/technology-graph-missing-intermediates.md

2026-09-04

- docs/plan/economy-coupling-audit.md

2026-08-23

- docs/plan/burg-directions.md
- docs/plan/fallow-reduction-fertilizer-rotation.md
- docs/plan/mechanical-refrigeration-and-cold-chain.md
- docs/plan/natural-gas-lng-power-generation.md

2026-08-21

- docs/plan/climate-disaster-drought.md
- docs/plan/distant-realms-overseas-trade.md
- docs/plan/epidemic-cholera-and-water-security.md
- docs/plan/military-era-progression.md
- docs/plan/modern-urban-water-treatment-and-governance.md
- docs/plan/river-avoiding-land-routes.md
- docs/plan/river-levee-and-flood-damage.md

2026-08-20

- docs/plan/catalytic-chemistry.md
- docs/plan/chlor-alkali-electrolysis-vertical-slice.md
- docs/plan/chlorine-production-vertical-slice.md
- docs/plan/cinnabar-mercury-vertical-slice.md
- docs/plan/dam-flood-control-and-hydropower.md
- docs/plan/electric-power-and-telegraph.md
- docs/plan/electrolytic-industry-vertical-slice.md
- docs/plan/modern-steelmaking-and-high-pressure-apparatus.md
- docs/plan/petroleum-and-internal-combustion-vertical-slice.md
- docs/plan/phosphate-fertilizer-vertical-slice.md
- docs/plan/rocket-and-space-development-vertical-slice.md
- docs/plan/smokeless-powder-visibility.md
- docs/plan/synthetic-ammonia-vertical-slice.md

2026-08-19

- docs/plan/craft-demand-calibration.md
- docs/plan/player-character-technology-bias.md

2026-08-18

- docs/plan/chemistry-medicine-knowledge-accumulation.md
- docs/plan/earth-geography-heightmaps.md
- docs/plan/steam-industrial-implementation.md

2026-08-16

- docs/simulation/frontier-start-modes.md
- docs/simulation/frontier-start-placement-guidelines.md

2026-08-15

- docs/plan/vessel-itinerary-and-finite-trade-fleet.md

2026-08-14

- docs/plan/mineral-resource-system.md
- docs/plan/mount-and-fleet-asset-constraints.md
- docs/plan/shipbuilding-initial-fleet.md
- docs/plan/steam-engine-knowledge-accumulation.md
- docs/plan/steam-industrial-goods-and-technology-chain.md
- docs/plan/volcanic-biome-goods.md
- docs/reviews/0814-table-header-data-alignment.md

2026-08-13

- docs/plan/advance-time-loop-reduction.md
- docs/plan/civil-administration-burg-state-split.md
- docs/plan/department-budget-spending-effects.md

2026-08-12

- docs/plan/perennial-fruit-crops.md
- docs/plan/seasonal-crop-calendars.md
- docs/plan/seasonal-temperature-variation.md
- docs/plan/staple-crop-climate.md
- docs/plan/wine-pomace-distillation.md
- docs/simulation/salt-logistics.md

2026-08-11

- docs/plan/guilds/relations.md
- docs/simulation/heating-and-cold-climate-technology.md

2026-08-10

- docs/plan/river-water-allocation.md

2026-08-08

- docs/plan/guilds/textiles.md

2026-08-07

- docs/plan/balance-history-export.md
- docs/plan/fauna-biome-realism.md
- docs/plan/food-nutrition-audit.md

2026-08-06

- docs/plan/biome-goods-producer-ecosystem.md
- docs/plan/characters/character-health-and-disease.md
- docs/plan/fantasy-culture-set-goods.md
- docs/plan/harbor-siting.md
- docs/world/help/trademarked-fantasy-terms.md

2026-08-05

- docs/simulation/ocean-currents.md

2026-08-04

- docs/plan/character-loadout-and-readiness.md
- docs/plan/high-fantasy-dungeons.md
- docs/plan/player-threat-cull-jobs.md
- docs/plan/wild-oikoumene-frontier.md

2026-08-03

- docs/analytics/advance-year-performance.md
- docs/analytics/character-wealth-balance.md
- docs/analytics/polity-fiscal-regimes-historical.md
- docs/plan/characters/appearance-and-reproduction.md
- docs/plan/individual-skill-mastery-system.md
- docs/plan/multi-ledger-fiscal-architecture.md
- docs/plan/player-character-market-commerce.md
- docs/plan/technology-development-roadmap.md
- docs/plan/urban-water-and-sanitation-system.md
- docs/simulation/civic-conditions.md
- docs/world/help/multi-race-geopolitics.md
- docs/world/help/races-beauty-and-pairing.md

2026-08-02

- docs/plan/characters/backstory-profile.md
- docs/plan/characters/flavor-text.md
- docs/plan/great-library.md
- docs/plan/guild-city-bases.md
- docs/plan/market-goods-flow-budget.md
- docs/plan/merchant-logistics-warehouses.md
- docs/plan/urban-housing-system.md
- docs/plan/urban-inn-system.md

2026-08-01

- docs/analytics/cost-of-living.md
- docs/plan/currency-denomination.md
- docs/plan/goods-unit-scale.md
- docs/plan/merchant-transport-asset-ledger.md
- docs/plan/state-treasury-department-budget.md
- docs/plan/trade-cargo-capacity-and-diversity.md

2026-07-31

- docs/plan/burg-treasury-equilibrium.md
- docs/plan/knowledge-guild-system.md
- docs/plan/rural-agtech-investment.md
- docs/plan/urban-construction-industry.md

2026-07-30

- docs/simulation/economy-market-accounting-audit.md
- docs/simulation/population-food-supply.md

2026-07-29

- docs/plan/megacity-food-import-economy.md - 食料輸入によるBurg人口上限突破の経済モデル設計

2026-07-28

- docs/plan/mineral-resource-circulation-fixes.md
- docs/plan/mineral-smelting-security-system.md

2026-07-27

- docs/plan/land-route-elevation-cost.md
- docs/plan/mineral-resource-system.md
- docs/plan/route-grade-movement.md

2026-07-25

- docs/debug/0725-polity-density.md
- docs/plan/biomes.md
- docs/plan/frontier/country-and-border.md
- docs/plan/longbow.md

2026-07-24

- docs/plan/cell-to-hex.md
- docs/plan/disaster-mode.md
- docs/plan/frontier-expansion.md
- docs/plan/game-mode.md
- docs/plan/minimum-pops.md
- docs/plan/move-buttons.md - よく使うボタンを使いやすい場所に再配置する計画
