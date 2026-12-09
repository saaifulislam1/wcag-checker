const ARC_TOPICS = [
  'Color Contrast',
  'Headings & Landmarks',
  'Images & Media',
  'Forms & Inputs',
  'Links & Buttons',
  'Keyboard & Focus',
  'ARIA & Semantics',
  'Document & Meta',
];

const state = {
  currentReport: null,
  currentScanId: null,
  eventSource: null,
  activeView: 'new-audit',
  selectedPageIndex: 0,
  filterClassification: 'all',
  selectedLevel: 'all',
  filterTopic: 'all',
  recrawlingPageIndex: null,
};

const el = {
  scanForm: document.getElementById('scanForm'),
  sitemapUrl: document.getElementById('sitemapUrl'),
  startAuditBtn: document.getElementById('startAuditBtn'),
  cancelAuditBtn: document.getElementById('cancelAuditBtn'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),

  progressContainer: document.getElementById('progressContainer'),
  progressStatusText: document.getElementById('progressStatusText'),
  progressCountText: document.getElementById('progressCountText'),
  progressBarTrack: document.getElementById('progressBarTrack'),
  progressBarFill: document.getElementById('progressBarFill'),
  progressUrlText: document.getElementById('progressUrlText'),

  tabNewAudit: document.getElementById('tabNewAudit'),
  tabReports: document.getElementById('tabReports'),
  reportsCountBadge: document.getElementById('reportsCountBadge'),
  tabInspector: document.getElementById('tabInspector'),
  reportActionsGroup: document.getElementById('reportActionsGroup'),
  reportMetaBadge: document.getElementById('reportMetaBadge'),
  viewNewAudit: document.getElementById('viewNewAudit'),
  viewReports: document.getElementById('viewReports'),
  savedReportsTableBody: document.getElementById('savedReportsTableBody'),
  viewInspector: document.getElementById('viewInspector'),

  sidebarSearchInput: document.getElementById('sidebarSearchInput'),
  sidebarDomainHeading: document.getElementById('sidebarDomainHeading'),
  errorsOnlyToggle: document.getElementById('errorsOnlyToggle'),
  sidebarPageCount: document.getElementById('sidebarPageCount'),
  sidebarPageList: document.getElementById('sidebarPageList'),
  inspectorPageHeader: document.getElementById('inspectorPageHeader'),

  inspectorIssuesList: document.getElementById('inspectorIssuesList'),

  toast: document.getElementById('toast'),
};

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function highlightHtmlSnippet(rawHtml) {
  const escaped = escapeHtml(rawHtml || 'N/A');
  return escaped.replace(
    /(&lt;\/?[a-zA-Z0-9-]+)([\s\S]*?)(\/?&gt;)/g,
    (_m, openTag, attrs, closeTag) => {
      const coloredAttrs = attrs.replace(
        /([a-zA-Z0-9-:]+)(=)(&quot;.*?&quot;)/g,
        '<span class="syn-attr">$1</span>$2<span class="syn-val">$3</span>'
      );
      return `<span class="syn-tag">${openTag}</span>${coloredAttrs}<span class="syn-tag">${closeTag}</span>`;
    }
  );
}

function showToast(message) {
  el.toast.textContent = message;
  el.toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    el.toast.classList.add('hidden');
  }, 2400);
}

