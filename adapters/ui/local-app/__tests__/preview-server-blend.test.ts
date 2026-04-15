/**
 * adapters/ui/local-app/__tests__/preview-server-blend.test.ts
 *
 * Tests for the blend-defaults endpoint and the blend retry endpoint
 * exposed by the preview server.
 */

import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createPreviewServer } from '../preview-server';
import { resetRunRecordsForTests, createHintRunRecord } from '../run-state';
import {
  resetPromptConfig,
  getPromptConfig,
} from '../../../../core/prompt-config-store/store';
import {
  DEFAULT_HINT_OVERLAY_PROMPT,
  DEFAULT_HINT_BLEND_RENDER_PROMPT,
  DEFAULT_HINT_OVERLAY_SCHEMA_JSON,
} from '../../../../core/prompt-config-store/default-prompts';
import type { LocalConfig } from '../../../config/local-config/types';
import type { RunHintPipelineInput, HintPipelineResult } from '../../../run-pipeline';

function request(port: number, method: string, requestPath: string, body = '', contentType?: string): Promise<{
  statusCode: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}> {
  return new Promise((resolve, reject) => {
    const headers: http.OutgoingHttpHeaders = body === ''
      ? {}
      : {
          'Content-Type': contentType ?? 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
        };
    const req = http.request({
      host: '127.0.0.1',
      port,
      method,
      path: requestPath,
      headers,
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => resolve({
        statusCode: res.statusCode ?? 0,
        headers: res.headers,
        body: Buffer.concat(chunks).toString('utf-8'),
      }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

describe('preview server — blend defaults & retry routes', () => {
  let server: http.Server;
  let port: number;
  let workDir: string;
  let sourcePngPath: string;
  let pipelineInputs: RunHintPipelineInput[];

  const buildConfig = (): LocalConfig => ({
    GEMINI_API_KEY: 'test-key',
    DRIVE_FOLDER_ID: 'unused',
    OAUTH_TOKEN_PATH: '/tmp/unused.json',
    OUTPUT_DIR: workDir,
  });

  beforeEach((done) => {
    resetRunRecordsForTests();
    resetPromptConfig();
    pipelineInputs = [];
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'preview-blend-'));
    sourcePngPath = path.join(workDir, 'source.png');
    fs.writeFileSync(sourcePngPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));

    server = createPreviewServer({
      loadConfigFn: () => buildConfig(),
      runHintPipelineFn: async (input): Promise<HintPipelineResult> => {
        pipelineInputs.push(input);
        const out = path.join(input.outputDir, 'annotated.png');
        fs.mkdirSync(input.outputDir, { recursive: true });
        fs.writeFileSync(out, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
        return { annotatedImagePath: out, method: input.method as 'blend' };
      },
    });
    server.listen(0, '127.0.0.1', () => {
      port = (server.address() as { port: number }).port;
      done();
    });
  });

  afterEach((done) => {
    server.close(() => {
      fs.rmSync(workDir, { recursive: true, force: true });
      done();
    });
  });

  // ── /prompt-edit/blend-defaults ─────────────────────────────────────────

  describe('POST /prompt-edit/blend-defaults', () => {
    it('saves a single field and returns 200', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlayPrompt&action=save&value=NEW%20VAL',
      );
      expect(res.statusCode).toBe(200);
      expect(getPromptConfig().hintOverlayPrompt).toBe('NEW VAL');
    });

    it('saves the schema field after JSON validation', async () => {
      const schema = JSON.stringify({ type: 'object' });
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        `field=blendOverlaySchema&action=save&value=${encodeURIComponent(schema)}`,
      );
      expect(res.statusCode).toBe(200);
      expect(getPromptConfig().hintOverlaySchema).toBe(schema);
    });

    it('rejects invalid JSON for the schema field with 400', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlaySchema&action=save&value=not%20json%20%7B',
      );
      expect(res.statusCode).toBe(400);
      expect(res.body).toMatch(/Invalid schema JSON/);
      // Store unchanged
      expect(getPromptConfig().hintOverlaySchema).toBe(DEFAULT_HINT_OVERLAY_SCHEMA_JSON);
    });

    it('rejects schema JSON that parses to a non-object with 400', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlaySchema&action=save&value=%5B1%2C2%5D',
      );
      expect(res.statusCode).toBe(400);
    });

    it('reset action restores hardcoded defaults regardless of saved value', async () => {
      // First, save a custom value
      await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlayPrompt&action=save&value=CUSTOM',
      );
      expect(getPromptConfig().hintOverlayPrompt).toBe('CUSTOM');
      // Now reset
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlayPrompt&action=reset',
      );
      expect(res.statusCode).toBe(200);
      expect(getPromptConfig().hintOverlayPrompt).toBe(DEFAULT_HINT_OVERLAY_PROMPT);
    });

    it('reset for blendRenderPrompt restores DEFAULT_HINT_BLEND_RENDER_PROMPT', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendRenderPrompt&action=reset',
      );
      expect(res.statusCode).toBe(200);
      expect(getPromptConfig().hintBlendRenderPrompt).toBe(DEFAULT_HINT_BLEND_RENDER_PROMPT);
    });

    it('reset for blendOverlaySchema restores DEFAULT_HINT_OVERLAY_SCHEMA_JSON', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlaySchema&action=reset',
      );
      expect(res.statusCode).toBe(200);
      expect(getPromptConfig().hintOverlaySchema).toBe(DEFAULT_HINT_OVERLAY_SCHEMA_JSON);
    });

    it('rejects unknown field name with 400', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=agent1Prompt&action=save&value=foo',
      );
      expect(res.statusCode).toBe(400);
    });

    it('rejects unknown action with 400', async () => {
      const res = await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlayPrompt&action=delete',
      );
      expect(res.statusCode).toBe(400);
    });
  });

  // ── /hint-runs/:id/retry-blend ─────────────────────────────────────────

  describe('POST /hint-runs/:id/retry-blend', () => {
    it('creates a new blend run and redirects', async () => {
      const original = createHintRunRecord({
        imageFileName: 'source.png',
        imageFilePath: sourcePngPath,
        method: 'blend',
        outputDir: workDir,
        runOutputDir: path.join(workDir, 'hint-runs', 'orig'),
      });

      const body = [
        'blendOverlayPrompt=NEW_OVERLAY',
        'blendRenderPrompt=NEW_RENDER',
        `blendOverlaySchema=${encodeURIComponent(JSON.stringify({ type: 'object' }))}`,
      ].join('&');

      const res = await request(port, 'POST', `/hint-runs/${original.id}/retry-blend`, body);
      expect(res.statusCode).toBe(303);
      expect(res.headers.location).toMatch(/^\/hint-runs\/local_hint_run_/);
      expect(res.headers.location).not.toContain(original.id); // new id

      // Wait for the runner to be invoked
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(pipelineInputs).toHaveLength(1);
      const inv = pipelineInputs[0];
      expect(inv.method).toBe('blend');
      expect(inv.sourceImagePath).toBe(sourcePngPath);
      expect(inv.blendOverlayPromptOverride).toBe('NEW_OVERLAY');
      expect(inv.blendRenderPromptOverride).toBe('NEW_RENDER');
      expect(inv.blendOverlaySchemaOverride).toBe(JSON.stringify({ type: 'object' }));
    });

    it('returns 404 when the source record does not exist', async () => {
      const res = await request(port, 'POST', '/hint-runs/nonexistent/retry-blend', '');
      expect(res.statusCode).toBe(404);
    });

    it('returns 404 when the source PNG no longer exists on disk', async () => {
      const original = createHintRunRecord({
        imageFileName: 'gone.png',
        imageFilePath: path.join(workDir, 'gone.png'),
        method: 'blend',
        outputDir: workDir,
        runOutputDir: path.join(workDir, 'hint-runs', 'orig'),
      });
      // Note: imageFilePath does not exist
      const res = await request(port, 'POST', `/hint-runs/${original.id}/retry-blend`, '');
      expect(res.statusCode).toBe(404);
    });

    it('returns 400 when submitted schema is invalid JSON', async () => {
      const original = createHintRunRecord({
        imageFileName: 'source.png',
        imageFilePath: sourcePngPath,
        method: 'blend',
        outputDir: workDir,
        runOutputDir: path.join(workDir, 'hint-runs', 'orig'),
      });
      const body = 'blendOverlayPrompt=p&blendRenderPrompt=p&blendOverlaySchema=not%20json';
      const res = await request(port, 'POST', `/hint-runs/${original.id}/retry-blend`, body);
      expect(res.statusCode).toBe(400);
      expect(res.body).toMatch(/Schema JSON did not parse/);
      expect(pipelineInputs).toHaveLength(0);
    });
  });

  // ── GET /run-hints pre-fills from session store ────────────────────────

  describe('GET /run-hints — blend block pre-fill', () => {
    it('renders the blend advanced-settings block with current session-store values', async () => {
      // First, set custom defaults via the blend-defaults endpoint.
      await request(
        port, 'POST', '/prompt-edit/blend-defaults',
        'field=blendOverlayPrompt&action=save&value=SESSION_OVERLAY',
      );
      const res = await request(port, 'GET', '/run-hints');
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('SESSION_OVERLAY');
      expect(res.body).toContain('data-testid="blend-advanced-details"');
    });
  });
});
