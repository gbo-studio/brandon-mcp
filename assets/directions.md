# Direction Library

Ten directions distilled from current Sites of the Day. Each is a complete visual grammar (layout system, type behavior, color behavior, image and 3D, motion, signature) that produces a different kind of site. They are starting points for divergence, not templates to fill.

## How to Use

- **Divergence (`brandon` Step 3):** pick three directions from three different rows of the family map below. At least one must be unexpected for the category.
- **`frontier`:** use a direction as a grammar and invent everything inside it, or invent a new family (see the end of this file). Never copy a "Seen in" site; borrow its principle.
- **`flash`:** adopt one preset with its starter kit. Change only its listed variation parameters. Set pieces whose recipe is still pending use the named substitute.
- **Sameness test:** every spec names its nearest preset and states three concrete differences (`frontier`) or the chosen variation parameters (`flash`).
- **References** come from the 20 Sites of the Day from Nov 11 to 30, 2026 with their jury scores; principles are paraphrased from the live sites and their Awwwards pages.

## Family Map

| Family | Directions | Hero moment | Default motion engine |
| --- | --- | --- | --- |
| Type-led | `kinetic-poster`, `editorial-grid` | Monumental or disciplined type | GSAP + SplitText |
| Space-led | `immersive-world`, `spatial-gallery` | The site is a 3D space | Three.js + GSAP |
| Material-led | `glass-light`, `object-study` | A rendered material or object | Three.js + GSAP |
| Media-led | `cinematic-reel` | Full-bleed film | GSAP + video |
| Character-led | `playful-characters`, `lofi-artifact` | A character or a physical metaphor | GSAP + physics or shaders |
| Narrative-led | `story-chapters` | A dataset or story that transforms | GSAP + SVG, canvas or WebGL |

Recipe ids marked *(pending)* are specified in `brandon-motion/references/motion.md` or `brandon-webgl/SKILL.md` but have no copy-ready recipe yet.

---

### 1. `kinetic-poster`: Monumental Type

- **Fits:** studios, agencies, festivals, music, campaigns, personal brands with attitude, service businesses that want to be remembered.
- **Metaphor seeds:** poster wall, protest sign, stadium board, headline press, billboard takeover.
- **Layout system:** poster composition (`layout.md` §2). Type is the grid; one idea per viewport; color fields flip between sections.
- **Type behavior:** condensed or ultra-heavy display at 15 to 40 vw, often uppercase, line height 0.8 to 0.9, negative tracking. Single words fill the width (fit-to-width). One workhorse face for everything small.
- **Color behavior:** one saturated field color plus ink and paper; whole sections switch fields. Gradients only as light or texture inside letterforms.
- **Image and 3D:** cutouts, illustration or video inside letterforms; optional 3D letterforms.
- **Motion grammar:** split-character entrances, words scaling with scroll until they become the next section, velocity-driven marquees, media revealed through type masks. Feel: `brisk` and `sweep`.
- **Signature options:** (1) a word scales on scroll until one letter's counter becomes the window into the next section; (2) the headline breaks into characters that regroup into the next headline; (3) video plays inside giant letterforms and expands to full bleed.
- **Moments:** preloader as a counter set in the display face; 404 as a poster torn mid-word; menu as a full-screen word list with hover media.
- **Seen in:** Two26 Studio (ZzStudio, Nov 24, 7.39): condensed display at 128 px in orange on cream, illustrated characters walking through the hero, a statement paragraph that fills word by word on scroll. La boite à slides (Sparkk, Nov 23, 7.50): condensed display above 200 px on electric violet, a fixed Three.js layer behind the type. Bulletproof (Nov 16, 7.39, Developer Award 7.80): a split headline at 109 px cutting across a 3D food-sculpture film.
- **Slop risk:** type that is big but not monumental (under 10 vw), every section the same loudness, fade-ups instead of type-specific motion.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/archivo/standard.css` solo (`'Archivo Variable'`, wght 100–900, wdth 62–125). Display at wdth 62, wght 850, uppercase; body at wdth 100, wght 400. *Frontier alternatives:* FK Screamer, MD Nichrome, Druk, PP Formula Condensed.
  - **Palette A, Signal Orange:** field `oklch(0.70 0.19 45)` `#FA6E1D`, paper `oklch(0.96 0.015 75)` `#F8F1E7`, ink `oklch(0.20 0.03 40)` `#22110B`. Ink on field 6.34:1, ink on paper 16.24:1. Field on paper is 2.56:1: shapes and fields only, never text.
  - **Palette B, Electric Violet:** field `oklch(0.50 0.25 285)` `#6130E7`, ink `oklch(0.98 0.005 285)` `#F8F8FC` (6.43:1).
  - **Scale:** Hero `clamp(4.5rem, 0.5rem + 17vw, 22rem)` (`74 / 139 / 182 / 253 / 334 px`, LH `0.82`, tracking `-0.04em`), H2 `clamp(2.5rem, 1rem + 6vw, 7.5rem)` (LH `0.9`), Body `1.0625rem` (17 px, LH `1.5`).
  - **Section skeleton:** (1) one-line header, wordmark left, three links right; (2) hero word fit to the full content width, sub-line and CTA in a bottom row (`390: 1–4`, `768: 1–8`, `1024+: 1–6` and `9–12`); (3) pinned statement where one word scales to fill the viewport; (4) proof sections alternating field colors with media inside type masks; (5) velocity marquee band; (6) footer with an oversized email fit to width.
  - **Motion recipes:** `line-rise` (recipe) as signature until `split-chars` (pending); `pin-transform` (recipe, reversed to grow) until `type-scale-scrub` (pending); `mask-media` (pending, substitute `curtain`); `marquee-velocity` (pending, substitute a static band).
  - **3D:** at `sotd`, `shader-canvas` (recipe) as the hero field behind the type (grain, light or ink inside the field color); at `production`, optional.
  - **Variation parameters:** palette A or B, hero word, signature option 1 to 3, uppercase on or off, section 4 count (2 to 4).