async function copyToClipboard(text, label = 'Text') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} copied to clipboard`);
  } catch {
    showToast('Clipboard copy failed');
  }
}

function classificationBadgeClass(cls) {
  if (cls === 'Error') return 'cls-error';
  if (cls === 'Alert') return 'cls-alert';
  return 'cls-bp';
}

function engineBadgeClass(engine) {
  if (engine === 'axe-core') return 'eng-axe';
  if (engine === 'HTMLCS') return 'eng-htmlcs';
  return 'eng-structural';
}

function inferIssueLevel(issue) {
  if (issue.wcagLevel) return issue.wcagLevel;
  const crit = String(issue.wcagCriterion || '');
  if (/\(AAA\)|wcag2\d?aaa/i.test(crit)) return 'AAA';
  if (/\(AA\)|wcag2\d?aa/i.test(crit)) return 'AA';
  if (/\(A\)|wcag2\d?a/i.test(crit)) return 'A';
  if (issue.classification === 'Best Practice' || /best-practice/i.test(crit)) return 'Best Practice';
  return 'AA';
}

const WCAG_UNDERSTANDING_SLUGS = {
  '1.1.1': 'non-text-content',
  '1.2.1': 'audio-only-and-video-only-prerecorded',
  '1.2.2': 'captions-prerecorded',
  '1.2.3': 'audio-description-or-media-alternative-prerecorded',
  '1.2.4': 'captions-live',
  '1.2.5': 'audio-description-prerecorded',
  '1.2.6': 'sign-language-prerecorded',
  '1.2.7': 'extended-audio-description-prerecorded',
  '1.2.8': 'media-alternative-prerecorded',
  '1.2.9': 'audio-only-live',
  '1.3.1': 'info-and-relationships',
  '1.3.2': 'meaningful-sequence',
  '1.3.3': 'sensory-characteristics',
  '1.3.4': 'orientation',
  '1.3.5': 'identify-input-purpose',
  '1.3.6': 'identify-purpose',
  '1.4.1': 'use-of-color',
  '1.4.2': 'audio-control',
  '1.4.3': 'contrast-minimum',
  '1.4.4': 'resize-text',
  '1.4.5': 'images-of-text',
  '1.4.6': 'contrast-enhanced',
  '1.4.7': 'low-or-no-background-audio',
  '1.4.8': 'visual-presentation',
  '1.4.9': 'images-of-text-no-exception',
  '1.4.10': 'reflow',
  '1.4.11': 'non-text-contrast',
  '1.4.12': 'text-spacing',
  '1.4.13': 'content-on-hover-or-focus',
  '2.1.1': 'keyboard',
  '2.1.2': 'no-keyboard-trap',
  '2.1.3': 'keyboard-no-exception',
  '2.1.4': 'character-key-shortcuts',
  '2.2.1': 'timing-adjustable',
  '2.2.2': 'pause-stop-hide',
  '2.2.3': 'no-timing',
  '2.2.4': 'interruptions',
  '2.2.5': 're-authenticating',
  '2.2.6': 'timeouts',
  '2.3.1': 'three-flashes-or-below-threshold',
  '2.3.2': 'three-flashes',
  '2.3.3': 'animation-from-interactions',
  '2.4.1': 'bypass-blocks',
  '2.4.2': 'page-titled',
  '2.4.3': 'focus-order',
  '2.4.4': 'link-purpose-in-context',
  '2.4.5': 'multiple-ways',
  '2.4.6': 'headings-and-labels',
  '2.4.7': 'focus-visible',
  '2.4.8': 'location',
  '2.4.9': 'link-purpose-link-only',
  '2.4.10': 'section-headings',
  '2.4.11': 'focus-not-obscured-minimum',
  '2.4.12': 'focus-not-obscured-enhanced',
  '2.4.13': 'focus-appearance',
  '2.5.1': 'pointer-gestures',
  '2.5.2': 'pointer-cancellation',
  '2.5.3': 'label-in-name',
  '2.5.4': 'motion-actuation',
  '2.5.5': 'target-size-enhanced',
  '2.5.6': 'concurrent-input-mechanisms',
  '2.5.7': 'dragging-movements',
  '2.5.8': 'target-size-minimum',
  '3.1.1': 'language-of-page',
  '3.1.2': 'language-of-parts',
  '3.1.3': 'unusual-words',
  '3.1.4': 'abbreviations',
  '3.1.5': 'reading-level',
  '3.1.6': 'pronunciation',
  '3.2.1': 'on-focus',
  '3.2.2': 'on-input',
  '3.2.3': 'consistent-navigation',
  '3.2.4': 'consistent-identification',
  '3.2.5': 'change-on-request',
  '3.2.6': 'consistent-help',
  '3.3.1': 'error-identification',
  '3.3.2': 'labels-or-instructions',
  '3.3.3': 'error-suggestion',
  '3.3.4': 'error-prevention-legal-financial-data',
  '3.3.5': 'help',
  '3.3.6': 'error-prevention-all',
  '3.3.7': 'redundant-entry',
  '3.3.8': 'accessible-authentication-minimum',
  '3.3.9': 'accessible-authentication-enhanced',
  '4.1.1': 'parsing',
  '4.1.2': 'name-role-value',
  '4.1.3': 'status-messages',
};

function getW3cReferenceUrl(wcagCriterion) {
  const match = String(wcagCriterion || '').match(/\b(\d+\.\d+\.\d+)\b/);
  if (match) {
    const slug = WCAG_UNDERSTANDING_SLUGS[match[1]];
    if (slug) {
      return `https://www.w3.org/WAI/WCAG22/Understanding/${slug}.html`;
    }
  }
  return 'https://www.w3.org/WAI/WCAG22/quickref/';
}

