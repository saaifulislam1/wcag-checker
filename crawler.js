import puppeteer from 'puppeteer';
import { AxePuppeteer } from '@axe-core/puppeteer';
import { XMLParser } from 'fast-xml-parser';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCustomChecks } from './custom-checks.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const HTMLCS_BUNDLE_PATH = path.join(__dirname, 'node_modules', 'html_codesniffer', 'build', 'HTMLCS.js');

export const DEFAULT_SITEMAP_URL = 'https://www.therapcanada.ca/sitemap_index.xml';

export const WCAG_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22aa',
  'best-practice',
];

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
          impact: item.impact || 'moderate',
          title: item.help || item.id,
          description: item.description || '',
          fixGuidance: node.failureSummary || item.help || '',
          helpUrl: item.helpUrl || '',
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
        window.HTMLCS.process('WCAG2AA', document, () => {
          const msgs = window.HTMLCS.getMessages() || [];
          const mapped = msgs
            .filter((m) => m.type === 1 || m.type === 2) // 1 = Error, 2 = Warning (Alert)
            .slice(0, 150) // Cap extreme noise per page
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
      const wcagCriterion = criterionMatch ? criterionMatch[1].replace(/_/g, '.') : 'WCAG 2.0 AA';
      const topic = inferArcTopic(m.code, [], m.msg);

      return {
        engine: 'HTMLCS',
        ruleId: m.code.split('.').slice(-2).join('.') || 'HTMLCS',
        classification,
        topic,
        wcagCriterion,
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
      response = await page.goto(url, { waitUntil: 'networkidle2', timeout: 45000 });
    } catch (navErr) {
      if (navErr.name === 'TimeoutError' || navErr.message.includes('timeout')) {
        response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      } else {
        throw navErr;
      }
    }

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

    const issues = [...axeIssues, ...htmlcsIssues, ...customAudit.issues];

    const classificationCounts = { Error: 0, Alert: 0, 'Best Practice': 0 };
    const topicCounts = {};
    const engineCounts = { 'axe-core': 0, HTMLCS: 0, Structural: 0 };

    for (const issue of issues) {
      classificationCounts[issue.classification] = (classificationCounts[issue.classification] || 0) + 1;
      topicCounts[issue.topic] = (topicCounts[issue.topic] || 0) + 1;
      engineCounts[issue.engine] = (engineCounts[issue.engine] || 0) + 1;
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
  const snippetMap = new Map();

  for (const page of auditedPages) {
    totalErrors += page.counts.errors;
    totalAlerts += page.counts.alerts;
    totalBestPractices += page.counts.bestPractices;
    totalPasses += page.counts.passes;

    for (const issue of page.issues || []) {
      topicTotals[issue.topic] = (topicTotals[issue.topic] || 0) + 1;
      engineTotals[issue.engine] = (engineTotals[issue.engine] || 0) + 1;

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
    recurringSnippets,
  };
}

export async function runAudit({
  scanId,
  sitemapUrl = DEFAULT_SITEMAP_URL,
  viewportMode = 'desktop',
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

  const selectedViewports =
    viewportMode === 'both'
      ? [VIEWPORTS.desktop, VIEWPORTS.mobile]
      : viewportMode === 'mobile'
        ? [VIEWPORTS.mobile]
        : [VIEWPORTS.desktop];

  const tasks = [];
  for (const url of urls) {
    for (const vp of selectedViewports) {
      tasks.push({ url, viewport: vp });
    }
  }

  const totalTasks = tasks.length;
  emit({
    status: 'starting',
    currentIndex: 0,
    totalUrls: totalTasks,
    uniqueUrls: urls.length,
    currentUrl: urls[0],
    message: `Discovered ${urls.length} unique URLs (${totalTasks} audit tasks). Launching multi-engine runner...`,
  });

  const browser = await puppeteer.launch({
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
    ],
  });

  const pages = [];

  try {
    for (let i = 0; i < tasks.length; i++) {
      if (signal?.aborted) {
        throw new Error('Scan cancelled by user');
      }

      const task = tasks[i];
      emit({
        status: 'scanning',
        currentIndex: i + 1,
        totalUrls: totalTasks,
        uniqueUrls: urls.length,
        currentUrl: task.url,
        viewport: task.viewport.name,
        message: `Auditing (${i + 1}/${totalTasks}) [${task.viewport.name}]: ${task.url}`,
      });

      const pageResult = await auditSinglePage(browser, task.url, task.viewport);
      pages.push(pageResult);
    }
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
