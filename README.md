# WebTime

WebTime is a Manifest V3 extension for Google Chrome / Chromium that tracks how much time you spend on domains and individual pages. Everything is stored locally in the browser profile. The extension does not use external servers, analytics, or remote databases.

## Installation

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked**.
4. Select this folder: `C:\Users\qazym\WebTime`.
5. Pin WebTime from the extensions menu if you want quick access to the popup.

## How To Check Tracking

1. Open any normal `http://` or `https://` page, for example `https://github.com`.
2. Keep the tab active and the browser window focused for at least one minute.
3. Open the WebTime popup. The domain should appear in the list.
4. Click the domain in the popup to expand tracked pages.
5. Use the period buttons or **Date** to inspect a specific day.
6. Open the dashboard from the chart button to see the domain and page tables. The gear button opens popup settings.

Tracking pauses when the browser window loses focus, the active tab changes, the URL changes, the tab closes, or Chrome reports the user as idle for 60 seconds. Chrome/system pages such as `chrome://extensions` are ignored.

WebTime starts tracking from page/navigation events, not from opening the popup. A small content script only signals that a normal `http://` or `https://` page is visible and sends a lightweight heartbeat while it stays visible; the background worker still verifies that the tab is active and the browser window is focused before counting time or sending limit notifications.

## Dashboard

The dashboard supports period filters, a specific date picker, search by domain or URL, clickable page URLs, JSON export/import, clearing statistics, and time-limit settings. Language and strict mode are selected from the popup settings page. Language can be left on **Automatic** or manually set to English, Russian, Portuguese, Spanish, Italian, German, or French.

## Time Limits

Open the dashboard and use **Time limits**:

1. Enter a domain, for example `youtube.com`.
2. Enter an amount and select minutes or hours.
3. Select a period: day, week, or month.
4. Select an action:
   - **Notify only**: sends one notification per limit period.
   - **Warn on open**: redirects the tab to WebTime's local warning page after the limit is exceeded. The user can continue to the site; continuing hides the warning for 15 minutes or until the limit resets.
   - **Block site**: redirects the tab to WebTime's local block page after the limit is exceeded.

The warning page shows the domain, configured limit, time already spent, reset time, a settings button, and a **Continue to site** button.

The block page shows the blocked domain, configured limit, time already spent, reset time, a settings button, and, when strict mode is off, a temporary 15-minute bypass button.

Strict mode is enabled by default. While strict mode is on, the temporary bypass button is hidden and bypass records are ignored. After strict mode is disabled in settings, the bypass button is shown only for limits that use **Block site**. It disables blocking for that domain for 15 minutes without deleting the limit or resetting tracked time.

## Notifications

WebTime uses `chrome.notifications`. A notification is sent once per limit period for each limit. For example, a daily limit can notify once today and then again after the next daily reset.

To test quickly:

1. Add a 1-minute daily limit for the current domain.
2. Keep the tab active and focused for more than one minute.
3. Wait for the next tracking tick or switch tabs. A notification should appear.

## Local Storage

The extension uses IndexedDB (`WebTimeDB`) for statistics because it handles many page records more reliably than a single large `chrome.storage.local` object. `chrome.storage.local` is only used for small UI preferences such as the selected language.

Main stores:

- `domains`: total time per normalized domain.
- `pages`: total time per full normalized URL, including query string and excluding hash.
- `domainDays`: daily domain aggregates for day/week/month filters.
- `pageDays`: daily page aggregates for day/week/month filters.
- `limits`: configured domain limits.
- `notifications`: markers that prevent repeated notifications and warning pages in the same short window.
- `bypasses`: temporary per-domain block bypasses.
- `meta`: small internal state for the active tracking session.

Export and import are available in the dashboard as JSON. Import replaces the current WebTime data.

## Files

- `manifest.json`: Manifest V3 configuration, permissions, popup, options page, and background service worker.
- `background/service-worker.js`: Chrome event listeners.
- `background/tracker.js`: active-tab, focus, URL-change, idle, and alarm-based tracking logic.
- `background/limits.js`: limit checks, notifications, blocking redirects, and temporary bypasses.
- `content/page-signal.js`: wakes the background worker when a normal page becomes visible.
- `shared/storage.js`: IndexedDB schema and data access.
- `shared/time.js`: period ranges, reset times, and duration formatting.
- `shared/url.js`: URL/domain normalization and system-page filtering.
- `shared/i18n.js`: helper for `chrome.i18n`.
- `shared/limit-markers.js`: warning acknowledgement marker helpers.
- `popup/*`: compact popup with total time, period filter, domains, and page expansion.
- `options/*`: dashboard, search, tables, import/export, clearing, and limit settings.
- `warning/*`: local warning page shown for exceeded warn-on-open limits.
- `blocked/*`: local block page shown when a blocking limit is exceeded.
- `_locales/*/messages.json`: translations for English, Russian, Portuguese, Spanish, Italian, German, and French.
- `assets/icons/*`: extension PNG icons.

## Privacy

WebTime only asks for permissions needed to read active tab URLs/titles, detect focus/idle state, store local data, schedule tracking ticks, observe navigation, and show notifications. No tracked data leaves the local browser profile.

See [PRIVACY.md](PRIVACY.md) for the public privacy policy text and [STORE_LISTING.md](STORE_LISTING.md) for Chrome Web Store listing notes, permission justifications, privacy-practices wording, and the pre-submission checklist.

## Publishing Notes

Before publishing publicly:

1. Review the icons in `assets/icons/` and replace them only if you want different branding.
2. Publish `PRIVACY.md` at a stable public URL and use that URL in the Chrome Web Store dashboard.
3. Fill the Chrome Web Store privacy practices form consistently with `STORE_LISTING.md`.
4. Add a license file if the GitHub repository should be open source. A public repository without a license is visible, but it is not clearly open-source licensed.
5. Test the uploaded ZIP in a clean Chrome profile.
