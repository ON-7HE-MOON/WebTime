import {
  ACTIVE_SESSION_KEY,
  IDLE_TIMEOUT_SECONDS,
  MAX_TRACKING_GAP_MS,
  TRACKING_ALARM_NAME
} from '../shared/constants.js';
import { addTimeEntry, getMeta, removeMeta, setMeta } from '../shared/storage.js';
import { getPageIdentity, isTrackableUrl } from '../shared/url.js';
import { enforceLimitForTab, notifyExceededLimitsForDomain } from './limits.js';

let idleState = 'active';
let focusedWindowId = chrome.windows.WINDOW_ID_NONE;
let initialized = false;
let initializePromise = null;

export async function initializeTracker() {
  if (initializePromise) {
    return initializePromise;
  }

  if (initialized) {
    await refreshRuntimeState();
    return;
  }

  initializePromise = (async () => {
    chrome.idle.setDetectionInterval(IDLE_TIMEOUT_SECONDS);
    chrome.alarms.create(TRACKING_ALARM_NAME, { periodInMinutes: 1 });

    await refreshRuntimeState();
    initialized = true;
    await reconcileTracking('initialize');
  })().finally(() => {
    initializePromise = null;
  });

  return initializePromise;
}

export async function reconcileTracking(reason = 'event') {
  await refreshRuntimeState();

  const currentTab = await getActiveTrackableTab();
  let currentSession = await getMeta(ACTIVE_SESSION_KEY);
  const canTrack = idleState === 'active' && focusedWindowId !== chrome.windows.WINDOW_ID_NONE;

  if (!canTrack || !currentTab) {
    await stopTracking(reason);
    return;
  }

  const wasBlocked = await enforceLimitForTab(currentTab.id, currentTab.url);
  if (wasBlocked) {
    await stopTracking('blocked');
    return;
  }

  const identity = getPageIdentity(currentTab.url, currentTab.title);
  if (!identity) {
    await stopTracking('unsupported-url');
    return;
  }

  const now = Date.now();
  if (isSessionStale(currentSession, now)) {
    await stopTracking('stale-session', now);
    currentSession = null;
  }

  const sameSession = isSameSession(currentSession, currentTab.id, identity.url);

  if (sameSession) {
    await setMeta(ACTIVE_SESSION_KEY, {
      ...currentSession,
      title: identity.title,
      lastSeenAt: now,
      reason
    });
    return;
  }

  await stopTracking(reason);
  await setMeta(ACTIVE_SESSION_KEY, createSession(currentTab, identity, reason, now));
}

export async function commitTrackingTick() {
  await refreshRuntimeState();

  const currentSession = await getMeta(ACTIVE_SESSION_KEY);
  if (!currentSession) {
    await reconcileTracking('tick-without-session');
    return;
  }

  const now = Date.now();
  if (isSessionStale(currentSession, now)) {
    await stopTracking('stale-tick', now);
    await reconcileTracking('stale-tick-restart');
    return;
  }

  if (idleState !== 'active' || focusedWindowId === chrome.windows.WINDOW_ID_NONE) {
    await stopTracking('tick-paused');
    return;
  }

  const tab = await getTab(currentSession.tabId);
  if (!tab || !tab.active || !isTrackableUrl(tab.url)) {
    await stopTracking('tick-tab-invalid');
    return;
  }

  const identity = getPageIdentity(tab.url, tab.title);
  if (!identity || identity.url !== currentSession.url) {
    await reconcileTracking('tick-url-changed');
    return;
  }

  await commitSession({
    ...currentSession,
    title: identity.title
  }, now);

  await setMeta(ACTIVE_SESSION_KEY, {
    ...currentSession,
    title: identity.title,
    startedAt: now,
    lastSeenAt: now,
    reason: 'tick'
  });

  const wasBlocked = await enforceLimitForTab(tab.id, tab.url);
  if (wasBlocked) {
    await removeMeta(ACTIVE_SESSION_KEY);
  }
}

