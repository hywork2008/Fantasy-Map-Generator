# CE meshless 実在の城の地形を模した参照の保存データ

| 項目 | 内容 |
| :--- | :--- |
| 作成日 | 2026-12-18 |
| 状態 | 設計確定（§9 の判断 1〜4 はすべて推す案 A、2026-12-18 利用者の判断）。R0〜R3 完了（2026-12-18〜19、§11。ケーニヒシュタイン要塞だけ取得できず保留）。2026-12-19 に城の追加 R3+（§6.3）を足し、コンウィ城・ホーエンツォレルン城・ホーエンヴェルフェン城・ボイニツェ城・ブレッド城・カルザン城と、フランスの宮殿3つ（シャンボール城・シュノンソー城・ヴェルサイユ宮殿）、スペインのアルハンブラ宮殿・セビーリャのアルカサル、ノイシュヴァンシュタイン城を作った。セゴビアのアルカサルは、スクリプトから取れる 1〜2 m の DEM が無く保留（§11）。アイリーン・ドナン城は公開の LiDAR が覆っていないので保留（§11）。§6.3 の B は1〜8番まで終え、保留のアイリーン・ドナン城とセゴビアのアルカサルは作らないことにした（2026-12-19 利用者の判断）。2026-12-22、利用者の指示でセゴビアのアルカサルを IGN の 5 m の MDT で試作し、市壁・門・城の棟を航空写真からなぞった（§11）。R4 完了（2026-12-19、§11、[記録](../analytics/ce-meshless-real-castle-references-r4-20261219.md)）。R4 の結果は切岸の設計書（[ce-meshless-fort-castle-scarp.md](ce-meshless-fort-castle-scarp.md)）の K6 で基準と生成に反映した。次は R5（中東の城） |
| 対象 | メッシュなし（meshless）だけ |
| 親 | [ce-meshless-castle-overhaul.md](ce-meshless-castle-overhaul.md)（城の手入れ）、[ce-meshless-fort-stronghold-terrain.md](ce-meshless-fort-stronghold-terrain.md)（砦の地形） |
| 関連 | [ce-meshless-fort-castle-scarp.md](ce-meshless-fort-castle-scarp.md)（切岸と監査の指標）、[ce-meshless-terrain-mode.md](ce-meshless-terrain-mode.md)（格子の地形）、[alps-terrain-tiles.md](alps-terrain-tiles.md)・[japan-terrain-tiles.md](japan-terrain-tiles.md)（実在DEMの規約の条件と取得） |

---

## 0. 結論

- ヨーロッパ〜中東の実在の城を十数か所選ぶ。城の周りの地形を、公開されている標高データ（DEM）から CE meshless の保存データ（`VectorCityDocument`）に写す。これを**参照の城**と呼ぶ。
- 地形は、既存の格子の部品（`VectorReliefLatticePart`、`kind: "lattice"`）1枚で表す。新しい地形の型は作らない。
- 城は、部品ごとに低品質の 3D で描く。
  - 幕壁: 手で描いた壁の道（`VectorPath`、`role: "wall"`）
  - 塔・主塔・郭の中の建物: 床の形と高さだけを持つ押し出しの配置（`VectorPlacement.display`、`provenance: "massing"`）
  - どちらも既存の形なので、保存データの版は上げない。
- 標高データの扱いは地域で分ける。
  - ヨーロッパ西部・中部: 1m 前後の航空レーザー測量（LiDAR）の地形面（DTM）を使う。堀・切岸・土塁まで写る。
  - 中東: 全球の 30m の DEM しか無い。大きな形だけを写し、堀などの細かい所は手で彫る（段階 R5）。
- 城の平面と高さの元は、同じ LiDAR の地表面（DSM）から DTM を引いた差（建物・壁の高さ）を使う。OpenStreetMap（OSM）の形は使わない（§4、判断 1）。
- 参照の城を作る目的は二つある。
  1. 見本として開ける。
  2. 生成した砦の地形と同じ指標（`fortCastleScarpAudit` の `dropAt10`・`scarpDistance` など）を実在の城で測り、生成の目標値にする（R4）。

## 1. 目的と範囲

### 1.1 目的

1. 実在の城の立地を、地形込みで CE meshless に再現する。城そのものは低品質でよく、地形の再現を優先する（利用者の方針、2026-12-18）。
2. 砦（`fort`）の生成が作る地形（岩体 `rock-mass`、切岸 `scarp`、城の立地地形 `castle-landform`）が、実在の城の地形とどれだけ違うかを、同じ指標で比べられるようにする。

### 1.2 範囲外

- 城の 3D の作り込み（実在の城の形をなぞった MV のモデル）
- 城の計画（`FortressPlan`）を参照の城から逆に作ること。城の計画は保存されず、描く時に文書から作り直すため（[ce-meshless-castle-overhaul.md](ce-meshless-castle-overhaul.md) §12 C6）。
- メッシュあり（mesh-first）の CE と FMG の地図。

## 2. 使うデータの条件

[alps-terrain-tiles.md](alps-terrain-tiles.md) §1 と同じ条件を満たすデータだけを使う。

1. 出典を記載すれば、加工（座標の変換・取り直し・彫り込み）と再配布ができる。
2. 商用の利用を禁じていない。「非商用」だけのものは使わない。
3. 登録や API キーなしで、スクリプトから取得できる。

使わないもの:

- FABDEM: 非商用の CC BY-NC-SA。
- TanDEM-X: 研究用途だけ。
- 地図サービスの航空写真・3D 表示（Google など）: 規約で加工・再配布ができない。
- 公刊された城の平面図・断面図: 著作物なので、図をなぞった形は使わない。寸法・年代などの事実の参照にだけ使う。

## 3. 標高データ

2026-12-18 にウェブで規約を確かめ、R0 で確かめ直した結果である。

### 3.1 地域ごとの DEM

R0（2026-12-18）で規約を確かめ直し、取得を試した結果である。「使う」の欄が「使わない」のものは、§6 の対象の城が無い。

