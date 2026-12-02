import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import {
  compareProjectsRoundTrip,
  extractMppBinaryToCanonical,
  extractMsProjectPdfToCanonical,
  getDocumentEngineStatus,
  getValidatedSidecarUrl,
  inspectMppBinaryBuffer,
  inspectMppDiagnostics,
  parseMspdiXmlToCanonical,
  serializeProjectToMspdiXml,
  validateProjectForExport,
} from './server/documentEngine.ts';
import { interpretNaturalLanguageCommand } from './server/assistantService.ts';
import type { Project, Task } from './src/types/project.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MAX_UPLOAD_BUFFER_BYTES = 20 * 1024 * 1024;

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '28mb' }));

  // === Layer 3 Document-Processing API Routes ===

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      ok: true,
      serverTimeIso: new Date().toISOString(),
      engine: getDocumentEngineStatus(),
      assistantAvailable: Boolean(
        process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
      ),
    });
  });

  /**
   * Inspect uploaded .mpp (base64), .pdf (base64), or .xml (text) via Layer 3 Document Engine.
   * For .mpp: runs real OLE2 CFBF inspection, tries optional sidecar if configured,
   * and automatically runs native CFBF binary extraction so tasks appear directly in Gantt.
   * For .pdf: runs deterministic coordinate-aware MS Project table extraction; falls back to reference_attachment for non-schedule PDFs.
   */
  app.post('/api/documents/inspect', async (req, res) => {
    try {
      const { fileName, base64Content, xmlContent, projectId, ownerId } = req.body as {
        fileName?: string;
        base64Content?: string;
        xmlContent?: string;
        projectId?: string;
        ownerId?: string;
      };

      if (!fileName || typeof fileName !== 'string' || fileName.length > 255) {
        res.status(400).json({ error: 'Valid fileName is required.' });
        return;
      }

      const lower = fileName.toLowerCase();

      if (lower.endsWith('.mpp')) {
        if (!base64Content || typeof base64Content !== 'string') {
          res.status(400).json({ error: 'base64Content is required to inspect .mpp binaries.' });
          return;
        }
        const buf = Buffer.from(base64Content, 'base64');
        if (buf.length > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .mpp file exceeds the 20 MB limit.' });
          return;
        }
        const resolvedProjectId =
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_mpp_${Date.now()}`;
        const resolvedOwnerId =
          typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner';
        const fallbackName = fileName.replace(/\.mpp$/i, '');
        const inspection = inspectMppBinaryBuffer(buf);

        // Handle MSPDI XML mistakenly saved with a .mpp extension
        if (!inspection.isValidOle2) {
          const headText = buf.toString('utf8', 0, Math.min(buf.length, 512)).trimStart();
          if (headText.startsWith('<?xml') || headText.startsWith('<Project')) {
            const parsed = parseMspdiXmlToCanonical(
              buf.toString('utf8'),
              resolvedProjectId,
              resolvedOwnerId,
              fallbackName
            );
            res.json({
              kind: 'msproject_xml',
              inspection,
              ...parsed,
            });
            return;
          }
        }

        // Try optional configured sidecar first for highest fidelity
        const sidecarUrl = getValidatedSidecarUrl();
        if (sidecarUrl && inspection.isValidOle2) {
          try {
            const sidecarResp = await fetch(`${sidecarUrl}/parse-mpp`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ fileName, base64Content }),
            });
            if (sidecarResp.ok) {
              const sidecarData = (await sidecarResp.json()) as { xml?: string };
              if (sidecarData.xml) {
                const parsed = parseMspdiXmlToCanonical(
                  sidecarData.xml,
                  resolvedProjectId,
                  resolvedOwnerId,
                  fallbackName
                );
                res.json({
                  kind: 'mpp_sidecar_parsed',
                  inspection: { ...inspection, sidecarParsed: true },
                  ...parsed,
                });
                return;
              }
            }
          } catch {
            // Fall back smoothly to native CFBF extraction below
          }
        }

        // Native OLE2 CFBF automatic extraction
        if (inspection.isValidOle2) {
          const extracted = extractMppBinaryToCanonical(
            buf,
            resolvedProjectId,
            resolvedOwnerId,
            fallbackName
          );
          if (extracted.tasks.length > 0) {
            res.json({
              kind: 'mpp_native_extracted',
              inspection: {
                ...inspection,
                nativeExtracted: true,
                extractedTaskCount: extracted.tasks.length,
                extractedResourceCount: extracted.extractedResourceCount,
              },
              ...extracted,
            });
            return;
          }
          res.json({
            kind: 'mpp_inspection',
            inspection,
            issues: extracted.issues,
          });
          return;
        }

        res.json({
          kind: 'mpp_inspection',
          inspection,
        });
        return;
      }

      if (lower.endsWith('.pdf')) {
        if (!base64Content || typeof base64Content !== 'string') {
          res.status(400).json({ error: 'base64Content is required to inspect .pdf schedules.' });
          return;
        }
        const buf = Buffer.from(base64Content, 'base64');
        if (buf.length > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .pdf file exceeds the 20 MB limit.' });
          return;
        }
        const resolvedProjectId =
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_pdf_${Date.now()}`;
        const resolvedOwnerId =
          typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner';
        const fallbackName = fileName.replace(/\.pdf$/i, '');

        const extracted = await extractMsProjectPdfToCanonical(
          buf,
          resolvedProjectId,
          resolvedOwnerId,
          fallbackName
        );

        if (extracted.isSchedulePdf && extracted.tasks.length > 0) {
          res.json({
            kind: 'msproject_pdf',
            ...extracted,
          });
          return;
        }

        res.json({
          kind: 'reference_attachment',
          tasks: [],
          issues: extracted.issues,
          unsupportedFeatures: ['Automatic Gantt bar extraction from flat or non-schedule PDF files.'],
        });
        return;
      }

      if (lower.endsWith('.xml') && typeof xmlContent === 'string') {
        if (Buffer.byteLength(xmlContent, 'utf8') > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .xml file exceeds the 20 MB limit.' });
          return;
        }
        const parsed = parseMspdiXmlToCanonical(
          xmlContent,
          typeof projectId === 'string' && projectId.length <= 128
            ? projectId
            : `proj_xml_${Date.now()}`,
          typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner',
          fileName.replace(/\.xml$/i, '')
        );
        res.json({
          kind: 'msproject_xml',
          ...parsed,
        });
        return;
      }

      res.status(400).json({ error: 'Unsupported document payload for backend inspection.' });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Document inspection failed.',
      });
    }
  });

  app.post('/api/documents/mpp-diagnostics', (req, res) => {
    try {
      const { fileName, base64Content, htmlContent, htmlFileName, projectId, ownerId } =
        req.body as {
          fileName?: string;
          base64Content?: string;
          htmlContent?: string;
          htmlFileName?: string;
          projectId?: string;
          ownerId?: string;
        };

      const hasMpp = typeof base64Content === 'string' && base64Content.length > 0;
      const hasHtml = typeof htmlContent === 'string' && htmlContent.trim().length > 0;

      if (!hasMpp && !hasHtml) {
        res.status(400).json({
          error: 'Please upload a binary .mpp file and/or an external .html note for diagnostics.',
        });
        return;
      }

      const safeFileName =
        typeof fileName === 'string' && fileName.length <= 255 ? fileName : 'uploaded.mpp';
      const safeHtmlFileName =
        typeof htmlFileName === 'string' && htmlFileName.length <= 255
          ? htmlFileName
          : 'reference.html';

      let mppBuffer: Buffer | null = null;
      if (hasMpp) {
        mppBuffer = Buffer.from(base64Content!, 'base64');
        if (mppBuffer.length > MAX_UPLOAD_BUFFER_BYTES) {
          res.status(413).json({ error: 'Uploaded .mpp file exceeds the 20 MB limit.' });
          return;
        }
      }

      const MAX_HTML_BYTES = 2 * 1024 * 1024;
      if (hasHtml && Buffer.byteLength(htmlContent!, 'utf8') > MAX_HTML_BYTES) {
        res.status(413).json({ error: 'Uploaded .html file exceeds the 2 MB limit.' });
        return;
      }

      const resolvedProjectId =
        typeof projectId === 'string' && projectId.length <= 128
          ? projectId
          : `proj_diag_${Date.now()}`;
      const resolvedOwnerId =
        typeof ownerId === 'string' && ownerId.length <= 128 ? ownerId : 'local_owner';

      const report = inspectMppDiagnostics(
        mppBuffer,
        safeFileName,
        hasHtml ? htmlContent : undefined,
        safeHtmlFileName,
        resolvedProjectId,
        resolvedOwnerId
      );

      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MPP diagnostic inspection failed.',
      });
    }
  });

  app.post('/api/documents/validate-export', (req, res) => {
    try {
      const { project, tasks, format } = req.body as {
        project?: Project;
        tasks?: Task[];
        format?: string;
      };
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }
      const report = validateProjectForExport(project, tasks, format || 'xml');
      res.json(report);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Export validation failed.',
      });
    }
  });

  app.post('/api/documents/export-xml', (req, res) => {
    try {
      const { project, tasks } = req.body as { project?: Project; tasks?: Task[] };
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }
      const validation = validateProjectForExport(project, tasks, 'mspdi_xml');
      const xml = serializeProjectToMspdiXml(project, tasks);
      res.json({ xml, validation });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MSPDI XML generation failed.',
      });
    }
  });

  /**
   * Native binary .mpp export endpoint.
   * Explicitly NEVER renames XML to .mpp. Requires a licensed external Aspose.Tasks sidecar via MPP_SIDECAR_URL.
   */
  app.post('/api/documents/export-mpp', async (req, res) => {
    try {
      const { project, tasks } = req.body as { project?: Project; tasks?: Task[] };
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }
      const sidecarUrl = getValidatedSidecarUrl();
      if (!sidecarUrl) {
        res.status(501).json({
          error: 'NATIVE_MPP_WRITER_NOT_CONFIGURED',
          message:
            'True binary Microsoft Project (.mpp) writing requires an external licensed Aspose.Tasks (.NET) sidecar configured via MPP_SIDECAR_URL. Totale Traxs will never rename an XML file to .mpp.',
          recommendedFallback:
            'Export as validated Microsoft Project XML (.xml), which opens natively in Microsoft Project with calendars, resources, baselines, constraints, and predecessors preserved.',
        });
        return;
      }

      const xml = serializeProjectToMspdiXml(project, tasks);
      const sidecarResp = await fetch(`${sidecarUrl}/export-mpp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectName: project.name, mspdiXml: xml }),
      });

      if (!sidecarResp.ok) {
        res.status(502).json({
          error: 'SIDECAR_EXPORT_FAILED',
          message: `MPP sidecar returned HTTP ${sidecarResp.status}.`,
        });
        return;
      }

      const arrayBuf = await sidecarResp.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      const slug = project.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      res.setHeader('Content-Type', 'application/vnd.ms-project');
      res.setHeader('Content-Disposition', `attachment; filename="${slug}.mpp"`);
      res.send(buf);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'MPP export request failed.',
      });
    }
  });

  app.post('/api/documents/roundtrip-compare', (req, res) => {
    try {
      const { sourceTasks, targetTasks, sourceLabel, targetLabel, testXmlRoundTrip, project } =
        req.body as {
          sourceTasks?: Task[];
          targetTasks?: Task[];
          sourceLabel?: string;
          targetLabel?: string;
          testXmlRoundTrip?: boolean;
          project?: Project;
        };

      if (testXmlRoundTrip && project && Array.isArray(sourceTasks)) {
        const xml = serializeProjectToMspdiXml(project, sourceTasks);
        const reimported = parseMspdiXmlToCanonical(
          xml,
          project.id,
          project.ownerId,
          project.name
        );
        const report = compareProjectsRoundTrip(
          sourceTasks,
          reimported.tasks,
          `${project.name} (Canonical)`,
          `${project.name} (MSPDI XML Round-Trip)`
        );
        res.json({ report, xmlBytes: Buffer.byteLength(xml, 'utf8') });
        return;
      }

      if (!Array.isArray(sourceTasks) || !Array.isArray(targetTasks)) {
        res.status(400).json({ error: 'sourceTasks[] and targetTasks[] are required.' });
        return;
      }

      const report = compareProjectsRoundTrip(
        sourceTasks,
        targetTasks,
        sourceLabel || 'Source Schedule',
        targetLabel || 'Target Schedule'
      );
      res.json({ report });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Round-trip comparison failed.',
      });
    }
  });

  // === Intelligent Project Assistant Route (Server-side Gemini API) ===

  app.post('/api/assistant/command', async (req, res) => {
    try {
      const { command, project, tasks } = req.body as {
        command?: string;
        project?: Project;
        tasks?: Task[];
      };

      if (!command || typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'command text is required.' });
        return;
      }
      if (!project || !Array.isArray(tasks)) {
        res.status(400).json({ error: 'project and tasks[] are required.' });
        return;
      }

      const result = await interpretNaturalLanguageCommand(command.trim(), project, tasks);
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assistant command failed.';
      const status = msg.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: msg });
    }
  });

  // === Vite Dev Middleware or Static Production Build ===

  if (process.env.NODE_ENV !== 'production') {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    if (hmrDisabled) {
      const disabledHmrViteClient = `
const sheetsMap = new Map();
let lastInsertedStyle;

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}

export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}

export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.send(disabledHmrViteClient);
      });
    }

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : true,
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Totale Traxs server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
