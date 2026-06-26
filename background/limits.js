import { LIMIT_ACTIONS, TEMP_BYPASS_MS } from '../shared/constants.js';
import { getWarningMarkerId, isActiveWarningMarker } from '../shared/limit-markers.js';
import {
  clearExpiredBypasses,
  getBypass,
  getDomainUsage,
  getLimits,
  getNotificationMarker,
  saveNotificationMarker,
  setBypass
} from '../shared/storage.js';
import { formatDateTime, formatDuration, getLimitPeriodBucket, getNextResetTime, periodLabel } from '../shared/time.js';
import { initI18n, t } from '../shared/i18n.js';
import { getStrictModeEnabled } from '../shared/settings.js';
import { isTrackableUrl, normalizeDomain } from '../shared/url.js';

export async function getExceededLimitsForDomain(domain, now = new Date()) {
  const normalizedDomain = normalizeDomain(domain);
  const limits = (await getLimits()).filter((limit) => (
    limit.enabled !== false && normalizeDomain(limit.domain) === normalizedDomain
  ));

  const exceeded = [];
  for (const limit of limits) {
    const usageMs = await getDomainUsage(normalizedDomain, limit.period, now);
    if (usageMs >= limit.limitMs) {
      exceeded.push({
        limit,
        usageMs,
        periodId: getLimitPeriodBucket(limit.period, now),
        resetAt: getNextResetTime(limit.period, now)
      });
    }
  }

  return exceeded.sort((a, b) => (b.usageMs / b.limit.limitMs) - (a.usageMs / a.limit.limitMs));
}

export async function notifyExceededLimitsForDomain(domain) {
  const exceededLimits = await getExceededLimitsForDomain(domain);

  for (const exceeded of exceededLimits) {
    await notifyLimitExceeded(exceeded);
  }

  return exceededLimits;
}

export async function enforceLimitForTab(tabId, rawUrl) {
  if (!Number.isInteger(tabId) || !isTrackableUrl(rawUrl)) {
    return false;
  }

  await clearExpiredBypasses();

  const domain = normalizeDomain(rawUrl);
  const exceededLimits = await notifyExceededLimitsForDomain(domain);
  const blockingLimit = exceededLimits.find((item) => item.limit.action === LIMIT_ACTIONS.block);

  if (blockingLimit) {
    const strictModeEnabled = await getStrictModeEnabled();
    const bypass = strictModeEnabled ? null : await getBypass(domain);
    if (bypass?.until > Date.now()) {
      return false;
    }

    const blockedUrl = chrome.runtime.getURL(
      `blocked/blocked.html?domain=${encodeURIComponent(domain)}`
      + `&limitId=${encodeURIComponent(blockingLimit.limit.id)}`
      + `&target=${encodeURIComponent(rawUrl)}`
    );

    await redirectTab(tabId, blockedUrl, 'WebTime could not redirect blocked tab:');
    return true;
  }

  const warningLimit = exceededLimits.find((item) => item.limit.action === LIMIT_ACTIONS.warn);
  if (!warningLimit) {
    return false;
  }

  const markerId = getWarningMarkerId(warningLimit.limit.id, warningLimit.periodId);
  const warningMarker = await getNotificationMarker(markerId);
  if (isActiveWarningMarker(warningMarker, warningLimit.periodId)) {
    return false;
  }

  const warningUrl = chrome.runtime.getURL(
    `warning/warning.html?domain=${encodeURIComponent(domain)}`
    + `&limitId=${encodeURIComponent(warningLimit.limit.id)}`
    + `&target=${encodeURIComponent(rawUrl)}`
  );

  await redirectTab(tabId, warningUrl, 'WebTime could not redirect warning tab:');
  return true;
}

export async function temporarilyBypassDomain(domain, durationMs = TEMP_BYPASS_MS) {
  const normalizedDomain = normalizeDomain(domain);
  const until = Date.now() + durationMs;
  await setBypass(normalizedDomain, until);
  return { domain: normalizedDomain, until };
}

async function notifyLimitExceeded(exceeded) {
  await initI18n();

  const markerId = `${exceeded.limit.id}|${exceeded.periodId}`;
  const existing = await getNotificationMarker(markerId);
  if (existing) {
    return;
  }

  const message = t('notificationLimitExceeded', [
    exceeded.limit.domain,
    formatDuration(exceeded.limit.limitMs),
    periodLabel(exceeded.limit.period)
  ]);

  await new Promise((resolve) => {
    chrome.notifications.create(`webtime-${markerId}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('assets/icons/icon-128.png'),
      title: t('notificationTitle'),
      message,
      contextMessage: t('notificationResetAt', [formatDateTime(exceeded.resetAt)])
    }, () => {
      if (chrome.runtime.lastError) {
        console.warn('WebTime notification failed:', chrome.runtime.lastError.message);
      }
      resolve();
    });
  });

  await saveNotificationMarker({
    id: markerId,
    limitId: exceeded.limit.id,
    domain: exceeded.limit.domain,
    periodId: exceeded.periodId,
    sentAt: Date.now()
  });
}

async function redirectTab(tabId, url, warningPrefix) {
  await new Promise((resolve) => {
    chrome.tabs.update(tabId, { url }, () => {
      if (chrome.runtime.lastError) {
        console.warn(warningPrefix, chrome.runtime.lastError.message);
      }
      resolve();
    });
  });
}
