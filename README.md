# Multi-Engine WCAG 2.0 / 2.1 / 2.2 Accessibility Auditor

A full-site accessibility crawler and **Page-by-Page Summary** dashboard powered by headless Chromium (**Puppeteer**), **axe-core**, **HTML_CodeSniffer**, and a custom **Structural & Keyboard DOM Inspector**.

---

## 1. Standards & Criteria Checked

Every discovered page from a sitemap (or sitemap index) is audited against the [W3C](https://www.w3.org/) Web Content Accessibility Guidelines:

- **WCAG 2.0** (Levels **A**, **AA**, **AAA**)
- **WCAG 2.1** (Levels **A**, **AA**, **AAA**)
- **WCAG 2.2** (Levels **AA** & **AAA**, including Target Size Minimum/Enhanced)
- **Best Practices** (non-normative usability and accessibility recommendations)

Findings are categorized into **8 ARC Topics**:
1. **Color Contrast**
2. **Headings & Landmarks**
3. **Images & Media**
4. **Forms & Inputs**
5. **Links & Buttons**
6. **Keyboard & Focus**
7. **ARIA & Semantics**
8. **Document & Meta**

And classified as:
- **Error** — Confirmed WCAG failure
- **Alert** — Potential issue / manual review needed
- **Best Practice** — Recommended improvement

---

## 2. How We Check (3-Layer Audit Engine)

Each URL is rendered in a real headless browser via Puppeteer across **Desktop (`1280×800`)**, **Tablet (`768×1024`)**, and **Mobile (`375×812`)** viewports and evaluated through three complementary engines:

### Layer A — `axe-core` (`@axe-core/puppeteer`)
Runs `AxePuppeteer` with the following rule tags:
- `wcag2a`, `wcag2aa`, `wcag2aaa`
- `wcag21a`, `wcag21aa`
- `wcag22aa`
- `best-practice`

### Layer B — `HTML_CodeSniffer` (`html_codesniffer`)
Injects `HTMLCS.js` into the live DOM and runs `HTMLCS.process('WCAG2AAA', document)` to catch stricter structural WCAG 2.0 A / AA / AAA errors and warnings on exposed elements.

### Layer C — Custom Structural & Keyboard Inspector (`custom-checks.js`)
Runs targeted DOM, CSS, and interactive keyboard checks modeled after ARC Toolkit:

| Category | Checks Performed |
| :--- | :--- |
| **Headings & Structure** | Empty headings (`arc-empty-heading`), skipped heading levels (`arc-skipped-heading-level`), missing H1 (`arc-missing-h1`), multiple H1s (`arc-multiple-h1`), and full H1–H6 Heading Tree extraction |
| **Landmarks & Regions** | Missing `<main>` landmark (`arc-missing-main-landmark`), missing structural landmarks (`arc-missing-structural-landmarks`), unlabeled multiple `<nav>` regions (`arc-unlabeled-multiple-nav`), and ARIA Landmark Map extraction |
| **Images & Media** | Missing `alt` attribute (`arc-img-missing-alt`), filename used as `alt` (`arc-img-filename-alt`), SVG missing accessible name (`arc-svg-missing-name`) |
| **Links & Buttons** | Empty links (`arc-empty-link`), ambiguous link text (`arc-ambiguous-link-text`), new-window links without warning (`arc-new-window-warning`), empty buttons (`arc-empty-button`) |
| **Forms & Inputs** | Hidden `<label>` for visible input (`arc-hidden-label-for-input`), input missing label (`arc-input-missing-label`), visual `*` required without `required`/`aria-required` (`arc-visual-required-missing-attr`), placeholder-only label (`arc-placeholder-only-label`), missing `autocomplete` (`arc-missing-autocomplete`) |
| **Keyboard, Focus & Reflow** | Positive `tabindex` (`arc-positive-tabindex`), `outline: none` CSS without focus indicator (`arc-outline-none-css`), missing skip link (`arc-missing-skip-link`), clickable non-semantic elements (`arc-clickable-non-semantic`), `aria-label` on generic role (`arc-aria-label-on-generic`), data tables without headers (`arc-table-missing-headers`), viewport meta disabling zoom (`arc-viewport-zoom-disabled`), horizontal overflow / reflow (`arc-horizontal-overflow`), WCAG 2.2 Target Size `< 24×24px` AA (`arc-target-size-aa`) & `< 44×44px` AAA (`arc-target-size-aaa`), WCAG 1.4.8 AAA justified text (`arc-justified-text-aaa`) & tight line-height (`arc-tight-line-height-aaa`) |
| **Simulated Tab Walkthrough** | Presses `Tab` up to 25 times in the live browser to detect keyboard traps (`arc-keyboard-trap`) and invisible focus indicators (`arc-invisible-focus-indicator`) |

Issues across all three engines are normalized, deduplicated by `(selector, wcagCriterion)` keeping the highest-priority engine, and saved to `data/<scanId>.json`.

---

## 3. Tools & Tech Stack

- **Runtime:** Node.js (ESM)
- **Web Server & API:** `express`, `cors`, Server-Sent Events (SSE) for real-time scan progress
- **Browser Automation:** `puppeteer` (headless Chromium)
- **Accessibility Engines:** `@axe-core/puppeteer`, `html_codesniffer`, custom checks in `custom-checks.js`
- **Sitemap Parsing:** `fast-xml-parser` (supports `<sitemapindex>` and `<urlset>`)
- **Frontend:** Vanilla HTML, CSS, and JavaScript (`public/`)

---

## 4. How to Run

### Prerequisites
- **Node.js** (v18+ recommended)
- **npm**

### Setup & Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Start the server:**
   ```bash
   npm start
   ```
   Or run with file watching during development:
   ```bash
   npm run dev
   ```

3. **Open the dashboard:**
   By default the server starts on port `3000` (and automatically tries the next port if busy, or uses `PORT` from the environment):
   ```
   http://localhost:3000
   ```

### Using the Dashboard
1. On **Start Full Audit**, enter a sitemap URL (e.g. `https://example.com/sitemap_index.xml`) and click **Start Full Audit** (every page is automatically audited across Desktop, Tablet, and Mobile).
2. Audits run in the background with live SSE progress. You can switch to **Previous Reports** anytime to open past scans stored in `data/`.
3. In **Page-by-Page Summary**, select any page from the left sidebar, filter errors by **WCAG A**, **WCAG AA**, or **WCAG AAA**, recrawl an individual page, copy errors for AI remediation, or export the full report as **JSON** or **XLSX**.

---

## 5. Project Structure

```text
canada-wcag-check/
├── server.js          # Express server, SSE scan streaming, and /api/* endpoints
├── crawler.js         # Sitemap crawler, Puppeteer runner, axe-core + HTMLCS orchestration
├── custom-checks.js   # Custom ARC-style structural, CSS, target-size, and Tab-key checks
├── package.json       # Dependencies and npm scripts
├── data/              # Saved JSON audit reports
└── public/
    ├── index.html     # Dashboard UI (Start Audit, Previous Reports, Page-by-Page Summary)
    ├── app.js         # Frontend state, SSE client, filtering, and export logic
    └── styles.css     # Dashboard styling
```