function getIssueReferences(issue) {
  const w3cUrl = getW3cReferenceUrl(issue.wcagCriterion);
  const rawHelp = String(issue.helpUrl || '').trim();
  const engineDocUrl = rawHelp && rawHelp !== 'https://www.w3.org/' ? rawHelp : w3cUrl;
  return { engineDocUrl, w3cUrl };
}

function matchesInspectorFilters(issue) {
  if (issue.classification !== 'Error') return false;
  if (state.selectedLevel === 'all') return true;
  return inferIssueLevel(issue) === state.selectedLevel;
}

function sortIssuesErrorsFirst(issues) {
  const classRank = { Error: 0, Alert: 1, 'Best Practice': 2 };
  const levelRank = { A: 0, AA: 1, AAA: 2, 'Best Practice': 3 };
  const impactRank = { critical: 0, serious: 1, moderate: 2, minor: 3 };
  return [...issues].sort((a, b) => {
    const cDiff = (classRank[a.classification] ?? 9) - (classRank[b.classification] ?? 9);
    if (cDiff !== 0) return cDiff;
    const lDiff = (levelRank[inferIssueLevel(a)] ?? 9) - (levelRank[inferIssueLevel(b)] ?? 9);
    if (lDiff !== 0) return lDiff;
    return (impactRank[a.impact] ?? 9) - (impactRank[b.impact] ?? 9);
  });
}

function syncUrlHash() {
  const params = new URLSearchParams();
  params.set('view', state.activeView);
  if (state.activeView === 'inspector' && state.currentReport?.scanId) {
    params.set('scanId', state.currentReport.scanId);
    params.set('page', String(state.selectedPageIndex));
  }
  const nextHash = `#${params.toString()}`;
  if (window.location.hash !== nextHash) {
    history.replaceState(null, '', nextHash);
  }
}

function switchView(viewName) {
  if (viewName === 'inspector' && !state.currentReport) {
    viewName = 'reports';
  }
  state.activeView = viewName;

  const isViewingReport = viewName === 'inspector';
  el.tabInspector.classList.toggle('hidden', !isViewingReport);
  el.reportActionsGroup.classList.toggle('hidden', !isViewingReport);

  el.tabNewAudit.classList.toggle('active', viewName === 'new-audit');
  el.tabReports.classList.toggle('active', viewName === 'reports');
  el.tabInspector.classList.toggle('active', viewName === 'inspector');

  el.viewNewAudit.classList.toggle('hidden', viewName !== 'new-audit');
  el.viewReports.classList.toggle('hidden', viewName !== 'reports');
  el.viewInspector.classList.toggle('hidden', viewName !== 'inspector');

  syncUrlHash();
}

function setScanningUI(isScanning) {
  el.startAuditBtn.disabled = isScanning;
  el.startAuditBtn.textContent = isScanning ? 'Auditing...' : 'Start Full Audit';
  document.querySelectorAll('.quick-audit-btn').forEach((btn) => {
    btn.disabled = isScanning;
  });
  el.cancelAuditBtn.classList.toggle('hidden', !isScanning);
  el.progressContainer.classList.toggle('hidden', !isScanning);
}

async function fetchSavedReports() {
  try {
    const res = await fetch('/api/reports');
    const data = await res.json();
    const reports = data.reports || [];

    el.reportsCountBadge.textContent = String(reports.length);

    if (reports.length === 0) {
      el.savedReportsTableBody.innerHTML = '<tr><td colspan="9">No saved reports yet. Start a new audit to generate one.</td></tr>';
      return;
    }

    el.savedReportsTableBody.innerHTML = reports
      .map((rep) => {
        const siteLabel =
          rep.siteName ||
          (() => {
            try {
              return new URL(rep.sitemapUrl).hostname.replace(/^www\./i, '');
            } catch {
              return rep.scanId;
            }
          })();
        const dateStr = rep.completedAt ? new Date(rep.completedAt).toLocaleString() : rep.scanId;
        const pagesCount = rep.summary?.totalPages ?? 0;
        const score = rep.summary?.healthScore ?? '--';
        const errors = rep.summary?.totalErrors ?? 0;
        const errLevels = rep.summary?.errorLevels || { A: 0, AA: 0, AAA: 0 };
        const isLoaded = state.currentReport?.scanId === rep.scanId;

        return `
          <tr>
            <td><strong>${escapeHtml(siteLabel)}</strong></td>
            <td>${escapeHtml(dateStr)}</td>
            <td>${pagesCount}</td>
            <td>${score}%</td>
            <td><span class="badge ${errors > 0 ? 'cls-error' : 'cls-clean'}">${errors}</span></td>
            <td><span class="badge topic-badge">${errLevels.A ?? 0}</span></td>
            <td><span class="badge topic-badge">${errLevels.AA ?? 0}</span></td>
            <td><span class="badge topic-badge">${errLevels.AAA ?? 0}</span></td>
            <td>
              <button type="button" class="btn ${isLoaded ? 'btn-secondary' : 'btn-primary'} btn-sm open-report-btn" data-scan-id="${escapeHtml(rep.scanId)}">
                ${isLoaded ? 'Viewing' : 'Open Report'}
              </button>
            </td>
          </tr>
        `;
      })
      .join('');
  } catch (err) {
    console.error('Failed to load saved reports:', err);
  }
}

