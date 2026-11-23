import { describe, expect, it } from 'vitest';
import { zoomOrchestraViewport } from './orchestraViewport';

describe('zoomOrchestraViewport', () => {
  it('keeps the point beneath the cursor still on a panned canvas', () => {
    const viewport = { x: -300, y: 40, scale: 0.5 };
    const anchor = { x: 120, y: 290 };
    const zoomed = zoomOrchestraViewport(viewport, anchor, 1.4, 0.25);

    expect(zoomed.scale).toBeCloseTo(0.7);
    expect((anchor.x - zoomed.x) / zoomed.scale).toBeCloseTo(
      (anchor.x - viewport.x) / viewport.scale,
    );
    expect((anchor.y - zoomed.y) / zoomed.scale).toBeCloseTo(
      (anchor.y - viewport.y) / viewport.scale,
    );
  });

  it('clamps zoom in either direction and does not pan at the limits', () => {
    const anchor = { x: 300, y: 200 };
    const viewport = { x: 25, y: 40, scale: 1 };
    const min = zoomOrchestraViewport(viewport, anchor, 0.01, 0.25);
    const max = zoomOrchestraViewport(viewport, anchor, 10, 0.25);

    expect(min.scale).toBe(0.25);
    expect(max.scale).toBe(2);
    expect(zoomOrchestraViewport(min, anchor, 0.5, 0.25)).toBe(min);
    expect(zoomOrchestraViewport(max, anchor, 1.5, 0.25)).toBe(max);
  });
});
