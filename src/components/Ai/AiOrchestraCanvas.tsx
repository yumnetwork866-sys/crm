import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type {
  PointerEvent as ReactPointerEvent,
  MouseEvent as ReactMouseEvent,
  ReactNode,
} from 'react';
import { Check, Focus, Hand, Maximize2, MousePointer2, ZoomIn, ZoomOut } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { CanvasNodePosition } from '../../../shared/aiOrchestraSettings';
import { zoomOrchestraViewport } from './orchestraViewport';
import type { OrchestraViewport } from './orchestraViewport';

export interface OrchestraNode {
  id: string;
  title: string;
  detail: string;
  icon: LucideIcon;
  iconClass: string;
  position: CanvasNodePosition;
  disabled?: boolean;
  trigger?: string;
}

const nodeWidth = 224;
export const orchestraNodeHeight = 86;
const branchRowHeight = 28;
const branchListTop = 49;
const margin = 28;
const leftControls = 50;
const bottomControls = 62;

export function orchestraRouterHeight(branchCount: number) {
  return Math.max(orchestraNodeHeight, branchListTop + branchCount * branchRowHeight + 8);
}

interface Gesture {
  pointerId: number;
  start: CanvasNodePosition;
  origin: CanvasNodePosition;
  view: OrchestraViewport;
  nodeId?: string;
}

const viewportButton =
  'flex size-8 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600 disabled:opacity-35 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700';