async function loadReport(scanId, targetView = 'inspector', targetPageIndex = 0) {
  if (!scanId) return;
  try {
    const res = await fetch(`/api/reports/${encodeURIComponent(scanId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const report = await res.json();
    state.currentReport = report;
    const totalPages = report.pages?.length || 0;
    const parsedIdx = Number.isInteger(targetPageIndex) ? targetPageIndex : 0;
    state.selectedPageIndex = totalPages > 0 ? Math.max(0, Math.min(parsedIdx, totalPages - 1)) : 0;
    state.filterClassification = 'all';
    state.selectedLevel = 'all';
    state.filterTopic = 'all';

    el.tabInspector.classList.remove('hidden');
    el.reportActionsGroup.classList.remove('hidden');
    el.exportJsonBtn.disabled = false;
    el.exportCsvBtn.disabled = false;

    state.activeView = targetView;
    renderReport();
    fetchSavedReports();
    return true;
  } catch (err) {
    showToast(`Failed to load report: ${err.message}`);
    return false;
  }
}

function getReportSiteLabel(report) {
  if (!report) return '';
  if (report.siteName) return report.siteName;
  try {
    return new URL(report.sitemapUrl).hostname.replace(/^www\./i, '');
  } catch {
    return '';
  }
}

function renderReport() {
  const report = state.currentReport;
  if (!report) return;

  const completedStr = report.completedAt ? new Date(report.completedAt).toLocaleString() : '';
  el.reportMetaBadge.textContent = completedStr;

  renderInspectorSidebar();
  renderInspectorPage();
  switchView(state.activeView);
}

function getFilteredErrorCount(page) {
  return (page.issues || []).filter(matchesInspectorFilters).length;
}

function getRelativeUrl(rawUrl) {
  if (!rawUrl) return '/';
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.pathname || '/'}${parsed.search}${parsed.hash}`;
  } catch {
    return rawUrl;
  }
}

function renderInspectorSidebar() {
  const report = state.currentReport;
  if (!report) return;

  if (el.sidebarDomainHeading) {
    el.sidebarDomainHeading.textContent = getReportSiteLabel(report);
  }

  const query = el.sidebarSearchInput.value.trim().toLowerCase();
  const errorsOnly = el.errorsOnlyToggle.checked;

  const allPages = report.pages || [];
  const items = allPages
    .map((page, idx) => ({ page, idx, errCount: getFilteredErrorCount(page) }))
    .filter(({ page, errCount }) => {
      if (errorsOnly && errCount === 0 && !page.error) return false;
      if (!query) return true;
      return (
        (page.url || '').toLowerCase().includes(query) ||
        (page.title || '').toLowerCase().includes(query)
      );
    });

  if (el.sidebarPageCount) {
    el.sidebarPageCount.textContent = `Showing ${items.length} of ${allPages.length} page${allPages.length === 1 ? '' : 's'}`;
  }

  if (items.length === 0) {
    el.sidebarPageList.innerHTML = '<li class="sidebar-page-item">No pages match filter.</li>';
    return;
  }

  el.sidebarPageList.innerHTML = items
    .map(({ page, idx, errCount }) => {
      const badgeClass = page.error ? 'cls-error' : errCount > 0 ? 'cls-error' : 'cls-clean';
      const badgeLabel = page.error ? 'ERR' : `${errCount} err`;
      const activeClass = idx === state.selectedPageIndex ? 'active' : '';

      const relativeUrl = getRelativeUrl(page.url);

      return `
        <li class="sidebar-page-item ${activeClass}" data-page-idx="${idx}" tabindex="0">
          <div class="sidebar-item-top">
            <span style="overflow-wrap:anywhere;">${escapeHtml(relativeUrl)}</span>
            <span class="badge ${badgeClass}">${badgeLabel}</span>
          </div>
          <div class="sidebar-item-url">${escapeHtml(page.url)}</div>
        </li>
      `;
    })
    .join('');
}

function renderInspectorPage() {
  const report = state.currentReport;
  if (!report || !report.pages?.[state.selectedPageIndex]) return;

  const page = report.pages[state.selectedPageIndex];
  const issues = page.issues || [];

  const sortedErrors = sortIssuesErrorsFirst(issues).filter((i) => i.classification === 'Error');
  const filteredIssues = sortedErrors.filter(matchesInspectorFilters);

  const levelCounts = { A: 0, AA: 0, AAA: 0 };
  for (const iss of sortedErrors) {
    const lvl = inferIssueLevel(iss);
    if (levelCounts[lvl] !== undefined) levelCounts[lvl] += 1;
  }

  el.inspectorPageHeader.innerHTML = `
    <div class="inspector-header-top">
      <div>
        <h2>${escapeHtml(page.title || page.url)}</h2>
        <div>
          <a href="${escapeHtml(page.url)}" target="_blank" rel="noopener noreferrer" class="url-cell-link">
            ${escapeHtml(page.url)}
          </a>
        </div>
      </div>
      <div class="inspector-header-actions" style="display:flex;gap:0.5rem;align-items:center;flex-wrap:wrap;">
        <button type="button" id="recrawlPageBtn" class="btn btn-secondary btn-sm" ${state.recrawlingPageIndex === state.selectedPageIndex ? 'disabled' : ''}>
          ${state.recrawlingPageIndex === state.selectedPageIndex ? 'Recrawling...' : 'Recrawl Page'}
        </button>
        <button type="button" id="copyPageErrorsBtn" class="btn btn-primary btn-sm" ${filteredIssues.length === 0 ? 'disabled' : ''}>
          Copy Errors for AI (${filteredIssues.length})
        </button>
      </div>
    </div>
    ${page.recrawledAt ? `<div class="inspector-meta"><span><strong>Recrawled:</strong> ${escapeHtml(new Date(page.recrawledAt).toLocaleString())}</span></div>` : ''}
    <div class="inspector-filter-bar">
      <div class="inspector-filter-row" role="group" aria-label="Filter by WCAG level">
        <button type="button" class="pill-btn ${state.selectedLevel === 'all' ? 'active' : ''}" data-level="all" aria-pressed="${state.selectedLevel === 'all'}">All (${sortedErrors.length})</button>
        <button type="button" class="pill-btn ${state.selectedLevel === 'A' ? 'active' : ''}" data-level="A" aria-pressed="${state.selectedLevel === 'A'}">WCAG A (${levelCounts.A})</button>
        <button type="button" class="pill-btn ${state.selectedLevel === 'AA' ? 'active' : ''}" data-level="AA" aria-pressed="${state.selectedLevel === 'AA'}">WCAG AA (${levelCounts.AA})</button>
        <button type="button" class="pill-btn ${state.selectedLevel === 'AAA' ? 'active' : ''}" data-level="AAA" aria-pressed="${state.selectedLevel === 'AAA'}">WCAG AAA (${levelCounts.AAA})</button>
      </div>
    </div>
    ${page.error ? `<p class="fix-summary" style="margin-top:0.75rem;">Page error: ${escapeHtml(page.error)}</p>` : ''}
  `;

  if (filteredIssues.length === 0) {
    el.inspectorIssuesList.innerHTML = `
      <div class="panel">
        <p style="margin:0;">No issues found for the selected filter on this page.</p>
      </div>
    `;
    el.inspectorIssuesList._renderedIssues = [];
    return;
  }

  el.inspectorIssuesList.innerHTML = filteredIssues
    .map((issue, idx) => {
      const lvl = inferIssueLevel(issue);
      const wcagLabel =
        lvl === 'Best Practice'
          ? `Best Practice${issue.wcagCriterion ? ` • ${issue.wcagCriterion}` : ''}`
          : `WCAG ${lvl} • ${issue.wcagCriterion || ''}`;

      return `
      <details class="issue-card">
        <summary class="issue-summary">
          <span class="badge ${classificationBadgeClass(issue.classification)}">${escapeHtml(issue.classification)}</span>
          <span class="badge topic-badge">${escapeHtml(wcagLabel)}</span>
          <span class="issue-headline">${escapeHtml(issue.title)}</span>
        </summary>

        <div class="issue-details-body">
          <div class="issue-meta-line">
            <span><strong>Engine:</strong> ${escapeHtml(issue.engine)}</span>
            <span><strong>Topic:</strong> ${escapeHtml(issue.topic)}</span>
            <span><strong>Rule:</strong> <code>${escapeHtml(issue.ruleId)}</code></span>
          </div>

          <p class="issue-desc">${escapeHtml(issue.description)}</p>

          ${
            issue.fixGuidance
              ? `<p class="fix-summary"><strong>Fix Guidance:</strong> ${escapeHtml(issue.fixGuidance)}</p>`
              : ''
          }

          <div class="node-row-header">
            <span>CSS Selector</span>
            <button type="button" class="btn btn-secondary btn-sm copy-selector-btn" data-issue-idx="${idx}">
              Copy Selector
            </button>
          </div>
          <pre class="code-block">${escapeHtml(issue.selector || 'document')}</pre>

          <div class="node-row-header">
            <span>Failing HTML Snippet</span>
            <button type="button" class="btn btn-secondary btn-sm copy-html-btn" data-issue-idx="${idx}">
              Copy HTML
            </button>
          </div>
          <pre class="code-block">${highlightHtmlSnippet(issue.html || 'N/A')}</pre>

          <div class="issue-footer">
            ${(() => {
              const { engineDocUrl, w3cUrl } = getIssueReferences(issue);
              if (engineDocUrl === w3cUrl) {
                return `<a href="${escapeHtml(w3cUrl)}" target="_blank" rel="noopener noreferrer" class="rule-doc-link">Read Engine Documentation (W3C) &rarr;</a>`;
              }
              return `
                <a href="${escapeHtml(engineDocUrl)}" target="_blank" rel="noopener noreferrer" class="rule-doc-link">Read Engine Documentation &rarr;</a>
                <a href="${escapeHtml(w3cUrl)}" target="_blank" rel="noopener noreferrer" class="rule-doc-link">W3C Rule Reference &rarr;</a>
              `;
            })()}
          </div>
        </div>
      </details>
    `;
    })
    .join('');

  el.inspectorIssuesList._renderedIssues = filteredIssues;
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function exportCsv() {
  const report = state.currentReport;
  if (!report) return;

  const headers = [
    'Page URL',
    'Classification',
    'WCAG Level',
    'ARC Topic',
    'WCAG Criterion',
    'Title',
    'Fix Guidance',
    'CSS Selector',
    'HTML Snippet',
  ];

  const rows = [headers.map(csvEscape).join(',')];

  for (const page of report.pages || []) {
    const issues = page.issues || [];
    if (issues.length === 0) {
      rows.push(
        [
          page.url,
          page.error ? 'Load Error' : 'Clean',
          '',
          '',
          '',
          page.error || 'No issues',
          '',
          '',
          '',
        ]
          .map(csvEscape)
          .join(',')
      );
      continue;
    }

    for (const issue of issues) {
      rows.push(
        [
          page.url,
          issue.classification,
          inferIssueLevel(issue),
          issue.topic,
          issue.wcagCriterion,
          issue.title,
          issue.fixGuidance,
          issue.selector,
          issue.html,
        ]
          .map(csvEscape)
          .join(',')
      );
    }
  }

  downloadFile(`${report.scanId || 'wcag-arc-report'}.csv`, rows.join('\n'), 'text/csv;charset=utf-8;');
}

function attachScanStream(scanId) {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }

  state.currentScanId = scanId;
  setScanningUI(true);

  const es = new EventSource(`/api/scan/${encodeURIComponent(scanId)}/stream`);
  state.eventSource = es;

  es.addEventListener('progress', (evt) => {
    const payload = JSON.parse(evt.data);
    const total = payload.totalUrls || 0;
    const current = payload.currentIndex || 0;
    const pct = total > 0 ? Math.round((current / total) * 100) : 5;

    el.progressStatusText.textContent = payload.message || payload.status || 'Scanning...';
    el.progressCountText.textContent = total > 0 ? `${current} / ${total} (${pct}%)` : 'Discovering...';
    el.progressBarFill.style.width = `${pct}%`;
    el.progressBarTrack.setAttribute('aria-valuenow', String(pct));
    el.progressUrlText.textContent = payload.currentUrl || '';
  });

  es.addEventListener('complete', async (evt) => {
    const payload = JSON.parse(evt.data);
    es.close();
    state.eventSource = null;
    setScanningUI(false);
    await fetchSavedReports();

    if (!state.currentReport && state.activeView === 'new-audit') {
      showToast(payload.message || 'Audit complete!');
      await loadReport(payload.scanId, 'inspector');
    } else {
      showToast('Background audit complete! Open it from Previous Reports.');
    }
  });

  es.addEventListener('scan_error', (evt) => {
    const payload = JSON.parse(evt.data);
    es.close();
    state.eventSource = null;
    setScanningUI(false);
    showToast(`Audit error: ${payload.error || 'Unknown error'}`);
  });

  es.onerror = () => {
    if (es.readyState === EventSource.CLOSED) {
      setScanningUI(false);
    }
  };
}

async function reconnectActiveScan() {
  try {
    const res = await fetch('/api/scans/active');
    if (!res.ok) return;
    const data = await res.json();
    const active = (data.activeScans || [])[0];
    if (active?.scanId) {
      attachScanStream(active.scanId);
    }
  } catch {
    // Ignore reconnect errors
  }
}

async function startAudit(sitemapUrl) {
  const targetUrl = (sitemapUrl || '').trim();
  if (!targetUrl) return;

  setScanningUI(true);
  el.progressStatusText.textContent = 'Starting background audit...';
  el.progressCountText.textContent = '0 / 0';
  el.progressBarFill.style.width = '0%';
  el.progressBarTrack.setAttribute('aria-valuenow', '0');
  el.progressUrlText.textContent = targetUrl;

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sitemapUrl: targetUrl }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    attachScanStream(data.scanId);
  } catch (err) {
    setScanningUI(false);
    showToast(`Failed to start scan: ${err.message}`);
  }
}

