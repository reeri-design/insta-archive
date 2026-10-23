# Demo dataset expansion plan (Stage 4)

**Status: proposed content plan, not implemented.** This is the item list agreed before any media is sourced (Stage 4b) or enriched (4c). Nothing here is in `src/demo/dataset/manifest.json` yet. The 12 current items (`DemoKnit01`–`DemoDisk12`), their AI records and their 11 search cases stay exactly as committed.

## Composition: 96 items

| | Count | Notes |
|---|---|---|
| Themes | crafts 18 · art 18 · interiors 16 · travel 16 · fashion 14 · internet 14 | Uneven on purpose |
| Posts (1 image) | 38 | |
| Carousels | 28 | Mostly 2–4 slides; 1 of 8 |
| Reels, video kept | 9 | 6–10 s, 720×1280, no audio, made from CC0 stills |
| Reels, frames only | 10 | 5–8 frames plus cover (`frames`) |
| Reels, cover only (video withheld) | 6 | `coverOnly` |
| Media unavailable | 2 | One Reel (deleted), one item of unknown kind (account private) (`unavailable`) |
| Text only | 3 | Caption only, no media (`textOnly`); shown as “Text post” |
| Without a caption | 8 | All have media, so the AI description is their only searchable text |
| Hashtags only | 2 | |
| Not in English | 3 | Japanese (`DemoKintsugi13`), Portuguese (`DemoAzulejos71`), Spanish (`DemoAnillos53`) |
| Creators | 67 | 22 recurring (2–3 items each) |
| From DMs | 20 | 12 you sent with your own note, 8 sent by a friend; 4 also saved (`moreSources`) |
| Items with AI | 90 planned | Every item with media. The 6 items without media (unavailable or text only) stay unenriched |

**DM threads** (all names invented):
- “Trip planning” with Maya
- “Group chat” with Sam
- “Studio buddies” with Ana
- “Flat hunting” with Priya
- “Mum”

**Dates** run from May 2025 to Oct 2026, in clusters (Portugal trip planning in spring 2026, flat hunting in Jan 2026, Japan in Nov 2025). Every new item is dated before the 12 current ones, so when relevance ties, search's final tiebreak (most recent first) favours the current items.

## Rules that protect the 11 current search cases

If new content would crowd out a current case, change the new content, never the case. `src/demo/demo-search.test.ts` pins the 11 cases exactly as committed, and pins the 12 original items, including their media and AI records, by a digest. Changing any of them fails a test.

| Current case | Expects | What new items must avoid |
|---|---|---|
| `breakfast bowls` | Clay02 | Both words together |
| `windowsill` | Shelf04 | The word in captions |
| `#watercolor` | Paint07 | Watercolor in captions (Gouache58 says gouache) |
| `slow travel` | Lake10 | “slow” in travel captions; no #slowtravel |
| `@herbarium.notes` | Bloom08 | Any new item by that creator |
| `Wheel & Kiln` | Clay02 | Any new item by that creator (ceramics go to @clayday.studio) |
| `castle viewpoint` | Tram09 | Castles and viewpoints, in notes and captions |
| `denim jacket` | Denim05 | Denim and jackets in images and captions (Rail54 is dresses only; Thrifted49 is a skirt) |
| `graffiti` | Tram09 | Street art or murals |
| `wingback chair` | Room03 | Wingback chairs. “Chair” alone is fine (Cane39), since it matches only one word |
| `snow-capped mountain` | Lake10 | Mountain imagery (Window74 is flat farmland; Trail82 is forest) |

AI tags can't be controlled in advance, so all 11 cases are re-checked after enrichment (4c).

## Media plan and size

**Sources:**
- **SS:** StockSnap CC0, found through Openverse.
- **Museum:** CC0 museum open-access works (the Met, Art Institute of Chicago, Cleveland Museum of Art, Smithsonian; each checked per item).
- **Original:** made locally with ffmpeg from invented text and shapes. Recorded as an `origin: "original"` source with `madeWith`.
- An arrow (SS→video→frames) means a video generated from the stills, and the frames picked from it by the app's own frame selection.

**Content rules:**
- No identifiable faces.
- No readable brands or logos.
- Contact sheets go to you for review before anything is committed.

