"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.expandYMaxToNextQuestion = expandYMaxToNextQuestion;
const PAGE_BOTTOM = 1000;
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
function expandYMaxToNextQuestion(localized, gap = 10) {
    const entries = [];
    for (const result of localized) {
        for (let ri = 0; ri < result.regions.length; ri++) {
            const region = result.regions[ri];
            entries.push({
                targetId: result.target_id,
                regionIndex: ri,
                pageNumber: region.page_number,
                bbox: [...region.bbox_1000],
            });
        }
    }
    // Step 2: Group by page
    const byPage = new Map();
    for (const entry of entries) {
        let list = byPage.get(entry.pageNumber);
        if (!list) {
            list = [];
            byPage.set(entry.pageNumber, list);
        }
        list.push(entry);
    }
    const neighborsByKey = new Map();
    for (const [, pageEntries] of byPage) {
        for (const entry of pageEntries) {
            const [yMin, xMin, yMax, xMax] = entry.bbox;
            const xMid = (xMin + xMax) / 2;
            let bestNextYMin = PAGE_BOTTOM;
            let hasNext = false;
            // bestPrevYMax tracks the LARGEST y_max among regions "above" — the
            // most likely to overlap with this region's y_min.
            let bestPrevYMax = 0;
            let hasPrev = false;
            for (const other of pageEntries) {
                if (other === entry)
                    continue;
                const [otherYMin, otherXMin, otherYMax, otherXMax] = other.bbox;
                // Column membership: other's x range must contain this region's xMid.
                if (!(otherXMin <= xMid && xMid <= otherXMax))
                    continue;
                if (otherYMin > yMin) {
                    // "Below" — nearest means smallest y_min.
                    if (otherYMin < bestNextYMin) {
                        bestNextYMin = otherYMin;
                        hasNext = true;
                    }
                }
                else if (otherYMin < yMin) {
                    // "Above" — we want the largest y_max (most likely to intrude).
                    if (otherYMax > bestPrevYMax) {
                        bestPrevYMax = otherYMax;
                        hasPrev = true;
                    }
                }
                // otherYMin === yMin: siblings, neither above nor below. Skip.
            }
            const key = `${entry.targetId}:${entry.regionIndex}`;
            neighborsByKey.set(key, { hasNext, bestNextYMin, hasPrev, bestPrevYMax });
        }
    }
    // Step 4: Reassemble.
    //   y_max:
    //     - hasNext && originalYMax > bestNextYMin (overlap below) →
    //         midpoint of [bestNextYMin, originalYMax]
    //     - hasNext && originalYMax <= bestNextYMin (gap below) →
    //         min(PAGE_BOTTOM, bestNextYMin - gap)  (legacy extend-down)
    //     - !hasNext → max(originalYMax, PAGE_BOTTOM)
    //   y_min:
    //     - hasPrev && bestPrevYMax > originalYMin (overlap above) →
    //         midpoint of [originalYMin, bestPrevYMax]  (same midpoint the
    //         region above uses for its y_max, so the two sides touch cleanly)
    //     - otherwise → originalYMin
    //   Validity guards keep y_min < y_max even on pathological input.
    return localized.map((result) => ({
        ...result,
        regions: result.regions.map((region, ri) => {
            const key = `${result.target_id}:${ri}`;
            const info = neighborsByKey.get(key);
            if (info === undefined)
                return region;
            const [originalYMin, xMin, originalYMax, xMax] = region.bbox_1000;
            let finalYMax;
            if (info.hasNext) {
                if (originalYMax > info.bestNextYMin) {
                    // Overlap below — split the overlap region at the midpoint.
                    finalYMax = Math.round((originalYMax + info.bestNextYMin) / 2);
                }
                else {
                    // No overlap — extend down to just above the next region.
                    finalYMax = Math.min(PAGE_BOTTOM, Math.max(0, info.bestNextYMin - gap));
                }
            }
            else {
                finalYMax = Math.max(originalYMax, PAGE_BOTTOM);
            }
            let finalYMin;
            if (info.hasPrev && info.bestPrevYMax > originalYMin) {
                // Overlap above — match the midpoint the region above computed.
                finalYMin = Math.round((originalYMin + info.bestPrevYMax) / 2);
            }
            else {
                finalYMin = originalYMin;
            }
            // Validity guards: never produce an inverted or zero-height bbox,
            // even when Agent 3 returned a pathological nested region.
            if (finalYMax <= finalYMin) {
                finalYMax = Math.min(PAGE_BOTTOM, finalYMin + 1);
            }
            if (finalYMin >= finalYMax) {
                finalYMin = Math.max(0, finalYMax - 1);
            }
            if (finalYMax === originalYMax && finalYMin === originalYMin) {
                return region;
            }
            return {
                ...region,
                bbox_1000: [finalYMin, xMin, finalYMax, xMax],
            };
        }),
    }));
}
//# sourceMappingURL=expand-ymax.js.map