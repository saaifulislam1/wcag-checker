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

const ALL_WCAG_LEVELS = ['A', 'AA', 'AAA'];

const state = {
  currentReport: null,
  currentScanId: null,
  eventSource: null,
  activeView: 'new-audit',
  selectedPageIndex: 0,
  filterClassification: 'all',
  selectedLevels: new Set(ALL_WCAG_LEVELS),
  filterTopic: 'all',
  recrawlingPageIndex: null,
};

const el = {
  scanForm: document.getElementById('scanForm'),
  sitemapUrl: document.getElementById('sitemapUrl'),
  viewportMode: document.getElementById('viewportMode'),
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
  errorsOnlyToggle: document.getElementById('errorsOnlyToggle'),
  sidebarPageList: document.getElementById('sidebarPageList'),
  inspectorPageHeader: document.getElementById('inspectorPageHeader'),
  outlineSummaryCounts: document.getElementById('outlineSummaryCounts'),
  headingTreeList: document.getElementById('headingTreeList'),
  landmarkMapList: document.getElementById('landmarkMapList'),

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

function matchesInspectorFilters(issue) {
  if (issue.classification !== 'Error') return false;
  return state.selectedLevels.has(inferIssueLevel(issue));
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
      el.savedReportsTableBody.innerHTML = '<tr><td colspan="7">No saved reports yet. Start a new audit to generate one.</td></tr>';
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
        const isLoaded = state.currentReport?.scanId === rep.scanId;

        return `
          <tr>
            <td><strong>${escapeHtml(siteLabel)}</strong></td>
            <td>${escapeHtml(dateStr)}</td>
            <td>${escapeHtml(rep.viewportMode || 'desktop')}</td>
            <td>${pagesCount}</td>
            <td>${score}%</td>
            <td><span class="badge ${errors > 0 ? 'cls-error' : 'cls-clean'}">${errors}</span></td>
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
    state.selectedLevels = new Set(ALL_WCAG_LEVELS);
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

function renderReport() {
  const report = state.currentReport;
  if (!report) return;

  const siteLabel =
    report.siteName ||
    (() => {
      try {
        return new URL(report.sitemapUrl).hostname.replace(/^www\./i, '');
      } catch {
        return '';
      }
    })();
  const completedStr = report.completedAt ? new Date(report.completedAt).toLocaleString() : '';
  el.reportMetaBadge.textContent = `${siteLabel ? `${siteLabel} • ` : ''}${report.viewportMode?.toUpperCase() || 'BOTH'} • ${completedStr}`;

  renderInspectorSidebar();
  renderInspectorPage();
  switchView(state.activeView);
}

function getFilteredErrorCount(page) {
  const isAllLevels = state.selectedLevels.size === ALL_WCAG_LEVELS.length;
  if (isAllLevels) {
    return page.counts?.errors ?? 0;
  }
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

  const query = el.sidebarSearchInput.value.trim().toLowerCase();
  const errorsOnly = el.errorsOnlyToggle.checked;

  const items = (report.pages || [])
    .map((page, idx) => ({ page, idx, errCount: getFilteredErrorCount(page) }))
    .filter(({ page, errCount }) => {
      if (errorsOnly && errCount === 0 && !page.error) return false;
      if (!query) return true;
      return (
        (page.url || '').toLowerCase().includes(query) ||
        (page.title || '').toLowerCase().includes(query)
      );
    });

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
          <div class="sidebar-item-url">${escapeHtml(page.viewport || 'desktop')} • ${escapeHtml(page.url)}</div>
        </li>
      `;
    })
    .join('');
}

function renderDomOutline(page) {
  const headings = page.domOutline?.headingTree || [];
  const landmarks = page.domOutline?.landmarks || [];

  el.outlineSummaryCounts.textContent = `${headings.length} headings • ${landmarks.length} landmarks`;

  if (headings.length === 0) {
    el.headingTreeList.innerHTML = '<li class="outline-item">No headings found on page.</li>';
  } else {
    el.headingTreeList.innerHTML = headings
      .map((h) => {
        const indent = Math.max(0, (h.level - 1) * 14);
        return `
          <li class="outline-item" style="padding-left: ${10 + indent}px">
            <span class="outline-tag">H${h.level}</span>
            <span>${escapeHtml(h.text)}</span>
            ${h.skipped ? '<span class="badge cls-alert">Skipped</span>' : ''}
            ${h.empty ? '<span class="badge cls-error">Empty</span>' : ''}
          </li>
        `;
      })
      .join('');
  }

  if (landmarks.length === 0) {
    el.landmarkMapList.innerHTML = '<li class="outline-item">No ARIA landmarks detected.</li>';
  } else {
    el.landmarkMapList.innerHTML = landmarks
      .map(
        (lm) => `
        <li class="outline-item">
          <span class="outline-tag">${escapeHtml(lm.role)}</span>
          <span>&lt;${escapeHtml(lm.tag)}&gt; — ${escapeHtml(lm.label)}</span>
        </li>
      `
      )
      .join('');
  }
}