**Estimated size:**
- 125 new images at about 100 KB each (960–1080 px long edge, JPEG quality about 75);
- 46 frames at about 70 KB each;
- 8 videos at about 400 KB each.
- That's about **18.9 MB new + 5.4 MB current ≈ 24.3 MB**, against the 25 MB target and 30 MB limit.
- If the real files come out larger, cut slides first: Sketchbook61 8→6, then the 4-slide carousels.

**Limits per file** (enforced): images and frames at most 1 MB, videos at most 1.5 MB.

## Items

Search case IDs refer to the table after this one; **B** marks a current case.

### Crafts and making (18)

| Shortcode | Type · media | Caption direction | Creator | Source context | Month | Media source | Search cases |
|---|---|---|---|---|---|---|---|
| `DemoKnit01` | **existing** · Carousel · 4 slides | (unchanged) winter cardigan WIP · #knitting #handknit #yarnlove | @slowstitch.studio | Saved | 2026-10 | existing | S08 |
| `DemoClay02` | **existing** · Reel · video kept | (unchanged) breakfast bowls on the wheel | @wheelandkiln | Saved | 2026-10 | existing | B: breakfast bowls, Wheel & Kiln; S19 |
| `DemoKintsugi13` | Post · 1 image | Japanese: 金継ぎの練習。割れた湯呑みを直しました。#kintsugi | @kintsugi.notes | Saved | 2025-11 | SS | S25 |
| `DemoSashiko14` | Carousel · 3 slides | Sashiko mending on an old work shirt: running stitch, the back, the patch · #sashiko #visiblemending | @slowstitch.studio | Saved | 2026-02 | SS | S01, S08, S24 |
| `DemoGlaze15` | Reel · video kept | Dipping test tiles in a new celadon glaze · #ceramics #glaze | @clayday.studio | Saved | 2026-03 | SS→video | S04 |
| `DemoThrow16` | Reel · 5 frames + cover | Trimming the foot of a tall vase, start to finish · #ceramics #pottery | @clayday.studio | Saved | 2026-03 | SS→video→frames | S04, S19 |
| `DemoVase17` | Post · 1 image | Cobalt slip on a ceramic vase, finally the blue I wanted · #ceramics | @clayday.studio | DM “Studio buddies”, you sent, your note: “this glaze for the shop shelf?” | 2026-04 | SS | S04, S17 |
| `DemoCyanotype18` | Carousel · 2 slides | Sun prints from the garden, ten minutes in the afternoon light · #sunprint (never says “cyanotype”) | @bluehour.prints | Saved | 2025-07 | SS | S13 |
| `DemoEmbroidery19` | Post · 1 image | First go at satin stitch, the petals took all evening · #embroidery | @threadandhoop | Saved | 2025-09 | SS | S20 |
| `DemoNapkins20` | Carousel · 4 slides | Embroidered initials for a set of linen napkins (no “wedding”) | @threadandhoop | DM “Mum”, you sent, your note: “could we do these for Leila's wedding?” | 2026-05 | SS | S11, S20, S21✗ |
| `DemoLoom21` | Reel · video kept | Tapestry weaving on a frame loom, rows of wool and cotton | @loomandlight | Saved | 2025-12 | SS→video | S10 |
| `DemoHanging22` | Carousel · 3 slides | Wall hanging finished. Warp, weft and a lot of patience · #weaving | @loomandlight | Saved + DM “Studio buddies”, from Ana | 2026-01 | SS | S10 |
| `DemoIndigo23` | Reel · 6 frames + cover | Indigo vat day: dip, oxidise, dip again · #indigo #naturaldye | @dyehouse.days | Saved | 2025-08 | SS→video→frames | S06 |
| `DemoBeads24` | Post · 1 image | Glass bead earrings for the market stall; jewelry from leftover seed beads | @beadbox.atelier | Saved | 2025-10 | SS | S23 |
| `DemoBinding25` | Carousel · 4 slides | Coptic stitch binding, step by step: fold, punch, sew, cover · #bookbinding | @papercut.bindery | Saved | 2025-06 | SS |  |
| `DemoCandle26` | Reel · cover only (video withheld) | Pouring beeswax pillars ♪ (video withheld) | @wickandwax | Saved | 2025-12 | SS | S32 |
| `DemoSpoon27` | Reel · 5 frames + cover | Carving a cherry spoon from a branch · #spooncarving #greenwood | @greenwood.hands | Saved + DM “Group chat”, you sent, your note: “the spoon carver I told you about” | 2026-06 | SS→video→frames |  |
| `DemoQuilt28` | Text only | Quilt maths: 12 blocks across, 15 down, 2.5 inch sashing. Cut everything twice before you cut it once. | @patchwork.notes | Saved | 2025-05 | — | S03 |

