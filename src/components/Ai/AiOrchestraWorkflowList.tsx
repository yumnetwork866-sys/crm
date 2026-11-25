import { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import {
  defaultOrchestraWorkflowId,
  orchestraWorkflowKinds,
} from '../../../shared/aiOrchestraSettings';
import type { OrchestraWorkflowSummary } from '../../../shared/aiOrchestraSettings';
import { api, ApiError } from '../../utils/apiClient';
import {
  orchestraWorkflowEndpoint,
  orchestraWorkflowKey,
  orchestraWorkflowPath,
  orchestraWorkflowsEndpoint,
  orchestraWorkflowsKey,
} from './orchestraWorkflows';
import { AiOrchestraWorkflowMetadataDialog } from './AiOrchestraWorkflowMetadataDialog';
import {
  OrchestraWorkflowIconBadge,
  orchestraWorkflowKindDetails,
} from './OrchestraWorkflowAppearance';

const control =
  'min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600';
const primary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white! hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50';
const cardAction =
  'grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-indigo-600';
const formatDate = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});
const collator = new Intl.Collator('vi', { sensitivity: 'base' });

function normalizeSearch(text: string) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').trim();
}

export function AiOrchestraWorkflowList({ canManage }: { canManage: boolean }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editor, setEditor] = useState<{ workflow?: OrchestraWorkflowSummary } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<OrchestraWorkflowSummary | null>(null);
  const deleteDialog = useRef<HTMLDialogElement>(null);
  const deleteTitle = useId();
  const deleteDescription = useId();
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const [creator, setCreator] = useState('');
  const [sort, setSort] = useState('updated');
  const list = useQuery({
    queryKey: orchestraWorkflowsKey,
    queryFn: async () =>
      (await api.get<{ items: OrchestraWorkflowSummary[] }>(orchestraWorkflowsEndpoint)).items,
  });
  const deletion = useMutation({
    mutationFn: (id: string) => api.delete<void>(orchestraWorkflowEndpoint(id)),
    onSuccess: async (_result, id) => {
      const detailKey = orchestraWorkflowKey(id);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: orchestraWorkflowsKey, exact: true }),
        queryClient.cancelQueries({ queryKey: detailKey, exact: true }),
      ]);
      queryClient.setQueryData<OrchestraWorkflowSummary[]>(orchestraWorkflowsKey, (items) =>
        items?.filter((item) => item.id !== id),
      );
      queryClient.removeQueries({ queryKey: detailKey, exact: true });
      void queryClient.invalidateQueries({ queryKey: orchestraWorkflowsKey, exact: true });
      deleteDialog.current?.close();
    },
  });

  useEffect(() => {
    if (deleteTarget && deleteDialog.current && !deleteDialog.current.open) {
      deleteDialog.current.showModal();
    }
  }, [deleteTarget]);

  const items = list.data ?? [];
  const creators = [...new Set(items.map((item) => item.createdBy ?? 'CRM'))].sort(
    collator.compare,
  );
  const activeCreator = creators.includes(creator) ? creator : '';
  const searchTerm = normalizeSearch(query);
  const visible = items
    .filter(
      (item) =>
        (!kind || (item.kind ?? 'workflow') === kind) &&
        (!activeCreator || (item.createdBy ?? 'CRM') === activeCreator) &&
        normalizeSearch(
          [item.name, item.description, item.kind, item.createdBy].join(' '),
        ).includes(searchTerm),
    )
    .sort((a, b) => {
      if (sort === 'name') return collator.compare(a.name, b.name);
      if (sort === 'created') return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  return (
    <section
      aria-labelledby="orchestra-workflows-title"
      className="min-h-[400px] rounded-xl bg-[#f1f3f6] px-4 py-4 sm:px-5"
    >
      <h2
        id="orchestra-workflows-title"
        className="text-lg font-semibold tracking-tight text-slate-900"
      >
        Workflow
      </h2>

      <div className="mb-4 mt-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={control}
            aria-label="Lọc theo loại ứng dụng"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option value="">Tất cả loại</option>
            {orchestraWorkflowKinds.map((value) => (
              <option key={value} value={value}>
                {orchestraWorkflowKindDetails[value].label}
              </option>
            ))}
          </select>
          <select
            className={control}
            aria-label="Lọc theo người tạo"
            value={activeCreator}
            onChange={(event) => setCreator(event.target.value)}
          >
            <option value="">Người tạo</option>
            {creators.map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <select
            className={control}
            aria-label="Sắp xếp workflow"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="updated">Mới cập nhật</option>
            <option value="created">Mới tạo</option>
            <option value="name">Tên A–Z</option>
          </select>
          <label className={`${control} flex w-full items-center gap-2 sm:w-52`}>
            <Search aria-hidden="true" className="size-3.5 shrink-0 text-slate-400" />
            <input
              className="min-w-0 flex-1 outline-none"
              type="search"
              aria-label="Tìm workflow"
              placeholder="Tìm workflow…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setEditor({})}
            className={primary}
            aria-haspopup="dialog"
          >
            <Plus className="size-4" /> Tạo workflow
          </button>
        )}
      </div>

      {list.isPending ? (
        <p
          role="status"
          className="rounded-xl bg-white px-4 py-8 text-center text-sm text-slate-600"
        >
          Đang tải workflow…
        </p>
      ) : list.isError && !list.data ? (
        <div className="rounded-xl bg-white px-4 py-8 text-center text-sm text-slate-600">
          <p role="alert">
            {list.error instanceof ApiError
              ? list.error.message
              : 'Không tải được danh sách workflow.'}
          </p>
          <button type="button" className={`${control} mt-3`} onClick={() => void list.refetch()}>
            Thử lại
          </button>
        </div>
      ) : visible.length ? (
        <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),20rem))] gap-3">
          {visible.map((workflow) => (
            <article
              key={workflow.id}
              className="relative min-w-0 rounded-xl border border-white/90 bg-white/85 shadow-xs transition hover:border-indigo-200 hover:bg-white"
            >
              <Link
                to={orchestraWorkflowPath(workflow.id)}
                className="flex min-h-[166px] flex-col rounded-xl p-4 text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600"
              >
                <div
                  className={`flex items-center gap-2.5 ${canManage ? (workflow.id === defaultOrchestraWorkflowId ? 'pr-7' : 'pr-16') : ''}`}
                >
                  <OrchestraWorkflowIconBadge
                    icon={workflow.icon}
                    kind={workflow.kind}
                    className="size-10 rounded-xl"
                    iconClassName="size-5"
                  />
                  <div className="min-w-0">
                    <h3
                      className="truncate text-sm font-semibold text-slate-900"
                      title={workflow.name}
                    >
                      {workflow.name}
                    </h3>
                    <span className="block text-[10px] font-medium uppercase text-slate-500">
                      {orchestraWorkflowKindDetails[workflow.kind]?.label ?? 'Workflow'}
                    </span>
                  </div>
                </div>
                {workflow.description && (
                  <p className="mt-3 line-clamp-2 text-xs leading-4 text-slate-600">
                    {workflow.description}
                  </p>
                )}
                <div className="mt-auto pt-3">
                  <p className="flex items-center gap-1.5 text-[11px] text-slate-500">
                    <span className="min-w-0 flex-1 truncate">
                      {workflow.createdBy ?? 'CRM'} ·{' '}
                      {formatDate.format(new Date(workflow.updatedAt))}
                    </span>
                    <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                  </p>
                </div>
              </Link>
              {canManage && (
                <div className="absolute right-3 top-3 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setEditor({ workflow })}
                    title="Sửa thông tin workflow"
                    aria-label={`Sửa thông tin ${workflow.name}`}
                    aria-haspopup="dialog"
                    className={cardAction}
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  {workflow.id !== defaultOrchestraWorkflowId && (
                    <button
                      type="button"
                      onClick={() => {
                        deletion.reset();
                        setDeleteTarget(workflow);
                      }}
                      title="Xóa workflow"
                      aria-label={`Xóa workflow ${workflow.name}`}
                      aria-haspopup="dialog"
                      className={`${cardAction} hover:bg-rose-50 hover:text-rose-700`}
                    >
                      <Trash2 className="size-3.5 stroke-current!" />
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <p className="rounded-xl bg-white px-4 py-8 text-center text-sm text-slate-600">
          Không có workflow phù hợp.
        </p>
      )}

      {canManage && editor && (
        <AiOrchestraWorkflowMetadataDialog
          workflow={editor.workflow}
          onClose={() => setEditor(null)}
          onSaved={(workflow) => {
            if (!editor.workflow) void navigate(orchestraWorkflowPath(workflow.id));
          }}
        />
      )}
      {canManage && deleteTarget && (
        <dialog
          ref={deleteDialog}
          aria-labelledby={deleteTitle}
          aria-describedby={deleteDescription}
          onClose={() => setDeleteTarget(null)}
          onCancel={(event) => {
            if (deletion.isPending) event.preventDefault();
          }}
          className="m-auto max-h-[calc(100dvh_-_1rem)] w-[min(25rem,calc(100%_-_1rem))] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-xl backdrop:bg-slate-900/40"
        >
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (!deletion.isPending) deletion.mutate(deleteTarget.id);
            }}
          >
            <h3 id={deleteTitle} className="font-semibold text-slate-900">
              Xóa workflow?
            </h3>
            <p id={deleteDescription} className="break-words text-sm text-slate-600">
              Workflow <strong>{deleteTarget.name}</strong> và sơ đồ của nó sẽ bị xóa vĩnh viễn.
            </p>
            {deletion.isError && (
              <p role="alert" className="text-xs text-rose-700">
                {deletion.error instanceof ApiError
                  ? deletion.error.message
                  : 'Không xóa được workflow.'}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                className={control}
                disabled={deletion.isPending}
                onClick={() => deleteDialog.current?.close()}
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={deletion.isPending}
                className="rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white! hover:bg-rose-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 disabled:opacity-50"
              >
                {deletion.isPending ? 'Đang xóa…' : 'Xóa workflow'}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </section>
  );
}
