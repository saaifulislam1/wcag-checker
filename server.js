import express from 'express';
import cors from 'cors';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import ExcelJS from 'exceljs';
import { DEFAULT_SITEMAP_URL, buildReportSummary, recrawlSingleUrl, runAudit } from './crawler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const INITIAL_PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(PUBLIC_DIR));

await fs.mkdir(DATA_DIR, { recursive: true });

// Track active and recently finished scans for SSE streaming
const activeScans = new Map();

function isValidScanId(scanId) {
  return typeof scanId === 'string' && /^[a-zA-Z0-9_-]+$/.test(scanId);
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

function sanitizeExcelCell(val) {
  const str = String(val ?? '');
  return str.length > 32000 ? `${str.slice(0, 32000)}…` : str;
}

async function buildReportXlsxBuffer(report) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Canada WCAG Check';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet('WCAG Errors', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  sheet.columns = [
    { header: 'Page URL', key: 'url', width: 42 },
    { header: 'Classification', key: 'classification', width: 16 },
    { header: 'WCAG Level', key: 'wcagLevel', width: 14 },
    { header: 'ARC Topic', key: 'topic', width: 22 },
    { header: 'WCAG Criterion', key: 'wcagCriterion', width: 24 },
    { header: 'Title', key: 'title', width: 38 },
    { header: 'Fix Guidance', key: 'fixGuidance', width: 50 },
    { header: 'CSS Selector', key: 'selector', width: 36 },
    { header: 'HTML Snippet', key: 'html', width: 50 },
  ];

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FF1E293B' },
  };
  headerRow.alignment = { vertical: 'middle', horizontal: 'left' };
  headerRow.height = 24;

  for (const page of report.pages || []) {
    const errors = (page.issues || []).filter((i) => i.classification === 'Error');
    if (errors.length === 0) {
      sheet.addRow({
        url: sanitizeExcelCell(page.url),
        classification: page.error ? 'Load Error' : 'Clean',
        wcagLevel: '',
        topic: '',
        wcagCriterion: '',
        title: sanitizeExcelCell(page.error || 'No errors'),
        fixGuidance: '',
        selector: '',
        html: '',
      });
      continue;
    }

    for (const issue of errors) {
      sheet.addRow({
        url: sanitizeExcelCell(page.url),
        classification: sanitizeExcelCell(issue.classification),
        wcagLevel: sanitizeExcelCell(inferIssueLevel(issue)),
        topic: sanitizeExcelCell(issue.topic),
        wcagCriterion: sanitizeExcelCell(issue.wcagCriterion),
        title: sanitizeExcelCell(issue.title),
        fixGuidance: sanitizeExcelCell(issue.fixGuidance),
        selector: sanitizeExcelCell(issue.selector),
        html: sanitizeExcelCell(issue.html),
      });
    }
  }

  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: sheet.columns.length },
  };

  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    row.alignment = { vertical: 'top', wrapText: true };
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

function sendSseEvent(res, eventName, data) {
  res.write(`event: ${eventName}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function broadcastScanEvent(scanId, eventName, data) {
  const scan = activeScans.get(scanId);
  if (!scan) return;
  scan.lastEvent = { eventName, data };
  for (const client of scan.clients) {
    try {
      sendSseEvent(client, eventName, data);
    } catch {
      scan.clients.delete(client);
    }
  }
}

/**
 * POST /api/scan
 * Start a background WCAG audit and return { scanId }.
 */
app.post('/api/scan', (req, res) => {
  const { sitemapUrl = DEFAULT_SITEMAP_URL } = req.body || {};
  const trimmedUrl = String(sitemapUrl || DEFAULT_SITEMAP_URL).trim();

  let parsedUrl;
  try {
    parsedUrl = new URL(trimmedUrl);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return res.status(400).json({ error: 'Sitemap URL must use http or https protocol.' });
    }
  } catch {
    return res.status(400).json({ error: 'Invalid sitemap URL provided.' });
  }

  const validViewport = 'all';

  const siteName = parsedUrl.hostname.replace(/^www\./i, '');
  const siteSlug = siteName.replace(/[^a-zA-Z0-9-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'site';
  const scanId = `${siteSlug}-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;
  const abortController = new AbortController();

  activeScans.set(scanId, {
    status: 'running',
    abortController,
    clients: new Set(),
    lastEvent: {
      eventName: 'progress',
      data: {
        scanId,
        status: 'queued',
        currentIndex: 0,
        totalUrls: 0,
        currentUrl: trimmedUrl,
        message: 'Audit queued...',
      },
    },
  });

  // Execute audit in the background
  (async () => {
    try {
      const report = await runAudit({
        scanId,
        sitemapUrl: trimmedUrl,
        viewportMode: validViewport,
        signal: abortController.signal,
        onProgress: (progressData) => {
          broadcastScanEvent(scanId, 'progress', progressData);
        },
      });

      const reportPath = path.join(DATA_DIR, `${scanId}.json`);
      report.siteName = siteName;
      await fs.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf-8');

      const scan = activeScans.get(scanId);
      if (scan) {
        scan.status = 'completed';
      }

      broadcastScanEvent(scanId, 'complete', {
        scanId,
        status: 'completed',
        summary: report.summary,
        message: `Audit complete! Scanned ${report.summary.totalPages} page(s).`,
      });
    } catch (err) {
      const scan = activeScans.get(scanId);
      if (scan) {
        scan.status = 'error';
      }
      broadcastScanEvent(scanId, 'scan_error', {
        scanId,
        status: 'error',
        error: err.message || 'Audit failed unexpectedly.',
      });
    } finally {
      // Clean up in-memory scan record after 10 minutes
      setTimeout(() => {
        activeScans.delete(scanId);
      }, 10 * 60 * 1000).unref();
    }
  })();

  return res.status(202).json({ scanId, sitemapUrl: trimmedUrl, viewportMode: validViewport });
});

