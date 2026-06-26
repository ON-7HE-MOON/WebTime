import { TEMP_BYPASS_MS } from '../shared/constants.js';
import { applyI18n, initI18n, t } from '../shared/i18n.js';
import { getStrictModeEnabled } from '../shared/settings.js';
import { getLimit, getDomainUsage, setBypass } from '../shared/storage.js';
import { formatDateTime, formatDuration, getNextResetTime, periodLabel } from '../shared/time.js';
import { isTrackableUrl, normalizeDomain } from '../shared/url.js';

const params = new URLSearchParams(location.search);
const domain = normalizeDomain(params.get('domain') || '');
const limitId = params.get('limitId');
const target = params.get('target') || '';

const elements = {
  domainValue: document.getElementById('domainValue'),
  limitValue: document.getElementById('limitValue'),
  spentValue: document.getElementById('spentValue'),
  resetValue: document.getElementById('resetValue'),
  settingsBtn: document.getElementById('settingsBtn'),
  bypassBtn: document.getElementById('bypassBtn'),
  strictModeNote: document.getElementById('strictModeNote'),
  statusMessage: document.getElementById('statusMessage')
};

void main();

async function main() {
  await initI18n();
  applyI18n();
  bindEvents();
  await render();
}

function bindEvents() {
  elements.settingsBtn.addEventListener('click', () => {
    chrome.runtime.openOptionsPage();
  });

  elements.bypassBtn.addEventListener('click', async () => {
    if (!domain) {
      return;
    }

    await setBypass(domain, Date.now() + TEMP_BYPASS_MS);
    elements.statusMessage.textContent = t('bypassSaved');

    if (isTrackableUrl(target)) {
      location.href = target;
    }
  });
}

async function render() {
  elements.domainValue.textContent = domain || '-';

  if (!domain || !limitId) {
    elements.statusMessage.textContent = t('invalidBlockedPage');
    return;
  }

  const limit = await getLimit(limitId);
  if (!limit) {
    elements.statusMessage.textContent = t('limitNotFound');
    return;
  }

  const usage = await getDomainUsage(domain, limit.period);
  const resetAt = getNextResetTime(limit.period);
  const strictModeEnabled = await getStrictModeEnabled();

  elements.limitValue.textContent = `${formatDuration(limit.limitMs)} / ${periodLabel(limit.period)}`;
  elements.spentValue.textContent = formatDuration(usage);
  elements.resetValue.textContent = formatDateTime(resetAt);
  elements.bypassBtn.hidden = strictModeEnabled;
  elements.strictModeNote.classList.toggle('visible', strictModeEnabled);
}
