import puppeteer from 'puppeteer';
import { AxePuppeteer } from '@axe-core/puppeteer';
import { XMLParser } from 'fast-xml-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCustomChecks } from './custom-checks.js';
import { getW3cReferenceUrl } from './wcag-references.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HTMLCS_BUNDLE_PATH = path.join(__dirname, 'node_modules', 'html_codesniffer', 'build', 'HTMLCS.js');

export const DEFAULT_SITEMAP_URL = 'https://www.therapcanada.ca/page-sitemap.xml';

export const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag2aaa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
  'best-practice',
];

const WCAG_LEVEL_MAP = {
  '1.1.1': 'A', '1.2.1': 'A', '1.2.2': 'A', '1.2.3': 'A', '1.3.1': 'A', '1.3.2': 'A', '1.3.3': 'A',
  '1.4.1': 'A', '1.4.2': 'A', '2.1.1': 'A', '2.1.2': 'A', '2.1.4': 'A', '2.2.1': 'A', '2.2.2': 'A',
  '2.3.1': 'A', '2.4.1': 'A', '2.4.2': 'A', '2.4.3': 'A', '2.4.4': 'A', '2.5.1': 'A', '2.5.2': 'A',
  '2.5.3': 'A', '2.5.4': 'A', '3.1.1': 'A', '3.2.1': 'A', '3.2.2': 'A', '3.2.6': 'A', '3.3.1': 'A',
  '3.3.2': 'A', '3.3.7': 'A', '4.1.1': 'A', '4.1.2': 'A',
  '1.2.4': 'AA', '1.2.5': 'AA', '1.3.4': 'AA', '1.3.5': 'AA', '1.4.3': 'AA', '1.4.4': 'AA',
  '1.4.5': 'AA', '1.4.10': 'AA', '1.4.11': 'AA', '1.4.12': 'AA', '1.4.13': 'AA', '2.4.5': 'AA',
  '2.4.6': 'AA', '2.4.7': 'AA', '2.4.11': 'AA', '2.5.7': 'AA', '2.5.8': 'AA', '3.1.2': 'AA',
  '3.2.3': 'AA', '3.2.4': 'AA', '3.3.3': 'AA', '3.3.4': 'AA', '3.3.8': 'AA', '4.1.3': 'AA',
  '1.2.6': 'AAA', '1.2.7': 'AAA', '1.2.8': 'AAA', '1.2.9': 'AAA', '1.3.6': 'AAA', '1.4.6': 'AAA',
  '1.4.7': 'AAA', '1.4.8': 'AAA', '1.4.9': 'AAA', '2.1.3': 'AAA', '2.2.3': 'AAA', '2.2.4': 'AAA',
  '2.2.5': 'AAA', '2.2.6': 'AAA', '2.3.2': 'AAA', '2.3.3': 'AAA', '2.4.8': 'AAA', '2.4.9': 'AAA',
  '2.4.10': 'AAA', '2.4.12': 'AAA', '2.4.13': 'AAA', '2.5.5': 'AAA', '2.5.6': 'AAA', '3.1.3': 'AAA',
  '3.1.4': 'AAA', '3.1.5': 'AAA', '3.1.6': 'AAA', '3.2.5': 'AAA', '3.3.5': 'AAA', '3.3.6': 'AAA',
  '3.3.9': 'AAA',
};

function inferWcagLevel(wcagCriterion = '', tags = [], classification = 'Error') {
  const scMatch = String(wcagCriterion).match(/(\d+\.\d+\.\d+)/);
  if (scMatch && WCAG_LEVEL_MAP[scMatch[1]]) {
    return WCAG_LEVEL_MAP[scMatch[1]];
  }
  if (/\(AAA\)/i.test(wcagCriterion) || tags.some((t) => /wcag2\d?aaa$/i.test(t))) return 'AAA';
  if (/\(AA\)/i.test(wcagCriterion) || tags.some((t) => /wcag2\d?aa$/i.test(t))) return 'AA';
  if (/\(A\)/i.test(wcagCriterion) || tags.some((t) => /wcag2\d?a$/i.test(t))) return 'A';
  if (classification === 'Best Practice' || tags.includes('best-practice')) return 'Best Practice';
  return 'AA';
}

