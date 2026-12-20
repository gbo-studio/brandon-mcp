import http from 'node:http';

const SVG_DATA_URI =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500">' +
      '<rect width="800" height="500" fill="#181816"/>' +
      '<rect x="48" y="48" width="704" height="404" fill="none" stroke="#D95D39" stroke-width="4"/>' +
      '<circle cx="400" cy="250" r="96" fill="#F7F5F0"/>' +
    '</svg>'
  );

const PASS_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kestrel Acoustics — Precision Studio Monitors</title>
  <meta name="description" content="Hand-assembled acoustic reference monitors crafted in Zurich." />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      font-size: 16px;
      line-height: 1.6;
      color: #111111;
      background: #F7F5F0;
    }
    .skip {
      position: absolute;
      left: -9999px;
      top: 0;
    }
    .skip:focus {
      left: 16px;
      top: 16px;
      background: #111111;
      color: #F7F5F0;
      padding: 8px 12px;
    }
    header, main, footer {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 20px;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #D8D3C8;
    }
    nav {
      display: flex;
      gap: 20px;
      flex-wrap: wrap;
    }
    a {
      color: #111111;
      text-decoration: underline;
      text-underline-offset: 4px;
    }
    .hero {
      padding: 72px 0 56px;
    }
    h1 {
      font-size: clamp(40px, 6vw, 76px);
      line-height: 1.04;
      letter-spacing: -0.02em;
      margin: 0 0 24px;
      max-width: 14ch;
    }
    .lead {
      font-size: 20px;
      max-width: 52ch;
      color: #2B2B28;
      margin: 0 0 32px;
    }
    .cta {
      display: inline-block;
      background: #111111;
      color: #F7F5F0;
      padding: 14px 24px;
      text-decoration: none;
      font-weight: 600;
    }
    .media {
      margin: 48px 0;
    }
    .media img {
      display: block;
      width: 100%;
      height: auto;
      max-width: 100%;
    }
    .specs {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 24px;
      padding: 48px 0;
      border-top: 1px solid #D8D3C8;
    }
    .spec-card {
      padding: 20px;
      border: 1px solid #D8D3C8;
      background: #FFFFFF;
    }
    h2 {
      font-size: 28px;
      margin: 0 0 12px;
    }
    footer {
      border-top: 1px solid #D8D3C8;
      color: #3D3D38;
      font-size: 14px;
    }
  </style>
</head>
<body>
  <a class="skip" href="#main-content">Skip to main content</a>
  <header>
    <strong>Kestrel Acoustics</strong>
    <nav aria-label="Primary">
      <a href="/specs">Specifications</a>
      <a href="/studio">Listening Room</a>
      <a href="/contact">Contact</a>
    </nav>
  </header>
  <main id="main-content">
    <section class="hero">
      <h1>Reference sound carved from solid birch.</h1>
      <p class="lead">Near-field studio monitors calibrated in small batches with matched ribbon tweeters and zero digital coloration.</p>
      <a class="cta" href="/contact">Book an audition</a>
    </section>
    <section class="media">
      <img src="${SVG_DATA_URI}" width="800" height="500" alt="Kestrel Model 04 acoustic enclosure diagram" />
    </section>
    <section class="specs">
      <article class="spec-card">
        <h2>34 Hz Response</h2>
        <p>Ported birch cabinet tuned for tight transient accuracy without subwoofers.</p>
      </article>
      <article class="spec-card">
        <h2>Matched Pair</h2>
        <p>Every pair is measured inside an anechoic chamber within 0.4 dB tolerance.</p>
      </article>
      <article class="spec-card">
        <h2>Serviceable</h2>
        <p>Modular analog crossover boards designed to be repaired for decades.</p>
      </article>
    </section>
  </main>
  <footer>
    <p>Kestrel Acoustics Workshop, Zurich. Built for mastering engineers.</p>
  </footer>
</body>
</html>`;

const BROKEN_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Broken Fixture Page</title>
  <style>
    body {
      margin: 0;
      font-family: Arial, sans-serif;
      background: #FFFFFF;
      color: #CCCCCC;
    }
    .overflow-box {
      width: 2400px;
      padding: 40px;
      background: #FFFFFF;
      color: #DCDCDC;
      font-size: 16px;
    }
    h1 {
      font-size: 20px;
      color: #D8D8D8;
    }
    a {
      color: #D5D5D5;
    }
  </style>
</head>
<body>
  <main>
    <div class="overflow-box">
      <h1>Lorem ipsum dolor sit amet</h1>
      <p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. TODO replace this copy before shipping.</p>
      <a href="#">Dead placeholder link</a>
    </div>
  </main>
</body>
</html>`;

