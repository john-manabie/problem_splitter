/**
 * core/run-orchestrator/expand-ymax.ts
 *
 * Post-processing step that expands each question region's y_max to the
 * y_min of the next question below it on the same page (or to the page
 * bottom), using midpoint projection for column awareness.
 *
 * "Below" is defined relative to each region's horizontal midpoint:
 * a region R considers another region N as "below" only if N's x range
 * contains R's x midpoint and N's y_min > R's y_min. This naturally
 * handles single-column, multi-column, and mixed layouts without
 * arbitrary column thresholds.
 */

import type { LocalizationResult } from '../localization-contract/types';

const PAGE_BOTTOM = 1000;

/**
 * Expands each region's y_max to the y_min of the next question below it
 * in the same column on the same page, or to PAGE_BOTTOM (1000) if it is
 * the last question in that column.
 *
 * Column awareness uses midpoint projection: for each region, "below"
 * means another region on the same page whose x range contains this
 * region's horizontal midpoint and whose y_min is greater.
 *
 * @param localized  The assembled LocalizationResult[] (already padded).
 * @param gap        Units of gap between one region's y_max and the next
 *                   region's y_min (default 10). Prevents overlap.
 * @returns          A new LocalizationResult[] with adjusted y_max values.
 *                   Input array is not mutated.
 */
export function expandYMaxToNextQuestion(
  localized: ReadonlyArray<LocalizationResult>,
  gap: number = 10,
): LocalizationResult[] {
  // Step 1: Flatten into working entries
  interface RegionEntry {
    targetId: string;
    regionIndex: number;
    pageNumber: number;
    bbox: [number, number, number, number]; // [y_min, x_min, y_max, x_max]
  }

  const entries: RegionEntry[] = [];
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
  const byPage = new Map<number, RegionEntry[]>();
  for (const entry of entries) {
    let list = byPage.get(entry.pageNumber);
    if (!list) {
      list = [];
      byPage.set(entry.pageNumber, list);
    }
    list.push(entry);
  }

  // Step 3: For each region, find the next region below via midpoint projection
  const expandedYMax = new Map<string, number>();

  for (const [, pageEntries] of byPage) {
    for (const entry of pageEntries) {
      const [yMin, xMin, , xMax] = entry.bbox;
      const xMid = (xMin + xMax) / 2;

      // Find candidates: other regions on this page whose x range contains xMid
      // and whose y_min is strictly greater than this entry's y_min
      let bestNextYMin = PAGE_BOTTOM;

      for (const other of pageEntries) {
        if (other === entry) continue;
        const [otherYMin, otherXMin, , otherXMax] = other.bbox;
        if (otherYMin > yMin && otherXMin <= xMid && xMid <= otherXMax) {
          if (otherYMin < bestNextYMin) {
            bestNextYMin = otherYMin;
          }
        }
      }

      const newYMax = bestNextYMin === PAGE_BOTTOM
        ? PAGE_BOTTOM
        : Math.max(0, bestNextYMin - gap);

      const key = `${entry.targetId}:${entry.regionIndex}`;
      expandedYMax.set(key, newYMax);
    }
  }

  // Step 4: Reassemble with never-shrink clamp
  return localized.map((result) => ({
    ...result,
    regions: result.regions.map((region, ri) => {
      const key = `${result.target_id}:${ri}`;
      const expanded = expandedYMax.get(key);
      if (expanded === undefined) return region;

      const [yMin, xMin, originalYMax, xMax] = region.bbox_1000;
      const finalYMax = Math.min(PAGE_BOTTOM, Math.max(originalYMax, expanded));

      if (finalYMax === originalYMax) return region;

      return {
        ...region,
        bbox_1000: [yMin, xMin, finalYMax, xMax] as [number, number, number, number],
      };
    }),
  }));
}