/**
 * POST /api/scan/:scanId/cancel
 * Cancel an in-progress audit.
 */
app.post('/api/scan/:scanId/cancel', (req, res) => {
  const { scanId } = req.params;
  const scan = activeScans.get(scanId);
  if (!scan || scan.status !== 'running') {
    return res.status(404).json({ error: 'Active scan not found.' });
  }
  scan.abortController.abort();
  return res.json({ scanId, status: 'cancelling' });
});

/**
 * GET /api/scan/:scanId/stream
 * Server-Sent Events (SSE) endpoint for live scan progress.
 */
app.get('/api/scan/:scanId/stream', async (req, res) => {
  const { scanId } = req.params;
  if (!isValidScanId(scanId)) {
    return res.status(400).json({ error: 'Invalid scanId.' });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const scan = activeScans.get(scanId);
  if (!scan) {
    // Check if the report already exists on disk
    const reportPath = path.join(DATA_DIR, `${scanId}.json`);
    try {
      const raw = await fs.readFile(reportPath, 'utf-8');
      const report = JSON.parse(raw);
      sendSseEvent(res, 'complete', {
        scanId,
        status: 'completed',
        summary: report.summary,
        message: 'Audit already completed.',
      });
    } catch {
      sendSseEvent(res, 'scan_error', {
        scanId,
        status: 'error',
        error: 'Scan not found or expired.',
      });
    }
    return res.end();
  }

  scan.clients.add(res);

  if (scan.lastEvent) {
    sendSseEvent(res, scan.lastEvent.eventName, scan.lastEvent.data);
  }

  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    scan.clients.delete(res);
  });
});

/**
 * GET /api/scans/active
 * Return currently running background scan IDs.
 */
app.get('/api/scans/active', (_req, res) => {
  const running = [];
  for (const [scanId, scan] of activeScans.entries()) {
    if (scan.status === 'running') {
      running.push({ scanId, lastEvent: scan.lastEvent?.data || null });
    }
  }
  res.json({ activeScans: running });
});

/**
 * GET /api/reports
 * List all saved audit reports from data/ sorted newest-first.
 */
app.get('/api/reports', async (_req, res) => {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
    const files = await fs.readdir(DATA_DIR);
    const jsonFiles = files.filter((f) => f.endsWith('.json'));

    const reports = [];
    for (const file of jsonFiles) {
      try {
        const raw = await fs.readFile(path.join(DATA_DIR, file), 'utf-8');
        const parsed = JSON.parse(raw);
        const errorLevels = parsed.summary?.errorLevels || (() => {
          const counts = { A: 0, AA: 0, AAA: 0 };
          for (const p of parsed.pages || []) {
            if (p.error) continue;
            for (const iss of p.issues || []) {
              if (iss.classification !== 'Error') continue;
              const lvl = iss.wcagLevel || 'AA';
              if (counts[lvl] !== undefined) counts[lvl] += 1;
            }
          }
          return counts;
        })();
        reports.push({
          scanId: parsed.scanId || file.replace(/\.json$/, ''),
          siteName: parsed.siteName || (() => {
            try { return new URL(parsed.sitemapUrl).hostname.replace(/^www\./i, ''); } catch { return ''; }
          })(),
          sitemapUrl: parsed.sitemapUrl,
          resolvedSitemapUrl: parsed.resolvedSitemapUrl,
          viewportMode: parsed.viewportMode,
          startedAt: parsed.startedAt,
          completedAt: parsed.completedAt,
          durationMs: parsed.durationMs,
          summary: {
            ...(parsed.summary || {}),
            errorLevels,
          },
        });
      } catch {
        // Ignore malformed JSON files in data/
      }
    }

    reports.sort((a, b) => new Date(b.completedAt || 0) - new Date(a.completedAt || 0));
    res.json({ reports });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Failed to list reports.' });
  }
});

