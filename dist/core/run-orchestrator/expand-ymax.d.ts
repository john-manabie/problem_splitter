/**
 * core/run-orchestrator/expand-ymax.ts
 *
 * Post-processing step that resolves the y boundaries between adjacent
 * question regions on the same page using midpoint projection for column
 * awareness.
 *
 * "Below" / "above" is defined relative to each region's horizontal midpoint:
 * a region R considers another region N as "below" only if N's x range
 * contains R's x midpoint and N's y_min > R's y_min. This naturally
 * handles single-column, multi-column, and mixed layouts without
 * arbitrary column thresholds.
 *
 * Two kinds of adjustment, using the ORIGINAL bboxes as input (so the curr
 * region and the next region agree on the same midpoint value):
 *
 * 1. y_max adjustment
 *    - If Agent 3 returned a y_max that falls short of the next question
 *      (e.g. a diagram below the text was missed), y_max is extended down
 *      to `nextYMin - gap`.
 *    - If Agent 3 overshot and returned a y_max past the next question's
 *      y_min (i.e. the two bboxes overlap), y_max is clamped to the
 *      midpoint of the two overlapping edges so BOTH regions yield ground
 *      symmetrically. The next region's y_min is adjusted to the same
 *      midpoint (see #2).
 *    - For the last question in its column on the page, y_max is expanded
 *      to the page bottom (1000) but never shrunk below the original value.
 *
 * 2. y_min adjustment (only when there is overlap with the region above)
 *    - If the region above has an original y_max that lies below this
 *      region's original y_min, they overlap. y_min is pushed down to the
 *      midpoint between the two overlapping edges — the same midpoint the
 *      region above uses for its y_max. This prevents the top of a
 *      question's crop from containing tail content of the previous
 *      question.
 *    - When there is no overlap with the region above, y_min is left
 *      untouched.
 *
 * Validity guards keep the resulting bbox well-formed when Agent 3
 * returns pathological regions (e.g. one region nested inside another).
 */
import type { LocalizationResult } from '../localization-contract/types';
/**
 * Resolve adjacent y boundaries between localized question regions.
 * On overlap with the region below, curr.y_max is set to the midpoint of
 * the overlap and next.y_min is set to the same midpoint — the overlap
 * region is split evenly. On a gap to the region below, curr.y_max is
 * extended down to `nextYMin - gap` (the legacy "expand" behavior). The
 * last region in a column gets y_max extended to the page bottom.
 *
 * @param localized  The assembled LocalizationResult[] (already padded).
 * @param gap        Units of gap between one region's y_max and the next
 *                   region's y_min in the non-overlap case (default 10).
 * @returns          A new LocalizationResult[] with adjusted y_min and y_max
 *                   values. Input array is not mutated.
 */
export declare function expandYMaxToNextQuestion(localized: ReadonlyArray<LocalizationResult>, gap?: number): LocalizationResult[];
//# sourceMappingURL=expand-ymax.d.ts.map