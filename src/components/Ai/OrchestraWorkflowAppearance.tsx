import { Bot, Globe, MessageSquare, Sparkles, Workflow } from 'lucide-react';
import { defaultIconForWorkflowKind } from '../../../shared/aiOrchestraSettings';
import type {
  OrchestraWorkflowIcon,
  OrchestraWorkflowKind,
} from '../../../shared/aiOrchestraSettings';

export const orchestraWorkflowKindDetails = {
  workflow: {
    label: 'Workflow',
    description: 'Tổ chức các bước trong một quy trình tự động hóa.',
  },
  chatflow: {
    label: 'Chatflow',
    description: 'Tổ chức luồng xử lý cho hội thoại nhiều lượt.',
  },
} satisfies Record<OrchestraWorkflowKind, object>;

export const orchestraWorkflowIconDetails = {
  bot: { label: 'Robot', icon: Bot, style: 'border-orange-200 bg-orange-100 text-orange-700' },
  workflow: {
    label: 'Sơ đồ',
    icon: Workflow,
    style: 'border-indigo-600 bg-indigo-600 text-white',
  },
  message: {
    label: 'Hội thoại',
    icon: MessageSquare,
    style: 'border-sky-500 bg-sky-500 text-white',
  },
  globe: { label: 'Địa cầu', icon: Globe, style: 'border-blue-200 bg-blue-100 text-blue-700' },
  sparkles: {
    label: 'Ngôi sao',
    icon: Sparkles,
    style: 'border-violet-200 bg-violet-100 text-violet-700',
  },
} satisfies Record<OrchestraWorkflowIcon, object>;

export function OrchestraWorkflowIconBadge({
  icon,
  kind = 'workflow',
  className,
  iconClassName,
}: {
  icon?: OrchestraWorkflowIcon;
  kind?: OrchestraWorkflowKind;
  className: string;
  iconClassName: string;
}) {
  const resolvedIcon =
    icon && orchestraWorkflowIconDetails[icon] ? icon : defaultIconForWorkflowKind(kind);
  const { icon: Icon, style } = orchestraWorkflowIconDetails[resolvedIcon];
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center border ${style} ${className}`}
    >
      <Icon
        data-colored="true"
        className={resolvedIcon === 'message' ? `${iconClassName} stroke-white!` : iconClassName}
      />
    </span>
  );
}