### 2. `immersive-world`: The Site Is a Place

- **Fits:** launches, tech and security campaigns, games, entertainment, brand experiences, events with a story world.
- **Metaphor seeds:** journey, mission, expedition, orbit, a city at night, a vessel, a machine room.
- **Layout system:** spatial canvas with a HUD overlay (`layout.md` §5): no document grid, UI anchored to corners, content appears at stations along a path. An accessible DOM version of all content exists in parallel.
- **Type behavior:** small, precise HUD type (mono or technical grotesk, 11 to 14 px, uppercase, tracked) plus one monumental title per station.
- **Color behavior:** the environment owns color (night, nebula, neon, fog); interface ink stays white with one signal color.
- **Image and 3D:** full-screen Three.js scene, particles, fog, emissive materials, optional WebGPU in `frontier`.
- **Motion grammar:** scroll moves the camera along a path; stations reveal content; transitions are camera moves; designed sound strongly recommended.
- **Signature options:** (1) the camera flies through three to five stations, one per chapter; (2) a controllable object (vessel, cursor-light, drone) the visitor steers; (3) a mini-game that demonstrates the product claim.
- **Moments:** preloader as a boot or launch sequence with real asset progress; 404 as "signal lost"; menu as a map of the stations.
- **Seen in:** Cyera AI Guardian (Active Theory, Nov 11, 7.52, Developer Award 7.84 with Animations 8.8): the visitor pilots a vessel through three planets with mini-games, deep purple palette. Night Drive (Nov 21, 7.29, Developer Award 7.69 with Animations 8.8): a full racing game in Three.js and WebGPU with missions, rain and a city, purple-to-blue palette.
- **Slop risk:** content only reachable through the 3D, a long load without real progress, motion sickness without a reduced-motion path, a phone that melts.
- **Flash starter kit:** recommended for `frontier` only. Flash fallback:
  - **Fonts:** `@fontsource-variable/geist-mono` for HUD (`'Geist Mono Variable'`, wght 100–900) plus `@fontsource-variable/unbounded` for station titles (`'Unbounded Variable'`, wght 200–900). *Frontier alternatives:* PP Neue Machina, Monument Extended, ABC Diatype Mono.
  - **Palette, Night Signal:** space `oklch(0.13 0.03 275)` `#050613`, surface `oklch(0.19 0.04 275)` `#0F1225`, ink `oklch(0.95 0.01 275)` `#ECEEF5` (17.39:1), muted `oklch(0.72 0.02 275)` `#A1A4B2` (8.13:1), signal A `oklch(0.85 0.17 165)` `#2FF0B2` (13.66:1), signal B `oklch(0.72 0.20 340)` `#F269CB` (7.35:1).
  - **Scale:** Hero `clamp(2.75rem, 1rem + 7.5vw, 9rem)` (`45 / 74 / 93 / 124 / 144 px`, LH `0.95`, tracking `-0.02em`), HUD `0.75rem` (12 px, uppercase, tracking `0.08em`), Body `0.9375rem` (15 px, LH `1.55`).
  - **Section skeleton:** full-screen canvas; HUD corners (brand top left, menu top right, progress bottom left, sound toggle bottom right); three stations, each with title, two-line claim and one action; final station with contact; the DOM version of every station sits in the HTML for search engines and screen readers.
  - **Motion recipes:** `camera-path` (pending, substitute `shader-canvas` with scroll-driven `uTime`), `text-fill` (recipe) for station claims.
  - **3D:** `camera-path` (pending) or `particles-morph` (pending); until then `shader-canvas` (recipe).
  - **Variation parameters:** signal A or B, number of stations (3 to 5), station titles.