// Event Listeners
document.querySelectorAll('.quick-audit-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const url = btn.dataset.sitemapUrl;
    if (!url) return;
    el.sitemapUrl.value = url;
    startAudit(url);
  });
});

el.scanForm.addEventListener('submit', (e) => {
  e.preventDefault();
  startAudit(el.sitemapUrl.value);
});

el.cancelAuditBtn.addEventListener('click', async () => {
  if (!state.currentScanId) return;
  try {
    await fetch(`/api/scan/${encodeURIComponent(state.currentScanId)}/cancel`, { method: 'POST' });
    showToast('Cancelling audit...');
  } catch {
    showToast('Unable to cancel audit');
  }
});

el.savedReportsTableBody.addEventListener('click', (e) => {
  const btn = e.target.closest('.open-report-btn');
  if (!btn) return;
  loadReport(btn.dataset.scanId, 'inspector');
});

el.exportJsonBtn.addEventListener('click', () => {
  if (!state.currentReport) return;
  downloadFile(
    `${state.currentReport.scanId || 'wcag-arc-report'}.json`,
    JSON.stringify(state.currentReport, null, 2),
    'application/json'
  );
});

el.exportCsvBtn.addEventListener('click', exportCsv);

el.tabNewAudit.addEventListener('click', () => {
  state.currentReport = null;
  switchView('new-audit');
});
el.tabReports.addEventListener('click', () => {
  state.currentReport = null;
  fetchSavedReports();
  switchView('reports');
});
el.tabInspector.addEventListener('click', () => switchView('inspector'));

