import { ACTIVE_SESSION_KEY, DB_NAME, DB_VERSION, MAX_TRACKING_GAP_MS, STORES } from './constants.js';
import { getLimitPeriodRange, getPeriodRange, splitDurationByDay } from './time.js';

let dbPromise;

export function openDb() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        // Storage structure:
        // domains: one aggregate row per normalized domain.
        // pages: one aggregate row per normalized full URL, including query string.
        // domainDays/pageDays: daily aggregate rows for fast day/week/month filters.
        // limits: user-configured time limits by domain.
        // notifications: period markers for notifications and warning acknowledgements.
        // bypasses: temporary per-domain block bypasses, stored locally only.
        // meta: small internal service-worker state, such as the active tracking session.
        if (!db.objectStoreNames.contains(STORES.domains)) {
          const store = db.createObjectStore(STORES.domains, { keyPath: 'domain' });
          store.createIndex('lastVisit', 'lastVisit');
        }

        if (!db.objectStoreNames.contains(STORES.pages)) {
          const store = db.createObjectStore(STORES.pages, { keyPath: 'url' });
          store.createIndex('domain', 'domain');
          store.createIndex('lastVisit', 'lastVisit');
        }

        if (!db.objectStoreNames.contains(STORES.domainDays)) {
          const store = db.createObjectStore(STORES.domainDays, { keyPath: 'id' });
          store.createIndex('date', 'date');
          store.createIndex('domain', 'domain');
          store.createIndex('domainDate', ['domain', 'date']);
        }

        if (!db.objectStoreNames.contains(STORES.pageDays)) {
          const store = db.createObjectStore(STORES.pageDays, { keyPath: 'id' });
          store.createIndex('date', 'date');
          store.createIndex('domain', 'domain');
          store.createIndex('url', 'url');
          store.createIndex('domainDate', ['domain', 'date']);
        }

        if (!db.objectStoreNames.contains(STORES.limits)) {
          const store = db.createObjectStore(STORES.limits, { keyPath: 'id' });
          store.createIndex('domain', 'domain');
        }

        if (!db.objectStoreNames.contains(STORES.notifications)) {
          const store = db.createObjectStore(STORES.notifications, { keyPath: 'id' });
          store.createIndex('limitId', 'limitId');
          store.createIndex('periodId', 'periodId');
        }

        if (!db.objectStoreNames.contains(STORES.bypasses)) {
          db.createObjectStore(STORES.bypasses, { keyPath: 'domain' });
        }

        if (!db.objectStoreNames.contains(STORES.meta)) {
          db.createObjectStore(STORES.meta, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('IndexedDB upgrade is blocked by another extension page.'));
    });
  }

  return dbPromise;
}

export async function addTimeEntry(entry) {
  const startedAt = Number(entry.startedAt);
  const endedAt = Number(entry.endedAt);
  const durationMs = endedAt - startedAt;

  if (!entry.url || !entry.domain || durationMs <= 0) {
    return;
  }

  const db = await openDb();
  const tx = db.transaction(
    [STORES.domains, STORES.pages, STORES.domainDays, STORES.pageDays],
    'readwrite'
  );

  const domainStore = tx.objectStore(STORES.domains);
  const pageStore = tx.objectStore(STORES.pages);
  const domainDayStore = tx.objectStore(STORES.domainDays);
  const pageDayStore = tx.objectStore(STORES.pageDays);

  const title = entry.title || entry.url;
  const segments = splitDurationByDay(startedAt, endedAt);

  let domainRow = await requestToPromise(domainStore.get(entry.domain));
  domainRow ||= {
    domain: entry.domain,
    totalMs: 0,
    firstVisit: startedAt,
    lastVisit: endedAt
  };

  let pageRow = await requestToPromise(pageStore.get(entry.url));
  pageRow ||= {
    url: entry.url,
    domain: entry.domain,
    title,
    totalMs: 0,
    firstVisit: startedAt,
    lastVisit: endedAt
  };

  for (const segment of segments) {
    const segmentLastVisit = segment.lastVisitAt || segment.endedAt;
    domainRow.totalMs += segment.durationMs;
    domainRow.lastVisit = Math.max(domainRow.lastVisit || 0, segment.endedAt);

    pageRow.totalMs += segment.durationMs;
    pageRow.title = title || pageRow.title;
    pageRow.lastVisit = Math.max(pageRow.lastVisit || 0, segment.endedAt);

    const domainDayId = `${segment.date}|${entry.domain}`;
    let domainDay = await requestToPromise(domainDayStore.get(domainDayId));
    domainDay ||= {
      id: domainDayId,
      date: segment.date,
      domain: entry.domain,
      totalMs: 0,
      lastVisit: segmentLastVisit
    };
    domainDay.totalMs += segment.durationMs;
    domainDay.lastVisit = Math.max(domainDay.lastVisit || 0, segmentLastVisit);

    const pageDayId = `${segment.date}|${entry.url}`;
    let pageDay = await requestToPromise(pageDayStore.get(pageDayId));
    pageDay ||= {
      id: pageDayId,
      date: segment.date,
      url: entry.url,
      domain: entry.domain,
      totalMs: 0,
      lastVisit: segmentLastVisit
    };
    pageDay.totalMs += segment.durationMs;
    pageDay.lastVisit = Math.max(pageDay.lastVisit || 0, segmentLastVisit);

    await requestToPromise(domainDayStore.put(domainDay));
    await requestToPromise(pageDayStore.put(pageDay));
  }

  await requestToPromise(domainStore.put(domainRow));
  await requestToPromise(pageStore.put(pageRow));
  await txDone(tx);
}