export const ARC_TOPICS = [
  'Color Contrast',
  'Images & Media',
  'Headings & Landmarks',
  'Forms & Inputs',
  'Links & Buttons',
  'Keyboard & Focus',
  'ARIA & Semantics',
  'Document & Meta',
];

export const VIEWPORTS = {
  desktop: {
    name: 'desktop',
    label: 'Desktop (1280×800)',
    width: 1280,
    height: 800,
    isMobile: false,
    hasTouch: false,
  },
  tablet: {
    name: 'tablet',
    label: 'Tablet (768×1024)',
    width: 768,
    height: 1024,
    isMobile: true,
    hasTouch: true,
  },
  mobile: {
    name: 'mobile',
    label: 'Mobile (375×812)',
    width: 375,
    height: 812,
    isMobile: true,
    hasTouch: true,
  },
};

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  removeNSPrefix: true,
  trimValues: true,
  isArray: (name) => name === 'sitemap' || name === 'url',
});

async function fetchXml(url) {
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Canada-WCAG-Check/2.0 (+https://www.therapcanada.ca/)',
      Accept: 'application/xml, text/xml, */*',
    },
    signal: AbortSignal.timeout(15000),
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} fetching ${url}`);
  }

  const text = await response.text();
  if (!text || !text.includes('<')) {
    throw new Error(`Invalid XML response from ${url}`);
  }

  return text;
}

const IGNORED_CHILD_SITEMAP_PATTERNS = [
  /attachment-sitemap/i,
  /fusion_tb_/i,
  /fusion_element/i,
  /awb_off_canvas/i,
  /wp_block/i,
  /elementor_library/i,
];

async function parseSitemapRecursive(sitemapUrl, visitedSitemaps, discoveredUrls, onProgress) {
  if (visitedSitemaps.has(sitemapUrl)) return;
  visitedSitemaps.add(sitemapUrl);

  if (onProgress) {
    onProgress({
      status: 'discovering',
      currentUrl: sitemapUrl,
      message: `Parsing sitemap: ${sitemapUrl}`,
    });
  }

  const xmlText = await fetchXml(sitemapUrl);
  const parsed = xmlParser.parse(xmlText);

  if (parsed?.sitemapindex?.sitemap) {
    for (const entry of parsed.sitemapindex.sitemap) {
      const loc = typeof entry?.loc === 'string' ? entry.loc.trim() : '';
      if (loc) {
        if (IGNORED_CHILD_SITEMAP_PATTERNS.some((rx) => rx.test(loc))) {
          continue;
        }
        try {
          await parseSitemapRecursive(loc, visitedSitemaps, discoveredUrls, onProgress);
        } catch (err) {
          if (onProgress) {
            onProgress({
              status: 'discovering',
              currentUrl: loc,
              message: `Skipped child sitemap (${err.message}): ${loc}`,
            });
          }
        }
      }
    }
  }

  if (parsed?.urlset?.url) {
    for (const entry of parsed.urlset.url) {
      const loc = typeof entry?.loc === 'string' ? entry.loc.trim() : '';
      if (loc && (loc.startsWith('http://') || loc.startsWith('https://'))) {
        discoveredUrls.add(loc);
      }
    }
  }
}

export async function discoverUrlsFromSitemap(sitemapUrl = DEFAULT_SITEMAP_URL, onProgress) {
  const targetUrl = (sitemapUrl || DEFAULT_SITEMAP_URL).trim();
  const visitedSitemaps = new Set();
  const discoveredUrls = new Set();
  let resolvedSitemapUrl = targetUrl;

  try {
    await parseSitemapRecursive(targetUrl, visitedSitemaps, discoveredUrls, onProgress);
  } catch (primaryErr) {
    const fallbackUrl = new URL('/sitemap.xml', targetUrl).href;
    if (fallbackUrl !== targetUrl) {
      if (onProgress) {
        onProgress({
          status: 'discovering',
          currentUrl: fallbackUrl,
          message: `Primary sitemap failed (${primaryErr.message}). Falling back to ${fallbackUrl}`,
        });
      }
      visitedSitemaps.clear();
      discoveredUrls.clear();
      resolvedSitemapUrl = fallbackUrl;
      await parseSitemapRecursive(fallbackUrl, visitedSitemaps, discoveredUrls, onProgress);
    } else {
      throw primaryErr;
    }
  }

  if (discoveredUrls.size === 0) {
    const fallbackUrl = new URL('/sitemap.xml', targetUrl).href;
    if (fallbackUrl !== resolvedSitemapUrl) {
      visitedSitemaps.clear();
      resolvedSitemapUrl = fallbackUrl;
      await parseSitemapRecursive(fallbackUrl, visitedSitemaps, discoveredUrls, onProgress);
    }
  }

  return {
    resolvedSitemapUrl,
    urls: Array.from(discoveredUrls),
  };
}

/**
 * Map a rule ID, tags, or message text to one of the 8 ARC-style Topics.
 */
function inferArcTopic(ruleId = '', tags = [], text = '') {
  const combined = `${ruleId} ${tags.join(' ')} ${text}`.toLowerCase();

  if (/contrast|color/.test(combined)) return 'Color Contrast';
  if (/image|img|alt|svg|media|video|audio|object|area-alt/.test(combined)) return 'Images & Media';
  if (/heading|h1|h2|landmark|region|banner|main|nav|footer|skip-link|bypass/.test(combined)) {
    return 'Headings & Landmarks';
  }
  if (/form|label|input|select|textarea|autocomplete|fieldset|legend|placeholder/.test(combined)) {
    return 'Forms & Inputs';
  }
  if (/link|button|anchor|target-size|click here/.test(combined)) return 'Links & Buttons';
  if (/tabindex|focus|keyboard|trap|scrollable|accesskey/.test(combined)) return 'Keyboard & Focus';
  if (/aria|role|duplicate-id|nested-interactive|presentation/.test(combined)) return 'ARIA & Semantics';
  return 'Document & Meta';
}

function formatWcagFromTags(tags = []) {
  const wcagNums = tags
    .filter((t) => /^wcag\d{3,4}$/.test(t))
    .map((t) => {
      const digits = t.replace('wcag', '');
      return `${digits[0]}.${digits[1]}.${digits.slice(2)}`;
    });
  if (wcagNums.length > 0) return wcagNums.join(', ');
  const levelTags = tags.filter((t) => t.startsWith('wcag') || t === 'best-practice');
  return levelTags.join(', ') || 'WCAG 2.2';
}

/**
 * Normalize Layer A (axe-core) results into unified issue objects.
 */
function normalizeAxeResults(axeResults) {
  const issues = [];

  const processBucket = (items = [], isIncomplete = false) => {
    for (const item of items) {
      const tags = Array.isArray(item.tags) ? item.tags : [];
      const hasWcagTag = tags.some((t) => t.startsWith('wcag'));
      const classification = isIncomplete
        ? 'Alert'
        : hasWcagTag
          ? 'Error'
          : 'Best Practice';

      const topic = inferArcTopic(item.id, tags, `${item.help} ${item.description}`);
      const wcagCriterion = formatWcagFromTags(tags);
      const wcagLevel = inferWcagLevel(wcagCriterion, tags, classification);

      for (const node of item.nodes || []) {
        const selector = Array.isArray(node.target)
          ? node.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t))).join(' > ')
          : String(node.target || '');

        issues.push({
          engine: 'axe-core',
          ruleId: item.id,
          classification,
          topic,
          wcagCriterion,
          wcagLevel,
          impact: item.impact || 'moderate',
          title: item.help || item.id,
          description: item.description || '',
          fixGuidance: node.failureSummary || item.help || '',
          helpUrl: item.helpUrl || getW3cReferenceUrl(wcagCriterion),
          selector: selector || 'document',
          html: node.html || '',
        });
      }
    }
  };

  processBucket(axeResults.violations, false);
  processBucket(axeResults.incomplete, true);

  return issues;
}

/**
 * Layer B: Inject HTML_CodeSniffer and normalize WCAG2AA Errors & Warnings.
 */
async function runHtmlCodeSniffer(page) {
  try {
    await page.addScriptTag({ path: HTMLCS_BUNDLE_PATH });

    const messages = await page.evaluate(() => {
      return new Promise((resolve) => {
        if (!window.HTMLCS || typeof window.HTMLCS.process !== 'function') {
          resolve([]);
          return;
        }
        window.HTMLCS.process('WCAG2AAA', document, () => {
          function isExposed(el) {
            if (!el || el.nodeType !== 1) return true;
            const tag = el.tagName.toLowerCase();
            if (tag === 'html' || tag === 'head' || tag === 'title' || tag === 'meta' || tag === 'body') {
              return true;
            }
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

          const msgs = (window.HTMLCS.getMessages() || []).filter((m) => isExposed(m.element));
          const errors = msgs.filter((m) => m.type === 1).slice(0, 150);
          const warnings = msgs.filter((m) => m.type === 2).slice(0, 100);
          const mapped = [...errors, ...warnings]
            .map((m) => {
              const el = m.element && m.element.nodeType === 1 ? m.element : null;
              let selector = 'document';
              if (el) {
                if (el.id) {
                  selector = `#${CSS.escape(el.id)}`;
                } else {
                  const tag = el.tagName.toLowerCase();
                  const cls =
                    el.className && typeof el.className === 'string'
                      ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.')
                      : '';
                  selector = `${tag}${cls}`;
                }
              }
              const rawHtml = el?.outerHTML ? el.outerHTML.replace(/\s+/g, ' ').trim() : '';
              return {
                type: m.type,
                code: m.code || '',
                msg: m.msg || '',
                selector,
                html: rawHtml.length > 260 ? rawHtml.slice(0, 260) + '...' : rawHtml,
              };
            });
          resolve(mapped);
        });
      });
    });

    return messages.map((m) => {
      const classification = m.type === 1 ? 'Error' : 'Alert';
      const criterionMatch = m.code.match(/(\d+_\d+_\d+)/);
      const wcagCriterion = criterionMatch ? criterionMatch[1].replace(/_/g, '.') : 'WCAG 2.0 AAA';
      const wcagLevel = inferWcagLevel(wcagCriterion, [], classification);
      const topic = inferArcTopic(m.code, [], m.msg);

      return {
        engine: 'HTMLCS',
        ruleId: m.code.split('.').slice(-2).join('.') || 'HTMLCS',
        classification,
        topic,
        wcagCriterion,
        wcagLevel,
        impact: classification === 'Error' ? 'serious' : 'moderate',
        title: m.msg,
        description: `HTML_CodeSniffer (${m.code})`,
        fixGuidance: m.msg,
        helpUrl: 'https://squizlabs.github.io/HTML_CodeSniffer/Standards/WCAG2/',
        selector: m.selector,
        html: m.html,
      };
    });
  } catch {
    return [];
  }
}

