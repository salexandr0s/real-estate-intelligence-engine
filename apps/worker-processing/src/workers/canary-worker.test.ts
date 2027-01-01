import { describe, expect, it, vi } from 'vitest';
import { EdikteMapper } from '@immoradar/normalization';
import type { CanaryJobData } from '@immoradar/scraper-core';
import { createCanaryWorker } from './canary-worker.js';

type Processor = (job: { data: CanaryJobData }) => Promise<void>;

const mocks = vi.hoisted(() => ({
  process: null as Processor | null,
  launch: vi.fn(),
  insert: vi.fn(),
  getAdapter: vi.fn(),
}));

vi.mock('bullmq', () => ({
  Worker: class {
    constructor(_name: string, process: Processor) {
      mocks.process = process;
      return { on: vi.fn() };
    }
  },
}));
vi.mock('playwright', () => ({ chromium: { launch: mocks.launch } }));
vi.mock('@immoradar/db', () => ({
  sources: { findActive: async () => [{ code: 'wohnnet' }] },
  canaryResults: { insert: mocks.insert },
}));
vi.mock('@immoradar/scraper-core', () => ({
  QUEUE_NAMES: { CANARY: 'processing-canary' },
  WORKER_CONCURRENCY: 1,
  getRedisConnection: () => ({}),
  getQueuePrefix: () => 'test',
  PerDomainRateLimiter: class {},
  getAdapter: mocks.getAdapter,
}));

it.each(['derstandard', 'remax'])(
  'skips an explicitly queued %s check after a pause without probing another site',
  async (sourceCode) => {
    createCanaryWorker();
    if (!mocks.process) throw new Error('Canary worker missing');

    await mocks.process({ data: { triggeredBy: 'manual', sourceCode } });

    expect(mocks.getAdapter).not.toHaveBeenCalled();
    expect(mocks.launch).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  },
);

describe('canary worker normalizer coverage', () => {
  it('exposes the Edikte mapper from normalization for canary use', () => {
    const mapper = new EdikteMapper();

    expect(mapper.sourceCode).toBe('edikte');
    expect(mapper.normalizationVersion).toBeGreaterThan(0);
  });
});
