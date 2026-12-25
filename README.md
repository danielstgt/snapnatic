<p align="center">
  <img src="icons/snapnatic.svg" alt="" width="96" height="96">
</p>

<h1 align="center">Snapnatic</h1>

<p align="center">
  <strong>One click. The whole page. Nothing else.</strong><br>
  Full-page screenshots for Chrome and Firefox.
</p>

<p align="center">
  <a href="https://chromewebstore.google.com/detail/gbjoienmdbmgjlengdgiefleobipgbpn"><img src=".github/readme/chrome-web-store.png" alt="Snapnatic for Chrome: available in the Chrome Web Store" height="60"></a>
  &nbsp;&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/snapnatic-full-page-screenshot/"><img src=".github/readme/firefox-add-ons.svg" alt="Snapnatic for Firefox: get the add-on" height="60"></a>
</p>

<p align="center">
  <a href="https://snapnatic.com"><img src=".github/readme/hero.webp" alt="Click the Snapnatic icon in the toolbar and the whole page is saved as one tall image. 0 network requests, 0 dependencies, 0 trackers." width="900"></a>
</p>

<p align="center">
  <a href="https://snapnatic.com">snapnatic.com</a> · <a href="#privacy-first">Privacy first</a> · <a href="#zero-dependencies-supply-chain-attacks-are-impossible">Zero dependencies</a> · <a href="LICENSE">Open source (MIT)</a>
</p>

---

## What it does

Click the icon or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>. The **entire page**, from top to bottom, lands as one image in your downloads folder.

