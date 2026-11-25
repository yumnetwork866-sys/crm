export const orchestraWorkflowsKey = ['ai', 'orchestra', 'workflows'] as const;
export const orchestraListPath = '/ai?tab=orchestra';
export const orchestraWorkflowsEndpoint = '/ai/orchestra/workflows';

export const orchestraWorkflowPath = (id: string) => `/ai/orchestra/${encodeURIComponent(id)}`;
export const orchestraWorkflowEndpoint = (id: string) =>
  `${orchestraWorkflowsEndpoint}/${encodeURIComponent(id)}`;
export const orchestraWorkflowKey = (id: string) => [...orchestraWorkflowsKey, id] as const;