/**
 * GET /api/reports/:scanId
 * Load a specific saved audit report from data/.
 */
app.get('/api/reports/:scanId', async (req, res) => {
  const { scanId } = req.params;
  if (!isValidScanId(scanId)) {
    return res.status(400).json({ error: 'Invalid scanId.' });
  }

  const reportPath = path.join(DATA_DIR, `${scanId}.json`);
  try {
    const raw = await fs.readFile(reportPath, 'utf-8');
    const report = JSON.parse(raw);
    res.json(report);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return res.status(404).json({ error: 'Report not found.' });
    }
    res.status(500).json({ error: err.message || 'Failed to read report.' });
  }
});

/**
 * GET /api/reports/:scanId/export/xlsx
 * Export a saved audit report as an Excel (.xlsx) workbook.
 */
app.get('/api/reports/:scanId/export/xlsx', async (req, res) => {
  const { scanId } = req.params;
  if (!isValidScanId(scanId)) {
    return res.status(400).json({ error: 'Invalid scanId.' });
  }

  const reportPath = path.join(DATA_DIR, `${scanId}.json`);
  try {
    const raw = await fs.readFile(reportPath, 'utf-8');
    const report = JSON.parse(raw);
    const buffer = await buildReportXlsxBuffer(report);
    const filename = `${report.scanId || scanId || 'wcag-arc-report'}.xlsx`.replace(/[^a-zA-Z0-9._-]/g, '_');

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (err) {
    if (err.code === 'ENOENT') {
      return res.status(404).json({ error: 'Report not found.' });
    }
    res.status(500).json({ error: err.message || 'Failed to export XLSX report.' });
  }
});

/**
 * POST /api/reports/:scanId/recrawl-page
 * Recrawl a single page in an existing saved report, update its summary, and persist to disk.
 */
app.post('/api/reports/:scanId/recrawl-page', async (req, res) => {
  const { scanId } = req.params;
  if (!isValidScanId(scanId)) {
    return res.status(400).json({ error: 'Invalid scanId.' });
  }

  const { pageIndex, url } = req.body || {};
  const reportPath = path.join(DATA_DIR, `${scanId}.json`);

  try {
    const raw = await fs.readFile(reportPath, 'utf-8');
    const report = JSON.parse(raw);
    const pages = Array.isArray(report.pages) ? report.pages : [];

    let targetIdx =
      Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < pages.length
        ? pageIndex
        : -1;
    if (targetIdx === -1 || (url && pages[targetIdx]?.url !== url)) {
      targetIdx = pages.findIndex((p) => p.url === url);
    }

    if (targetIdx === -1) {
      return res.status(404).json({ error: 'Target page not found in report.' });
    }

    const targetUrl = pages[targetIdx].url;
    const updatedPage = await recrawlSingleUrl(targetUrl);
    pages[targetIdx] = updatedPage;
    report.pages = pages;
    report.summary = buildReportSummary(pages);
    report.lastRecrawledAt = updatedPage.recrawledAt;

    await fs.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf-8');

    return res.json({
      page: updatedPage,
      pageIndex: targetIdx,
      summary: report.summary,
    });
  } catch (err) {
    if (err.code === 'ENOENT') {
      return res.status(404).json({ error: 'Report not found.' });
    }
    return res.status(500).json({ error: err.message || 'Failed to recrawl page.' });
  }
});

function startServer(port, attemptsLeft = 20) {
  const server = app.listen(port, () => {
    const address = server.address();
    const activePort = typeof address === 'object' && address ? address.port : port;
    console.log(`WCAG Accessibility Audit Dashboard running at http://localhost:${activePort}`);
  });

  server.once('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      const nextPort = attemptsLeft > 0 ? port + 1 : 0;
      console.warn(`Port ${port} is busy, trying ${nextPort === 0 ? 'an available port' : `port ${nextPort}`}...`);
      startServer(nextPort, attemptsLeft - 1);
      return;
    }
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

startServer(INITIAL_PORT);