- **Sharp.** Captured at the full resolution of your display and stitched pixel-perfectly.
- **PNG or JPG.** Lossless by default, smaller files if you prefer.
- **Your folder, your file names.** For example `example-com-blog-hello-world_2026-09-02_14-05-09.png`.
- **Handles the annoying bits.** Sticky headers, cookie banners, lazy-loaded images, apps that scroll inside a container, extremely long pages.
- **Private.** No account, no upload, no tracking. Your screenshots never leave your computer.
- **Speaks your language.** Translated into [30 languages](#languages).

## Install

| Browser | |
| ------- | - |
| **Chrome**, Edge, Brave, Vivaldi, Opera | [Install from the Chrome Web Store](https://chromewebstore.google.com/detail/gbjoienmdbmgjlengdgiefleobipgbpn) |
| **Firefox** 140 or newer, desktop | [Install from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/snapnatic-full-page-screenshot/) |

<details>
<summary>Install from source in Chrome and other Chromium browsers</summary>

1. Download or clone this repository.
2. Open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and select the `snapnatic` folder.
5. Pin the icon to your toolbar.

</details>

<details>
<summary>Install from source in Firefox</summary>

1. Download or clone this repository.
2. Run `node scripts/build-firefox.mjs`. It writes the extension to `dist/firefox/`.
3. Open `about:debugging#/runtime/this-firefox`.
4. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.

Firefox removes temporary add-ons when it closes.

</details>

## Privacy first

**Snapnatic does not collect, store, transmit or share any data. Ever.** It never talks to the internet. Not once.

- **No data collection.** No personal data, no usage data, no analytics, no crash reports, no "anonymous usage statistics". No cookies, no fingerprinting, no tracking technology, no advertising.
- **No network access.** No accounts, no cloud, no upload. There is no server, no API and no update channel besides the browser's own add-on store. The extension's content security policy sets `connect-src 'none'`. Even if a line of code *wanted* to make a network request, the browser would block it.
- **No remote code.** No external fonts, no CDN. Everything ships inside the extension.
- **Screenshots stay on your disk.** They are created locally and written to the download location you chose. They are never uploaded, cached or kept by the extension.
- **Settings are the only thing stored.** Save location, image format and file name pattern live in the browser's extension storage (`storage.sync`). If you are signed in to your browser, it may sync them between your devices as part of your Google or Mozilla account. Snapnatic itself never sees or sends them.
- **No page access until you ask for it.** Snapnatic uses the `activeTab` permission, so it can only access a page when you explicitly trigger a capture on that page. It does not run in the background on any site.

This section is Snapnatic's complete privacy policy. Questions about it can be raised as an issue in this repository.

## Zero dependencies. Supply chain attacks are impossible.

Snapnatic has **no `package.json`, no `node_modules`, no build step, no bundler, no framework, no third-party library, no icon font, no polyfill**. What you see in this repository is, byte for byte, what runs in your browser.

The one exception is a single file in Firefox: its `manifest.json` is derived from Chrome's by a short script, [`scripts/build-firefox.mjs`](scripts/build-firefox.mjs), because the two browsers expect slightly different entries. All code is the same in both.

This is not just tidiness. Most browser-extension compromises of the past years did not come from the extension's own code. They came from a hijacked npm package, a poisoned build pipeline, or an "analytics SDK" that quietly changed hands. With nothing to depend on, there is nothing to hijack. The whole extension is about 1,300 lines of plain JavaScript plus a little CSS and HTML. You can read all of it in an afternoon.

## Permissions, and why each one is needed

| Permission  | Why Snapnatic needs it |
| ----------- | ---------------------- |
| `activeTab` | Access the page you clicked on. Only that page, only at that moment. |
| `scripting` | Inject the small script that scrolls the page and hides scrollbars while capturing. |
| `downloads` | Save the image, optionally into a subfolder or through the save dialog. |
| `storage`   | Remember your settings. |
| `offscreen` | Chrome only: stitch the frames together on a canvas outside the page and hand the result to the downloads API. Firefox can do that without a permission. |

Snapnatic requests **no host permissions**. It cannot see or touch any page until you click its icon on that page.

## Usage

1. Open any page.
2. Click the Snapnatic icon or press <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>.
3. Watch the badge count up. A moment later the image is in your downloads folder.

That's it. To change anything, right-click the icon and choose **Options** in Chrome, or **Manage Extension** and then **Preferences** (on Windows **Options**) in Firefox.

## Settings

### Save location

| Option | What happens |
| ------ | ------------ |
| **Browser download folder** (default) | Files go wherever your browser saves downloads. |
| **Subfolder inside Downloads** | Files go into `Downloads/<your folder>/`. Nested folders like `snaps/work` are fine. |
| **Ask every time** | The system save dialog opens for every capture. Pick any folder you like. |

> Browsers only let extensions write inside the download directory. That is a browser rule, not a Snapnatic limitation. To save somewhere else, use **Ask every time** or change the download folder in the browser's settings (`chrome://settings/downloads` or `about:preferences`).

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

Placeholders always become safe slugs: lowercase, ASCII only, umlauts transliterated (`ä → ae`), no special characters. Any other text in the pattern is kept as long as it is safe for a file name. Internationalised domain names are decoded first, so `müller.de` becomes `mueller-de`, not `xn--mller-kva-de`.

### Keyboard shortcut

The default is <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>S</kbd>. The button on the settings page leads to where your browser lets you change it: `chrome://extensions/shortcuts` in Chrome, **Manage Extension Shortcuts** in `about:addons` in Firefox.

## Languages

Snapnatic follows the language of your browser. It is available in the 30 most widely spoken languages that Chrome supports:

Amharic, Arabic, Bengali, Chinese (Simplified and Traditional), English, Filipino, French, German, Gujarati, Hindi, Indonesian, Italian, Japanese, Kannada, Korean, Malay, Malayalam, Marathi, Persian, Polish, Portuguese (Brazil and Portugal), Russian, Spanish (Spain and Latin America), Swahili, Tamil, Telugu, Thai, Turkish, Ukrainian and Vietnamese.

Both browsers get all of them. Any other browser language falls back to English. File names are always plain ASCII, whatever the language.

Found a wording that sounds off? Each language is one file, `_locales/<code>/messages.json`. Corrections from native speakers are very welcome.

## Limitations

- Browsers do not allow screenshots of their own pages (`chrome://…`, `about:…`), their add-on store, other extensions' pages or the new-tab page. Snapnatic shows a short message in that case.
- Canvas size is capped by the browser at 32,767 px per side. Taller pages are saved as `name-part1.png`, `name-part2.png`, …
- Infinite-scroll pages never end; Snapnatic stops after 40,000 CSS px or 120 frames.
- Content that only exists on screen (video frames, WebGL, cross-origin iframes) is captured as it is displayed at the moment of capture.
- Chrome allows at most two captures per second, and Snapnatic keeps the same pace in Firefox, so a very long page takes a while. The badge shows progress.
- Firefox for Android is not supported.

## Development

Chrome and Firefox share one code base. In Chrome there is no build step: edit a file, hit reload on `chrome://extensions`, done. For Firefox, run `node scripts/build-firefox.mjs` after a change and hit reload on `about:debugging`.

The browsers differ in three places:

- **Manifest.** `manifest.json` is Chrome's and the only one to edit. `scripts/build-firefox.mjs` derives Firefox's from it.
- **Stitching.** It needs a DOM. Chrome's service worker has none and hands the frames to an offscreen document; Firefox's background page has one and calls `lib/stitcher.js` directly.
- **Shortcut settings.** Firefox has an API to open them, Chrome a URL.

```
snapnatic/
├── manifest.json          Manifest V3, for Chrome; Firefox's is derived from it
├── background.js          orchestrates capture and download
├── content/content.js     injected on demand: scrolls, hides scrollbars and fixed elements
├── offscreen/             Chrome only: gives the stitcher a DOM
├── options/               settings page (plain HTML/CSS/JS)
├── lib/                   stitcher (canvas, blob URL) and helpers (file names, settings, locale)
├── _locales/              en (source) and 32 translations, one messages.json each
├── icons/                 snapnatic.svg (source) and rendered PNGs
├── store/chrome/          Chrome Web Store listing: description and screenshot copy per language, promo tile copy
├── store/firefox/         addons.mozilla.org listing: description per language
├── .github/readme/        images of this README: official store badges, first store screenshot
└── scripts/               Firefox build, tests, packaging, icon and screenshot rendering
```

| Task | Command |
| ---- | ------- |
| Unit tests (file names, settings, locales, Firefox manifest) | `node --test scripts/test.mjs` |
| End-to-end test in headless Chrome | `node scripts/e2e.mjs` |
| End-to-end test in headless Firefox | `node scripts/e2e-firefox.mjs` |
| Same, at Retina scale (device scale factor 2) | `E2E_DPR=2 node scripts/e2e.mjs` or `e2e-firefox.mjs` |
| Build the Firefox extension into `dist/firefox/` | `node scripts/build-firefox.mjs` |
| Re-render icons from the SVG | `scripts/build-icons.sh` |
| Build the zips for both stores | `scripts/package.sh` |
| Render all store graphics: Chrome Web Store screenshots (1280 × 800) for every language into `dist/store/chrome/<locale>/`, the promo tiles, and the Firefox set | `node scripts/store-screenshots.mjs` |
| Render only the Chrome screenshots, for some languages | `node scripts/store-screenshots.mjs de ja ar` |
| Render only the promo tiles (440 × 280 and 1400 × 560) into `dist/store/chrome/promo/` | `node scripts/store-screenshots.mjs promo` |
| Render only the screenshots for addons.mozilla.org (2400 × 1500) into `dist/store/firefox/` | `node scripts/store-screenshots.mjs firefox` |
| Build a page per store to copy all listing texts from, into `dist/store/chrome/descriptions.html` and `dist/store/firefox/descriptions.html` | `node scripts/store-descriptions.mjs` |

The scripts need only Node.js (22+) and a local browser. Nothing is downloaded.

The end-to-end tests load the extension into a headless browser and verify the stitched image pixel by pixel. Branded Google Chrome ignores `--load-extension` since version 137, so the test looks for **Chrome for Testing** (Puppeteer/Playwright caches) or **Chromium**. Point it at any binary with `CHROME=/path/to/chrome node scripts/e2e.mjs`.

The Firefox test uses the regular Firefox with a throwaway profile, so your own is not touched. It presses the real toolbar button of the extension exactly as it gets packaged, and also covers captures that outlast Firefox's idle timeout for background pages. Another binary: `FIREFOX=/path/to/firefox node scripts/e2e-firefox.mjs`.

### Translations

`_locales/en/messages.json` is the source. Every other locale must have exactly the same keys and placeholders; the unit tests check that, along with the store limits for the name (45 characters, set by addons.mozilla.org) and the description (132 characters, set by the Chrome Web Store). The messages are shown in both browsers, so none of them may name one. Only [locales the Chrome Web Store supports](https://developer.chrome.com/docs/extensions/reference/api/i18n#locales) can be added. Chrome ignores any other folder.

The store listings are translated too, but not part of the extension package. For the Chrome Web Store, `store/chrome/descriptions/<locale>.txt` holds the long description and `store/chrome/screenshots.json` the copy of the first screenshot; both are pasted or uploaded per language in the dashboard.

addons.mozilla.org supports fewer languages, so `store/firefox/descriptions/` has 18 files. `es_419.txt` serves its Spanish variants for Argentina, Chile and Mexico. It takes one set of screenshots for all languages, so those in `dist/store/firefox/` are in English. They are larger than Chrome's because addons.mozilla.org keeps up to 2400 pixels of width, which makes them sharp on HiDPI displays.

The two promo tiles are the exception: the Web Store shows the same pair in every language, so they are in English and carry little text. Their copy lives in `store/chrome/promo.json`.

## Contributing

Issues and pull requests are welcome. Please keep the two promises that make Snapnatic what it is: **no network access** and **no dependencies**.

## License

[MIT](LICENSE)
