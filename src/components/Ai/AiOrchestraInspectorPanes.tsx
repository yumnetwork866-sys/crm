import { ChevronRight } from 'lucide-react';
import { variableGroups, type OrchestraRun } from './orchestraPanelShared';

export function NodeInputPane({ run }: { run: OrchestraRun | null }) {
  return (
    <div className="space-y-4 text-xs">
      {run?.input && (
        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
          <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
            Dữ liệu đầu vào
          </span>
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-100">
            {JSON.stringify(run.input, null, 2)}
          </pre>
        </div>
      )}

      {variableGroups.map((group) => (
        <details key={group.title} open className="group space-y-1.5">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11px] font-semibold tracking-wide text-slate-500 uppercase select-none">
            <ChevronRight className="size-3.5 text-slate-400 transition group-open:rotate-90" />
            {group.title}
          </summary>
          <div className="space-y-1.5 pl-1">
            {group.items.map((variable) => (
              <div
                key={variable.name}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.setData('application/x-orchestra-var', variable.name);
                  event.dataTransfer.setData('text/plain', variable.name);
                  event.dataTransfer.effectAllowed = 'copy';
                }}
                title={variable.desc}
                className="flex cursor-grab items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 text-xs transition hover:border-indigo-300 hover:bg-indigo-50/40 active:cursor-grabbing"
              >
                <code className="truncate font-semibold text-slate-800">{variable.name}</code>
                <span className="shrink-0 rounded bg-slate-50 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 ring-1 ring-slate-200">
                  {variable.type}
                </span>
              </div>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

export function NodeLastRunView({
  run,
  isClassifier,
}: {
  run: OrchestraRun | null;
  isClassifier: boolean;
}) {
  if (!run) return null;

  return (
    <div className="space-y-3 text-xs">
      <div className="space-y-1.5 rounded-xl border border-slate-200 bg-white p-3">
        <span className="text-[11px] font-semibold tracking-wide text-slate-500 uppercase">
          Dữ liệu đầu ra
        </span>
        <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-100">
          {JSON.stringify(
            isClassifier
              ? { class_name: run.matched?.name ?? null }
              : {
                  matched: run.matched?.name ?? null,
                  actionType: run.matched?.actionType ?? null,
                  steps: run.steps.map((step) => step.name),
                },
            null,
            2,
          )}
        </pre>
      </div>
    </div>
  );
}
