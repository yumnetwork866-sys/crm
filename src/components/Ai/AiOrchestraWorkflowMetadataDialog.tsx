import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import {
  defaultIconForWorkflowKind,
  orchestraWorkflowIcons,
  orchestraWorkflowKinds,
} from '../../../shared/aiOrchestraSettings';
import type {
  OrchestraWorkflowDetails,
  OrchestraWorkflowKind,
  OrchestraWorkflowMetadata,
  OrchestraWorkflowSummary,
} from '../../../shared/aiOrchestraSettings';
import { api, ApiError } from '../../utils/apiClient';
import {
  orchestraWorkflowEndpoint,
  orchestraWorkflowKey,
  orchestraWorkflowsEndpoint,
  orchestraWorkflowsKey,
} from './orchestraWorkflows';
import {
  OrchestraWorkflowIconBadge,
  orchestraWorkflowIconDetails,
  orchestraWorkflowKindDetails,
} from './OrchestraWorkflowAppearance';

const control =
  'min-h-9 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-600';
const primary =
  'inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 text-xs font-semibold text-white! hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50';
const formInput =
  'w-full rounded-lg border border-transparent! bg-slate-200/65! px-3 py-2 text-sm text-slate-900 outline-none placeholder:text-slate-500! placeholder:[-webkit-text-fill-color:var(--color-slate-500)]! focus:border-indigo-500! focus:bg-white! focus:ring-1 focus:ring-indigo-500';