export async function getStats(period, options = '') {
  const normalizedOptions = typeof options === 'string'
    ? { search: options }
    : options || {};
  const query = (normalizedOptions.search || '').trim().toLowerCase();
  const range = getPeriodRange(period, new Date(), { dateKey: normalizedOptions.dateKey });

  let domains;
  let pages;

  if (range.allTime) {
    domains = (await getAll(STORES.domains)).map((row) => ({ ...row }));
    pages = (await getAll(STORES.pages)).map((row) => ({ ...row }));
  } else {
    const [domainDays, pageDays, pageMetaRows] = await Promise.all([
      getRowsByDateRange(STORES.domainDays, range.startKey, range.endKey),
      getRowsByDateRange(STORES.pageDays, range.startKey, range.endKey),
      getAll(STORES.pages)
    ]);

    const pageMeta = new Map(pageMetaRows.map((row) => [row.url, row]));
    const domainMap = new Map();
    const pageMap = new Map();

    for (const row of domainDays) {
      const current = domainMap.get(row.domain) || {
        domain: row.domain,
        totalMs: 0,
        lastVisit: row.lastVisit || 0
      };
      current.totalMs += row.totalMs || 0;
      current.lastVisit = Math.max(current.lastVisit || 0, row.lastVisit || 0);
      domainMap.set(row.domain, current);
    }

    for (const row of pageDays) {
      const meta = pageMeta.get(row.url) || {};
      const current = pageMap.get(row.url) || {
        url: row.url,
        domain: row.domain,
        title: meta.title || row.url,
        totalMs: 0,
        lastVisit: row.lastVisit || 0
      };
      current.totalMs += row.totalMs || 0;
      current.lastVisit = Math.max(current.lastVisit || 0, row.lastVisit || 0);
      pageMap.set(row.url, current);
    }

    domains = [...domainMap.values()];
    pages = [...pageMap.values()];
  }

  await addLiveSessionToRows({ domains, pages, range });

  if (query) {
    const domainMatches = new Set(
      domains.filter((row) => row.domain.toLowerCase().includes(query)).map((row) => row.domain)
    );

    pages = pages.filter((row) => (
      domainMatches.has(row.domain)
      || row.domain.toLowerCase().includes(query)
      || row.url.toLowerCase().includes(query)
      || (row.title || '').toLowerCase().includes(query)
    ));

    const pageDomains = new Set(pages.map((row) => row.domain));
    domains = domains.filter((row) => domainMatches.has(row.domain) || pageDomains.has(row.domain));
  }

  pages.sort(sortByTime);
  domains.sort(sortByTime);

  const totalMs = domains.reduce((sum, row) => sum + (row.totalMs || 0), 0);
  const pagesByDomain = pages.reduce((map, row) => {
    if (!map[row.domain]) {
      map[row.domain] = [];
    }
    map[row.domain].push(row);
    return map;
  }, {});

  return { totalMs, domains, pages, pagesByDomain };
}