### Interiors and objects (16)

| Shortcode | Type · media | Caption direction | Creator | Source context | Month | Media source | Search cases |
|---|---|---|---|---|---|---|---|
| `DemoRoom03` | **existing** · Post · 1 image | (unchanged) reading corner | @quietcorners | Saved | 2026-10 | existing | B: wingback chair |
| `DemoShelf04` | **existing** · Carousel · 3 slides | (unchanged) windowsill still life | @objectsofuse | Saved | 2026-10 | existing | B: windowsill |
| `DemoTerrazzo29` | Post · 1 image | Terrazzo side table, poured and polished in our garage | @castingroom | Saved | 2025-09 | SS | S02 |
| `DemoGreens30` | Carousel · 4 slides | Three greens on one wall: swatches, morning light, evening light, the one we chose (no “hallway”) | @quietcorners | Saved + DM “Flat hunting”, you sent, your note: “if we get the flat, this green for the hallway” | 2026-01 | SS | S33 |
| `DemoRug31` | Post · 1 image | Hand-knotted wool rug, the colours of dried apricots | @objectsofuse | Saved | 2025-11 | SS | S22 |
| `DemoLantern32` | Carousel · 2 slides | Paper lantern over the dining table: afternoon, and at dusk | @lumen.home | Saved | 2025-10 | SS |  |
| `DemoShelves33` | Reel · 5 frames + cover | Tour of the smallest flat we've lived in: open shelves, one burner, a lot of jars (no “kitchen”) | @smallspace.living | Saved | 2026-02 | SS→video→frames | S15 |
| `DemoTiles34` | Carousel · 2 slides | (no caption) hand-painted bathroom tiles | @tilehunter | Saved | 2025-08 | SS | S14 |
| `DemoBench35` | Post · 1 image | Oak bench by the door, shoes underneath, keys on the hook | @objectsofuse | Saved | 2025-07 | SS |  |
| `DemoPlants36` | Carousel · 4 slides | Plant shelf rotation for winter: same shelf, four arrangements | @greenroom.daily | DM “Flat hunting”, from Priya | 2026-01 | SS |  |
| `DemoSpines37` | Post · 1 image | (no caption) bookshelf sorted by colour | @spine.stacks | Saved | 2025-06 | SS | S16b |
| `DemoCurtain38` | Reel · video kept | Linen curtains, open window, Sunday | @lumen.home | Saved | 2025-08 | SS→video | S21✗ |
| `DemoCane39` | Post · 1 image | Re-caning a bentwood chair seat, strand by strand | @restore.room | Saved | 2025-05 | SS |  |
| `DemoReset40` | Reel · cover only (video withheld) | Studio reset at the end of the week 🎵 (video withheld) | @smallspace.living | Saved | 2026-03 | SS |  |
| `DemoTable41` | Carousel · 3 slides | Table for six: linen, mismatched plates, candles from the market | @hostingnotes | DM “Group chat”, you sent, your note: “dinner at mine on the 14th, it'll look like this (ish)” | 2026-04 | SS | S12, S21✗ |
| `DemoPaints42` | Text only | Paint names we liked: Pigeon, Mizzle, Light Blue, French Gray. Order tester pots before Saturday. | @paintchart.notes | Saved | 2026-01 | — |  |

### Fashion (14)