function renderInspectorPage() {
  const report = state.currentReport;
  if (!report || !report.pages?.[state.selectedPageIndex]) return;

  const page = report.pages[state.selectedPageIndex];
  const c = page.counts || {};
  const issues = page.issues || [];

  const sortedErrors = sortIssuesErrorsFirst(issues).filter((i) => i.classification === 'Error');
  const filteredIssues = sortedErrors.filter(matchesInspectorFilters);

  const isAllLevels = state.selectedLevels.size === ALL_WCAG_LEVELS.length;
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
    <div class="inspector-meta">
      <span><strong>Viewport:</strong> ${escapeHtml(page.viewportLabel || page.viewport)}</span>
      <span><strong>HTTP:</strong> ${escapeHtml(page.httpStatus ?? 'N/A')}</span>
      <span><strong>Load Time:</strong> ${page.loadTimeMs ?? 0} ms</span>
      <span><strong>Passes:</strong> ${c.passes ?? 0}</span>
      <span><strong>Engines:</strong> axe (${c.byEngine?.['axe-core'] ?? 0}), HTMLCS (${c.byEngine?.HTMLCS ?? 0}), Structural (${c.byEngine?.Structural ?? 0})</span>
      ${page.recrawledAt ? `<span><strong>Recrawled:</strong> ${escapeHtml(new Date(page.recrawledAt).toLocaleString())}</span>` : ''}
    </div>
    <div class="inspector-filter-bar">
      <div class="inspector-filter-row" role="group" aria-label="Filter by WCAG level">
        <button type="button" class="pill-btn ${isAllLevels ? 'active' : ''}" data-level="all">All (${sortedErrors.length})</button>
        <button type="button" class="pill-btn ${!isAllLevels && state.selectedLevels.has('A') ? 'active' : ''}" data-level="A">WCAG A (${levelCounts.A})</button>
        <button type="button" class="pill-btn ${!isAllLevels && state.selectedLevels.has('AA') ? 'active' : ''}" data-level="AA">WCAG AA (${levelCounts.AA})</button>
        <button type="button" class="pill-btn ${!isAllLevels && state.selectedLevels.has('AAA') ? 'active' : ''}" data-level="AAA">WCAG AAA (${levelCounts.AAA})</button>
      </div>
    </div>
    ${page.error ? `<p class="fix-summary" style="margin-top:0.75rem;">Page error: ${escapeHtml(page.error)}</p>` : ''}
  `;

  renderDomOutline(page);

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
            ${issue.viewport ? `<span><strong>Screen:</strong> ${escapeHtml(issue.viewport)}</span>` : ''}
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

          ${
            issue.helpUrl
              ? `<div class="issue-footer"><a href="${escapeHtml(issue.helpUrl)}" target="_blank" rel="noopener noreferrer" class="rule-doc-link">Read Engine Documentation &rarr;</a></div>`
              : ''
          }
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
    'Page Title',
    'Viewport',
    'HTTP Status',
    'Engine',
    'Classification',
    'WCAG Level',
    'ARC Topic',
    'WCAG Criterion',
    'Rule ID',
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
          page.title,
          page.viewport,
          page.httpStatus ?? '',
          '',
          page.error ? 'Load Error' : 'Clean',
          '',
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
          page.title,
          page.viewport,
          page.httpStatus ?? '',
          issue.engine,
          issue.classification,
          inferIssueLevel(issue),
          issue.topic,
          issue.wcagCriterion,
          issue.ruleId,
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

// Event Listeners
el.scanForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const sitemapUrl = el.sitemapUrl.value.trim();
  const viewportMode = el.viewportMode.value;

  setScanningUI(true);
  el.progressStatusText.textContent = 'Starting background audit...';
  el.progressCountText.textContent = '0 / 0';
  el.progressBarFill.style.width = '0%';
  el.progressBarTrack.setAttribute('aria-valuenow', '0');
  el.progressUrlText.textContent = sitemapUrl;

  try {
    const res = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sitemapUrl, viewportMode }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    attachScanStream(data.scanId);
  } catch (err) {
    setScanningUI(false);
    showToast(`Failed to start scan: ${err.message}`);
  }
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
    `- **Viewport:** ${page.viewportLabel || page.viewport || 'desktop'}`,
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
    lines.push(`- **Rule:** \`${issue.ruleId}\` (${issue.engine}${issue.viewport ? `, ${issue.viewport}` : ''})`);
    if (issue.description) lines.push(`- **Issue:** ${issue.description}`);
    if (issue.fixGuidance) lines.push(`- **Fix Guidance:** ${issue.fixGuidance}`);
    lines.push(`- **CSS Selector:** \`${issue.selector || 'document'}\``);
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
    if (lvl === 'all') {
      state.selectedLevels = new Set(ALL_WCAG_LEVELS);
    } else if (state.selectedLevels.size === ALL_WCAG_LEVELS.length) {
      state.selectedLevels = new Set([lvl]);
    } else if (state.selectedLevels.has(lvl)) {
      state.selectedLevels.delete(lvl);
      if (state.selectedLevels.size === 0) {
        state.selectedLevels = new Set(ALL_WCAG_LEVELS);
      }
    } else {
      state.selectedLevels.add(lvl);
    }
    renderInspectorSidebar();
    renderInspectorPage();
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
