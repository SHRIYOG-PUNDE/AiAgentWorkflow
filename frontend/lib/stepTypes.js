export const STEP_TYPES = [
  'llm_call',
  'http_request',
  'db_write',
  'notify',
  'conditional_branch',
  'approval_gate',
];

// Step types that Layer 1 (Hasura permissions) restricts to owner-only.
// Mirrored here just to grey out the option for non-owners in the UI —
// the actual enforcement lives in the Hasura insert permission, not here.
export const OWNER_ONLY_STEP_TYPES = new Set(['db_write', 'notify']);

export const TRIGGER_TYPES = ['manual', 'webhook', 'scheduled', 'db_event'];
export const OWNER_ONLY_TRIGGER_TYPES = new Set(['webhook']);

export function defaultConfigFor(type) {
  switch (type) {
    case 'llm_call':
      return { prompt: '' };
    case 'http_request':
      return { url: '', method: 'GET', body: null };
    case 'db_write':
      return { target: 'step_runs.output' };
    case 'notify':
      return { message: '' };
    case 'conditional_branch':
      return { field: '', operator: 'contains', value: '', on_true: 'true', on_false: 'false' };
    case 'approval_gate':
      return {};
    default:
      return {};
  }
}

export function defaultTriggerConfigFor(type) {
  switch (type) {
    case 'scheduled':
      return { cron: '*/5 * * * *' };
    default:
      return {};
  }
}
