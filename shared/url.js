export function isTrackableUrl(rawUrl) {
  if (!rawUrl) {
    return false;
  }

  try {
    const url = new URL(rawUrl);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch (_error) {
    return false;
  }
}

export function normalizeUrl(rawUrl) {
  const url = new URL(rawUrl);
  url.hash = '';
  return url.href;
}

export function normalizeDomain(rawUrlOrDomain) {
  if (!rawUrlOrDomain) {
    return '';
  }

  try {
    const url = rawUrlOrDomain.includes('://')
      ? new URL(rawUrlOrDomain)
      : new URL(`https://${rawUrlOrDomain}`);
    return normalizeHostname(url.hostname);
  } catch (_error) {
    return normalizeHostname(rawUrlOrDomain.split('/')[0]);
  }
}

export function normalizeHostname(hostname) {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^www\./, '');
}

export function getPageIdentity(rawUrl, title = '') {
  if (!isTrackableUrl(rawUrl)) {
    return null;
  }

  const url = normalizeUrl(rawUrl);
  return {
    url,
    domain: normalizeDomain(url),
    title: title?.trim() || url
  };
}
