"use strict";
/**
 * adapters/ui/local-app/preview-server.ts
 *
 * Local HTTP server for the real browser upload flow, summary preview,
 * and session-only prompt editing UI.
 *
 * Routes:
 *   GET  /summary-preview  — renders PREVIEW_FIXTURE via renderSummaryHtml (TASK-501)
 *   GET  /prompt-edit      — renders session-only prompt editor (TASK-502)
 *   POST /prompt-edit      — applies prompt edits to the in-memory store, redirects to GET
 *
 * Run:
 *   npm run preview
 *
 * Then open in a browser:
 *   http://localhost:3002/summary-preview   — run summary UI
 *   http://localhost:3002/prompt-edit       — prompt editor UI
 *
 * Boundary: uses only Node built-in http module and existing local-app/core modules.
 * No new runtime dependencies added.
 *
 * The server only starts when this file is the Node entry point
 * (require.main === module guard), so importing this module in tests is safe.
 */
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.HINT_RUN_PATH = exports.DIAGRAM_RUN_PATH = exports.RUN_PATH = exports.PROMPT_EDIT_PATH = exports.PREVIEW_PATH = exports.PREVIEW_PORT = void 0;
exports.createPreviewServer = createPreviewServer;
const http = __importStar(require("http"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const summary_renderer_1 = require("./summary-renderer");
const preview_fixture_1 = require("./preview-fixture");
const prompt_editor_1 = require("./prompt-editor");
const run_renderer_1 = require("./run-renderer");
const debug_package_1 = require("./debug-package");
const run_state_1 = require("./run-state");
const upload_handler_1 = require("./upload-handler");
const diagram_upload_handler_1 = require("./diagram-upload-handler");
const diagram_renderer_1 = require("./diagram-renderer");
const hint_renderer_1 = require("./hint-renderer");
const hint_upload_handler_1 = require("./hint-upload-handler");
const store_1 = require("../../../core/prompt-config-store/store");
const default_prompts_1 = require("../../../core/prompt-config-store/default-prompts");
const loader_1 = require("../../config/local-config/loader");
const types_1 = require("../../config/local-config/types");
const run_pipeline_1 = require("../../run-pipeline");
const PREVIEW_PORT = process.env['PREVIEW_PORT']
    ? parseInt(process.env['PREVIEW_PORT'], 10)
    : 3002;
exports.PREVIEW_PORT = PREVIEW_PORT;
const PREVIEW_PATH = '/summary-preview';
exports.PREVIEW_PATH = PREVIEW_PATH;
const PROMPT_EDIT_PATH = '/prompt-edit';
exports.PROMPT_EDIT_PATH = PROMPT_EDIT_PATH;
const PROMPT_EDIT_BLEND_DEFAULTS_PATH = '/prompt-edit/blend-defaults';
const RUN_PATH = '/run';
exports.RUN_PATH = RUN_PATH;
const DIAGRAM_RUN_PATH = '/run-diagrams';
exports.DIAGRAM_RUN_PATH = DIAGRAM_RUN_PATH;
const HINT_RUN_PATH = '/run-hints';
exports.HINT_RUN_PATH = HINT_RUN_PATH;
/**
 * Reads a URL-encoded POST body from an IncomingMessage and returns the raw string.
 * Resolves when the 'end' event fires; rejects on 'error'.
 */
function readBody(req) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        req.on('data', (chunk) => chunks.push(chunk));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
        req.on('error', reject);
    });
}
function writeHtml(res, statusCode, html) {
    const body = Buffer.from(html, 'utf-8');
    res.writeHead(statusCode, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Length': body.length,
    });
    res.end(body);
}
function writeMarkdown(res, filename, markdown) {
    const body = Buffer.from(markdown, 'utf-8');
    res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': body.length,
    });
    res.end(body);
}
function writePng(res, filePath, downloadName) {
    const body = fs.readFileSync(filePath);
    const headers = {
        'Content-Type': 'image/png',
        'Content-Length': body.length,
    };
    if (downloadName) {
        headers['Content-Disposition'] = `attachment; filename="${downloadName}"`;
    }
    res.writeHead(200, headers);
    res.end(body);
}
function redirect(res, location) {
    res.writeHead(303, { Location: location });
    res.end();
}
function formatUnknownError(err) {
    if (err instanceof Error) {
        return err.message;
    }
    if (typeof err === 'string') {
        return err;
    }
    try {
        return JSON.stringify(err, null, 2);
    }
    catch {
        return String(err);
    }
}
function extractFailureContext(err) {
    if (typeof err !== 'object' || err === null) {
        return undefined;
    }
    const record = err;
    return record['segmentationWindow'] !== undefined
        ? { segmentationWindow: record['segmentationWindow'] }
        : undefined;
}
function tryLoadConfigForDebug(loadConfigFn) {
    try {
        return { config: loadConfigFn() };
    }
    catch (err) {
        return { configError: formatUnknownError(err) };
    }
}
function addDebugLinkToSummaryHtml(html, runId) {
    const link = [
        '<body>',
        `  <div class="nav"><a href="/runs/${runId}/debug.md" data-testid="summary-debug-download-link" download>Download Debug Package (.md)</a></div>`,
    ].join('\n');
    return html.replace('<body>', link);
}
function withPreviewUrls(summary, localRunId, outputDir) {
    return {
        ...summary,
        targets: summary.targets.map((target) => ({
            ...target,
            ...(target.local_output_path !== undefined &&
                outputDir !== undefined &&
                isPathInsideDirectory(target.local_output_path, outputDir)
                ? { preview_url: `/runs/${localRunId}/preview/${encodeURIComponent(target.target_id)}` }
                : {}),
        })),
    };
}
function isPathInsideDirectory(filePath, directory) {
    const resolvedFile = path.resolve(filePath);
    const resolvedDirectory = path.resolve(directory);
    return resolvedFile === resolvedDirectory ||
        resolvedFile.startsWith(`${resolvedDirectory}${path.sep}`);
}
function loadConfigForForm(loadConfigFn) {
    try {
        return { config: loadConfigFn() };
    }
    catch (err) {
        if (err instanceof types_1.ConfigMissingError) {
            return { missingKeys: err.missingKeys };
        }
        throw err;
    }
}
function startRun(recordId, input, runFullPipelineFn) {
    (0, run_state_1.markRunStatus)(recordId, 'running');
    (0, run_state_1.appendRunLog)(recordId, 'app', 'Run queued from browser upload');
    void runFullPipelineFn(input)
        .then((summary) => {
        (0, run_state_1.appendRunLog)(recordId, 'app', 'Run completed');
        (0, run_state_1.markRunSucceeded)(recordId, summary);
    })
        .catch((err) => {
        const message = formatUnknownError(err);
        (0, run_state_1.appendRunLog)(recordId, 'app', `Run failed: ${message}`);
        (0, run_state_1.markRunFailed)(recordId, message, extractFailureContext(err));
    });
}
function startDiagramRun(recordId, input, runDiagramPipelineFn) {
    (0, run_state_1.markDiagramRunStatus)(recordId, 'running');
    (0, run_state_1.appendDiagramRunLog)(recordId, 'app', 'Diagram run queued from browser upload');
    // Inject onLog so log events flow into the run record.
    const wrappedInput = {
        ...input,
        onLog: (event) => (0, run_state_1.appendDiagramRunLog)(recordId, event.stage, event.message, event.timestamp),
    };
    void runDiagramPipelineFn(wrappedInput)
        .then((result) => {
        (0, run_state_1.appendDiagramRunLog)(recordId, 'app', 'Diagram run completed');
        (0, run_state_1.markDiagramRunSucceeded)(recordId, result);
    })
        .catch((err) => {
        const message = formatUnknownError(err);
        (0, run_state_1.appendDiagramRunLog)(recordId, 'app', `Diagram run failed: ${message}`);
        (0, run_state_1.markDiagramRunFailed)(recordId, message);
    });
}
function startHintRun(recordId, input, runHintPipelineFn) {
    (0, run_state_1.markHintRunStatus)(recordId, 'running');
    (0, run_state_1.appendHintRunLog)(recordId, 'app', 'Hint run queued from browser upload');
    const wrappedInput = {
        ...input,
        onLog: (event) => (0, run_state_1.appendHintRunLog)(recordId, event.stage, event.message, event.timestamp),
    };
    void runHintPipelineFn(wrappedInput)
        .then((result) => {
        (0, run_state_1.appendHintRunLog)(recordId, 'app', 'Hint run completed');
        (0, run_state_1.markHintRunSucceeded)(recordId, result);
    })
        .catch((err) => {
        const message = formatUnknownError(err);
        (0, run_state_1.appendHintRunLog)(recordId, 'app', `Hint run failed: ${message}`);
        (0, run_state_1.markHintRunFailed)(recordId, message);
    });
}
function startHintRunAll(recordId, baseInput, runHintPipelineFn) {
    (0, run_state_1.markHintRunStatus)(recordId, 'running');
    (0, run_state_1.appendHintRunLog)(recordId, 'app', 'Running all three annotation methods in parallel');
    const methods = ['overlay', 'image-gen', 'blend'];
    const promises = methods.map((method) => {
        const methodOutputDir = path.join(baseInput.outputDir, method);
        return runHintPipelineFn({
            ...baseInput,
            method,
            outputDir: methodOutputDir,
            onLog: (event) => (0, run_state_1.appendHintRunLog)(recordId, `${method}/${event.stage}`, event.message, event.timestamp),
        });
    });
    void Promise.allSettled(promises).then((results) => {
        const allResults = {};
        const errors = [];
        methods.forEach((method, i) => {
            const r = results[i];
            if (r.status === 'fulfilled') {
                allResults[method] = r.value;
                (0, run_state_1.appendHintRunLog)(recordId, 'app', `${method}: completed`);
            }
            else {
                const message = formatUnknownError(r.reason);
                errors.push(`${method}: ${message}`);
                (0, run_state_1.appendHintRunLog)(recordId, 'app', `${method}: failed — ${message}`);
            }
        });
        if (Object.keys(allResults).length > 0) {
            (0, run_state_1.appendHintRunLog)(recordId, 'app', `All methods finished. ${Object.keys(allResults).length}/3 succeeded.`);
            (0, run_state_1.markHintRunAllSucceeded)(recordId, allResults);
        }
        else {
            (0, run_state_1.markHintRunFailed)(recordId, `All methods failed: ${errors.join('; ')}`);
        }
    });
}
function createPreviewServer(options = {}) {
    const loadConfigFn = options.loadConfigFn ?? loader_1.loadConfig;
    const parsePdfUploadFn = options.parsePdfUploadFn ?? upload_handler_1.parsePdfUpload;
    const runFullPipelineFn = options.runFullPipelineFn ?? run_pipeline_1.runFullPipeline;
    const parseDiagramUploadFn = options.parseDiagramUploadFn ?? diagram_upload_handler_1.parseDiagramUpload;
    const runDiagramPipelineFn = options.runDiagramPipelineFn ?? run_pipeline_1.runDiagramPipeline;
    const parseHintUploadFn = options.parseHintUploadFn ?? hint_upload_handler_1.parseHintUpload;
    const runHintPipelineFn = options.runHintPipelineFn ?? run_pipeline_1.runHintPipeline;
    return http.createServer((req, res) => {
        const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
        if (req.method === 'GET' && url.pathname === '/') {
            redirect(res, RUN_PATH);
            return;
        }
        // ── GET /run ─────────────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === RUN_PATH) {
            try {
                const loaded = loadConfigForForm(loadConfigFn);
                writeHtml(res, 200, (0, run_renderer_1.renderRunFormHtml)({
                    configReady: loaded.config !== undefined,
                    missingKeys: loaded.missingKeys,
                    maxUploadMb: upload_handler_1.MAX_UPLOAD_BYTES / (1024 * 1024),
                }));
            }
            catch (err) {
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, run_renderer_1.renderRunErrorHtml)('Config Error', message));
            }
            return;
        }
        // ── POST /run ────────────────────────────────────────────────────────
        if (req.method === 'POST' && url.pathname === RUN_PATH) {
            let config;
            try {
                config = loadConfigFn();
            }
            catch (err) {
                req.resume();
                if (err instanceof types_1.ConfigMissingError) {
                    writeHtml(res, 400, (0, run_renderer_1.renderRunErrorHtml)('Config Missing', `Missing config: ${err.missingKeys.join(', ')}`));
                    return;
                }
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, run_renderer_1.renderRunErrorHtml)('Config Error', message));
                return;
            }
            parsePdfUploadFn(req, config.OUTPUT_DIR)
                .then((upload) => {
                const promptSnapshot = (0, store_1.capturePromptSnapshot)();
                const record = (0, run_state_1.createRunRecord)({
                    runLabel: upload.runLabel,
                    pdfFileName: upload.originalFileName,
                    pdfFilePath: upload.pdfFilePath,
                    outputDir: config.OUTPUT_DIR,
                    extractionFields: upload.extractionFields,
                    promptSnapshot,
                });
                (0, run_state_1.appendRunLog)(record.id, 'upload', `Uploaded ${upload.originalFileName}`);
                if (upload.extractionFields.length > 0) {
                    (0, run_state_1.appendRunLog)(record.id, 'upload', `Configured extraction fields: ${upload.extractionFields.map((f) => f.key).join(', ')}`);
                }
                startRun(record.id, {
                    pdfFilePaths: [upload.pdfFilePath],
                    runLabel: upload.runLabel,
                    config,
                    extractionFields: upload.extractionFields,
                    promptSnapshot,
                    onLog: (event) => (0, run_state_1.appendRunLog)(record.id, event.stage, event.message, event.timestamp),
                }, runFullPipelineFn);
                redirect(res, `/runs/${record.id}`);
            })
                .catch((err) => {
                const message = formatUnknownError(err);
                const statusCode = typeof err.statusCode === 'number'
                    ? err.statusCode
                    : 400;
                writeHtml(res, statusCode, (0, run_renderer_1.renderRunErrorHtml)('Upload Error', message));
            });
            return;
        }
        // ── GET /runs/:runId/preview/:targetId ──────────────────────────────
        const previewMatch = url.pathname.match(/^\/runs\/([^/]+)\/preview\/([^/]+)$/);
        if (req.method === 'GET' && previewMatch) {
            const record = (0, run_state_1.getRunRecord)(previewMatch[1]);
            const targetId = decodeURIComponent(previewMatch[2]);
            const target = record?.summary?.targets.find((entry) => entry.target_id === targetId);
            if (!record ||
                !target?.local_output_path ||
                !record.outputDir ||
                !isPathInsideDirectory(target.local_output_path, record.outputDir) ||
                !fs.existsSync(target.local_output_path)) {
                writeHtml(res, 404, (0, run_renderer_1.renderRunErrorHtml)('Preview Not Found', `No preview found for ${targetId}`));
                return;
            }
            writePng(res, target.local_output_path);
            return;
        }
        // ── GET /runs/:runId/source-pdf ──────────────────────────────────────
        const sourcePdfMatch = url.pathname.match(/^\/runs\/([^/]+)\/source-pdf$/);
        if (req.method === 'GET' && sourcePdfMatch) {
            const record = (0, run_state_1.getRunRecord)(sourcePdfMatch[1]);
            if (!record ||
                !record.pdfFilePath ||
                !record.outputDir ||
                !isPathInsideDirectory(record.pdfFilePath, path.join(record.outputDir, 'uploads')) ||
                !fs.existsSync(record.pdfFilePath)) {
                writeHtml(res, 404, (0, run_renderer_1.renderRunErrorHtml)('PDF Not Found', 'Source PDF not available for this run.'));
                return;
            }
            const body = fs.readFileSync(record.pdfFilePath);
            res.writeHead(200, {
                'Content-Type': 'application/pdf',
                'Content-Length': body.length,
            });
            res.end(body);
            return;
        }
        // ── GET /runs/:runId, /runs/:runId/summary, /runs/:runId/debug.md ───
        const runMatch = url.pathname.match(/^\/runs\/([^/]+)(?:\/(summary|debug\.md))?$/);
        if (req.method === 'GET' && runMatch) {
            const record = (0, run_state_1.getRunRecord)(runMatch[1]);
            if (!record) {
                writeHtml(res, 404, (0, run_renderer_1.renderRunErrorHtml)('Run Not Found', `No run found for ${runMatch[1]}`));
                return;
            }
            if (runMatch[2] === 'debug.md') {
                const loaded = tryLoadConfigForDebug(loadConfigFn);
                writeMarkdown(res, `${record.id}-debug.md`, (0, debug_package_1.renderRunDebugMarkdown)({
                    record,
                    config: loaded.config,
                    configError: loaded.configError,
                }));
                return;
            }
            if (runMatch[2] === 'summary') {
                if (!record.summary) {
                    writeHtml(res, 200, (0, run_renderer_1.renderRunStatusHtml)(record));
                    return;
                }
                const sourcePdfUrl = record.pdfFilePath ? `/runs/${record.id}/source-pdf` : undefined;
                writeHtml(res, 200, addDebugLinkToSummaryHtml((0, summary_renderer_1.renderSummaryHtml)(withPreviewUrls(record.summary, record.id, record.outputDir), { sourcePdfUrl }), record.id));
                return;
            }
            writeHtml(res, 200, (0, run_renderer_1.renderRunStatusHtml)(record));
            return;
        }
        // ── GET /summary-preview ─────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === PREVIEW_PATH) {
            writeHtml(res, 200, (0, summary_renderer_1.renderSummaryHtml)(preview_fixture_1.PREVIEW_FIXTURE));
            return;
        }
        // ── GET /prompt-edit ─────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === PROMPT_EDIT_PATH) {
            writeHtml(res, 200, (0, prompt_editor_1.renderPromptEditorHtml)((0, store_1.getPromptConfig)()));
            return;
        }
        // ── POST /prompt-edit ─────────────────────────────────────────────────
        if (req.method === 'POST' && url.pathname === PROMPT_EDIT_PATH) {
            readBody(req).then((rawBody) => {
                const params = new URLSearchParams(rawBody);
                const agent1 = params.get('agent1Prompt') ?? '';
                const reviewer = params.get('reviewerPrompt') ?? '';
                const agent2 = params.get('agent2Prompt') ?? '';
                const hintImageGen = params.get('hintImageGenPrompt') ?? '';
                const hintOverlay = params.get('hintOverlayPrompt') ?? '';
                const hintBlendRender = params.get('hintBlendRenderPrompt') ?? '';
                (0, store_1.setAgent1Prompt)(agent1);
                (0, store_1.setReviewerPrompt)(reviewer);
                (0, store_1.setAgent2Prompt)(agent2);
                (0, store_1.setHintImageGenPrompt)(hintImageGen);
                (0, store_1.setHintOverlayPrompt)(hintOverlay);
                (0, store_1.setHintBlendRenderPrompt)(hintBlendRender);
                // Redirect back to GET to show the saved state (POST-Redirect-GET pattern).
                res.writeHead(302, { Location: PROMPT_EDIT_PATH });
                res.end();
            }).catch(() => {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Internal error reading form body.\n');
            });
            return;
        }
        // ── POST /prompt-edit/blend-defaults ──────────────────────────────────
        // Save / reset a single blend-mode field in the session prompt store.
        // Called by the run page and blend results page via fetch (see
        // renderBlendHelperScript in hint-renderer.ts). Returns 200 on success;
        // the client reloads the originating page to pick up the new value.
        if (req.method === 'POST' && url.pathname === PROMPT_EDIT_BLEND_DEFAULTS_PATH) {
            readBody(req).then((rawBody) => {
                const params = new URLSearchParams(rawBody);
                const field = params.get('field');
                const action = params.get('action');
                const value = params.get('value') ?? '';
                if (field !== 'blendOverlayPrompt' && field !== 'blendRenderPrompt' && field !== 'blendOverlaySchema') {
                    res.writeHead(400, { 'Content-Type': 'text/plain' });
                    res.end(`Invalid field: ${field}\n`);
                    return;
                }
                if (action !== 'save' && action !== 'reset') {
                    res.writeHead(400, { 'Content-Type': 'text/plain' });
                    res.end(`Invalid action: ${action}\n`);
                    return;
                }
                // Validate JSON-shape for schema saves before mutating the store.
                if (action === 'save' && field === 'blendOverlaySchema') {
                    try {
                        const parsed = JSON.parse(value);
                        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                            throw new Error('Schema must be a JSON object');
                        }
                    }
                    catch (err) {
                        res.writeHead(400, { 'Content-Type': 'text/plain' });
                        res.end(`Invalid schema JSON: ${err.message}\n`);
                        return;
                    }
                }
                // Resolve final value: explicit value on save, hardcoded default on reset.
                const nextValue = action === 'save'
                    ? value
                    : (field === 'blendOverlayPrompt' ? default_prompts_1.DEFAULT_HINT_OVERLAY_PROMPT
                        : field === 'blendRenderPrompt' ? default_prompts_1.DEFAULT_HINT_BLEND_RENDER_PROMPT
                            : default_prompts_1.DEFAULT_HINT_OVERLAY_SCHEMA_JSON);
                if (field === 'blendOverlayPrompt')
                    (0, store_1.setHintOverlayPrompt)(nextValue);
                else if (field === 'blendRenderPrompt')
                    (0, store_1.setHintBlendRenderPrompt)(nextValue);
                else
                    (0, store_1.setHintOverlaySchema)(nextValue);
                res.writeHead(200, { 'Content-Type': 'text/plain' });
                res.end('OK');
            }).catch(() => {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Internal error reading form body.\n');
            });
            return;
        }
        // ── GET /run-diagrams ────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === DIAGRAM_RUN_PATH) {
            try {
                const loaded = loadConfigForForm(loadConfigFn);
                writeHtml(res, 200, (0, diagram_renderer_1.renderDiagramFormHtml)({
                    configReady: loaded.config !== undefined,
                    missingKeys: loaded.missingKeys,
                    maxUploadMb: diagram_upload_handler_1.MAX_DIAGRAM_UPLOAD_BYTES / (1024 * 1024),
                }));
            }
            catch (err) {
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, diagram_renderer_1.renderDiagramErrorHtml)('Config Error', message));
            }
            return;
        }
        // ── POST /run-diagrams ───────────────────────────────────────────────
        if (req.method === 'POST' && url.pathname === DIAGRAM_RUN_PATH) {
            let config;
            try {
                config = loadConfigFn();
            }
            catch (err) {
                req.resume();
                if (err instanceof types_1.ConfigMissingError) {
                    writeHtml(res, 400, (0, diagram_renderer_1.renderDiagramErrorHtml)('Config Missing', `Missing config: ${err.missingKeys.join(', ')}`));
                    return;
                }
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, diagram_renderer_1.renderDiagramErrorHtml)('Config Error', message));
                return;
            }
            parseDiagramUploadFn(req, config.OUTPUT_DIR)
                .then((upload) => {
                const record = (0, run_state_1.createDiagramRunRecord)({
                    imageFileName: upload.originalFileName,
                    imageFilePath: upload.imageFilePath,
                    outputDir: config.OUTPUT_DIR,
                });
                const runOutputDir = path.join(config.OUTPUT_DIR, 'diagram-runs', record.id);
                // Stash the per-run output dir so the preview route can validate paths.
                record.runOutputDir = runOutputDir;
                (0, run_state_1.appendDiagramRunLog)(record.id, 'upload', `Uploaded ${upload.originalFileName}`);
                startDiagramRun(record.id, {
                    sourceImagePath: upload.imageFilePath,
                    outputDir: runOutputDir,
                    config,
                }, runDiagramPipelineFn);
                redirect(res, `/diagram-runs/${record.id}`);
            })
                .catch((err) => {
                const message = formatUnknownError(err);
                const statusCode = typeof err.statusCode === 'number'
                    ? err.statusCode
                    : 400;
                writeHtml(res, statusCode, (0, diagram_renderer_1.renderDiagramErrorHtml)('Upload Error', message));
            });
            return;
        }
        // ── GET /diagram-runs/:id/overlay ────────────────────────────────────
        const diagramOverlayMatch = url.pathname.match(/^\/diagram-runs\/([^/]+)\/overlay$/);
        if (req.method === 'GET' && diagramOverlayMatch) {
            const record = (0, run_state_1.getDiagramRunRecord)(diagramOverlayMatch[1]);
            if (!record ||
                !record.result?.overlay_image_path ||
                !record.runOutputDir ||
                !isPathInsideDirectory(record.result.overlay_image_path, record.runOutputDir) ||
                !fs.existsSync(record.result.overlay_image_path)) {
                writeHtml(res, 404, (0, diagram_renderer_1.renderDiagramErrorHtml)('Overlay Not Found', `No overlay for ${diagramOverlayMatch[1]}`));
                return;
            }
            writePng(res, record.result.overlay_image_path);
            return;
        }
        // ── GET /diagram-runs/:id/crops/:index ───────────────────────────────
        const diagramCropMatch = url.pathname.match(/^\/diagram-runs\/([^/]+)\/crops\/(\d+)$/);
        if (req.method === 'GET' && diagramCropMatch) {
            const record = (0, run_state_1.getDiagramRunRecord)(diagramCropMatch[1]);
            const index = Number(diagramCropMatch[2]);
            const diagram = record?.result?.diagrams.find((d) => d.diagram_index === index && d.status === 'ok');
            if (!record ||
                !diagram ||
                diagram.status !== 'ok' ||
                !record.runOutputDir ||
                !isPathInsideDirectory(diagram.output_file_path, record.runOutputDir) ||
                !fs.existsSync(diagram.output_file_path)) {
                writeHtml(res, 404, (0, diagram_renderer_1.renderDiagramErrorHtml)('Crop Not Found', `No diagram crop ${index} for run ${diagramCropMatch[1]}`));
                return;
            }
            const wantDownload = url.searchParams.has('dl');
            const filename = `crop_${diagram.diagram_index}.png`;
            writePng(res, diagram.output_file_path, wantDownload ? filename : undefined);
            return;
        }
        // ── GET /diagram-runs/:id ────────────────────────────────────────────
        const diagramRunMatch = url.pathname.match(/^\/diagram-runs\/([^/]+)$/);
        if (req.method === 'GET' && diagramRunMatch) {
            const record = (0, run_state_1.getDiagramRunRecord)(diagramRunMatch[1]);
            if (!record) {
                writeHtml(res, 404, (0, diagram_renderer_1.renderDiagramErrorHtml)('Run Not Found', `No diagram run for ${diagramRunMatch[1]}`));
                return;
            }
            if (record.status === 'succeeded' && record.result) {
                writeHtml(res, 200, (0, diagram_renderer_1.renderDiagramResultsHtml)(record));
            }
            else {
                writeHtml(res, 200, (0, diagram_renderer_1.renderDiagramStatusHtml)(record));
            }
            return;
        }
        // ── GET /run-hints ────────────────────────────────────────────────────
        if (req.method === 'GET' && url.pathname === HINT_RUN_PATH) {
            try {
                const loaded = loadConfigForForm(loadConfigFn);
                const promptState = (0, store_1.getPromptConfig)();
                writeHtml(res, 200, (0, hint_renderer_1.renderHintFormHtml)({
                    configReady: loaded.config !== undefined,
                    missingKeys: loaded.missingKeys,
                    maxUploadMb: hint_upload_handler_1.MAX_HINT_UPLOAD_BYTES / (1024 * 1024),
                    blendOverlayPrompt: promptState.hintOverlayPrompt,
                    blendRenderPrompt: promptState.hintBlendRenderPrompt,
                    blendOverlaySchema: promptState.hintOverlaySchema,
                }));
            }
            catch (err) {
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, hint_renderer_1.renderHintErrorHtml)('Config Error', message));
            }
            return;
        }
        // ── POST /run-hints ─────────────────────────────────────────────────
        if (req.method === 'POST' && url.pathname === HINT_RUN_PATH) {
            let config;
            try {
                config = loadConfigFn();
            }
            catch (err) {
                req.resume();
                if (err instanceof types_1.ConfigMissingError) {
                    writeHtml(res, 400, (0, hint_renderer_1.renderHintErrorHtml)('Config Missing', `Missing config: ${err.missingKeys.join(', ')}`));
                    return;
                }
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, hint_renderer_1.renderHintErrorHtml)('Config Error', message));
                return;
            }
            parseHintUploadFn(req, config.OUTPUT_DIR)
                .then((upload) => {
                const runOutputDir = path.join(config.OUTPUT_DIR, 'hint-runs', `hint_${Date.now()}`);
                // Blend override fields are forwarded ONLY when method === 'blend'.
                // For overlay/image-gen/all the request payload to the runner is
                // identical to before this feature was added.
                const isBlend = upload.method === 'blend';
                const record = (0, run_state_1.createHintRunRecord)({
                    imageFileName: upload.originalFileName,
                    imageFilePath: upload.imageFilePath,
                    hintText: upload.hintText,
                    method: upload.method,
                    outputDir: config.OUTPUT_DIR,
                    runOutputDir,
                    blendOverlayPromptUsed: isBlend ? upload.blendOverlayPrompt : undefined,
                    blendRenderPromptUsed: isBlend ? upload.blendRenderPrompt : undefined,
                    blendOverlaySchemaUsed: isBlend ? upload.blendOverlaySchema : undefined,
                });
                (0, run_state_1.appendHintRunLog)(record.id, 'upload', `Uploaded ${upload.originalFileName}`);
                if (upload.hintText) {
                    (0, run_state_1.appendHintRunLog)(record.id, 'upload', `Hint: ${upload.hintText}`);
                }
                (0, run_state_1.appendHintRunLog)(record.id, 'upload', `Method: ${upload.method}`);
                if (upload.method === 'all') {
                    startHintRunAll(record.id, {
                        sourceImagePath: upload.imageFilePath,
                        outputDir: runOutputDir,
                        config,
                        hintText: upload.hintText,
                    }, runHintPipelineFn);
                }
                else {
                    startHintRun(record.id, {
                        sourceImagePath: upload.imageFilePath,
                        outputDir: runOutputDir,
                        config,
                        method: upload.method,
                        hintText: upload.hintText,
                        ...(isBlend && upload.blendOverlayPrompt !== undefined
                            ? { blendOverlayPromptOverride: upload.blendOverlayPrompt } : {}),
                        ...(isBlend && upload.blendRenderPrompt !== undefined
                            ? { blendRenderPromptOverride: upload.blendRenderPrompt } : {}),
                        ...(isBlend && upload.blendOverlaySchema !== undefined
                            ? { blendOverlaySchemaOverride: upload.blendOverlaySchema } : {}),
                    }, runHintPipelineFn);
                }
                redirect(res, `/hint-runs/${record.id}`);
            })
                .catch((err) => {
                const message = formatUnknownError(err);
                const statusCode = typeof err.statusCode === 'number'
                    ? err.statusCode
                    : 400;
                writeHtml(res, statusCode, (0, hint_renderer_1.renderHintErrorHtml)('Upload Error', message));
            });
            return;
        }
        // ── GET /hint-runs/:id/result/:method ─────────────────────────────
        const hintMethodResultMatch = url.pathname.match(/^\/hint-runs\/([^/]+)\/result\/(overlay|image-gen|blend)$/);
        if (req.method === 'GET' && hintMethodResultMatch) {
            const record = (0, run_state_1.getHintRunRecord)(hintMethodResultMatch[1]);
            const method = hintMethodResultMatch[2];
            const methodResult = record?.allResults?.[method];
            if (!record ||
                !methodResult?.annotatedImagePath ||
                !record.runOutputDir ||
                !isPathInsideDirectory(methodResult.annotatedImagePath, record.runOutputDir) ||
                !fs.existsSync(methodResult.annotatedImagePath)) {
                writeHtml(res, 404, (0, hint_renderer_1.renderHintErrorHtml)('Result Not Found', `No ${method} result for ${hintMethodResultMatch[1]}`));
                return;
            }
            writePng(res, methodResult.annotatedImagePath);
            return;
        }
        // ── GET /hint-runs/:id/result ───────────────────────────────────────
        const hintResultMatch = url.pathname.match(/^\/hint-runs\/([^/]+)\/result$/);
        if (req.method === 'GET' && hintResultMatch) {
            const record = (0, run_state_1.getHintRunRecord)(hintResultMatch[1]);
            if (!record ||
                !record.result?.annotatedImagePath ||
                !record.runOutputDir ||
                !isPathInsideDirectory(record.result.annotatedImagePath, record.runOutputDir) ||
                !fs.existsSync(record.result.annotatedImagePath)) {
                writeHtml(res, 404, (0, hint_renderer_1.renderHintErrorHtml)('Result Not Found', `No result for ${hintResultMatch[1]}`));
                return;
            }
            writePng(res, record.result.annotatedImagePath);
            return;
        }
        // ── GET /hint-runs/:id/source ───────────────────────────────────────
        const hintSourceMatch = url.pathname.match(/^\/hint-runs\/([^/]+)\/source$/);
        if (req.method === 'GET' && hintSourceMatch) {
            const record = (0, run_state_1.getHintRunRecord)(hintSourceMatch[1]);
            if (!record ||
                !record.imageFilePath ||
                !fs.existsSync(record.imageFilePath)) {
                writeHtml(res, 404, (0, hint_renderer_1.renderHintErrorHtml)('Source Not Found', `No source for ${hintSourceMatch[1]}`));
                return;
            }
            writePng(res, record.imageFilePath);
            return;
        }
        // ── POST /hint-runs/:id/retry-blend ──────────────────────────────────
        // Re-run blend mode on an existing hint run's source image with new
        // prompt/schema overrides parsed from the form body. Always creates a NEW
        // hint-run-id so prior history is preserved. Idempotent failure paths:
        // 404 if record / source image is missing; 400 on invalid schema JSON.
        const retryBlendMatch = url.pathname.match(/^\/hint-runs\/([^/]+)\/retry-blend$/);
        if (req.method === 'POST' && retryBlendMatch) {
            const sourceRecord = (0, run_state_1.getHintRunRecord)(retryBlendMatch[1]);
            if (!sourceRecord ||
                !sourceRecord.imageFilePath ||
                !fs.existsSync(sourceRecord.imageFilePath)) {
                writeHtml(res, 404, (0, hint_renderer_1.renderHintErrorHtml)('Source Not Found', `Cannot retry — original source image missing for ${retryBlendMatch[1]}.`));
                return;
            }
            let config;
            try {
                config = loadConfigFn();
            }
            catch (err) {
                if (err instanceof types_1.ConfigMissingError) {
                    writeHtml(res, 400, (0, hint_renderer_1.renderHintErrorHtml)('Config Missing', `Missing config: ${err.missingKeys.join(', ')}`));
                    return;
                }
                const message = formatUnknownError(err);
                writeHtml(res, 500, (0, hint_renderer_1.renderHintErrorHtml)('Config Error', message));
                return;
            }
            readBody(req).then((rawBody) => {
                const params = new URLSearchParams(rawBody);
                const blendOverlayPrompt = params.get('blendOverlayPrompt') ?? '';
                const blendRenderPrompt = params.get('blendRenderPrompt') ?? '';
                const blendOverlaySchema = params.get('blendOverlaySchema') ?? '';
                // Light schema sanity check before kicking off a run.
                if (blendOverlaySchema.trim().length > 0) {
                    try {
                        const parsed = JSON.parse(blendOverlaySchema);
                        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
                            throw new Error('Schema must be a JSON object');
                        }
                    }
                    catch (err) {
                        writeHtml(res, 400, (0, hint_renderer_1.renderHintErrorHtml)('Invalid Schema', `Schema JSON did not parse: ${err.message}`));
                        return;
                    }
                }
                const runOutputDir = path.join(config.OUTPUT_DIR, 'hint-runs', `hint_${Date.now()}`);
                const newRecord = (0, run_state_1.createHintRunRecord)({
                    imageFileName: sourceRecord.imageFileName,
                    imageFilePath: sourceRecord.imageFilePath,
                    hintText: sourceRecord.hintText,
                    method: 'blend',
                    outputDir: config.OUTPUT_DIR,
                    runOutputDir,
                    blendOverlayPromptUsed: blendOverlayPrompt,
                    blendRenderPromptUsed: blendRenderPrompt,
                    blendOverlaySchemaUsed: blendOverlaySchema,
                });
                (0, run_state_1.appendHintRunLog)(newRecord.id, 'upload', `Retry from ${sourceRecord.id}`);
                startHintRun(newRecord.id, {
                    sourceImagePath: sourceRecord.imageFilePath,
                    outputDir: runOutputDir,
                    config,
                    method: 'blend',
                    hintText: sourceRecord.hintText,
                    blendOverlayPromptOverride: blendOverlayPrompt,
                    blendRenderPromptOverride: blendRenderPrompt,
                    blendOverlaySchemaOverride: blendOverlaySchema,
                }, runHintPipelineFn);
                redirect(res, `/hint-runs/${newRecord.id}`);
            }).catch(() => {
                res.writeHead(500, { 'Content-Type': 'text/plain' });
                res.end('Internal error reading form body.\n');
            });
            return;
        }
        // ── GET /hint-runs/:id ──────────────────────────────────────────────
        const hintRunMatch = url.pathname.match(/^\/hint-runs\/([^/]+)$/);
        if (req.method === 'GET' && hintRunMatch) {
            const record = (0, run_state_1.getHintRunRecord)(hintRunMatch[1]);
            if (!record) {
                writeHtml(res, 404, (0, hint_renderer_1.renderHintErrorHtml)('Run Not Found', `No hint run for ${hintRunMatch[1]}`));
                return;
            }
            if (record.status === 'succeeded' && record.allResults) {
                writeHtml(res, 200, (0, hint_renderer_1.renderHintAllResultsHtml)(record));
            }
            else if (record.status === 'succeeded' && record.result) {
                writeHtml(res, 200, (0, hint_renderer_1.renderHintResultsHtml)(record));
            }
            else {
                writeHtml(res, 200, (0, hint_renderer_1.renderHintStatusHtml)(record));
            }
            return;
        }
        // ── 404 for anything else ─────────────────────────────────────────────
        const msg = [
            `Not found. Available routes:`,
            `  http://localhost:${PREVIEW_PORT}${RUN_PATH}`,
            `  http://localhost:${PREVIEW_PORT}${DIAGRAM_RUN_PATH}`,
            `  http://localhost:${PREVIEW_PORT}${HINT_RUN_PATH}`,
            `  http://localhost:${PREVIEW_PORT}${PREVIEW_PATH}`,
            `  http://localhost:${PREVIEW_PORT}${PROMPT_EDIT_PATH}`,
            '',
        ].join('\n');
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end(msg);
    });
}
if (require.main === module) {
    const server = createPreviewServer();
    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            console.error(`Port ${PREVIEW_PORT} is already in use.`);
            console.error(`An app server is probably already running at http://localhost:${PREVIEW_PORT}${RUN_PATH}`);
            console.error(`Stop the old server with Ctrl+C in its terminal, or run:`);
            console.error(`  lsof -nP -iTCP:${PREVIEW_PORT} -sTCP:LISTEN`);
            console.error(`  kill <PID>`);
            console.error(`Or start this app on another port:`);
            console.error(`  PREVIEW_PORT=3003 npm run app`);
            process.exit(1);
        }
        throw err;
    });
    server.listen(PREVIEW_PORT, '127.0.0.1', () => {
        console.log('Preview server running.');
        console.log(`Run UI:      http://localhost:${PREVIEW_PORT}${RUN_PATH}`);
        console.log(`Summary UI:  http://localhost:${PREVIEW_PORT}${PREVIEW_PATH}`);
        console.log(`Prompt edit: http://localhost:${PREVIEW_PORT}${PROMPT_EDIT_PATH}`);
        console.log('Press Ctrl+C to stop.');
    });
}
//# sourceMappingURL=preview-server.js.map