### 3. `glass-light`: Light as Material

- **Fits:** biotech, pharma, medtech, fintech, deep tech, research institutions, premium software, law and consulting firms that want to feel precise.
- **Metaphor seeds:** clarity, precision, tolerance, lens, prism, purity, focus, transparency.
- **Layout system:** calm centered or left-aligned editorial copy over a full-bleed 3D stage (`layout.md` §3); generous space; few elements per screen.
- **Type behavior:** refined serif or soft grotesk display at medium-large sizes (6 to 9 vw), light weights; centered headlines are natural here. A neutral body face.
- **Color behavior:** one brand hue in tinted steps; gradients are the subject, because light is the subject. Built from palette tokens with dithering against banding. Optional warm accent for actions.
- **Image and 3D:** refractive glass objects (spheres, lenses, prisms, liquid), transmission with thickness and dispersion, soft caustic highlights, macro photography where real material exists.
- **Motion grammar:** slow and weighty (`soft-landing`, long durations); scroll transforms the glass (split, merge, rotate), the cursor bends light, text sits behind glass and refracts.
- **Signature options:** (1) the headline sits behind a glass object that scroll rotates, so the words refract and resolve; (2) two glass bodies merge or split along the scroll (equivalence, partnership, fusion); (3) light disperses through a prism into the section's content.
- **Moments:** preloader as a lens coming into focus; 404 as an empty, softly lit glass; menu as frosted panel over the live scene.
- **Seen in:** Polpharma Biologics (widelab, Nov 25, 7.36): glass spheres over a teal gradient, a centered serif headline at 80 px, Three.js with GSAP and Lenis on Webflow; the brief's idea of equivalence within defined tolerances became the design system. Its full-site palette is two teals.
- **Slop risk:** glass as decoration without a concept, gradient mud, low-resolution environment maps, a 3D stage that costs mobile users ten seconds.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/cormorant` for display (`'Cormorant Variable'`, wght 300–700, used at 300–400) plus `@fontsource-variable/figtree` for body and UI (`'Figtree Variable'`, wght 300–900). *Frontier alternatives:* PP Editorial New, Canela, GT Sectra, Concrette.
  - **Palette, Clear Teal:** ground `oklch(0.985 0.006 195)` `#F6FBFB`, mist `oklch(0.93 0.025 195)` `#D6EDED`, ink `oklch(0.33 0.05 195)` `#0C3D3D` (11.49:1 on ground), ink-2 `oklch(0.45 0.05 195)` `#315E5E` (6.95:1), glass gradient `oklch(0.42 0.07 200)` `#04585C` to `oklch(0.80 0.05 190)` `#99C9C5`, action `oklch(0.56 0.17 25)` `#C43F3E` with ground-colored text (4.87:1). Hue swap to the brand hue allowed; keep lightness and chroma.
  - **Scale:** Hero `clamp(2.75rem, 1.3rem + 6.2vw, 8rem)` (`45 / 68 / 84 / 110 / 128 px`, LH `1.0`, tracking `-0.02em`), H2 `clamp(2rem, 1.2rem + 3vw, 4.5rem)` (LH `1.05`), Body `1.0625rem` (17 px, LH `1.6`).
  - **Section skeleton:** (1) translucent header over the stage; (2) centered hero headline and one-line claim over the glass object (`1–4`, `2–7`, `3–10`); (3) pinned scene where scroll transforms the glass while three short claims swap; (4) proof bands with left claim and right evidence; (5) a calm text section on ground; (6) contact over a final still of the object.
  - **Motion recipes:** `line-rise` (recipe) as signature; `text-fill` (recipe) for claims; glass transformation via `glass-refraction` (pending, substitute `single-object` with a physical material).
  - **3D:** `glass-refraction` (pending); until then `single-object` (recipe) or `shader-canvas` (recipe) tuned to the palette.
  - **Variation parameters:** brand hue, glass form (sphere, lens, prism), signature option 1 to 3, centered or left-aligned hero.

### 4. `cinematic-reel`: Film First