async function auditSinglePage(browser, url, viewport) {
  const page = await browser.newPage();
  const scanTimestamp = new Date().toISOString();
  const startTime = Date.now();

  try {
    await page.setViewport({
      width: viewport.width,
      height: viewport.height,
      isMobile: viewport.isMobile,
      hasTouch: viewport.hasTouch,
    });

    await page.setUserAgent(
      viewport.isMobile
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
        : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
    );

    let response = null;
    try {
      response = await page.goto(url, { waitUntil: 'load', timeout: 25000 });
    } catch (navErr) {
      if (navErr.name === 'TimeoutError' || navErr.message.includes('timeout')) {
        response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
      } else {
        throw navErr;
      }
    }
    // Allow brief client-side hydration/XHR settle without blocking 45s on background trackers
    await page.waitForNetworkIdle({ idleTime: 500, timeout: 3000 }).catch(() => {});

    const loadTimeMs = Date.now() - startTime;
    const httpStatus = response ? response.status() : null;
    const title = await page.title().catch(() => '');

    // Layer A: axe-core
    const axeResults = await new AxePuppeteer(page).withTags(WCAG_TAGS).analyze();
    const axeIssues = normalizeAxeResults(axeResults);
    const passesCount = Array.isArray(axeResults.passes) ? axeResults.passes.length : 0;

    // Layer B: HTML_CodeSniffer
    const htmlcsIssues = await runHtmlCodeSniffer(page);

    // Layer C: Custom Structural & Keyboard Checks + DOM Outline
    const customAudit = await runCustomChecks(page);

    const rawIssues = [...axeIssues, ...htmlcsIssues, ...customAudit.issues];

    // Deduplicate cross-engine findings for the exact same element & WCAG criterion
    const dedupMap = new Map();
    const classRank = { Error: 0, Alert: 1, 'Best Practice': 2 };
    const engineRank = { 'axe-core': 0, Structural: 1, HTMLCS: 2 };
    const levelRank = { A: 0, AA: 1, AAA: 2, 'Best Practice': 3 };
    const impactRank = { critical: 0, serious: 1, moderate: 2, minor: 3 };

    const issues = [];
    for (const issue of rawIssues) {
      const scMatch = String(issue.wcagCriterion || '').match(/(\d+\.\d+\.\d+)/);
      const sel = (issue.selector || '').trim();
      if (scMatch && sel && sel !== 'document' && sel !== 'html' && sel !== 'body') {
        const key = `${scMatch[1]}::${sel}`;
        const existingIdx = dedupMap.get(key);
        if (existingIdx !== undefined) {
          const existing = issues[existingIdx];
          const newBetter =
            (classRank[issue.classification] ?? 9) < (classRank[existing.classification] ?? 9) ||
            ((classRank[issue.classification] ?? 9) === (classRank[existing.classification] ?? 9) &&
              (engineRank[issue.engine] ?? 9) < (engineRank[existing.engine] ?? 9));
          if (newBetter) {
            issues[existingIdx] = issue;
          }
          continue;
        }
        dedupMap.set(key, issues.length);
      }
      issues.push(issue);
    }

    // Sort Errors first, then Alerts, then Best Practices; within each, A -> AA -> AAA, then impact
    issues.sort((a, b) => {
      const cDiff = (classRank[a.classification] ?? 9) - (classRank[b.classification] ?? 9);
      if (cDiff !== 0) return cDiff;
      const lDiff = (levelRank[a.wcagLevel] ?? 9) - (levelRank[b.wcagLevel] ?? 9);
      if (lDiff !== 0) return lDiff;
      return (impactRank[a.impact] ?? 9) - (impactRank[b.impact] ?? 9);
    });

    const classificationCounts = { Error: 0, Alert: 0, 'Best Practice': 0 };
    const topicCounts = {};
    const engineCounts = { 'axe-core': 0, HTMLCS: 0, Structural: 0 };
    const levelCounts = { A: 0, AA: 0, AAA: 0, 'Best Practice': 0 };

    for (const issue of issues) {
      classificationCounts[issue.classification] = (classificationCounts[issue.classification] || 0) + 1;
      topicCounts[issue.topic] = (topicCounts[issue.topic] || 0) + 1;
      engineCounts[issue.engine] = (engineCounts[issue.engine] || 0) + 1;
      const lvl = issue.wcagLevel || 'AA';
      levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
    }

    return {
      url,
      title: title || url,
      viewport: viewport.name,
      viewportLabel: viewport.label,
      httpStatus,
      loadTimeMs,
      timestamp: scanTimestamp,
      error: null,
      counts: {
        totalIssues: issues.length,
        errors: classificationCounts.Error,
        alerts: classificationCounts.Alert,
        bestPractices: classificationCounts['Best Practice'],
        passes: passesCount,
        byTopic: topicCounts,
        byEngine: engineCounts,
        byLevel: levelCounts,
      },
      domOutline: {
        headingTree: customAudit.headingTree,
        landmarks: customAudit.landmarks,
      },
      issues,
    };
  } catch (err) {
    return {
      url,
      title: url,
      viewport: viewport.name,
      viewportLabel: viewport.label,
      httpStatus: null,
      loadTimeMs: Date.now() - startTime,
      timestamp: scanTimestamp,
      error: err.message || 'Failed to audit page',
      counts: {
        totalIssues: 0,
        errors: 0,
        alerts: 0,
        bestPractices: 0,
        passes: 0,
        byTopic: {},
        byEngine: { 'axe-core': 0, HTMLCS: 0, Structural: 0 },
      },
      domOutline: { headingTree: [], landmarks: [] },
      issues: [],
    };
  } finally {
    await page.close().catch(() => {});
  }
}

