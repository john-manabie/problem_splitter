/**
 * adapters/ui/local-app/__tests__/hint-renderer.test.ts
 *
 * Tests for the blend-mode advanced settings on the run form and the
 * blend retry form on the results page. Verifies:
 *   - Blend block appears on the run form pre-filled with the values passed in.
 *   - Blend retry form appears ONLY when result.method === 'blend'.
 *   - Save / Reset helper buttons exist for each blend field.
 *   - Non-blend results pages render exactly as before (no retry form).
 */

import { renderHintFormHtml, renderHintResultsHtml } from '../hint-renderer';
import type { LocalHintRunRecord } from '../run-state';
import {
  DEFAULT_HINT_OVERLAY_PROMPT,
  DEFAULT_HINT_BLEND_RENDER_PROMPT,
  DEFAULT_HINT_OVERLAY_SCHEMA_JSON,
} from '../../../../core/prompt-config-store/default-prompts';

function nowIso(): string {
  return '2026-04-15T00:00:00.000Z';
}

function makeBlendRecord(overrides: Partial<LocalHintRunRecord> = {}): LocalHintRunRecord {
  return {
    id: 'local_hint_run_test',
    status: 'succeeded',
    imageFileName: 'src.png',
    imageFilePath: '/tmp/src.png',
    method: 'blend',
    outputDir: '/tmp',
    runOutputDir: '/tmp/hint',
    createdAt: nowIso(),
    updatedAt: nowIso(),
    logs: [],
    result: { annotatedImagePath: '/tmp/hint/annotated.png', method: 'blend' },
    ...overrides,
  };
}

// ── Run-form: blend advanced settings ────────────────────────────────────────

describe('renderHintFormHtml — blend mode advanced settings', () => {
  it('includes the collapsible advanced-settings details block', () => {
    const html = renderHintFormHtml({ configReady: true, maxUploadMb: 25 });
    expect(html).toContain('data-testid="blend-advanced-details"');
  });

  it('renders three textareas with stable name attributes', () => {
    const html = renderHintFormHtml({ configReady: true, maxUploadMb: 25 });
    expect(html).toContain('name="blendOverlayPrompt"');
    expect(html).toContain('name="blendRenderPrompt"');
    expect(html).toContain('name="blendOverlaySchema"');
  });

  it('pre-fills with built-in defaults when no values are provided', () => {
    const html = renderHintFormHtml({ configReady: true, maxUploadMb: 25 });
    // Defaults are non-empty and contain identifying snippets.
    expect(html).toContain('Convert the teacher');           // from DEFAULT_HINT_OVERLAY_PROMPT
    expect(html).toContain('{annotations_json}');             // from DEFAULT_HINT_BLEND_RENDER_PROMPT
    // The schema textarea contains the JSON-stringified default
    expect(html).toContain('&quot;annotations&quot;');        // escaped from the JSON schema
  });

  it('pre-fills with caller-provided values when given', () => {
    const html = renderHintFormHtml({
      configReady: true,
      maxUploadMb: 25,
      blendOverlayPrompt: 'CUSTOM_OV',
      blendRenderPrompt: 'CUSTOM_RENDER',
      blendOverlaySchema: '{ "custom": true }',
    });
    expect(html).toContain('CUSTOM_OV');
    expect(html).toContain('CUSTOM_RENDER');
    expect(html).toContain('{ &quot;custom&quot;: true }');
  });

  it('renders Save / Reset helper buttons for each blend field', () => {
    const html = renderHintFormHtml({ configReady: true, maxUploadMb: 25 });
    for (const field of ['blendOverlayPrompt', 'blendRenderPrompt', 'blendOverlaySchema']) {
      expect(html).toContain(`data-testid="blend-save-${field}"`);
      expect(html).toContain(`data-testid="blend-reset-${field}"`);
    }
  });

  it('helper buttons are type=button so they do not submit the upload form', () => {
    const html = renderHintFormHtml({ configReady: true, maxUploadMb: 25 });
    // Each save/reset button uses type="button"
    const saveBtnRegex = /<button[^>]*type="button"[^>]*data-testid="blend-save-blendOverlayPrompt"/;
    expect(html).toMatch(saveBtnRegex);
  });

  it('escapes XSS in pre-filled values', () => {
    const html = renderHintFormHtml({
      configReady: true,
      maxUploadMb: 25,
      blendOverlayPrompt: '<script>alert(1)</script>',
    });
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('embeds the bdSave / bdReset helper script', () => {
    const html = renderHintFormHtml({ configReady: true, maxUploadMb: 25 });
    expect(html).toContain('function bdSave');
    expect(html).toContain('function bdReset');
    expect(html).toContain('/prompt-edit/blend-defaults');
  });
});

// ── Results page: blend retry form ───────────────────────────────────────────

describe('renderHintResultsHtml — blend retry form', () => {
  it('renders the retry form ONLY when method === blend', () => {
    const blendHtml = renderHintResultsHtml(makeBlendRecord());
    expect(blendHtml).toContain('data-testid="blend-retry-form"');
    expect(blendHtml).toContain('action="/hint-runs/local_hint_run_test/retry-blend"');
    expect(blendHtml).toContain('data-testid="blend-retry-button"');
  });

  it('does NOT render a retry form for overlay-method results', () => {
    const overlayHtml = renderHintResultsHtml(makeBlendRecord({
      method: 'overlay',
      result: { annotatedImagePath: '/tmp/hint/annotated.png', method: 'overlay' },
    }));
    expect(overlayHtml).not.toContain('data-testid="blend-retry-form"');
    expect(overlayHtml).not.toContain('data-testid="blend-retry-button"');
    // Blend advanced-settings block is also absent
    expect(overlayHtml).not.toContain('data-testid="blend-advanced-details"');
  });

  it('does NOT render a retry form for image-gen results', () => {
    const html = renderHintResultsHtml(makeBlendRecord({
      method: 'image-gen',
      result: { annotatedImagePath: '/tmp/hint/annotated.png', method: 'image-gen' },
    }));
    expect(html).not.toContain('data-testid="blend-retry-form"');
  });

  it('pre-fills retry form with the values used for the original run', () => {
    const html = renderHintResultsHtml(makeBlendRecord({
      blendOverlayPromptUsed: 'PROMPT_OVERLAY_USED',
      blendRenderPromptUsed: 'PROMPT_RENDER_USED',
      blendOverlaySchemaUsed: '{ "schema": "used" }',
    }));
    expect(html).toContain('PROMPT_OVERLAY_USED');
    expect(html).toContain('PROMPT_RENDER_USED');
    expect(html).toContain('{ &quot;schema&quot;: &quot;used&quot; }');
  });

  it('falls back to defaults when blend*Used fields are missing', () => {
    const html = renderHintResultsHtml(makeBlendRecord());
    // DEFAULT_HINT_OVERLAY_PROMPT contains "Convert the teacher"
    expect(html).toContain('Convert the teacher');
    expect(html).toContain('{annotations_json}');
    expect(html).toContain('&quot;annotations&quot;');
    // Sanity: defaults imported correctly
    expect(DEFAULT_HINT_OVERLAY_PROMPT.length).toBeGreaterThan(0);
    expect(DEFAULT_HINT_BLEND_RENDER_PROMPT.length).toBeGreaterThan(0);
    expect(DEFAULT_HINT_OVERLAY_SCHEMA_JSON.length).toBeGreaterThan(0);
  });
});