async function addLiveSessionToRows({ domains, pages, range }) {
  const session = await getMeta(ACTIVE_SESSION_KEY);
  if (!session?.url || !session?.domain || !session.startedAt) {
    return;
  }

  const now = Date.now();
  const safeEnd = getSafeLiveSessionEnd(session, now);
  const segments = splitDurationByDay(session.startedAt, safeEnd).filter((segment) => (
    range.allTime || (segment.date >= range.startKey && segment.date <= range.endKey)
  ));
  const liveMs = segments.reduce((sum, segment) => sum + segment.durationMs, 0);
  const liveLastVisit = segments.reduce((max, segment) => (
    Math.max(max, segment.lastVisitAt || segment.endedAt || 0)
  ), 0);

  if (liveMs <= 0) {
    return;
  }

  let domainRow = domains.find((row) => row.domain === session.domain);
  if (!domainRow) {
    domainRow = {
      domain: session.domain,
      totalMs: 0,
      lastVisit: liveLastVisit
    };
    domains.push(domainRow);
  }
  domainRow.totalMs += liveMs;
  domainRow.lastVisit = Math.max(domainRow.lastVisit || 0, liveLastVisit);

  let pageRow = pages.find((row) => row.url === session.url);
  if (!pageRow) {
    pageRow = {
      url: session.url,
      domain: session.domain,
      title: session.title || session.url,
      totalMs: 0,
      lastVisit: liveLastVisit
    };
    pages.push(pageRow);
  }
  pageRow.totalMs += liveMs;
  pageRow.title = session.title || pageRow.title;
  pageRow.lastVisit = Math.max(pageRow.lastVisit || 0, liveLastVisit);
}

function getSafeLiveSessionEnd(session, now) {
  const startedAt = Number(session.startedAt);
  const lastSeenAt = Number(session.lastSeenAt || startedAt);

  if (!Number.isFinite(startedAt)) {
    return 0;
  }

  if (Number.isFinite(lastSeenAt) && now - lastSeenAt > MAX_TRACKING_GAP_MS) {
    return Math.max(startedAt, lastSeenAt);
  }

  return now;
}

export async function getDomainUsage(domain, period, now = new Date()) {
  const range = getLimitPeriodRange(period, now);
  const rows = await getRowsByDateRange(STORES.domainDays, range.startKey, range.endKey);
  return rows
    .filter((row) => row.domain === domain)
    .reduce((sum, row) => sum + (row.totalMs || 0), 0);
}

export async function getLimits() {
  const limits = await getAll(STORES.limits);
  return limits.sort((a, b) => a.domain.localeCompare(b.domain));
}

export async function getLimit(id) {
  const db = await openDb();
  const tx = db.transaction(STORES.limits, 'readonly');
  return requestToPromise(tx.objectStore(STORES.limits).get(id));
}

export async function saveLimit(limit) {
  const now = Date.now();
  const normalized = {
    ...limit,
    enabled: limit.enabled !== false,
    updatedAt: now,
    createdAt: limit.createdAt || now
  };

  const db = await openDb();
  const tx = db.transaction(STORES.limits, 'readwrite');
  await requestToPromise(tx.objectStore(STORES.limits).put(normalized));
  await txDone(tx);
  return normalized;
}

export async function deleteLimit(id) {
  const db = await openDb();
  const tx = db.transaction([STORES.limits, STORES.notifications], 'readwrite');
  await requestToPromise(tx.objectStore(STORES.limits).delete(id));

  const notificationStore = tx.objectStore(STORES.notifications);
  const notifications = await getAllFromStore(notificationStore);
  await Promise.all(
    notifications
      .filter((row) => row.limitId === id)
      .map((row) => requestToPromise(notificationStore.delete(row.id)))
  );

  await txDone(tx);
}

export async function getNotificationMarker(id) {
  const db = await openDb();
  const tx = db.transaction(STORES.notifications, 'readonly');
  return requestToPromise(tx.objectStore(STORES.notifications).get(id));
}

export async function saveNotificationMarker(marker) {
  const db = await openDb();
  const tx = db.transaction(STORES.notifications, 'readwrite');
  await requestToPromise(tx.objectStore(STORES.notifications).put(marker));
  await txDone(tx);
}

export async function getBypass(domain) {
  const db = await openDb();
  const tx = db.transaction(STORES.bypasses, 'readonly');
  return requestToPromise(tx.objectStore(STORES.bypasses).get(domain));
}

export async function setBypass(domain, until) {
  const db = await openDb();
  const tx = db.transaction(STORES.bypasses, 'readwrite');
  await requestToPromise(tx.objectStore(STORES.bypasses).put({ domain, until, updatedAt: Date.now() }));
  await txDone(tx);
}

