const fallbackMessages = {
  appName: 'WebTime',
  languageAuto: 'Automatic',
  unknownTitle: 'Untitled page',
  noData: 'No data yet',
  errorGeneric: 'Something went wrong.'
};

export const LANGUAGE_AUTO = 'auto';
export const SUPPORTED_LANGUAGES = Object.freeze([
  { code: LANGUAGE_AUTO, labelKey: 'languageAuto' },
  { code: 'en', labelKey: 'languageEnglish' },
  { code: 'ru', labelKey: 'languageRussian' },
  { code: 'pt', labelKey: 'languagePortuguese' },
  { code: 'es', labelKey: 'languageSpanish' },
  { code: 'it', labelKey: 'languageItalian' },
  { code: 'de', labelKey: 'languageGerman' },
  { code: 'fr', labelKey: 'languageFrench' }
]);

const LANGUAGE_STORAGE_KEY = 'webtimeLanguage';
const supportedCodes = new Set(SUPPORTED_LANGUAGES.map((language) => language.code));
const messageCache = new Map();

let activeLanguage = 'en';
let activeMessages = null;
let initPromise = null;

export async function initI18n() {
  initPromise ||= initializeMessages();
  return initPromise;
}

export async function getLanguagePreference() {
  return new Promise((resolve) => {
    if (!chrome.storage?.local) {
      resolve(LANGUAGE_AUTO);
      return;
    }

    chrome.storage.local.get({ [LANGUAGE_STORAGE_KEY]: LANGUAGE_AUTO }, (result) => {
      if (chrome.runtime.lastError) {
        resolve(LANGUAGE_AUTO);
        return;
      }
      resolve(result[LANGUAGE_STORAGE_KEY] || LANGUAGE_AUTO);
    });
  });
}

export async function setLanguagePreference(language) {
  const nextLanguage = supportedCodes.has(language) ? language : LANGUAGE_AUTO;

  await new Promise((resolve) => {
    if (!chrome.storage?.local) {
      resolve();
      return;
    }

    chrome.storage.local.set({ [LANGUAGE_STORAGE_KEY]: nextLanguage }, () => resolve());
  });

  initPromise = null;
  await initI18n();
}

export function getEffectiveLanguage() {
  return activeLanguage;
}

export function t(key, substitutions) {
  const customMessage = activeMessages?.[key]?.message;
  if (customMessage) {
    return applySubstitutions(customMessage, substitutions);
  }

  try {
    const value = chrome.i18n.getMessage(key, substitutions);
    return value || fallbackMessages[key] || key;
  } catch (_error) {
    return fallbackMessages[key] || key;
  }
}

export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((node) => {
    node.textContent = t(node.dataset.i18n);
  });

  root.querySelectorAll('[data-i18n-placeholder]').forEach((node) => {
    node.setAttribute('placeholder', t(node.dataset.i18nPlaceholder));
  });

  root.querySelectorAll('[data-i18n-title]').forEach((node) => {
    node.setAttribute('title', t(node.dataset.i18nTitle));
  });

  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = activeLanguage;
  }
}

async function initializeMessages() {
  const preference = await getLanguagePreference();
  activeLanguage = resolveLanguage(preference);
  activeMessages = await loadMessages(activeLanguage);
}

function resolveLanguage(preference) {
  if (preference !== LANGUAGE_AUTO && supportedCodes.has(preference)) {
    return preference;
  }

  const browserLanguage = chrome.i18n.getUILanguage?.().slice(0, 2).toLowerCase() || 'en';
  return supportedCodes.has(browserLanguage) ? browserLanguage : 'en';
}

async function loadMessages(language) {
  if (messageCache.has(language)) {
    return messageCache.get(language);
  }

  try {
    const response = await fetch(chrome.runtime.getURL(`_locales/${language}/messages.json`));
    if (!response.ok) {
      throw new Error(`Could not load ${language} messages.`);
    }

    const messages = await response.json();
    messageCache.set(language, messages);
    return messages;
  } catch (error) {
    console.warn('WebTime i18n fallback:', error);
    if (language !== 'en') {
      return loadMessages('en');
    }
    return {};
  }
}

function applySubstitutions(message, substitutions) {
  const values = Array.isArray(substitutions)
    ? substitutions
    : substitutions === undefined
      ? []
      : [substitutions];

  return values.reduce((text, value, index) => (
    text.replaceAll(`$${index + 1}`, String(value))
  ), message);
}