- **Fits:** production companies, VFX and animation studios, photographers, directors, fashion, automotive, sports.
- **Metaphor seeds:** reel, cut, title sequence, credits, screening room, contact sheet.
- **Layout system:** full-bleed cinematic stage (`layout.md` §3); index lists as navigation; case pages as sequences.
- **Type behavior:** small, exact grotesk for interface and credits; large type only for case titles and title sequences; condensed widths for credit blocks.
- **Color behavior:** black and white plus at most one hot accent; the footage carries the color.
- **Image and 3D:** video loops, stills, hover-to-play previews, optional WebGL distortion between clips.
- **Motion grammar:** mask and clip transitions, the hovered clip expanding into the next page (shared element), cuts timed like editing, cursor labels ("play", "view").
- **Signature options:** (1) index to case: the hovered clip expands to full screen and becomes the case hero; (2) a title sequence that assembles the studio name from footage; (3) a scroll-scrubbed reel.
- **Moments:** preloader as a reel counter or slate; 404 as a missing frame; menu as a full-screen index with clip previews.
- **Seen in:** Preymaker (DashDigital, Nov 14, 7.26, Developer Award 7.57): black and white, video everywhere, a mask transition, a designed preloader and menu. PSP Production (Lynksen, Nov 18, 7.33, Developer Award 7.56): black with hot magenta, preloader, locations, clients list and a designed 404. Huxley Saga (Studio Freight, Nov 26, 7.35): a home title sequence, cinematic product cards and a footer reveal.
- **Slop risk:** video weight without posters, sound autoplay, unreadable type over footage, a reel that is only a carousel.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/instrument-sans/standard.css` solo (`'Instrument Sans Variable'`, wght 400–700, wdth 75–100); credits at wdth 75. *Frontier alternatives:* Neue Haas Grotesk, Suisse Int'l, NewGrotesk.
  - **Palette, Reel:** black `oklch(0.13 0 0)` `#070707`, white `oklch(0.96 0 0)` `#F2F2F2` (17.99:1), grey `oklch(0.68 0 0)` `#989898` (6.98:1), accent `oklch(0.64 0.25 5)` `#FB1678` (5.26:1 on black; text on the accent is black).
  - **Scale:** Hero `clamp(2.5rem, 0.75rem + 7.6vw, 9.5rem)` (`42 / 70 / 90 / 121 / 152 px`, LH `0.9`, tracking `-0.03em`), UI `0.8125rem` (13 px), Body `1rem` (16 px, LH `1.5`).
  - **Section skeleton:** (1) minimal header; (2) full-bleed reel with one line of type; (3) work index as rows with hover video; (4) studio statement on black; (5) clients and awards list; (6) contact with locations.
  - **Motion recipes:** `curtain` (recipe) as signature; `cursor-label` (recipe); `shared-element` (pending, substitute a `curtain` reveal on the case hero).
  - **3D:** at `sotd`, `image-planes` (recipe) on the hero reel or index, distorting on hover and scroll; at `production`, optional.
  - **Variation parameters:** accent on or off, reel layout (single clip or grid), index style (rows or grid).

### 5. `object-study`: The Product Takes the Stage

- **Fits:** watches, hardware, audio, automotive, furniture and design objects, food and drink with a process story.
- **Metaphor seeds:** movement, assembly, anatomy, workshop, process cycle, night mode.
- **Layout system:** centered product stage with annotations (`layout.md` §3), chaptered process sections.
- **Type behavior:** elegant serif or technical grotesk for display, tabular numerals for specs, small annotation labels.
- **Color behavior:** dark stage with metallic highlights, or the product's own material color as ground.
- **Image and 3D:** a GLTF model (or high-quality renders), exploded views, macro details, studio lighting.
- **Motion grammar:** scroll scrubs the model (rotate, explode, assemble), hotspots open details, day and night toggles, 360 drag.
- **Signature options:** (1) an exploded view on scroll with annotated parts; (2) the object assembles itself as the visitor scrolls the process; (3) a material toggle that relights the whole page.
- **Moments:** preloader as the object's loader (a watch winding, a cup filling); 404 as a missing part; menu with product thumbnails.
- **Seen in:** Prägen Hätlen (cher ami, Nov 27, 7.30): a Swiss watch brand with a watch loader, layered pieces, an exploded view and night mode. Delta Cafés (Bürocratik, Nov 13, 7.33, Developer Award 7.79): coffee heritage told as chapters of the coffee cycle with a zooming header film. Sweet Tape (bikebear, Nov 17, 7.36): an everyday tape as an expressive 3D object.
- **Slop risk:** a model too heavy for phones, no static fallback, specs without hierarchy, rotation without meaning.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/bodoni-moda/standard.css` for display (`'Bodoni Moda Variable'`, wght 400–900, optical size axis) plus `@fontsource-variable/schibsted-grotesk` for specs and body (`'Schibsted Grotesk Variable'`, wght 400–900). *Frontier alternatives:* Canela, Ogg, GT Super, Suisse Int'l Mono for specs.
  - **Palette, Night Mode:** stage `oklch(0.15 0.01 240)` `#080C0F`, surface `oklch(0.21 0.012 240)` `#13191D`, ink `oklch(0.94 0.005 240)` `#E8ECEE` (16.51:1), muted `oklch(0.70 0.01 240)` `#999FA4` (7.34:1), brass `oklch(0.78 0.10 80)` `#D9B06B` (9.70:1).
  - **Scale:** Hero `clamp(3rem, 1rem + 8vw, 10.5rem)` (`48 / 77 / 98 / 131 / 168 px`, LH `0.95`, tracking `-0.02em`), spec numerals `clamp(2rem, 1rem + 2.6vw, 3.5rem)` tabular, Body `1rem` (16 px, LH `1.55`).
  - **Section skeleton:** (1) header with product name; (2) hero with the object centered and the name in display type; (3) pinned exploded view with three annotations; (4) material and craft close-ups; (5) ruled spec table; (6) buy or contact band.
  - **Motion recipes:** `rule-draw` (recipe) for spec rows; `zoom-in` (recipe) for close-ups; `exploded-view` (pending, substitute `single-object` rotation scrubbed by `pin-transform`).
  - **3D:** `gltf-object` (pending); until then `single-object` (recipe).
  - **Variation parameters:** night or material-colored stage, brass accent on or off, signature option 1 to 3.