export async function clearExpiredBypasses(now = Date.now()) {
  const db = await openDb();
  const tx = db.transaction(STORES.bypasses, 'readwrite');
  const store = tx.objectStore(STORES.bypasses);
  const rows = await getAllFromStore(store);

  await Promise.all(
    rows
      .filter((row) => row.until <= now)
      .map((row) => requestToPromise(store.delete(row.domain)))
  );

  await txDone(tx);
}

export async function getMeta(key) {
  const db = await openDb();
  const tx = db.transaction(STORES.meta, 'readonly');
  const row = await requestToPromise(tx.objectStore(STORES.meta).get(key));
  return row?.value;
}

export async function setMeta(key, value) {
  const db = await openDb();
  const tx = db.transaction(STORES.meta, 'readwrite');
  await requestToPromise(tx.objectStore(STORES.meta).put({ key, value, updatedAt: Date.now() }));
  await txDone(tx);
}

export async function removeMeta(key) {
  const db = await openDb();
  const tx = db.transaction(STORES.meta, 'readwrite');
  await requestToPromise(tx.objectStore(STORES.meta).delete(key));
  await txDone(tx);
}

export async function clearStatistics() {
  const db = await openDb();
  const tx = db.transaction(
    [STORES.domains, STORES.pages, STORES.domainDays, STORES.pageDays, STORES.notifications],
    'readwrite'
  );

  await Promise.all([
    requestToPromise(tx.objectStore(STORES.domains).clear()),
    requestToPromise(tx.objectStore(STORES.pages).clear()),
    requestToPromise(tx.objectStore(STORES.domainDays).clear()),
    requestToPromise(tx.objectStore(STORES.pageDays).clear()),
    requestToPromise(tx.objectStore(STORES.notifications).clear())
  ]);

  await txDone(tx);
}

export async function exportData() {
  return {
    schemaVersion: DB_VERSION,
    exportedAt: new Date().toISOString(),
    stores: {
      domains: await getAll(STORES.domains),
      pages: await getAll(STORES.pages),
      domainDays: await getAll(STORES.domainDays),
      pageDays: await getAll(STORES.pageDays),
      limits: await getAll(STORES.limits),
      notifications: await getAll(STORES.notifications),
      bypasses: await getAll(STORES.bypasses)
    }
  };
}

export async function importData(payload, { replace = true } = {}) {
  if (!payload?.stores || typeof payload.stores !== 'object') {
    throw new Error('Invalid WebTime JSON file.');
  }

  const allowedStores = [
    STORES.domains,
    STORES.pages,
    STORES.domainDays,
    STORES.pageDays,
    STORES.limits,
    STORES.notifications,
    STORES.bypasses
  ];

  const db = await openDb();
  const tx = db.transaction(allowedStores, 'readwrite');

  if (replace) {
    await Promise.all(allowedStores.map((storeName) => requestToPromise(tx.objectStore(storeName).clear())));
  }

  for (const storeName of allowedStores) {
    const rows = payload.stores[storeName] || [];
    if (!Array.isArray(rows)) {
      continue;
    }

    const store = tx.objectStore(storeName);
    for (const row of rows) {
      await requestToPromise(store.put(row));
    }
  }

  await txDone(tx);
}

export async function getAll(storeName) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return getAllFromStore(tx.objectStore(storeName));
}

async function getRowsByDateRange(storeName, startKey, endKey) {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  const index = tx.objectStore(storeName).index('date');
  const range = IDBKeyRange.bound(startKey, endKey);
  const rows = [];

  await new Promise((resolve, reject) => {
    const request = index.openCursor(range);

    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve();
        return;
      }

      rows.push(cursor.value);
      cursor.continue();
    };

    request.onerror = () => reject(request.error);
  });

  return rows;
}

function getAllFromStore(store) {
  if ('getAll' in store) {
    return requestToPromise(store.getAll());
  }

  const rows = [];
  return new Promise((resolve, reject) => {
    const request = store.openCursor();

    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) {
        resolve(rows);
        return;
      }

      rows.push(cursor.value);
      cursor.continue();
    };

    request.onerror = () => reject(request.error);
  });
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted.'));
  });
}

function sortByTime(a, b) {
  return (b.totalMs || 0) - (a.totalMs || 0);
}