el.sidebarSearchInput.addEventListener('input', renderInspectorSidebar);
el.errorsOnlyToggle.addEventListener('change', renderInspectorSidebar);

el.sidebarPageList.addEventListener('click', (e) => {
  const item = e.target.closest('.sidebar-page-item');
  if (!item || item.dataset.pageIdx === undefined) return;
  state.selectedPageIndex = Number(item.dataset.pageIdx);
  syncUrlHash();
  renderInspectorSidebar();
  renderInspectorPage();
});

function formatIssuesForAi(page, issueList, label) {
  const lines = [
    `# Accessibility ${label} to Fix`,
    `- **Page:** ${page.title || page.url} (${page.url})`,
    `- **Count:** ${issueList.length}`,
    '',
  ];

  issueList.forEach((issue, idx) => {
    const lvl = inferIssueLevel(issue);
    const wcagTag =
      lvl === 'Best Practice'
        ? `Best Practice${issue.wcagCriterion ? ` • ${issue.wcagCriterion}` : ''}`
        : `WCAG ${lvl} • ${issue.wcagCriterion || ''}`;

    lines.push(`## ${idx + 1}. [${issue.classification}] [${wcagTag}] ${issue.title}`);
    lines.push(`- **Rule:** \`${issue.ruleId}\` (${issue.engine})`);
    if (issue.description) lines.push(`- **Issue:** ${issue.description}`);
    if (issue.fixGuidance) lines.push(`- **Fix Guidance:** ${issue.fixGuidance}`);
    const { engineDocUrl, w3cUrl } = getIssueReferences(issue);
    lines.push(`- **CSS Selector:** \`${issue.selector || 'document'}\``);
    if (engineDocUrl !== w3cUrl) {
      lines.push(`- **Engine Documentation:** ${engineDocUrl}`);
    }
    lines.push(`- **W3C Rule Reference:** ${w3cUrl}`);
    if (issue.html) {
      lines.push('- **HTML:**');
      lines.push('```html');
      lines.push(issue.html);
      lines.push('```');
    }
    lines.push('');
  });

  return lines.join('\n');
}

