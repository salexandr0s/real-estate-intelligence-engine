import type { RequestPlan } from '@immoradar/contracts';

interface NavigationFailure {
  plan: RequestPlan;
  phase: 'list' | 'detail';
  index: number;
  attempt: number;
  status: number | null;
  error: unknown;
}

/** A response of any kind rules out a second attempt, including a block or redirect. */
export function canRetrySearch(failure: NavigationFailure): boolean {
  const { plan, phase, index, attempt, status, error } = failure;
  return (
    phase === 'list' &&
    index === 1 &&
    attempt === 1 &&
    (plan.method ?? 'GET') === 'GET' &&
    status === null &&
    error instanceof Error &&
    error.name === 'TimeoutError'
  );
}
