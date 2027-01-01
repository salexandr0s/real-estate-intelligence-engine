// ── Types ────────────────────────────────────────────────────────────────────
export {
  DEFAULT_BROWSER_CONTEXT_CONFIG,
  DEFAULT_SCRAPER_SOURCE_CONFIG,
  VIEWPORT_POOL,
  USER_AGENT_POOL,
  pickRandomViewport,
  pickRandomUserAgent,
  type BrowserContextConfig,
  type CaptureResult,
  type ScraperSourceConfig,
} from './types/index.js';

// ── Rate Limiting ────────────────────────────────────────────────────────────
export { PerDomainRateLimiter } from './rate-limit/rate-limiter.js';

// ── Retries ──────────────────────────────────────────────────────────────────
export { ClassifiedError, withRetry } from './retries/retry.js';
export { classifyScraperError } from './retries/classify.js';

// ── Capture ──────────────────────────────────────────────────────────────────
export {
  ArtifactWriter,
  pruneFailureArtifacts,
  type ArtifactWriterPort,
  type PruneResult,
  type ScreenshotPage,
} from './capture/artifact-writer.js';
export { computeContentHash } from './capture/content-hash.js';
export { headlineText } from './capture/headline-text.js';
export { headlineNotices, type HeadlineNotice } from './capture/headline-notice.js';
export { isChallengePage } from './capture/challenge-page.js';
export { assertCanaryDetail } from './capture/canary.js';
export { isEmptyDocument } from './capture/empty-document.js';

// ── Health ───────────────────────────────────────────────────────────────────
export { SourceCircuitBreaker, type CircuitState } from './health/circuit-breaker.js';

// ── Adapters ─────────────────────────────────────────────────────────────────
export { ScrapeRunContext } from './adapters/run-context.js';
export {
  getAdapter,
  registerAdapter,
  registerAdapters,
  getRegisteredSourceCodes,
} from './adapters/registry.js';

// ── Browser Utilities ────────────────────────────────────────────────────────
export {
  interactionDelay,
  jitteredDelay,
  pageNavigationDelay,
  randomInt,
} from './browser/delay.js';
export { dismissCookieConsent, type CookieConsentConfig } from './browser/cookie-consent.js';
export {
  HttpStatusError,
  navigateForCapture,
  type CaptureNavigation,
  type CapturePage,
  type CaptureResponse,
  type NavigateForCaptureOptions,
} from './browser/navigate.js';
export {
  setupRequestInterception,
  type InterceptableContext,
} from './browser/request-interceptor.js';

// ── Queues ──────────────────────────────────────────────────────────────────
export {
  QUEUE_NAMES,
  type DiscoveryJobData,
  type DetailJobData,
  type ProcessingJobData,
  type BaselineJobData,
  type GeocodingJobData,
  type RescoreJobData,
  type ClusterJobData,
  type GeocodeEnqueueJobData,
  type StaleCheckJobData,
  type CanaryJobData,
  type AlertDeliveryJobData,
  type DocumentProcessingJobData,
  type MailboxSyncJobData,
  type OutreachSendJobData,
  DEFAULT_JOB_RETRY_OPTS,
} from './queues/queue-names.js';
export { getRedisConnection, closeRedisConnection, getQueuePrefix } from './queues/connection.js';
export { createQueue, WORKER_CONCURRENCY, type QueueName } from './queues/queue-factory.js';
export {
  discoveryCron,
  discoveryIntervalHours,
  discoverySchedulerId,
  hourlyCron,
  maxPagesForSource,
  removeSchedulersExcept,
  shouldRegisterAutomatedSchedules,
  stableMinuteOffset,
  syncDiscoverySchedule,
  type DiscoveryScheduleConfig,
  type ScheduleModeConfig,
} from './queues/schedule.js';
