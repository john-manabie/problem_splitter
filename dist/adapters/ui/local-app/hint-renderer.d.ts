/**
 * adapters/ui/local-app/hint-renderer.ts
 *
 * HTML rendering for the hint annotator UI.
 *
 * Three views:
 *   - renderHintFormHtml      → upload form on GET /run-hints
 *   - renderHintStatusHtml    → running / failed status on GET /hint-runs/:id
 *   - renderHintResultsHtml   → source + annotated image when complete
 */
import type { LocalHintRunRecord } from './run-state';
export declare function renderHintFormHtml(input: {
    configReady: boolean;
    missingKeys?: ReadonlyArray<string>;
    maxUploadMb: number;
    /**
     * Optional pre-fill for the blend-mode advanced fields. When omitted, the
     * built-in defaults from default-prompts.ts are used so existing call sites
     * (and tests) that pass only the original three fields still work.
     */
    blendOverlayPrompt?: string;
    blendRenderPrompt?: string;
    blendOverlaySchema?: string;
}): string;
export declare function renderHintStatusHtml(record: LocalHintRunRecord): string;
export declare function renderHintResultsHtml(record: LocalHintRunRecord): string;
export declare function renderHintAllResultsHtml(record: LocalHintRunRecord): string;
export declare function renderHintErrorHtml(title: string, message: string): string;
//# sourceMappingURL=hint-renderer.d.ts.map