export async function stopTracking(reason = 'stop', endedAt = Date.now()) {
  const currentSession = await getMeta(ACTIVE_SESSION_KEY);
  if (!currentSession) {
    return;
  }

  await commitSession(currentSession, endedAt);
  await removeMeta(ACTIVE_SESSION_KEY);
}

export async function handleTabRemoved(tabId) {
  const currentSession = await getMeta(ACTIVE_SESSION_KEY);
  if (currentSession?.tabId === tabId) {
    await stopTracking('tab-removed');
  }
}

export async function handleWindowFocusChanged(windowId) {
  focusedWindowId = windowId;
  if (windowId === chrome.windows.WINDOW_ID_NONE) {
    await stopTracking('window-blurred');
    return;
  }

  await reconcileTracking('window-focused');
}

export async function handleIdleStateChanged(nextState) {
  idleState = nextState;
  if (nextState === 'active') {
    await reconcileTracking('idle-active');
    return;
  }

  await stopTracking(`idle-${nextState}`);
}

export async function forceTrackingRecheck(reason = 'force-recheck') {
  await refreshRuntimeState();
  await reconcileTracking(reason);
}

export async function handleTrackingHeartbeat(reason = 'heartbeat') {
  const currentSession = await getMeta(ACTIVE_SESSION_KEY);
  if (currentSession) {
    await commitTrackingTick();
    return;
  }

  await reconcileTracking(reason);
}

export async function handlePageSignal(tabFromSender, reason = 'page-signal', { commit = false } = {}) {
  const tab = await resolveSignalTab(tabFromSender);

  if (!tab) {
    if (commit) {
      await handleTrackingHeartbeat(reason);
      return;
    }

    await reconcileTracking(reason);
    return;
  }

  await refreshRuntimeState(tab.windowId);

  const canTrack = idleState === 'active'
    && focusedWindowId === tab.windowId
    && tab.active
    && isTrackableUrl(tab.url);

  if (!canTrack) {
    await stopTracking(reason);
    return;
  }

  const wasBlocked = await enforceLimitForTab(tab.id, tab.url);
  if (wasBlocked) {
    await stopTracking('blocked');
    return;
  }

  const identity = getPageIdentity(tab.url, tab.title);
  if (!identity) {
    await stopTracking('unsupported-url');
    return;
  }

  let currentSession = await getMeta(ACTIVE_SESSION_KEY);
  const now = Date.now();

  if (isSessionStale(currentSession, now)) {
    await stopTracking('stale-page-signal', now);
    currentSession = null;
  }

  const sameSession = isSameSession(currentSession, tab.id, identity.url);

  if (sameSession && commit) {
    await commitSession({
      ...currentSession,
      title: identity.title
    }, now);

    await setMeta(ACTIVE_SESSION_KEY, {
      ...currentSession,
      title: identity.title,
      startedAt: now,
      lastSeenAt: now,
      reason
    });

    const blockedAfterCommit = await enforceLimitForTab(tab.id, tab.url);
    if (blockedAfterCommit) {
      await removeMeta(ACTIVE_SESSION_KEY);
    }
    return;
  }

  if (sameSession) {
    await setMeta(ACTIVE_SESSION_KEY, {
      ...currentSession,
      title: identity.title,
      lastSeenAt: now,
      reason
    });
    return;
  }

  await stopTracking(reason);
  await setMeta(ACTIVE_SESSION_KEY, createSession(tab, identity, reason, now));
}

export async function handleNavigation(tabId, url) {
  const currentSession = await getMeta(ACTIVE_SESSION_KEY);
  if (currentSession?.tabId === tabId && currentSession.url !== url) {
    await stopTracking('navigation');
  }

  await enforceLimitForTab(tabId, url);
}

