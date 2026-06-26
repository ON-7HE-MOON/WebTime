# WebTime Privacy Policy

Last updated: 2026-06-25

WebTime is a local-first browser extension for personal time tracking. It measures how much time the user spends on active websites and pages so the user can review statistics and configure local time limits.

## Data WebTime Handles

WebTime stores the following data locally in the user's Chrome/Chromium browser profile:

- Page URL, normalized domain, page title, visit timestamps, total time, and daily aggregates.
- User-created time limits, notification markers, temporary bypass records, selected language, and strict mode preference.
- Imported/exported JSON data only when the user explicitly uses the dashboard import/export actions.

WebTime does not intentionally collect page contents, form fields, passwords, payment information, cookies, authentication tokens, precise location, or contacts.

URLs and page titles can still contain sensitive personal information depending on the sites the user visits. WebTime treats this as private browsing activity and keeps it local.

## Local Storage

Statistics are stored in IndexedDB (`WebTimeDB`) inside the local browser profile. Small preferences are stored in `chrome.storage.local`.

WebTime does not send tracked browsing data to any server. WebTime does not use analytics, advertising SDKs, remote databases, account systems, or third-party tracking.

## Permissions

WebTime requests only the permissions needed for its single purpose:

- `storage`: save local preferences.
- `idle`: pause tracking when the user is inactive.
- `notifications`: show limit-exceeded notifications.
- `alarms`: periodically commit active tracking time while the service worker is running.
- `webNavigation`: detect page navigations and single-page-app URL changes.
- `http://*/*` and `https://*/*` host access: track normal web pages, read the active tab URL/title for local statistics, and show the local block page when a configured limit is exceeded.

WebTime ignores browser/system pages such as `chrome://` pages.

## Data Sharing

WebTime does not sell, rent, transfer, or share user data with third parties. No humans read user data through WebTime unless the user chooses to share an exported JSON file outside the extension.

The use of information received from Google APIs will adhere to the Chrome Web Store User Data Policy, including the Limited Use requirements.

## User Controls

The user can:

- Review local statistics in the popup and dashboard.
- Export or import local JSON data.
- Clear statistics from the dashboard.
- Configure, disable, or delete local time limits.
- Select the interface language or use automatic browser-language detection.

## Security Notes

WebTime keeps data inside the browser profile and does not transmit it. The user is responsible for protecting their device, Chrome profile, browser backups, and any exported JSON files.

## Contact

For privacy or security questions, use the support channel listed on the public GitHub repository or Chrome Web Store listing for WebTime.
