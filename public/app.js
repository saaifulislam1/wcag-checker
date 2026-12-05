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
  activeView: 'summary',
  selectedPageIndex: 0,
  filterClassification: 'all',
  filterTopic: 'all',
  sortField: 'errors',
  sortDirection: 'desc',
  classificationChart: null,
  topicChart: null,
};

const el = {
  scanForm: document.getElementById('scanForm'),
  sitemapUrl: document.getElementById('sitemapUrl'),
  viewportMode: document.getElementById('viewportMode'),
  startAuditBtn: document.getElementById('startAuditBtn'),
  cancelAuditBtn: document.getElementById('cancelAuditBtn'),
  savedReportsSelect: document.getElementById('savedReportsSelect'),
  exportJsonBtn: document.getElementById('exportJsonBtn'),
  exportCsvBtn: document.getElementById('exportCsvBtn'),

  progressContainer: document.getElementById('progressContainer'),
  progressStatusText: document.getElementById('progressStatusText'),
  progressCountText: document.getElementById('progressCountText'),
  progressBarTrack: document.getElementById('progressBarTrack'),
  progressBarFill: document.getElementById('progressBarFill'),
  progressUrlText: document.getElementById('progressUrlText'),

  tabSummary: document.getElementById('tabSummary'),
  tabInspector: document.getElementById('tabInspector'),
  reportMetaBadge: document.getElementById('reportMetaBadge'),
  emptyState: document.getElementById('emptyState'),
  viewSummary: document.getElementById('viewSummary'),
  viewInspector: document.getElementById('viewInspector'),

  kpiHealthScore: document.getElementById('kpiHealthScore'),
  kpiHealthSub: document.getElementById('kpiHealthSub'),
  kpiPagesRatio: document.getElementById('kpiPagesRatio'),
  kpiPagesSub: document.getElementById('kpiPagesSub'),
  kpiErrors: document.getElementById('kpiErrors'),
  kpiAlerts: document.getElementById('kpiAlerts'),
  kpiBestPractices: document.getElementById('kpiBestPractices'),

  classificationChartCanvas: document.getElementById('classificationChart'),
  topicChartCanvas: document.getElementById('topicChart'),
  recurringCountPill: document.getElementById('recurringCountPill'),
  recurringTableBody: document.getElementById('recurringTableBody'),
  pageSearchInput: document.getElementById('pageSearchInput'),
  pagesTableBody: document.getElementById('pagesTableBody'),

  sidebarSearchInput: document.getElementById('sidebarSearchInput'),
  errorsOnlyToggle: document.getElementById('errorsOnlyToggle'),
  sidebarPageList: document.getElementById('sidebarPageList'),
  inspectorPageHeader: document.getElementById('inspectorPageHeader'),
  outlineSummaryCounts: document.getElementById('outlineSummaryCounts'),
  headingTreeList: document.getElementById('headingTreeList'),
  landmarkMapList: document.getElementById('landmarkMapList'),

  classificationFilterPills: document.getElementById('classificationFilterPills'),
  topicFilterPills: document.getElementById('topicFilterPills'),
  pillClassAll: document.getElementById('pillClassAll'),
  pillClassError: document.getElementById('pillClassError'),
  pillClassAlert: document.getElementById('pillClassAlert'),
  pillClassBP: document.getElementById('pillClassBP'),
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

function switchView(viewName) {
  state.activeView = viewName;
  el.tabSummary.classList.toggle('active', viewName === 'summary');
  el.tabInspector.classList.toggle('active', viewName === 'inspector');

  if (!state.currentReport) {
    el.emptyState.classList.remove('hidden');
    el.viewSummary.classList.add('hidden');
    el.viewInspector.classList.add('hidden');
    return;
  }

  el.emptyState.classList.add('hidden');
  el.viewSummary.classList.toggle('hidden', viewName !== 'summary');
  el.viewInspector.classList.toggle('hidden', viewName !== 'inspector');
}

function setScanningUI(isScanning) {
  el.startAuditBtn.disabled = isScanning;
  el.startAuditBtn.textContent = isScanning ? 'Auditing...' : 'Start Full Audit';
  el.cancelAuditBtn.classList.toggle('hidden', !isScanning);
  el.progressContainer.classList.toggle('hidden', !isScanning);
}

async function fetchSavedReports(autoSelectLatest = false) {
  try {
    const res = await fetch('/api/reports');
    const data = await res.json();
    const reports = data.reports || [];

    el.savedReportsSelect.innerHTML = '<option value="">-- Select a saved report --</option>';
    for (const rep of reports) {
      const dateStr = rep.completedAt ? new Date(rep.completedAt).toLocaleString() : rep.scanId;
      const pagesCount = rep.summary?.totalPages ?? 0;
      const score = rep.summary?.healthScore ?? '--';
      const opt = document.createElement('option');
      opt.value = rep.scanId;
      opt.textContent = `${dateStr} • ${pagesCount} pages • ${score}% (${rep.viewportMode || 'desktop'})`;
      el.savedReportsSelect.appendChild(opt);
    }

    if (autoSelectLatest && reports.length > 0 && !state.currentReport) {
      await loadReport(reports[0].scanId);
    }
  } catch (err) {
    console.error('Failed to load saved reports:', err);
  }
}

async function loadReport(scanId) {
  if (!scanId) return;
  try {
    const res = await fetch(`/api/reports/${encodeURIComponent(scanId)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const report = await res.json();
    state.currentReport = report;
    state.selectedPageIndex = 0;
    state.filterClassification = 'all';
    state.filterTopic = 'all';
    el.savedReportsSelect.value = scanId;
    el.exportJsonBtn.disabled = false;
    el.exportCsvBtn.disabled = false;

    renderReport();
  } catch (err) {
    showToast(`Failed to load report: ${err.message}`);
  }
}

function renderReport() {
  const report = state.currentReport;
  if (!report) return;

  const completedStr = report.completedAt ? new Date(report.completedAt).toLocaleString() : '';
  el.reportMetaBadge.textContent = `${report.viewportMode?.toUpperCase() || 'DESKTOP'} • ${completedStr}`;
  el.reportMetaBadge.classList.remove('hidden');

  renderExecutiveSummary(report);
  renderInspectorSidebar();
  renderInspectorPage();
  switchView(state.activeView);
}

function renderExecutiveSummary(report) {
  const s = report.summary || {};

  el.kpiHealthScore.textContent = `${s.healthScore ?? 0}%`;
  el.kpiHealthScore.style.color =
    s.healthScore >= 85 ? 'var(--pass)' : s.healthScore >= 60 ? 'var(--alert)' : 'var(--error)';
  el.kpiHealthSub.textContent = `${s.totalPasses ?? 0} passed checks across ${s.auditedPages ?? 0} audited pages`;

  el.kpiPagesRatio.textContent = `${s.cleanPages ?? 0} / ${s.totalPages ?? 0}`;
  el.kpiPagesSub.textContent =
    s.errorPages > 0
      ? `${s.cleanPages ?? 0} clean • ${s.errorPages} failed to load`
      : `${s.cleanPages ?? 0} clean pages with 0 errors`;

  el.kpiErrors.textContent = s.totalErrors ?? 0;
  el.kpiAlerts.textContent = s.totalAlerts ?? 0;
  el.kpiBestPractices.textContent = s.totalBestPractices ?? 0;

  renderCharts(s);
  renderRecurringSnippets(s.recurringSnippets || []);
  renderPagesStatusTable();
}

function renderCharts(summary) {
  if (typeof Chart === 'undefined') return;

  if (state.classificationChart) state.classificationChart.destroy();
  state.classificationChart = new Chart(el.classificationChartCanvas, {
    type: 'doughnut',
    data: {
      labels: ['Errors', 'Alerts (Manual Review)', 'Best Practices'],
      datasets: [
        {
          data: [
            summary.totalErrors || 0,
            summary.totalAlerts || 0,
            summary.totalBestPractices || 0,
          ],
          backgroundColor: ['#b91c1c', '#d97706', '#0284c7'],
          borderWidth: 2,
          borderColor: '#ffffff',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
    },
  });

  const topicTotals = summary.topicTotals || {};
  const sortedTopics = Object.entries(topicTotals)
    .sort((a, b) => b[1] - a[1]);

  if (state.topicChart) state.topicChart.destroy();
  state.topicChart = new Chart(el.topicChartCanvas, {
    type: 'bar',
    data: {
      labels: sortedTopics.map(([topic]) => topic),
      datasets: [
        {
          label: 'Total Issues',
          data: sortedTopics.map(([, count]) => count),
          backgroundColor: '#1d4ed8',
          borderRadius: 6,
        },
      ],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { beginAtZero: true, ticks: { precision: 0 } },
      },
    },
  });
}

function renderRecurringSnippets(snippets) {
  el.recurringCountPill.textContent = snippets.length;

  if (snippets.length === 0) {
    el.recurringTableBody.innerHTML =
      '<tr><td colspan="8">No recurring failing snippets detected across multiple pages.</td></tr>';
    return;
  }

  el.recurringTableBody.innerHTML = snippets
    .map(
      (item) => `
      <tr>
        <td><code>${escapeHtml(item.ruleId)}</code></td>
        <td><span class="badge ${engineBadgeClass(item.engine)}">${escapeHtml(item.engine)}</span></td>
        <td><span class="badge ${classificationBadgeClass(item.classification)}">${escapeHtml(item.classification)}</span></td>
        <td>${escapeHtml(item.topic)}</td>
        <td><strong>${item.pagesCount}</strong> page(s)</td>
        <td>${item.occurrences}</td>
        <td><span class="code-inline">${escapeHtml(item.selector || 'N/A')}</span></td>
        <td><span class="code-inline">${escapeHtml((item.html || '').slice(0, 160))}</span></td>
      </tr>
    `
    )
    .join('');
}

function getSortValue(page, field) {
  switch (field) {
    case 'url':
      return page.url || '';
    case 'viewport':
      return page.viewport || '';
    case 'httpStatus':
      return page.httpStatus ?? 0;
    case 'loadTimeMs':
      return page.loadTimeMs ?? 0;
    case 'errors':
      return page.counts?.errors ?? 0;
    case 'alerts':
      return page.counts?.alerts ?? 0;
    case 'bestPractices':
      return page.counts?.bestPractices ?? 0;
    case 'passes':
      return page.counts?.passes ?? 0;
    default:
      return 0;
  }
}

function renderPagesStatusTable() {
  const report = state.currentReport;
  if (!report) return;

  const query = el.pageSearchInput.value.trim().toLowerCase();
  const indexedPages = (report.pages || []).map((page, idx) => ({ page, idx }));

  const filtered = indexedPages.filter(({ page }) => {
    if (!query) return true;
    return (
      (page.url || '').toLowerCase().includes(query) ||
      (page.title || '').toLowerCase().includes(query)
    );
  });

  filtered.sort((a, b) => {
    const valA = getSortValue(a.page, state.sortField);
    const valB = getSortValue(b.page, state.sortField);
    const cmp = typeof valA === 'string' ? valA.localeCompare(valB) : valA - valB;
    return state.sortDirection === 'asc' ? cmp : -cmp;
  });

  if (filtered.length === 0) {
    el.pagesTableBody.innerHTML = '<tr><td colspan="9">No matching pages found.</td></tr>';
    return;
  }

  el.pagesTableBody.innerHTML = filtered
    .map(({ page, idx }) => {
      const c = page.counts || {};
      const statusBadge = page.error
        ? `<span class="badge cls-error" title="${escapeHtml(page.error)}">Error</span>`
        : `<span class="badge cls-clean">${escapeHtml(page.httpStatus ?? 'OK')}</span>`;

      return `
        <tr>
          <td>
            <div class="url-cell-title">${escapeHtml(page.title || page.url)}</div>
            <div class="url-cell-link">${escapeHtml(page.url)}</div>
          </td>
          <td>${escapeHtml(page.viewport || 'desktop')}</td>
          <td>${statusBadge}</td>
          <td>${page.loadTimeMs ?? 0} ms</td>
          <td><span class="badge ${c.errors ? 'cls-error' : ''}">${c.errors || 0}</span></td>
          <td><span class="badge ${c.alerts ? 'cls-alert' : ''}">${c.alerts || 0}</span></td>
          <td><span class="badge ${c.bestPractices ? 'cls-bp' : ''}">${c.bestPractices || 0}</span></td>
          <td>${c.passes || 0}</td>
          <td>
            <button type="button" class="btn btn-secondary btn-sm view-details-btn" data-page-idx="${idx}">
              View Details
            </button>
          </td>
        </tr>
      `;
    })
    .join('');
}

function renderInspectorSidebar() {
  const report = state.currentReport;
  if (!report) return;

  const query = el.sidebarSearchInput.value.trim().toLowerCase();
  const errorsOnly = el.errorsOnlyToggle.checked;

  const items = (report.pages || [])
    .map((page, idx) => ({ page, idx }))
    .filter(({ page }) => {
      if (errorsOnly && (page.counts?.errors || 0) === 0 && !page.error) return false;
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
    .map(({ page, idx }) => {
      const errCount = page.counts?.errors ?? 0;
      const badgeClass = page.error ? 'cls-error' : errCount > 0 ? 'cls-error' : 'cls-clean';
      const badgeLabel = page.error ? 'ERR' : `${errCount} err`;
      const activeClass = idx === state.selectedPageIndex ? 'active' : '';

      return `
        <li class="sidebar-page-item ${activeClass}" data-page-idx="${idx}" tabindex="0">
          <div class="sidebar-item-top">
            <span>${escapeHtml((page.title || 'Untitled').slice(0, 36))}</span>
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

  el.inspectorPageHeader.innerHTML = `
    <h2>${escapeHtml(page.title || page.url)}</h2>
    <div>
      <a href="${escapeHtml(page.url)}" target="_blank" rel="noopener noreferrer" class="url-cell-link">
        ${escapeHtml(page.url)}
      </a>
    </div>
    <div class="inspector-meta">
      <span><strong>Viewport:</strong> ${escapeHtml(page.viewportLabel || page.viewport)}</span>
      <span><strong>HTTP:</strong> ${escapeHtml(page.httpStatus ?? 'N/A')}</span>
      <span><strong>Load Time:</strong> ${page.loadTimeMs ?? 0} ms</span>
      <span><strong>Passes:</strong> ${c.passes ?? 0}</span>
      <span><strong>Engines:</strong> axe (${c.byEngine?.['axe-core'] ?? 0}), HTMLCS (${c.byEngine?.HTMLCS ?? 0}), Structural (${c.byEngine?.Structural ?? 0})</span>
    </div>
    ${page.error ? `<p class="fix-summary" style="margin-top:0.75rem;">Page error: ${escapeHtml(page.error)}</p>` : ''}
  `;

  renderDomOutline(page);

  el.pillClassAll.textContent = issues.length;
  el.pillClassError.textContent = c.errors ?? 0;
  el.pillClassAlert.textContent = c.alerts ?? 0;
  el.pillClassBP.textContent = c.bestPractices ?? 0;

  // Render Topic Pills dynamically with counts for this page
  const topicCounts = c.byTopic || {};
  const topicButtons = [
    `<button type="button" class="pill-btn ${state.filterTopic === 'all' ? 'active' : ''}" data-topic="all">All Topics (${issues.length})</button>`,
    ...ARC_TOPICS.map((topic) => {
      const cnt = topicCounts[topic] || 0;
      const active = state.filterTopic === topic ? 'active' : '';
      return `<button type="button" class="pill-btn ${active}" data-topic="${escapeHtml(topic)}">${escapeHtml(topic)} (${cnt})</button>`;
    }),
  ];
  el.topicFilterPills.innerHTML = topicButtons.join('');

  const filtered = issues.filter((issue) => {
    const matchClass = state.filterClassification === 'all' || issue.classification === state.filterClassification;
    const matchTopic = state.filterTopic === 'all' || issue.topic === state.filterTopic;
    return matchClass && matchTopic;
  });

  if (filtered.length === 0) {
    el.inspectorIssuesList.innerHTML = `
      <div class="panel">
        <p style="margin:0;">No issues match the selected Classification and Topic filters on this page.</p>
      </div>
    `;
    el.inspectorIssuesList._renderedIssues = [];
    return;
  }

  el.inspectorIssuesList.innerHTML = filtered
    .map(
      (issue, idx) => `
      <article class="issue-card">
        <div class="issue-card-header">
          <span class="badge ${engineBadgeClass(issue.engine)}">${escapeHtml(issue.engine)}</span>
          <span class="badge ${classificationBadgeClass(issue.classification)}">${escapeHtml(issue.classification)}</span>
          <span class="badge topic-badge">${escapeHtml(issue.topic)}</span>
          <span class="badge topic-badge">${escapeHtml(issue.wcagCriterion)}</span>
          <span class="rule-id">${escapeHtml(issue.ruleId)}</span>
        </div>

        <h3 class="issue-title">${escapeHtml(issue.title)}</h3>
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
      </article>
    `
    )
    .join('');

  el.inspectorIssuesList._renderedIssues = filtered;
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

// Event Listeners
el.scanForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const sitemapUrl = el.sitemapUrl.value.trim();
  const viewportMode = el.viewportMode.value;

  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }

  setScanningUI(true);
  el.progressStatusText.textContent = 'Starting multi-engine audit...';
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

    state.currentScanId = data.scanId;
    const es = new EventSource(`/api/scan/${encodeURIComponent(data.scanId)}/stream`);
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
      showToast(payload.message || 'Audit complete!');
      await fetchSavedReports(false);
      await loadReport(payload.scanId);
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

el.savedReportsSelect.addEventListener('change', (e) => {
  if (e.target.value) loadReport(e.target.value);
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

el.tabSummary.addEventListener('click', () => switchView('summary'));
el.tabInspector.addEventListener('click', () => switchView('inspector'));

el.pageSearchInput.addEventListener('input', renderPagesStatusTable);

document.querySelectorAll('.sortable-th').forEach((th) => {
  th.addEventListener('click', () => {
    const field = th.dataset.sort;
    if (state.sortField === field) {
      state.sortDirection = state.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      state.sortField = field;
      state.sortDirection = field === 'url' ? 'asc' : 'desc';
    }
    renderPagesStatusTable();
  });
});

el.pagesTableBody.addEventListener('click', (e) => {
  const btn = e.target.closest('.view-details-btn');
  if (!btn) return;
  state.selectedPageIndex = Number(btn.dataset.pageIdx);
  state.filterClassification = 'all';
  state.filterTopic = 'all';
  el.classificationFilterPills.querySelectorAll('.pill-btn').forEach((p) => {
    p.classList.toggle('active', p.dataset.class === 'all');
  });
  renderInspectorSidebar();
  renderInspectorPage();
  switchView('inspector');
});

el.sidebarSearchInput.addEventListener('input', renderInspectorSidebar);
el.errorsOnlyToggle.addEventListener('change', renderInspectorSidebar);

el.sidebarPageList.addEventListener('click', (e) => {
  const item = e.target.closest('.sidebar-page-item');
  if (!item || item.dataset.pageIdx === undefined) return;
  state.selectedPageIndex = Number(item.dataset.pageIdx);
  renderInspectorSidebar();
  renderInspectorPage();
});

el.classificationFilterPills.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill-btn');
  if (!btn) return;
  state.filterClassification = btn.dataset.class;
  el.classificationFilterPills.querySelectorAll('.pill-btn').forEach((p) => {
    p.classList.toggle('active', p === btn);
  });
  renderInspectorPage();
});

el.topicFilterPills.addEventListener('click', (e) => {
  const btn = e.target.closest('.pill-btn');
  if (!btn) return;
  state.filterTopic = btn.dataset.topic;
  renderInspectorPage();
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

// Initialize on load
fetchSavedReports(true);