### 6. `playful-characters`: Someone Lives Here

- **Fits:** consumer brands, communities, events, education, food and drink, creative studios with humor, apps.
- **Metaphor seeds:** mascot, crew, playground, sticker sheet, toy box, festival.
- **Layout system:** broken grid and collage (`layout.md` §4): overlapping stickers, rotated cards, a bento grid when content is truly modular.
- **Type behavior:** expressive or rounded display, big, mixed sizes, centered is fine.
- **Color behavior:** two bold colors at high saturation (lime and forest, orange and cream), plus paper.
- **Image and 3D:** illustrated characters, toy-like 3D renders, hand-drawn marks, photography cut out.
- **Motion grammar:** springy (`spring` is allowed on many small elements here), squash and stretch, hover bubbles, drag physics, characters reacting to cursor and scroll speed.
- **Signature options:** (1) a character that follows the cursor and reacts to sections; (2) a draggable sticker field; (3) objects that tumble into place with physics as the visitor scrolls.
- **Moments:** preloader with the character doing something; 404 with the character lost; menu as stickers popping in.
- **Seen in:** Chande Bootcamp 2026 (Kaixa, Nov 30, 7.57, Creativity 7.94, the highest pillar score of the month): a design community retreat with a poster collection that scrolls, an infinite gallery, bubble hovers, a lime and forest palette, film grain and a custom cursor. Sweet Tape (bikebear, Nov 17, 7.36): lime and forest again, directional and horizontal scroll, a pull-down menu and an interactive footer. Two26 Studio (Nov 24, 7.39): illustrated characters and cats in the hero.
- **Slop risk:** chaos without hierarchy, childish for a brand that is not, every element bouncing at once.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/bricolage-grotesque/standard.css` solo (`'Bricolage Grotesque Variable'`, wght 200–800, wdth 75–100, optical size axis). *Frontier alternatives:* Cooper, Recoleta, Obviously, Gooper.
  - **Palette, Lime Forest:** lime `oklch(0.92 0.21 128)` `#BCFE4E`, forest `oklch(0.36 0.09 150)` `#0D4A22` (8.63:1 on lime), cream `oklch(0.97 0.02 100)` `#F8F6E7`, ink `oklch(0.24 0.05 150)` `#0B2612` (14.86:1 on cream, 13.40:1 on lime).
  - **Scale:** Hero `clamp(3.25rem, 0.9rem + 9.6vw, 12rem)` (`52 / 88 / 113 / 153 / 192 px`, LH `0.9`, tracking `-0.03em`), H2 `clamp(2.25rem, 1rem + 4.2vw, 5.5rem)`, Body `1.0625rem` (17 px, LH `1.55`).
  - **Section skeleton:** (1) header with a sticker-style menu button; (2) hero headline with a character or object; (3) sticker field or bento of offers; (4) horizontal rail of moments or people; (5) a big invitation band in the second color; (6) footer with an interactive element.
  - **Motion recipes:** `cascade` (recipe) for tiles; `magnetic` (recipe) for the main CTA; `sideways-track` (recipe) for the rail; `drag-physics` (pending, substitute `cascade`).
  - **3D:** at `sotd`, `single-object` (recipe) as the toy-like hero object or `shader-canvas` (recipe) as a playful field; at `production`, optional.
  - **Variation parameters:** palette swap (lime and forest, or orange `oklch(0.70 0.19 45)` and cream), character or object, signature option 1 to 3.

