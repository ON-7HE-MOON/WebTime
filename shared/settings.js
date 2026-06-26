export const SETTINGS_KEYS = Object.freeze({
  strictMode: 'webtimeStrictMode'
});

export async function getStrictModeEnabled() {
  return getLocalSetting(SETTINGS_KEYS.strictMode, true);
}

export async function setStrictModeEnabled(enabled) {
  await setLocalSetting(SETTINGS_KEYS.strictMode, Boolean(enabled));
}

function getLocalSetting(key, defaultValue) {
  return new Promise((resolve) => {
    if (!chrome.storage?.local) {
      resolve(defaultValue);
      return;
    }

    chrome.storage.local.get({ [key]: defaultValue }, (result) => {
      if (chrome.runtime.lastError) {
        resolve(defaultValue);
        return;
      }
      resolve(result[key]);
    });
  });
}

function setLocalSetting(key, value) {
  return new Promise((resolve) => {
    if (!chrome.storage?.local) {
      resolve();
      return;
    }

    chrome.storage.local.set({ [key]: value }, () => resolve());
  });
}