| Shortcode | Type · media | Caption direction | Creator | Source context | Month | Media source | Search cases |
|---|---|---|---|---|---|---|---|
| `DemoDenim05` | **existing** · Post · 1 image | (unchanged, no caption) patched denim jacket | @indigoarchive | Saved | 2026-10 | existing | B: denim jacket |
| `DemoRack06` | **existing** · Reel · 8 frames + cover | (unchanged) secondhand rail | @secondrack | Saved | 2026-10 | existing |  |
| `DemoScarf43` | Carousel · 3 slides | Three ways to tie a silk scarf: neck, hair, bag handle | @secondrack | Saved | 2026-05 | SS |  |
| `DemoLoafers44` | Post · 1 image | Ten-year-old loafers, resoled and polished | @cobbler.bench | Saved | 2025-10 | SS |  |
| `DemoDarning45` | Reel · 5 frames + cover | Darning a jumper elbow with a darning mushroom · #visiblemending | @mendmore | Saved | 2025-11 | SS→video→frames | S24 |
| `DemoJumper46` | Post · 1 image | (no caption) hand-knit jumper, flat lay | @woolgather | Saved | 2025-12 | SS |  |
| `DemoDyed47` | Carousel · 2 slides | Indigo-dyed linen shirt, two dips, a week of wear · #indigo | @dyehouse.days | Saved | 2025-09 | SS | S06, S21✗ |
| `DemoHats48` | Post · 1 image | Straw hats for summer, hung by the door | @hatbox.vintage | Saved | 2025-06 | SS |  |
| `DemoThrifted49` | Post · 1 image | #ootd #thrifted #secondhandfirst (hashtags only; a patterned skirt, no jackets) | @thriftlog | Saved | 2026-03 | SS |  |
| `DemoHem50` | Reel · video kept | Rolling a narrow hem on a cotton dress | @seamline.studio | Saved | 2026-04 | SS→video |  |
| `DemoPattern51` | Carousel · 4 slides | Cutting out a dress pattern: layout, pins, chalk, the first seam | @seamline.studio | DM “Studio buddies”, you sent, your note: “the pattern for the market dress” | 2026-04 | SS |  |
| `DemoTote52` | Reel · cover only (video withheld) | Making a tote from offcuts 🎵 (video withheld) | @offcut.club | Saved | 2025-07 | SS |  |
| `DemoAnillos53` | Carousel · 3 slides | Spanish: Anillos de plata martillada, hechos a mano en el taller | @silversmith.sun | Saved | 2026-02 | SS | S27 |
| `DemoRail54` | Post · 1 image | Found this rail at the Sunday market, 70s prints everywhere (dresses only) | @secondrack | DM “Group chat”, from Sam | 2026-06 | SS |  |

### Art and illustration (18)

| Shortcode | Type · media | Caption direction | Creator | Source context | Month | Media source | Search cases |
|---|---|---|---|---|---|---|---|
| `DemoPaint07` | **existing** · Carousel · 2 slides | (unchanged) #watercolor swatches | @paletteknife.days | Saved | 2026-10 | existing | B: #watercolor |
| `DemoBloom08` | **existing** · Post · 1 image | (unchanged) botanical miniature | @herbarium.notes | Saved | 2026-10 | existing | B: @herbarium.notes |
| `DemoRiso55` | Post · 1 image | Two-colour risograph: fluorescent pink and teal · #risograph | @riso.press | Saved | 2025-09 | SS/Original | S05, S07 |
| `DemoZine56` | Carousel · 4 slides | Zine spreads, printed on the riso: cover, centrefold, back · #risograph #zine | @riso.press | DM “Group chat”, from Sam | 2025-10 | SS/Original | S05, S07 |
| `DemoDrum57` | Reel · video kept | The drum spinning, 400 copies in · #risograph | @riso.press | Saved | 2025-10 | SS→video | S05, S07 |
| `DemoGouache58` | Carousel · 3 slides | Gouache sky studies, fifteen minutes each · #gouache (no “watercolor”) | @paletteknife.days | Saved | 2026-01 | SS |  |
| `DemoHeron59` | Post · 1 image | Heron in sumi ink, one breath per stroke | @inkstone.daily | Saved | 2025-08 | Museum |  |
| `DemoLemon60` | Post · 1 image | Twenty minutes in front of this: Dutch still life, the lemon peel! | @gallerywalks | DM “Trip planning”, you sent, your note: “the museum on day two, I want to see this one” | 2026-03 | Museum |  |
| `DemoSketchbook61` | Carousel · 8 slides | A month of sketchbook pages, one a day · #sketchbook | @dailypages | Saved | 2025-12 | SS |  |
| `DemoLinocut62` | Reel · 5 frames + cover | Carving and pulling a linocut, start to finish · #linocut #printmaking | @gougeandroll | Saved | 2026-02 | SS→video→frames | S21 |
| `DemoType63` | Post · 1 image | (no caption) letterpress type tray | @setinlead | Saved | 2025-07 | SS |  |
| `DemoCollage64` | Carousel · 2 slides | Collage from old seed catalogues and a glue stick | @scissorsandglue | Saved | 2025-11 | Museum |  |
| `DemoFerns65` | Carousel · 2 slides | Plates from an 1800s botanical book, the ferns especially | @archive.plates | Saved + DM “Mum”, you sent, your note: “for your spare room, framed?” | 2026-05 | Museum | S34 |
| `DemoLettering66` | Reel · cover only (video withheld) | Brush lettering practice, a whole alphabet ♪ (video withheld) | @letterforms.co | Saved | 2025-09 | SS |  |
| `DemoPalette67` | Post · 1 image | Mixing a grey from three primaries | @paletteknife.days | Saved | 2026-02 | SS |  |
| `DemoBirds68` | Reel · video kept | Stop-motion paper birds, twelve frames a second | @flipbook.studio | Saved | 2025-06 | Original→video |  |
| `DemoOpening69` | Reel · unavailable (deleted) | Gallery opening walk-through (post deleted) | @gallerywalks | Saved | 2025-05 | — |  |
| `DemoStamps70` | Post · 1 image | (no caption) hand-carved rubber stamps | @gougeandroll | Saved | 2025-12 | SS |  |

