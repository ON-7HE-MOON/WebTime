import { PERIODS } from '../shared/constants.js';
import { applyI18n, getLanguagePreference, initI18n, setLanguagePreference, t } from '../shared/i18n.js';
import { getStrictModeEnabled, setStrictModeEnabled } from '../shared/settings.js';
import { getStats } from '../shared/storage.js';
import { dateKeyFromDate, formatDuration, periodLabel } from '../shared/time.js';

const state = {
  view: 'stats',
  period: PERIODS.today,
  customDate: dateKeyFromDate(new Date()),
  expandedDomains: new Set()
};

const elements = {
  periodLabel: document.getElementById('periodLabel'),
  totalTime: document.getElementById('totalTime'),
  domainList: document.getElementById('domainList'),
  openDashboard: document.getElementById('openDashboard'),
  openPopupSettings: document.getElementById('openPopupSettings'),
  statsView: document.getElementById('statsView'),
  settingsView: document.getElementById('settingsView'),
  dateFilter: document.getElementById('dateFilter'),
  customDateInput: document.getElementById('customDateInput'),
  languageSelect: document.getElementById('languageSelect'),
  strictModeToggle: document.getElementById('strictModeToggle'),
  popupStatus: document.getElementById('popupStatus'),
  periodButtons: [...document.querySelectorAll('[data-period]')]
};

void main();

async function main() {
  await initI18n();
  applyI18n();
  elements.customDateInput.value = state.customDate;
  elements.languageSelect.value = await getLanguagePreference();
  elements.strictModeToggle.checked = await getStrictModeEnabled();
  await recheckTracking();
  bindEvents();
  await render();
}

function bindEvents() {
  elements.openDashboard.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  elements.openPopupSettings.addEventListener('click', () => {
    state.view = state.view === 'settings' ? 'stats' : 'settings';
    void render();
  });

  elements.languageSelect.addEventListener('change', async () => {
    await setLanguagePreference(elements.languageSelect.value);
    applyI18n();
    showPopupStatus(t('languageSaved'));
    await render();
  });

  elements.strictModeToggle.addEventListener('change', async () => {
    await setStrictModeEnabled(elements.strictModeToggle.checked);
    showPopupStatus(t('strictModeSaved'));
    await recheckTracking();
  });

  for (const button of elements.periodButtons) {
    button.addEventListener('click', () => {
      state.period = button.dataset.period;
      void render();
    });
  }

  elements.customDateInput.addEventListener('change', () => {
    state.customDate = elements.customDateInput.value || dateKeyFromDate(new Date());
    state.period = PERIODS.customDate;
    void render();
  });
}

async function render() {
  renderView();
  setActivePeriod();
  elements.customDateInput.value = state.customDate;
  elements.dateFilter.classList.toggle('visible', state.period === PERIODS.customDate);
  elements.periodLabel.textContent = state.view === 'settings'
    ? t('settingsTitle')
    : periodLabel(state.period, { dateKey: state.customDate });

  try {
    const stats = await getStats(state.period, { dateKey: state.customDate });
    elements.totalTime.textContent = formatDuration(stats.totalMs);
    renderDomains(stats);
  } catch (error) {
    console.error('WebTime popup render failed:', error);
    elements.domainList.replaceChildren(createEmptyState(t('errorGeneric')));
  }
}

function renderView() {
  const isSettings = state.view === 'settings';
  elements.statsView.classList.toggle('active', !isSettings);
  elements.settingsView.classList.toggle('active', isSettings);
  elements.openPopupSettings.classList.toggle('active', isSettings);
}

function setActivePeriod() {
  for (const button of elements.periodButtons) {
    button.classList.toggle('active', button.dataset.period === state.period);
  }
}

function renderDomains(stats) {
  elements.domainList.replaceChildren();

  if (!stats.domains.length) {
    elements.domainList.append(createEmptyState());
    return;
  }

  for (const domain of stats.domains) {
    const item = document.createElement('article');
    item.className = 'domain-item';
    item.classList.toggle('expanded', state.expandedDomains.has(domain.domain));

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'domain-row';

    const chevron = document.createElement('span');
    chevron.className = 'chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.textContent = '>';

    const domainName = document.createElement('span');
    domainName.className = 'domain-name';
    domainName.textContent = domain.domain;

    const timeValue = document.createElement('span');
    timeValue.className = 'time-value';
    timeValue.textContent = formatDuration(domain.totalMs);

    button.append(chevron, domainName, timeValue);
    button.addEventListener('click', () => toggleDomain(domain.domain));

    const pages = document.createElement('div');
    pages.className = 'page-list';
    const domainPages = stats.pagesByDomain[domain.domain] || [];

    if (!domainPages.length) {
      const empty = document.createElement('div');
      empty.className = 'page-row page-url';
      empty.textContent = t('noPages');
      pages.append(empty);
    } else {
      for (const page of domainPages) {
        pages.append(createPageRow(page));
      }
    }

    item.append(button, pages);
    elements.domainList.append(item);
  }
}

function createPageRow(page) {
  const row = document.createElement('div');
  row.className = 'page-row';

  const title = document.createElement('div');
  title.className = 'page-title';
  title.textContent = page.title || t('unknownTitle');

  const url = document.createElement('div');
  url.className = 'page-url';
  url.textContent = page.url;
  url.title = page.url;

  const time = document.createElement('div');
  time.className = 'page-time';
  time.textContent = formatDuration(page.totalMs);

  row.append(title, url, time);
  return row;
}

function createEmptyState(message = t('noData')) {
  const empty = document.createElement('div');
  empty.className = 'empty-state';
  empty.textContent = message;
  return empty;
}

function toggleDomain(domain) {
  if (state.expandedDomains.has(domain)) {
    state.expandedDomains.delete(domain);
  } else {
    state.expandedDomains.add(domain);
  }

  void render();
}

function recheckTracking() {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage({ type: 'recheckTracking' }, () => resolve());
  });
}

function showPopupStatus(message) {
  elements.popupStatus.textContent = message;
  window.clearTimeout(showPopupStatus.timer);
  showPopupStatus.timer = window.setTimeout(() => {
    elements.popupStatus.textContent = '';
  }, 3000);
}