const BRAND_VIOLATOR_HTML = PASS_HTML.replace(
  '.spec-card {',
  '.spec-card { box-shadow: 0 28px 56px rgba(0, 0, 0, 0.45);'
).replace(
  'background: #111111;\n      color: #F7F5F0;',
  'background: #00FFFF;\n      color: #111111;'
);

const CLIPPED_OVERFLOW_HTML = PASS_HTML.replace(
  'body {',
  'html, body { overflow-x: clip; }\n    body {'
).replace(
  '.spec-card {',
  '.spec-card { width: 540px; min-width: 540px;'
);

const CLIPPED_SAFE_HTML = PASS_HTML.replace(
  'body {',
  `html, body { overflow-x: clip; }
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .fixed-drawer {
      position: fixed;
      top: 0;
      right: 0;
      width: 320px;
      height: 100vh;
      transform: translateX(100%);
      background: #111111;
      color: #F7F5F0;
    }
    .carousel {
      display: flex;
      gap: 16px;
      overflow-x: auto;
      max-width: 100%;
      padding: 12px 0;
    }
    .carousel-item {
      flex: 0 0 260px;
      padding: 16px;
      border: 1px solid #D8D3C8;
      background: #FFFFFF;
    }
    body {`
).replace(
  '</main>',
  `  <section aria-label="Scrollable highlights">
      <div class="carousel">
        <article class="carousel-item"><h3>Studio A</h3><p>Scrollable horizontal card one.</p></article>
        <article class="carousel-item"><h3>Studio B</h3><p>Scrollable horizontal card two.</p></article>
        <article class="carousel-item"><h3>Studio C</h3><p>Scrollable horizontal card three.</p></article>
      </div>
    </section>
    <p class="sr-only">Screen reader only context text that must not trigger clipped overflow.</p>
    <aside class="fixed-drawer"><p>Off-canvas fixed mobile menu</p></aside>
  </main>`
);

