/**
 * Process-local operational metrics.
 * These are real counters for this backend instance, not synthetic values.
 * A production deployment would export them to Prometheus instead.
 */
const MAX_SAMPLES = 2000;

const state = {
  startedAt: Date.now(),
  requestsTotal: 0,
  statusCounts: {},
  durationSamples: [],
  cacheHits: 0,
  cacheMisses: 0,
  bookingConflicts: 0,
  matchingAttempts: 0,
  matchingAssignments: 0,
  matchingDurations: [],
  socketConnectionsActive: 0,
  socketEventsEmitted: 0,
  rateLimitRejections: 0,
  httpErrors: 0,
};

const pushSample = (arr, value) => {
  arr.push(value);
  if (arr.length > MAX_SAMPLES) arr.shift();
};

export function recordRequest({ method, route, status, durationMs }) {
  state.requestsTotal += 1;
  state.statusCounts[status] = (state.statusCounts[status] || 0) + 1;
  pushSample(state.durationSamples, durationMs);
  if (status >= 500) state.httpErrors += 1;
}

export function recordCacheHit() {
  state.cacheHits += 1;
}

export function recordCacheMiss() {
  state.cacheMisses += 1;
}

export function recordBookingConflict() {
  state.bookingConflicts += 1;
}

export function recordMatchingAttempt(durationMs) {
  state.matchingAttempts += 1;
  if (Number.isFinite(durationMs)) pushSample(state.matchingDurations, durationMs);
}

export function recordMatchingAssignment() {
  state.matchingAssignments += 1;
}

export function recordSocketEvent() {
  state.socketEventsEmitted += 1;
}

export function setSocketConnections(count) {
  state.socketConnectionsActive = count;
}

export function recordRateLimitRejection() {
  state.rateLimitRejections += 1;
}

export function percentile(samples, p) {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[index] * 100) / 100;
}

export function metricsSnapshot() {
  const durations = state.durationSamples;
  const total = state.requestsTotal;
  const failed = Object.entries(state.statusCounts)
    .filter(([code]) => Number(code) >= 400)
    .reduce((sum, [, count]) => sum + count, 0);
  const average = durations.length
    ? Math.round((durations.reduce((a, b) => a + b, 0) / durations.length) * 100) / 100
    : null;

  return {
    uptimeSeconds: Math.round((Date.now() - state.startedAt) / 1000),
    requests: {
      total,
      statusCounts: { ...state.statusCounts },
      failed,
      errorRatePercent: total ? Math.round((failed / total) * 10000) / 100 : 0,
    },
    latency: {
      averageMs: average,
      p95Ms: percentile(durations, 95),
      samples: durations.length,
    },
    cache: {
      hits: state.cacheHits,
      misses: state.cacheMisses,
      hitRatioPercent: state.cacheHits + state.cacheMisses
        ? Math.round((state.cacheHits / (state.cacheHits + state.cacheMisses)) * 10000) / 100
        : 0,
    },
    matching: {
      attempts: state.matchingAttempts,
      assignments: state.matchingAssignments,
      averageDurationMs: state.matchingDurations.length
        ? Math.round((state.matchingDurations.reduce((a, b) => a + b, 0) / state.matchingDurations.length) * 100) / 100
        : null,
    },
    bookingConflicts: state.bookingConflicts,
    sockets: {
      activeConnections: state.socketConnectionsActive,
      eventsEmitted: state.socketEventsEmitted,
    },
    rateLimitRejections: state.rateLimitRejections,
  };
}
