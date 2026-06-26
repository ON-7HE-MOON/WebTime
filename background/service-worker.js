import { TRACKING_ALARM_NAME } from '../shared/constants.js';
import { temporarilyBypassDomain } from './limits.js';
import {
  commitTrackingTick,
  forceTrackingRecheck,
  handleIdleStateChanged,
  handleNavigation,
  handlePageSignal,
  handleTabRemoved,
  handleWindowFocusChanged,
  initializeTracker,
  reconcileTracking
} from './tracker.js';

void initializeTracker();
scheduleWarmupRechecks('service-worker-loaded');

let taskQueue = Promise.resolve();

async function withTrackerReady(task) {
  const run = taskQueue
    .catch(() => {})
    .then(async () => {
      await initializeTracker();
      return task();
    });

  taskQueue = run.catch(() => {});
  return run;
}

function scheduleWarmupRechecks(reason) {
  for (const delay of [500, 1500, 4000, 10000]) {
    setTimeout(() => {
      void withTrackerReady(() => forceTrackingRecheck(`${reason}-${delay}`));
    }, delay);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  void initializeTracker();
  scheduleWarmupRechecks('installed');
});

chrome.runtime.onStartup.addListener(() => {
  void initializeTracker();
  scheduleWarmupRechecks('startup');
});

chrome.tabs.onActivated.addListener(() => {
  void withTrackerReady(() => reconcileTracking('tab-activated'));
});

chrome.tabs.onCreated.addListener(() => {
  void withTrackerReady(() => reconcileTracking('tab-created'));
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  void withTrackerReady(async () => {
    if (changeInfo.url) {
      await handleNavigation(tabId, changeInfo.url);
    }

    if (changeInfo.url || changeInfo.title || changeInfo.status === 'complete') {
      await reconcileTracking('tab-updated');
    }
  });
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void withTrackerReady(() => handleTabRemoved(tabId));
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  void withTrackerReady(() => handleWindowFocusChanged(windowId));
});

chrome.idle.onStateChanged.addListener((state) => {
  void withTrackerReady(() => handleIdleStateChanged(state));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TRACKING_ALARM_NAME) {
    void withTrackerReady(() => commitTrackingTick());
  }
});

chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0) {
    void withTrackerReady(async () => {
      await handleNavigation(details.tabId, details.url);
      await reconcileTracking('navigation-committed');
    });
  }
});

chrome.webNavigation.onCompleted.addListener((details) => {
  if (details.frameId === 0) {
    void withTrackerReady(() => reconcileTracking('navigation-completed'));
  }
});

chrome.webNavigation.onHistoryStateUpdated.addListener((details) => {
  if (details.frameId === 0) {
    void withTrackerReady(async () => {
      await handleNavigation(details.tabId, details.url);
      await reconcileTracking('history-state-updated');
    });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) {
    return false;
  }

  (async () => {
    if (message.type === 'openOptions') {
      await chrome.runtime.openOptionsPage();
      return { ok: true };
    }

    if (message.type === 'recheckTracking') {
      await withTrackerReady(() => forceTrackingRecheck('message'));
      return { ok: true };
    }

    if (message.type === 'pageVisible') {
      await withTrackerReady(() => handlePageSignal(sender.tab, message.reason || 'page-visible'));
      return { ok: true };
    }

    if (message.type === 'pageHeartbeat') {
      await withTrackerReady(() => handlePageSignal(
        sender.tab,
        message.reason || 'page-heartbeat',
        { commit: true }
      ));
      return { ok: true };
    }

    if (message.type === 'bypassDomain') {
      const result = await temporarilyBypassDomain(message.domain);
      return { ok: true, result };
    }

    return { ok: false };
  })()
    .then(sendResponse)
    .catch((error) => {
      console.error('WebTime message failed:', error);
      sendResponse({ ok: false, error: error.message });
    });

  return true;
});
