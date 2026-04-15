/**
 * core/run-orchestrator/__tests__/expand-ymax.test.ts
 *
 * Unit tests for expandYMaxToNextQuestion.
 *
 * Proves:
 *   - Single-column gap: y_max extended down to next question's y_min - gap.
 *   - Last question on page: y_max extends to 1000 (page bottom).
 *   - Column awareness via midpoint projection: left-column questions
 *     ignore right-column neighbors and vice versa.
 *   - Full-width regions act as boundaries for column questions.
 *   - Overlap resolution: if Agent 3 returns bboxes whose y ranges overlap,
 *     both curr.y_max and next.y_min are set to the midpoint of the overlap
 *     so the boundary is shared cleanly.
 *   - Multi-page questions: each page's region clamped independently.
 *   - Edge cases: empty input, custom gap, single question, pathological
 *     nested regions.
 */

import { expandYMaxToNextQuestion } from '../expand-ymax';
import type { LocalizationResult } from '../../localization-contract/types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeResult(
  targetId: string,
  regions: Array<{ page: number; bbox: [number, number, number, number] }>,
): LocalizationResult {
  return {
    run_id: 'run_test',
    target_id: targetId,
    regions: regions.map((r) => ({
      page_number: r.page,
      bbox_1000: r.bbox,
    })),
  };
}

// ---------------------------------------------------------------------------
// Single column
// ---------------------------------------------------------------------------

describe('expandYMaxToNextQuestion — single column', () => {
  it('expands y_max to next question y_min - gap for 3 stacked questions', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [450, 0, 700, 1000] }]),
      makeResult('q3', [{ page: 1, bbox: [750, 0, 900, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // q1: next below is q2 (y_min=450), so y_max = max(400, 450-10) = 440
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 440, 1000]);
    // q2: next below is q3 (y_min=750), so y_max = max(700, 750-10) = 740
    expect(result[1].regions[0].bbox_1000).toEqual([450, 0, 740, 1000]);
    // q3: last on page, y_max = max(900, 1000) = 1000
    expect(result[2].regions[0].bbox_1000).toEqual([750, 0, 1000, 1000]);
  });

  it('expands single question to page bottom', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 500, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 1000, 1000]);
  });
});

// ---------------------------------------------------------------------------
// Two-column layout
// ---------------------------------------------------------------------------