export function buildReportSummary(pages) {
  const totalPages = pages.length;
  const errorPages = pages.filter((p) => Boolean(p.error)).length;
  const auditedPages = pages.filter((p) => !p.error);
  const cleanPages = auditedPages.filter((p) => p.counts.errors === 0).length;

  let totalErrors = 0;
  let totalAlerts = 0;
  let totalBestPractices = 0;
  let totalPasses = 0;

  const topicTotals = {};
  for (const t of ARC_TOPICS) topicTotals[t] = 0;

  const engineTotals = { 'axe-core': 0, HTMLCS: 0, Structural: 0 };
  const levelTotals = { A: 0, AA: 0, AAA: 0, 'Best Practice': 0 };
  const errorLevels = { A: 0, AA: 0, AAA: 0 };
  const snippetMap = new Map();

  for (const page of auditedPages) {
    totalErrors += page.counts.errors;
    totalAlerts += page.counts.alerts;
    totalBestPractices += page.counts.bestPractices;
    totalPasses += page.counts.passes;

    for (const issue of page.issues || []) {
      topicTotals[issue.topic] = (topicTotals[issue.topic] || 0) + 1;
      engineTotals[issue.engine] = (engineTotals[issue.engine] || 0) + 1;
      const lvl = issue.wcagLevel || 'AA';
      levelTotals[lvl] = (levelTotals[lvl] || 0) + 1;
      if (issue.classification === 'Error' && errorLevels[lvl] !== undefined) {
        errorLevels[lvl] += 1;
      }

      if (issue.classification === 'Error' || issue.classification === 'Alert') {
        const normHtml = (issue.html || '').trim();
        const normSel = (issue.selector || '').trim();
        if (!normHtml && !normSel) continue;
        const key = `${issue.ruleId}::${normHtml || normSel}`;
        const existing = snippetMap.get(key) || {
          ruleId: issue.ruleId,
          engine: issue.engine,
          classification: issue.classification,
          topic: issue.topic,
          html: normHtml,
          selector: normSel,
          affectedPages: new Set(),
          occurrences: 0,
        };
        existing.affectedPages.add(page.url);
        existing.occurrences += 1;
        snippetMap.set(key, existing);
      }
    }
  }

  // Health Score (0-100%)
  const weightedPenalty = totalErrors * 3 + totalAlerts * 1 + totalBestPractices * 0.5;
  const healthScore =
    totalPasses + weightedPenalty === 0
      ? auditedPages.length > 0
        ? 100
        : 0
      : Math.max(0, Math.min(100, Math.round((totalPasses / (totalPasses + weightedPenalty)) * 100)));

  const recurringSnippets = Array.from(snippetMap.values())
    .map((entry) => ({
      ruleId: entry.ruleId,
      engine: entry.engine,
      classification: entry.classification,
      topic: entry.topic,
      html: entry.html,
      selector: entry.selector,
      pagesCount: entry.affectedPages.size,
      occurrences: entry.occurrences,
    }))
    .filter((entry) => entry.pagesCount > 1)
    .sort((a, b) => b.pagesCount - a.pagesCount || b.occurrences - a.occurrences)
    .slice(0, 30);

  return {
    healthScore,
    totalPages,
    auditedPages: auditedPages.length,
    cleanPages,
    errorPages,
    totalErrors,
    totalAlerts,
    totalBestPractices,
    totalPasses,
    topicTotals,
    engineTotals,
    levelTotals,
    errorLevels,
    recurringSnippets,
  };
}

