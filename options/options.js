import { LIMIT_ACTIONS, LIMIT_PERIODS, PERIODS, TEMP_BYPASS_MS } from '../shared/constants.js';
import { applyI18n, initI18n, t } from '../shared/i18n.js';
import { getStrictModeEnabled } from '../shared/settings.js';
import {
  clearStatistics,
  deleteLimit,
  exportData,
  getLimits,
  getStats,
  importData,
  saveLimit,
  setBypass
} from '../shared/storage.js';
import { dateKeyFromDate, formatDateTime, formatDuration, periodLabel } from '../shared/time.js';
import { normalizeDomain } from '../shared/url.js';

const state = {
  period: PERIODS.today,
  customDate: dateKeyFromDate(new Date()),
  search: '',
  strictModeEnabled: true
};

const elements = {
  totalTime: document.getElementById('totalTime'),
  domainCount: document.getElementById('domainCount'),
  pageCount: document.getElementById('pageCount'),
  domainTableBody: document.getElementById('domainTableBody'),
  pageTableBody: document.getElementById('pageTableBody'),
  limitsTableBody: document.getElementById('limitsTableBody'),
  searchInput: document.getElementById('searchInput'),
  dateField: document.getElementById('dateField'),
  customDateInput: document.getElementById('customDateInput'),
  periodButtons: [...document.querySelectorAll('[data-period]')],
  exportBtn: document.getElementById('exportBtn'),
  importBtn: document.getElementById('importBtn'),
  importFile: document.getElementById('importFile'),
  clearBtn: document.getElementById('clearBtn'),
  limitForm: document.getElementById('limitForm'),
  limitDomain: document.getElementById('limitDomain'),
  limitAmount: document.getElementById('limitAmount'),
  limitUnit: document.getElementById('limitUnit'),
  limitPeriod: document.getElementById('limitPeriod'),
  limitAction: document.getElementById('limitAction'),
  statusMessage: document.getElementById('statusMessage')
};

void main();

async function main() {
  await initI18n();
  applyI18n();
  elements.customDateInput.value = state.customDate;
  state.strictModeEnabled = await getStrictModeEnabled();
  await recheckTracking();
  bindEvents();
  await renderAll();
}

function bindEvents() {
  for (const button of elements.periodButtons) {
    button.addEventListener('click', () => {
      state.period = button.dataset.period;
      void renderStats();
    });
  }

  elements.customDateInput.addEventListener('change', () => {
    state.customDate = elements.customDateInput.value || dateKeyFromDate(new Date());
    state.period = PERIODS.customDate;
    void renderStats();
  });

  elements.searchInput.addEventListener('input', () => {
    state.search = elements.searchInput.value;
    void renderStats();
  });

  elements.exportBtn.addEventListener('click', () => {
    void handleExport();
  });

  elements.importBtn.addEventListener('click', () => {
    elements.importFile.click();
  });

  elements.importFile.addEventListener('change', () => {
    void handleImport();
  });

  elements.clearBtn.addEventListener('click', () => {
    void handleClear();
  });

  elements.limitForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void handleAddLimit();
  });
}

async function renderAll() {
  await Promise.all([renderStats(), renderLimits()]);
}

async function renderStats() {
  setActivePeriod();
  elements.customDateInput.value = state.customDate;
  elements.dateField.classList.toggle('visible', state.period === PERIODS.customDate);

  try {
    const stats = await getStats(state.period, {
      search: state.search,
      dateKey: state.customDate
    });
    elements.totalTime.textContent = formatDuration(stats.totalMs);
    elements.domainCount.textContent = String(stats.domains.length);
    elements.pageCount.textContent = String(stats.pages.length);
    renderDomainTable(stats.domains);
    renderPageTable(stats.pages);
  } catch (error) {
    console.error('WebTime dashboard render failed:', error);
    showStatus(t('errorGeneric'));
  }
}

async function renderLimits() {
  const limits = await getLimits();
  elements.limitsTableBody.replaceChildren();

  if (!limits.length) {
    elements.limitsTableBody.append(createEmptyRow(5));
    return;
  }

  for (const limit of limits) {
    const row = document.createElement('tr');
    row.append(
      cell(limit.domain),
      cell(formatDuration(limit.limitMs)),
      cell(periodLabel(limit.period)),
      cell(actionLabel(limit.action)),
      createLimitActionsCell(limit)
    );
    elements.limitsTableBody.append(row);
  }
}

function renderDomainTable(domains) {
  elements.domainTableBody.replaceChildren();
  if (!domains.length) {
    elements.domainTableBody.append(createEmptyRow(3));
    return;
  }

  for (const domain of domains) {
    const row = document.createElement('tr');
    row.append(
      cell(domain.domain),
      cell(formatDuration(domain.totalMs), 'time-cell'),
      cell(formatDateTime(domain.lastVisit), 'muted')
    );
    elements.domainTableBody.append(row);
  }
}