export function AiOrchestraWorkflowMetadataDialog({
  workflow,
  onClose,
  onSaved,
}: {
  workflow?: OrchestraWorkflowSummary;
  onClose: () => void;
  onSaved: (workflow: OrchestraWorkflowSummary) => void;
}) {
  const queryClient = useQueryClient();
  const dialog = useRef<HTMLDialogElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const iconPickerId = useId();
  const iconTrigger = useRef<HTMLButtonElement>(null);
  const [kind, setKind] = useState<OrchestraWorkflowKind>(workflow?.kind ?? 'chatflow');
  const [selectedIcon, setSelectedIcon] = useState(workflow?.icon);
  const icon = selectedIcon ?? defaultIconForWorkflowKind(kind);
  const [showIcons, setShowIcons] = useState(false);
  const [editor, setEditor] = useState({
    name: workflow?.name ?? '',
    description: workflow?.description ?? '',
  });
  const [formError, setFormError] = useState('');
  const save = useMutation({
    mutationFn: (metadata: OrchestraWorkflowMetadata) =>
      workflow
        ? api.patch<{ workflow: OrchestraWorkflowSummary }>(
            orchestraWorkflowEndpoint(workflow.id),
            metadata,
          )
        : api.post<{ workflow: OrchestraWorkflowSummary }>(orchestraWorkflowsEndpoint, {
            ...metadata,
            kind,
          }),
    onSuccess: async ({ workflow: saved }) => {
      const detailKey = orchestraWorkflowKey(saved.id);
      await Promise.all([
        queryClient.cancelQueries({ queryKey: orchestraWorkflowsKey, exact: true }),
        queryClient.cancelQueries({ queryKey: detailKey, exact: true }),
      ]);
      queryClient.setQueryData<OrchestraWorkflowSummary[]>(orchestraWorkflowsKey, (items) =>
        items ? [...items.filter((item) => item.id !== saved.id), saved] : undefined,
      );
      queryClient.setQueryData<OrchestraWorkflowDetails>(detailKey, (details) =>
        details ? { ...details, workflow: saved } : undefined,
      );
      void queryClient.invalidateQueries({ queryKey: orchestraWorkflowsKey, exact: true });
      dialog.current?.close();
      onSaved(saved);
    },
    onError: (error) =>
      setFormError(error instanceof ApiError ? error.message : 'Không lưu được workflow.'),
  });

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal();
    nameInput.current?.focus();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const name = editor.name.trim();
    if (!name) {
      setFormError('Nhập tên workflow.');
      return;
    }
    setFormError('');
    save.mutate({ name, description: editor.description.trim(), icon });
  }

  function closeIcons() {
    setShowIcons(false);
    iconTrigger.current?.focus();
  }

  const iconPreview = (
    <OrchestraWorkflowIconBadge
      icon={icon}
      className="size-14 rounded-2xl"
      iconClassName="size-7"
    />
  );

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (save.isPending) event.preventDefault();
      }}
      className={`m-auto max-h-[calc(100dvh_-_1rem)] overflow-y-auto rounded-2xl border border-slate-200 bg-slate-50 p-0 shadow-xl backdrop:bg-slate-900/40 ${workflow ? 'w-[min(34rem,calc(100%_-_1rem))]' : 'w-[min(44rem,calc(100%_-_1rem))]'}`}
    >
      <form
        onSubmit={submit}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && showIcons) {
            event.preventDefault();
            closeIcons();
          }
          if (
            event.key === 'Enter' &&
            (event.ctrlKey || event.metaKey) &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault();
            if (editor.name.trim() && !save.isPending) event.currentTarget.requestSubmit();
          }
        }}
        className="px-4 pt-3 pb-4 sm:px-5 sm:pb-5"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 id={titleId} className="text-base font-semibold text-slate-900">
            {workflow ? 'Sửa thông tin workflow' : 'Tạo workflow'}
          </h3>
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            disabled={save.isPending}
            aria-label="Đóng"
            className="grid size-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-600"
          >
            <X className="size-4" />
          </button>
        </div>

        {!workflow && (
          <fieldset disabled={save.isPending} className="mb-5 border-b border-slate-200 pb-5">
            <legend className="mb-2 text-sm font-semibold text-slate-800">
              Chọn loại ứng dụng
            </legend>
            <div className="grid grid-cols-2 gap-2 sm:max-w-md">
              {orchestraWorkflowKinds.map((value) => {
                const mode = orchestraWorkflowKindDetails[value];
                return (
                  <label key={value} className="relative cursor-pointer">
                    <input
                      type="radio"
                      name="kind"
                      value={value}
                      checked={kind === value}
                      onChange={() => setKind(value)}
                      className="peer sr-only"
                    />
                    <span className="flex h-full min-h-[108px] flex-col items-start rounded-xl border border-slate-200 bg-white p-3 shadow-xs hover:border-indigo-300 peer-checked:border-indigo-600 peer-checked:ring-1 peer-checked:ring-indigo-600 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-indigo-600">
                      <OrchestraWorkflowIconBadge
                        kind={value}
                        className="mb-2 size-6 rounded-md"
                        iconClassName="size-3.5"
                      />
                      <span className="text-sm font-semibold text-slate-800">{mode.label}</span>
                      <span className="mt-0.5 text-xs leading-4 text-slate-500">
                        {mode.description}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        <fieldset disabled={save.isPending} className="space-y-4">
          <div className="relative flex items-end gap-3">
            <label className="grid min-w-0 flex-1 gap-1.5 text-sm font-semibold text-slate-800">
              {workflow ? 'Tên và biểu tượng' : 'Tên workflow'}
              <input
                ref={nameInput}
                aria-label="Tên workflow"
                className={`${formInput} font-normal`}
                placeholder="Nhập tên workflow"
                required
                maxLength={80}
                value={editor.name}
                onChange={(event) => setEditor({ ...editor, name: event.target.value })}
              />
            </label>
            {workflow ? (
              <>
                <button
                  ref={iconTrigger}
                  type="button"
                  aria-label={`Chọn biểu tượng (${orchestraWorkflowIconDetails[icon].label})`}
                  aria-controls={iconPickerId}
                  aria-expanded={showIcons}
                  onClick={() => setShowIcons((open) => !open)}
                  className="shrink-0 rounded-2xl outline-offset-2 focus-visible:outline-2 focus-visible:outline-indigo-600"
                >
                  {iconPreview}
                </button>
                <div
                  id={iconPickerId}
                  hidden={!showIcons}
                  role="group"
                  aria-label="Biểu tượng workflow"
                  className="absolute top-full right-0 z-10 mt-1.5 rounded-xl border border-slate-200 bg-white p-2 shadow-lg"
                >
                  <div className="flex flex-wrap justify-end gap-1">
                    {orchestraWorkflowIcons.map((value) => (
                      <button
                        type="button"
                        key={value}
                        aria-pressed={icon === value}
                        aria-label={orchestraWorkflowIconDetails[value].label}
                        title={orchestraWorkflowIconDetails[value].label}
                        onClick={() => {
                          setSelectedIcon(value);
                          closeIcons();
                        }}
                        className="rounded-lg p-0.5 focus-visible:outline-2 focus-visible:outline-indigo-600 aria-pressed:ring-2 aria-pressed:ring-indigo-600"
                      >
                        <OrchestraWorkflowIconBadge
                          icon={value}
                          className="size-8 rounded-md"
                          iconClassName="size-4"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              iconPreview
            )}
          </div>

          <label className="grid gap-1.5 text-sm font-semibold text-slate-800">
            <span>
              Mô tả <span className="font-normal text-slate-500">(Tùy chọn)</span>
            </span>
            <textarea
              className={`${formInput} min-h-20 resize-y font-normal`}
              rows={3}
              maxLength={280}
              placeholder="Nhập mô tả workflow"
              value={editor.description}
              onChange={(event) => setEditor({ ...editor, description: event.target.value })}
            />
          </label>
        </fieldset>

        {formError && (
          <p role="alert" className="mt-3 text-xs text-rose-700">
            {formError}
          </p>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className={control}
            disabled={save.isPending}
            onClick={() => dialog.current?.close()}
          >
            Hủy
          </button>
          <button
            type="submit"
            className={primary}
            disabled={save.isPending || !editor.name.trim()}
          >
            {save.isPending ? 'Đang lưu…' : workflow ? 'Lưu thay đổi' : 'Tạo workflow'}
            {!workflow && !save.isPending && (
              <kbd className="hidden rounded bg-white/15 px-1 py-0.5 text-[10px] sm:inline">
                Ctrl ↵
              </kbd>
            )}
          </button>
        </div>
      </form>
    </dialog>
  );
}
