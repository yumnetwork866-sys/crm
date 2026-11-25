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

export function orchestraCanvasPosition(
  viewport: OrchestraViewport,
  point: CanvasNodePosition,
): CanvasNodePosition {
  return {
    x: Math.round((point.x - viewport.x) / viewport.scale),
    y: Math.round((point.y - viewport.y) / viewport.scale),
  };
}

export interface OrchestraSelectionBox extends CanvasNodePosition {
  width: number;
  height: number;
}

export function orchestraSelectionBox(
  start: CanvasNodePosition,
  end: CanvasNodePosition,
): OrchestraSelectionBox {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x),
    height: Math.abs(start.y - end.y),
  };
}

export function orchestraNodeIntersectsSelection(
  viewport: OrchestraViewport,
  node: OrchestraSelectionBox,
  box: OrchestraSelectionBox,
): boolean {
  if (box.width <= 0 || box.height <= 0) return false;
  const left = viewport.x + node.x * viewport.scale;
  const top = viewport.y + node.y * viewport.scale;
  return (
    left < box.x + box.width &&
    left + node.width * viewport.scale > box.x &&
    top < box.y + box.height &&
    top + node.height * viewport.scale > box.y
  );
}

export function moveOrchestraNodes(
  origins: Record<string, CanvasNodePosition>,
  delta: CanvasNodePosition,
  scale: number,
): Record<string, CanvasNodePosition> {
  return Object.fromEntries(
    Object.entries(origins).map(([id, origin]) => [
      id,
      { x: Math.round(origin.x + delta.x / scale), y: Math.round(origin.y + delta.y / scale) },
    ]),
  );
}