function renderPageTable(pages) {
  elements.pageTableBody.replaceChildren();
  if (!pages.length) {
    elements.pageTableBody.append(createEmptyRow(5));
    return;
  }

  for (const page of pages) {
    const row = document.createElement('tr');
    row.append(
      cell(page.title || t('unknownTitle')),
      linkCell(page.url),
      cell(page.domain),
      cell(formatDuration(page.totalMs), 'time-cell'),
      cell(formatDateTime(page.lastVisit), 'muted')
    );
    elements.pageTableBody.append(row);
  }
}

function linkCell(url) {
  const td = document.createElement('td');
  const anchor = document.createElement('a');
  anchor.className = 'url-link';
  anchor.href = url;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.textContent = url;
  anchor.title = url;
  td.append(anchor);
  return td;
}

async function handleAddLimit() {
  const domain = normalizeDomain(elements.limitDomain.value);
  const amount = Number(elements.limitAmount.value);
  const unit = elements.limitUnit.value;

  if (!domain || !amount || amount <= 0) {
    showStatus(t('limitValidationError'));
    return;
  }

  const limitMs = amount * (unit === 'hours' ? 60 * 60 * 1000 : 60 * 1000);
  await saveLimit({
    id: crypto.randomUUID?.() || `limit-${Date.now()}`,
    domain,
    limitMs,
    period: elements.limitPeriod.value || LIMIT_PERIODS.day,
    action: elements.limitAction.value || LIMIT_ACTIONS.notify,
    enabled: true
  });

  elements.limitForm.reset();
  elements.limitAmount.value = '60';
  showStatus(t('limitSaved'));
  await renderLimits();

  chrome.runtime.sendMessage({ type: 'recheckTracking' });
}

async function handleExport() {
  try {
    const payload = await exportData();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `webtime-export-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    showStatus(t('exportDone'));
  } catch (error) {
    console.error('WebTime export failed:', error);
    showStatus(t('exportError'));
  }
}

async function handleImport() {
  const file = elements.importFile.files?.[0];
  elements.importFile.value = '';

  if (!file) {
    return;
  }

  if (!window.confirm(t('confirmImport'))) {
    return;
  }

  try {
    const text = await file.text();
    await importData(JSON.parse(text), { replace: true });
    showStatus(t('importDone'));
    await renderAll();
    chrome.runtime.sendMessage({ type: 'recheckTracking' });
  } catch (error) {
    console.error('WebTime import failed:', error);
    showStatus(t('importError'));
  }
}

async function handleClear() {
  if (!window.confirm(t('confirmClear'))) {
    return;
  }

  await clearStatistics();
  showStatus(t('statsCleared'));
  await renderStats();
  chrome.runtime.sendMessage({ type: 'recheckTracking' });
}

function createLimitActionsCell(limit) {
  const td = document.createElement('td');
  const wrapper = document.createElement('div');
  wrapper.className = 'row-actions';

  if (limit.action === LIMIT_ACTIONS.block && !state.strictModeEnabled) {
    const bypass = document.createElement('button');
    bypass.type = 'button';
    bypass.textContent = t('temporaryAllow');
    bypass.addEventListener('click', async () => {
      await setBypass(limit.domain, Date.now() + TEMP_BYPASS_MS);
      showStatus(t('bypassSaved'));
      chrome.runtime.sendMessage({ type: 'recheckTracking' });
    });
    wrapper.append(bypass);
  }

  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'danger';
  remove.textContent = t('delete');
  remove.addEventListener('click', async () => {
    await deleteLimit(limit.id);
    showStatus(t('limitDeleted'));
    await renderLimits();
    chrome.runtime.sendMessage({ type: 'recheckTracking' });
  });

  wrapper.append(remove);
  td.append(wrapper);
  return td;
}

function createEmptyRow(colspan) {
  const row = document.createElement('tr');
  row.className = 'empty-row';
  const td = document.createElement('td');
  td.colSpan = colspan;
  td.textContent = t('noData');
  row.append(td);
  return row;
}

function cell(text, className = '') {
  const td = document.createElement('td');
  td.textContent = text;
  if (className) {
    td.className = className;
  }
  return td;
}

function setActivePeriod() {
  for (const button of elements.periodButtons) {
    button.classList.toggle('active', button.dataset.period === state.period);
  }
}

function actionLabel(action) {
  const map = {
    [LIMIT_ACTIONS.notify]: 'actionNotify',
    [LIMIT_ACTIONS.warn]: 'actionWarn',
    [LIMIT_ACTIONS.block]: 'actionBlock'
  };
  return t(map[action] || 'actionNotify');
}

function showStatus(message) {
  elements.statusMessage.textContent = message;
  window.clearTimeout(showStatus.timer);
  showStatus.timer = window.setTimeout(() => {
    elements.statusMessage.textContent = '';
  }, 4000);
}

function recheckTracking() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'recheckTracking' }, () => resolve());
  });
}