const SLOP_2026_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Veridian Ledger — Automated Treasury Ops</title>
  <meta name="description" content="Treasury operations software for modern finance teams." />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      font-size: 16px;
      line-height: 1.5;
      color: #1A1916;
      background: #F7F5F0;
    }
    header, main {
      max-width: 1240px;
      margin: 0 auto;
      padding: 20px 32px;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #D8D3C8;
    }
    .brand { font-size: 18px; font-weight: 700; }
    nav { display: flex; gap: 20px; }
    nav a { font-size: 13px; color: #1A1916; text-decoration: none; }
    .hero-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 48px;
      align-items: start;
      padding: 48px 0 64px;
    }
    .eyebrow {
      display: inline-block;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #7A321B;
      margin-bottom: 16px;
    }
    h1 {
      font-family: Georgia, "Times New Roman", serif;
      font-size: 52px;
      line-height: 1.08;
      font-weight: 400;
      margin: 0 0 20px;
      max-width: 11ch;
    }
    h1 em {
      font-style: italic;
      color: #9E3417;
    }
    .sublead {
      font-size: 22px;
      margin: 0 0 12px;
      color: #2B2A26;
    }
    .lead {
      font-size: 15px;
      margin: 0 0 24px;
      color: #3A3934;
    }
    .cta-row {
      display: flex;
      gap: 12px;
      margin-bottom: 16px;
    }
    .btn-primary {
      display: inline-block;
      padding: 12px 20px;
      background: #1A1916;
      color: #F7F5F0;
      text-decoration: none;
      font-size: 14px;
      font-weight: 600;
    }
    .btn-secondary {
      display: inline-block;
      padding: 12px 20px;
      border: 1px solid #1A1916;
      color: #1A1916;
      text-decoration: none;
      font-size: 14px;
    }
    .trust-mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      color: #4A4943;
      margin: 0;
    }
    .mockup-frame {
      border: 1px solid #D8D3C8;
      background: #FFFFFF;
      padding: 16px;
    }
    @media (max-width: 900px) {
      .hero-grid { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header>
    <span class="brand">Veridian</span>
    <nav aria-label="Primary">
      <a href="/specs">Platform</a>
      <a href="/studio">Security</a>
      <a href="/contact">Pricing</a>
    </nav>
  </header>
  <main>
    <section class="hero-grid">
      <div class="hero-copy">
        <span class="eyebrow">COPENHAGEN · EST. 2018</span>
        <h1>Quarterly <em>revenue</em> ledgers built for modern finance teams.</h1>
        <p class="sublead">Close every subsidiary ledger in four hours.</p>
        <p class="lead">Automated multi-entity reconciliation across 42 banking rails with auditable journals.</p>
        <div class="cta-row">
          <a class="btn-primary" href="/contact">Book a demo</a>
          <a class="btn-secondary" href="/specs">Read spec</a>
        </div>
        <p class="trust-mono">SOC 2 TYPE II · GDPR · ISO 27001</p>
      </div>
      <div class="mockup-frame">
        <svg viewBox="0 0 520 340" width="520" height="340" role="img" aria-label="Fake ledger UI mockup">
          <rect x="0" y="0" width="520" height="340" fill="#FBF9F5" stroke="#D8D3C8" />
          <rect x="0" y="0" width="520" height="40" fill="#EFECE4" />
          <rect x="20" y="64" width="220" height="88" fill="#FFFFFF" stroke="#D8D3C8" />
          <rect x="260" y="64" width="240" height="88" fill="#FFFFFF" stroke="#D8D3C8" />
          <rect x="20" y="176" width="480" height="140" fill="#FFFFFF" stroke="#D8D3C8" />
          <text x="20" y="25" font-size="12" fill="#1A1916">VERIDIAN TREASURY OS</text>
          <text x="36" y="96" font-size="14" fill="#1A1916">Cash Position</text>
          <text x="36" y="128" font-size="22" fill="#1A1916">$14.2M</text>
          <text x="276" y="96" font-size="14" fill="#1A1916">Reconciled</text>
          <text x="276" y="128" font-size="22" fill="#1A1916">99.8%</text>
        </svg>
      </div>
    </section>
  </main>
</body>
</html>`;

const SLOP_2026_V2_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Helios Grid — Automated Telemetry</title>
  <meta name="description" content="Industrial telemetry fixture for v1.2 anti-slop checks." />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      font-size: 16px;
      line-height: 1.5;
      color: #111111;
      background: #FFFFFF;
    }
    header, section {
      max-width: 1200px;
      margin: 0 auto;
      padding: 24px 32px;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      height: 76px;
      border-bottom: 1px solid #E2E2DF;
    }
    nav { display: flex; gap: 20px; }
    nav a { font-size: 14px; color: #111111; text-decoration: none; }
    .hero {
      min-height: 840px;
      padding-top: 64px;
    }
    h1 {
      font-size: 52px;
      line-height: 1.08;
      margin: 0 0 20px;
      max-width: 18ch;
    }
    .hero-copy { font-size: 16px; max-width: 56ch; margin: 0 0 24px; color: #262626; }
    .cta-group { display: flex; gap: 12px; margin-bottom: 28px; }
    .btn {
      display: inline-block;
      padding: 12px 22px;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      border: 0;
      border-radius: 6px;
      color: #FFFFFF;
      cursor: pointer;
    }
    .btn-blue { background: #1D4ED8; }
    .btn-green { background: #15803D; }
    .btn-red { background: #B91C1C; }
    .stats-row { display: flex; gap: 32px; margin-top: 24px; }
    .stat-card { padding: 14px 18px; border: 1px solid #E2E2DF; }
    .stat-card p { margin: 0; font-size: 16px; }
    .stat-card small { display: block; font-size: 14px; color: #444444; margin-top: 4px; }

    /* Band 1 (y >= 920px): overloaded 7 sizes + micro-steps + split header #1 + 6 accent roles */
    .chapter-one {
      min-height: 860px;
      padding-top: 48px;
      border-top: 2px solid #1D4ED8;
    }
    .split-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 32px;
      margin-bottom: 32px;
    }
    .split-left { max-width: 520px; }
    .kicker {
      font-size: 13px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: #1D4ED8;
      margin: 0 0 8px;
    }
    .chapter-one h2 {
      font-size: 36px;
      line-height: 1.12;
      margin: 0;
      color: #1D4ED8;
    }
    .split-intro {
      max-width: 440px;
      font-size: 18px;
      margin: 0;
      color: #262626;
    }
    .overloaded-panel {
      padding: 24px;
      border-left: 4px solid #1D4ED8;
      background: #F8FAFC;
    }
    .status-badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      font-size: 14px;
      font-weight: 600;
      color: #1D4ED8;
      background: #DBEAFE;
      margin-bottom: 12px;
    }
    .panel-sub { font-size: 19px; font-weight: 600; margin: 0 0 8px; color: #111111; }
    .panel-note { font-size: 15px; margin: 0 0 12px; color: #262626; }
    .metric-val { font-size: 24px; font-weight: 700; color: #1D4ED8; margin: 0 0 12px; }

    /* Band 2 (y >= 1820px): split header #2 */
    .chapter-two {
      min-height: 600px;
      padding-top: 48px;
    }
    .chapter-two h2 {
      font-size: 36px;
      line-height: 1.12;
      margin: 0;
    }
    .chapter-body {
      padding: 24px;
      border: 1px solid #E2E2DF;
      margin-top: 24px;
    }
  </style>
</head>
<body>
  <header>
    <span>Helios</span>
    <nav aria-label="Primary">
      <a href="/pass">Overview →</a>
      <a href="/specs">Telemetry</a>
      <a href="/contact">Contact</a>
    </nav>
  </header>
  <main>
    <section class="hero">
      <h1>Telemetry built for modern grids.</h1>
      <p class="hero-copy">Monitor substations and storage blocks with deterministic latency across regional interconnects.</p>
      <div class="cta-group">
        <button type="button" class="btn btn-blue">🚀 Launch Console</button>
        <a class="btn btn-green" href="/specs">Explore Specs →</a>
        <a class="btn btn-red" href="/contact">Request Access</a>
      </div>
      <div class="stats-row">
        <div class="stat-card">
          <p>99.9% uptime and 10x faster deployment for 10,000+ teams.</p>
        </div>
        <div class="stat-card">
          <p>99.99% SLA compliance*</p>
          <small>*Based on 2025 benchmark study.</small>
        </div>
      </div>
    </section>

    <section class="chapter-one">
      <div class="split-head">
        <div class="split-left">
          <p class="kicker">Live Fleet Diagnostics</p>
          <h2>✨ Three regional substations online.</h2>
        </div>
        <p class="split-intro">Inspect real-time inverter frequency curves, reserve allocations, and circuit breaker diagnostics across every industrial facility.</p>
      </div>
      <div class="overloaded-panel">
        <span class="status-badge">Edge autonomous</span>
        <p class="panel-sub">Deterministic fault ride-through</p>
        <p class="panel-note">Substation telemetry remains synchronized locally even when upstream WAN links degrade.</p>
        <p class="metric-val">68 ms</p>
        <a class="btn btn-blue" href="/specs">Inspect telemetry</a>
      </div>
    </section>

    <section class="chapter-two">
      <div class="split-head">
        <div class="split-left">
          <h2>Built for industrial grid physics.</h2>
        </div>
        <p class="split-intro">Every controller layer executes deterministic protection rules directly inside the substation rack with audited telemetry logs.</p>
      </div>
      <div class="chapter-body">
        <p>Modular field cabinets support mixed storage chemistries under one unified SCADA dispatch bus.</p>
      </div>
    </section>
  </main>
</body>
</html>`;

const CLEAN_V2_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Kestrel Docs — Clean Below-the-Fold System</title>
  <meta name="description" content="Disciplined multi-band layout with code blocks and one deliberate split header." />
  <style>
    *, *::before, *::after { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      font-size: 16px;
      line-height: 1.55;
      color: #111111;
      background: #FFFFFF;
    }
    header, section, footer {
      max-width: 1120px;
      margin: 0 auto;
      padding: 24px 32px;
    }
    header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #DFDFDC;
    }
    nav { display: flex; gap: 20px; }
    nav a { font-size: 14px; color: #111111; text-decoration: none; }
    .hero { min-height: 820px; padding-top: 64px; }
    h1 { font-size: 56px; line-height: 1.06; margin: 0 0 20px; max-width: 16ch; }
    p { font-size: 16px; margin: 0 0 16px; max-width: 60ch; }
    .btn {
      display: inline-block;
      padding: 12px 22px;
      background: #1D4ED8;
      color: #FFFFFF;
      font-size: 14px;
      font-weight: 600;
      text-decoration: none;
      border-radius: 6px;
    }
    .chapter { min-height: 860px; padding-top: 56px; border-top: 1px solid #DFDFDC; }
    .split-head {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 32px;
      margin-bottom: 32px;
    }
    h2 { font-size: 28px; line-height: 1.2; margin: 0; }
    .split-intro { max-width: 420px; margin: 0; }
    .card { padding: 24px; border: 1px solid #DFDFDC; margin-top: 20px; }
    code, pre, kbd, samp { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 14px; }
    pre { background: #F5F5F4; padding: 14px; overflow-x: auto; }
    footer { font-size: 14px; color: #3D3D38; border-top: 1px solid #DFDFDC; }
  </style>
</head>
<body>
  <header>
    <span>Kestrel ©</span>
    <nav aria-label="Primary">
      <a href="/pass">Overview ↗</a>
      <a href="/specs">Reference →</a>
    </nav>
  </header>
  <main>
    <section class="hero">
      <h1>Reference API ✓</h1>
      <p>Measured at 99.9% uptime across three European nodes (Source: 2025 benchmark).</p>
      <p>Null checks return <code>undefined</code> or <kbd>NaN</kbd> and render <samp>{{token}}</samp> inside code snippets.</p>
      <pre>const sample = { raw: undefined, count: NaN, tmpl: "{{user_name}}", label: "[object Object] [PLACEHOLDER]" };</pre>
      <a class="btn" href="/specs">Read Documentation →</a>
    </section>

    <section class="chapter">
      <div class="split-head">
        <h2>Single deliberate chapter header</h2>
        <p class="split-intro">One split header in an editorial layout should never trigger the repeated AI split-header defect.</p>
      </div>
      <div class="card">
        <p>Every viewport band stays within four disciplined type sizes and one primary action color.</p>
      </div>
    </section>

    <section class="chapter">
      <h2>Standard stacked chapter</h2>
      <p>Below the fold, text hierarchy stays calm and predictable without micro-step font drift.</p>
      <div class="card">
        <p>Consistent 14px metadata, 16px body copy, 28px section headings, and 56px display titles.</p>
      </div>
    </section>
  </main>
  <footer>
    <p>© 2026 Kestrel Acoustics</p>
  </footer>
</body>
</html>`;

const PLACEHOLDER_LEAK_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Draft Deployment — Unresolved Template Tokens</title>
  <meta name="description" content="Fixture with leaked template placeholders in visible body text." />
  <style>
    body { margin: 0; font-family: system-ui, sans-serif; font-size: 16px; color: #111111; background: #FFFFFF; padding: 48px; }
    h1 { font-size: 48px; margin: 0 0 20px; }
    p { max-width: 60ch; line-height: 1.55; }
  </style>
</head>
<body>
  <main>
    <h1>Welcome {{user_name}}</h1>
    <p>Signed by [CEO_NAME] for [COMPANY_NAME]. Latest score is NaN and payload rendered as [object Object] with status undefined.</p>
  </main>
</body>
</html>`;

export const FIXTURE_BRAND_RULES = `# Kestrel Acoustics — Brand & Design Rules

## Palette
- MUST: Use warm paper surface (#F7F5F0) and ink (#111111).
- NEVER: Use neon cyan (#00FFFF) on any surface, badge, or button.

## Components
- NEVER: Add heavy blurred drop shadows to flat editorial cards.
- NEVER: Leave href="#" placeholder links or Lorem ipsum copy.
`;

export async function startFixtureServer() {
  const server = http.createServer((req, res) => {
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (pathname === '/' || pathname === '/pass' || pathname === '/specs' || pathname === '/studio' || pathname === '/contact') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(PASS_HTML);
      return;
    }
    if (pathname === '/broken') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(BROKEN_HTML);
      return;
    }
    if (pathname === '/brand-violator') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(BRAND_VIOLATOR_HTML);
      return;
    }
    if (pathname === '/clipped-overflow') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(CLIPPED_OVERFLOW_HTML);
      return;
    }
    if (pathname === '/clipped-safe') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(CLIPPED_SAFE_HTML);
      return;
    }
    if (pathname === '/slop-2026') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(SLOP_2026_HTML);
      return;
    }
    if (pathname === '/slop-2026-v2') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(SLOP_2026_V2_HTML);
      return;
    }
    if (pathname === '/clean-v2') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(CLEAN_V2_HTML);
      return;
    }
    if (pathname === '/placeholder-leak') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(PLACEHOLDER_LEAK_HTML);
      return;
    }
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html lang="en"><body><h1>404 Not Found</h1></body></html>');
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    passUrl: `${baseUrl}/pass`,
    brokenUrl: `${baseUrl}/broken`,
    brandViolatorUrl: `${baseUrl}/brand-violator`,
    clippedOverflowUrl: `${baseUrl}/clipped-overflow`,
    clippedSafeUrl: `${baseUrl}/clipped-safe`,
    slop2026Url: `${baseUrl}/slop-2026`,
    slop2026V2Url: `${baseUrl}/slop-2026-v2`,
    cleanV2Url: `${baseUrl}/clean-v2`,
    placeholderLeakUrl: `${baseUrl}/placeholder-leak`,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
