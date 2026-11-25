import { describe, expect, it } from 'vitest';
import {
  moveOrchestraNodes,
  orchestraCanvasPosition,
  orchestraNodeIntersectsSelection,
  orchestraSelectionBox,
  zoomOrchestraViewport,
} from './orchestraViewport';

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

describe('orchestraCanvasPosition', () => {
  it('places a node at the pointer after panning and zooming', () => {
    expect(orchestraCanvasPosition({ x: -130, y: 50, scale: 0.5 }, { x: 45, y: 25 })).toEqual({
      x: 350,
      y: -50,
    });
  });
});

describe('canvas selection', () => {
  it('handles a reverse drag and selects partially covered nodes after pan and zoom', () => {
    const viewport = { x: 20, y: -35, scale: 0.5 };
    const box = orchestraSelectionBox({ x: 110, y: 80 }, { x: 75, y: 20 });
    const touched = { x: 40, y: 80, width: 150, height: 86 };
    const outside = { ...touched, x: 210 };

    expect(box).toEqual({ x: 75, y: 20, width: 35, height: 60 });
    expect(orchestraNodeIntersectsSelection(viewport, touched, box)).toBe(true);
    expect(orchestraNodeIntersectsSelection(viewport, outside, box)).toBe(false);
    expect(orchestraNodeIntersectsSelection(viewport, touched, { ...box, width: 0 })).toBe(false);
  });

  it('moves each selected node by the same amount in graph coordinates', () => {
    const origins = { branch: { x: 30, y: 40 }, router: { x: -120, y: 200 } };
    expect(moveOrchestraNodes(origins, { x: 25, y: -10 }, 0.5)).toEqual({
      branch: { x: 80, y: 20 },
      router: { x: -70, y: 180 },
    });
  });
});
