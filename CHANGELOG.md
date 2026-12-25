# Changelog

All notable changes to Snapnatic are documented here.

## 1.2.0 – 2026-12-25

- Snapnatic now runs in Firefox, too (140 or newer, desktop)
- The settings page and all messages speak of "the browser" instead of Chrome, in every language
- Fixed: at fractional display scales or zoom levels, such as 150 %, tall pages could come out a few pixels too tall, with slightly misplaced seams

## 1.1.2 – 2026-11-30

- Plain spaces instead of no-break spaces in the French, Arabic and Persian texts

## 1.1.1 – 2026-11-30

- Spanish for Latin America is now its own translation, so the Chrome Web Store listing there is in Spanish throughout instead of falling back to English text

## 1.1.0 – 2026-11-27

- Translated into 30 languages: Amharic, Arabic, Bengali, Chinese (Simplified and Traditional), English, Filipino, French, German, Gujarati, Hindi, Indonesian, Italian, Japanese, Kannada, Korean, Malay, Malayalam, Marathi, Persian, Polish, Portuguese (Brazil and Portugal), Russian, Spanish, Swahili, Tamil, Telugu, Thai, Turkish, Ukrainian and Vietnamese
- Right-to-left layout of the settings page and the in-page message for Arabic and Persian
- The settings page now declares the language it is actually shown in, for screen readers and correct typography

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