function mergeViewportResults(vpResults, viewportMode) {
  if (vpResults.length === 1) {
    const single = vpResults[0];
    single.issues = (single.issues || []).map((iss) => ({ ...iss, viewport: single.viewport }));
    return single;
  }

  const primary = vpResults.find((r) => !r.error) || vpResults[0];
  const classRank = { Error: 0, Alert: 1, 'Best Practice': 2 };
  const levelRank = { A: 0, AA: 1, AAA: 2, 'Best Practice': 3 };
  const impactRank = { critical: 0, serious: 1, moderate: 2, minor: 3 };

  const mergedMap = new Map();
  const mergedIssues = [];

  for (const res of vpResults) {
    if (res.error) continue;
    for (const iss of res.issues || []) {
      const key = `${iss.ruleId}::${(iss.selector || '').trim()}::${iss.title}`;
      const existing = mergedMap.get(key);
      if (existing) {
        if (!existing.viewport.includes(res.viewport)) {
          existing.viewport = `${existing.viewport} + ${res.viewport}`;
        }
      } else {
        const clone = { ...iss, viewport: res.viewport };
        mergedMap.set(key, clone);
        mergedIssues.push(clone);
      }
    }
  }

  mergedIssues.sort((a, b) => {
    const cDiff = (classRank[a.classification] ?? 9) - (classRank[b.classification] ?? 9);
    if (cDiff !== 0) return cDiff;
    const lDiff = (levelRank[a.wcagLevel] ?? 9) - (levelRank[b.wcagLevel] ?? 9);
    if (lDiff !== 0) return lDiff;
    return (impactRank[a.impact] ?? 9) - (impactRank[b.impact] ?? 9);
  });

  const classificationCounts = { Error: 0, Alert: 0, 'Best Practice': 0 };
  const topicCounts = {};
  const engineCounts = { 'axe-core': 0, HTMLCS: 0, Structural: 0 };
  const levelCounts = { A: 0, AA: 0, AAA: 0, 'Best Practice': 0 };

  for (const issue of mergedIssues) {
    classificationCounts[issue.classification] = (classificationCounts[issue.classification] || 0) + 1;
    topicCounts[issue.topic] = (topicCounts[issue.topic] || 0) + 1;
    engineCounts[issue.engine] = (engineCounts[issue.engine] || 0) + 1;
    const lvl = issue.wcagLevel || 'AA';
    levelCounts[lvl] = (levelCounts[lvl] || 0) + 1;
  }

  const totalPasses = vpResults.reduce((sum, r) => sum + (r.counts?.passes || 0), 0);
  const allErrored = vpResults.every((r) => Boolean(r.error));

  return {
    url: primary.url,
    title: primary.title,
    viewport: 'desktop + tablet + mobile',
    viewportLabel: 'Desktop (1280×800) + Tablet (768×1024) + Mobile (375×812)',
    httpStatus: primary.httpStatus,
    loadTimeMs: Math.max(...vpResults.map((r) => r.loadTimeMs || 0)),
    timestamp: primary.timestamp,
    error: allErrored ? primary.error : null,
    counts: {
      totalIssues: mergedIssues.length,
      errors: classificationCounts.Error,
      alerts: classificationCounts.Alert,
      bestPractices: classificationCounts['Best Practice'],
      passes: totalPasses,
      byTopic: topicCounts,
      byEngine: engineCounts,
      byLevel: levelCounts,
    },
    domOutline: primary.domOutline || { headingTree: [], landmarks: [] },
    issues: mergedIssues,
  };
}