### Travel and places (16)

| Shortcode | Type · media | Caption direction | Creator | Source context | Month | Media source | Search cases |
|---|---|---|---|---|---|---|---|
| `DemoTram09` | **existing** · Post · 1 image | (unchanged) Lisbon tram · note: castle viewpoint | @streetcar.diaries | DM (unchanged) | 2026-10 | existing | B: castle viewpoint, graffiti; S18 |
| `DemoLake10` | **existing** · Carousel · 2 slides | (unchanged) #slowtravel train at twilight | @northboundtrains | Saved | 2026-10 | existing | B: slow travel, snow-capped mountain |
| `DemoAzulejos71` | Post · 1 image | Portuguese: Azulejos numa fachada em Alfama, Lisboa | @streetcar.diaries | Saved | 2026-04 | SS | S14, S18, S26 |
| `DemoSouk72` | Carousel · 4 slides | Morning market in Marrakech: spices, lanterns, mint tea, the cat at stall 12 | @wanderingplates | Saved | 2025-10 | SS |  |
| `DemoCoast73` | Post · 1 image | Rugged coastline walk, wind the whole way | @saltandpaths | Saved | 2025-08 | SS | S22✗ |
| `DemoWindow74` | Reel · video kept | Window seat, farmland going by (flat land, no mountains) | @northboundtrains | Saved | 2026-03 | SS→video |  |
| `DemoRamen75` | Post · 1 image | Late-night ramen near the station, Tokyo | @wanderingplates | DM “Trip planning”, you sent, your note: “first dinner when we arrive?” | 2025-11 | SS |  |
| `DemoMoss76` | Carousel · 3 slides | Moss garden in Kyoto, raked gravel, quiet | @kyoto.walks | Saved | 2025-11 | SS |  |
| `DemoRoute77` | Post · 1 image | Hand-drawn map of our route through Portugal | @saltandpaths | Saved | 2026-03 | Original |  |
| `DemoFerry78` | Reel · 5 frames + cover | Ferry to the islands, gulls following the whole way | @islandhopping | Saved | 2025-07 | SS→video→frames |  |
| `DemoDunes79` | Post · 1 image | (no caption) sand dunes at sunrise | @wanderingplates | Saved | 2025-10 | SS | S16a |
| `DemoCorner80` | Carousel · 2 slides | Café on the corner, croissant, the same table every morning | @parisianhours | DM “Trip planning”, from Maya | 2026-02 | SS |  |
| `DemoLanterns81` | Reel · cover only (video withheld) | Night market in Taipei 🎶 (video withheld) | @neonnights | Saved | 2025-09 | SS |  |
| `DemoTrail82` | Reel · 5 frames + cover | Forest trail to the waterfall, three hours there and back | @saltandpaths | Saved | 2025-06 | SS→video→frames |  |
| `DemoShutters83` | Unknown · unavailable (private) | That tiny hotel in Porto with the green shutters (account now private) | @pensaoverde | DM “Trip planning”, you sent, your note: “can we stay here?” | 2026-03 | — | S31 |
| `DemoBridge84` | Post · 1 image | Stone bridge at dusk, the river very still | @oldstones | Saved | 2025-05 | SS |  |

