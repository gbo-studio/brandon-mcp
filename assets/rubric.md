# Scoring Rubric

Anchors describe observable qualities, never a style. A poster site, a 3D world and a Swiss monograph can all reach the top band. The scale is an art director's scale over the whole web, not a scale over Awwwards entries: most of the web, including most neat AI-generated sites, sits well below the award bar.

## Scorecards

| Scorecard | Formula |
| --- | --- |
| Jury (Site of the Day) | `0.40 Design + 0.30 Usability + 0.20 Creativity + 0.10 Content` |
| Developer Award | `0.20 Semantics/SEO + 0.15 Animations + 0.10 Accessibility + 0.20 WPO + 0.20 Responsive + 0.15 Markup/Meta` |

## The Scale (1.0 to 10.0, no artificial cap)

| Band | Meaning | Typical evidence |
| --- | --- | --- |
| **1.0 to 2.9: Broken or raw AI slop** | Visible errors, collisions, unreadable text, placeholder copy, decorative noise | Overlapping badges, failed contrast, emoji UI, plastic stock, 6+ font sizes per band |
| **3.0 to 4.9: Clean generic AI / SaaS template** | Tidy and error-free, but interchangeable; nothing could only belong to this brand | Centered hero with eyebrow, gradient or pill CTA pair, 3-column feature/bento cards, metric bar ("10k+ teams"), boxed fake UI frame or browser chrome, logo strip, stacked identical cards, the Tailwind/shadcn look. **Neat AI-generated templates land at 3.5 to 4.5 and never at 6.0 or above.** |
| **5.0 to 6.4: Competent commercial site** | Real brand assets and decent craft by a human team, functional, still forgettable | Real photography and product, consistent system, but familiar layouts and no set piece |
| **6.5 to 7.4: Honorable Mention / authored brand craft** | Unmistakable voice, a real visual concept, zero template feel | Type with character, every screen composed, one memorable signature |
| **7.5 to 8.4: Site of the Day caliber** | Bold original art direction, memorable set pieces, publication-grade typography and restraint | System and metaphor are one; the whole site performs the concept |
| **8.5 to 9.5: Triple-A / mint grade** | The north star: product-launch cinema at the level of Apple's MacBook Pro pages | Monumental type and hardware scale, calm density (roughly 90 words or fewer per viewport), an uninterrupted canvas arc, material and product as the hero, zero fake chrome or card stacks, flawless detail at every width |
| **9.6 to 10.0: Historic** | Category-defining benchmark perfection | Reserve for work the industry copies for years |

PASS needs 6.5. Scores at or above 8.5 are real and expected for Triple-A work: do not squeeze world-class craft down into the 7s.

## Anti-Self-Preference Bias (read before scoring)

Vision models systematically over-score pages that look like what models themselves generate, and under-score radical restraint. This is the single largest known error of this critic. Correct for it explicitly:

- **Clean is not good.** Valid contrast, even spacing, aligned cards and no visible bugs are hygiene, not craft. Hygiene alone earns at most 4.9.
- **Familiar is not authored.** If the page could be re-skinned for another company by swapping the logo, name and accent color, it is a template: 3.0 to 4.9, whatever its polish.
- **The model-native look is the template look:** centered or 50/50 hero with an uppercase eyebrow, gradient or pill CTA pair, feature or bento card grids, a metrics bar, a boxed product UI mock or fake browser frame, testimonial cards, logo strip, dark section of stacked identical cards. Each of these without a brand-specific reason pulls Design and Creativity toward 3.5 to 4.5.
- **Restraint is not emptiness.** Few words, huge type, one product image per viewport and long calm scroll runways are the hardest craft to execute. Do not read low density as "thin" or "under-designed" when the type, image crops and choreography are exact: that is the Triple-A band.
- **Audit telemetry is objective context:** `choreography.wordsPerViewport` (median words in each 1440x900 viewport, nav and footer excluded), `themeFlipsPer10kPx`, `stickyStages` and `displayToBodyRatio`. Calm density with monumental display type and pinned stages supports the top bands; 110+ words per viewport in card grids supports the template band.
- Before returning, ask: "Would a senior art director at Apple, Pentagram or a top studio call this generic?" If yes, the overall score is below 5.0.

## Fake-Craft & Pastiche Cap (Goodhart guard)

Once templates are punished, the next failure mode is a page that *imitates* Triple-A signals: a dark void, a huge centered product name, pinned stages and spec callouts, rendered with procedural Canvas, SVG or CSS "hardware". It ticks every authored marker without being a launch. Judge it as a very good template:

- **`production_imagery` is strict.** True only for genuine photography or film, studio-lit product photography, or bespoke renders indistinguishable from photography (real material response such as anodized or brushed metal, glass, fabric micro-detail). False for procedural Canvas/SVG/CSS/WebGL approximations, matte-plastic or low-poly CG, smooth vector-like grey surfaces, gradient light cones or streaks, stock, UI screenshots and abstract gradients. When unsure, false.
- **`synthetic_or_flat_cg`:** the hero or product imagery is a flat or procedural approximation presented as if it were a real product shot.
- **`derivative_pastiche`:** the page borrows a famous brand's launch grammar (Apple dark-void hero, big centered product name, pinned callouts, "Pro" cadence) without an ownable identity or material craft of its own. The original brand on its own site is never pastiche.
- **Cap:** Triple-A requires `production_imagery`. Either fake-craft flag, or a product hero that is not production imagery, caps the page in the `strong_authored` band (5.8 to 6.4, below PASS) however polished it is. Without production imagery and without fake-craft flags, the ceiling is SOTD (8.4). The audit verdict lists the reasons in `craft_cap`.
- **Nav occlusion:** headings cropped under an opaque fixed header (at the end-of-page scroll position, or held still in a pinned stage) fail the collision gate as `occluded`.

## Jury Anchors

### Design (40 %)
- **1.0 to 2.9:** visible errors, collisions, contradictory type and imagery.
- **3.0 to 4.9:** tidy template system: safe sans, card grids, eyebrows, boxed UI frames, generic gradients.
- **5.0 to 6.4:** competent commercial system with real assets, but familiar.
- **6.5 to 7.4:** authored: the visual system could only belong to this brand; type with character; every screen composed on purpose.
- **7.5 to 8.4:** system and metaphor are one; a memorable first screen; detail craft (optical alignment, rhythm, crops).
- **8.5 to 9.5:** publication grade at every width; monumental scale handled with calm; material, product and typography inseparable.

### Usability (30 %)
- **Below 5.0:** broken navigation, unreadable text, collisions, layout breaks, blocking load, traps.
- **5.0 to 6.4:** works with friction (long preloader, unclear interactions, fighting scroll).
- **6.5 to 7.4:** predictable and smooth; mobile designed.
- **7.5 to 8.4:** effortless at every width; accessible; transitions flawless.
- **8.5+:** effortless while carrying heavy choreography, video and interaction at launch scale.

### Creativity (20 %)
- **Below 5.0:** interchangeable; motion bolted on; any template pattern listed above.
- **5.0 to 6.4:** one idea, executed safely.
- **6.5 to 7.4:** a concept visible in type and layout; a signature visitors notice.
- **7.5 to 8.4:** a central metaphor performed by the whole site; set pieces visitors remember.
- **8.5+:** a distinct grammar staged like cinema: scale, sequence and reveal that nobody would mistake for a template.

### Content (10 %)
- **Below 5.0:** generic copy, filler buzzwords, invented metrics, placeholder proof.
- **5.0 to 6.4:** clear, correct, specific enough.
- **6.5 to 7.4:** a voice that matches the concept; real proof; designed microcopy.
- **7.5+:** copy and typography amplify each other; few words, each one earning its size.

## Decision Trace

The critic judges the decision, not taste (`brandon/SKILL.md`, Philosophy). Trace lines come from Section 2 of the spec, or are inferred from the evidence when there is no spec. Mark each one `holds`, `partial` or `broken` against the screenshots and filmstrips.

- **Design 7.5 or higher** requires the layout, type, color and imagery traces to hold. This is what the 7.5 anchor means by "system and metaphor are one".
- **Creativity 7.5 or higher** requires the signature and motion traces to hold across navigation, transitions and the 404, the metaphor performed by the whole site.
- **Content 7.0 or higher** requires the copy-voice trace to hold.
- An element that traces back to nothing is a default or a mistake: a defect against its pillar, never a gate.
- A first screen whose five-second effect contradicts the intended effect is a Design and Content defect.

## Developer Award Anchors

Facts come from `audit.mjs` (`dev.*` in the JSON report); the critic scores with these anchors.