| 地域 | データ | 解像度 | 規約と出典の文 | 取得（R0 で試した結果） | 使う | 出典 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| イングランド | Environment Agency LIDAR Composite DTM、DSM（先頭反射・最終反射）（2022年版。毎年更新） | 1m | OGL v3。「© Environment Agency copyright and/or database right 2022. All rights reserved.」 | WCS は GetCoverage が数回で 429（要求が多すぎる）を返す。R3 で、タイルサービス（`environment.data.gov.uk/tiles/collections/survey/search` と 5 km タイルの zip）ならログインなしで取れることを確かめた（§11） | 使う | [data.gov.uk](https://www.data.gov.uk/dataset/lidar-composite-dtm-2020-1m)、[Environment Agency](https://environment.data.gov.uk/dataset/9ba4d5ac-d596-445a-9056-dae3ddec0178) |
| ウェールズ | DataMapWales の Wales LiDAR DTM、DSM（全域の COG） | 1m | OGL。前に「Not Specified」だった Welsh Government 2020–2023 のタイル一覧も、今は OGL と書かれている。「Contains public sector information licensed under the Open Government Licence v3.0.（Welsh Government）」 | ログイン不要。`wales_dtm_32bit_cog.tif`・`wales_dsm_32bit_cog.tif`（`dmwproductionblob.blob.core.windows.net/cogs/lidar/`）を範囲の読み出しで読める | 使う | [DataMapWales](https://datamap.gov.wales/maps/6969/metadata_detail)、[タイル一覧](https://datamap.gov.wales/layers/geonode:welsh_government_lidar_tile_catalogue_2020_2023/metadata_detail) |
| スコットランド | LiDAR for Scotland Phase 5 DTM、DSM。Phase 4 DTM、DSM（R3+） | 0.5m | OGL v3（AWS の登録は「別に書かない限り OGL v3」、例外は Phase 2 の LAZ だけ）。Phase 5 は「Crown copyright Scottish Government and Fugro (2021)」、Phase 4 は「Crown copyright Scottish Government and Fugro (2020)」（spatialdata.gov.scot の目録、R3+） | AWS S3 の `srsp-open-data`（ログイン不要）。`lidar/phase-5/{dtm,dsm}/27700/gridded/NT27SW_50CM_*_PHASE5.tif` と `NT27SE` があることを確かめた。1枚約 430 MB。Phase 4 も同じ名前の決まり（`…/phase-4/…_PHASE4.tif`、1枚約 90 MB）。どの相がどこを覆うかは、Remote Sensing Portal の API（`api.remotesensing.data.gov.scot/search/product`）に範囲を送って調べる（R3+、§11） | 使う | [LiDAR for Scotland Phase 5](https://www.data.gov.uk/dataset/lidar-for-scotland-phase-5-dtm)、[AWS](https://registry.opendata.aws/scottish-lidar/) |
| フランス | IGN MNT、MNS LiDAR HD | 0.5m・1m | Licence Ouverte Etalab 2.0。「IGN – LiDAR HD, Licence Ouverte 2.0」。立入禁止空域（ZICAD）のタイルは欠ける | WMS-R（`data.geopf.fr/wms-r`、層 `IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93`・`…MNS…`、`image/x-bil;bits=32`）。ガイヤール城（8〜154 m）・ケリビュス城（331〜725 m）・ペイルペルテューズ城（448〜793 m）で、試しの 64×64 点がすべて有効な値だった | 使う | [MNT LiDAR HD](https://www.data.gouv.fr/datasets/mnt-lidar-hd)、[MNS LiDAR HD](https://www.data.gouv.fr/datasets/mns-lidar-hd/) |
| オランダ | AHN4 DTM、DSM | 0.5m | CC0。出典の義務は無いが「AHN（Rijkswaterstaat）、CC0」と書く | PDOK の WCS（`service.pdok.nl/rws/ahn/wcs/v1_0`、`dtm_05m`・`dsm_05m`、EPSG:28992）。GeoTIFF が返った | 使う | [data.overheid.nl](https://data.overheid.nl/dataset/47567-actueel-hoogtebestand-nederland--ahn--dtm) |
| スイス | swissALTI3D、swissSURFACE3D Raster | 0.5m・2m | swisstopo OGD。「© swisstopo」 | STAC（`data.geo.admin.ch/api/stac/v0.9`）。ベッリンツォーナの範囲で 1km タイル `swissalti3d_2022_2721-1116` などが返った | 使う | [alps-terrain-tiles.md](alps-terrain-tiles.md) §2.1 |
| ドイツ・ザクセン | DGM1（地表面は DOM1 を R1 で探す） | 1m | Datenlizenz Deutschland – Namensnennung 2.0（dl-de/by-2-0）。「Geodaten Sachsen」（INSPIRE の配信の記載）。SAGA の説明は CC BY 4.0 と書くが、どちらも加工・商用可なので州の記載に従う | 2km タイル。名前は UTM33 の左下の角の km。R3 で、配信（geodaten.sachsen.de）がこの環境から応答しなかった（§11） | 使う | [INSPIRE SN Höhe ATOM](https://gdk.gdi-de.org/geonetwork/srv/api/records/21ac04dd-ecc3-42ac-9aab-86766e339b30)、[OpenDTM-DE](https://opendem.info/opendtm_de.html) |
| ドイツ・バーデン＝ヴュルテンベルク | LGL の DGM1（XYZ）、DOM1（GeoTIFF） | 1m | Datenlizenz Deutschland – Namensnennung – Version 2.0（dl-de/by-2-0）。各 zip に入っている規約の PDF で確かめた（R3+）。出典の文は「Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0」。加工したものは、データを変えた旨を出典に書く（第3項） | Open GeoData Portal。ログイン不要。2 km タイル（東は奇数 km、北は偶数 km の南西の角）の zip を `opengeodata.lgl-bw.de/data/dgm/dgm1_32_<E>_<N>_2_bw.zip`・`…/data/dom1/dom1_32_<E>_<N>_2_bw.zip` から取る（R3+、§11） | 使う | [Open GeoData Portal](https://opengeodata.lgl-bw.de/) |
| オーストリア・ザルツブルク州 | Land Salzburg の ALS DGM 1 m、DOM 1 m | 1m | CC BY 4.0（data.gv.at の目録と州の OGD の記載、R3+）。出典の文は「Datenquelle: Land Salzburg, CC BY 4.0」とした | 市町村ごとの zip（1つの GeoTIFF、約 950 MB）。`static.salzburg.gv.at/sagisdaten_download/SAGIS_DATEN/ALS/<市町村番号>_{DGM,DOM}_tif.zip`、ログイン不要。座標系は MGI / Gauss-Krüger M31（EPSG:31258）。1接続が約 0.5 MB/s なので、範囲の並列読み出しで取る（R3+、§11） | 使う | [data.gv.at](https://www.data.gv.at/katalog/datasets/093d4dec-8397-4faf-b690-b8cbe9a9dc31) |
| オーストリア全国 | BEV の ALS DTM・DSM 1 m（EPSG:3035 の 50 km の COG） | 1m | CC BY 4.0 | `data.bev.gv.at/download/ALS/…`。R3+ で、配信の IP にこの環境からも WebFetch からも届かなかった（ENETUNREACH） | 使わない（州のデータで代える） | [INSPIRE](https://inspire-geoportal.ec.europa.eu/srv/api/records/7beed39a-cd40-4ebc-92c6-4571aa7f1be2) |
| 全域（中東を含む） | Copernicus DEM GLO-30 | 30m | 無償。加工・再配布・商用可（第4条）。加工したものには「produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved」と、責任を負わない旨の文「The organisations in charge of the Copernicus programme by law or by delegation do not incur any liability for any use of the Copernicus WorldDEM-30」を付ける（第6条）。**利用者が提供者を賠償請求から守る条項がある**（第7条。[alps-terrain-tiles.md](alps-terrain-tiles.md) §2.2 の記載が正しかった）。**地表面（DSM）であり、地形面ではない** | AWS S3 の `copernicus-dem-30m`（ログイン不要）。`N34_00_E036_00`・`N35_00_E036_00`・`N31_00_E035_00` のタイルがある | 使う（R5） | [規約](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Data/DEM/resources/license/License-COPDEM-30.pdf)、[AWS](https://registry.opendata.aws/copernicus-dem/) |
| スペイン | CNIG PNOA-LiDAR MDT02・MDS02（2 m、第2周期）、MDT01（0.5 m、第3周期、一部）、MDT05 | 0.5m・2m・5m | CC BY 4.0。IGN の利用条件（Orden FOM/2807/2015）が、IGN の製品の利用は CC-BY 4.0 の受け入れとし、加工したものは「Work derived from <製品> <日付> CC-BY 4.0 scne.es」と書く（R3+ で条件の英語版を読んで確かめた） | 配信（centrodedescargas.cnig.es）の1ファイルごとのダウンロードに reCAPTCHA があり、スクリプトから取らない（R3+）。WCS（`servicios.idee.es/wcs-inspire/mdt`）は MDT の 5 m まで、地表面は無い | 使わない（アンダルシアは州のデータで代える） | [IGN の利用条件](https://www.ign.es/web/resources/docs/IGNCnig/FOOT-Condiciones_Uso_eng.pdf) |
| スペイン全国（5 m） | IGN の MDT05（WCS の `Elevacion25830_5`） | 5m | CC BY 4.0（WCS の GetCapabilities の `AccessConstraints` が「CC BY 4.0 scne.es」）。出典の文は「Work derived from MDT05 CC-BY 4.0 scne.es」 | `servicios.idee.es/wcs-inspire/mdt`、ログイン不要。GeoTIFF は高さが 1 m 単位の整数に丸められるので、`format=ArcGrid`（小数3桁）で取る。地表面は無い（2026-12-22、§11） | 使う（1〜2 m の DEM が無い所の試作） | [WCS](https://servicios.idee.es/wcs-inspire/mdt?service=WCS&request=GetCapabilities) |
| スペイン全国（航空写真） | IGN の PNOA 正射写真（WMS `OI.OrthoimageCoverage`） | 0.25 m で取得 | CC BY 4.0（WMS の GetCapabilities の `AccessConstraints` が「CC BY 4.0 scne.es」） | `www.ign.es/wms-inspire/pnoa-ma`、ログイン不要。地表面の無い所で、壁と棟の形をなぞるのに使う（2026-12-22、§11） | 使う（なぞる元だけ。画像は保存データに入れない） | [WMS](https://www.ign.es/wms-inspire/pnoa-ma?service=WMS&request=GetCapabilities) |
| スペイン・カスティーリャ・イ・レオン | ITACyL の公開の置き場の LiDAR の MDE 2 m と点群 | 2m・点群 | 置き場にある規約（`LICENCIA-IGCYL-NC-2012.pdf`）が**非商用だけ**で、条件 2 に反する。州の目録 IDECyL の MDT の記載は CC BY 4.0 で食い違う | `ftp.itacyl.es/cartografia/02_Altimetria/`、ログイン不要（2026-12-22、一覧だけ見た） | 使わない（ITACyL に規約を確かめられれば候補） | [ITACyL](https://ftp.itacyl.es/cartografia/) |
| スペイン・アンダルシア | REDIAM（州の環境情報網）の MDE del PNOA-LiDAR de Andalucía 2020-21（MDT・MDS） | 1m | CC BY 4.0（REDIAM の目録の記載。PNOA の製品なので、出典は IGN の条件の形にした） | REDIAM の公開の共有（Nextcloud、`portalrediam.cica.es/descargas`）。州全体の1枚の COG（MDT 約 203 GB、MDS 約 284 GB）を、範囲の読み出しで窓だけ読める。ログイン不要（R3+、§11） | 使う | [REDIAM の目録](https://portalrediam.cica.es/geonetwork/srv/api/records/fb916b4f-76c4-4d8f-a3d2-4fd3641e509d) |
| ドイツ・バイエルン | LDBV の DGM1（LiDAR）、DOM20（空中写真の 20 cm の地表面） | 1m・0.2m | CC BY 4.0（Open Data の製品一覧 `opengeodata_datensaetze.json` の `produkt_lizenz` が DGM1・DOM20・Laserdaten とも CC BY 4.0。CC BY-ND 4.0 は別の製品。R3+）。出典の文は「Bayerische Vermessungsverwaltung – www.geodaten.bayern.de」 | 1 km タイル（南西の角の km）。`download1.bayernwolke.de/a/dgm/dgm1/<E>_<N>.tif`、`…/a/dom20/DOM/32<E>_<N>_20_DOM.tif`、ログイン不要。範囲の読み出しができる（R3+、§11） | 使う | [Open Data Bayern](https://geodaten.bayern.de/opengeodata/)、[利用条件](https://www.geodaten.bayern.de/odd/m/3/html/nutzungsbedingungen.html) |
| ドイツ・テューリンゲン | DGM1 | 1m | dl-de/by-2-0 | 州の Offene Geodaten | 使わない | [OpenDTM-DE](https://opendem.info/opendtm_de.html) |
| スロベニア | GURS の CLSS 2023–2025（循環レーザー測量）の DMR・DMP | 0.5m | CC BY 4.0（GURS の一般の利用条件「General terms and conditions for the use of geodetic data」2020-06-05。CLSS の配信のページには規約の記載が無いので、データの持ち主の GURS の条件による。R3+）。出典は「Surveying and Mapping Authority of the Republic of Slovenia」とデータの種類と日付 | 1 km タイルの LAZ（0.5 m の格子の点）。`assets.flycom.si/clss/raw/<測量地区>/zls/{dmr,dmp}/{DMR,DMP}_<E km>_<N km>.laz`、ログイン不要。閲覧ソフトの説明に「1日20件まで」とある。前の ARSO の DMR1（`gis.arso.gov.si/lidar/dmr1/`）は今は無い（R3+、§11） | 使う | [CLSS](https://clss.si/)、[GURS の利用条件](https://www.e-prostor.gov.si/fileadmin/struktura/EGP/General_terms.pdf) |
| スロバキア | ÚGKK SR の ALS 第2周期 DMR 6.0、DMP 2.0 | 0.5m | CC BY 4.0（zip 同梱の規約の PDF「License terms for Airborne Laser Scanning products」、著作者 ÚGKK SR、R3+） | `opendata.skgeodesy.sk/static/LLS/2_cyklus/LOT<番号>/LOT<番号>_{DMR6,DMP2}_etrs89_tm34.zip`（ロットごと 7〜14 GB、ログイン不要）。第1周期の全国の DMR 5.0 は1つの zip が約 200 GB で使えない。WCS（`inspirews.skgeodesy.sk`）と MAPKA（`zbgis.skgeodesy.sk`）はこの環境から届かなかった（R3+、§11） | 使う | [ALS の提供](https://www.skgeodesy.sk/geoportal-en/zbgis/als/provision-als-products/) |
| チェコ | ČÚZK DMR 5G | 点群（LAZ） | CC BY 4.0（「Podkladová data © ČÚZK」） | ATOM | 使わない | [ČÚZK 開放データ](https://www.cuzk.gov.cz/Uvod/Produkty-a-sluzby/Otevrena-data/Otevrena-data-zakladni-informace.aspx) |
| 全域 | JAXA ALOS AW3D30 | 30m | 商用・非商用とも無償、出典の表示が要る | 利用者登録が要る（条件 3 に反する） | 使わない | [JAXA](https://www.eorc.jaxa.jp/ALOS/en/dataset/aw3d30/) |

- 中東（シリア・ヨルダン・イスラエルなど）で、条件を満たす高解像度の公開 LiDAR は見つからなかった。GLO-30 を使う。
- GLO-30 の賠償の条項は、alps でも同じ条件で候補に挙げているので、条件 1〜3 に反するとはしない。参照の城の出典の表示（§5.3）に第6条の2つの文を必ず入れる。

### 3.2 DTM と DSM

- **DTM（地形面）**: 建物と木を除いた地面。参照の城の地形（格子の部品）にはこちらを使う。城の壁と建物は消え、中庭と周りの地面からならした面が残る。
- **DSM（地表面）**: 建物・壁・木の上面。DSM − DTM（フランスの MNH に当たる）で、城の壁・塔・建物の高さが出る。§5.2 の城の部品の平面と高さに使う。
- LiDAR の DTM は、石張りの切岸や岩盤を地面として残すことが多い。岩を削った堀や崖も写る。

## 4. 城の平面の元

| 元 | 使う所 | 判断 |
| :--- | :--- | :--- |
| LiDAR の DSM − DTM | 幕壁の線、塔と建物の床の形、高さ | 使う（推す案） |
| 文化財の登録（Historic England の指定範囲（OGL）、フランスの Mérimée、Wikidata（CC0）） | 城の範囲・年代・様式（`CastleStyle` に当てる）の根拠 | 使う。形はなぞらない |
| OpenStreetMap（`historic=castle`、`barrier=wall`、建物の輪郭、水域） | 見比べのためだけ | 形は使わない（判断 1）。ODbL は継承型で、OSM から作った形を含む保存データをリポジトリで配ると、その保存データにも ODbL が及ぶ |

- 30m の DEM しか無い中東の城では DSM も粗く、平面が取れない。城の平面は寸法の事実（幕壁の長さ・塔の数）から手で大まかに置く。

## 5. 保存データの形

### 5.1 地形

- 地形は、図枠を覆う格子の部品（`VectorReliefLatticePart`）1枚にする。`VectorRelief.parts = [lattice]`、`source: "settings"`。
- 格子の補間は、隣の 4 点の最小と最大の間に収めるので、値が行き過ぎない（`relief.ts` の `latticeHeight`、`heightmapEngine.ts` の `sampleLatticeHeight`）。それでも、格子の間隔より細い崖は丸まる。
- 格子の間隔と図枠の大きさは判断 2 で決める。目安は次の通り（値は 0.1m に丸め、JSON の1値を約6バイトとして見積もった）。

| 図枠 | 間隔 | 点の数 | JSON の大きさ（目安） |
| :--- | :--- | :--- | :--- |
| 800 m | 2 m | 401 × 401 = 16.1 万 | 約 1.0 MB |
| 1,200 m | 2 m | 601 × 601 = 36.1 万 | 約 2.2 MB |
| 1,200 m | 4 m | 301 × 301 = 9.1 万 | 約 0.6 MB |
| 1,200 m | 30 m（GLO-30） | 41 × 41 | 約 10 KB |

- 座標は、その国の平面直角の座標系（例: イギリス EPSG:27700、フランス EPSG:2154、オランダ EPSG:28992、スペイン EPSG:25830、ザクセン EPSG:25833、スイス EPSG:2056）で取り直す。城の中心を原点に、メートルで置く。CE の平面の y の向き（北が上か下か）は R1 で確かめて合わせる。
- 海・湖・川は `site.water` に置く。海は DTM の 0m の線から作り、川は DTM の谷の線を手で描く。水面の高さは `waterLevels`（`shoreMode: "heightmap-level"`）で DTM に合わせる。
- 今の地形には、城が使われていた頃には無かった変化（採石場、鉄道、道路の切り通し、埋めた堀、修復）が入る。直すのは、城の守りに関わる大きな変化（埋めた堀など）だけにする。手で彫って（地形の彫刻 `terrainSculpt` または土工 `ditch`）、直した所を参照の城の記録に書く。

### 5.2 城（低品質の部品）

| 城の部分 | 保存の形 | 3D |
| :--- | :--- | :--- |
| 幕壁 | 手で描いた壁の道（`role: "wall"`、`origin: "manual"`）と壁の環（`circuits`） | 既存の市壁の部品 |
| 門 | 壁の環の門（`gates`） | 既存の門の塔 |
| 塔・主塔・郭の中の建物 | 配置（`VectorPlacement`）。`display.provenance: "massing"`、`display.heightMeters` は DSM − DTM、`display.footprint` は DSM の形 | 押し出しの箱（`structureMassing.ts`。旧形式の取り込み `legacyCopy.ts` と同じ） |
| 稜堡・土塁 | 地形（DTM）にそのまま写る | 地面 |

- **城の水辺の規約**（`AGENTS.md`）は参照の城にも当てる。実在の城で幕壁が水の上に出る所（海の城の汀線など）は、壁の線を陸の側に寄せ、`verifyCeImportFidelity` の `wallWaterViolations` が 0 になるようにする。
- 城の部品の組み立て式の 3D（`castleKit.ts` の `createCastlePart`）で描く案は判断 3 で決める。

### 5.3 置き場所と記録

- 参照の城の保存データ: `src/city-editor/data/references/castles/<id>.json`（案）。判断 2 で 2 MB を超える大きさを許さない場合は、格子だけを `docs/analytics/raw/` に出し、取得と変換のスクリプトで作り直せるようにする（`AGENTS.md`「観測データの保存」）。
- 参照の城の一覧: `src/city-editor/data/references/castles/index.json`（案）。城ごとに次を持つ。
  - id、名前、国、緯度経度、座標系
  - 図枠と格子の間隔
  - DEM の出典の文と規約、取得日、元タイルの SHA-256
  - 立地の型（§6 の `FortTerrainArchetype`）
  - 手で直した所
- 出典の表示: [alps-terrain-tiles.md](alps-terrain-tiles.md) と同じく Encyclopedia の `feature:data-sources` に足す。CE で参照の城を開いた時にも、出典の文を表示する。

### 5.4 取得と変換のスクリプト

- `scripts/bakeCastleReference.mts`（`npx tsx scripts/bakeCastleReference.mts --castle <id>`）。保存データを `assertVectorDocument` で確かめてから書くため、`.mjs` ではなく TypeScript にした。元のデータは `temp/castle-reference-cache/<id>/`、下絵は `temp/castle-reference/<id>/`（どちらも Git 管理外）に置く。
- 城の一覧は `src/city-editor/data/references/castles/index.json`。スクリプトは焼いた城に `baked`（日付・座標系・図枠の中心・高さの幅・穴を埋めた割合・保存データと元データの SHA-256）を書き戻す。
- 流れ: 城の id → 国の DEM のタイルを取得 → 平面直角の座標系で切り出し → 間隔に取り直す → 格子の部品の JSON。DSM も同じ範囲で取り、DSM − DTM の画像を出す。この画像は手で城の部品を描く時の下絵にする。
- GeoTIFF の読み込みは `geotiff`（MIT、devDependencies）で行う（2026-12-19、利用者の判断）。座標の変換は依存を足さず、スクリプトの中で計算する。

## 6. 対象の城

立地の型は、砦の地形の型（`FortTerrainArchetype`、`generationSettings.ts`）に当てる。各型に1か所以上を置き、生成と比べられるようにする。R0（2026-12-18）で次の16か所に決めた。中心の緯度経度は Wikidata（CC0）の座標で、図枠の中心は城の中心と同じにする（エディンバラ城だけ、尾根を入れるため城の東 300 m に置く）。

### 6.1 ヨーロッパ（R1〜R3、間隔 2 m）

| id | 城 | 立地の型 | 中心（緯度, 経度） | 平面直角の座標（m） | 図枠 | DEM とタイル | 見どころ |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `gaillard` | ガイヤール城（Q1090492） | `escarpment-edge`・`river-bend` | 49.238128, 1.402753 | Lambert-93（EPSG:2154）、R1 で求める | 1,200 m | IGN WMS-R | セーヌ川の曲がりを見下ろす崖の上。岩を削った堀 |
| `bourtange` | ブルタング（Q670791） | `lowland-moated`（稜堡式） | 53.0067, 7.1917 | RD New（EPSG:28992）、R1 で求める | 1,200 m | AHN4 WCS | 星形要塞（`bastion-citadel` の比較） |
| `queribus` | ケリビュス城（Q667763） | `pinnacle` | 42.836667, 2.621667 | Lambert-93 | 800 m | IGN WMS-R | 尖った岩の頂の小さな城 |
| `peyrepertuse` | ペイルペルテューズ城（Q944597） | `ridge-crest` | 42.8708, 2.55537 | Lambert-93 | 800 m | IGN WMS-R | 細長い岩の尾根に並ぶ郭 |
| `edinburgh` | エディンバラ城（Q212065） | `crag-and-tail` | 55.9487, −3.20073 | BNG（EPSG:27700）E 325112、N 673503 | 1,200 m（中心は城の東 300 m） | Scotland Phase 5、NT27SW・NT27SE | 氷河の削り残しの岩と、東へ下がる尾根（ロイヤル・マイル） |
| `konigstein` | ケーニヒシュタイン要塞（Q700562） | `mesa` | 50.919060, 14.058133 | UTM33（EPSG:25833）E 433795、N 5641247 | 1,200 m | ザクセン DGM1、2km タイル（左下 E 432・434 km、N 5640 km の2枚） | テーブル状の岩山の縁を壁で囲む |
| `bellinzona` | ベッリンツォーナのカステルグランデ（Q664376） | `mountain-pass` | 46.19304, 9.0225 | LV95（EPSG:2056）、タイル 2721〜2723／1116〜1117 | 1,200 m | swissALTI3D（2022） | 谷をふさぐ城と壁。モンテベッロ城は図枠の東の端に入る |
| `corfe` | コーフ城（Q1236511） | `ridge-crest`（谷の切れ目） | 50.6399, −2.0589 | BNG E 395931、N 82247（SY9582） | 800 m | EA LiDAR | パーベックの丘の切れ目の丘の上 |
| `bamburgh` | バンバラ城（Q2026185） | `coastal-headland` | 55.609361, −1.711003 | BNG E 418304、N 635122（NU1835） | 800 m | EA LiDAR | 海辺の玄武岩の岩の上 |
| `harlech` | ハーレック城（Q540964） | `coastal-headland`（昔の海岸） | 52.860004, −4.109164 | BNG E 258097、N 331253（SH5831） | 800 m | Wales COG | 昔の海岸の崖の上 |
| `bodiam` | ボディアム城（Q639208） | `lowland-moated` | 51.00226, 0.54353 | BNG E 578559、N 125620（TQ7825） | 800 m | EA LiDAR | 水堀の中の四角い城 |
| `beeston` | ビーストン城（Q539538） | `cuesta-crest` | 53.128654, −2.693541 | BNG E 353691、N 359279（SJ5359） | 800 m | EA LiDAR | 東へ傾く三畳紀の砂岩の層が作る岩山で、崖の側と緩い側がある。崖が三方という記載もあるので、型が合うかは R3 で DTM を見て確かめる |
| `conwy` | コンウィ城（Q756830）と町の城壁（Q5166765） | `coastal-headland`（河口の岩） | 53.280149, −3.825629 | BNG。図枠の中心 E 278126、N 377563（R3+ で焼いた値） | 1,200 m（中心は城の西 250 m・北 100 m） | Wales COG | 河口の岩の上の城と、町を囲む三角形の城壁（§6.3 で追加） |
| `hohenzollern` | ホーエンツォレルン城（Q156457） | `pinnacle` | 48.323561, 8.9674 | UTM32（EPSG:25832）E 497583、N 5352264 | 1,200 m | LGL DGM1・DOM1、2 km タイル 495・497／5350・5352 の4枚 | ひとつだけ離れて立つツォラーベルクの頂の、稜堡で囲んだ城（§6.3 で追加） |
| `hohenwerfen` | ホーエンヴェルフェン城（Q877023） | `mountain-pass` | 47.48292, 13.18851 | MGI / GK M31（EPSG:31258）E 439141、N 260468 | 1,200 m | Land Salzburg ALS、ヴェルフェン（市町村番号 50424） | ザルツァッハ谷をふさぐ岩山の上の城。谷を川・鉄道・道が抜ける（§6.3 で追加） |
| `bojnice` | ボイニツェ城（Q1520849） | `summit-crag` | 48.779963, 18.577688 | ETRS89-TM34（EPSG:3046）E 322054、N 5405826 | 800 m | ÚGKK ALS 第2周期、LOT16（Prievidza） | 町の端のトラバーチンの岩山と空堀を、外郭が囲む（§6.3 で追加） |
| `bled` | ブレッド城（Q2049047） | `escarpment-edge` | 46.370089, 14.100929 | D96/TM（EPSG:3794）E 430828、N 137102 | 800 m | CLSS 2023–2025、測量地区 04-jesenice（2025-04-09） | ブレッド湖の北の崖の上の城（§6.3 で追加） |
| `culzean` | カルザン城（Q899545） | `coastal-headland` | 55.354639, −4.789292 | BNG E 223268、N 610279 | 800 m | Scotland Phase 4、NS21SW・NS20NW | クライド湾に面した崖の縁の館。城壁は無い（§6.3 で追加） |
| `chambord` | シャンボール城（Q205367） | `lowland-moated` | 47.616111, 1.517222 | Lambert-93 E 588621、N 6725016 | 800 m | IGN WMS-R | 運河で囲んだ平地の宮殿。主塔と4つの円塔、低い外郭（§6.3 で追加、見本だけ） |
| `chenonceau` | シュノンソー城（Q193215） | `lowland-moated` | 47.325, 1.0706 | Lambert-93 E 554288、N 6693411 | 800 m | IGN WMS-R | シェール川をまたぐ回廊の城と、堀で囲んだ前庭（§6.3 で追加、見本だけ） |
| `versailles` | ヴェルサイユ宮殿（Q2946） | `lowland-moated` | 48.804722, 2.120278 | Lambert-93 E 635389、N 6856432 | 1,200 m | IGN WMS-R | 台地の端の宮殿と、西へ下がる庭園、スイス人の池（§6.3 で追加、見本だけ） |
| `alhambra` | アルハンブラ宮殿（Q47476） | `ridge-crest` | 37.17634, −3.58821 | ETRS89 / UTM 30N（EPSG:25830）E 447784、N 4114597 | 1,200 m | REDIAM 2020-21 | サビーカの丘の細長い台地を囲む城壁と、アルカサバ・ナスル朝宮殿（§6.3 で追加） |
| `alcazar-seville` | セビーリャのアルカサル（Q498261） | `lowland-moated` | 37.384426, −5.991187 | ETRS89 / UTM 30N E 235170、N 4141719 | 800 m | REDIAM 2020-21 | 平らな旧市街の中の宮殿と庭園（§6.3 で追加、見本だけ） |
| `neuschwanstein` | ノイシュヴァンシュタイン城（Q4152） | `ridge-crest` | 47.557489, 10.749442 | UTM32（EPSG:25832）E 631611、N 5268602 | 1,200 m | LDBV DGM1・DOM20、1 km タイル 630〜632／5267〜5269 の9枚 | ペラート峡谷の上の岩の尾根の城館（§6.3 で追加、見本だけ） |
| `alcazar-segovia` | セゴビアのアルカサル（Q557337）と旧市街 | `river-bend` | 40.9525, −4.1325 | ETRS89 / UTM 30N、図枠の中心 E 405336、N 4533902 | 2,000 m・間隔 5 m（中心は城の東 650 m・南 200 m） | IGN MDT05（WCS） | エレスマ川とクラモーレス川の谷に挟まれた尾根の先の城と、市壁が囲む旧市街の台地（試作。市壁と城の棟は PNOA の航空写真からなぞった） |

- 前に `cuesta-crest` の候補にしたロアーレ城（スペイン）は、ビーストン城に替えた。イングランドの EA LiDAR でまとめて取れ、スペインのデータを足さずに済むため。
- BNG の座標は、WGS84 から OSGB36 へのヘルマート変換と横メルカトルで求めた（誤差は数 m）。タイルの名前を決めるための値で、取り直しは R1 のスクリプトで行う。

### 6.2 中東（R5、間隔 30 m のまま）

| id | 城 | 立地の型 | 中心（緯度, 経度） | 図枠 | GLO-30 のタイル | 見どころ |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `krak` | クラック・デ・シュヴァリエ（Q177549） | `ridge-crest`（尾根の先） | 34.756944, 36.294722 | 1,200 m | `N34_00_E036_00` | 尾根の先の同心円の城 |
| `saladin` | サラディン城（Q277531） | `ridge-crest`（尾根の先） | 35.595833, 36.057222 | 1,200 m | `N35_00_E036_00` | 岩を削った堀（深さ約 28 m、幅約 15 m） |
| `kerak` | ケラク城（Q844694） | `ridge-crest`（尾根の先） | 31.180556, 35.701389 | 1,200 m | `N31_00_E035_00` | 町の端の尾根の先 |
| `masada` | マサダ（Q186312） | `mesa` | 31.315556, 35.353889 | 1,200 m | `N31_00_E035_00` | 死海の西のテーブル状の岩山 |

- 30 m の格子は、細かく取り直しても情報が増えないので、そのまま格子の部品にする（41 × 41 点）。
- GLO-30 は地表面なので、城の壁と建物の高さが 30 m で均されて地面に混じる。城の上は手で均してから城の部品を置く。
- 堀などは土工（`ditch`、`scarp`）と岩体（`rock-mass`）で手で足し、手で足した所を記録に書く。

### 6.3 追加の城（R3+、2026-12-19）

旅行誌の記事「The 26 most beautiful castles in Europe」（Condé Nast Traveller）の26城のうち、§6.1・§6.2 に無い25城を、§2 の条件で分けた。バンバラ城は §6.1 にある。利用者の判断（2026-12-19）で、A と B を順に足す。

**A. 今の取得の方法で作れる**

| id | 城 | 立地の型（案） | DEM | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| `conwy` | コンウィ城（ウェールズ） | `coastal-headland` | Wales COG（`wales-lidar`） | 作った（§11） |

**B. 規約か取得の方法を確かめれば作れる見込み（1 m 級）**

上から順に足す。

| 順 | 城 | 立地の型（案） | DEM | 確かめること |
| :--- | :--- | :--- | :--- | :--- |
| 1 | ホーエンツォレルン城（ドイツ・バーデン＝ヴュルテンベルク） | `pinnacle` | LGL の DGM1・DOM1（dl-de/by-2-0、無償） | 作った（§11） |
| 2 | ホーエンヴェルフェン城（オーストリア） | `mountain-pass` | Land Salzburg の ALS DGM・DOM 1 m（CC BY 4.0）。BEV の全国のデータは配信に届かなかった | 作った（§11） |
| 3 | ボイニツェ城（スロバキア） | `summit-crag` | ÚGKK の第2周期 DMR 6.0・DMP 2.0（0.5 m、CC BY 4.0） | 作った（§11） |
| 4 | ブレッド城（スロベニア） | `escarpment-edge` | GURS の CLSS 2023–2025 DMR・DMP（0.5 m、CC BY 4.0） | 作った（§11） |
| 5 | カルザン城・アイリーン・ドナン城（スコットランド） | `coastal-headland` | LiDAR for Scotland（Phase 5 以外） | カルザン城は Phase 4 で作った（§11）。アイリーン・ドナン城は、どの相・調査も覆っていないので作らない（2026-12-19 利用者の判断） |
| 6 | シャンボール城・シュノンソー城・ヴェルサイユ宮殿（フランス） | `lowland-moated` | IGN LiDAR HD | 作った（§11）。守りの城ではなく宮殿なので R4 の比べには使わず、見本にとどめる。ヴェルサイユも立入禁止空域（ZICAD）で欠けていなかった |
| 7 | セゴビアのアルカサル・アルハンブラ宮殿・セビーリャのアルカサル（スペイン） | `river-bend`・`ridge-crest` | CNIG MDT02（2 m）。アンダルシアは REDIAM の 1 m | アルハンブラ宮殿とセビーリャのアルカサルを作った（§11）。規約は CC BY 4.0 で問題ないが、CNIG の配信に reCAPTCHA があるので、セゴビアのアルカサル（カスティーリャ・イ・レオン）は作らないとした（2026-12-19 利用者の判断）が、2026-12-22 の指示で IGN の 5 m の MDT と PNOA の航空写真で試作した（§11） |
| 8 | ノイシュヴァンシュタイン城（ドイツ・バイエルン） | `ridge-crest` | LDBV の DGM1・DOM20（CC BY 4.0） | 作った（§11）。19世紀の城館なので、R4 の比べには使わず見本にとどめる |

**C. 足さない（今は）**

- 1 m 級の公開データが見つからない: ペーナ宮殿（ポルトガル）、グアイタの塔（サンマリノ。2026-12-22 に調べ直して中止、§11）、ミラマーレ城・カステル・デル・モンテ（イタリア）、コルヴィン城・ブラン城（ルーマニア）、トラカイ島城（リトアニア）、カイルモア修道院（アイルランド）。GLO-30 なら R5 と同じ作り方になる。
- デンマークの DHM は利用者の登録とトークンが要り、条件 3 に反する: フレデリクスボー城、イーエスコウ城。
- 格子の地形で表せない: プレジャマ城（崖の洞窟の口の城。張り出しは高さの格子に乗らない）。

## 7. 生成との比べ方（R4）

- 監査 `fortCastleScarpAudit.cli.test.ts` と同じ指標を、参照の城で測る。
  - 城壁の外の落差: `dropAt10`・`dropAt20`・`dropAt40`
  - 平らな犬走りの割合: `flatBermShare`
  - 崖までの距離: `scarpDistance`
  - 崖の割合: `cliffBeyond20Share`・`cliffBeyond40Share`
  - 登城路の勾配: `routeMaxGrade10m` など（登城路を描いた城だけ）
- 監査は砦の生成の結果を測るので、文書を受けて測る関数を切り出す。
- 立地の型ごとに、参照の城の値と、生成した砦（同じ型を指定して数十枚）の値を並べる。生成の目標の幅を記録し、砦の地形の設計書（[ce-meshless-fort-castle-scarp.md](ce-meshless-fort-castle-scarp.md) など）の手当ての根拠にする。
- 記録は `docs/analytics/ce-meshless-real-castle-references-r4-<日付>.md` に置く。

## 8. 段階

| 段階 | 内容 | 終わりの条件 |
| :--- | :--- | :--- |
| R0 | §3.1 の「要確認」の規約を確かめる。§6 の城を決める。各城の図枠と使うタイルを決める | 城ごとの出典の文と規約が一覧に揃う |
| R1 | `bakeCastleReference.mts` で DTM・DSM を取得し、格子の部品の JSON と DSM − DTM の下絵を作る。CE の y の向きを確かめる。GeoTIFF の読み込みと座標の変換の依存を決める（§11） | ガイヤール城とブルタングの地形が CE で開け、等高線が元の DTM と合う |
| R2 | 城の部品（壁の道・門・押し出しの配置）と水を置き、参照の城の保存データにする | `assertVectorDocument` を通り、`wallWaterViolations` が 0。3D で城と地形が見える |
| R3 | §6 のヨーロッパの残りの城を作る | 立地の型ごとに1か所以上が揃う |
| R4 | §7 の比較 | 立地の型ごとの目標の幅を記録する |
| R5 | 中東の城を GLO-30 と手の彫り込みで作る | 4か所が開け、手で足した所が記録にある |

## 9. 利用者の判断

2026-12-18、利用者の判断で 1〜4 はすべて推す案 A に確定した。

| # | 判断 | 推す案 | ほかの案 |
| :--- | :--- | :--- | :--- |
| 1 | 城の平面の元 | **A**: LiDAR の DSM − DTM と事実の寸法だけ。OSM の形は使わない | B: OSM の形も使い、その保存データを ODbL として配る |
| 2 | 格子の間隔と図枠 | **A**: 図枠 800〜1,200m・間隔 2m（1〜2.2 MB）。リポジトリに入れる | B: 間隔 4m（約 0.6 MB）と崖の土工の二段。C: 2m の格子は Git 管理外に出し、スクリプトで作り直す |
| 3 | 城の部品の 3D | **A**: 既存の押し出しの箱（`display.provenance: "massing"`）と市壁の部品。保存データの版は上げない | B: 組み立て式の部品（`castleKit.ts`）を、保存した寸法で立てる新しい配置の種類を足す |
| 4 | 参照の城の開き方 | **A**: CE の読み込み（保存データを開く）だけ | B: 生成パネルに「参照の城」の一覧を足し、選んで開く |

## 10. 確かめ方

- R1・R2 の受入: CE で開いた参照の城を、元の DTM の陰影図と同じ向き・同じ大きさで並べ、スクリーンショットで地形の形（崖・堀・川の曲がり）が合うことを見る。
- テスト: 参照の城の保存データが `assertVectorDocument` を通り、城の水辺の規約に反しないことを、一覧の全件で確かめる単体テストを1本だけ足す。
- 性能: 36 万点の格子で、CE の読み込み・3D の描画・地形の彫刻（`terrainSculpt`）・水系の計算（`heightmapHydrology`）にかかる時間を R1 で測る。遅い時は判断 2 の B・C に移る。

## 11. 実装の記録

### 2026-12-18: R0（規約の確認・対象の城・図枠とタイル）

- **規約**: §3.1 の「要確認」を確かめ直した。
  - ウェールズ: Welsh Government 2020–2023 のタイル一覧も、今は OGL と書かれている。食い違いは解けた。
  - Copernicus GLO-30: 規約の全文（3ページ）を読んだ。第7条に、利用者が提供者を賠償請求から守る条項がある。前の版の本書の「見つからなかった」は誤りで、alps の記載が正しかった。第6条の出典の文と、責任を負わない旨の文を付ける義務がある。GLO-30 は地表面（DSM）である。
  - スコットランド: Phase 5 の DTM・DSM が OGL v3 で、AWS からログインなしで取れる。
  - ザクセン: 州の配信の記載は dl-de/by-2-0、SAGA の説明は CC BY 4.0 で食い違う。どちらも加工・商用可なので州の記載に従う。
  - スペイン・バイエルン・テューリンゲン・チェコ: 対象の城が無いので使わない。バイエルンの DGM1 の規約は、使う時に確かめる。
- **対象の城**: §6 の16か所（ヨーロッパ12、中東4）に決めた。`cuesta-crest` はロアーレ城からビーストン城に替えた。座標は Wikidata から取った。
- **取得を試した結果**（§3.1 の「取得」の欄）:
  - IGN の WMS-R（フランス3か所）、PDOK の WCS（オランダ）、swisstopo の STAC（スイス）、AWS の S3（スコットランド・GLO-30）は、ログインやキーなしで取れた。
  - EA の WCS（イングランド4か所）は、GetCoverage が数回で 429 を返した。
  - ザクセンの取得の URL は見つけられなかった。
  - R1 の試験の城は、すぐ取れるガイヤール城とブルタングに替えた（前はボディアム城）。
- **R1 で決めること**:
  1. 手元に GDAL・proj・`geotiff` が無い。
     - フランスは WMS-R から平面直角の座標系（Lambert-93）の生の値（BIL）を直接取れるので、どれも要らない。
     - ほかは GeoTIFF の読み込みが要る。`geotiff`（MIT）を devDependencies に足すことを推す。
     - 座標の変換は `proj4`（MIT）を足すか、横メルカトルとヘルマート変換を自前で書く（R0 で書いた計算は 40 行程度）。
  2. EA の取得の方法: 5km タイルの一括取得か、WCS を間をあけて呼ぶか。
  3. ザクセンの DGM1 のタイルの URL と、地表面（DOM1）があるか。
  4. スコットランドのタイルは1枚約 430 MB。COG なら範囲の読み出しで済むかを確かめる。
- 文書だけの変更なので、lint とテストは実行していない。

### 2026-12-19: R1（取得と変換のスクリプト、ガイヤール城とブルタング）

- **依存**: `geotiff`（3.0.5、MIT）を devDependencies に足した（利用者の判断）。
- **スクリプト** `scripts/bakeCastleReference.mts`:
  - 取得の方法は2つ作った。
    - `ign-lidar-hd`: IGN の WMS-R から Lambert-93 の生の値（BIL）を取る。座標の変換は Lambert 正角円錐図法をスクリプトの中で計算する。
    - `ahn4`: PDOK の WCS に、ETRS89 / UTM 32N（EPSG:25832）への変換と 1 m への縮小を頼む。オランダの RD（EPSG:28992）は計算が重いので、サーバーに任せた。
  - 取ったものは 1 m の格子。DTM の穴（建物と水）は、穴ごとに縁の一番低い高さで埋める。水堀は岸の高さで平らになる。
  - 格子の点で 2 m ごとに双線形で取る。行 0 は図枠の南の端（局所の −y）。
  - 保存データは、町の無い地形だけの文書にした。
    - Terrain モードと同じく、`site.domain` は空、`context.terrainSummary` を持つ。砦の地形の型（`FortTerrainArchetype`）から Terrain の地形の型への対応表は、スクリプトの `TERRAIN_OF` にある。
    - 起伏（`environment.relief`）は格子の部品1枚だけで、`channelMode: "follow-heightmap"`、`shoreMode: "heightmap-level"`。
- **検証の上限**: 起伏の検証（`validation/environment.ts`）は、格子の部品を 65,536 点、部品の JSON を 200,000 文字までに抑えていた。601 × 601 点（判断 2）が通らないので、次のように直した。
  - 格子の部品だけ、上限を `MAX_RELIEF_LATTICE_POINTS`（640 × 640）にした。
  - 文字数の上限を格子の部品には掛けないようにした。高さは1つずつ有限かを確かめているため。
  - 理由はコードのコメントに書いた。格子を粗くすれば上限は変えずに済むが、それは判断 2 を変えることになる。
- **結果**:

| 城 | 格子 | 高さ | 穴を埋めた割合（DTM・DSM） | 保存データ | 読み込み（JSON の解析・検証） |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `gaillard` | 601 × 601 | 8.1〜155.3 m | 0%・0% | 1.75 MB | 6 ms・10 ms |
| `bourtange` | 601 × 601 | 3.6〜11.8 m | 13.8%・9.0% | 1.37 MB | 9 ms・6 ms |

- **CE で確かめたこと**（Chrome、`Meshless` で保存データを開いた）:
  - 2D の等高線と 3D の地形は、元の DTM の陰影図と同じ向き・同じ位置だった。
    - ガイヤール城: 西のセーヌ川の岸の崖、城の二重の堀、北東の谷。
    - ブルタング: 星形の稜堡と堀、南東の外塁。
  - CE の平面は +y が北（3D は北が −Z、`scene3d.ts`）で、行 0 を南にした向きが正しい。
  - ブラウザーの誤りは出なかった（ページの資源の 404 が1件あったが、保存データとは関係しない）。
  - 水はまだ置いていないので、セーヌ川と堀は地面として描かれる（R2）。
- **下絵**: 陰影図（`dtm-hillshade.png`）と DSM − DTM（`ndsm.png`）を出した。ガイヤール城の DSM には、図枠の南東に値の無い四角い区画がある（IGN の MNS の欠け）。城の周りは揃っている。
- **R3 に残すこと**:
  - スコットランド・ウェールズ・GLO-30 の COG は、`geotiff` の `fromUrl` で一部だけ読めた（1回5〜7秒）。取得の方法を足せば使える。
  - EA の WCS は、日を改めても GetCoverage が 429 を返す。5km タイルの一括取得のファイル名の決まりも見つからなかった。イングランドの4か所（コーフ城・バンバラ城・ボディアム城・ビーストン城）は、取得の方法が決まるまで止める。
  - ザクセンのタイルの URL は見つかっていない。
- テスト: `src/city-editor/data/references/castles/references.test.ts` を足した。焼いた城の保存データが `assertVectorDocument` を通り、格子が図枠を覆うことを確かめる。これと、起伏の検証を使う既存のテスト4本（`terrain.test.ts`、`rockMass.test.ts`、`fortTerrain.test.ts`、`heightmapEngine.test.ts`）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R2（水と城の部品、ガイヤール城とブルタング）

- **部品の置き方** `scripts/castleReferenceParts.mts`: 城ごとの `src/city-editor/data/references/castles/<id>.parts.json` を、`bakeCastleReference.mts` が地形の後に置く。
  - **水**（`site.water`、水面は `relief.waterLevels`）は元データから作る。LiDAR は水の底を測れないので、水の下の地面は `depthMeters` だけ下げた。
    - `no-return`: DTM と DSM のどちらにも値が無い所。LiDAR は水面で返らないため（AHN）。
    - `below`: 決めた高さ以下の地面がまとまった所（IGN。水面は仮想の点で平らに埋められている）。
    - 面積が `minAreaMeters2` 以上のまとまりだけを残す。輪郭は既存の `extractWaterPolygonsFromCellMask` で取る。
  - **幕壁**: DSM − DTM と陰影図から手でなぞった閉じた壁の道（`role: "wall"`、`origin: "manual"`）と壁の環。入れ子は `parent`。
  - **門**: 指定した点に一番近い区間の中ほどに置き、壁を横切る短い道（片側 9.5 m）を付ける（`createVectorGate`）。
  - **主塔・塔**: なぞった床の形を押し出しの配置（`modelId: "reference:massing"`、`display.provenance: "massing"`）にした。高さは床の中の DSM − DTM の上位 10% の値。
  - **家**: `buildings: "no-return-ground"` は、DTM に穴があり DSM に値がある所を家とする。四角い形だけを残す。
    - 残す条件: 面積 25〜3,000 m²、短い辺 3 m 以上、縦横比 8 以下、外接長方形の 45% 以上を埋める、水に接しない。
    - 水際の木や橋、木の下の道を家と見誤らないための条件である。
- **ガイヤール城**:
  - 水: セーヌ川を水面 9.0 m の水域1つにした（22.6 万 m²、深さ 2 m と仮定）。
    - 8.75 m では、川の仮想の点の三角形の一部（8.8 m）が陸として残った。9.0 m に上げて大半は消えたが、小さな三角形が岸に少し残る。
  - 幕壁3つ（内郭・中郭・外郭。内郭は中郭の内側）と門3つ（内郭は中郭へ、中郭と外郭は堀を挟んで向き合う）。
  - 押し出し3つ（主塔、外郭の塔2つ）。
  - 町（レ・ザンドリ）の家は、IGN の DTM に穴が無いので置いていない。
- **ブルタング**:
  - 水: 水堀と池を、水面の高さごとに7つの水域にした（12.7 万 m²、深さ 1.5 m と仮定）。
  - 家: 287 軒。
  - 幕壁は置いていない。ブルタングの稜堡と塁は土で、DTM の地形にそのまま写っているため。石の幕壁として描くと、土の塁の上に石の壁が立ってしまう（§5.2 の「稜堡・土塁は地形に写る」）。
- **検証**:
  - 2つとも `assertVectorDocument` を通った。
  - 城の水辺の規約（`detectWallWaterViolations`、2 m）の違反は 0。スクリプトは違反があると書き出さない。
  - 保存データは 1.77 MB・1.56 MB。
- **CE で確かめたこと**（Chrome、3D で拡大）:
  - ガイヤール城: 堀を巡る3つの幕壁が地形の上に立ち、壁の塔は CE が自動で足した。主塔と外郭の塔は円柱、門の道も描かれた。
  - ブルタング: 星形の水堀と、要塞の中と北西の村の家が描かれた。
  - ブラウザーの誤りは出なかった。
- **気づいたこと**: 3D の地面に、数 m 角の段々が見える（特にガイヤール城の堀の斜面）。格子は 2 m なので、3D の地面を作る時の細かさが格子より粗いと考えられる。R4 の比較の前に原因を調べる。
- **確認用の画像**: `temp/castle-reference/<id>/parts.png` に、陰影図の上の水（青）・壁（赤）・門の道（緑）・押し出し（黄）を出す。
- テスト: `references.test.ts` に城の水辺の規約の検査を足した（2件通過）。`npm run lint` は指摘なし。

### 2026-12-19: R3（ヨーロッパの残りの城）

- **取得の方法を4つ足した**（`bakeCastleReference.mts`）:
  - `scotland-phase5`: AWS の COG を、範囲の読み出しで窓だけ読む。5 km タイルの名前（NT27SW など）は BNG の座標から決める。
  - `wales-lidar`: DataMapWales の全域の COG を、窓だけ読む。
  - `swissalti3d`: swisstopo の STAC で 1 km タイルごとに一番新しい 0.5 m の COG を選び、窓だけ読む。地表面は swissSURFACE3D Raster。
  - `ea-lidar`: EA のタイルサービスを使う。`environment.data.gov.uk/tiles/collections/survey/search` に範囲を送るとタイルの名前が返り、`…/tiles/collections/survey/<product>/2022/1/<タイル>` から 5 km タイルの zip（1枚約 70 MB）がログインなしで取れる。地表面は最終反射の DSM。R0 の WCS の 429 は、この方法では起きなかった。
- **座標の変換を足した**:
  - BNG: WGS84 から OSGB36 へ OS の7パラメーターのヘルマート変換（数 m）をしてから、横メルカトル。
  - LV95: swisstopo の近似式（約 1 m）。
  - 取り違えが無いことは、各城の陰影図で城が図枠の決めた位置にあることで確かめた。ベッリンツォーナだけ、カステルグランデが中心から西に約 100 m ずれた。Wikidata の座標のずれと考えられ、城は図枠に収まっている。
- **COG の読み出し**: object storage が範囲の要求の連続を断ることがある（HTTP/2 の REFUSED_STREAM）。タイルごとに3回まで、間をあけて読み直すようにした。
- **家の取り方を足した**（`castleReferenceParts.mts`）:
  - `buildings: "planar-roofs"`: DTM より 2.5 m 以上高く、DSM が平らな所を屋根とする（1 m の Laplacian の絶対値が 1.2 未満）。屋根は平面、木の頂は凸凹なので区別できる。
  - EA・スコットランド・ウェールズ・スイスの DTM は建物の下も埋めてあり、AHN の穴の方法が使えないため。
  - `buildingsWithin` で、家を置く範囲を絞れる。保存データを大きくしすぎないため。
- **門の道**:
  - 道の幅が門の幅を超えると、門の検査（`validateGateGeometry`）に通らない。道の幅を門の幅に合わせて細くした。
  - 近い2重の壁では、片方の門の道がもう片方の壁を横切る。`reachMeters` で道を短くできるようにした（ハーレック城）。
  - 門の検査に落ちた時は、どの規則に落ちたかを出す。
- **焼いた城**: 11か所（R1〜R2 の2か所を含む）。すべて検証と城の水辺の規約を通った。

| 城 | 出典 | 格子 | 水 | 幕壁・門 | 押し出し | 家 | 保存データ |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `queribus` | IGN | 401² | — | 1・1 | 主塔 | — | 0.94 MB |
| `peyrepertuse` | IGN | 401² | — | 1・1 | 下の城の主塔 | — | 0.94 MB |
| `edinburgh` | Scotland | 601² | — | 1・1 | — | 86 | 1.80 MB |
| `bellinzona` | swisstopo | 601² | — | 1・1 | 白い塔・黒い塔 | 145 | 2.18 MB |
| `corfe` | EA | 401² | — | 1・1 | 主塔 | 67 | 0.81 MB |
| `bamburgh` | EA | 401² | 海（−0.5 m 以下、2.9 万 m²） | 1・1 | 主塔 | 87 | 0.77 MB |
| `harlech` | Wales | 401² | — | 2・2（外郭と内郭） | 隅の塔4・門楼 | 264 | 0.84 MB |
| `bodiam` | EA | 401² | 水堀（7.3 m、1.4 万 m²） | 1・1 | 隅の塔4・門の塔2 | 17 | 0.71 MB |
| `beeston` | EA | 401² | — | 2・2（外郭と内郭） | — | — | 0.80 MB |

- **幕壁の線**: 陰影図と DSM − DTM を見て手でなぞり、確認用の画像で重なりを見て直した（バンバラ城は南の線を外へ、ビーストン城は外郭を台地の縁へ）。ビーストン城は、北が崖、南東が緩い斜面で、`cuesta-crest` に当てた型と合う。
- **保存データの合計**: 13 MB（11か所）。
- **ケーニヒシュタイン要塞は保留**: ザクセンの配信（geodaten.sachsen.de）が、この環境からも WebFetch からも応答しなかった（タイムアウト）。時間をおいて取得の URL を調べ直す。
- **CE で確かめたこと**（Chrome、3D で拡大）:
  - ボディアム城: 水堀の中の島と北の土手道、四角い幕壁。
  - エディンバラ城: 岩山の縁の幕壁と、城の中の建物。
  - ハーレック城: 外郭と内郭、門楼、村の家。
  - ブラウザーの誤りは出なかった。
- **気づいたこと**:
  - CE は手で描いた壁にも壁の塔を自動で立てる（`wallTowerSpacingMeters`）。そのため、なぞった隅の塔（押し出し）と CE の塔が二重に立つ（ハーレック城・ボディアム城）。R4 の後に、参照の城では壁の塔を立てないか、なぞった塔を置かないかを決める。
  - 3D の地面の段々（R2 の記録）は、ハーレック城でも見えた。
- テスト: `references.test.ts`（焼いた11か所、11件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: 3D の地面の段々の原因（R4 の前の調査）

- **現象**: 参照の城の 3D の地面に、数 m 角の四角い明暗の継ぎはぎと、斜面の鋸歯状の段が見える。ガイヤール城の堀の斜面、ハーレック城で目立つ。
- **3D の地面の作り方**（`renderData.ts` の `terrain.hasRelief` の分岐）:
  - 基本の格子は `count = clamp(ceil(extent / 4), 64, 384)`。図枠 800 m・1,200 m では 4 m 間隔で、参照の城の格子（2 m）の半分の細かさになる。
  - 急なセル（4 点の高低差 > 4 m × `NATURAL_CLIFF_CELL_GRADE`）と、切土のあるセル、その上下左右のセルだけを、`sub = 4` で 1 m に細かくする（`refined`）。自然の崖のセルは急な順に `MAX_NATURAL_CLIFF_CELLS`（4,000）個まで。
- **原因1（四角い継ぎはぎ）: 細かくしたセルの縁で、法線と色が途切れる。**
  - 細かくしたセルは、四隅も含めて自分の頂点を新しく作り、隣のセルと頂点を共有しない。`scene3d.ts` の `computeVertexNormals` は共有する頂点の中でしか法線を平均しないので、細かくしたセルの縁ごとに法線が途切れ、4 m 角の明暗の線が出る。
  - 細かくしないセルに接する縁は直線で補間する（`snapLeft` など）。一方、そのすぐ内側の 1 m の点は本当の高さなので、縁に沿って折れ目ができる。
  - 色も、崖のセルは 1 m の傾きで塗り、その隣の細かくしただけのセルは 4 m の格子の色を補間するので、4 m 角で色が変わる。
  - 確かめ方: `sub = 1`（細かくしない）にして描くと、四角い継ぎはぎは消えた。
- **原因2（斜面の鋸歯）: 4 m の四角を2つの三角に割る対角線の選び方。**
  - `pushQuad` は、切土の縁で高い角が低い側へ垂れないよう、いつも「低い方の対角線」を選ぶ。自然の斜面ではセルごとに対角線の向きが入れ替わり、三角の面が交互に傾いて鋸歯になる。
  - 確かめ方: 切土に触れないセルだけ、セルの中心の本当の高さに近い方の対角線を選ぶようにすると、鋸歯はほぼ消えた（`sub = 1` と合わせて試した）。
- **影響の範囲**: どちらも 3D の描き方だけの問題で、起伏（`environment.relief`）の値や、2D の等高線・監査の指標（地面の高さを関数から直接測る）には影響しない。生成した地形でも同じ仕組みで起きるが、実在の DTM は中くらいの急斜面のセルが多いので目立つ。
- **手当ての案**（`renderData.ts` だけ、まだ直していない）:
  1. 地面の法線を、頂点の共有に頼らず起伏の関数の傾きから求める（または同じ位置の頂点を溶接してから法線を計算する）。細かくしたセルの縁の継ぎはぎが消える。
  2. 細かくしたセルの色を、崖のセルと同じく 1 m の傾きで塗る（隣のセルの格子の色の補間をやめる）。
  3. 切土に触れないセルは、中心の高さに近い方の対角線を選ぶ。切土に触れるセルは今の「低い方」のままにする。
  4. 必要なら、格子の起伏を持つ文書は、頂点の上限の中で基本の格子を格子の間隔（2 m）まで細かくする。
- R4 の指標は地面の関数から測るので、この手当ては R4 と並べて進められる。

### 2026-12-19: 3D の地面の段々の手当て（案1〜3、利用者の指示）

- **直したこと**（`renderData.ts` の 3D の地面）:
  1. **頂点の共有**（案1）: 細かくしたセルは、四隅に基本の格子の頂点をそのまま使い、隣の細かくしたセルと接する縁の頂点も位置で共有する（`shared`）。`computeVertexNormals` が縁をまたいで法線を平均するので、4 m 角の明暗の線が消えた。
     - 細かくしないセルに接する縁は、今までどおり直線で補間した自分の頂点を持つ。
     - 法線を起伏の関数から求める案は採らなかった。切土の縁を関数の傾きで照らすと、垂直な切り口の明暗が崩れるため。
  2. **色**（案2）: 細かくしたセルは、崖でなくても、自分の 1 m の自然の傾きで土と岩の色を塗る。傾きは、1点外側まで取った自然の高さ（`natBuf`）の中心差分。今までは崖のセルだけで、その隣は 4 m の格子の色を補間していた。
  3. **対角線**（案3）: 切土に触れないセル（4隅の `cutDepth` がすべて 0）は、セルの中心の高さに近い方の対角線を選ぶ。中心の高さは、周りの 4 × 4 の基本の格子の高さから Catmull-Rom で求める（格子の起伏と同じ補間）。切土に触れるセルは、今までどおり低い方の対角線。
- **速さ**: 細かくしたセルの自然の高さを、外側の1点まで取るようにした。そのままでは描画のデータ作り（`vectorRenderData`）が最大 77% 遅くなったので、2つ手当てをした。
  - 細かい格子の高さを、隣のセルと共有する（`fineNatural`）。
  - 対角線の中心の高さを、起伏の関数を呼ばずに基本の格子から求める。
  - 手当ての後の時間（直す前 → 後）:

    | 文書 | 直す前 | 直した後 |
    | :--- | :--- | :--- |
    | `gaillard` | 224 ms | 229 ms |
    | `bourtange` | 331 ms | 344 ms |
    | 生成した砦 `crag-and-tail` | 1,438 ms | 1,009 ms |
    | 生成した砦 `mesa` | 354 ms | 286 ms |

  - 頂点の数は、共有したぶん 17〜22% 減った。
- **確かめたこと**:
  - ガイヤール城とハーレック城を Chrome の 3D で拡大し、四角い継ぎはぎと斜面の鋸歯が消えたことを見た。
  - 生成した砦（`crag-and-tail`・山岳）の崖の描き方が崩れていないことも見た。
  - 細かくしたセルと細かくしないセルの境の小さな折れ目は残る（縁を直線で補間しているため）。案4（基本の格子を細かくする）で減らせるが、今回は入れていない。
- テスト: `src/city-editor/renderers/vector` の 25 ファイル 72 件が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（追加の城の選定とコンウィ城）

- **選定**: 旅行誌の記事の26城を §2 の条件で分け、§6.3 に記録した。規約は検索の結果で見た段階で、B の各城は足す時に規約の本文を確かめる。
- **コンウィ城**（`conwy`、Wales COG）:
  - 図枠は 1,200 m、中心を城の西 250 m・北 100 m に置き、町の城壁と河口を入れた（`frameOffsetMeters: [-250, 100]`）。格子 601²、高さ −2.9〜100.3 m、穴の埋め 0%。
  - 水: 河口の DTM は −2.5 m 前後で平らなので、`below`（−2 m 以下、5,000 m² 以上、深さ 2 m）で1水域（25.7 万 m²）にした。
  - 町の城壁（13 点、門3）と城の幕壁（塔8つを結ぶ線、西の門1）を、DSM − DTM の細い高まり（幅 4 m の両側より 2.5 m 以上高い所）を描いた画像でなぞった。北西・南西・南の線は画像と合う。河口側の線は高まりが途切れがちで、目でつないだ。北東の角から河口へ出る突堤の壁（spur wall）は水の上に出るので描かない。
  - 城の東西の小さな郭（barbican）と、城の中の仕切りの壁は描いていない。
  - 押し出し: 城の塔8つ（半径 5 m）。家は 240 軒（`buildingsWithin` で町の周りに絞った）。保存データは 1.82 MB。
  - 城の水辺の規約の違反は 0。
- **家の取り方を直した**（`castleReferenceParts.mts`）: 平らな壁の上と塔の屋根も `planar-roofs` で家と読まれ、コンウィ城の門の開口に重なって門の検査（`protected-land`）に落ちた。なぞった壁の線から半幅 + 1 m 以内と、押し出しの中にかかる家を置かないようにした。焼き直していない既存の10か所の保存データは変わらない（焼き直すと家の数が少し減る）。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 2D と 3D で、町の城壁・門・CE が立てた壁の塔、城の幕壁と塔、河口の水が出ることを見た。
- テスト: `references.test.ts`（12件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（ホーエンツォレルン城）

- **取得の方法を足した**（`bakeCastleReference.mts` の `lgl-bw`）:
  - LGL の Open GeoData Portal は、地図の 2 km の格子（ベクトルタイル `tiles/vts/2x2Gitter`）の属性にダウンロードの URL を持つ。名前の規則が分かったので、スクリプトでは格子を読まず、窓の範囲から名前を作る（東は奇数 km、北は偶数 km の南西の角）。
  - 1つの zip に 1 km のファイルが4つ入っている。DGM1 は XYZ の文字（画素の中心、北から1行ずつ）、DOM1 は GeoTIFF（地理参照つき）。DGM1 は `xyzMosaic` で、DOM1 は既存の `cogMosaic` に手元のファイルを渡して読む。
  - 1枚の zip は DGM1 が約 14 MB、DOM1 が約 12 MB。4枚ずつの取得に約4分かかった（初回だけ。2回目からは手元に置いた分を使う）。
  - 規約: zip に同梱の PDF が dl-de/by-2-0 で、出典の文は「Datenquelle: LGL, www.lgl-bw.de, dl-de/by-2-0」。データを変えた旨を書く条項（第3項）があるので、一覧の出典（`sources["lgl-bw"]`）に `notice` で変えた内容を書いた。
  - DGM1 の測量は 2020-01-14（同梱の CSV）。
- **ホーエンツォレルン城**（`hohenzollern`）:
  - 図枠 1,200 m、格子 601²、高さ 595.9〜858.6 m（頂と麓の差 263 m）、穴の埋め 0%。CE の地形の要約は「Isolated crag（Mountain）」になった。
  - DGM1 は、城の稜堡の石垣の上の面を地面として残している。陰影図に、頂を囲む稜堡の縁と、南東の螺旋の登り口（鷲の門の辺り）が写る。
  - 幕壁: 稜堡の縁を11点でなぞった1周（半幅 1.5 m）。門は南東の登り口の1つ。
  - 押し出し: DSM − DTM で明るい北の棟と南の棟、北西の塔。家は城の中の2軒（`buildingsWithin` で城の周りに絞った。外の森の中で平らな樹冠を家と読んだものを除くため）。
  - 水は無い。城の水辺の規約の違反は 0。保存データは 2.10 MB。
  - 礼拝堂などの東の小さな建物、稜堡の中の段差と石垣は描いていない。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、頂の稜堡の幕壁・CE の壁の塔・押し出しの棟と、北東へ落ちる急な斜面が出ることを見た。
- テスト: `references.test.ts`（13件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（ホーエンヴェルフェン城）

- **データの元を替えた**: 予定の BEV（国）の ALS 1 m は、配信 `data.bev.gv.at` の IP にこの環境からも WebFetch からも届かなかった（ENETUNREACH。ケーニヒシュタイン要塞のザクセンと同じ型）。data.gv.at の目録で、ザルツブルク州が自分の ALS DGM・DOM 1 m を CC BY 4.0 で市町村ごとに配っているのを見つけ、こちらを使った。
- **取得の方法を足した**（`bakeCastleReference.mts` の `salzburg-als`）:
  - 市町村の一覧と各 zip の URL は、州の DataLinq の選択 `www.salzburg.gv.at/api5/datalinq/select/vektorpublik@alsdownload`（JSON）にある。URL は `<市町村番号>_DGM_tif.zip`・`_DOM_tif.zip` と決まっているので、スクリプトは一覧の `sourceTiles`（ヴェルフェンは `50424`）から名前を作る。
  - 1つの zip が市町村全体の1枚の GeoTIFF（17,501 × 17,501 画素、約 950 MB）。zip の中で圧縮されていて、範囲だけを読むことはできない。1つの接続が約 0.5 MB/s なので、16 MB ずつ12本の範囲の並列読み出し（`cachedParallel`）にした（2枚で約12分。2回目からは手元の分を使う）。
  - 座標系は MGI / Gauss-Krüger M31（EPSG:31258）。WGS84 からの変換を足した（`mgiM31`。EPSG:1618 の7パラメーターの逆と、Bessel 1841 の横メルカトル。誤差は約 1 m）。BNG の変換と共通の部分を `shiftDatum` に切り出した。BNG の図枠の中心がハーレック城で前と同じ値になることを確かめた。
  - GeoTIFF の画素の端が 0.25 m ずれている（424999.75 など）。読み込みは整数の格子に丸めるので、最大 0.25 m ずれる。
- **ホーエンヴェルフェン城**（`hohenwerfen`）:
  - 図枠 1,200 m、格子 601²、高さ 512〜838.9 m、穴の埋め 0%。CE の地形の要約は「Mountain pass（Mountain）」。
  - 外郭（8点、南の門）と、その中の上の城（4点、東の門、外郭の子）の2重の幕壁。上の城を囲む3つの棟と、塔6つを押し出しにした。家は城の中の3軒。保存データは 2.11 MB。
  - 外郭の線は、DSM − DTM の細い高まりと塔の丸から目で結んだ近似。南東の塔（`tower-se`）は線から約 10 m 内側に残った。登城路の途中の門と稜堡は描いていない。
  - ザルツァッハ川は水にしていない。DTM の川面は下流へ下がる面で、1つの水面の高さでは取れないため（コーフ城などと同じく水なし）。城は川から約 150 m 高いので、城の水辺の規約には関わらない。違反は 0。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、谷に突き出た岩山の上の2重の幕壁と棟が出ることを見た。
- テスト: `references.test.ts`（14件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（ボイニツェ城）

- **データ**: ÚGKK SR の航空レーザー測量の第2周期（2022〜2026）の DMR 6.0（地形面）と DMP 2.0（地表面）、0.5 m。zip に同梱の規約の PDF が CC BY 4.0（著作者 ÚGKK SR）。
  - 第1周期の全国の DMR 5.0・DMP 1.0 は、1つの zip（約 200 GB）の中の1枚の圧縮された GeoTIFF で、一部だけを取り出せない。
  - 窓だけを切り出せる WCS（`inspirews.skgeodesy.sk`）と MAPKA の書き出し（`zbgis.skgeodesy.sk`）は、この環境から接続できなかった（タイムアウト）。
  - 第2周期はロット（地域）ごとの zip。ロットの範囲は `prehlad_lokalit_lls_2_cyklus.zip`（シェープファイル）にあり、ボイニツェは LOT16（Prievidza）。
- **取得の方法を足した**（`bakeCastleReference.mts` の `slovakia-als`）:
  - zip の中の GeoTIFF は deflate で圧縮されていて、TIFF の IFD（画素の置き場所の表）がファイルの末尾にある。そのため窓だけを読むことはできず、GeoTIFF の項目を丸ごと取る。
  - zip の中央ディレクトリ（ZIP64）を範囲の読み出しで読み、GeoTIFF の項目の圧縮されたバイトだけを並列の範囲で取って（`remoteZipEntry`・`cachedZipEntry`）、ストリームで解凍する。zip の中の概観（.ovr、2〜3 GB）は取らない。
  - 取得は DMR が 10.2 GB、DMP が 7.1 GB で、計約33分（約 9 MB/s）。解凍した GeoTIFF（17.6 GB）は Git 管理外のキャッシュに残し、2回目からはそれを使う。
  - 座標系は ETRS89-TM34（EPSG:3046、UTM 34 と同じ式）、高さは Bpv（バルト海 1957）。S-JTSK（Křovák）版も同じ大きさであるが、変換の式を足さずに済む TM34 版を選んだ。画素の端が 0.25 m ずれるのは、ザルツブルク州と同じ。
  - `cachedParallel` に範囲を渡せるようにした。
- **ボイニツェ城**（`bojnice`）:
  - 図枠 800 m、格子 401²、高さ 309.7〜421.3 m、穴の埋め 0%。CE の地形の要約は「Isolated crag（Upland）」。
  - DTM に、岩山の上の城の台と、それを囲む空堀の縁（西の黒い線）と、外郭の壁の線（東と北の白い線）が写る。
  - 外郭（9点、東の門）と、岩山の上の城（9点、南東の門、外郭の子）の2重の幕壁。城の棟は、DSM − DTM の明るい所を7つの押し出しに分けた（北・東・西の棟、東と南西と南の塊、中の城）。家は1軒。保存データは 0.94 MB。
  - 空堀は水にしていない（今は水が無い）。城の水辺の規約の違反は 0。
  - 外郭の北東の角は、外郭の壁と城の壁が近すぎて「内の環が外の環の内側にある」検査（`circuit-containment`）に落ちたので、城の壁の角を 5 m 内側へ寄せた。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、岩山の上の城の棟と2重の幕壁が出ることを見た。
- テスト: `references.test.ts`（15件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（ブレッド城）

- **データ**: 予定の ARSO の LiDAR DMR1（`gis.arso.gov.si/lidar/dmr1/` の ASC）は配信が無くなっていた（404・403）。GURS が 2026-06 に公開した CLSS 2023–2025（循環レーザー測量、閲覧ソフト `clss.si`）を使った。
  - 規約: CLSS の配信と閲覧ソフトの説明には規約の記載が無い。データの持ち主の GURS の一般の利用条件（2020-06-05）が「GURS のデータは CC BY 4.0」とするので、それによる。出典の文に、GURS の名前・データの種類・測量の日付を入れた。
  - 1 km タイルの DMR・DMP は LAZ（点群の圧縮形式）で、中身は 0.5 m の格子の点（1枚 400 万点、約 4 MB）。タイルの URL は、閲覧ソフトの「CLSS 2023 - 2025」の層の属性（`link_dmr` など）に書かれていて、`assets.flycom.si/clss/raw/<測量地区>/zls/<dmr|dmp>/<DMR|DMP>_<E>_<N>.laz` と決まっている。測量地区（ブレッドは `04-jesenice`）を一覧の `sourceTiles` に書く。
  - 閲覧ソフトの説明に「1日20件まで」とある。ブレッド城は DMR・DMP 4枚ずつの8件で、2回目からは手元の分を使う。
- **取得の方法を足した**（`bakeCastleReference.mts` の `slovenia-clss`）:
  - LAZ を読むため、`laz-perf`（0.0.7、Apache-2.0、LASzip の WASM 版）を devDependencies に足した。LAZ を解ける既存の依存が無かったため。
  - 点を 0.5 m の格子に置いて1枚の高さの画像にする（`sloveniaRaster`）。座標系は D96/TM（EPSG:3794。GRS80 の横メルカトル、中央子午線 15°、縮尺 0.9999）。高さは海抜で、湖面が 475.5 m とブレッド湖の標高（約 475 m）に合う。
  - 元データの SHA-256 の一覧に LAZ も入れるようにした。
- **水の取り方を直した**（`castleReferenceParts.mts`）: 図枠の端まで続く湖の水域を、水の多角形の抽出（`extractWaterPolygonsFromCellMask`）が捨てていた（輪郭が閉じないため）。図枠の端の格子点を乾いた所として扱うようにした。湖は図枠の端から 2 m 内側で切れる。焼き直していない既存の城の保存データは変わらない。
- **ブレッド城**（`bled`）:
  - 図枠 800 m、格子 401²、高さ 475.5〜602.6 m、穴の埋め 0%。CE の地形の要約は「Escarpment cliff（Mountain）」。
  - ブレッド湖: DMR の湖面は 475.5 m の平らな面なので、`below`（475.6 m 以下、深さ 3 m）で1水域（19.6 万 m²）にした。
  - 城の幕壁（8点、北の門）と、城の棟の押し出し1つ（DSM − DTM の弓形の明るい帯）。城の周りは木が多く、DSM − DTM の細い高まりから壁の線は取れなかったので、陰影図の崖と段の線から目で結んだ近似。上の郭と下の郭の仕切りは描いていない。
  - 家は 202 軒（北東の町が大半）。城の周りの森の中に、平らな樹冠を家と読んだものが数軒残る。
  - 城は湖面から約 120 m 高いので、城の水辺の規約の違反は 0。保存データは 1.06 MB。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、湖の北の崖の上の城と幕壁、北東の町、湖の水面が出ることを見た。
- テスト: `references.test.ts`（16件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（カルザン城、アイリーン・ドナン城は保留）

- **覆う相の調べ方**: AWS の `srsp-open-data` の `lidar/` の下の全部の集まり（Phase 1〜6、国の計画 `national-lidar-programme`、海岸 `coastal-2025-2026`、HES の調査、アウター・ヘブリディーズ、オークニー）のキーの一覧と、Remote Sensing Portal の API（`api.remotesensing.data.gov.scot`。集まりの一覧は `search/collection/scotland-gov/*`、範囲の検索は `search/product` に集まりの名前と WKT の `footprint` を送る）で、城の周りを覆う DTM・DSM を探した。
  - **カルザン城**: Phase 1（1 m、10 km タイル）、Phase 4（0.5 m、5 km タイル NS21SW・NS20NW）、海岸の調査 2025–26（0.5 m、1 km タイル）が覆う。全域を同じ形で覆い、OGL v3 の Phase 4 を使った。出典の文は目録（spatialdata.gov.scot）の「Crown copyright Scottish Government and Fugro (2020).」。
  - **アイリーン・ドナン城**（BNG E 188127、N 825836、NG82NE）: どの集まりにも覆うタイルが無かった。国の LiDAR 計画の NG の区画のタイルは東 20〜42 km（スカイ島の西側）だけで、ロッホ・デュイヒの辺りはまだ公開されていない（計画は 2025-05〜2027-07、約6か月ごとに公開）。**保留**にした。公開を待つか、GLO-30（30 m）で R5 と同じ作り方にするかは利用者の判断。
  - HES の調査には非商用の条件のもの（Fugro の権利）がある。使う前に集まりごとの `useConstraints` を確かめる。
- **取得の方法を足した**（`bakeCastleReference.mts` の `scotland-phase4`）: Phase 5 と名前の決まりが同じなので、相の番号を受ける `scottishPhase` にまとめた。取得は2枚の窓の読み出しで約20秒。
- **カルザン城**（`culzean`）:
  - 図枠 800 m、格子 401²、高さ −1.2〜72.6 m。DTM・DSM の穴は 30%（大半は海。LiDAR が水面で返らない）。CE の地形の要約は「Coastal headland（Upland）」。
  - 城は高さ約 29 m の崖の縁に立ち、北へ 20〜30 m で海辺の低い段（約 0 m）に下がる。
  - 海: `no-return`（DTM と DSM のどちらにも値が無い所、5,000 m² 以上、深さ 2 m）で1水域（18.4 万 m²、水面 −1.2 m）にした。
  - 押し出し3つ: 本館（DTM の穴の八角形の形、23.9 m）、南の翼（16.8 m）、西の翼（17.6 m）。床の形は DSM − DTM の画像からなぞった。
  - 家は9軒（`buildingsWithin` で城と北東の時計塔の中庭の辺りに絞った。図枠の南の森で、平らな樹冠を家と読んだものを除くため）。
  - **幕壁は置いていない**。カルザン城は18世紀の城館（Robert Adam）で、城壁の環が無い。城の南東の段の擁壁（狭間付き）と噴水の庭は、DTM の段としてそのまま写っている。閉じた幕壁としてなぞると無い壁を作ることになるので、ブルタングと同じく描かない。門も無い。
  - 城の水辺の規約の違反は 0（壁が無い）。保存データは 0.77 MB。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、海に面した崖、崖の縁の城の押し出し、北東の中庭の家、海の水面が出ることを見た。ブラウザーの誤りは、ページの資源の 404 だけだった。
- テスト: `references.test.ts`（17件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（フランスの宮殿: シャンボール城・シュノンソー城・ヴェルサイユ宮殿）

- **取得**: 3つとも既存の `ign-lidar-hd`（IGN の WMS-R、1 m）で取れた。DTM・DSM の穴は 0%。ヴェルサイユ宮殿も、立入禁止空域（ZICAD）による欠けは無かった。
- **水の取り方を足した**（`castleReferenceParts.mts`）:
  - IGN の MNT は、川の上を岸の点を結んだ三角形の面（傾いた面）で埋める。シュノンソー城のシェール川は、DTM が水面 54.3 m から岸の 56 m 前後まで傾き、決めた高さ以下（`below`）では川の一部しか取れない。
  - そこで、手でなぞった輪郭の中を水にする `traced` を足した（陰影図の岸の線から、壁と同じく手でなぞる）。
  - `below` に、輪郭の中だけを水にする `polygons` を足した（ヴェルサイユ宮殿は、池より低い庭園の地面が図枠の西にあるため）。
  - 水の指定を配列で複数書けるようにした（先に書いた指定が格子点を取る）。同じ水面の高さの水は1つの水域にまとめる（今までどおり）。
  - 1つだけの指定は前と同じに動く。ブレッド城（`below`）は焼き直しても保存データが変わらなかった。ブルタング（`no-return`）は、変える前の部品の処理（`git show HEAD` の版）で焼いたものと同じ SHA-256 になった。ブルタングは、焼き直すと保存データが変わる（水 126,526 → 126,508 m²）が、これは前の記録の「図枠の端の格子点を乾いた所とする」直しによるもので、今回の変更によらない。焼き直したブルタングとブレッド城は元に戻した。
- **3つとも幕壁は置いていない**。守りの城壁の環が無い宮殿だからで、外郭の低い棟や回廊は押し出しにした。門も無い。
- **シャンボール城**（`chambord`）:
  - 図枠 800 m、格子 401²、高さ 73.4〜87.8 m。
  - 水: 運河（コソン川を運河にしたもの）を `below` 75.2 m で1水域（3.6 万 m²、深さ 1.5 m）にした。運河の DTM も三角形の面で、岸寄りは 75.2〜75.8 m に上がるので、運河の幅の一部しか水にならない。東の森の低い湿地も一緒に水になる。
  - 押し出し16: 主塔（34 m）と主塔の4つの円塔、北西の高い棟と北・西の隅の塔、礼拝堂の棟、南東の低い外郭の棟3つと東・南の隅の塔（約 8 m）。床の形は DSM − DTM からなぞった。
  - 家は14軒（`buildingsWithin` で西の村に絞った。南の森の樹冠を家と読んだものを除くため）。保存データは 0.81 MB。
- **シュノンソー城**（`chenonceau`）:
  - 図枠 800 m、格子 401²、高さ 54.2〜72.2 m。
  - 水: シェール川を `traced`（水面 54.5 m、岸の線を18点でなぞった）、前庭とディアーヌの庭の堀を `below` 54.5 m で取り、同じ水面の1水域（8.1 万 m²、深さ 2 m）にした。
  - 押し出し3: 本館（26.5 m）、川をまたぐ回廊（23.5 m）、マルクの塔（25.8 m）。本館と回廊の床は川の上にあるので、押し出しは水の下の地面から立つ。高さは DSM − DTM（三角形の面）なので、水面からの高さより少し大きく出ている。
  - 家は58軒（北西の農場と厩舎の辺りに絞った）。森の樹冠を家と読んだものが残る。保存データは 0.80 MB。
- **ヴェルサイユ宮殿**（`versailles`）:
  - 図枠 1,200 m、格子 601²、高さ 110.6〜143.3 m（宮殿の台地は約 141 m、西の庭園へ下がる）。CE の地形の要約は「Alluvial plain（Hill）」。
  - 水: スイス人の池（117.9 m）とネプチューンの泉水（118.7 m）を、輪郭で絞った `below`（118.0 m・118.9 m）で2水域（3.8 万 m²）にした。池の多くは図枠の南の外へ続く。宮殿の西の水の花壇の池は、DTM が周りと同じ高さ（約 140.8 m）で写っていないので、水にしていない。
  - 押し出し8: 北の翼、庭園側の中央、王の中庭の周りの棟、南への渡り、南の翼、大共同棟（Grand Commun）、大臣の翼2つ。高さは 19〜31 m。
  - 家は123軒（`buildingsWithin` で宮殿の東の町に絞った。町の全部を入れると 426 軒で保存データが 2.33 MB になり、判断 2 の目安の 2.2 MB を超えるため）。保存データは 2.17 MB。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、シャンボール城の主塔と円塔・外郭と運河、シュノンソー城の川をまたぐ回廊と堀、ヴェルサイユ宮殿の翼・町・2つの池が出ることを見た。ブラウザーの誤りは出なかった（描画の警告が1件。頂点の数が 0 の描画で、前の城でも出ている）。
- テスト: `references.test.ts`（20件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（スペイン: アルハンブラ宮殿・セビーリャのアルカサル、セゴビアのアルカサルは保留）

- **規約**: IGN の利用条件の英語版（「Licensing conditions for the use of geographic information products and services produced by the IGN …」）を読んだ。Orden FOM/2807/2015 の範囲の IGN の製品の利用は CC-BY 4.0 の受け入れとする。加工したものは「Work derived from <製品の識別子> <日付> CC-BY 4.0 <生産者>」と書き、メタデータの要約・来歴・利用条件にも書く（第4・5項）。CNIG の配信の MDT02 の頁も、この条件へのリンク（「Licencia」）を持つ。§3.1 の「MDT02 単独の記載は見つからなかった」の保留は解けた。
- **CNIG の取得**: 配信（centrodedescargas.cnig.es）に MDT02・MDS02（2 m、第2周期、MTN25 の図葉ごとの COG）と MDT01（0.5 m、第3周期、一部の地域）がある。ただし、1ファイルごとのダウンロードの前に reCAPTCHA の検査（`preAutorizarDescarga`）がある。機械の取得を止めるための仕組みなので、スクリプトでは取らない。§2 の条件3（登録やキーなしでスクリプトから取れる）を満たさない。
- **アンダルシアの代わり**: 州の環境情報網 REDIAM が、PNOA-LiDAR 2020-21 から作った 1 m の MDT・MDS を CC BY 4.0 で公開している。公開の共有（Nextcloud）の WebDAV でファイルの一覧が取れ、州全体の1枚の COG を範囲の読み出しで窓だけ読める（1回の開きが約 2 秒）。
- **取得の方法を足した**（`bakeCastleReference.mts` の `andalucia-lidar`）: ETRS89 / UTM 30N（EPSG:25830）。MDT は 255 を値なし（no-data）とするので、高さがちょうど 255 m の地面は穴として埋められる（2か所とも高さの範囲外）。
- **出典の文**: 「Work derived from MDE PNOA-LiDAR Andalucía 2020-2021 CC-BY 4.0 scne.es, REDIAM (Junta de Andalucía)」とし、変えた内容を `notice` に書いた。
- **家の範囲を城壁の中に絞れるようにした**（`castleReferenceParts.mts`）: `buildingsWithin: "walls"` で、壁の環の中の家だけを置く。丘の上の城で、斜面の森の樹冠を屋根と読んだものを除くため。
- **アルハンブラ宮殿**（`alhambra`）:
  - 図枠 1,200 m、格子 601²、高さ 670.5〜891.2 m。CE の地形の要約は「Mountain range（Mountain）」。
  - 台地は西のアルカサバが約 780 m、ナスル朝宮殿の辺りが約 770 m、東の上のアルハンブラが約 790 m。北はダロ川の谷へ、北東はレイ・チコの坂の谷へ急に落ちる。
  - 城壁: 台地の縁（周りより約 10 m 低くなる所）を、20 m ごとの DTM の高さの表から31点で結んだ近似（半幅 1.5 m）。北東の壁は、陰影図の谷の線より 15〜20 m 内側の台地の肩に置いた。門は2つ（裁きの門の辺り、東の七層の塔の辺り）。
  - 押し出し7: カルロス5世宮殿、コマレスの塔、コマレスの中庭の棟、獅子の中庭の棟、ベラの塔、アルカサバの塔、サンタ・マリア教会。床の形は DSM − DTM の画像から四角でなぞった。
  - 家は60軒（`buildingsWithin: "walls"`）。保存データは 2.14 MB。
  - 水は無い。城の水辺の規約の違反は 0。
  - DTM は、町の建物の下を大きな三角形で埋めているので、アルバイシンとレアレホの町の地面に三角形の面が見える。
- **セビーリャのアルカサル**（`alcazar-seville`）:
  - 図枠 800 m、格子 401²、高さ 1.6〜17.9 m。
  - 平らな旧市街で、DTM は建物の下を大きな三角形で埋めている。DSM − DTM にもその三角形が出て、宮殿の棟や城壁の線を分けて読めなかった。手でなぞった部品は置かず、平らな屋根の家（`planar-roofs`）だけにした（545軒。隣り合う屋根がまとまり、大きな四角になるものがある）。
  - 保存データは 0.96 MB。見本としての質は低い。
- **セゴビアのアルカサル（保留）**: カスティーリャ・イ・レオン州の IDECyL の MDT は 5 m、州の LiDAR の 1 m の公開は見つからなかった。CNIG の MDT02・MDS02 は reCAPTCHA のために取らない。次のどれにするかは利用者の判断:
  1. 利用者がブラウザーで CNIG から MDT02・MDS02 の図葉（セゴビアは MTN50 の 483 図葉「Segovia」の中の MTN25 の図葉）を落とし、スクリプトは手元のファイルを読む。
  2. IGN の WCS の 5 m の MDT だけで作る（地表面は無いので、城の部品は寸法の事実から手で置く）。
  3. 作らない。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、アルハンブラ宮殿の台地を囲む城壁と宮殿の押し出し・家、セビーリャのアルカサルの町の家が出ることを見た。ブラウザーの誤りは出なかった。
- テスト: `references.test.ts`（22件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: R3+（ノイシュヴァンシュタイン城）

- **規約**: バイエルン州の測量局（LDBV）の Open Data の利用条件の頁は、製品ごとに CC BY 4.0 か CC BY-ND 4.0 のどちらかとする。製品一覧の JSON（`geodaten.bayern.de/opengeodata/json/opengeodata_datensaetze.json`）の `produkt_lizenz` で、DGM1（1 m、LiDAR）・DOM20（20 cm、空中写真の地表面）・Laserdaten はどれも CC BY 4.0 だと確かめた。加工・商用可。出典の文は利用条件の頁の「Bayerische Vermessungsverwaltung – www.geodaten.bayern.de」。§3.1 の保留は解けた。
- **取得の方法を足した**（`bakeCastleReference.mts` の `bavaria-ldbv`）:
  - 1 km タイルの名前は南西の角の km（DGM1 `631_5268.tif`、DOM20 `32631_5268_20_DOM.tif`）。全域のメタリンク（`09.meta4`）で名前の決まりを確かめ、スクリプトは窓の範囲から名前を作る（`kmTiles`）。
  - DOM20 は 20 cm なので、`cogMosaic` に、出力の画素より細かい（整数倍の）タイルを画素ごとに平均して読む処理を足した。この書き換えの後も、コンウィ城（ウェールズ、1 m）とカルザン城（スコットランド、0.5 m）を取り直した元データの SHA-256 が前と同じだった。
  - 9枚ずつの取得に約80秒。
- **気づいたこと**: コンウィ城は、今の部品の処理で焼き直すと保存データが変わる（水の輪郭）。変える前の処理（`git show HEAD` の版）でも同じ結果になったので、ブレッド城の記録の「図枠の端の格子点を乾いた所とする」直しによるもので、今回の変更によらない。焼き直したものは元に戻した。
- **ノイシュヴァンシュタイン城**（`neuschwanstein`）:
  - 図枠 1,200 m、格子 601²、高さ 801.5〜1,291.4 m。CE の地形の要約は「Mountain range（Mountain）」。
  - 城は、東のペラート峡谷へ落ちる岩の尾根の上。DGM1 は城の下を均して埋めているので、宮殿（Palas）の下は滑らかな斜面に、東の中庭は平らな面になっている。
  - 押し出し5: 宮殿（44.1 m）、騎士の館、四角い塔（47.9 m）、中庭の低い棟、門の棟。床の形は DOM20 − DGM1 の画像からなぞった。
  - 幕壁は置いていない（19世紀の城館で、守りの城壁の環が無い）。門も無い。
  - 家は84軒（`buildingsWithin` で北西のホーエンシュヴァンガウの村に絞った）。DOM20 は写真から作った滑らかな面で、森の樹冠も平らな屋根と読まれやすい。図枠の全体で家を探すと、焼く処理が10分を超えても終わらなかった（森の中の偽の家が多くなったためと考えられるが、確かめていない）。
  - 保存データは 2.22 MB。地形だけで 2.17 MB あり（高さが 4 桁の値なので格子の JSON が大きい）、判断 2 の目安の 2.2 MB にほぼ並ぶ。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 3D で、峡谷の上の尾根と城の棟が出ることを見た。ブラウザーの誤りは出なかった。
- テスト: `references.test.ts`（23件）が通った。`npm run lint` は指摘なし。

### 2026-12-19: 保留の城の判断と R4（生成との比べ）

- **保留の城**: アイリーン・ドナン城とセゴビアのアルカサルは作らない（利用者の判断）。
- **測る関数を切り出した**: 切岸の監査（`fortCastleScarpAudit.cli.test.ts`）の城壁の外の地面の指標を `src/city-editor/generators/vector/validation/fortCurtainMetrics.ts` の `curtainMetrics` に移した。城門は複数を渡せるようにした（参照の城は1つの壁に門が2〜3あるため）。切り出しの前後で、監査（seed 1 本、30 枚）の全行が生成時間を除いて同じになることを確かめた。
- **監査に立地の型を選ぶ環境変数を足した**: `CE_FORT_SCARP_LANDFORMS`（既定は今までの10種）。比べる相手の `mountain-pass`・`lowland-moated` を測るため。
- **実在の城の監査**: `src/city-editor/data/references/castles/referenceAudit.cli.test.ts`（`CE_CASTLE_REF_OUT`）。焼いた参照の城の壁の環ごとに `curtainMetrics` を測る。
- **結果**（[記録](../analytics/ce-meshless-real-castle-references-r4-20261219.md)）:
  - 実在の外の壁16本（町の城壁と、なぞりの疑わしいボイニツェ城の外郭を除く）は、犬走りが 0〜49%（中央値 22%）、崖までの距離の中央値が 1〜36 m、崖まで 20 m を超える点が 0〜57%（中央値 25%）。一部が崖の縁、残りが緩い斜面の城が多い。
  - 切岸の後の生成した砦（144 枚）は、犬走り 0〜6%、崖まで 3〜6 m、崖まで 20 m 超 0〜22%（中央値 0%）で、実在の城の急な側の外れにそろっている。
  - 切岸の設計書 §4 の基準を3つとも満たす実在の外の壁は、16本のうち4本（岩の頂や尾根の上の城）だけだった。
  - 生成した `coastal-headland`・`cuesta-crest` は、外 20 m の地面が外 10 m より高い（実在の城では16本中15本で外へ行くほど低い）。
  - 生成の目標の幅（案）: 犬走り 5〜40%、崖まで 1〜15 m、崖まで 20 m 超 5〜45%、外 10 m の落差 3〜15 m、外へ行くほど落差が大きい。型ごとの実在の城が1〜3本と少ないので、型ごとの幅はまだ置かない。
  - 生成は変えていない。基準を緩めるか、城壁の一部（城門の側・町の側）を緩い斜面にするかは、切岸の設計書で決める。
  - その後、切岸の設計書の K6（[§18](ce-meshless-fort-castle-scarp.md)）で、基準を実在の城の幅に改め、城門の側の緩い側と下の段を入れた（2026-12-19）。
- テスト: `references.test.ts`（23件）が通った。切岸の監査（seed 1 本、切り出しの前後の比べ）と seed 4 本・12 種の監査、実在の城の監査が走った。`npm run lint` は指摘なし。

### 2026-12-22: グアイタの塔の中止と、セゴビアのアルカサルの試作（地形だけ）

- **グアイタの塔（サンマリノ）は中止**（利用者の判断）。調べた結果:
  - エミリア＝ロマーニャ州の LiDAR（RER 2022・2023-24・2025-26 の 0.5 m、PST の 1 m）は、サンマリノの領内に値が無い。
  - 州の 5 m の DTM（`Dtm5x5`、CC BY 4.0）は領内にも値があるが、なだらかで、ティターノ山の周りの最高が 692 m しかない（実際は約 740〜755 m）。粗いデータで埋めたものと考えられる。
- **セゴビアのアルカサル**（`alcazar-segovia`、利用者の指示）: 2026-12-19 の「作らない」を改め、§11 の案 2（IGN の WCS の 5 m の MDT）で地形だけを作った。
  - **取得の方法を足した**（`bakeCastleReference.mts` の `ign-es-mdt05`）: 図枠を 5 m の画素に合わせて広げ、ArcGrid で取る。GeoTIFF は高さが整数に丸められ、斜面が 1 m の段になるため。
  - 地表面が無い出典のために `groundOnly` を足した。DSM の代わりに DTM を使い（差は 0）、`ndsm.png` は出さない。一覧の `filledShare` に `dsm` は書かない。
  - 図枠は、城から東の端まで約 1.55 km ある旧市街の台地が入る 2,000 m。元データより細かく取り直しても情報は増えないので、間隔は元と同じ 5 m にした（§6.2 と同じ考え方）。
  - 格子 401²、高さ 906.3〜1,025.1 m、穴の埋め 0%、保存データ 0.93 MB。CE の地形の要約は「Omega meander（Mountain）」。
  - 陰影図に、城の尾根の先、南のクラモーレス川の曲がった谷、北のエレスマ川の谷、旧市街の台地を囲む崖線が写る。5 m なので、城の前の堀や石垣の細かい形は写らないか、丸まっている。
  - **この時点で無いもの**（市壁・門・城の棟は次の節で足した）: 市壁・門・城の押し出し・川の水面。DSM − DTM が無いので、市壁の線は LiDAR からはなぞれない。元の候補は、IGN の航空写真（PNOA。規約は使う前に確かめる）と、この地形の崖線。
- **CE で確かめたこと**（Playwright、読み込みで開いた）: 2D の等高線と 3D の地形が、陰影図と同じ向き・同じ位置で出た。ブラウザーの誤りは favicon の 404 だけだった。
- テスト: `references.test.ts` と `vectorReferenceOverlay.test.ts`（31件）が通った。`npm run lint` は指摘なし。

### 2026-12-22: セゴビアの市壁・門・城の棟

- **なぞる元**: IGN の PNOA 正射写真（CC BY 4.0）を 25 cm（城は 11 cm）で取り、図枠の局所座標の方眼を重ねて読んだ。あわせて LiDAR の地表面の陰影図の配信（`wmts-mapa-lidar.idee.es/lidar`、CC BY 4.0、2.5 m）で家並みと崖の位置を見た。写真は保存データにもリポジトリにも入れていない。
- **市壁**（`city`、118点、周長 3,474 m、半幅 1.25 m）。文献の周長は約 3,000〜3,406 m（観光局の頁と旅行記）で、こちらは城の前庭を囲む分を含む。線の確かさは場所で違う:
  - 写真で壁の歩廊や塔が見える所: サンティアゴ門の西、サン・セブリアン門の両側から北の縁、水道橋との交点から西の南東の縁、サン・アンドレス門の東。
  - 家並みの裏の線・崖の縁から結んだ近似: 南（サロンの遊歩道の上）、東の木の茂る所、サンティアゴ門の東、西の崖の上の道沿い。
- **門**: 市壁6つ（サンティアゴ、サン・セブリアン、サン・フアン、サン・マルティン、サン・アンドレスと、前庭から城へ出る口）と城の1つ。サン・フアンとサン・マルティンは19世紀の末に壊され、位置は通りと壁の線が交わる所とした推定。小門（postigo）は置いていない。
- **城**（`alcazar`、22点、周長 397 m）: 市壁とは別の環で、間に堀を挟む。堀の橋は描いていない。
- **押し出し**9つ: フアン2世の塔・主塔（Homenaje）・北と南と東の棟・中の棟・円塔2・前庭の旧化学館（`casa-quimica`）。床の形は写真から取った。**高さ（14〜38 m）は測っておらず、目で見た推定**。
- `castleReferenceParts.mts` に `structureNote` を足した。押し出しの注記が「LiDAR の DSM − DTM からなぞった」に固定されていて、写真からなぞった城では事実と違うため。
- **城の地面**: MDT05 の城の下の地面は約 944〜957 m で、前庭（約 971〜978 m）より低い。初めは建物を除いた補間のためと推測したが、利用者の確認で実際の地形と分かった（次の節）。地形は直さない。
- **まだ無いもの**: 町の家、水道橋、大聖堂、川の水面。
- 検証: `assertVectorDocument` と城の水辺の規約（違反 0）を通った。保存データは 0.95 MB。CE（Playwright）の 2D・3D で、市壁・塔・門・城の棟が地形の崖線に沿って立つことを見た。
- テスト: `references.test.ts` と `vectorReferenceOverlay.test.ts`（31件）が通った。`npm run lint` は指摘なし。

### 2026-12-22: セゴビアの城の高低差と橋（利用者の指摘による直し）

- **利用者の確認**: 立体の地図で見ると、城の地面は前庭より低く、前庭から水平に延びる橋が城の途中の階につながり、中庭は前庭とほぼ同じ高さにある。中庭が高い地面なのか、建物の階や屋上のような構造なのかは分からない。立体の地図からは形も寸法も写していない（§2）。
- **方針**（利用者の判断）: 地形データは持ち上げない。橋は地形に合わせて建てる構造物にする。中庭も地形ではなく建物の部品で表す。
- `castleReferenceParts.mts` の押し出しに `topElevationMeters`（頂の標高）を足した。足元の一番高い地面との差を高さにするので、起伏の上でも頂の面がそろう。
- **直した部品**（標高の値は前庭の約 976 m を基準にした推定。測っていない）:
  - 橋（`bridge`、幅 4 m、頂 976 m）と、中庭2つ（`court-arms`・`court-west`、頂 976 m）。西の中庭の高さは、東と同じと仮定した。
  - 堀の側の前のテラス（`terrace-front`、984 m）と、その両端の円塔2つ（994 m）。
  - 棟 988〜990 m、主塔 998 m、円塔 1,002 m、フアン2世の塔 1,008 m。
  - 城の幕壁の地面の高さの門は、実際の入口が橋の高さなので外した（門は市壁の6つだけ）。前庭から城へ出る市壁の門を、橋の軸に合わせた。
- **残ること**:
  - 橋の下は基部で埋まり、アーチの口が無い。押し出しは地面から立つ箱で、CE の橋の型（`VectorBridge`）は川を渡る橋だけのため。堀・谷の橋は [ce-meshless-dry-bridge.md](ce-meshless-dry-bridge.md) の設計で、砦の地形・城・道の作り直し（[ce-meshless-natural-fort-terrain.md](ce-meshless-natural-fort-terrain.md)）の最後に作る。
  - 前庭の堀側に、実際には無い高さの市壁と門の塔が立つ。市壁を閉じた環にしたため（次の節で直した）。
  - 5 m の格子では、堀の底と壁の切り立った形は丸まっている。
- 検証: `assertVectorDocument` と城の水辺の規約（違反 0）を通った。CE の 3D で、橋が前庭と城の前のテラスの間に水平に架かり、中庭が棟に囲まれて高い位置にあることを見た。テスト31件が通り、`npm run lint` は指摘なし。

### 2026-12-22: セゴビアの前庭の城壁を擁壁にした（利用者の指摘による直し）

- **利用者の確認**: 前庭の周りにも城壁はあるが、頂が前庭の地面と同じ高さにあり、橋・城壁の頂・前庭がそろっている。
- CE の壁（`role: "wall"`）は地面の上に決まった高さで立つので、この形は表せない。`castleReferenceParts.mts` に次の2つを足した。
  - `retainingWalls`: 区間ごとの押し出しで描く擁壁。足元は外の低い地面、頂は線から `insetMeters` 内側の地面の高さ。5 m の格子で崖の縁が丸まる所のために、頂の下限 `levelMeters` を決められる。
  - `walls` の `closed: false`: 端で終わる開いた壁。壁の環（`circuits`）は作らない。
- **置き方**: 市壁は前庭の北の付け根から南の付け根までの開いた線（104点、約 3,030 m、門5つ）にした。前庭の周りは擁壁で、庭の側（`garden-wall`）は支える地面の高さ、前庭と堀の側（`esplanade-wall`）は 977 m を下限にした。橋と中庭の頂も 977 m に合わせ、橋は前庭の上まで延ばした。前庭から城への市壁の門は外した。
- **影響**: 市壁は壁の環ではなくなり、環は城の1つだけになった。環ごとに測る監査（`referenceAudit.cli.test.ts`）では、セゴビアの市壁は測られない。
- 地形は変えていない。`assertVectorDocument` と城の水辺の規約（違反 0）を通り、テスト31件が通った。`npm run lint` は指摘なし。CE の 3D で、崖の側からは高い壁、前庭の側からは地面とほぼ同じ高さに見えることを、南と北から見た。

### 2026-12-23: セゴビアの橋を陸橋にした

- 押し出しの橋をやめ、堀・谷の橋の型（[ce-meshless-dry-bridge.md](ce-meshless-dry-bridge.md) §8）で架け直した。前庭の擁壁の上から城の壁の手前まで、長さ 18.4 m・幅 4 m・橋面 977 m の石の橋で、下にアーチの口が見える。前庭の側に短い道（`road:alcazar`）を足した。橋の位置と高さは、押し出しの時の推定のままである。
- `castleReferenceParts.mts` に `dryBridges` を足した。ほかの城の保存データは変えていない。

### 2026-12-31: 6城の押し出しを Blender のモデルに替えた

- ノイシュヴァンシュタイン城・ホーエンツォレルン城・シャンボール城・シュノンソー城・カルザン城・ボイニツェ城の押し出しを、1城1部品のモデルに替えた。`<id>.parts.json` の `structures` の代わりに `showCastle` を書く。
- 地形と水は変えていない。ボイニツェ城の内側の幕壁は外した。詳しくは [ce-meshless-show-castles.md](ce-meshless-show-castles.md)。