### Internet brain (14)

| Shortcode | Type · media | Caption direction | Creator | Source context | Month | Media source | Search cases |
|---|---|---|---|---|---|---|---|
| `DemoCat11` | **existing** · Post · 1 image | (unchanged) cat portrait | @catcontent.daily | Saved | 2026-10 | existing |  |
| `DemoDisk12` | **existing** · Post · 1 image | (unchanged) floppy disks | @oldtech.club | DM (unchanged) | 2026-09 | existing | S09 |
| `DemoLater85` | Post · 1 image | me: I'll just save this for later / later: 4,000 saved posts | @savedforlater.club | Saved | 2026-01 | Original |  |
| `DemoFree86` | Post · 1 image | Things that are free: libraries, walks, the sky at 6pm (a notes-app card) | @softwords | Saved | 2025-12 | Original |  |
| `DemoBall87` | Reel · video kept | He has one toy and it is this ball | @dogsofthepark | DM “Group chat”, from Sam | 2026-05 | SS→video |  |
| `DemoBox88` | Reel · cover only (video withheld) | cat vs. cardboard box (sound on) (video withheld) | @catcontent.daily | Saved | 2026-02 | SS |  |
| `DemoKeys89` | Post · 1 image | Mechanical keyboard from 1987, still clacks | @oldtech.club | Saved | 2025-11 | SS | S09 |
| `DemoFrogs90` | Carousel · 3 slides | Pixel art frogs, 16×16, one a day | @pixelpond | Saved | 2025-08 | Original |  |
| `DemoHobbies91` | Text only | Reminder: you don't have to monetise your hobbies. | @softwords | Saved | 2026-04 | — | S30 |
| `DemoPie92` | Post · 1 image | Pie chart: how I spend a Sunday. 70% scrolling, 20% saving, 10% actually doing | @chartsdaily | Saved | 2025-09 | Original |  |
| `DemoGoose93` | Post · 1 image | (no caption) a goose, unimpressed | @honk.daily | DM “Group chat”, from Sam | 2025-10 | SS |  |
| `DemoPasta94` | Carousel · 4 slides | Tomato pasta, four steps, one pan. Recipe on the second slide. | @onepan.kitchen | DM “Group chat”, you sent, your note: “making this on Friday” | 2026-06 | SS | S35 |
| `DemoSheet95` | Reel · 5 frames + cover | How to fold a fitted sheet, finally | @homehacks.daily | Saved | 2025-07 | SS→video→frames |  |
| `DemoPond96` | Post · 1 image | #frogs #frogsofinstagram (hashtags only) | @pondlife | Saved | 2025-06 | SS |  |

## Planned search cases

The 11 current cases (B) stay as they are.

Some of these new cases depend on the AI. Their expected results are provisional until enrichment (4c) and are confirmed in 4d, by keeping the case or adjusting the new content.

Fields used below:
- `maxResults`: the query returns at most this many items.
- `exclude`: items the query must not return.
- `none`: a query that must find nothing.