| Criterion | 6.5 | 7.0 | 7.5 | 8.0+ |
| --- | --- | --- | --- | --- |
| **Semantics/SEO** (20 %) [mean 7.34] | Content only after JavaScript, no `h1` or landmarks, thin metadata | Server-rendered content, one `h1`, landmarks, home metadata | Per-page title, description and canonical; sitemap and robots; valid JSON-LD; real 404 status | Complete structured data, `hreflang` where relevant, DOM equivalents for every canvas scene |
| **Animations** (15 %) [mean 8.09, top 8.8] | Inconsistent or janky, uniform fades | One signature, basic transitions | Consistent signature, transition family and set pieces, smooth on laptops | Engineered set pieces, preloader handoff, interruptible, 60 fps; 8.5+ for game-level motion systems |
| **Accessibility** (10 %) [mean 7.13] | Contrast failures, no focus styles, keyboard gaps | Mostly operable, some contrast or focus issues | WCAG AA on rendered pages, skip link, designed reduced motion | Full keyboard and screen-reader operability including custom controls and canvas alternatives |
| **WPO** (20 %) [mean 7.53] | LCP above 4 s or heavy jank | LCP 2.5 to 4 s, heavy assets not lazy | LCP within 2.5 s, CLS within 0.1, heavy assets lazy | Every budget in `brandon-build/references/quality-floor.md` met |
| **Responsive** (20 %) [mean 7.69] | Breaks at 768 or 1024; set pieces switched off on mobile | Works at every width, mobile simplified | Designed at all five widths with touch versions | Mobile-specific interactions that rival desktop |
| **Markup/Meta** (15 %) [mean 7.29] | Console errors, missing share metadata | Valid with gaps | Zero console errors; complete share metadata, icons, manifest | All of that on every page; minimal, clean markup |

## Launch Gates (Acceptance)

A failing gate means the site does not ship, whatever its score. `audit.mjs` exits with code 1 in the `build` profile when any gate fails.

**Page scope (every audit):**
1. Real horizontal scroll at any check width.
2. Uncaught JavaScript exceptions.
3. Text contrast below WCAG AA on text not placed over media (text over media is listed for visual review).
4. Images that failed to load, or images without an `alt` attribute.
5. A declared webfont that failed to load.
6. Words joined in the accessible name screen readers receive (for example a heading read as "CraftStudio").
7. Content hidden under reduced motion or without JavaScript on pages using the skill's reveal gate, or most text hidden under reduced motion on any page.
8. Unfinished content: lorem ipsum, `TODO` text, `href="#"` links.
9. Text collisions: visible text overlapping other text, clipped or overflowing its card, crossed by a border or rule, or held cropped under an opaque fixed header (swept at every scroll position).

**Site scope (`--site`):**

10. The 404 route does not return status 404.
11. No reachable privacy page; no reachable imprint when the site is German-language or `--legal=de`.
12. Missing `robots.txt` or `sitemap.xml`.
13. Share image (`og:image`) missing or not resolvable on the start page.
14. Requests to known tracking, embed or font CDNs before any interaction (`--region=eu`, the default).
15. Internal pages failing gates 1 to 9 (up to `--max-pages`).

**Prototype cap:** unresolved `PENDING ASSET` plates cap the jury estimate at 6.99.

## Caps & Honesty Rules

- **No evidence, no visual score.** Without screenshots and filmstrips, Design and Creativity are `UNVERIFIED`, and the jury estimate is capped at 6.9. Screenshots the reviewing model cannot view count as no evidence: then no jury estimate is given at all.
- **Flash builds:** the jury estimate stays in the Honorable Mention band (at most 7.0) unless a frontier model reviewed the evidence. A tier the building model declared for itself counts as `flash`.
- **Template-likeness:** when the audit fingerprint matches a direction preset (similarity 0.75 or higher) on a `frontier` build without the spec's three differences visible, Creativity is capped at 4.9.
- **Self-audit:** a model scoring its own build in the same session marks subjective scores provisional.
- **Ranges:** report every total as a range (about ±0.3) and name the weakest pillar and criterion.

## Verdicts

| Verdict | Condition |
| --- | --- |
| **Triple-A** | Zero failing gates, jury estimate ≥ 8.5 |
| **SOTD-ready** | Zero failing gates, jury estimate ≥ 7.5, no pillar below 6.9, Developer Award ≥ 7.3 |
| **Honorable Mention-ready** | Zero failing gates, jury estimate ≥ 6.5 |
| **Not award-ready** | Any failing gate, or jury estimate below 6.5 |

## Polish Priority

1. Fix failing gates.
2. Highest weighted gain first: Design (40 % of the jury), then WPO, Responsive and Semantics (20 % each of the Developer Award).
3. Cheap wins: Semantics, Markup and Accessibility fixes cost little and lift the Developer Award reliably.
4. Never trade a gate for a score: a monumental set piece that breaks mobile scrolling loses more than it wins.
