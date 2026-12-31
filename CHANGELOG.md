# Changelog

All notable changes to Glaia are documented in this file.

The format is inspired by [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and
[Semantic Versioning](https://semver.org/).

Changes in progress go under `## [Unreleased]`: a distribution build moves them
into the new version.

## [Unreleased]

## [0.2.3] - 2026-12-30

- Added an MCP server for AI assistants such as Claude, Codex and Gemini CLI. In Settings → AI assistants you choose whether an assistant on your computer may read the provider catalog, or also add, change, order and show providers, and you copy a ready-made configuration. It is off by default, opens no port and never gives out pages, conversations, cookies or sign-ins.
- Fixed: editing an imported provider no longer drops the settings the form does not show, such as its home page, allowed sites and custom user agent.
- Fixed: two copies of Glaia open at the same time no longer overwrite each other's changes to the catalog.
- Fixed: when the catalog file is damaged, even in one entry, Glaia keeps it aside, in the same folder, before saving a new one.
- Fixed: a new address or permission given to the provider on screen counts at once. Before, it waited until you opened another provider.
- Added: when a provider does not load, Glaia says why in place of an empty page, and offers to try again or to open the site in your browser.
- Changed: removing a provider and clearing its local data now ask for confirmation in a Glaia dialog that names the provider and says what is lost.
- Changed: provider details lead with Edit, keep the destructive actions apart and always show the current data.
- Changed: larger labels and hints, no text below 12 px, and form fields in the same typeface as the rest of the app.
- Removed: the "Enabled" switch of a provider, which had no effect.
- Fixed: a page you stop or leave while it loads is no longer reported as an error.
- Fixed: Glaia no longer stays on its start-up screen when the system is slow to draw the window, for example with a locked screen.
- Fixed: the update reminder points to the right download when Glaia, installed from the deb or the rpm, was opened by another app that runs from an AppImage.
- Linux: the AppImage opens without FUSE 2, and on Ubuntu 24.04 and later the deb keeps the isolation of web pages on by installing an AppArmor profile.
- Linux: the packages declare every system library they use, add Glaia to software centers with a description in English and Italian, carry the full license and icons in the standard sizes.
- Linux: upgrading the rpm keeps the command. Removing the rpm no longer leaves its empty folders behind.
- The program and its command are now called `glaia` instead of `glaia-desktop`, on Linux and Windows. The new package replaces the installed version as usual; settings and data stay where they are. An icon pinned to the panel or taskbar has to be pinned again. On macOS the app is now `Glaia.app`: after updating, delete the old `glaia-desktop` from Applications.

## [0.2.2] - 2026-12-08

- Added a monthly invitation to support Glaia: it appears the first time you open the app in a new month (never at the first start after installing), closes with "Not now", ✕ or Esc, and suggests amounts on PayPal. It cannot be turned off and limits no feature.
- Added the "Support Glaia" button to the About window.
- Improved the errors of the provider form: each error appears under its own field and the cursor goes to the first one to correct; an identifier already in use is reported before saving.
- Status messages now appear in the sidebar, stay visible even with a provider open, pause under the pointer and can be closed.
- Navigation bar: a single Tab to enter it, then arrows, Home and End; drawn icons in place of text symbols.
- Added your own order for the providers: drag them in the sidebar, press Alt+Up or Alt+Down, or use "Move up" and "Move down" in the details. The order is kept after a restart and in the export.
- Added the shortcuts Ctrl+1…9 (Cmd+1…9 on macOS) to open the first nine providers, even with the focus inside the provider's page.
- Added the quick switcher: Ctrl+K (Cmd+K on macOS) opens a search among the providers, even with the focus inside the provider's page; arrows, Enter and Esc.
- Added an update reminder: when the version in use is more than six months old, Glaia explains how to update it on your system, at most once every six months. Nothing is checked online; the releases page opens only when you ask.
- Accessibility (WCAG 2.2 AA review): corrected contrast for secondary text, field borders, focus in the light theme, primary buttons in the dark theme and scroll bars; dialogs keep the focus inside and give it back when they close; F6 moves the focus between interface and provider; the document language follows the one you choose; the system setting "reduce motion" is respected.
- Zoom extended to 175% and 200% (WCAG 2.2, criterion 1.4.4), also from the menu and shortcuts; Ctrl+= zooms in like Ctrl++.
- README rewritten in a more direct way, with a section on supporting the project.

## [0.2.1] - 2026-09-10

- Fixed `npm run dist` on Linux: it produces DEB, RPM and AppImage in the same version.
- Added automatic certification of the three packages, with checks of their structure, start-up and data migration from earlier releases.
- Fixed the launcher and the uninstall script during updates, the Linux dependencies, the bundled AGPL license and the icon of the portable AppImage.
- Updated CI to upload every Linux format and the certification reports.

## [0.2.0] - 2026-09-10

- Added a global zoom that is remembered, at 25%, 50%, 75%, 100%, 125% and 150%, kept in step between interface, providers, menu and shortcuts.
- The window adapts to the usable area of the monitor, with a responsive layout from 800×600 to 3840×2160 and scrollable dialogs and panels.
- Provider names and URLs are no longer cut off: the full text wraps or can be scrolled, even when it is long.
- Fixed the position of the provider view with zoom and resizing; providers stay covered while a dialog opens.
- Added E2E tests on 42 combinations of resolution and zoom, Italian and English texts, persistence, navigation and copy and paste regressions; test data is isolated.
- Fixed the Linux/Windows/macOS pipeline: upload of the versioned binary actually produced, file check, Actions updated to the Node 24 runtime and test commands compatible with Node 22.

## [0.1.3] - 2026-08-30

- Maintenance release, now with fully documented support

## [0.1.2] - 2026-08-30

- Maintenance release with support for copy-paste functions

## [0.1.1] - 2026-08-30

- First release in the versioned packaging pipeline.
