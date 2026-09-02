# Changelog

All notable changes to Snapnatic are documented here.

## 1.0.0 – 2026-09-02

Initial release.

- One-click full-page screenshots via the toolbar icon or `Alt+Shift+S`
- PNG (lossless, default) and JPG with adjustable quality
- Save to Chrome's download folder, a subfolder of it, or ask every time
- File names from a pattern with `{slug}`, `{host}`, `{path}`, `{title}`, `{date}`, `{time}`, `{timestamp}`
- Safe file names: lowercase ASCII slugs, transliterated umlauts, no reserved names
- Handles sticky headers, fixed elements, fixed backgrounds, lazy-loaded content and scrollbars
- Very tall pages are split into multiple parts instead of failing
- No network access, no tracking, no dependencies
