import { Navigate, useParams } from 'react-router-dom';
import type { OrchestraSettings } from '../../../shared/aiOrchestraSettings';
import { AiOrchestraPanel } from './AiOrchestraPanel';
import { orchestraListPath } from './orchestraWorkflows';

export function AiOrchestraWorkflowPage({
  canManage,
  drafts,
  onDraftChange,
}: {
  canManage: boolean;
  drafts: Record<string, OrchestraSettings>;
  onDraftChange: (id: string, draft: OrchestraSettings | null) => void;
}) {
  const { workflowId } = useParams();
  if (!workflowId) return <Navigate to={orchestraListPath} replace />;

  return (
    <AiOrchestraPanel
      key={workflowId}
      workflowId={workflowId}
      canManage={canManage}
      draft={canManage ? (drafts[workflowId] ?? null) : null}
      setDraft={(draft) => onDraftChange(workflowId, draft)}
    />
  );
}
