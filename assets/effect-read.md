# Effect Read: Does the Screen Work on People?

Status: **experimental.** Source: 56 blind judgments by gbo-studio (art director) on advertising and brand designs, December 7, 2026. The quotes are his, in German, with the score he gave on a scale of 1 to 10. The judgments were made on posters and ads and are applied here to website screens. They have not been run against the calibration winners yet: a check that fires on a current Site of the Day is a bug in the check.

These checks put the Effect step of the audit protocol into concrete questions. They ask whether a screen works on people, never whether a style is likable. A failed check is a defect candidate for the ranked list, with the pillar named below. It is never a gate and never a cap, and the 1 to 10 scores in the quotes are not jury scores.

Run the checks on the first screen at 1440 and 390 px and on every set piece in the filmstrips. Answer each from the evidence, with the screen it was seen on.

Two limits of stills, found in the first run on three builds:

- **A still cannot show a set piece.** A playable field or a pinned sequence caught mid-transition looks empty in one frame. Report a hole or lost space (checks 1 and 2) only when it shows in at least two consecutive filmstrip frames, and mark set pieces as "not judged from stills" instead of failing them. A pause the concept names, such as a transition between chapters, is used space: say which one it is.
- **A scaled-down sheet lies about size.** On a contact sheet every body text looks too small. Judge type (check 6) at full resolution at the width it was captured, and measure the computed font size when in doubt.

## Checks

1. **Finished.** Does the screen look finished, or is there a hole where an image belongs, an empty middle, a block that reads as a wireframe? Pillar: Design.
   „Sieht unfertig aus." (seven designs, scores 2 to 5). „Da fehlt was in der Mitte." (6). „Da fehlt ein Bild oder eine Illu rechts bzw. unten." (5)

2. **Space is used, not lost.** Is every large area doing work? Emptiness that frames something is used. Emptiness where something is missing is lost. The fix he names is scale: larger, and cropped by the edge. Pillar: Design.
   „Die große Weißfläche ist verloren. Da müsste das Lyft-Logo groß und angeschnitten rein." (6). „Alles sitzt und nutzt die Fläche super aus." (8). „Fläche umsonst gebucht." (3)

3. **Sender.** Does a stranger know who is speaking? On a website this means: is it clear within five seconds whose site this is. Pillar: Content.
   „Logo und damit Absender viel zu klein." (3). „Logo groß genug." (9). „Logo unten links dezent, aber sichtbar." (8)

4. **One place to look.** Does the eye know where to go first, or does everything compete? Pillars: Design, Usability.
   „Da schau ich hin." (8). „Als Billboard passiert zu viel und das Auge kann sich nicht entscheiden, wo hinschauen." (6). „Viel zu voll. Alles schreit mich an." (2)

5. **The message says more than the category.** Does the headline say something only this sender could say, and is the offer believable? Pillar: Content.
   „Slogan sagt nur, dass es um eine Bank geht." (3). „Starke Botschaft und klug mit dem Text umgegangen." (8). „So würde doch niemand 5k ausgeben. Auch der Streichpreis von 10k ist Utopie." (2)

6. **Type is large enough where it sits.** Is the main line large enough for its job, and is text over imagery readable? Pillars: Design, Usability.
   „Schön große Headline." (8). „Die richtigen Infos groß genug." (6). „Subheadline viel zu klein." (3). „Copytext auf Bild ist schlecht lesbar." (8, the one flaw named)

7. **The screen fits its job.** Judge each screen for the job it has on the page (hero, chapter, product stage, footer), not as a picture. A screen can be right for one job and too little for another. Pillar: Design.
   „Als Hero gut, sonst zu wenig." (6). „Als Infokachel in App funktioniert das gut, als Anzeige nicht." (6). „Als Anzeige zu wenig, als Markenbild fantastische Fotografie." (7)

8. **Imagery is chosen.** Motif, angle and crop are decisions. Do the forms around the image pick up the image? Pillar: Design.
   „Mega Bildmotiv. Winkel fantastisch." (9). „Bild ist gut angeschnitten." (6). „Formen, die die Kanten des Autos mit aufnehmen." (8). „Bilder sind schrecklich." (2)

9. **The brand's own material builds the world.** Do the mark, its shapes and the name make the system, or are they stamped on at the end? Pillars: Design, Creativity.
   „Bildmarke wird zur Welt. Sehr gut." (8). „Super Einsatz von Bildmarke unten nochmal." (8). „Einsatz von Marke in den Slogan mit dem Markenlogo." (6)

10. **Simple with effect, not simple by default.** Simple is not the defect. Simple without effect is. Pillar: Creativity.
    „Easy, aber wirkungsvoll." (7). „In your face, aber positiv." (7). „Zu einfach." (4). „Zu generisch." (5). „Okay, mehr nicht." (5). „Plakativ, aber nicht sehr innovativ." (6)

11. **Detail spacing.** Do neighbouring elements have the distance they need, above all the mark and the headline? Pillar: Design.
    „Logo müsste etwas mehr Abstand zur Headline haben." (7)