### 7. `lofi-artifact`: The Physical Metaphor

- **Fits:** personal portfolios, creative developers, musicians, labels, culture spaces, experimental brands.
- **Metaphor seeds:** VHS tape, print shop, zine, darkroom, old operating system, terminal, arcade, radio.
- **Layout system:** dictated by the object: TV channels, desktop windows, a press bed, a tape deck (`layout.md` §5 or §4).
- **Type behavior:** monospace plus a period display face; pixel fonts at integer multiples of their grid.
- **Color behavior:** two tones: CRT phosphor on black, ink on paper, tape blue with white.
- **Image and 3D:** shader filters (scanlines, grain, chromatic aberration, dithering), physical objects in 3D, scanned textures.
- **Motion grammar:** interactions mimic the object: press, rewind, switch channel, insert tape. Glitch only as a transition, never as a constant.
- **Signature options:** (1) the navigation is the object (a tape slider for projects, a press wheel, channel switching); (2) a lanyard, badge or ticket the visitor can drag; (3) content printed or developed live.
- **Moments:** preloader as tracking lines or a boot screen; 404 as "no signal" or a misprint; menu as the object's own controls.
- **Seen in:** Carter Ogunsola (Nov 19, 7.51, Developer Award 7.70): a portfolio built like a print shop with a two-wheel press for projects, a lanyard badge, a typed letter and a lab, built with Astro, Three.js and Lenis. Arc Marumo (Nov 29, 7.26, Developer Award 7.63 with Animations 8.4): a VHS-themed portfolio with a news-channel gallery, a tape slider, page transitions and a 404.
- **Slop risk:** a gimmick that blocks usability, effects that destroy legibility, nostalgia without content.
- **Flash starter kit:**
  - **Fonts:** `@fontsource/space-mono` (400 and 700) for body and UI plus `@fontsource/silkscreen` (400 and 700) for pixel display accents at 32, 48, 64, 96 or 128 px only. *Frontier alternatives:* ABC Diatype Mono, PP Neue Montreal Mono, ABC Oracle.
  - **Palette A, Press:** paper `oklch(0.94 0.012 85)` `#EFEBE2`, ink `oklch(0.20 0.005 85)` `#171613` (15.21:1), red `oklch(0.54 0.21 27)` `#CD171E` (4.72:1 on paper).
  - **Palette B, Tape:** blue `oklch(0.42 0.24 264)` `#012ECC`, white `oklch(0.98 0 0)` `#F8F8F8` (8.73:1).
  - **Scale:** Hero `clamp(2.25rem, 0.8rem + 6.4vw, 7.5rem)` (`38 / 62 / 78 / 105 / 120 px`, Space Mono 700, LH `0.95`, tracking `-0.04em`), pixel display steps `32 / 48 / 64 / 96 / 128 px` by breakpoint, Body `1rem` (16 px, LH `1.6`).
  - **Section skeleton:** (1) a status bar header; (2) hero as the object (screen, press bed, tape) with the name; (3) project navigation through the object's control; (4) about as a printed or typed document; (5) contact as a form styled like the object.
  - **Motion recipes:** `cursor-label` (recipe); `sideways-track` (recipe) as substitute for a tape slider; `object-nav` (pending).
  - **3D:** at `sotd`, `image-planes` (recipe) on the hero object's media (scanline variant pending); at `production`, optional.
  - **Variation parameters:** palette A or B, metaphor object, signature option 1 to 3.

### 8. `story-chapters`: The Story Unfolds

