<p align="center">
  <img src="icons/snapnatic.svg" alt="Snapnatic icon" width="220" height="220">
</p>

<h1 align="center">Snapnatic</h1>

<p align="center"><strong>One click. The whole page. Nothing else.</strong></p>

<p align="center">
  Full-page screenshots for Chrome.<br>
  Privacy first · Zero dependencies · Open source (MIT)
</p>

---

## What it does

Click the Snapnatic icon in your toolbar (or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>) and the **entire page**, from the very top to the very bottom, is saved as one image straight into your downloads folder. No popup, no editor, no account, no upload. Just the screenshot.

- **Whole page, one image.** Snapnatic scrolls through the page, captures it frame by frame and stitches the frames together pixel-perfectly, at the full resolution of your display (Retina/HiDPI included).
- **PNG or JPG.** PNG is lossless and the default. Switch to JPG with adjustable quality when file size matters more than perfection.
- **Your folder.** Save into Chrome's download folder, into a subfolder of it (`Downloads/Snapnatic/…`), or get asked where to save every single time.
- **Your file names.** Names come from a pattern with placeholders, by default `{slug}_{timestamp}` → `example-com-blog-hello-world_2026-09-02_14-05-09.png`.
- **Safe file names, always.** Everything is turned into a safe slug: lowercase, ASCII only, umlauts transliterated (`ä → ae`), no special characters, no Windows-reserved names, no path tricks.
- **Handles the annoying bits.** Sticky headers, fixed cookie banners, fixed backgrounds, smooth-scroll pages, lazy-loaded images, scrollbars, apps that scroll inside a container instead of the window.
- **Never fails on huge pages.** Pages taller than the browser's canvas limit are saved in numbered parts instead of erroring out.
- **Speaks your language.** Translated into [30 languages](#languages), including right-to-left layouts for Arabic and Persian.

## Privacy first

**Snapnatic does not collect, store, transmit or share any data. Ever.** It never talks to the internet. Not once.

- **No data collection.** No personal data, no usage data, no analytics, no crash reports, no "anonymous usage statistics". No cookies, no fingerprinting, no tracking technology, no advertising.
- **No network access.** No accounts, no cloud, no upload. There is no server, no API and no update channel besides the Chrome Web Store itself. The extension's content security policy sets `connect-src 'none'`. Even if a line of code *wanted* to make a network request, the browser would block it.
- **No remote code.** No external fonts, no CDN. Everything ships inside the extension.
- **Screenshots stay on your disk.** They are created locally and written to the download location you chose. They are never uploaded, cached or kept by the extension.
- **Settings are the only thing stored.** Save location, image format and file name pattern live in Chrome's extension storage (`chrome.storage.sync`). If you are signed in to Chrome, Chrome may sync them between your devices as part of your Google account. Snapnatic itself never sees or sends them.
- **No page access until you ask for it.** Snapnatic uses the `activeTab` permission, so it can only access a page when you explicitly trigger a capture on that page. It does not run in the background on any site.

This section is Snapnatic's complete privacy policy. Questions about it can be raised as an issue in this repository.

## Zero dependencies. Supply chain attacks are impossible.

Snapnatic has **no `package.json`, no `node_modules`, no build step, no bundler, no framework, no third-party library, no icon font, no polyfill**. What you see in this repository is, byte for byte, what runs in your browser.

This is not just tidiness. Most browser-extension compromises of the past years did not come from the extension's own code. They came from a hijacked npm package, a poisoned build pipeline, or an "analytics SDK" that quietly changed hands. With nothing to depend on, there is nothing to hijack. The whole extension is about 1,300 lines of plain JavaScript plus a little CSS and HTML. You can read all of it in an afternoon.

## Permissions, and why each one is needed

| Permission  | Why Snapnatic needs it |
| ----------- | ---------------------- |
| `activeTab` | Access the page you clicked on. Only that page, only at that moment. |
| `scripting` | Inject the small script that scrolls the page and hides scrollbars while capturing. |
| `downloads` | Save the image, optionally into a subfolder or through the save dialog. |
| `storage`   | Remember your settings. |
| `offscreen` | Stitch the frames together on a canvas outside the page and hand the result to the downloads API. |

Snapnatic requests **no host permissions**. It cannot see or touch any page until you click its icon on that page.

## Install

**Chrome Web Store:** [Install Snapnatic](https://chromewebstore.google.com/detail/gbjoienmdbmgjlengdgiefleobipgbpn)

**Manual install (any Chromium browser: Chrome, Edge, Brave, Vivaldi, Opera):**

1. Download or clone this repository.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `snapnatic` folder.
5. Pin the icon to your toolbar.

## Usage

1. Open any page.
2. Click the Snapnatic icon or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>.
3. Watch the badge count up. A moment later the image is in your downloads folder.

That's it. Right-click the icon and choose **Options** to change anything.

## Settings

### Save location

| Option | What happens |
| ------ | ------------ |
| **Chrome download folder** (default) | Files go wherever Chrome saves downloads. |
| **Subfolder inside Downloads** | Files go into `Downloads/<your folder>/`. Nested folders like `snaps/work` are fine. |
| **Ask every time** | The system save dialog opens for every capture. Pick any folder you like. |

> Chrome only lets extensions write inside its download directory. That is a browser rule, not a Snapnatic limitation. To save somewhere else, use **Ask every time** or change Chrome's download folder in `chrome://settings/downloads`.

### Image format

| Format | Notes |
| ------ | ----- |
| **PNG** (default) | Lossless. Exactly what you saw on screen, pixel for pixel. |
| **JPG** | Much smaller files with slight compression. Quality is adjustable from 50 to 100. |

### File name pattern

Default: `{slug}_{timestamp}`

| Placeholder   | Meaning                      | Example (for `https://www.example.com/blog/hello-world`) |
| ------------- | ---------------------------- | -------------------------------------------------------- |
| `{slug}`      | host + path                  | `example-com-blog-hello-world`                           |
| `{host}`      | host name                    | `example-com`                                            |
| `{path}`      | path only                    | `blog-hello-world`                                       |
| `{title}`     | page title                   | `hello-world-example-blog`                               |
| `{date}`      | date                         | `2026-09-02`                                             |
| `{time}`      | time                         | `14-05-09`                                               |
| `{timestamp}` | date + time                  | `2026-09-02_14-05-09`                                    |

Any other text in the pattern is kept as long as it is safe for a file name. Internationalised domain names are decoded first, so `müller.de` becomes `mueller-de`, not `xn--mller-kva-de`.

### Keyboard shortcut

The default is <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>. Change it at `chrome://extensions/shortcuts`.

## Languages

Snapnatic follows the language of your browser. It is available in the 30 most widely spoken languages that Chrome supports:

Amharic, Arabic, Bengali, Chinese (Simplified and Traditional), English, Filipino, French, German, Gujarati, Hindi, Indonesian, Italian, Japanese, Kannada, Korean, Malay, Malayalam, Marathi, Persian, Polish, Portuguese (Brazil and Portugal), Russian, Spanish (Spain and Latin America), Swahili, Tamil, Telugu, Thai, Turkish, Ukrainian and Vietnamese.

Any other browser language falls back to English. File names are always plain ASCII, whatever the language.

Found a wording that sounds off? Each language is one file, `_locales/<code>/messages.json`. Corrections from native speakers are very welcome.

## Limitations

- Chrome does not allow screenshots of its own pages (`chrome://…`), the Chrome Web Store, other extensions' pages or your new-tab page. Snapnatic shows a short message in that case.
- Canvas size is capped by the browser at 32,767 px per side. Taller pages are saved as `name-part1.png`, `name-part2.png`, …
- Infinite-scroll pages never end; Snapnatic stops after 40,000 CSS px or 120 frames.
- Content that only exists on screen (video frames, WebGL, cross-origin iframes) is captured as it is displayed at the moment of capture.
- Chrome allows at most two captures per second, so a very long page takes a few seconds. The badge shows progress.

## Development

There is no build step. Edit a file, hit reload on `chrome://extensions`, done.

```
snapnatic/
├── manifest.json          Manifest V3
├── background.js          service worker: orchestrates capture and download
├── content/content.js     injected on demand: scrolls, hides scrollbars and fixed elements
├── offscreen/             stitches frames on a canvas, creates the blob URL
├── options/               settings page (plain HTML/CSS/JS)
├── lib/                   shared pure helpers (file names, settings, locale)
├── _locales/              en (source) and 32 translations, one messages.json each
├── icons/                 snapnatic.svg (source) and rendered PNGs
├── store/                 Chrome Web Store listing: description and screenshot copy per language, promo tile copy
└── scripts/               icon rendering, tests, packaging
```

| Task | Command |
| ---- | ------- |
| Unit tests (file names, settings, locales) | `node --test scripts/test.mjs` |
| End-to-end test in headless Chrome | `node scripts/e2e.mjs` |
| Same, at Retina scale (device scale factor 2) | `E2E_DPR=2 node scripts/e2e.mjs` |
| Re-render icons from the SVG | `scripts/build-icons.sh` |
| Build the Web Store zip | `scripts/package.sh` |
| Render the Web Store screenshots (1280 × 800) for every language into `dist/store/<locale>/`, and the promo tiles | `node scripts/store-screenshots.mjs` |
| Same, for some languages only | `node scripts/store-screenshots.mjs de ja ar` |
| Render only the promo tiles (440 × 280 and 1400 × 560) into `dist/store/promo/` | `node scripts/store-screenshots.mjs promo` |

The scripts need only Node.js (22+) and a local browser. Nothing is downloaded.

The end-to-end test loads the extension into a headless browser and verifies the stitched image pixel by pixel. Branded Google Chrome ignores `--load-extension` since version 137, so the test looks for **Chrome for Testing** (Puppeteer/Playwright caches) or **Chromium**. Point it at any binary with `CHROME=/path/to/chrome node scripts/e2e.mjs`.

### Translations

`_locales/en/messages.json` is the source. Every other locale must have exactly the same keys and placeholders; the unit tests check that, along with the Chrome Web Store limits for the name (75 characters) and the description (132 characters). Only [locales the Chrome Web Store supports](https://developer.chrome.com/docs/extensions/reference/api/i18n#locales) can be added. Chrome ignores any other folder.

The store listing is translated too: `store/descriptions/<locale>.txt` holds the long description and `store/screenshots.json` the copy of the first screenshot. Both are pasted or uploaded per language in the Web Store dashboard; they are not part of the extension package.

The two promo tiles are the exception: the Web Store shows the same pair in every language, so they are in English and carry little text. Their copy lives in `store/promo.json`.

## Contributing

Issues and pull requests are welcome. Please keep the two promises that make Snapnatic what it is: **no network access** and **no dependencies**.

## License

[MIT](LICENSE)