| ID | Query | Kind | Expected | Checks |
|---|---|---|---|---|
| S01 | `sashiko mending` | caption | Sashiko14 first (caption); maxResults 3 | Phrase in a caption |
| S02 | `terrazzo` | caption | Terrazzo29 first; maxResults 2 | One rare word |
| S03 | `quilt maths` | caption | Quilt28 first | A text-only item is searchable |
| S04 | `#ceramics` | hashtag | Glaze15, Throw16, Vase17 in the top 4; maxResults 6 | A hashtag returns a small set |
| S05 | `#risograph` | hashtag | Riso55, Zine56, Drum57 in the top 3; maxResults 4 | Hashtag set across posts, carousels and Reels |
| S06 | `#indigo` | hashtag | Indigo23, Dyed47 in the top 2; maxResults 4 | Hashtag across themes (crafts and fashion) |
| S07 | `@riso.press` | creator | The 3 riso items; maxResults 3 | Recurring creator, exact set |
| S08 | `Slow Stitch Studio` | creator | Knit01, Sashiko14 in the top 2 | Display name. Rack06's “slow fashion” tag matches one word only |
| S09 | `@oldtech.club` | creator | Disk12, Keys89 in the top 2; maxResults 2 | A current and a new item from one creator |
| S10 | `@loomandlight` | creator | Loom21, Hanging22; maxResults 2 | Creator of a saved-and-DM item |
| S11 | `Leila` | note | Napkins20 first (note, not caption) | Words only in your note |
| S12 | `dinner at mine` | note | Table41 first (note) | Note phrase with a stopword |
| S13 | `cyanotype` | ai | Cyanotype18 first (tags, not caption) | AI tag only (provisional) |
| S14 | `hand-painted tiles` | ai | Tiles34 first; Azulejos71 in the top 3 | An uncaptioned item's AI phrase outranks a captioned one's (provisional) |
| S15 | `kitchen` | ai | Shelves33 in the top 3 (summary or tags) | AI from Reel frames; the caption avoids the word (provisional) |
| S16a | `sand dunes` | ai | Dunes79 first | Uncaptioned post (provisional) |
| S16b | `bookshelf` | ai | Spines37 first | Uncaptioned post (provisional) |
| S17 | `blue ceramic vase` | multi | Vase17 first | Items matching all words rank above those matching 2 |
| S18 | `lisbon tram` | multi | Tram09 first; Azulejos71 in the top 3 | Several words across items. Azulejos71's caption says “Lisboa”, so it relies on AI (provisional) |
| S19 | `pottery inspiration` | multi | Throw16 and Clay02 in the top 3 | The generic word “inspiration” doesn't swamp results |
| S20 | `embroid` | partial | Embroidery19, Napkins20 in the top 2; maxResults 3 | Matching the start of words |
| S21 | `lino` | partial | Linocut62 first; exclude Curtain38, Napkins20, Dyed47, Table41 | A prefix doesn't match “linen” |
| S22 | `rug` | partial | Rug31 first; exclude Coast73 | Words of 3 letters or fewer match whole words only (not “rugged”) |
| S23 | `jewellery` | caption | Beads24 in the top 3 (caption says “jewelry”) | British-to-American spelling folding |
| S24 | `#visiblemending` | hashtag | Sashiko14, Darning45 in the top 2; maxResults 2 | Hashtag across themes |
| S25 | `金継ぎ` | caption | Kintsugi13 first; maxResults 1 | Japanese text matched anywhere in a word |
| S26 | `azulejos` | caption | Azulejos71 in the top 2 | Portuguese caption. Tiles34 may be tagged “azulejo” |
| S27 | `anillos` | caption | Anillos53 first | Spanish caption |
| S28 | `submarine` | none | No results | No-results message |
| S29 | `zzqx` | none | No results | Nonsense query |
| S30 | `monetise` | caption | Hobbies91 first | Text-only item; a spelling with no folding rule |
| S31 | `green shutters` | caption | Shutters83 first | An item whose media is unavailable is still found; Greens30 matches one word only |
| S32 | `beeswax` | caption | Candle26 first | Cover-only Reel |
| S33 | `hallway` | note | Greens30 first (note) | Note on an item that is both saved and in a DM |
| S34 | `spare room` | note | Ferns65 first (note) | Note phrase; “room” alone is common in AI text |
| S35 | `friday` | note | Pasta94 first (note) | Note on a carousel shared in a DM |

That's 36 new cases, plus the 11 current ones, for 47 in total.

## Open questions for review

1. **Text-only items** (resolved): a text-only item is seeded as retrieval finished with no media at all. The app reads that as its own `text` media state, shown as “Text post”, separate from unavailable media. Real retrieval never records an item as finished without storing something, so real items aren't affected.
2. **Items of unknown kind:** an item without media from a `/p/` link stays of kind `unknown`, as it would in a real archive. Its tile then reads “Saved item” rather than “Post”.
3. **AI-dependent cases** (S13–S16b, S18, S26, and S14/S18's second expected items) are provisional. They go into the manifest only after the items' real AI records are copied in (Stage 4c), and they're confirmed or adjusted against those records in Stage 4d. They're never written from expected AI output.