- **Fits:** research reports, foundations, NGOs, journalism, memorials and archives, annual reports, education, public institutions.
- **Metaphor seeds:** dossier, map, timeline, field notes, testimony, census.
- **Layout system:** chaptered long-form (`layout.md` §7): pinned visual with scrolling text, an index, method and sources.
- **Type behavior:** editorial serif for reading at 18 to 21 px, a grotesk for data and UI, large numerals for real figures.
- **Color behavior:** a neutral ground with one signal color reserved for data highlights; archival tones for memory projects.
- **Image and 3D:** data visualization (SVG, canvas or WebGL), illustrations, archival photographs, audio.
- **Motion grammar:** pinned chapters that change state, one dataset that regroups across chapters, word-by-word fills for key sentences, counters only for real numbers.
- **Signature options:** (1) one set of dots that regroups by category from chapter to chapter; (2) a map or timeline that zooms to each story; (3) an index of people or items that opens into individual stories.
- **Moments:** preloader as the dataset assembling; 404 as a missing record; menu as the table of contents with progress.
- **Seen in:** Where Opportunity Takes Root (Gladeye, Nov 28, 7.26): Gallup research revealed piece by piece in a single yellow, with loading and scroll transitions and data visualization. 197 historias ilustradas (++hellohello, Nov 20, 7.30, Developer Award 7.71): a memory archive of citizens disappeared under Uruguay's dictatorship, with list hovers, filters, search, audio and a dedicated mobile story view.
- **Slop risk:** scroll length without payoff, data without sources, chart decoration, sensational treatment of serious subjects.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/newsreader/standard.css` for headlines and reading (`'Newsreader Variable'`, wght 200–800, optical size axis) plus `@fontsource-variable/public-sans` for data and UI (`'Public Sans Variable'`, wght 100–900, tabular numerals). *Frontier alternatives:* GT Sectra, Tiempos, Untitled Serif with Söhne.
  - **Palette, Signal Yellow:** paper `oklch(0.975 0.004 95)` `#F7F7F4`, ink `oklch(0.21 0.01 95)` `#1A1813` (16.53:1), muted `oklch(0.48 0.01 95)` `#5F5E57` (6.07:1), signal `oklch(0.91 0.19 108)` `#EEE924` as a highlight block with ink text (13.78:1).
  - **Scale:** Hero `clamp(2.5rem, 1.1rem + 5.8vw, 7rem)` (`40 / 62 / 77 / 101 / 112 px`, LH `1.0`, tracking `-0.02em`), data numerals `clamp(3rem, 1rem + 8.5vw, 11rem)` tabular, Body `1.1875rem` (19 px, LH `1.6`, max `62ch`).
  - **Section skeleton:** (1) header with chapter progress; (2) intro with the central question; (3) three to five pinned chapters (visual left or behind, text scrolling); (4) index or archive; (5) method and sources; (6) credits and contact.
  - **Motion recipes:** `text-fill` (recipe) for key sentences; `panel-stack` (recipe) for chapters; `data-morph` (pending, substitute `pin-transform`).
  - **3D:** at `sotd`, `shader-canvas` (recipe) as the opening field of the hero; `particles-morph` (pending) for the dataset in `frontier`; at `production`, none required.
  - **Variation parameters:** signal hue, chapter count, signature option 1 to 3.

### 9. `editorial-grid`: Discipline as Expression

- **Fits:** architecture, publishers, museums, galleries, consultancies, design studios that sell restraint.
- **Metaphor seeds:** monograph, catalogue raisonné, archive drawer, building plan, exhibition.
- **Layout system:** Swiss asymmetric 12-column grid (`grid.md`), hairlines, index registers.
- **Type behavior:** serif and grotesk or a solo grotesk, scale contrast at least 4 to 1, optical alignment, tabular numerals.
- **Color behavior:** tinted monochrome plus one accent at most once per viewport.
- **Image and 3D:** documentary or architectural photography with one grade.
- **Motion grammar:** rule draws, line rises, curtains, and at Site of the Day level one monumental set piece (a zoom into a plate, an infinite project scroll, WebGL image planes) so restraint does not read as timidity.
- **Signature options:** (1) an infinite vertical scroll of projects with WebGL image planes; (2) a plate that zooms from a framed thumbnail to full bleed; (3) an index register whose rows open into cases with a shared-element transition.
- **Moments:** preloader as a rule drawing across with a counter; 404 as an empty catalogue entry; menu as an index register.
- **Seen in:** Santal Architecture (The First The Last, Nov 15, 7.25, Developer Award 7.53 with Animations 8.6): an architecture practice whose villa borrowed the logic of haute horlogerie, with an infinite scroll, a designed loading sequence and a near-black on near-white palette. Artemii Lebedev (Nov 22, 7.27): a monochrome art director portfolio with a WebGL transition from full screen to carousel and a dedicated mobile scroll experience.
- **Slop risk:** timid, template-like, no signature moment; this is the direction most likely to look like everyone else.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/fraunces/full.css` for display (`'Fraunces Variable'`) plus `@fontsource-variable/hanken-grotesk` for body (`'Hanken Grotesk Variable'`). *Frontier alternatives:* Canela with Suisse Int'l, GT Sectra with Neue Haas Grotesk.
  - **Palette, Light Mineral:** from `color.md` (ground `#F5F7F9`, ink `#090E12` at 18.06:1, accent Vermilion `#DB1D1D`).
  - **Scale:** Hero `clamp(2.5rem, 1.35rem + 4.7vw, 5.75rem)` (`40 / 58 / 70 / 89 / 92 px`, LH `0.94`), H2 `clamp(1.75rem, 1rem + 1.8vw, 3rem)` (LH `1.05`), Body `1.0625rem` (17 px, LH `1.6`, max `58ch`).
  - **Section skeleton:** (1) header with brand left, three links and one CTA right; (2) hero H1 `1–8` with metadata `10–12` and a full-width 16:9 plate; (3) thesis with a 3-row chronology; (4) selected plates in an asymmetric 5/7 alternation; (5) closing CTA band and colophon.
  - **Motion recipes:** `rule-draw` or `line-rise` (recipe) as signature; `curtain` (recipe); `zoom-in` (recipe) as the set piece.
  - **3D:** at `sotd`, `image-planes` (recipe) on the hero plate or the project scroll; at `production`, optional.
  - **Variation parameters:** accent hue, Light Mineral or Deep Obsidian ramp, signature option 1 to 3.

