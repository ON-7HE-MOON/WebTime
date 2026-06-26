export const DB_NAME = 'WebTimeDB';
export const DB_VERSION = 1;

export const STORES = Object.freeze({
  domains: 'domains',
  pages: 'pages',
  domainDays: 'domainDays',
  pageDays: 'pageDays',
  limits: 'limits',
  notifications: 'notifications',
  bypasses: 'bypasses',
  meta: 'meta'
});

export const PERIODS = Object.freeze({
  today: 'today',
  yesterday: 'yesterday',
  thisWeek: 'thisWeek',
  lastWeek: 'lastWeek',
  thisMonth: 'thisMonth',
  customDate: 'customDate',
  allTime: 'allTime'
});

export const LIMIT_PERIODS = Object.freeze({
  day: 'day',
  week: 'week',
  month: 'month'
});

export const LIMIT_ACTIONS = Object.freeze({
  notify: 'notify',
  warn: 'warn',
  block: 'block'
});

export const ACTIVE_SESSION_KEY = 'activeSession';
export const TRACKING_ALARM_NAME = 'webtime-tracking-tick';
export const IDLE_TIMEOUT_SECONDS = 60;
export const MAX_TRACKING_GAP_MS = 2 * 60 * 1000;
export const WARNING_SNOOZE_MS = 15 * 60 * 1000;
export const TEMP_BYPASS_MS = 15 * 60 * 1000;