function getSelectedViewports() {
  return [VIEWPORTS.desktop, VIEWPORTS.tablet, VIEWPORTS.mobile];
}

async function launchAuditBrowser() {
  return puppeteer.launch({
    headless: true,
    timeout: 60000,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  });
}

export async function recrawlSingleUrl(url, viewportMode = 'all') {
  const selectedViewports = getSelectedViewports();
  const browser = await launchAuditBrowser();

  try {
    const vpResults = await Promise.all(
      selectedViewports.map((vp) => auditSinglePage(browser, url, vp))
    );
    const merged = mergeViewportResults(vpResults, viewportMode);
    merged.recrawledAt = new Date().toISOString();
    return merged;
  } finally {
    await browser.close().catch(() => {});
  }
}

export async function runAudit({
  scanId,
  sitemapUrl = DEFAULT_SITEMAP_URL,
  viewportMode = 'all',
  onProgress,
  signal,
}) {
  const startedAt = new Date().toISOString();
  const startMs = Date.now();

  const emit = (payload) => {
    if (onProgress) {
      onProgress({ scanId, ...payload });
    }
  };

  emit({
    status: 'discovering',
    currentIndex: 0,
    totalUrls: 0,
    currentUrl: sitemapUrl,
    message: `Discovering URLs from ${sitemapUrl}...`,
  });

  const { resolvedSitemapUrl, urls } = await discoverUrlsFromSitemap(sitemapUrl, (evt) => {
    emit({
      status: 'discovering',
      currentIndex: 0,
      totalUrls: 0,
      currentUrl: evt.currentUrl,
      message: evt.message,
    });
  });

  if (urls.length === 0) {
    throw new Error(`No URLs discovered in sitemap: ${resolvedSitemapUrl}`);
  }

  const selectedViewports = getSelectedViewports();

  const totalUrls = urls.length;
  emit({
    status: 'starting',
    currentIndex: 0,
    totalUrls,
    uniqueUrls: totalUrls,
    currentUrl: urls[0],
    message: `Discovered ${totalUrls} unique URLs (${selectedViewports.map((v) => v.name).join(' + ')}). Launching multi-engine runner...`,
  });

  const browser = await launchAuditBrowser();

  const pages = new Array(totalUrls);
  const urlConcurrency = Math.min(3, totalUrls);
  let nextIndex = 0;
  let completedCount = 0;

  try {
    const runWorker = async () => {
      while (true) {
        if (signal?.aborted) {
          throw new Error('Scan cancelled by user');
        }
        const idx = nextIndex++;
        if (idx >= totalUrls) break;

        const url = urls[idx];
        const vpResults = await Promise.all(
          selectedViewports.map((vp) => auditSinglePage(browser, url, vp))
        );
        if (signal?.aborted) {
          throw new Error('Scan cancelled by user');
        }

        pages[idx] = mergeViewportResults(vpResults, viewportMode);
        completedCount += 1;
        emit({
          status: 'scanning',
          currentIndex: completedCount,
          totalUrls,
          uniqueUrls: totalUrls,
          currentUrl: url,
          viewport: viewportMode,
          message: `Auditing (${completedCount}/${totalUrls}) [${viewportMode}]: ${url}`,
        });
      }
    };

    await Promise.all(Array.from({ length: urlConcurrency }, () => runWorker()));
  } finally {
    await browser.close().catch(() => {});
  }

  const completedAt = new Date().toISOString();
  const durationMs = Date.now() - startMs;
  const summary = buildReportSummary(pages);

  return {
    scanId,
    sitemapUrl,
    resolvedSitemapUrl,
    viewportMode,
    startedAt,
    completedAt,
    durationMs,
    uniqueUrlsCount: urls.length,
    summary,
    pages,
  };
}