## Single Observations

One judgment each. Treat as a prompt to look, not as a pattern.

- **Unintended reading.** Does a color or form combination read as something else, such as a flag? „Sieht aus wie Österreich." (5)
- **Audience.** Does the imagery carry for the whole audience in the spec? „Foto mit Flash trägt, aber nur als Bank, die an maximal 30-Jährige verkauft. Älter trägt nicht." (7)

## What Raised His Score

Observations, not requirements. A direction that asks for the opposite is not a defect.

- **Depth through layers.** „Tiefe durch mehrere Ebenen." (8). „Hintergrund nicht platt, sondern durch ein Element aufgelockert. Mehrere Ebenen sind super." (9)
- **Everything tuned to everything.** „Alle Elemente sowie Bild und Hintergrund sind perfekt aufeinander abgestimmt. Hier stimmt alles." (10)
- **Character.** „Witziges Roboter-3D-Ding." (8)
- **A pattern on the watch list did not cost points when the rest held.** „Der Einsatz von Kursiv und zweiter Typo in der Headline ist overused wegen KI, aber alles sitzt." (8)

## Anti-Slop 2026 Calibration

Do **not** reward "clean 2026 AI slop" with Honorable Mention or SOTD scores (`>= 6.5`). Technically passing pages that rely on 2026 LLM house clichés belong in `4.5–6.2` unless real brand craft, real imagery, and structural restraint overcome them:

- **Type-scale discipline:** More than 5 distinct font sizes on the first screen (`fingerprint.antiSlop2026.heroFontSizeCount > 5`) is a real Design defect. Disciplined design systems stay within 3–4 roles (headline, body, footnote, optional highlight); 6–8+ sizes above the fold is type-scale bloat.
- **Hero headline discipline:** A desktop hero `<h1>` wrapping to 4+ lines (`h1LinesDesktop >= 4`) is a layout defect. Target 1–2 lines (absolute max 3).
- **No fake SVG UI mockups:** Large inline `<svg>` fake dashboards, ledgers, calendars, or product screenshots (`fakeSvgMockups.count > 0`) scream AI. Penalize Design and Creativity (`art_direction_imagery` and `distinctiveness_sameness`) sharply unless real photography, real product UI, or deliberate typographic brand craft is used.
- **Claude 2026 default cliché:** Warm beige/cream (`#F7F5F0` / `#F5F2EB`) + terracotta/vermilion accent + mixed regular-and-italic serif headline (`h1MixedItalicSerif`) + decorative `1px` border-box grids + decorative eyebrows or location-year stamps (`heroEyebrowDetected`, e.g. `COPENHAGEN · EST. 2018`) reads as generic 2026 AI slop, not original art direction.
- **Hero layout & trust discipline:** Do not autopilot into a 50/50 split hero (`heroSplit5050`) when a bold centered hero (headline above, real visual below) or confident brand system works better. Never place monospace compliance micro-copy (`SOC 2 · GDPR`) directly under hero CTA buttons (`heroMonoTrustUnderCta`) — trust belongs in a dedicated logo band below the hero, avoiding cliché 3-item hero rows (prefer 2, 4, or 5+ logos).
- **Reference standard for non-3D high craft:** True WOW comes from a coherent brand system and a strong visual idea (like `stripe.com`, `personio.com`, `kuemmerlein.de`), not heavy WebGL gimmicks or safe template polish.
- **Below-the-fold type & color restraint:** Enforce type-scale and accent discipline across the entire scroll, not just the hero. More than 5 distinct font sizes in any 900px viewport band (`overloadedBands`), repeated near-duplicate micro-steps (`microTypeSteps`, e.g. 13/14/15px or 18/19px), or accent color sprayed across 5+ UI roles in one band (`accentOverloadBands`) are mid-page AI-slop defects.
- **Repeated AI section clichés:** Penalize pages that stamp repeated split section headers (`repeatedSplitHeaders`: left H2 + top-right filler intro `<p>` across 2+ chapters), identical 3-4 icon-card grids, pulsing green status dots, left-border callout cards, decorative UI emojis (`decorativeEmojisInUi`), or arrow icons on every button.
- **One primary CTA accent sitewide:** Filled primary CTAs should commit to one chromatic accent color across the page (`ctaPrimaryColors.count <= 2`); rainbow or competing button fills destroy hierarchy.
- **Imagery authenticity & optical logo balance:** Penalize glossy, plastic "too-perfect" AI stock photography alongside fake SVG mockups, and check that logo strips match visual optical area (not equal box height).
- **Brand story over vanity fact dumps:** Prefer concrete product evidence and a clear narrative over unattributed round hero stats (`unattributedHeroStats`, e.g. `99.9%`, `10x`, `10,000+` with no cited source).

## Reporting

List failed checks in the report under the five-second effect: screen, observation in one line, fix, pillar. They compete with all other defects for the eight ranked places.
