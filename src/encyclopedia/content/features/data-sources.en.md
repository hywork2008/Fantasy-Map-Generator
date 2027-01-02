Sources and licences of the geographic data used by real-terrain templates (Precreated heightmaps such as Japan and Britain) and by the Japan local war terrain in 3D.

## Land and administrative areas

| Data | Used for | Licence |
| :--- | :--- | :--- |
| Natural Earth 10m countries (admin-0) | Land and sea in Earth-region templates | Public domain |
| Natural Earth 10m states and provinces (admin-1) | Japan local war terrain: grouping elevation by prefecture, and the coastline | Public domain |

Credit: Made with Natural Earth. https://www.naturalearthdata.com/

## Elevation

| Data | Used for | Licence and credit |
| :--- | :--- | :--- |
| AWS Terrain Tiles (Terrarium) | Cell heights of Earth-region templates; the 1 km to 100 m levels of the Japan local war terrain | Per source. Around Japan: SRTM, GMTED2010, ETOPO1 and others (public domain). List: https://github.com/tilezen/joerd/blob/master/docs/attribution.md |
| GSI elevation tiles (DEM10B and others), Geospatial Information Authority of Japan | The fine levels of the Japan local war terrain (preferred by default) | Public Data License v1.0 (PDL1.0). Credit: processed from GSI elevation tiles (https://maps.gsi.go.jp/development/ichiran.html) |

Public Data License v1.0: https://www.digital.go.jp/resources/open_data/public_data_license_v1.0

## Rivers

| Data | Used for | Licence and credit |
| :--- | :--- | :--- |
| GSI vector tiles (experimental), river layer from Global Map Japan (1:1,000,000) | Real rivers drawn in the Japan local war terrain, and the valleys carved along them | GSI content terms (compatible with Public Data License v1.0). Credit: processed from GSI vector tiles (Global Map Japan) |

The FMG rivers made by map generation (the rivers the simulation uses) are separate from these real rivers. By default the local war terrain draws the FMG rivers as water at their 2D map width. The real rivers are not distributed; when baked locally, a setting switches to them.

## Historical borders and settlements

Tools, "Import GeoJSON", reads historical borders and towns. Files for the Hundred Years' War, for 1337 and 1454, are in docs/data/hundred-years-war/ of the source code. Files you supply work too.

| Data | Used for | Licence and credit |
| :--- | :--- | :--- |
| Cliopatria (Seshat Global History Databank) | Territory of states, year by year | CC BY 4.0. https://github.com/Seshat-Global-History-Databank/cliopatria |
| Wikidata | Longitude and latitude of towns, capitals and battlefields | CC0 1.0. https://www.wikidata.org/ |
| European urban population, 700 - 2000 (Eltjo Buringh) | People of towns, 1300 to 1500 | CC0 1.0. https://doi.org/10.17026/dans-xzy-u62q |
| From Baghdad to London (Bosker, Buringh, van Zanden) | People of Paris and of towns in Anatolia and North Africa | CC0 1.0. https://doi.org/10.7910/DVN/24747 |

CC BY 4.0: https://creativecommons.org/licenses/by/4.0/

The files for the Hundred Years' War hold one year of Cliopatria each, with names and overlords corrected and coordinates rounded. They are distributed under CC BY 4.0.

The import changes the data as follows. When you publish a map made with it, state the changes along with the source and licence.

- Only the territories of the chosen year are kept, and records that sum up other states are left out.
- Borders are fitted to the map's cells. Gaps left where coastlines differ go to the nearest state, and towns that fall in the sea move to land nearby.
- Members of a realm become its vassals.

For any other data, check its terms of use.

## Processing

Heights are resampled from these tiles when a map is generated and when a local war window is prepared (bilinear interpolation, coastline tests, river corridors carved down, ground flattened around towns). The terrain on screen is not the source data itself.

Details: docs/plan/japan-local-war-terrain.md and docs/plan/earth-geography-heightmaps.md.
