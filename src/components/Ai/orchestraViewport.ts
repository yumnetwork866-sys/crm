import type { CanvasNodePosition } from '../../../shared/aiOrchestraSettings';

export interface OrchestraViewport extends CanvasNodePosition {
  scale: number;
}

export function zoomOrchestraViewport(
  viewport: OrchestraViewport,
  anchor: CanvasNodePosition,
  factor: number,
  minScale: number,
): OrchestraViewport {
  const scale = Math.max(minScale, Math.min(2, viewport.scale * factor));
  if (scale === viewport.scale) return viewport;

  const ratio = scale / viewport.scale;
  return {
    scale,
    x: anchor.x - (anchor.x - viewport.x) * ratio,
    y: anchor.y - (anchor.y - viewport.y) * ratio,
  };
}
