# Chicago scene

`Chicago` covers a 4.25 km square of downtown Chicago, centred near
41.885° N, 87.620° W: the Loop and Near North Side, with Willis Tower,
875 North Michigan Avenue, Marina City, Lake Point Tower, the Chicago River,
the Lake Michigan shore and the whole of Navy Pier. Streets have asphalt, lane
lines and crosswalks. The lakeshore from Navy Pier's Gateway Park to Olive Park and DuSable
Park has lawns. Millennium and Grant
Park have lawns, trees, the Crown Fountain, the Pritzker Pavilion with its
trellis and the BP Pedestrian Bridge. Cloud Gate is left out because no licence
to publish a model of it is known (see [Cloud Gate](#cloud-gate)); the renderer
now has a [mirror material](architecture.md#mirror-material)
([#616](https://github.com/nemolize/web-gi/issues/616)). The river and lake
use the same reflective water material and ripples as the
[London scene](london.md).

The sources are U.S. Geological Survey data, which is in the
[public domain](https://www.usgs.gov/faqs/what-are-terms-uselicensing-map-services-and-data-national-map):

- the 3D Elevation Program lidar survey of Cook County, flown April-May 2017
  ([dataset description](https://www.fisheries.noaa.gov/inport/item/59012)),
  read from the public
  [Entwine Point Tile copy](https://registry.opendata.aws/usgs-lidar/)
  `USGS_LPC_IL_4County_Cook_2017_LAS_2019`;
- the [National Hydrography Dataset](https://www.usgs.gov/national-hydrography/national-hydrography-dataset)
  river, canal and Lake Michigan polygons;
- road centrelines from the
  [transportation service](https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer)
  of The National Map, which takes them from the U.S. Census Bureau's TIGER
  files;
- [National Agriculture Imagery Program](https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer)
  aerial imagery of 2019, from the NAIP Plus service of The National Map, for
  the lawns and to trace the park landmarks on. Data from The National Map is in
  the public domain with no restrictions on use (read on 2026-12-14); USGS asks
  for the credit "Map services and data available from U.S. Geological Survey,
  National Geospatial Program."

No credit is required; the app names the sources and the changes. Buildings
finished after spring 2017 are not in the model.

## Other sources considered

The [investigation for #546](https://github.com/nemolize/web-gi/issues/546)
left two licences unverified. Both were read on 2026-12-13 and neither source
is used:

- Cook County Building Footprints 2022: the item's licence text is only a
  disclaimer. [Cook County Code §2-220](https://cook-county.legistar.com/LegislationDetail.aspx?FullText=1&GUID=D6FA0EDA-DAEB-4FB4-8EFD-22DE71782D79&ID=1526439)
  names commercial and noncommercial users and does not clearly permit an
  individual to publish a derived model.
- City of Chicago Building Footprints: the
  [Data Terms of Use](https://www.chicago.gov/city/en/narr/foia/data_disclaimer.html)
  let the City require any distribution to stop, and the layer gives storeys,
  not heights.

## Build differences

This follows the [Shibuya city build steps](plateau-city-scenes.md), reusing
the rectangle and building-centre rule, mesh placement, device and triangle
checks, WGMB writer, and model registration and publication. The input is a
point cloud, so the buildings are derived from it:

- The scene is placed at one unit per kilometre, as `New York` is; Shibuya uses
  two.
- Read the octree nodes over the crop down to depth 9, a point about every
  1.2 m. Coordinates are Web Mercator, scaled by the cosine of the centre
  latitude to local metres.
- The ground is one plane at the median height of the ground points (180.5 m).
- On a 1.5 m grid, keep the highest unclassified (class 1) or building
  (class 6) return per cell that stands 4 m or more above ground. The survey
  leaves most towers unclassified, so class 6 alone has no high-rises.
  Vegetation (class 5) also completes a roof edge at a similar height.
- Trees are drawn across the whole crop, except on bridge decks and under the
  elevated railway, in buildings, on water, and where landmarks stand. On the same grid, a high point of medium or high vegetation (classes 4 and 5) 3 to
  25 m up becomes a tree if 60% of the surrounding 5 × 5 cells are vegetation
  too and no taller tree stands within 8 m. Each is a smooth-shaded 20-triangle
  crown without a trunk, as tall as that point, in one of three greens. The
  steel trellis over the Pritzker Pavilion lawn is classed as vegetation, so no
  trees are taken from a rectangle around it, nor on the bridge or the pool.
- Ground inside the Millennium and Grant Park rectangle is lawn where the imagery reflects at
  least as much near infrared as red (NDVI of 0 or more), outside buildings and
  bridge decks, the BP bridge included. Lawn under a tree crown is what the
  crown looks like from above. Outlines are simplified with a one-cell
  tolerance; patches under 12 cells and holes under 4 are dropped.
- Lawns also cover the lakeshore from the river's mouth north to 41.896° N,
  Navy Pier's Gateway Park and Olive Park included, outlined the same way.
- The landmarks are built by hand in `scripts/chicago-landmarks.ts`: plans
  traced on the imagery, heights read off the lidar. The bandshell's steel
  plates, the fountain's two glass towers and reflecting pool, the trellis and
  the bridge are simplified, and their steel is a diffuse grey. The survey's
  returns where the towers and plates stand are discarded, so that they do not
  also become blocks. The fountain's face videos are not reproduced.
- Neighbouring cells within 4 m of height form one roof region, extruded to
  its median height; a tower with setbacks becomes several regions. A region
  under 40 cells joins the neighbour it touches most, or is dropped.
- A cell within 6 m east-west and north-south of a bridge-deck return (class 17) and no more than 8 m above it, or anywhere below it, is left out:
  bridges, and the elevated railway with most of its trains and stations.
- Regions that touch are one building, kept or dropped whole by its centre. A
  building that reaches the grid's edge, 100 m past the crop, cannot be judged
  whole and is left out.
- Outlines are simplified with a 1.1-cell tolerance. Courtyards of 60 cells or
  more stay open.
- The two Marina City towers become regular 24-sided polygons of the same
  area.
- Seven other curved plans, Lake Point Tower and 333 West Wacker Drive among
  them, are listed by position.
  Their traced outline is averaged and its corners cut, except between straight
  edges of 9 cells or more. A curved building not in the list shades as facets.
- Walls meeting at 40° or less share smooth normals, so round towers shade as
  curves while square and 45° cut corners stay sharp.
- A building is left out when most of its cells belong to roof regions whose
  bounding-box centre is on the water (boats, breakwaters).
- Each lower roof runs 3 m under the taller tier beside it, so their separately
  simplified outlines leave no slit.
- Roads are the centrelines given a width by class, or by name for a few wide
  park drives, on the ground that is not lawn, water or pool; the rest of the
  paving reads as sidewalk. A road over ground that the shoreline data calls
  water, such as Navy Pier's, is drawn 0.1 m above the water where the survey
  has ground returns, with the ground between and beside its lanes drawn as
  sidewalk (Lake Shore Drive's bend west of DuSable Harbor). Lane lines and crosswalks are
  [placed by rule](adr/0014-chicago-roads.md). The lower decks of Wacker Drive
  and other streets are left out, and roads stop at the river, whose bridges are
  not modelled.
- Land and water are triangulated separately at ground height. Of the bridge decks, only the BP Pedestrian Bridge is modelled, by hand.
- Walls and roofs carry
  [invented textures](adr/0013-chicago-facades.md), made with image generation;
  each roof's colour is taken from the imagery.
- Willis Tower and 875 North Michigan Avenue get the dark bronze wall. Their
  heights come out as 445 m and 338 m.

The model keeps 1,143 buildings made of 3,421 roof regions and 21,621 trees. 10
buildings on the water and 3,957 small clusters are left out. It has 632,522
triangles, including 363 water triangles, and is 78,922,904 bytes (75.3 MiB);
the converter checks that it fits the 128 MiB device buffer (ADR 0010), with no
thinning.

## Cloud Gate

Anish Kapoor registered Cloud Gate with the U.S. Copyright Office in January 2016. In 2018 he sued the National Rifle Association for using an image of it
in a video, arguing that visitors may photograph the sculpture but that he owns
the copyright to commercial images; the NRA removed the image and the case
settled out of court
([The Art Newspaper](https://www.theartnewspaper.com/2018/12/06/kapoor-reaches-out-of-court-settlement-with-the-nra-to-remove-sculpture-from-abhorrent-video),
[Artnet](https://news.artnet.com/art-world/anish-kapoor-nra-settlement-1412923)).
Stock-photo agencies treat its images as editorial-only without clearance from
the artist. No source read says that a 3D model of it may be published, and
none was found that offers a licence, so the sculpture is not modelled (read on
2026-12-19). The mirror material in the renderer needs no model of it: add the
sculpture by giving its triangles the `mirror` surface type once a licence is
in hand.

The model was not rebuilt for #616, so its size is unchanged: 632,522
triangles and 78,922,904 bytes (75.3 MiB), under the device-buffer check of
ADR 0010 and ADR 0017, not the old 350,000-triangle and 35 MiB limits.

## Rebuild

Fetch the water polygons, then convert, all under the ignored `models/`
directory. The converter downloads about 260 MiB of survey tiles and 22 MiB of
imagery into the cache directory and reuses them on the next run.

```sh
set -e
pnpm install --frozen-lockfile
mkdir -p models/chicago
nhd=https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer
curl --fail --silent --show-error --get "$nhd/9/query" \
  --data-urlencode 'where=1=1' \
  --data-urlencode 'geometry=-87.66,41.865,-87.59,41.906' \
  --data-urlencode 'geometryType=esriGeometryEnvelope' \
  --data-urlencode 'inSR=4326' --data-urlencode 'spatialRel=esriSpatialRelIntersects' \
  --data-urlencode 'outFields=*' --data-urlencode 'outSR=4326' \
  --data-urlencode 'f=geojson' --output models/chicago/rivers.geojson
curl --fail --silent --show-error --get "$nhd/12/query" \
  --data-urlencode "where=PERMANENT_IDENTIFIER='{0BB28A37-D665-4735-A2DA-5C08014F9EEF}'" \
  --data-urlencode 'outFields=gnis_name,ftype,permanent_identifier' \
  --data-urlencode 'outSR=4326' --data-urlencode 'geometryPrecision=6' \
  --data-urlencode 'maxAllowableOffset=0.00003' \
  --data-urlencode 'f=geojson' --output models/chicago/lake.geojson
node scripts/run-ts.mjs scripts/convert-chicago.ts \
  models/chicago/cache models/chicago/rivers.geojson \
  models/chicago/lake.geojson models/chicago/chicago.wgmb
```

The recorded build used water downloads with SHA-256
`2c9b196dfc487cfddbbd6de271db44e93ff21441be432d3b7faa739135bb9d82`
(rivers) and
`fb2547fdcaf6a84ed48b2097e9ae561a09bdddf0653e83d8c6681619adbc5754`
(lake), and imagery with SHA-256
`3b54e0d194cf1816d3bedfb6ebbc9542cb8432b074559e59a1ed5f2e139df155`
for the lawns of the two parks and
`61cc27c2345f026a0af7b61ae89bcbd71296cf05156e13e129b93ee57377a759`
for those of the lakeshore, and
`eb39acc6936d1720c72569d2e5e7584d6a17318beec380610633dcc136a16698` for the
roof colours. Behind an HTTP proxy, set `NODE_USE_ENV_PROXY=1` for the converter.

## Publish

With authorised access to the Bantex Cloudflare account, follow the
[Shibuya publish steps](shibuya.md#publish) using `chicago` as the object
name prefix. Download the resulting URL with an `Origin` request header
and check its byte count, SHA-256 and `Access-Control-Allow-Origin` response
header before updating the `chicago` manifest in `src/gi/mesh-models.ts`.