export function AiOrchestraCanvas({
  nodes,
  selectedId,
  focusRequest,
  runPath,
  onSelect,
  onMove,
  addControl,
}: {
  nodes: OrchestraNode[];
  selectedId: string;
  focusRequest: { id: string } | null;
  runPath: string[];
  onSelect: (id: string) => void;
  onMove?: (id: string, position: CanvasNodePosition) => void;
  addControl?: ReactNode;
}) {
  const container = useRef<HTMLElement>(null);
  const lastFocus = useRef<typeof focusRequest>(null);
  const gesture = useRef<Gesture | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [viewport, setViewport] = useState<OrchestraViewport | null>(null);
  const [handMode, setHandMode] = useState(false);
  const [drag, setDrag] = useState<{ id: string; position: CanvasNodePosition } | null>(null);
  const [panning, setPanning] = useState(false);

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

  const visibleNodes = useMemo(
    () => nodes.map((node) => (node.id === drag?.id ? { ...node, position: drag.position } : node)),
    [drag, nodes],
  );
  const [entry, router, ...branches] = visibleNodes;
  const routerHeight = orchestraRouterHeight(branches.length);
  const nodeHeight = (id: string) => (id === router.id ? routerHeight : orchestraNodeHeight);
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

    const zoomOnWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('[popover]')) return;
      // Trackpads and mouse wheels may report pixels, lines, or pages.
      const mode = event.deltaMode;
      if (event.deltaY === 0) return;
      event.preventDefault();
      if (gesture.current) return;

      const units = mode === 1 ? 16 : mode === 2 ? element.clientHeight : 1;
      const delta = Math.max(-160, Math.min(160, event.deltaY * units));
      const factor = Math.exp(-delta * 0.0025);
      const rect = element.getBoundingClientRect();
      const anchor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      setViewport((current) => {
        const base = current ?? initialView;
        const zoomed = zoomOrchestraViewport(base, anchor, factor, minScale);
        return zoomed === base ? current : zoomed;
      });
    };

    element.addEventListener('wheel', zoomOnWheel, { passive: false });
    return () => element.removeEventListener('wheel', zoomOnWheel);
  }, [fitScale, fitX, fitY, minScale]);

  const view = viewport ?? fitView;
  useLayoutEffect(() => {
    if (!focusRequest || lastFocus.current === focusRequest || !size.width || !size.height) return;
    const node = nodes.find(({ id }) => id === focusRequest.id);
    if (!node) return;
    lastFocus.current = focusRequest;
    const height = node.id === router.id ? routerHeight : orchestraNodeHeight;
    const scale = Math.max(
      view.scale,
      Math.min(0.95, fitWidth / (nodeWidth + 24), fitHeight / (height + 24)),
    );
    setViewport({
      scale,
      x: leftControls + fitWidth / 2 - (node.position.x + nodeWidth / 2) * scale,
      y: fitHeight / 2 - (node.position.y + height / 2) * scale,
    });
  }, [
    focusRequest,
    nodes,
    size.width,
    size.height,
    router.id,
    routerHeight,
    fitWidth,
    fitHeight,
    view.scale,
  ]);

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

  function startGesture(event: ReactPointerEvent, node?: OrchestraNode) {
    if (gesture.current || (event.button !== 0 && event.button !== 1)) return;
    if (event.button === 0 && node && !handMode) {
      event.stopPropagation();
      onSelect(node.id);
      if (!onMove) return;
      (event.currentTarget as HTMLElement).focus({ preventScroll: true });
    }
    const moveNode = event.button === 0 && node && !handMode;
    gesture.current = {
      pointerId: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: moveNode ? node.position : view,
      view,
      nodeId: moveNode ? node.id : undefined,
    };
    container.current?.setPointerCapture(event.pointerId);
    event.preventDefault();
    if (!moveNode) setPanning(true);
  }

  function moveGesture(event: ReactPointerEvent) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const dx = event.clientX - active.start.x;
    const dy = event.clientY - active.start.y;

    if (active.nodeId) {
      if (!drag && Math.hypot(dx, dy) < 4) return;
      setDrag({
        id: active.nodeId,
        position: {
          x: active.origin.x + dx / active.view.scale,
          y: active.origin.y + dy / active.view.scale,
        },
      });
    } else {
      setViewport({ ...active.view, x: active.origin.x + dx, y: active.origin.y + dy });
    }
  }

  function endGesture(event: ReactPointerEvent) {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (event.type === 'pointerup' && active.nodeId) {
      const dx = event.clientX - active.start.x;
      const dy = event.clientY - active.start.y;
      if (Math.hypot(dx, dy) >= 4) {
        setViewport(active.view);
        onMove?.(active.nodeId, {
          x: Math.round(active.origin.x + dx / active.view.scale),
          y: Math.round(active.origin.y + dy / active.view.scale),
        });
      }
    }
    setDrag(null);
    setPanning(false);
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

  function drawEdge(from: OrchestraNode, to: OrchestraNode, portY = nodeHeight(from.id) / 2) {
    const startX = from.position.x + nodeWidth;
    const endX = to.position.x;
    const startY = from.position.y + portY;
    const endY = to.position.y + nodeHeight(to.id) / 2;
    const bend = Math.max(35, Math.abs(endX - startX) * 0.5);
    const active = runPath.includes(from.id) && runPath.includes(to.id);
    const selected = to.id === selectedId && !to.disabled;
    return (
      <path
        key={to.id}
        d={`M ${startX} ${startY} C ${startX + bend} ${startY}, ${endX - bend} ${endY}, ${endX} ${endY}`}
        fill="none"
        stroke={active ? '#059669' : selected ? '#6366f1' : '#a8afbe'}
        strokeWidth={active ? 2.8 : selected ? 2.1 : 1.5}
        strokeDasharray={to.disabled ? '5 5' : undefined}
      />
    );
  }

  return (
    <section
      ref={container}
      aria-label="Sơ đồ điều phối"
      onPointerDown={(event) => startGesture(event)}
      onPointerMove={moveGesture}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      onLostPointerCapture={endGesture}
      className={`relative min-h-[340px] min-w-0 flex-1 touch-none overflow-clip bg-[#f6f7fb] select-none lg:min-h-0 ${panning ? 'cursor-grabbing' : 'cursor-grab'}`}
      style={{
        backgroundImage: 'radial-gradient(circle, #c5cad7 1px, transparent 1.15px)',
        backgroundSize: `${Math.max(9, 16 * view.scale)}px ${Math.max(9, 16 * view.scale)}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
    >
      <div
        className="absolute inset-0 origin-top-left"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          {drawEdge(entry, router)}
          {branches.map((node, index) => drawEdge(router, node, branchPort(index)))}
        </svg>
        {visibleNodes.map((node) => {
          const Icon = node.icon;
          const selected = node.id === selectedId;
          const active = runPath.includes(node.id);
          return (
            <button
              key={node.id}
              type="button"
              title={node.title}
              aria-label={node.title}
              aria-pressed={selected}
              onPointerDown={(event) => startGesture(event, node)}
              onClick={() => onSelect(node.id)}
              onFocus={(event) => {
                if (!event.currentTarget.matches(':focus-visible')) return;
                centerAt(
                  {
                    x: node.position.x + nodeWidth / 2,
                    y: node.position.y + nodeHeight(node.id) / 2,
                  },
                  Math.max(view.scale, 0.7),
                );
              }}
              className={`absolute flex flex-col justify-center gap-1.5 rounded-xl border bg-white px-2.5 text-left shadow-sm outline-offset-2 focus-visible:outline-2 focus-visible:outline-indigo-600 ${handMode ? 'cursor-grab' : 'cursor-pointer'} ${selected ? 'z-10 ring-2 ring-indigo-200' : ''} ${active ? 'border-emerald-600' : selected ? 'border-indigo-600' : 'border-slate-200 hover:border-indigo-400'}`}
              style={{
                left: node.position.x,
                top: node.position.y,
                width: nodeWidth,
                height: nodeHeight(node.id),
              }}
            >
              <span
                className={`flex w-full items-center gap-2 ${node.id === router.id && branches.length ? 'absolute inset-x-0 top-2.5 px-2.5' : ''}`}
              >
                <span
                  className={`grid size-7 shrink-0 place-items-center rounded-md ${node.iconClass}`}
                >
                  <Icon className="size-4" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
                  {node.title}
                </span>
                {active && (
                  <Check className="size-4 shrink-0 text-emerald-700" aria-label="Đã đi qua" />
                )}
              </span>
              {node.id === router.id && branches.length ? (
                <span className="absolute inset-x-2.5 grid" style={{ top: branchListTop }}>
                  {branches.map((branch) => {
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
              ) : (
                <span className="w-full truncate rounded-md bg-slate-50 px-2 py-1.5 text-[11px] text-slate-600">
                  {node.disabled ? 'Đã tắt · ' : node.trigger ? `${node.trigger} · ` : ''}
                  {node.detail}
                </span>
              )}
              {node.id !== entry.id && <Port side="left" y={nodeHeight(node.id) / 2} />}
              {node.id === entry.id && <Port side="right" y={nodeHeight(node.id) / 2} />}
              {node.id === router.id &&
                branches.map((branch, index) => (
                  <Port key={branch.id} side="right" y={branchPort(index)} />
                ))}
            </button>
          );
        })}
      </div>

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
            title="Chọn node"
            aria-label="Chọn node"
          >
            <MousePointer2 className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setHandMode(true)}
            aria-pressed={handMode}
            className={viewportButton}
            title="Di chuyển sơ đồ"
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
                fill={id === selectedId ? '#4f46e5' : '#cbd5e1'}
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
          <span className="min-w-9 text-center text-xs tabular-nums text-slate-600">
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

function Port({ side, y }: { side: 'left' | 'right'; y: number }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute block size-2 -translate-y-1/2 rounded-full border border-slate-300 bg-white ${side === 'left' ? '-left-1' : '-right-1'}`}
      style={{ top: y }}
    />
  );
}
