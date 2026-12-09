/**
 * Layer C: ARC Toolkit-style Structural, Semantic, Media, Form, and Keyboard Audits
 * plus Heading Tree & ARIA Landmark Map extraction.
 */
import { getW3cReferenceUrl } from './wcag-references.js';

export async function runCustomChecks(page) {
  const domAudit = await page.evaluate(() => {
    const issues = [];
    const headingTree = [];
    const landmarks = [];

    function getSelector(el) {
      if (!el || el.nodeType !== 1) return '';
      if (el.id) return `#${CSS.escape(el.id)}`;
      const parts = [];
      let curr = el;
      while (curr && curr.nodeType === 1 && curr !== document.body && parts.length < 5) {
        let part = curr.tagName.toLowerCase();
        if (curr.className && typeof curr.className === 'string') {
          const classes = curr.className
            .trim()
            .split(/\s+/)
            .filter((c) => c && !c.startsWith('axe-'))
            .slice(0, 2);
          if (classes.length) {
            part += '.' + classes.map((c) => CSS.escape(c)).join('.');
          }
        }
        const parent = curr.parentElement;
        if (parent) {
          const siblings = Array.from(parent.children).filter((s) => s.tagName === curr.tagName);
          if (siblings.length > 1) {
            part += `:nth-of-type(${siblings.indexOf(curr) + 1})`;
          }
        }
        parts.unshift(part);
        curr = parent;
      }
      return parts.join(' > ');
    }

    function getSnippet(el) {
      if (!el || !el.outerHTML) return '';
      const raw = el.outerHTML.replace(/\s+/g, ' ').trim();
      return raw.length > 260 ? raw.slice(0, 260) + '...' : raw;
    }

    function isVisible(el) {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      return el.getClientRects().length > 0;
    }

    function isExposedToAT(el) {
      let curr = el;
      while (curr && curr.nodeType === 1) {
        if (curr.hasAttribute('hidden') || curr.getAttribute('aria-hidden') === 'true') {
          return false;
        }
        const style = window.getComputedStyle(curr);
        if (style.display === 'none' || style.visibility === 'hidden') {
          return false;
        }
        if (curr === document.body) break;
        curr = curr.parentElement;
      }
      return true;
    }

    function inferWcagLevel(wcagCriterion = '', classification = 'Error') {
      if (/\(AAA\)/i.test(wcagCriterion)) return 'AAA';
      if (/\(AA\)/i.test(wcagCriterion)) return 'AA';
      if (/\(A\)/i.test(wcagCriterion)) return 'A';
      if (classification === 'Best Practice') return 'Best Practice';
      return 'AA';
    }

    function addIssue({
      ruleId,
      classification,
      topic,
      wcagCriterion,
      wcagLevel,
      title,
      description,
      fixGuidance,
      el,
    }) {
      issues.push({
        engine: 'Structural',
        ruleId,
        classification,
        topic,
        wcagCriterion,
        wcagLevel: wcagLevel || inferWcagLevel(wcagCriterion, classification),
        impact:
          classification === 'Error'
            ? 'serious'
            : classification === 'Alert'
              ? 'moderate'
              : 'minor',
        title,
        description,
        fixGuidance,
        helpUrl: 'https://www.w3.org/',
        selector: el ? getSelector(el) : 'document',
        html: el ? getSnippet(el) : '<html>',
      });
    }

    // 1. Headings & Structure + Heading Tree
    const headingEls = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]'));
    let h1Count = 0;
    let prevLevel = 0;

    for (const h of headingEls) {
      const tag = h.tagName.toLowerCase();
      let level = tag.startsWith('h') && tag.length === 2 ? Number(tag[1]) : Number(h.getAttribute('aria-level') || 2);
      if (Number.isNaN(level) || level < 1 || level > 6) level = 2;

      const text = (h.innerText || h.textContent || '').replace(/\s+/g, ' ').trim();
      const empty = text.length === 0 && !h.querySelector('img[alt]');
      const skipped = prevLevel > 0 && level > prevLevel + 1;

      if (level === 1) h1Count += 1;

      headingTree.push({
        level,
        tag,
        text: empty ? '(empty heading)' : text.slice(0, 120),
        selector: getSelector(h),
        empty,
        skipped,
      });

      if (empty) {
        addIssue({
          ruleId: 'arc-empty-heading',
          classification: 'Error',
          topic: 'Headings & Landmarks',
          wcagCriterion: '2.4.6 Headings and Labels (AA)',
          title: 'Empty heading element',
          description: `A <${tag}> heading element has no visible text or accessible label.`,
          fixGuidance: 'Add descriptive heading text or remove the empty heading tag.',
          el: h,
        });
      }

      if (skipped) {
        addIssue({
          ruleId: 'arc-skipped-heading-level',
          classification: 'Alert',
          topic: 'Headings & Landmarks',
          wcagCriterion: '1.3.1 Info and Relationships (A)',
          title: `Skipped heading level (H${prevLevel} to H${level})`,
          description: `Heading hierarchy jumps from <h${prevLevel}> directly to <h${level}>.`,
          fixGuidance: `Use <h${prevLevel + 1}> instead of <h${level}> to maintain a logical document outline.`,
          el: h,
        });
      }

      prevLevel = level;
    }

    if (h1Count === 0) {
      addIssue({
        ruleId: 'arc-missing-h1',
        classification: 'Alert',
        topic: 'Headings & Landmarks',
        wcagCriterion: '1.3.1 Info and Relationships (A)',
        title: 'Page is missing an <h1> heading',
        description: 'No primary <h1> heading was found on the page.',
        fixGuidance: 'Add a single descriptive <h1> heading representing the main topic of the page.',
        el: document.body,
      });
    } else if (h1Count > 1) {
      addIssue({
        ruleId: 'arc-multiple-h1',
        classification: 'Best Practice',
        topic: 'Headings & Landmarks',
        wcagCriterion: '1.3.1 Info and Relationships (A)',
        title: `Multiple <h1> headings detected (${h1Count})`,
        description: `Found ${h1Count} <h1> elements on the page. Best practice is to use a single <h1> for the main title.`,
        fixGuidance: 'Convert secondary <h1> elements to <h2> or lower heading levels.',
        el: headingEls.find((el) => el.tagName.toLowerCase() === 'h1'),
      });
    }

    // 2. Landmarks & Page Regions + Landmark Map
    const landmarkSelectors = [
      { sel: 'main, [role="main"]', role: 'main' },
      { sel: 'nav, [role="navigation"]', role: 'navigation' },
      { sel: 'header, [role="banner"]', role: 'banner' },
      { sel: 'footer, [role="contentinfo"]', role: 'contentinfo' },
      { sel: 'aside, [role="complementary"]', role: 'complementary' },
      { sel: '[role="search"]', role: 'search' },
    ];

    const seenLandmarkEls = new Set();
    const navLandmarks = [];
    let hasMain = false;
    let hasNav = false;
    let hasHeader = false;
    let hasFooter = false;

    for (const def of landmarkSelectors) {
      const found = Array.from(document.querySelectorAll(def.sel));
      for (const node of found) {
        if (seenLandmarkEls.has(node)) continue;
        // Skip header/footer nested inside article/section as they are not banner/contentinfo
        const tag = node.tagName.toLowerCase();
        if ((tag === 'header' || tag === 'footer') && !node.hasAttribute('role') && node.closest('article, section, aside, main')) {
          continue;
        }
        seenLandmarkEls.add(node);
        const label =
          node.getAttribute('aria-label') ||
          (node.getAttribute('aria-labelledby')
            ? document.getElementById(node.getAttribute('aria-labelledby'))?.innerText?.trim()
            : '') ||
          '';

        landmarks.push({
          role: def.role,
          tag,
          label: label || '(unlabeled)',
          selector: getSelector(node),
        });

        if (def.role === 'main') hasMain = true;
        if (def.role === 'navigation') {
          hasNav = true;
          navLandmarks.push({ node, label });
        }
        if (def.role === 'banner') hasHeader = true;
        if (def.role === 'contentinfo') hasFooter = true;
      }
    }

    if (!hasMain) {
      addIssue({
        ruleId: 'arc-missing-main-landmark',
        classification: 'Error',
        topic: 'Headings & Landmarks',
        wcagCriterion: '1.3.1 Info and Relationships (A)',
        title: 'Missing <main> landmark region',
        description: 'The page does not contain a <main> element or role="main" landmark.',
        fixGuidance: 'Wrap the primary page content in a <main> landmark.',
        el: document.body,
      });
    }

    if (!hasNav || !hasHeader || !hasFooter) {
      const missing = [
        !hasHeader ? '<header>' : null,
        !hasNav ? '<nav>' : null,
        !hasFooter ? '<footer>' : null,
      ].filter(Boolean);
      addIssue({
        ruleId: 'arc-missing-structural-landmarks',
        classification: 'Best Practice',
        topic: 'Headings & Landmarks',
        wcagCriterion: '1.3.1 Info and Relationships (A)',
        title: `Missing structural landmark(s): ${missing.join(', ')}`,
        description: `Standard page landmarks (${missing.join(', ')}) were not detected.`,
        fixGuidance: 'Use semantic HTML5 landmark elements (<header>, <nav>, <main>, <footer>) for major page regions.',
        el: document.body,
      });
    }

    if (navLandmarks.length > 1) {
      for (const nav of navLandmarks) {
        if (!nav.label) {
          addIssue({
            ruleId: 'arc-unlabeled-multiple-nav',
            classification: 'Alert',
            topic: 'Headings & Landmarks',
            wcagCriterion: '1.3.1 Info and Relationships (A)',
            title: 'Multiple <nav> regions without unique accessible labels',
            description: `Found ${navLandmarks.length} navigation landmarks, and at least one lacks an aria-label or aria-labelledby.`,
            fixGuidance: 'Add a unique aria-label (e.g., aria-label="Primary" or aria-label="Footer") to each <nav> region.',
            el: nav.node,
          });
        }
      }
    }

    // 3. Images & Media
    const filenameAltRegex = /\.(jpe?g|png|gif|webp|svg|bmp|avif)$|^(img_|dsc_|image|photo|picture|untitled|screenshot)/i;
    for (const img of Array.from(document.querySelectorAll('img'))) {
      if (!isExposedToAT(img)) continue;
      const hasAltAttr = img.hasAttribute('alt');
      const alt = (img.getAttribute('alt') || '').trim();
      const role = img.getAttribute('role');
      const isDecorative = role === 'presentation' || role === 'none';

      if (!hasAltAttr && !isDecorative && !img.hasAttribute('aria-label')) {
        addIssue({
          ruleId: 'arc-img-missing-alt',
          classification: 'Error',
          topic: 'Images & Media',
          wcagCriterion: '1.1.1 Non-text Content (A)',
          title: 'Image missing alt attribute',
          description: 'An <img> element has no alt attribute and is not marked decorative.',
          fixGuidance: 'Add descriptive alt="..." text, or alt="" with role="presentation" if purely decorative.',
          el: img,
        });
      } else if (alt && filenameAltRegex.test(alt)) {
        addIssue({
          ruleId: 'arc-img-filename-alt',
          classification: 'Alert',
          topic: 'Images & Media',
          wcagCriterion: '1.1.1 Non-text Content (A)',
          title: 'Image alt text looks like a filename',
          description: `Image alt attribute ("${alt}") appears to be an unedited file name or generic placeholder.`,
          fixGuidance: 'Replace the filename alt text with a meaningful description of the image.',
          el: img,
        });
      }
    }

    for (const svg of Array.from(document.querySelectorAll('svg'))) {
      if (!isExposedToAT(svg)) continue;
      const role = svg.getAttribute('role');
      if (role === 'presentation' || role === 'none') continue;
      const hasLabel =
        Boolean(svg.getAttribute('aria-label')) ||
        Boolean(svg.getAttribute('aria-labelledby')) ||
        Boolean(svg.querySelector('title')?.textContent?.trim());

      if (!hasLabel && isVisible(svg)) {
        addIssue({
          ruleId: 'arc-svg-missing-name',
          classification: 'Error',
          topic: 'Images & Media',
          wcagCriterion: '1.1.1 Non-text Content (A)',
          title: 'Inline <svg> missing accessible name',
          description: 'An inline <svg> graphic is exposed to assistive technology without a <title>, aria-label, or aria-hidden="true".',
          fixGuidance: 'Add aria-hidden="true" for decorative icons, or add role="img" with aria-label / <title> for meaningful graphics.',
          el: svg,
        });
      }
    }

    // 4. Links & Buttons
    const ambiguousTextSet = new Set([
      'click here',
      'here',
      'read more',
      'learn more',
      'more',
      'details',
      'view more',
      'link',
      'continue reading',
    ]);

    for (const link of Array.from(document.querySelectorAll('a[href]'))) {
      if (!isExposedToAT(link)) continue;
      const text = (link.innerText || link.textContent || '').replace(/\s+/g, ' ').trim();
      const ariaLabel = (link.getAttribute('aria-label') || '').trim();
      const titleAttr = (link.getAttribute('title') || '').trim();
      const hasImgAlt = Array.from(link.querySelectorAll('img[alt]')).some((i) => i.getAttribute('alt').trim().length > 0);
      const accessibleText = ariaLabel || text || titleAttr;

      if (!accessibleText && !hasImgAlt && !link.getAttribute('aria-labelledby')) {
        addIssue({
          ruleId: 'arc-empty-link',
          classification: 'Error',
          topic: 'Links & Buttons',
          wcagCriterion: '2.4.4 Link Purpose (In Context) (A)',
          title: 'Empty link with no accessible text',
          description: 'An <a> link has no visible text, aria-label, or image alt text.',
          fixGuidance: 'Provide descriptive link text or an aria-label describing the link destination.',
          el: link,
        });
      } else if (accessibleText && ambiguousTextSet.has(accessibleText.toLowerCase())) {
        addIssue({
          ruleId: 'arc-ambiguous-link-text',
          classification: 'Alert',
          topic: 'Links & Buttons',
          wcagCriterion: '2.4.4 Link Purpose (In Context) (A)',
          title: `Ambiguous link text ("${accessibleText}")`,
          description: `Link text "${accessibleText}" is non-descriptive out of context for screen-reader users.`,
          fixGuidance: 'Use specific link text or add an aria-label that clarifies the destination.',
          el: link,
        });
      }

      if (link.getAttribute('target') === '_blank') {
        const combined = `${text} ${ariaLabel} ${link.getAttribute('title') || ''}`.toLowerCase();
        if (!/new (window|tab)|external/.test(combined)) {
          addIssue({
            ruleId: 'arc-new-window-warning',
            classification: 'Best Practice',
            topic: 'Links & Buttons',
            wcagCriterion: '3.2.5 Change on Request (AAA)',
            wcagLevel: 'AAA',
            title: 'Link opens in new tab without screen-reader warning',
            description: 'Link has target="_blank" without notifying users that it opens in a new window or tab.',
            fixGuidance: 'Include "(opens in new tab)" in visible text, sr-only text, or aria-label.',
            el: link,
          });
        }
      }
    }

    for (const btn of Array.from(document.querySelectorAll('button, [role="button"]'))) {
      if (!isExposedToAT(btn)) continue;
      const text = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
      const ariaLabel = (btn.getAttribute('aria-label') || '').trim();
      const hasImgAlt = Array.from(btn.querySelectorAll('img[alt]')).some((i) => i.getAttribute('alt').trim().length > 0);
      if (!text && !ariaLabel && !hasImgAlt && !btn.getAttribute('aria-labelledby')) {
        addIssue({
          ruleId: 'arc-empty-button',
          classification: 'Error',
          topic: 'Links & Buttons',
          wcagCriterion: '4.1.2 Name, Role, Value (A)',
          title: 'Button missing accessible name',
          description: 'A button element has no visible text, aria-label, or accessible image alternative.',
          fixGuidance: 'Add descriptive text inside the button or provide an aria-label.',
          el: btn,
        });
      }
    }

    // 5. Forms & Inputs
    const personalAutocompleteHints = [
      { regex: /\bemail\b/i, expected: 'email' },
      { regex: /\b(tel|phone|mobile)\b/i, expected: 'tel' },
      { regex: /\b(fname|first[-_ ]?name)\b/i, expected: 'given-name' },
      { regex: /\b(lname|last[-_ ]?name)\b/i, expected: 'family-name' },
      { regex: /\b(postal|zip)\b/i, expected: 'postal-code' },
    ];

    for (const input of Array.from(document.querySelectorAll('input, select, textarea'))) {
      if (!isExposedToAT(input)) continue;
      const type = (input.getAttribute('type') || 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;

      const id = input.id;
      const forLabelEl = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null;
      const wrappingLabelEl = input.closest('label');
      const labelEl = forLabelEl || wrappingLabelEl;
      const labelVisibleToAT = labelEl ? isExposedToAT(labelEl) : false;

      const hasForLabel = Boolean(forLabelEl) && labelVisibleToAT;
      const hasWrappingLabel = Boolean(wrappingLabelEl) && labelVisibleToAT;
      const hasAriaLabel = Boolean(input.getAttribute('aria-label') || input.getAttribute('aria-labelledby'));
      const hasTitle = Boolean(input.getAttribute('title'));
      const placeholder = (input.getAttribute('placeholder') || '').trim();

      if (labelEl && !labelVisibleToAT && !hasAriaLabel) {
        addIssue({
          ruleId: 'arc-hidden-label-for-input',
          classification: 'Error',
          topic: 'Forms & Inputs',
          wcagCriterion: '1.3.1 Info and Relationships (A) / 4.1.2 (A)',
          title: 'Form control <label> is hidden with display:none or visibility:hidden',
          description: 'The form control uses a <label> element, but the <label> is hidden from assistive technologies.',
          fixGuidance: 'Use visually-hidden (.sr-only) CSS instead of display:none/visibility:hidden, or add aria-label.',
          el: input,
        });
      } else if (!hasForLabel && !hasWrappingLabel && !hasAriaLabel && !hasTitle) {
        addIssue({
          ruleId: 'arc-input-missing-label',
          classification: 'Error',
          topic: 'Forms & Inputs',
          wcagCriterion: '1.3.1 Info and Relationships (A) / 3.3.2 (A)',
          title: 'Form control missing associated label',
          description: `A <${input.tagName.toLowerCase()}> field lacks a <label>, aria-label, or aria-labelledby.`,
          fixGuidance: 'Associate a <label for="..."> with the input id, or add an explicit aria-label.',
          el: input,
        });
      }

      if (labelEl) {
        const labelText = (labelEl.textContent || '').trim();
        const isDeclaredRequired = input.hasAttribute('required') || input.getAttribute('aria-required') === 'true';
        if (/\*/.test(labelText) && !isDeclaredRequired) {
          addIssue({
            ruleId: 'arc-visual-required-missing-attr',
            classification: 'Error',
            topic: 'Forms & Inputs',
            wcagCriterion: '1.3.1 Info and Relationships (A) / 3.3.2 (A)',
            title: 'Label indicates required (*) but control lacks required / aria-required',
            description: 'The <label> contains a * character, but the form control does not programmatically declare required or aria-required="true".',
            fixGuidance: 'Add required or aria-required="true" to the form control.',
            el: input,
          });
        }
      }

      if (placeholder && !hasForLabel && !hasWrappingLabel && !hasAriaLabel) {
        addIssue({
          ruleId: 'arc-placeholder-only-label',
          classification: 'Alert',
          topic: 'Forms & Inputs',
          wcagCriterion: '3.3.2 Labels or Instructions (A)',
          title: 'Placeholder used instead of persistent label',
          description: 'Input relies on a placeholder attribute without a visible <label>.',
          fixGuidance: 'Add a persistent visible <label> element so instructions remain visible during entry.',
          el: input,
        });
      }

      const fieldSignature = `${input.name || ''} ${input.id || ''} ${type} ${placeholder}`;
      const matchedPersonal = personalAutocompleteHints.find((h) => h.regex.test(fieldSignature));
      if (matchedPersonal && !input.getAttribute('autocomplete')) {
        addIssue({
          ruleId: 'arc-missing-autocomplete',
          classification: 'Best Practice',
          topic: 'Forms & Inputs',
          wcagCriterion: '1.3.5 Identify Input Purpose (AA)',
          title: `Missing autocomplete attribute (suggested: "${matchedPersonal.expected}")`,
          description: 'Personal data input field does not specify an autocomplete attribute.',
          fixGuidance: `Add autocomplete="${matchedPersonal.expected}" to help browsers and assistive tools autofill user data.`,
          el: input,
        });
      }
    }

    // 6. Keyboard & Focus Order (Static + CSS)
    for (const el of Array.from(document.querySelectorAll('[tabindex]'))) {
      const ti = Number(el.getAttribute('tabindex'));
      if (!Number.isNaN(ti) && ti > 0) {
        addIssue({
          ruleId: 'arc-positive-tabindex',
          classification: 'Alert',
          topic: 'Keyboard & Focus',
          wcagCriterion: '2.4.3 Focus Order (A)',
          title: `Positive tabindex="${ti}" disrupts natural focus order`,
          description: 'Elements with tabindex > 0 override the logical DOM tab order.',
          fixGuidance: 'Use tabindex="0" or reorder DOM elements naturally instead of positive tabindex values.',
          el,
        });
      }
    }

    // Check stylesheets for outline: none / 0 without :focus-visible
    let hasOutlineNoneWithoutFocusVisible = false;
    let hasFocusVisibleRule = false;
    try {
      for (const sheet of Array.from(document.styleSheets)) {
        let rules;
        try {
          rules = sheet.cssRules;
        } catch {
          continue; // Cross-origin stylesheet
        }
        if (!rules) continue;
        for (const rule of Array.from(rules)) {
          const selText = rule.selectorText || '';
          const cssText = rule.cssText || '';
          if (selText.includes(':focus-visible')) {
            hasFocusVisibleRule = true;
          }
          if (selText.includes(':focus') && /outline\s*:\s*(none|0)/i.test(cssText)) {
            hasOutlineNoneWithoutFocusVisible = true;
          }
        }
      }
    } catch {
      // Ignore stylesheet inspection errors
    }

    if (hasOutlineNoneWithoutFocusVisible && !hasFocusVisibleRule) {
      addIssue({
        ruleId: 'arc-outline-none-css',
        classification: 'Alert',
        topic: 'Keyboard & Focus',
        wcagCriterion: '2.4.7 Focus Visible (AA)',
        title: 'Stylesheet removes :focus outline without :focus-visible fallback',
        description: 'Detected CSS rules setting outline: none/0 on :focus without any :focus-visible styling.',
        fixGuidance: 'Preserve browser focus outlines or provide a high-contrast :focus-visible indicator.',
        el: document.body,
      });
    }

    // 6b. Bypass Blocks / Skip Link (WCAG 2.4.1 Level A)
    if (hasNav) {
      const firstLinks = Array.from(document.querySelectorAll('a[href^="#"]')).slice(0, 6);
      const hasSkipLink = firstLinks.some((a) => {
        const txt = (a.innerText || a.textContent || a.getAttribute('aria-label') || '').toLowerCase();
        const href = (a.getAttribute('href') || '').toLowerCase();
        return /skip|jump|main|content/.test(txt) || href === '#main' || href === '#content' || href === '#main-content';
      });
      if (!hasSkipLink) {
        addIssue({
          ruleId: 'arc-missing-skip-link',
          classification: 'Alert',
          topic: 'Headings & Landmarks',
          wcagCriterion: '2.4.1 Bypass Blocks (A)',
          title: 'No "Skip to main content" link detected',
          description: 'Page has navigation regions but no skip link was found near the top of the document.',
          fixGuidance: 'Add a <a href="#main" class="skip-link">Skip to main content</a> as the first focusable element.',
          el: document.body,
        });
      }
    }

    // 6c. Clickable Non-Semantic Elements (WCAG 2.1.1 / 4.1.2 Level A)
    for (const clickable of Array.from(document.querySelectorAll('div[onclick], span[onclick], li[onclick], p[onclick], img[onclick]'))) {
      if (!isExposedToAT(clickable)) continue;
      const hasRole = clickable.hasAttribute('role');
      const hasTabindex = clickable.hasAttribute('tabindex');
      if (!hasRole || !hasTabindex) {
        addIssue({
          ruleId: 'arc-clickable-non-semantic',
          classification: 'Error',
          topic: 'Keyboard & Focus',
          wcagCriterion: '2.1.1 Keyboard (A)',
          title: `Clickable <${clickable.tagName.toLowerCase()}> is not keyboard accessible`,
          description: 'Non-interactive element has an onclick handler without a semantic role or tabindex.',
          fixGuidance: 'Use a native <button type="button"> or <a href>, or add role="button" tabindex="0" and keyboard handlers.',
          el: clickable,
        });
      }
    }

    // 6c-2. Prohibited aria-labelledby / aria-label on generic role (WCAG 4.1.2 Level A)
    for (const genericEl of Array.from(document.querySelectorAll('div[aria-labelledby], span[aria-labelledby], div[aria-label], span[aria-label]'))) {
      if (!isExposedToAT(genericEl)) continue;
      if (genericEl.hasAttribute('role')) continue;
      const attr = genericEl.hasAttribute('aria-labelledby') ? 'aria-labelledby' : 'aria-label';
      addIssue({
        ruleId: 'arc-aria-label-on-generic',
        classification: 'Error',
        topic: 'ARIA & Semantics',
        wcagCriterion: '4.1.2 Name, Role, Value (A)',
        title: `The ${attr} attribute is not allowed on the generic role`,
        description: `A <${genericEl.tagName.toLowerCase()}> without a semantic role has ${attr}, which is prohibited on generic elements in ARIA 1.2.`,
        fixGuidance: `Add an appropriate ARIA role (e.g. role="region", role="group", role="button") or remove ${attr}.`,
        el: genericEl,
      });
    }

    // 6d. Data Tables without Headers (WCAG 1.3.1 Level A)
    for (const table of Array.from(document.querySelectorAll('table'))) {
      const role = table.getAttribute('role');
      if (role === 'presentation' || role === 'none') continue;
      const rows = table.querySelectorAll('tr');
      const ths = table.querySelectorAll('th');
      if (rows.length > 1 && ths.length === 0 && isVisible(table)) {
        addIssue({
          ruleId: 'arc-table-missing-headers',
          classification: 'Error',
          topic: 'ARIA & Semantics',
          wcagCriterion: '1.3.1 Info and Relationships (A)',
          title: 'Data table missing <th> header cells',
          description: 'A visible <table> with multiple rows has no <th> elements to identify column or row headers.',
          fixGuidance: 'Use <th scope="col"> or <th scope="row"> for header cells, or role="presentation" for layout tables.',
          el: table,
        });
      }
    }

    // 6e. Viewport Meta Disabling Zoom (WCAG 1.4.4 Level AA)
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    if (viewportMeta) {
      const content = (viewportMeta.getAttribute('content') || '').toLowerCase();
      if (/user-scalable\s*=\s*(no|0)/i.test(content) || /maximum-scale\s*=\s*1(\.0+)?(\s|,|$)/i.test(content)) {
        addIssue({
          ruleId: 'arc-viewport-zoom-disabled',
          classification: 'Error',
          topic: 'Document & Meta',
          wcagCriterion: '1.4.4 Resize Text (AA)',
          title: 'Viewport meta tag prevents pinch-to-zoom',
          description: `Viewport meta contains "${content}", blocking users from zooming to 200%.`,
          fixGuidance: 'Remove user-scalable=no and maximum-scale=1 from the <meta name="viewport"> tag.',
          el: viewportMeta,
        });
      }
    }

    // 6f. Horizontal Overflow / Reflow (WCAG 1.4.10 Level AA)
    if (document.documentElement.scrollWidth > window.innerWidth + 4) {
      addIssue({
        ruleId: 'arc-horizontal-overflow',
        classification: 'Error',
        topic: 'Document & Meta',
        wcagCriterion: '1.4.10 Reflow (AA)',
        title: `Horizontal scrolling detected (${document.documentElement.scrollWidth}px > ${window.innerWidth}px)`,
        description: 'Page content overflows the viewport width horizontally, causing 2D scrolling.',
        fixGuidance: 'Fix overflowing elements with responsive CSS (max-width: 100%, flex-wrap, overflow-wrap).',
        el: document.documentElement,
      });
    }

    // 6g. Target Size Minimum (WCAG 2.5.8 Level AA: 24x24) & Enhanced (WCAG 2.5.5 Level AAA: 44x44)
    let smallTargetAACount = 0;
    let smallTargetAAACount = 0;
    const interactiveTargets = Array.from(
      document.querySelectorAll('button, [role="button"], input:not([type="hidden"]), select')
    );
    for (const target of interactiveTargets) {
      if (!isVisible(target)) continue;
      const rect = target.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      if ((rect.width < 24 || rect.height < 24) && smallTargetAACount < 15) {
        smallTargetAACount += 1;
        addIssue({
          ruleId: 'arc-target-size-aa',
          classification: 'Error',
          topic: 'Links & Buttons',
          wcagCriterion: '2.5.8 Target Size (Minimum) (AA)',
          title: `Interactive target smaller than 24×24px (${Math.round(rect.width)}×${Math.round(rect.height)}px)`,
          description: 'Control size is below the WCAG 2.2 Level AA minimum target size of 24×24 CSS pixels.',
          fixGuidance: 'Increase padding or min-width/min-height to at least 24×24px (44×44px recommended for AAA).',
          el: target,
        });
      } else if ((rect.width < 44 || rect.height < 44) && smallTargetAAACount < 10) {
        smallTargetAAACount += 1;
        addIssue({
          ruleId: 'arc-target-size-aaa',
          classification: 'Best Practice',
          topic: 'Links & Buttons',
          wcagCriterion: '2.5.5 Target Size (Enhanced) (AAA)',
          title: `Interactive target smaller than 44×44px (${Math.round(rect.width)}×${Math.round(rect.height)}px)`,
          description: 'Control meets AA (24px) but is below the WCAG 2.2 Level AAA enhanced target size of 44×44 CSS pixels.',
          fixGuidance: 'Increase touch/click target size or padding to at least 44×44px for Level AAA conformance.',
          el: target,
        });
      }
    }

    // 6h. Visual Presentation (WCAG 1.4.8 Level AAA): Justified text & tight line-height
    let justifiedCount = 0;
    let tightLineHeightCount = 0;
    for (const p of Array.from(document.querySelectorAll('p'))) {
      if (!isVisible(p)) continue;
      const txt = (p.innerText || '').trim();
      if (txt.length < 80) continue;
      const style = window.getComputedStyle(p);
      if (style.textAlign === 'justify' && justifiedCount < 5) {
        justifiedCount += 1;
        addIssue({
          ruleId: 'arc-justified-text-aaa',
          classification: 'Alert',
          topic: 'Document & Meta',
          wcagCriterion: '1.4.8 Visual Presentation (AAA)',
          title: 'Justified paragraph text detected (AAA)',
          description: 'Full-justified text creates uneven word spacing ("rivers of white") that impairs readability.',
          fixGuidance: 'Use left-aligned (text-align: left) text instead of text-align: justify.',
          el: p,
        });
      }
      const fontSize = parseFloat(style.fontSize);
      const lineHeight = parseFloat(style.lineHeight);
      if (!Number.isNaN(fontSize) && !Number.isNaN(lineHeight) && fontSize > 0 && lineHeight < fontSize * 1.45 && tightLineHeightCount < 5) {
        tightLineHeightCount += 1;
        addIssue({
          ruleId: 'arc-tight-line-height-aaa',
          classification: 'Best Practice',
          topic: 'Document & Meta',
          wcagCriterion: '1.4.8 Visual Presentation (AAA)',
          title: `Paragraph line-height below 1.5× (${(lineHeight / fontSize).toFixed(2)}×)`,
          description: `Computed line-height is ${Math.round(lineHeight)}px for ${Math.round(fontSize)}px text; WCAG AAA recommends at least 1.5×.`,
          fixGuidance: 'Set line-height: 1.5 or greater on body copy paragraphs.',
          el: p,
        });
      }
    }

    return {
      issues,
      headingTree,
      landmarks,
    };
  });

  // 7. Simulated Tab-Key Walkthrough (up to 25 tabs) for Keyboard Trap & Invisible Focus
  const tabIssues = [];
  try {
    let consecutiveSameCount = 0;
    let invisibleFocusReported = false;
    let trapReported = false;

    for (let step = 0; step < 25; step++) {
      await page.keyboard.press('Tab');
      const activeInfo = await page.evaluate(() => {
        const prevKey = Symbol.for('__arcPrevTabElement');
        const el = document.activeElement;
        if (!el || el === document.body || el === document.documentElement) {
          window[prevKey] = null;
          return { isBody: true };
        }
        const sameAsPrevious = el === window[prevKey];
        window[prevKey] = el;

        const style = window.getComputedStyle(el);
        const outlineHidden =
          (style.outlineStyle === 'none' || style.outlineWidth === '0px') &&
          style.boxShadow === 'none';

        const idPart = el.id ? `#${el.id}` : '';
        const selector = `${el.tagName.toLowerCase()}${idPart}`;
        const rawHtml = el.outerHTML ? el.outerHTML.replace(/\s+/g, ' ').trim() : '';
        return {
          isBody: false,
          sameAsPrevious,
          selector,
          html: rawHtml.length > 220 ? rawHtml.slice(0, 220) + '...' : rawHtml,
          outlineHidden,
        };
      });

      if (activeInfo.isBody) {
        consecutiveSameCount = 0;
        continue;
      }

      // Detect keyboard trap if the exact same DOM element stays focused across 4 consecutive Tab presses
      consecutiveSameCount = activeInfo.sameAsPrevious ? consecutiveSameCount + 1 : 1;
      if (!trapReported && consecutiveSameCount >= 4) {
        trapReported = true;
        tabIssues.push({
          engine: 'Structural',
          ruleId: 'arc-keyboard-trap',
          classification: 'Error',
          topic: 'Keyboard & Focus',
          wcagCriterion: '2.1.2 No Keyboard Trap (A)',
          wcagLevel: 'A',
          impact: 'critical',
          title: 'Potential keyboard focus trap detected during Tab walkthrough',
          description: `Focus remained stuck on "${activeInfo.selector}" across consecutive Tab key presses.`,
          fixGuidance: 'Ensure users can move focus away from this component using standard Tab / Shift+Tab / Escape keys.',
          helpUrl: getW3cReferenceUrl('2.1.2 No Keyboard Trap (A)'),
          selector: activeInfo.selector,
          html: activeInfo.html,
        });
      }

      if (!invisibleFocusReported && activeInfo.outlineHidden) {
        invisibleFocusReported = true;
        tabIssues.push({
          engine: 'Structural',
          ruleId: 'arc-invisible-focus-indicator',
          classification: 'Alert',
          topic: 'Keyboard & Focus',
          wcagCriterion: '2.4.7 Focus Visible (AA)',
          wcagLevel: 'AA',
          impact: 'serious',
          title: 'Interactive element lacks visible focus indicator on Tab',
          description: `Element "${activeInfo.selector}" received keyboard focus without a visible outline or box-shadow.`,
          fixGuidance: 'Add a clear :focus-visible outline or box-shadow so keyboard users can track focus.',
          helpUrl: getW3cReferenceUrl('2.4.7 Focus Visible (AA)'),
          selector: activeInfo.selector,
          html: activeInfo.html,
        });
      }
    }
  } catch {
    // Skip Tab walkthrough if page context navigated or closed
  }

  const resolvedDomIssues = (domAudit.issues || []).map((issue) => ({
    ...issue,
    helpUrl: getW3cReferenceUrl(issue.wcagCriterion),
  }));

  return {
    issues: [...resolvedDomIssues, ...tabIssues],
    headingTree: domAudit.headingTree,
    landmarks: domAudit.landmarks,
  };
}
