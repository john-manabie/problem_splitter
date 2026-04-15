/**
 * adapters/run-pipeline/__tests__/hint-pipeline-runner.test.ts
 *
 * Tests for the blend-mode override threading and (critically) the
 * non-blend regression invariant: overlay/image-gen branches must pass
 * configs to their adapters with NO `responseSchema` field set, so the
 * underlying overlay adapter's request payload is byte-identical to before
 * this feature was added.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runHintPipeline } from '../hint-pipeline-runner';
import type { ImageGenFn, OverlayFn, CanvasRenderFn } from '../hint-pipeline-runner';
import type { LocalConfig } from '../../config/local-config/types';

/** Build a fake image-gen function that writes a PNG to outputPath. */
function makeFakeImageGen(): jest.MockedFunction<ImageGenFn> {
  return jest.fn<ReturnType<ImageGenFn>, Parameters<ImageGenFn>>(
    async (_src, _prompt, _config, outPath) => {
      fs.writeFileSync(outPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
      return { outputPath: outPath, mimeType: 'image/png', model: 'fake' };
    },
  );
}

/** Build a fake overlay function that returns the supplied annotations. */
function makeFakeOverlay(
  annotations: Array<{ type: 'line'; from: [number, number]; to: [number, number] }> = [],
): jest.MockedFunction<OverlayFn> {
  return jest.fn<ReturnType<OverlayFn>, Parameters<OverlayFn>>(
    async () => ({ annotations }),
  );
}

function makeFakeCanvasRender(): jest.MockedFunction<CanvasRenderFn> {
  return jest.fn<ReturnType<CanvasRenderFn>, Parameters<CanvasRenderFn>>(
    async (_src, _ann, outPath) => {
      fs.writeFileSync(outPath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    },
  );
}

const FAKE_CONFIG: LocalConfig = {
  GEMINI_API_KEY: 'test-key',
  DRIVE_FOLDER_ID: 'unused',
  OAUTH_TOKEN_PATH: '/tmp/unused.json',
  OUTPUT_DIR: '/tmp/unused',
};

describe('runHintPipeline — blend mode overrides', () => {
  let tmpDir: string;
  let sourceImagePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hint-runner-test-'));
    sourceImagePath = path.join(tmpDir, 'source.png');
    fs.writeFileSync(sourceImagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('forwards parsed blendOverlaySchemaOverride to the overlay adapter as responseSchema', async () => {
    const overlay = makeFakeOverlay();
    const imageGen = makeFakeImageGen();

    const customSchema = { type: 'object', properties: { foo: { type: 'string' } }, required: ['foo'] };
    await runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'blend',
        blendOverlaySchemaOverride: JSON.stringify(customSchema),
      },
      { overlay, imageGen },
    );

    expect(overlay).toHaveBeenCalledTimes(1);
    const overlayConfig = overlay.mock.calls[0]![2];
    expect(overlayConfig.responseSchema).toEqual(customSchema);
  });

  it('forwards blendOverlayPromptOverride and blendRenderPromptOverride to the right Gemini calls', async () => {
    const overlay = makeFakeOverlay([{ type: 'line', from: [0, 0], to: [10, 10] }]);
    const imageGen = makeFakeImageGen();

    await runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'blend',
        blendOverlayPromptOverride: 'CUSTOM STEP 1 PROMPT',
        blendRenderPromptOverride: 'CUSTOM STEP 2 with {annotations_json}',
      },
      { overlay, imageGen },
    );

    // Step 1 call sees the overlay prompt override
    expect(overlay).toHaveBeenCalledTimes(1);
    expect(overlay.mock.calls[0]![1]).toBe('CUSTOM STEP 1 PROMPT');

    // Step 2 call gets the blend-render prompt with annotations injected
    expect(imageGen).toHaveBeenCalledTimes(1);
    const renderPrompt = imageGen.mock.calls[0]![1];
    expect(renderPrompt).toContain('CUSTOM STEP 2 with');
    expect(renderPrompt).toContain('"type": "line"');
    expect(renderPrompt).not.toContain('{annotations_json}');
  });

  it('throws a clear error when blendOverlaySchemaOverride is invalid JSON', async () => {
    const overlay = makeFakeOverlay();
    const imageGen = makeFakeImageGen();

    await expect(runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'blend',
        blendOverlaySchemaOverride: 'not json {',
      },
      { overlay, imageGen },
    )).rejects.toThrow(/Invalid blend overlay schema JSON/);

    expect(overlay).not.toHaveBeenCalled();
  });

  it('throws when schema JSON parses to a non-object (e.g. an array)', async () => {
    const overlay = makeFakeOverlay();
    const imageGen = makeFakeImageGen();

    await expect(runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'blend',
        blendOverlaySchemaOverride: '[1, 2, 3]',
      },
      { overlay, imageGen },
    )).rejects.toThrow(/expected a JSON object/);

    expect(overlay).not.toHaveBeenCalled();
  });

  it('treats empty / whitespace-only schema override as "use default" (no responseSchema set)', async () => {
    const overlay = makeFakeOverlay();
    const imageGen = makeFakeImageGen();

    await runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'blend',
        blendOverlaySchemaOverride: '   ',
      },
      { overlay, imageGen },
    );

    const overlayConfig = overlay.mock.calls[0]![2];
    expect(overlayConfig.responseSchema).toBeUndefined();
  });
});

// ── Critical regression: non-blend branches must not touch responseSchema ────

describe('runHintPipeline — non-blend regression (responseSchema must be untouched)', () => {
  let tmpDir: string;
  let sourceImagePath: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hint-runner-regress-'));
    sourceImagePath = path.join(tmpDir, 'source.png');
    fs.writeFileSync(sourceImagePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('overlay method passes a config with NO responseSchema to the overlay adapter', async () => {
    const overlay = makeFakeOverlay();
    const canvasRender = makeFakeCanvasRender();

    await runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'overlay',
        // Even if blend overrides are present in the input (defensive), the
        // overlay branch must ignore them.
        blendOverlayPromptOverride: 'BLEND ONLY',
        blendOverlaySchemaOverride: '{"type":"object"}',
      },
      { overlay, canvasRender },
    );

    expect(overlay).toHaveBeenCalledTimes(1);
    const config = overlay.mock.calls[0]![2];
    expect(config).toEqual({ apiKey: 'test-key' });
    expect('responseSchema' in config).toBe(false);
  });

  it('overlay method uses overlayPromptOverride (not blendOverlayPromptOverride)', async () => {
    const overlay = makeFakeOverlay();
    const canvasRender = makeFakeCanvasRender();

    await runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'overlay',
        overlayPromptOverride: 'OVERLAY METHOD PROMPT',
        blendOverlayPromptOverride: 'SHOULD BE IGNORED BY OVERLAY METHOD',
      },
      { overlay, canvasRender },
    );

    expect(overlay.mock.calls[0]![1]).toBe('OVERLAY METHOD PROMPT');
  });

  it('image-gen method receives a clean apiConfig (no responseSchema)', async () => {
    const imageGen = makeFakeImageGen();

    await runHintPipeline(
      {
        sourceImagePath,
        outputDir: path.join(tmpDir, 'out'),
        config: FAKE_CONFIG,
        method: 'image-gen',
      },
      { imageGen },
    );

    const config = imageGen.mock.calls[0]![2];
    expect(config).toEqual({ apiKey: 'test-key' });
  });
});