el.inspectorPageHeader.addEventListener('click', (e) => {
  const levelBtn = e.target.closest('[data-level]');
  if (levelBtn) {
    const lvl = levelBtn.dataset.level;
    if (lvl && state.selectedLevel !== lvl) {
      state.selectedLevel = lvl;
      renderInspectorSidebar();
      renderInspectorPage();
    }
    return;
  }

  const report = state.currentReport;
  const page = report?.pages?.[state.selectedPageIndex];
  if (!page) return;

  const recrawlBtn = e.target.closest('#recrawlPageBtn');
  if (recrawlBtn) {
    recrawlCurrentPage();
    return;
  }

  const sorted = sortIssuesErrorsFirst(page.issues || []);
  const scoped = sorted.filter(matchesInspectorFilters);

  const copyErrorsBtn = e.target.closest('#copyPageErrorsBtn');
  if (copyErrorsBtn) {
    const errors = scoped.filter((i) => i.classification === 'Error');
    if (errors.length === 0) {
      showToast('No errors on this page');
      return;
    }
    copyToClipboard(formatIssuesForAi(page, errors, 'Errors'), `${errors.length} errors for AI`);
    return;
  }

  const copyAllBtn = e.target.closest('#copyPageAllIssuesBtn');
  if (copyAllBtn) {
    if (scoped.length === 0) {
      showToast('No issues on this page');
      return;
    }
    copyToClipboard(formatIssuesForAi(page, scoped, 'Issues'), `${scoped.length} issues for AI`);
  }
});

