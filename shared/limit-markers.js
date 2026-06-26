import { WARNING_SNOOZE_MS } from './constants.js';

export function getWarningMarkerId(limitId, periodId) {
  return `warning|${limitId}|${periodId}`;
}

export function getWarningSnoozeUntil(resetAt, now = Date.now()) {
  const snoozeUntil = now + WARNING_SNOOZE_MS;
  const resetTime = Number(resetAt);
  return Number.isFinite(resetTime) ? Math.min(snoozeUntil, resetTime) : snoozeUntil;
}

export function isActiveWarningMarker(marker, periodId, now = Date.now()) {
  return Boolean(
    marker
    && marker.periodId === periodId
    && Number(marker.until) > now
  );
}