describe('expandYMaxToNextQuestion — two-column layout', () => {
  it('left-column questions ignore right-column neighbors', () => {
    const input = [
      // Left column: x range [0, 480]
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 480] }]),
      makeResult('q3', [{ page: 1, bbox: [500, 0, 700, 480] }]),
      // Right column: x range [520, 1000]
      makeResult('q2', [{ page: 1, bbox: [100, 520, 400, 1000] }]),
      makeResult('q4', [{ page: 1, bbox: [500, 520, 700, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // q1 (left, midpoint=240): next below in left col is q3 (y_min=500)
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 490, 480]);
    // q3 (left, midpoint=240): last in left col → 1000
    expect(result[1].regions[0].bbox_1000).toEqual([500, 0, 1000, 480]);
    // q2 (right, midpoint=760): next below in right col is q4 (y_min=500)
    expect(result[2].regions[0].bbox_1000).toEqual([100, 520, 490, 1000]);
    // q4 (right, midpoint=760): last in right col → 1000
    expect(result[3].regions[0].bbox_1000).toEqual([500, 520, 1000, 1000]);
  });

  it('left-column question does not expand to right-column question below it', () => {
    const input = [
      // Left column question
      makeResult('q1', [{ page: 1, bbox: [100, 0, 300, 480] }]),
      // Right column question at lower y — should NOT be "below" q1
      makeResult('q2', [{ page: 1, bbox: [200, 520, 600, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // q1 midpoint = 240, q2 x range = [520,1000] — 240 not in [520,1000]
    // So q1 has no neighbor below → y_max = 1000
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 1000, 480]);
    // q2 has no neighbor below → y_max = 1000
    expect(result[1].regions[0].bbox_1000).toEqual([200, 520, 1000, 1000]);
  });
});

// ---------------------------------------------------------------------------
// Full-width regions as separators
// ---------------------------------------------------------------------------

describe('expandYMaxToNextQuestion — full-width regions', () => {
  it('full-width question acts as boundary for column questions above it', () => {
    const input = [
      // Left column question
      makeResult('q1', [{ page: 1, bbox: [100, 0, 300, 480] }]),
      // Full-width question below
      makeResult('q2', [{ page: 1, bbox: [400, 0, 600, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // q1 midpoint = 240, q2 x range = [0,1000] — 240 is in range
    // q2.y_min=400 > q1.y_min=100 → q1.y_max = max(300, 400-10) = 390
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 390, 480]);
    // q2 is last → 1000
    expect(result[1].regions[0].bbox_1000).toEqual([400, 0, 1000, 1000]);
  });

  it('full-width question between column questions sees the nearest one below', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 200, 480] }]),
      makeResult('q2', [{ page: 1, bbox: [300, 0, 500, 1000] }]), // full-width
      makeResult('q3', [{ page: 1, bbox: [600, 0, 800, 480] }]),  // left column
      makeResult('q4', [{ page: 1, bbox: [550, 520, 800, 1000] }]), // right column
    ];

    const result = expandYMaxToNextQuestion(input);

    // q2 midpoint = 500. Below q2: q3 (y_min=600, x=[0,480], 500 not in range)
    // and q4 (y_min=550, x=[520,1000], 500 not in range). Neither contains 500.
    // So q2 has no neighbor below → 1000
    expect(result[1].regions[0].bbox_1000).toEqual([300, 0, 1000, 1000]);
  });

  it('column question sees full-width question below it', () => {
    const input = [
      // Right column question
      makeResult('q1', [{ page: 1, bbox: [100, 520, 300, 1000] }]),
      // Full-width question below
      makeResult('q2', [{ page: 1, bbox: [400, 0, 600, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // q1 midpoint = 760, q2 x range = [0,1000] — 760 is in range
    // q1.y_max = max(300, 400-10) = 390
    expect(result[0].regions[0].bbox_1000).toEqual([100, 520, 390, 1000]);
  });
});

// ---------------------------------------------------------------------------
// Overlap resolution (Agent 3 returns bboxes with overlapping y ranges)
// ---------------------------------------------------------------------------

describe('expandYMaxToNextQuestion — overlap resolution', () => {
  it('splits overlap at midpoint: q1.y_max and q2.y_min both become the midpoint', () => {
    const input = [
      // q1 y_max (800) overshoots q2's y_min (500) — overlap of 300 units
      makeResult('q1', [{ page: 1, bbox: [100, 0, 800, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [500, 0, 900, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // midpoint(800, 500) = 650 — both sides meet there
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 650, 1000]);
    // q2.y_min pushed down to the same midpoint; q2 is last → y_max extended to 1000
    expect(result[1].regions[0].bbox_1000).toEqual([650, 0, 1000, 1000]);
  });

  it('handles pathological q1 covering the whole page with q2 nested inside', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 1000, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [500, 0, 900, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // midpoint(1000, 500) = 750 — q1.y_max pulled up, q2.y_min pushed down.
    // q2 has no region below it in the same column → y_max extends to 1000.
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 750, 1000]);
    expect(result[1].regions[0].bbox_1000).toEqual([750, 0, 1000, 1000]);
  });

  it('resolves 3 stacked questions whose y ranges each overlap the next (real-world case)', () => {
    // Real Agent 3 output from the production bug: each y_min falls inside
    // the previous region's y_max, producing crops where the tail of one
    // question bled into the top of the next.
    const input = [
      makeResult('q1', [{ page: 1, bbox: [151, 110, 356, 888] }]),
      makeResult('q2', [{ page: 1, bbox: [312, 110, 554, 888] }]),
      makeResult('q3', [{ page: 1, bbox: [515, 110, 699, 888] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // Boundaries are clean midpoints: 334 between q1/q2, 535 between q2/q3.
    // q1.y_max = round((356+312)/2) = 334
    expect(result[0].regions[0].bbox_1000).toEqual([151, 110, 334, 888]);
    // q2.y_min = 334 (matches q1.y_max); q2.y_max = round((554+515)/2) = 535
    expect(result[1].regions[0].bbox_1000).toEqual([334, 110, 535, 888]);
    // q3.y_min = 535 (matches q2.y_max); q3 is last → y_max = 1000
    expect(result[2].regions[0].bbox_1000).toEqual([535, 110, 1000, 888]);
  });

  it('does not modify y_min when regions above and below have a proper gap', () => {
    // Baseline: confirm y_min is left alone in the normal (non-overlap) case.
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [450, 0, 700, 1000] }]),
      makeResult('q3', [{ page: 1, bbox: [750, 0, 900, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // y_min on every region stays at its original value
    expect(result[0].regions[0].bbox_1000[0]).toBe(100);
    expect(result[1].regions[0].bbox_1000[0]).toBe(450);
    expect(result[2].regions[0].bbox_1000[0]).toBe(750);
  });

  it('overlap across different columns is ignored', () => {
    // Left-column q1 and right-column q2 have overlapping y ranges but live
    // in different columns — neither should see the other as a neighbor.
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 500, 480] }]),
      makeResult('q2', [{ page: 1, bbox: [400, 520, 800, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // Both are last in their own column → y_max = 1000, y_min unchanged
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 1000, 480]);
    expect(result[1].regions[0].bbox_1000).toEqual([400, 520, 1000, 1000]);
  });
});

// ---------------------------------------------------------------------------
// Multi-page questions
// ---------------------------------------------------------------------------

describe('expandYMaxToNextQuestion — multi-page questions', () => {
  it('expands each page region independently', () => {
    const input = [
      // q1 spans pages 1 and 2
      makeResult('q1', [
        { page: 1, bbox: [100, 0, 400, 1000] },
        { page: 2, bbox: [0, 0, 300, 1000] },
      ]),
      // q2 only on page 1
      makeResult('q2', [{ page: 1, bbox: [500, 0, 800, 1000] }]),
      // q3 only on page 2
      makeResult('q3', [{ page: 2, bbox: [400, 0, 700, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // q1 page 1: next below is q2 (y_min=500) → max(400, 490) = 490
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 490, 1000]);
    // q1 page 2: next below is q3 (y_min=400) → max(300, 390) = 390
    expect(result[0].regions[1].bbox_1000).toEqual([0, 0, 390, 1000]);
    // q2 page 1: last on page 1 → 1000
    expect(result[1].regions[0].bbox_1000).toEqual([500, 0, 1000, 1000]);
    // q3 page 2: last on page 2 → 1000
    expect(result[2].regions[0].bbox_1000).toEqual([400, 0, 1000, 1000]);
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

describe('expandYMaxToNextQuestion — edge cases', () => {
  it('returns empty array for empty input', () => {
    expect(expandYMaxToNextQuestion([])).toEqual([]);
  });

  it('respects custom gap parameter', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [450, 0, 700, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input, 20);

    // q1: y_max = max(400, 450-20) = 430
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 430, 1000]);
  });

  it('handles gap=0', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [450, 0, 700, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input, 0);

    // q1: y_max = max(400, 450) = 450
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 450, 1000]);
  });

  it('does not mutate input', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 1000] }]),
      makeResult('q2', [{ page: 1, bbox: [500, 0, 700, 1000] }]),
    ];
    const originalBbox = [...input[0].regions[0].bbox_1000];

    expandYMaxToNextQuestion(input);

    expect(input[0].regions[0].bbox_1000).toEqual(originalBbox);
  });

  it('clamps y_max to 1000', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [900, 0, 950, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // Last on page → 1000, clamped to 1000
    expect(result[0].regions[0].bbox_1000[2]).toBe(1000);
  });

  it('handles questions on different pages independently', () => {
    const input = [
      makeResult('q1', [{ page: 1, bbox: [100, 0, 400, 1000] }]),
      makeResult('q2', [{ page: 2, bbox: [100, 0, 400, 1000] }]),
    ];

    const result = expandYMaxToNextQuestion(input);

    // Each is the only question on its page → both get 1000
    expect(result[0].regions[0].bbox_1000).toEqual([100, 0, 1000, 1000]);
    expect(result[1].regions[0].bbox_1000).toEqual([100, 0, 1000, 1000]);
  });
});