el.inspectorIssuesList.addEventListener('click', (e) => {
  const copyHtmlBtn = e.target.closest('.copy-html-btn');
  if (copyHtmlBtn) {
    const issue = (el.inspectorIssuesList._renderedIssues || [])[Number(copyHtmlBtn.dataset.issueIdx)];
    if (issue) copyToClipboard(issue.html || '', 'HTML snippet');
    return;
  }

  const copySelectorBtn = e.target.closest('.copy-selector-btn');
  if (copySelectorBtn) {
    const issue = (el.inspectorIssuesList._renderedIssues || [])[Number(copySelectorBtn.dataset.issueIdx)];
    if (issue) copyToClipboard(issue.selector || '', 'CSS selector');
  }
});

async function recrawlCurrentPage() {
  const report = state.currentReport;
  const pageIdx = state.selectedPageIndex;
  const page = report?.pages?.[pageIdx];
  if (!report || !page || state.recrawlingPageIndex !== null) return;

  state.recrawlingPageIndex = pageIdx;
  renderInspectorPage();
  showToast(`Recrawling ${getRelativeUrl(page.url)}...`);

  try {
    const res = await fetch(`/api/reports/${encodeURIComponent(report.scanId)}/recrawl-page`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageIndex: pageIdx, url: page.url }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    report.pages[data.pageIndex] = data.page;
    report.summary = data.summary;
    state.recrawlingPageIndex = null;

    renderInspectorSidebar();
    renderInspectorPage();
    fetchSavedReports();
    showToast(`Recrawl complete: ${data.page.counts?.errors ?? 0} error(s) found.`);
  } catch (err) {
    state.recrawlingPageIndex = null;
    renderInspectorPage();
    showToast(`Recrawl failed: ${err.message}`);
  }
}

async function initApp() {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const savedView = params.get('view');
  const savedScanId = params.get('scanId');
  const savedPage = Number.parseInt(params.get('page') || '0', 10);

  if (savedView === 'inspector' && savedScanId) {
    const loaded = await loadReport(savedScanId, 'inspector', Number.isNaN(savedPage) ? 0 : savedPage);
    if (!loaded) {
      switchView('reports');
      fetchSavedReports();
    }
  } else if (savedView === 'reports') {
    switchView('reports');
    fetchSavedReports();
  } else {
    switchView('new-audit');
    fetchSavedReports();
  }

  reconnectActiveScan();
}

// Initialize on load
initApp();
