import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  PointerEvent as ReactPointerEvent,
  MouseEvent as ReactMouseEvent,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from 'react';
import { Check, Focus, Hand, Maximize2, MousePointer2, Plus, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import {
  orchestraRouterNodeId as routerId,
  orchestraScenarioNodeId,
} from '../../../shared/aiOrchestraSettings';
import type { CanvasNodePosition, OrchestraEdgeSteps } from '../../../shared/aiOrchestraSettings';
import {
  moveOrchestraNodes,
  orchestraCanvasPosition,
  orchestraNodeIntersectsSelection,
  orchestraSelectionBox,
  zoomOrchestraViewport,
} from './orchestraViewport';
import type { OrchestraSelectionBox, OrchestraViewport } from './orchestraViewport';

export interface OrchestraNode {
  id: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  iconClass: string;
  position: CanvasNodePosition;
  disabled?: boolean;
  disconnected?: boolean;
  fromInput?: true;
  fromRouter?: boolean;
  inline?: boolean;
  trigger?: string;
  isIfNode?: boolean;
  trueTargetId?: string;
  falseTargetId?: string;
}

export const orchestraNodeWidth = 224;
const nodeWidth = orchestraNodeWidth;
export const orchestraNodeHeight = 86;
const branchRowHeight = 28;
const branchListTop = 49;
const margin = 28;
const leftControls = 50;
const bottomControls = 62;

export function orchestraRouterHeight(branchCount: number) {
  return Math.max(orchestraNodeHeight, branchListTop + branchCount * branchRowHeight + 8);
}

type Gesture = {
  pointerId: number;
  start: CanvasNodePosition;
  view: OrchestraViewport;
} & (
  | { kind: 'pan'; targetId?: string }
  | { kind: 'box'; anchor: CanvasNodePosition }
  | { kind: 'nodes'; targetId: string; origins: Record<string, CanvasNodePosition> }
  | { kind: 'connection'; port: ConnectionPort }
);

type ConnectionPort = {
  key: string;
  id: string;
  sourceId?: string;
  ifBranch?: 'true' | 'false';
  side: 'from' | 'to';
  position: CanvasNodePosition;
  connected: boolean;
  name: string;
};

type ConnectionDrop =
  | { kind: 'connect'; targetId: string; sourceId: string }
  | { kind: 'disconnect'; targetId: string; sourceId: string }
  | { kind: 'connect-if'; sourceId: string; branch: 'true' | 'false'; targetId: string }
  | { kind: 'disconnect-if'; sourceId: string; branch: 'true' | 'false' }
  | { kind: 'add-if'; sourceId: string; branch: 'true' | 'false' }
  | { kind: 'add'; sourceId: string };

export interface OrchestraEdgeInsertion {
  sourceId: string;
  targetId: string;
  index: number;
  center: CanvasNodePosition;
}

function connectionPath(from: CanvasNodePosition, to: CanvasNodePosition) {
  const bend = Math.max(35, Math.abs(to.x - from.x) * 0.5);
  return `M ${from.x} ${from.y} C ${from.x + bend} ${from.y}, ${to.x - bend} ${to.y}, ${to.x} ${to.y}`;
}

const dragThreshold = 4;

const viewportButton =
  'flex size-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-35 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700';

export function AiOrchestraCanvas({
  nodes,
  selectedId,
  focusRequest,
  runPath,
  edgeSteps = [],
  onSelect,
  onMove,
  addControl,
  renderEdgeAdd,
  onConnectionChange,
  onIfBranchChange,
  renderConnectionAdd,
  renderNodeMenu,
  placement,
  onPlace,
  onCancelPlacement,
}: {
  nodes: OrchestraNode[];
  selectedId: string;
  focusRequest: { id: string } | null;
  runPath: string[];
  edgeSteps?: OrchestraEdgeSteps[];
  onSelect: (id: string, reason: 'click' | 'drag' | 'box') => void;
  onMove?: (positions: Record<string, CanvasNodePosition>) => void;
  addControl?: ReactNode;
  renderEdgeAdd?: (label: string, insertion: OrchestraEdgeInsertion) => ReactNode;
  onConnectionChange?: (targetId: string, connected: boolean, fromInput?: boolean) => void;
  onIfBranchChange?: (
    ifNodeId: string,
    branch: 'true' | 'false',
    targetNodeId?: string,
  ) => void;
  renderConnectionAdd?: (
    position: CanvasNodePosition | undefined,
    fromInput: boolean,
    close: () => void,
    ifBranch?: { ifNodeId: string; branch: 'true' | 'false' },
  ) => ReactNode;
  renderNodeMenu: (node: OrchestraNode, scale: number) => ReactNode;
  placement: { label: string; icon: LucideIcon; style: string } | null;
  onPlace: (position: CanvasNodePosition) => void;
  onCancelPlacement: () => void;
}) {
  const container = useRef<HTMLElement>(null);
  const placementControl = useRef<HTMLButtonElement>(null);
  const placementHintId = useId();
  const [pointer, setPointer] = useState<CanvasNodePosition | null>(null);
  const lastFocus = useRef<typeof focusRequest>(null);
  const gesture = useRef<Gesture | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<OrchestraViewport | null>(null);
  const [handMode, setHandMode] = useState(false);
  const [drag, setDrag] = useState<Record<string, CanvasNodePosition> | null>(null);
  const [box, setBox] = useState<OrchestraSelectionBox | null>(null);
  const [selection, setSelection] = useState<{ primaryId: string; ids: Set<string> } | null>(null);
  const [panning, setPanning] = useState(false);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [connection, setConnection] = useState<{
    port: ConnectionPort;
    point: CanvasNodePosition;
    overPort: boolean;
  } | null>(null);
  const [connectionAdd, setConnectionAdd] = useState<{
    anchor: CanvasNodePosition;
    position?: CanvasNodePosition;
    fromInput: boolean;
    ifBranch?: { ifNodeId: string; branch: 'true' | 'false' };
  } | null>(null);

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => {
      const width = element.clientWidth;
      const height = element.clientHeight;
      setSize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };
    const observer = new ResizeObserver(measure);
    measure();
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    setPointer(null);
    if (!placement) return;
    placementControl.current?.focus({ preventScroll: true });
  }, [placement]);

  const visibleNodes = useMemo(
    () => nodes.map((node) => (drag?.[node.id] ? { ...node, position: drag[node.id] } : node)),
    [drag, nodes],
  );
  const [entry, ...otherNodes] = visibleNodes;
  const router = otherNodes.find(({ id }) => id === routerId);
  const branches = otherNodes.filter((node) => node.id !== routerId && !node.inline);
  const routedBranches = branches.filter((node) => node.fromRouter);
  const routerHeight = orchestraRouterHeight(routedBranches.length);
  const nodeHeight = (id: string) => (id === routerId ? routerHeight : orchestraNodeHeight);
  const bounds = nodes.reduce(
    (box, { id, position }) => ({
      left: Math.min(box.left, position.x - margin),
      top: Math.min(box.top, position.y - margin),
      right: Math.max(box.right, position.x + nodeWidth + margin),
      bottom: Math.max(box.bottom, position.y + nodeHeight(id) + margin),
    }),
    { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity },
  );
  const graphWidth = bounds.right - bounds.left;
  const graphHeight = bounds.bottom - bounds.top;
  const fitWidth = Math.max(1, size.width - leftControls);
  const fitHeight = Math.max(1, size.height - bottomControls);
  const fitScale = Math.max(0.02, Math.min(1, fitWidth / graphWidth, fitHeight / graphHeight));
  const minScale = Math.min(fitScale, 0.25);
  const fitX = leftControls + (fitWidth - graphWidth * fitScale) / 2 - bounds.left * fitScale;
  const fitY = (fitHeight - graphHeight * fitScale) / 2 - bounds.top * fitScale;
  const fitView = { scale: fitScale, x: fitX, y: fitY };

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const initialView = { x: fitX, y: fitY, scale: fitScale };

    const handleWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('[popover]')) return;
      // Trackpads and mouse wheels may report pixels, lines, or pages.
      const mode = event.deltaMode;
      if (!event.deltaX && !event.deltaY) return;
      event.preventDefault();
      if (gesture.current) return;

      const dx = event.deltaX * (mode === 1 ? 16 : mode === 2 ? element.clientWidth : 1);
      const dy = event.deltaY * (mode === 1 ? 16 : mode === 2 ? element.clientHeight : 1);
      const zoom = event.ctrlKey || event.metaKey || handMode;
      const rect = element.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setViewport((current) => {
        const base = current ?? initialView;
        if (!zoom) {
          const horizontal = event.shiftKey && dx === 0;
          return { ...base, x: base.x - (horizontal ? dy : dx), y: base.y - (horizontal ? 0 : dy) };
        }
        if (!dy) return current;
        const factor = Math.exp(-Math.max(-160, Math.min(160, dy)) * 0.0025);
        const zoomed = zoomOrchestraViewport(base, anchor, factor, minScale);
        return zoomed === base ? current : zoomed;
      });
    };

    element.addEventListener('wheel', handleWheel, { passive: false });
    return () => element.removeEventListener('wheel', handleWheel);
  }, [fitScale, fitX, fitY, minScale, handMode]);

  const view = viewport ?? fitView;
  useLayoutEffect(() => {
    if (!focusRequest || lastFocus.current === focusRequest || !size.width || !size.height) return;
    const node = nodes.find(({ id }) => id === focusRequest.id);
    if (!node) return;
    lastFocus.current = focusRequest;
    setSelection(null);
    const height = node.id === routerId ? routerHeight : orchestraNodeHeight;
    const scale = Math.max(
      view.scale,
      Math.min(0.95, fitWidth / (nodeWidth + 24), fitHeight / (height + 24)),
    );
    setViewport({
      scale,
      x: leftControls + fitWidth / 2 - (node.position.x + nodeWidth / 2) * scale,
      y: fitHeight / 2 - (node.position.y + height / 2) * scale,
    });
  }, [focusRequest, nodes, size.width, size.height, routerHeight, fitWidth, fitHeight, view.scale]);

  const placementPoint = pointer ?? {
    x: Math.max(leftControls, leftControls + (fitWidth - nodeWidth * view.scale) / 2),
    y: Math.max(0, (fitHeight - orchestraNodeHeight * view.scale) / 2),
  };

  function pointInCanvas(event: { clientX: number; clientY: number }) {
    const rect = container.current?.getBoundingClientRect();
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : placementPoint;
  }

  function movePlacementWithKey(event: ReactKeyboardEvent<HTMLButtonElement>) {
    const step = event.shiftKey ? 40 : 10;
    const movement = {
      ArrowLeft: { x: -step, y: 0 },
      ArrowRight: { x: step, y: 0 },
      ArrowUp: { x: 0, y: -step },
      ArrowDown: { x: 0, y: step },
    };
    const delta = movement[event.key as keyof typeof movement];
    if (!delta) return;
    event.preventDefault();
    setPointer({
      x: Math.max(0, Math.min(size.width - 1, placementPoint.x + delta.x)),
      y: Math.max(0, Math.min(size.height - 1, placementPoint.y + delta.y)),
    });
  }

  function centerAt(point: CanvasNodePosition, scale: number) {
    setViewport({
      scale,
      x: leftControls + fitWidth / 2 - point.x * scale,
      y: fitHeight / 2 - point.y * scale,
    });
  }

  function zoomBy(factor: number) {
    if (gesture.current) return;
    const anchor = { x: leftControls + fitWidth / 2, y: fitHeight / 2 };
    setViewport((current) => zoomOrchestraViewport(current ?? fitView, anchor, factor, minScale));
  }

  function centerSelected() {
    const selected = nodes.find((node) => node.id === selectedId);
    if (!selected) return;
    centerAt(
      {
        x: selected.position.x + nodeWidth / 2,
        y: selected.position.y + nodeHeight(selected.id) / 2,
      },
      Math.max(view.scale, 0.7),
    );
  }

  function nodesInBox(rect: OrchestraSelectionBox, boxView: OrchestraViewport) {
    return new Set(
      nodes
        .filter(({ id, position }) =>
          orchestraNodeIntersectsSelection(
            boxView,
            { ...position, width: nodeWidth, height: nodeHeight(id) },
            rect,
          ),
        )
        .map(({ id }) => id),
    );
  }

  const selectedIds = box
    ? nodesInBox(box, view)
    : selection?.primaryId === selectedId
      ? selection.ids
      : null;

  function selectSingle(id: string, reason: 'click' | 'drag' = 'click') {
    setSelection(null);
    onSelect(id, reason);
  }

  function leaveEdge(event: ReactPointerEvent, edgeKey: string) {
    const next = event.relatedTarget;
    if (
      next instanceof Element &&
      next.closest('[data-orchestra-edge-hover]')?.getAttribute('data-orchestra-edge-hover') ===
        edgeKey
    ) {
      return;
    }
    setHoveredEdge((current) => (current === edgeKey ? null : current));
  }

  function startConnection(event: ReactPointerEvent<HTMLButtonElement>, port: ConnectionPort) {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (!event.isPrimary || gesture.current) return;
    setHoveredEdge(null);
    gesture.current = {
      kind: 'connection',
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      view,
      port,
    };
    container.current?.focus({ preventScroll: true });
    container.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function openConnectionPicker(port: ConnectionPort, anchor: CanvasNodePosition) {
    if (!renderConnectionAdd) return;
    setConnectionAdd({
      anchor,
      fromInput: port.id === entry.id,
      ...(port.ifBranch
        ? {
            ifBranch: { ifNodeId: port.id, branch: port.ifBranch },
            position: { x: port.position.x + 88, y: port.position.y - orchestraNodeHeight / 2 },
          }
        : {}),
    });
  }

  function connectionDrop(
    event: ReactPointerEvent,
    active: Extract<Gesture, { kind: 'connection' }>,
  ): ConnectionDrop | undefined {
    const element = document.elementFromPoint(event.clientX, event.clientY);
    const { port } = active;
    const destination = element?.closest<HTMLElement>('[data-orchestra-port]')?.dataset;
    const id = destination?.orchestraPort;
    if (id && destination.side !== port.side) {
      const sourceId = port.side === 'from' ? port.id : id;
      const targetId = port.side === 'to' ? port.id : id;
      if (port.ifBranch && port.side === 'from') {
        if (targetId !== sourceId && targetId !== entry.id) {
          return { kind: 'connect-if', sourceId, branch: port.ifBranch, targetId };
        }
        return undefined;
      }
      if (
        (port.side === 'from' || !port.connected) &&
        (targetId !== routerId || sourceId === entry.id) &&
        !edges.some((edge) => edge.sourceId === sourceId && edge.id === targetId && edge.connected)
      ) {
        return { kind: 'connect', targetId, sourceId };
      }
    }
    if (
      element === container.current ||
      element?.matches('[data-orchestra-background], path[data-orchestra-edge-hover]')
    ) {
      if (port.side === 'from') {
        if (port.ifBranch) return { kind: 'add-if', sourceId: port.id, branch: port.ifBranch };
        return { kind: 'add', sourceId: port.id };
      }
      if (port.side === 'to' && port.connected && port.sourceId) {
        if (port.ifBranch) {
          return { kind: 'disconnect-if', sourceId: port.sourceId, branch: port.ifBranch };
        }
        return { kind: 'disconnect', targetId: port.id, sourceId: port.sourceId };
      }
    }
  }

  function startGesture(event: ReactPointerEvent, node?: OrchestraNode) {
    if (!event.isPrimary || gesture.current || (event.button !== 0 && event.button !== 1)) return;
    setHoveredEdge(null);
    const base = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      view,
    };
    event.stopPropagation();

    if (event.button === 1 || handMode || (!node && event.pointerType === 'touch')) {
      gesture.current = {
        ...base,
        kind: 'pan',
        targetId: event.button === 0 ? node?.id : undefined,
      };
      setPanning(true);
    } else if (node) {
      if (!onMove) return;
      const keepGroup = selectedIds && selectedIds.has(node.id) && selectedIds.size > 1;
      if (!keepGroup) selectSingle(node.id, 'drag');
      const group = keepGroup ? nodes.filter(({ id }) => selectedIds.has(id)) : [node];
      gesture.current = {
        ...base,
        kind: 'nodes',
        targetId: node.id,
        origins: Object.fromEntries(group.map(({ id, position }) => [id, position])),
      };
      (event.currentTarget as HTMLElement).focus({ preventScroll: true });
    } else {
      gesture.current = { ...base, kind: 'box', anchor: pointInCanvas(event) };
      container.current?.focus({ preventScroll: true });
    }

    container.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function moveGesture(event: ReactPointerEvent) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const delta = { x: event.clientX - active.start.x, y: event.clientY - active.start.y };
    const moved = Math.hypot(delta.x, delta.y) >= dragThreshold;

    if (active.kind === 'pan') {
      setViewport({ ...active.view, x: active.view.x + delta.x, y: active.view.y + delta.y });
    } else if (active.kind === 'box') {
      setBox(moved ? orchestraSelectionBox(active.anchor, pointInCanvas(event)) : null);
    } else if (active.kind === 'connection') {
      setConnection(
        moved
          ? {
              port: active.port,
              point: orchestraCanvasPosition(active.view, pointInCanvas(event)),
              overPort: connectionDrop(event, active)?.kind === 'connect',
            }
          : null,
      );
    } else {
      setDrag(moved ? moveOrchestraNodes(active.origins, delta, active.view.scale) : null);
    }
  }

  function endGesture(event: ReactPointerEvent) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    gesture.current = null;
    setBox(null);
    setDrag(null);
    setPanning(false);
    setConnection(null);
    if (event.type !== 'pointerup') return;

    const delta = { x: event.clientX - active.start.x, y: event.clientY - active.start.y };
    const moved = Math.hypot(delta.x, delta.y) >= dragThreshold;
    if (active.kind === 'pan') {
      if (!moved && active.targetId) selectSingle(active.targetId);
    } else if (active.kind === 'box') {
      const ids = moved
        ? nodesInBox(orchestraSelectionBox(active.anchor, pointInCanvas(event)), active.view)
        : new Set<string>();
      const primaryId = ids.has(selectedId)
        ? selectedId
        : (ids.values().next().value ?? selectedId);
      setSelection({ primaryId, ids });
      if (ids.size) onSelect(primaryId, 'box');
    } else if (active.kind === 'connection') {
      if (!moved) {
        if (active.port.side === 'from') openConnectionPicker(active.port, pointInCanvas(event));
        return;
      }
      const drop = connectionDrop(event, active);
      if (drop?.kind === 'connect') {
        onConnectionChange?.(drop.targetId, true, drop.sourceId === entry.id);
      } else if (drop?.kind === 'disconnect') {
        onConnectionChange?.(drop.targetId, false, drop.sourceId === entry.id);
      } else if (drop?.kind === 'connect-if') {
        onIfBranchChange?.(drop.sourceId, drop.branch, drop.targetId);
      } else if (drop?.kind === 'disconnect-if') {
        onIfBranchChange?.(drop.sourceId, drop.branch, undefined);
      } else if ((drop?.kind === 'add' || drop?.kind === 'add-if') && renderConnectionAdd) {
        const anchor = pointInCanvas(event);
        const position = orchestraCanvasPosition(active.view, anchor);
        setConnectionAdd({
          anchor,
          position: { ...position, y: position.y - orchestraNodeHeight / 2 },
          fromInput: drop.sourceId === entry.id,
          ...(drop.kind === 'add-if'
            ? { ifBranch: { ifNodeId: drop.sourceId, branch: drop.branch } }
            : {}),
        });
      }
    } else {
      if (!moved) {
        selectSingle(active.targetId);
        return;
      }
      setViewport(active.view);
      onMove?.(moveOrchestraNodes(active.origins, delta, active.view.scale));
    }
  }

  function navigateMap(event: ReactMouseEvent<HTMLButtonElement>) {
    if (event.detail === 0) {
      centerSelected();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    centerAt(
      {
        x: bounds.left + ((event.clientX - rect.left) / rect.width) * graphWidth,
        y: bounds.top + ((event.clientY - rect.top) / rect.height) * graphHeight,
      },
      view.scale,
    );
  }

  function branchPort(index: number) {
    return branchListTop + (index + 0.5) * branchRowHeight;
  }

  function makeEdge(
    from: OrchestraNode,
    to: OrchestraNode,
    portY = nodeHeight(from.id) / 2,
    endpoints?: { from?: CanvasNodePosition; to?: CanvasNodePosition },
  ) {
    const source = endpoints?.from ?? {
      x: from.position.x + nodeWidth,
      y: from.position.y + portY,
    };
    const split =
      router && to.fromInput && to.fromRouter
        ? Math.min(15, 9 / view.scale) * (from.id === entry.id ? -1 : 1)
        : 0;
    const target = endpoints?.to ?? {
      x: to.position.x,
      y: to.position.y + nodeHeight(to.id) / 2 + split,
    };
    const active = runPath.indexOf(to.id) > 0 && runPath[runPath.indexOf(to.id) - 1] === from.id;
    const selected = (selectedIds?.has(to.id) ?? to.id === selectedId) && !to.disabled;
    // The two Bezier control points are symmetrical around the endpoints' midpoint.
    return {
      id: to.id,
      sourceId: from.id,
      key: `${from.id}:${to.id}`,
      from: source,
      to: target,
      connected: !to.disconnected,
      name: `${from.title} → ${to.title}`,
      label: `Thêm node trên đường nối từ ${from.title} đến ${to.title}`,
      x: view.x + ((source.x + target.x) / 2) * view.scale,
      y: view.y + ((source.y + target.y) / 2) * view.scale,
      stroke: active ? '#059669' : selected ? '#6366f1' : '#a8afbe',
      strokeWidth: active ? 2.8 : selected ? 2.1 : 1.5,
      disabled: to.disabled,
    };
  }

  const routedEdges = router
    ? routedBranches.map((node, index) => makeEdge(router, node, branchPort(index)))
    : [];
  const ifEdges: Array<ReturnType<typeof makeEdge> & { ifBranch: 'true' | 'false' }> = [];
  const ifFromPorts: ConnectionPort[] = [];
  for (const node of visibleNodes) {
    if (!node.isIfNode) continue;
    const branchesSpec: Array<{ branch: 'true' | 'false'; targetId?: string; index: number }> = [
      { branch: 'true', targetId: node.trueTargetId, index: 0 },
      { branch: 'false', targetId: node.falseTargetId, index: 1 },
    ];
    for (const spec of branchesSpec) {
      const target = spec.targetId
        ? visibleNodes.find((item) => item.id === spec.targetId)
        : undefined;
      const portY = orchestraNodeHeight * (spec.index === 0 ? 0.34 : 0.66);
      const portPos = {
        x: node.position.x + nodeWidth,
        y: node.position.y + portY,
      };
      ifFromPorts.push({
        key: `${node.id}:if:${spec.branch}`,
        id: node.id,
        ifBranch: spec.branch,
        side: 'from',
        name: `${node.title} (${spec.branch})`,
        connected: Boolean(target),
        position: portPos,
      });
      if (target) {
        const edge = makeEdge(node, target, portY, { from: portPos });
        ifEdges.push({
          ...edge,
          key: `${node.id}:${spec.branch}:${target.id}`,
          connected: true,
          ifBranch: spec.branch,
        });
      }
    }
  }
  const ifTargetByNodeId = new Map(ifEdges.map((edge) => [edge.id, edge]));
  const edges = [
    ...(router ? [makeEdge(entry, router), ...routedEdges] : []),
    ...branches.filter((node) => node.fromInput).map((node) => makeEdge(entry, node)),
    ...ifEdges,
  ];
  const ports: ConnectionPort[] = edges
    .filter((edge) => {
      if ('ifBranch' in edge) return true;
      return !ifTargetByNodeId.has(edge.id) || edge.connected;
    })
    .map((edge) => ({
      key: edge.key,
      id: edge.id,
      sourceId: edge.sourceId,
      ...('ifBranch' in edge ? { ifBranch: edge.ifBranch as 'true' | 'false' } : {}),
      side: 'to',
      name: edge.name,
      connected: edge.connected,
      position: edge.to,
    }));
  ports.push(...ifFromPorts);
  ports.push({
    key: entry.id,
    id: entry.id,
    side: 'from',
    name: entry.title,
    connected:
      (router && !router.disconnected) ||
      branches.some((node) => node.fromInput && !node.disconnected),
    position: { x: entry.position.x + nodeWidth, y: entry.position.y + orchestraNodeHeight / 2 },
  });
  if (router) {
    for (const edge of routedEdges) {
      ports.push({
        key: `${edge.id}:from`,
        id: router.id,
        side: 'from',
        name: router.title,
        connected: edge.connected,
        position: edge.from,
      });
    }
    if (!routedEdges.length) {
      ports.push({
        key: router.id,
        id: router.id,
        side: 'from',
        name: router.title,
        connected: false,
        position: { x: router.position.x + nodeWidth, y: router.position.y + routerHeight / 2 },
      });
    }
  } else {
    for (const node of routedBranches.filter((node) => !node.fromInput)) {
      ports.push({
        key: `unconnected:${node.id}`,
        id: node.id,
        sourceId: entry.id,
        side: 'to',
        name: node.title,
        connected: false,
        position: { x: node.position.x, y: node.position.y + orchestraNodeHeight / 2 },
      });
    }
  }

  const showPorts = !placement && !drag && !panning && !box;
  const showNodeControls = showPorts && !connection;
  const nodeById = new Map(visibleNodes.map((node) => [node.id, node]));
  const stepsByEdge = new Map(
    edgeSteps.map((edge) => [`${edge.sourceId}:${edge.targetId}`, edge.stepIds]),
  );
  const segments = edges.flatMap((edge) => {
    if (!edge.connected) return [];
    const source = nodeById.get(edge.sourceId);
    const target = nodeById.get(edge.id);
    if (!source || !target) return [];
    const intermediate = (stepsByEdge.get(edge.key) ?? []).flatMap((id) => {
      const node = nodeById.get(orchestraScenarioNodeId(id));
      return node ? [node] : [];
    });
    const chain = [source, ...intermediate, target];
    return chain.slice(1).map((to, index) => {
      const segment = intermediate.length
        ? makeEdge(chain[index], to, undefined, {
            from: index === 0 ? edge.from : undefined,
            to: to === target ? edge.to : undefined,
          })
        : edge;
      return {
        ...segment,
        ...('ifBranch' in edge ? { ifBranch: edge.ifBranch as 'true' | 'false' } : {}),
        logicalKey: edge.key,
        insertion: {
          sourceId: edge.sourceId,
          targetId: edge.id,
          index,
          center: {
            x: (segment.from.x + segment.to.x) / 2,
            y: (segment.from.y + segment.to.y) / 2,
          },
        },
      };
    });
  });
  const edgeAddAnchors =
    renderEdgeAdd && showNodeControls
      ? segments.filter(({ x, y }) => x > 0 && x < size.width && y > 0 && y < size.height)
      : [];
  const movingInput =
    connection?.port.side === 'to' && connection.port.connected
      ? edges.find(({ key }) => key === connection.port.key)
      : undefined;

  return (
    <section
      ref={container}
      tabIndex={-1}
      aria-label="Sơ đồ điều phối"
      onKeyDown={(event) => {
        const active = gesture.current;
        if (event.key === 'Delete' && active) {
          event.preventDefault();
          return;
        }
        if (event.key !== 'Escape' || (!placement && !selection && active?.kind !== 'connection'))
          return;
        if (event.target instanceof Element && event.target.closest('[popover]')) return;
        event.preventDefault();
        if (active?.kind === 'connection') {
          gesture.current = null;
          setConnection(null);
          if (event.currentTarget.hasPointerCapture(active.pointerId)) {
            event.currentTarget.releasePointerCapture(active.pointerId);
          }
        } else if (placement) onCancelPlacement();
        else setSelection(null);
      }}
      onMouseDown={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onAuxClick={(event) => {
        if (event.button === 1) event.preventDefault();
      }}
      onPointerDown={(event) => startGesture(event)}
      onPointerMove={moveGesture}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      onLostPointerCapture={endGesture}
      className={`relative min-h-0 min-w-0 flex-1 touch-none overflow-clip bg-[#f6f7fb] select-none ${panning ? 'cursor-grabbing' : handMode ? 'cursor-grab' : 'cursor-crosshair'}`}
      style={{
        backgroundImage: 'radial-gradient(circle, #c5cad7 1px, transparent 1.15px)',
        backgroundSize: `${Math.max(9, 16 * view.scale)}px ${Math.max(9, 16 * view.scale)}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
    >
      <div
        data-orchestra-background
        className="absolute inset-0 origin-top-left"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          {segments
            .filter((edge) => edge.logicalKey !== movingInput?.key)
            .map((edge) => (
              <path
                key={edge.key}
                data-orchestra-edge={edge.id}
                data-source-node={edge.sourceId}
                d={connectionPath(edge.from, edge.to)}
                fill="none"
                stroke={edge.stroke}
                strokeWidth={edge.strokeWidth}
                strokeDasharray={edge.disabled ? '5 5' : undefined}
              />
            ))}
          {edgeAddAnchors.map((edge) => (
            <path
              key={`hover:${edge.key}`}
              data-orchestra-edge-hover={edge.key}
              d={connectionPath(edge.from, edge.to)}
              fill="none"
              stroke="transparent"
              strokeWidth={12}
              vectorEffect="non-scaling-stroke"
              pointerEvents="stroke"
              onPointerEnter={(event) => {
                if (event.pointerType !== 'touch' && !gesture.current) setHoveredEdge(edge.key);
              }}
              onPointerLeave={(event) => leaveEdge(event, edge.key)}
            />
          ))}
          {connection && (
            <path
              data-orchestra-connection-preview
              d={
                connection.port.side === 'to' && !movingInput
                  ? connectionPath(connection.point, connection.port.position)
                  : connectionPath(movingInput?.from ?? connection.port.position, connection.point)
              }
              fill="none"
              stroke={connection.overPort ? '#059669' : '#6366f1'}
              strokeWidth={2}
              strokeDasharray="5 5"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {ifEdges
          .filter((edge) => edge.key !== movingInput?.key)
          .map((edge) => (
            <span
              key={`label:${edge.key}`}
              className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded bg-[#f6f7fb] px-1.5 py-0.5 text-[11px] leading-none font-medium ${
                edge.ifBranch === 'true' ? 'text-emerald-700' : 'text-rose-700'
              }`}
              style={{
                left: (edge.from.x + edge.to.x) / 2,
                top: (edge.from.y + edge.to.y) / 2,
              }}
            >
              {edge.ifBranch}
            </span>
          ))}
        {visibleNodes.map((node) => {
          const Icon = node.icon;
          const isEntry = node.id === entry.id;
          const selected = selectedIds?.has(node.id) ?? node.id === selectedId;
          const active = runPath.includes(node.id);
          return (
            <div
              key={node.id}
              className={`group absolute hover:z-20 focus-within:z-20 ${selected ? 'z-10' : ''}`}
              style={{
                left: node.position.x,
                top: node.position.y,
                width: nodeWidth,
                height: nodeHeight(node.id),
              }}
            >
              <button
                type="button"
                title={node.title}
                aria-label={node.title}
                aria-pressed={selected}
                data-orchestra-node={node.id}
                onPointerDown={(event) => startGesture(event, node)}
                onClick={(event) => {
                  if (event.detail === 0 || (!onMove && !handMode)) selectSingle(node.id);
                }}
                onFocus={(event) => {
                  if (gesture.current || !event.currentTarget.matches(':focus-visible')) return;
                  centerAt(
                    {
                      x: node.position.x + nodeWidth / 2,
                      y: node.position.y + nodeHeight(node.id) / 2,
                    },
                    Math.max(view.scale, 0.7),
                  );
                }}
                className={`relative flex size-full flex-col border text-left shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-indigo-600 ${isEntry ? 'rounded-2xl bg-slate-200/85' : 'justify-center gap-1.5 rounded-xl bg-white px-2.5'} ${handMode ? 'cursor-grab' : 'cursor-pointer'} ${selected ? 'ring-2 ring-indigo-200' : ''} ${active ? 'border-emerald-600' : selected ? 'border-indigo-600' : 'border-slate-200 hover:border-indigo-400'}`}
              >
                {isEntry ? (
                  <>
                    <span className="flex h-6 shrink-0 items-center px-2.5 pr-8 text-[11px] font-bold leading-none tracking-wide text-slate-600">
                      START
                    </span>
                    <span className="flex w-full flex-1 items-center gap-2.5 rounded-2xl bg-white px-3 shadow-sm">
                      <span
                        className={`grid size-8 shrink-0 place-items-center rounded-xl shadow-sm ${node.iconClass}`}
                      >
                        <Icon
                          aria-hidden="true"
                          data-colored="true"
                          className="size-4.5 stroke-white!"
                        />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-base font-bold text-slate-900 uppercase">
                        {node.title}
                      </span>
                      {active && (
                        <Check
                          className="size-4 shrink-0 text-emerald-700"
                          aria-label="Đã đi qua"
                        />
                      )}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className={`flex w-full items-center gap-2 ${node.id === routerId && routedBranches.length ? 'absolute inset-x-0 top-2.5 px-2.5' : ''}`}
                    >
                      <span
                        className={`grid size-7 shrink-0 place-items-center rounded-md ${node.iconClass}`}
                      >
                        <Icon
                          aria-hidden="true"
                          data-colored="true"
                          className="size-4 stroke-white!"
                        />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
                        {node.title}
                      </span>
                      {active && (
                        <Check
                          className="size-4 shrink-0 text-emerald-700"
                          aria-label="Đã đi qua"
                        />
                      )}
                    </span>
                    {node.id === routerId && routedBranches.length ? (
                      <span className="absolute inset-x-2.5 grid" style={{ top: branchListTop }}>
                        {routedBranches.map((branch) => {
                          const highlighted = runPath.includes(branch.id);
                          return (
                            <span
                              key={branch.id}
                              className="flex min-w-0 items-center"
                              style={{ height: branchRowHeight }}
                            >
                              <span
                                title={branch.title}
                                className={`block h-6 w-full truncate rounded-md px-2 py-1 text-[11px] leading-4 ${highlighted ? 'bg-emerald-50 font-medium text-emerald-800' : branch.disabled ? 'bg-slate-50 text-slate-500' : 'bg-indigo-50/75 text-indigo-900'}`}
                              >
                                {branch.title}
                              </span>
                            </span>
                          );
                        })}
                      </span>
                    ) : !node.isIfNode ? (
                      <span className="w-full truncate rounded-md bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
                        {node.disabled ? 'Đã tắt · ' : node.trigger ? `${node.trigger} · ` : ''}
                        {node.detail}
                      </span>
                    ) : null}
                  </>
                )}
              </button>
              {showNodeControls && renderNodeMenu(node, view.scale)}
            </div>
          );
        })}
      </div>

      {showPorts &&
        ports.map((port) => {
          const { position, side, connected } = port;
          const label = `${side === 'from' ? 'Kéo để nối thêm dây' : connected ? 'Kéo để tháo dây' : 'Kéo để nối dây'} · ${port.name}`;
          return (
            <div
              key={port.key}
              className="pointer-events-none absolute z-20 grid size-4 -translate-x-1/2 -translate-y-1/2 place-items-center"
              style={{
                left: view.x + position.x * view.scale,
                top: view.y + position.y * view.scale,
              }}
            >
              {onConnectionChange ? (
                <button
                  type="button"
                  data-orchestra-port={port.id}
                  data-side={side}
                  data-source-node={port.sourceId}
                  aria-label={label}
                  title={label}
                  className="pointer-events-auto grid size-full cursor-crosshair place-items-center rounded-full hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-600"
                  onPointerDown={(event) => startConnection(event, port)}
                  onClick={(event) => {
                    if (event.detail !== 0 || gesture.current) return;
                    if (side === 'to')
                      onConnectionChange(port.id, !connected, port.sourceId === entry.id);
                    else
                      openConnectionPicker(port, {
                        x: view.x + position.x * view.scale,
                        y: view.y + position.y * view.scale,
                      });
                  }}
                >
                  <Port connected={connected} />
                </button>
              ) : (
                <Port connected={connected} />
              )}
            </div>
          );
        })}

      {showNodeControls &&
        renderConnectionAdd &&
        ifFromPorts
          .filter((port) => !port.connected && port.ifBranch)
          .map((port) => {
            const branch = port.ifBranch!;
            const stubLeft = view.x + (port.position.x + 7) * view.scale;
            const stubTop = view.y + port.position.y * view.scale;
            return (
              <div
                key={`stub:${port.key}`}
                className="pointer-events-none absolute z-10 flex -translate-y-1/2 items-center"
                style={{ left: stubLeft, top: stubTop }}
              >
                <div className="relative flex h-0.5 w-14 items-center justify-center bg-[#c2c7d4]">
                  <span className="bg-[#f6f7fb] px-1 text-[11px] font-medium leading-none text-slate-500">
                    {branch}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={`Thêm node cho nhánh ${branch}`}
                  title={`Thêm node cho nhánh ${branch}`}
                  onPointerDown={(event) => event.stopPropagation()}
                  onClick={() =>
                    openConnectionPicker(port, {
                      x: stubLeft + 70,
                      y: stubTop,
                    })
                  }
                  className="pointer-events-auto grid size-6 shrink-0 place-items-center rounded-md border border-slate-300/90 bg-white text-slate-600 shadow-2xs transition hover:border-indigo-400 hover:text-indigo-600"
                >
                  <Plus className="size-3.5" />
                </button>
              </div>
            );
          })}

      {connectionAdd && renderConnectionAdd && (
        <div
          className="pointer-events-none absolute z-20 [&>[popover]]:pointer-events-auto"
          style={{ left: connectionAdd.anchor.x, top: connectionAdd.anchor.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {renderConnectionAdd(
            connectionAdd.position,
            connectionAdd.fromInput,
            () => setConnectionAdd(null),
            connectionAdd.ifBranch,
          )}
        </div>
      )}

      {(renderEdgeAdd || onConnectionChange || onIfBranchChange) &&
        edgeAddAnchors.map((anchor) => (
          <div
            key={anchor.key}
            data-orchestra-edge-hover={anchor.key}
            className={`pointer-events-none absolute z-20 flex -translate-x-1/2 -translate-y-1/2 items-center gap-1 [&>[popover]]:pointer-events-auto [&>button:focus-visible]:pointer-events-auto [&>button:focus-visible]:opacity-100 [&>button[aria-expanded=true]]:pointer-events-auto [&>button[aria-expanded=true]]:opacity-100 ${hoveredEdge === anchor.key ? '[&>button]:pointer-events-auto [&>button]:opacity-100' : '[&>button]:pointer-events-none [&>button]:opacity-0'}`}
            style={{ left: anchor.x, top: anchor.y }}
            onPointerLeave={(event) => leaveEdge(event, anchor.key)}
            onPointerDown={(event) => {
              if (
                event.button !== 1 ||
                (event.target instanceof Element && event.target.closest('[popover]'))
              ) {
                event.stopPropagation();
              }
            }}
          >
            {renderEdgeAdd && renderEdgeAdd(anchor.label, anchor.insertion)}
            {(onConnectionChange || onIfBranchChange) && (
              <button
                type="button"
                aria-label="Tháo dây nối"
                title="Tháo dây nối"
                onClick={() => {
                  if ('ifBranch' in anchor && anchor.ifBranch) {
                    onIfBranchChange?.(anchor.sourceId, anchor.ifBranch, undefined);
                  } else {
                    onConnectionChange?.(anchor.id, false, anchor.sourceId === entry.id);
                  }
                  setHoveredEdge(null);
                }}
                className="grid size-6 place-items-center rounded-full border border-rose-200 bg-white text-rose-600 shadow-xs transition hover:border-rose-400 hover:bg-rose-50 focus-visible:outline-2 focus-visible:outline-rose-600"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
        ))}

      {box && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute z-10 border border-indigo-500 bg-indigo-500/12"
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
        />
      )}

      {placement && (
        <>
          <button
            ref={placementControl}
            type="button"
            aria-label={`Đặt node ${placement.label}`}
            aria-describedby={placementHintId}
            onPointerDown={(event) => {
              if (event.button === 1) startGesture(event);
              else event.stopPropagation();
            }}
            onPointerMove={(event) => setPointer(pointInCanvas(event))}
            onKeyDown={movePlacementWithKey}
            onContextMenu={(event) => {
              event.preventDefault();
              onCancelPlacement();
            }}
            onClick={(event) => {
              const point = event.detail ? pointInCanvas(event) : placementPoint;
              setViewport(view);
              onPlace(orchestraCanvasPosition(view, point));
            }}
            className="absolute inset-0 z-15 cursor-crosshair text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-indigo-500"
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 flex origin-top-left items-center gap-2 rounded-xl border border-dashed border-indigo-500 bg-white/95 p-3 shadow-md"
              style={{
                width: nodeWidth,
                height: orchestraNodeHeight,
                transform: `translate(${placementPoint.x}px, ${placementPoint.y}px) scale(${view.scale})`,
              }}
            >
              <span
                className={`grid size-7 shrink-0 place-items-center rounded-md ${placement.style}`}
              >
                <placement.icon
                  aria-hidden="true"
                  data-colored="true"
                  className="size-4 stroke-white!"
                />
              </span>
              <span className="min-w-0 truncate text-sm font-semibold text-slate-900">
                {placement.label}
              </span>
            </span>
          </button>
          <div
            onPointerDown={(event) => event.stopPropagation()}
            className="absolute top-2 left-1/2 z-20 flex max-w-[calc(100%-1rem)] -translate-x-1/2 items-center gap-2 rounded-lg border border-indigo-200 bg-white px-2 py-1 shadow-sm"
          >
            <span id={placementHintId} role="status" className="text-xs text-slate-700">
              Chọn vị trí trên sơ đồ để đặt node.
              <span className="sr-only">
                Dùng các phím mũi tên để di chuyển, Enter để đặt hoặc Escape để hủy.
              </span>
            </span>
            <button
              type="button"
              className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600"
              onClick={onCancelPlacement}
            >
              Hủy
            </button>
          </div>
        </>
      )}

      <div
        onPointerDown={(event) => event.stopPropagation()}
        className="absolute top-1/2 left-2 z-20 -translate-y-1/2 sm:left-3"
      >
        <div
          role="group"
          aria-label="Điều khiển sơ đồ"
          className="flex w-max flex-col items-center rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
        >
          {addControl}
          {addControl && <span className="my-0.5 h-px w-4 bg-slate-200" />}
          <button
            type="button"
            onClick={() => setHandMode(false)}
            aria-pressed={!handMode}
            className={viewportButton}
            title="Chọn node · Kéo chuột trái trên nền để quét chọn"
            aria-label="Chọn node"
          >
            <MousePointer2 className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setHandMode(true)}
            aria-pressed={handMode}
            className={viewportButton}
            title="Di chuyển sơ đồ · Giữ chuột giữa ở mọi chế độ"
            aria-label="Di chuyển sơ đồ"
          >
            <Hand className="size-4" />
          </button>
        </div>
      </div>
      <div
        onPointerDown={(event) => event.stopPropagation()}
        className="absolute right-2 bottom-2 z-20 flex flex-col items-end gap-1.5 sm:right-3 sm:bottom-3"
      >
        <button
          type="button"
          aria-label="Điều hướng bằng bản đồ thu nhỏ"
          title="Điều hướng bằng bản đồ thu nhỏ"
          onClick={navigateMap}
          className="hidden h-17 w-27 cursor-crosshair overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm focus-visible:outline-2 focus-visible:outline-indigo-600 sm:block"
        >
          <svg
            aria-hidden="true"
            className="pointer-events-none size-full"
            viewBox={`${bounds.left} ${bounds.top} ${graphWidth} ${graphHeight}`}
            preserveAspectRatio="none"
          >
            {visibleNodes.map(({ id, position }) => (
              <rect
                key={id}
                x={position.x}
                y={position.y}
                width={nodeWidth}
                height={nodeHeight(id)}
                rx="8"
                fill={(selectedIds?.has(id) ?? id === selectedId) ? '#4f46e5' : '#cbd5e1'}
              />
            ))}
            <rect
              x={-view.x / view.scale}
              y={-view.y / view.scale}
              width={size.width / view.scale}
              height={size.height / view.scale}
              fill="none"
              stroke="#4f46e5"
              strokeWidth="1"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
        </button>
        <div
          role="group"
          aria-label="Thu phóng sơ đồ"
          className="flex items-center rounded-lg border border-slate-200 bg-white p-1 shadow-sm"
        >
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.2)}
            disabled={view.scale <= minScale}
            className={viewportButton}
            title="Thu nhỏ"
            aria-label="Thu nhỏ"
          >
            <ZoomOut className="size-4" />
          </button>
          <span
            title="Ctrl + cuộn để thu phóng"
            className="min-w-9 text-center text-xs tabular-nums text-slate-600"
          >
            {Math.round(view.scale * 100)}%
          </span>
          <button
            type="button"
            onClick={() => zoomBy(1.2)}
            disabled={view.scale >= 2}
            className={viewportButton}
            title="Phóng to"
            aria-label="Phóng to"
          >
            <ZoomIn className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewport(null)}
            className={viewportButton}
            title="Xem toàn bộ sơ đồ"
            aria-label="Xem toàn bộ sơ đồ"
          >
            <Maximize2 className="size-4" />
          </button>
          <button
            type="button"
            onClick={centerSelected}
            className={viewportButton}
            title="Đến node đang chọn"
            aria-label="Đến node đang chọn"
          >
            <Focus className="size-4" />
          </button>
        </div>
      </div>
    </section>
  );
}

function Port({ connected }: { connected: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none block size-2 rounded-full border bg-white ${connected ? 'border-slate-400' : 'border-indigo-500'}`}
    />
  );
}