async function commitSession(session, endedAt) {
  if (!session?.url || !session?.domain || !session.startedAt) {
    return;
  }

  const startedAt = Number(session.startedAt);
  const safeEndedAt = getSafeSessionEnd(session, endedAt);

  if (safeEndedAt <= startedAt) {
    return;
  }

  await addTimeEntry({
    url: session.url,
    domain: session.domain,
    title: session.title,
    startedAt,
    endedAt: safeEndedAt
  });

  await notifyExceededLimitsForDomain(session.domain);
}

function createSession(tab, identity, reason, now = Date.now()) {
  return {
    tabId: tab.id,
    windowId: tab.windowId,
    url: identity.url,
    domain: identity.domain,
    title: identity.title,
    startedAt: now,
    lastSeenAt: now,
    reason
  };
}

function isSameSession(session, tabId, url) {
  return Boolean(session && session.tabId === tabId && session.url === url);
}

function isSessionStale(session, now = Date.now()) {
  if (!session?.startedAt) {
    return false;
  }

  const lastSeenAt = Number(session.lastSeenAt || session.startedAt);
  return Number.isFinite(lastSeenAt) && now - lastSeenAt > MAX_TRACKING_GAP_MS;
}

function getSafeSessionEnd(session, endedAt) {
  const startedAt = Number(session.startedAt);
  const requestedEnd = Number(endedAt);
  const lastSeenAt = Number(session.lastSeenAt || startedAt);

  if (!Number.isFinite(startedAt) || !Number.isFinite(requestedEnd)) {
    return startedAt;
  }

  if (Number.isFinite(lastSeenAt) && requestedEnd - lastSeenAt > MAX_TRACKING_GAP_MS) {
    return Math.max(startedAt, lastSeenAt);
  }

  return requestedEnd;
}

async function getActiveTrackableTab() {
  if (focusedWindowId === chrome.windows.WINDOW_ID_NONE) {
    return null;
  }

  const tabs = await queryTabs({ active: true, windowId: focusedWindowId });
  const tab = tabs[0];
  return tab && isTrackableUrl(tab.url) ? tab : null;
}

async function refreshRuntimeState(windowId = null) {
  const [nextIdleState, nextFocusedWindowId] = await Promise.all([
    queryIdleState(),
    Number.isInteger(windowId)
      ? queryFocusedWindowIdById(windowId)
      : queryFocusedWindowId()
  ]);

  idleState = nextIdleState;
  focusedWindowId = nextFocusedWindowId;
}

async function resolveSignalTab(tabFromSender) {
  if (!tabFromSender?.id) {
    return null;
  }

  if (tabFromSender.url && typeof tabFromSender.active === 'boolean') {
    return tabFromSender;
  }

  return getTab(tabFromSender.id);
}

async function getTab(tabId) {
  return new Promise((resolve) => {
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(tab);
    });
  });
}

async function queryTabs(queryInfo) {
  return new Promise((resolve) => {
    chrome.tabs.query(queryInfo, (tabs) => {
      if (chrome.runtime.lastError) {
        resolve([]);
        return;
      }
      resolve(tabs);
    });
  });
}

async function queryIdleState() {
  return new Promise((resolve) => {
    chrome.idle.queryState(IDLE_TIMEOUT_SECONDS, (state) => {
      resolve(chrome.runtime.lastError ? 'active' : state);
    });
  });
}

async function queryFocusedWindowId() {
  return new Promise((resolve) => {
    chrome.windows.getLastFocused({}, (windowInfo) => {
      if (chrome.runtime.lastError || !windowInfo?.focused) {
        resolve(chrome.windows.WINDOW_ID_NONE);
        return;
      }
      resolve(windowInfo.id);
    });
  });
}

async function queryFocusedWindowIdById(windowId) {
  return new Promise((resolve) => {
    chrome.windows.get(windowId, {}, (windowInfo) => {
      if (chrome.runtime.lastError || !windowInfo?.focused) {
        resolve(chrome.windows.WINDOW_ID_NONE);
        return;
      }
      resolve(windowInfo.id);
    });
  });
}