### 10. `spatial-gallery`: The Work as a World

- **Fits:** portfolios with many projects, agencies, photographers, illustrators, archives, lookbooks, presentation and content studios.
- **Metaphor seeds:** globe of work, constellation, contact sheet, infinite wall, cabinet of curiosities.
- **Layout system:** spatial (`layout.md` §5): images arranged on a sphere, cylinder or infinite plane; minimal DOM interface; an accessible list view is always one click away.
- **Type behavior:** small interface type; project titles appear on hover; big type only in the detail view.
- **Color behavior:** dark or light neutral void so the images carry all color.
- **Image and 3D:** many images at one or two ratios as textures; consistent grade or deliberately varied.
- **Motion grammar:** drag with inertia, scroll rotates the arrangement, selecting dives the camera into the image, which becomes the detail page (shared element).
- **Signature options:** (1) a globe of images: scroll or drag rotates it, a click flies the camera into one image; (2) an infinite draggable wall that reorganizes by filter; (3) a cylinder of work that unrolls into a list.
- **Moments:** preloader as images flying into formation; 404 as an empty slot in the arrangement; menu with the list view and filters.
- **Seen in:** La boite à slides (Sparkk, Nov 23, 7.50): dozens of slide thumbnails wrapped around a sphere in Three.js as the work section of a long Nuxt site. Chande Bootcamp (Kaixa, Nov 30, 7.57): an infinite gallery scroll and a scrolling poster collection. Artemii Lebedev (Nov 22, 7.27): a WebGL gallery that shifts from full screen to carousel.
- **Slop risk:** every image the same size so nothing leads, textures too heavy, no list fallback for keyboard and screen-reader users.
- **Flash starter kit:**
  - **Fonts:** `@fontsource-variable/inter/standard.css` solo (`'Inter Variable'`, wght 100–900, optical size axis), deliberately neutral so the images lead. *Frontier alternatives:* PP Neue Montreal, ABC Favorit.
  - **Palette A, Void:** void `oklch(0.14 0.004 265)` `#08090B`, ink `oklch(0.95 0.003 265)` `#EDEEF0` (17.16:1), muted `oklch(0.66 0.006 265)` `#909296` (6.39:1).
  - **Palette B, Gallery White:** white `oklch(0.97 0.002 265)` `#F4F5F6`, ink `oklch(0.17 0.004 265)` `#0F0F11` (17.54:1).
  - **Scale:** Hero `clamp(2.25rem, 0.9rem + 5.6vw, 7rem)` (`36 / 57 / 72 / 95 / 112 px`, LH `0.95`, tracking `-0.03em`), UI `0.8125rem` (13 px), Body `0.9375rem` (15 px, LH `1.55`).
  - **Section skeleton:** (1) minimal header with list and gallery toggle; (2) the arrangement fills the viewport with a one-line intro; (3) detail view per project; (4) list view with filters (also the no-JS and reduced-motion fallback); (5) about and contact as an overlay.
  - **Motion recipes:** `cursor-label` (recipe); `image-sphere` (pending, substitute `sideways-track` with `image-planes`).
  - **3D:** `image-sphere` (pending); until then `image-planes` (recipe).
  - **Variation parameters:** palette A or B, arrangement (sphere, wall, cylinder), image ratio.

---

## Inventing a New Family (`frontier`)

When none of the ten fits, invent a family and document it in the same fields. Productive starting points:
- **Fashion editorial:** dreamy or hard editorial photography, oversized serif, cinematic crops, slow image transitions.
- **Brutalist web:** raw structure, system or mono type, visible grid lines, high contrast, honest HTML.
- **Organic and biomorphic:** soft shapes, fluid shaders, natural palettes, for wellness, food and sustainability.
- **Generative and code art:** the brand as an algorithm; every visit renders a different composition.
- **3D typography:** letterforms as objects in space.
- **Sound-led:** the site as an instrument; interactions compose.

A new family needs a central metaphor, a layout system, type and color behavior, image and 3D, a motion grammar, two signature options and at least one real reference whose principle you borrow.
