import { getWarningMarkerId, getWarningSnoozeUntil } from '../shared/limit-markers.js';
import { applyI18n, initI18n, t } from '../shared/i18n.js';
import { getDomainUsage, getLimit, saveNotificationMarker } from '../shared/storage.js';
import {
  formatDateTime,
  formatDuration,
  getLimitPeriodBucket,
  getNextResetTime,
  periodLabel
} from '../shared/time.js';
import { isTrackableUrl, normalizeDomain } from '../shared/url.js';

const params = new URLSearchParams(location.search);
const domain = normalizeDomain(params.get('domain') || '');
const limitId = params.get('limitId');
const target = params.get('target') || '';

let currentLimit = null;
let currentPeriodId = null;
let currentResetAt = null;

const elements = {
  domainValue: document.getElementById('domainValue'),
  limitValue: document.getElementById('limitValue'),
  spentValue: document.getElementById('spentValue'),
  resetValue: document.getElementById('resetValue'),
  continueBtn: document.getElementById('continueBtn'),
  settingsBtn: document.getElementById('settingsBtn'),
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

  elements.continueBtn.addEventListener('click', () => {
    void continueToTarget();
  });
}

async function render() {
  elements.domainValue.textContent = domain || '-';
  elements.continueBtn.disabled = true;

  if (!domain || !limitId || !isTrackableUrl(target)) {
    elements.statusMessage.textContent = t('invalidWarningPage');
    return;
  }

  const limit = await getLimit(limitId);
  if (!limit) {
    elements.statusMessage.textContent = t('limitNotFound');
    return;
  }

  currentLimit = limit;
  currentPeriodId = getLimitPeriodBucket(limit.period);
  currentResetAt = getNextResetTime(limit.period);

  const usage = await getDomainUsage(domain, limit.period);

  elements.limitValue.textContent = `${formatDuration(limit.limitMs)} / ${periodLabel(limit.period)}`;
  elements.spentValue.textContent = formatDuration(usage);
  elements.resetValue.textContent = formatDateTime(currentResetAt);
  elements.continueBtn.disabled = false;
}

async function continueToTarget() {
  if (!currentLimit || !currentPeriodId || !isTrackableUrl(target)) {
    elements.statusMessage.textContent = t('invalidWarningPage');
    return;
  }

  const markerId = getWarningMarkerId(currentLimit.id, currentPeriodId);
  const until = getWarningSnoozeUntil(currentResetAt);

  await saveNotificationMarker({
    id: markerId,
    type: 'warningAcknowledged',
    limitId: currentLimit.id,
    domain,
    periodId: currentPeriodId,
    until,
    sentAt: Date.now()
  });

  location.replace(target);
}
