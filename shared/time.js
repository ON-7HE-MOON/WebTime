import { LIMIT_PERIODS, PERIODS } from './constants.js';
import { getEffectiveLanguage, t } from './i18n.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function dateKeyFromDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function dateKeyFromMs(ms) {
  return dateKeyFromDate(new Date(ms));
}

export function startOfLocalDay(date = new Date()) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function getWeekStart(date = new Date()) {
  const start = startOfLocalDay(date);
  const day = start.getDay() || 7;
  return addDays(start, 1 - day);
}

export function getPeriodRange(period, now = new Date(), options = {}) {
  const today = startOfLocalDay(now);

  switch (period) {
    case PERIODS.yesterday: {
      const day = addDays(today, -1);
      return rangeFromDates(day, day);
    }
    case PERIODS.thisWeek: {
      return rangeFromDates(getWeekStart(today), today);
    }
    case PERIODS.lastWeek: {
      const thisWeekStart = getWeekStart(today);
      return rangeFromDates(addDays(thisWeekStart, -7), addDays(thisWeekStart, -1));
    }
    case PERIODS.thisMonth: {
      return rangeFromDates(new Date(today.getFullYear(), today.getMonth(), 1), today);
    }
    case PERIODS.customDate: {
      const dateKey = isDateKey(options.dateKey) ? options.dateKey : dateKeyFromDate(today);
      return { allTime: false, startKey: dateKey, endKey: dateKey };
    }
    case PERIODS.allTime:
      return { allTime: true, startKey: null, endKey: null };
    case PERIODS.today:
    default:
      return rangeFromDates(today, today);
  }
}

export function getLimitPeriodRange(period, now = new Date()) {
  const today = startOfLocalDay(now);

  if (period === LIMIT_PERIODS.week) {
    return rangeFromDates(getWeekStart(today), today);
  }

  if (period === LIMIT_PERIODS.month) {
    return rangeFromDates(new Date(today.getFullYear(), today.getMonth(), 1), today);
  }

  return rangeFromDates(today, today);
}

export function getLimitPeriodBucket(period, now = new Date()) {
  if (period === LIMIT_PERIODS.week) {
    return `week:${dateKeyFromDate(getWeekStart(now))}`;
  }

  if (period === LIMIT_PERIODS.month) {
    const month = String(now.getMonth() + 1).padStart(2, '0');
    return `month:${now.getFullYear()}-${month}`;
  }

  return `day:${dateKeyFromDate(now)}`;
}

export function getNextResetTime(period, now = new Date()) {
  if (period === LIMIT_PERIODS.week) {
    return addDays(getWeekStart(now), 7).getTime();
  }

  if (period === LIMIT_PERIODS.month) {
    return new Date(now.getFullYear(), now.getMonth() + 1, 1).getTime();
  }

  return addDays(startOfLocalDay(now), 1).getTime();
}

export function splitDurationByDay(startMs, endMs) {
  const segments = [];
  let cursor = Math.max(0, Number(startMs) || 0);
  const end = Math.max(cursor, Number(endMs) || cursor);

  while (cursor < end) {
    const cursorDate = new Date(cursor);
    const nextMidnight = startOfLocalDay(addDays(cursorDate, 1)).getTime();
    const segmentEnd = Math.min(end, nextMidnight);

    segments.push({
      date: dateKeyFromMs(cursor),
      durationMs: segmentEnd - cursor,
      lastVisitAt: Math.max(cursor, segmentEnd - 1),
      endedAt: segmentEnd
    });

    cursor = segmentEnd;
  }

  return segments;
}

export function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));

  if (totalSeconds < 60) {
    return `${totalSeconds} ${t('unitSecondShort')}`;
  }

  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes} ${t('unitMinuteShort')}`;
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes > 0
    ? `${hours} ${t('unitHourShort')} ${minutes} ${t('unitMinuteShort')}`
    : `${hours} ${t('unitHourShort')}`;
}

export function formatDateTime(ms) {
  if (!ms) {
    return '-';
  }

  try {
    return new Intl.DateTimeFormat(getEffectiveLanguage() || undefined, {
      dateStyle: 'medium',
      timeStyle: 'short'
    }).format(new Date(ms));
  } catch (_error) {
    return new Date(ms).toLocaleString();
  }
}

export function formatDateOnly(dateKey) {
  if (!isDateKey(dateKey)) {
    return '-';
  }

  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);

  try {
    return new Intl.DateTimeFormat(getEffectiveLanguage() || undefined, {
      dateStyle: 'medium'
    }).format(date);
  } catch (_error) {
    return date.toLocaleDateString();
  }
}

export function periodLabel(period, options = {}) {
  if (period === PERIODS.customDate) {
    return options.dateKey ? formatDateOnly(options.dateKey) : t('periodCustomDate');
  }

  const labels = {
    [PERIODS.today]: 'periodToday',
    [PERIODS.yesterday]: 'periodYesterday',
    [PERIODS.thisWeek]: 'periodThisWeek',
    [PERIODS.lastWeek]: 'periodLastWeek',
    [PERIODS.thisMonth]: 'periodThisMonth',
    [PERIODS.customDate]: 'periodCustomDate',
    [PERIODS.allTime]: 'periodAllTime',
    [LIMIT_PERIODS.day]: 'periodDay',
    [LIMIT_PERIODS.week]: 'periodWeek',
    [LIMIT_PERIODS.month]: 'periodMonth'
  };

  return t(labels[period] || 'periodToday');
}

export function isDateKey(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function rangeFromDates(startDate, endDate) {
  return {
    allTime: false,
    startKey: dateKeyFromDate(startDate),
    endKey: dateKeyFromDate(endDate)
  };
}
