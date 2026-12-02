// Verify the actual image sources and media states in the loopback preview.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const port = process.env.VEEKAY_PREVIEW_PORT ?? "4194";
assert.match(port, /^\d{1,5}$/);
const base = new URL(`http://127.0.0.1:${port}/`);
const output = process.env.VEEKAY_IMAGE_QA_OUTPUT;
const playwrightEntry = process.env.VEEKAY_PLAYWRIGHT_ENTRY;
assert.ok(playwrightEntry, "Set VEEKAY_PLAYWRIGHT_ENTRY to the local Playwright index.mjs.");
assert.ok(output, "Set VEEKAY_IMAGE_QA_OUTPUT to the local evidence directory.");
mkdirSync(output, { recursive: true });
const { chromium, firefox } = await import(pathToFileURL(playwrightEntry).href);
const browserName = process.env.VEEKAY_TEST_BROWSER ?? "chrome";
const browser = browserName === "firefox" ? await firefox.launch() : await chromium.launch({ channel: browserName });
const manifestPath = "/__veekay-assets/manifest.json";

const profiles = {
  desktop: { width: 1440, height: 900, dpr: 1 },
  laptop: { width: 1280, height: 800, dpr: 1 },
  tablet: { width: 834, height: 1112, dpr: 2 },
  mobile: { width: 390, height: 844, dpr: 2 }
};
const requested = (process.env.VEEKAY_IMAGE_PROFILES ?? Object.keys(profiles).join(",")).split(",");
assert.ok(requested.every(name => Object.hasOwn(profiles, name)), "Unknown image QA profile.");

function nestedRoutes(relative) {
  return readdirSync(join(root, relative), { withFileTypes: true }).flatMap(item => {
    if (item.isDirectory()) return nestedRoutes(`${relative}${item.name}/`);
    return item.name === "index.html" ? ["/" + relative] : [];
  });
}

const routes = ["/", "/products.html", "/about.html", "/contact.html", "/enquiry.html", "/machine.html?m=ysr-3224",
  ...["printers", "applications", "resources", "support", "consumables", "compare", "quote"]
    .flatMap(directory => nestedRoutes(directory + "/"))];
assert.equal(routes.length, 46, "Review all live site routes, including the dynamic legacy entry.");
const catalogueOnly = process.env.VEEKAY_IMAGE_SCOPE === "catalogue";

function exactRepositoryPath(parts) {
  let directory = root;
  for (const part of parts) {
    if (!readdirSync(directory).includes(part)) return false;
    directory = join(directory, part);
  }
  return true;
}

async function loadManifest() {
  const response = await fetch(new URL(manifestPath, base));
  if (process.env.VEEKAY_IMAGE_REVIEW === "0") {
    assert.equal(response.status, 404, "The ordinary preview must withhold the review manifest.");
    return { products: {}, digest: null };
  }
  assert.equal(response.status, 200, "Start the loopback preview with its explicit image review option.");
  const body = await response.text();
  const { products } = JSON.parse(body);
  assert.ok(products && Object.keys(products).length > 0, "Review requires a populated image manifest.");
  return { products, digest: createHash("sha256").update(body).digest("hex") };
}

function imageAllowance(asset) {
  return [asset.src, ...asset.variants.map(variant => variant.src)].map(src => new URL(src, base).href);
}

async function inspectImage(locator) {
  await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
  return locator.evaluate(async img => {
    let decoded;
    let timer;
    try {
      const ready = async () => {
        if (!img.complete || !img.naturalWidth) {
          // Firefox can reject decode() before a newly visible lazy image starts loading.
          await new Promise((resolve, reject) => {
            img.addEventListener("load", resolve, { once: true });
            img.addEventListener("error", reject, { once: true });
          });
        }
        await img.decode();
      };
      await Promise.race([ready(), new Promise((_, reject) => { timer = setTimeout(reject, 8000); })]);
      decoded = true;
    } catch {
      decoded = false;
    } finally {
      clearTimeout(timer);
    }
    const box = img.getBoundingClientRect();
    let visible = true;
    for (let item = img; item; item = item.parentElement) {
      const style = getComputedStyle(item);
      if (item.hidden || style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
        visible = false;
        break;
      }
    }
    return {
      src: img.currentSrc || img.src, alt: img.getAttribute("alt"), srcset: img.getAttribute("srcset"),
      assetId: img.dataset.assetId || "", productId: img.closest("[data-product-media]")?.dataset.productMedia || "",
      intrinsic: [Number(img.getAttribute("width")), Number(img.getAttribute("height"))],
      natural: [img.naturalWidth, img.naturalHeight], dimensions: [Math.round(box.width), Math.round(box.height)],
      fit: getComputedStyle(img).objectFit, loading: img.loading, decoded, visible,
      thumbnail: Boolean(img.closest("[data-media-thumbnail]"))
    };
  });
}

async function waitForHomeSlide(page, slide, index) {
  await page.waitForFunction(({ slide, index }) => {
    const item = document.querySelectorAll(slide)[index];
    if (!item) return false;
    if (slide === ".hero-slide") return item.classList.contains("is-visible");
    const viewport = item.closest(".application-window");
    return Math.abs(viewport.getBoundingClientRect().left - item.getBoundingClientRect().left) < 2;
  }, { slide, index }, { timeout: 6000 });
}

async function checkHome(page, collect) {
  await collect(page.locator("main img:not(.hero-slide img):not(.application-card img):visible"));
  const hero = page.locator(".hero-slide");
  if (await hero.count()) {
    await page.locator(".hero-next").focus();
    for (let i = 0; i < await hero.count(); i++) {
      if (i) await page.locator(".hero-next").click();
      await waitForHomeSlide(page, ".hero-slide", i);
      await collect(hero.nth(i).locator("img"));
    }
  }
  const slides = page.locator(".application-card");
  for (let i = 0; i < await slides.count(); i++) {
    await page.locator(".application-dot").nth(i).click();
    await waitForHomeSlide(page, ".application-card", i);
    await collect(slides.nth(i).locator("img"));
  }
}

async function catalogueRecords(page) {
  return page.evaluate(() => {
    const items = [...VEEKAY_PRODUCTS, ...MARKET_PRODUCTS].filter(product => !veekayCatalogueProductIsHeld(product.id));
    return items.map(item => ({
      id: item.id, name: item.name, category: item.category, approvedPhoto: Boolean(item.img),
      detail: VEEKAY_REVIEWED_ROUTES[item.id]
        ? "/" + VEEKAY_REVIEWED_ROUTES[item.id]
        : "/machine.html?m=" + encodeURIComponent(item.id)
    }));
  });
}

async function populateCatalogue(page) {
  const more = page.locator("#catalog-more");
  for (let pageNumber = 0; await more.isVisible(); pageNumber++) {
    assert.ok(pageNumber < 30, "Catalogue pagination did not finish.");
    await more.click();
  }
}

async function trackLayoutShifts(page) {
  await page.addInitScript(() => {
    window.veekayImageQaShift = null;
    if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes("layout-shift")) {
      window.veekayImageQaShift = 0;
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.veekayImageQaShift += entry.value;
      }).observe({ type: "layout-shift", buffered: true });
    }
  });
}

try {
  const { products, digest } = await loadManifest();
  const expectedPhotos = new Map(Object.values(products).flat().map(photo => [photo.id, photo]));
  if (browserName === "chrome" && process.env.VEEKAY_IMAGE_VARIANTS === "1") {
    const urls = new Set([...expectedPhotos.values()].flatMap(imageAllowance));
    const variants = [];
    for (const url of urls) {
      const response = await fetch(url, { method: "HEAD" });
      const type = response.headers.get("content-type");
      const bytes = Number(response.headers.get("content-length"));
      variants.push({ url, status: response.status, type, bytes });
    }
    writeFileSync(join(output, "responsive-variant-responses.json"), JSON.stringify(variants, null, 2) + "\n", "utf8");
    assert.ok(variants.every(item => item.status === 200 && item.bytes > 0 && /^image\//.test(item.type ?? "")), "All responsive derivatives must be retrievable as images.");
    console.log(`${variants.length} distinct responsive variant endpoints passed.`);
  }
  for (const name of requested) {
    const profile = profiles[name];
    const context = await browser.newContext({
      viewport: { width: profile.width, height: profile.height }, deviceScaleFactor: profile.dpr,
      reducedMotion: "reduce", hasTouch: name === "mobile" || name === "tablet",
      ...(browserName !== "firefox" && name === "mobile" ? { isMobile: true } : {})
    });
    const page = await context.newPage();
    const responses = new Map();
    const networkErrors = [];
    const errors = [];
    const issues = [];
    const passes = [];
    const searches = [];
    const galleries = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => {
      if (response.request().resourceType() !== "image" || new URL(response.url()).origin !== base.origin) return;
      responses.set(response.url(), { status: response.status(), type: response.headers()["content-type"] });
    });
    page.on("requestfailed", request => {
      if (request.resourceType() === "image" && new URL(request.url()).origin === base.origin) {
        networkErrors.push([request.url(), request.failure()?.errorText]);
      }
    });
    await trackLayoutShifts(page);

    async function collect(locator, route, rows, cache = "fresh context") {
      for (const imageLocator of await locator.all()) {
        const image = await inspectImage(imageLocator);
        const source = new URL(image.src, base);
        const seen = responses.get(image.src);
        const issue = message => issues.push({ route, src: image.src, message });
        if (source.origin !== base.origin) issue("Displayed media does not use the local preview.");
        if (process.env.VEEKAY_IMAGE_REVIEW === "0" && source.pathname.startsWith("/__veekay-assets/")) {
          issue("The ordinary preview attempted to display restricted review media.");
        }
        if (!seen || ![200, 304].includes(seen.status) || !/^image\//.test(seen.type ?? "")) issue("Missing successful image response and MIME evidence.");
        if (!image.decoded || !image.natural.every(value => value > 0)) issue("Image has no valid decoded dimensions.");
        if (!image.visible || !image.dimensions.every(value => value > 0)) issue("Expected image is visually hidden or dimensionless.");
        if (image.alt === null) issue("Image has no alternative text attribute.");
        if (source.pathname.startsWith("/assets/") && !exactRepositoryPath(source.pathname.slice(1).split("/").map(decodeURIComponent))) {
          issue("The exact case of the local path differs from the URL.");
        }
        if (image.assetId) {
          const asset = expectedPhotos.get(image.assetId);
          if (Object.keys(products).length && !asset) issue("The mounted asset ID is missing from the review manifest.");
          if (asset && !imageAllowance(asset).includes(image.src)) issue("The requested path is not a listed derivative of this asset.");
          if (asset && image.productId && !products[image.productId]?.some(item => item.id === image.assetId)) {
            issue("The rendered asset is not associated with this product.");
          }
          if (asset && !image.thumbnail && !image.alt?.trim()) issue("Equipment media needs meaningful alternative text.");
          if (!image.thumbnail && (!image.intrinsic.every(value => value > 0) || image.fit !== "contain")) {
            issue("Equipment media must declare intrinsic geometry and preserve the full silhouette.");
          }
        }
        rows.push({ route, cache, ...image, response: seen });
      }
    }

    async function go(route) {
      const response = await page.goto(new URL(route, base).href, { waitUntil: "domcontentloaded" });
      assert.equal(response.status(), 200, route);
      assert.match(response.headers()["x-robots-tag"], /noindex/);
    }

    async function verifyHosts(route) {
      if (route.startsWith("/machine.html?")) await page.locator("#machine-detail [data-product-media]").waitFor({state: "attached"});
      for (const host of await page.locator("main [data-product-media]").all()) {
        const id = await host.getAttribute("data-product-media");
        const expected = products[id]?.[0];
        if (expected) {
          await host.scrollIntoViewIfNeeded({ timeout: 6000 }).catch(() => {});
          const visible = await host.locator(`img[data-asset-id="${expected.id}"]:visible`).first()
            .waitFor({ state: "visible", timeout: 7000 }).then(() => true, () => false);
          if (!visible) issues.push({ route, product: id, message: "The page did not render its expected primary product image." });
          continue;
        }
        const blank = await host.evaluate(el => {
          const box = el.getBoundingClientRect();
          return box.width > 40 && box.height > 45 && !el.innerText.trim() && !el.querySelector("img");
        });
        if (blank) issues.push({ route, product: id, message: "Unassigned media reserved an empty visible container." });
      }
    }

    function hasPhoto(record) {
      return Boolean(record.approvedPhoto || products[record.id]?.length);
    }

    async function listingCheck(path, cache, capture) {
      await go(path);
      await page.locator("#catalog-grid").locator(".catalog-card, .catalog-empty").first().waitFor();
      await populateCatalogue(page);
      const textView = path.includes("view=catalogue");
      const records = (await catalogueRecords(page)).filter(record => hasPhoto(record) !== textView);
      const cards = page.locator(".catalog-card");
      assert.equal(await cards.count(), records.length);
      const byDetail = new Map(records.map(record => [record.detail, record]));
      const seen = new Set();
      const checked = [];
      const images = [];
      for (const card of await cards.all()) {
        const link = new URL(await card.getAttribute("href"), base);
        const record = byDetail.get(link.pathname + link.search);
        assert.ok(record && !seen.has(record.id), "Every card must resolve to one expected product.");
        seen.add(record.id);
        const markup = card.locator("img");
        const photos = products[record.id];
        if (photos?.length) {
          await card.scrollIntoViewIfNeeded();
          await markup.first().waitFor({ state: "attached", timeout: 7000 }).catch(() => {});
          const current = await markup.first().getAttribute("data-asset-id", { timeout: 750 }).catch(() => "");
          if (current !== photos[0].id) issues.push({ route: path, product: record.id, message: "Products did not display the manifest's exact primary asset." });
        } else if (textView && await markup.count()) {
          issues.push({ route: path, product: record.id, message: "A text catalogue reference unexpectedly has imagery." });
        }
        const before = images.length;
        await collect(markup, path, images, cache);
        checked.push({ ...record, images: images.slice(before).map(image => [image.assetId, image.src]) });
      }
      const shift = await page.evaluate(() => window.veekayImageQaShift ?? null);
      const transfers = await page.evaluate(() => performance.getEntriesByType("resource")
        .filter(item => item.name.includes("/__veekay-assets/") && item.name.endsWith(".webp"))
        .map(item => ({ url: item.name, transfer: item.transferSize, encoded: item.encodedBodySize })));
      passes.push({ path, cache, checked, images, shift, transfers });

      if (capture) {
        const sheet = textView ? "text-catalogue" : "catalogue";
        await page.locator("#catalog-grid").screenshot({ path: join(output, `${sheet}-contact-sheet-desktop.jpg`), type: "jpeg", quality: 84 });
        if (browserName === "chrome") {
          const cdp = await context.newCDPSession(page);
          const positions = await cards.evaluateAll(items => items.map(item => {
            const box = item.getBoundingClientRect();
            return { x: box.left + scrollX, y: box.top + scrollY, right: box.right + scrollX, bottom: box.bottom + scrollY };
          }));
          await page.evaluate(() => window.scrollTo(0, 0));
          for (let first = 0; first < positions.length; first += 12) {
            const section = positions.slice(first, first + 12);
            const x = Math.floor(Math.min(...section.map(box => box.x)));
            const y = Math.floor(Math.min(...section.map(box => box.y)));
            const width = Math.ceil(Math.max(...section.map(box => box.right))) - x;
            const height = Math.ceil(Math.max(...section.map(box => box.bottom))) - y;
            const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 86,
              captureBeyondViewport: true, clip: { x, y, width, height, scale: 1 } });
            writeFileSync(join(output, `${sheet}-sheet-${String(first / 12 + 1).padStart(2, "0")}.jpg`), Buffer.from(data, "base64"));
          }
          await cdp.detach();
        }
      }
      return records;
    }

    async function catalogueCheck(cache, capture) {
      const photoRecords = await listingCheck("/products.html", cache, capture && Object.keys(products).length > 0);
      const textRecords = await listingCheck("/products.html?view=catalogue", cache, capture);
      return [...photoRecords, ...textRecords];
    }

    async function checkGallery(route, rows, capture = false) {
      const gallery = page.locator(".product-media--detail").first();
      const launch = gallery.locator('[data-media-action="open"]');
      if (!await launch.count()) return;
      const touch = name === "mobile" || name === "tablet";
      const activate = locator => touch ? locator.tap() : locator.click();
      const thumbnails = gallery.locator("[data-media-thumbnail]");
      const dialog = page.locator(".product-media__dialog");
      const count = await thumbnails.count();
      if (capture) await gallery.screenshot({ path: join(output, `gallery-detail-${name}.jpg`), type: "jpeg", quality: 87 });
      if (count) {
        await activate(thumbnails.last());
        await collect(gallery.locator(".product-media__figure img"), route, rows);
        assert.equal(await thumbnails.last().getAttribute("aria-pressed"), "true");
      }
      await activate(launch);
      await dialog.waitFor();
      await collect(dialog.locator("img:visible"), route, rows);
      if (capture) await dialog.screenshot({ path: join(output, `gallery-enlarged-${name}.jpg`), type: "jpeg", quality: 87 });
      if (count > 1) {
        const current = await dialog.locator("img").getAttribute("data-asset-id");
        await page.keyboard.press("ArrowLeft");
        const updated = await dialog.locator("img").getAttribute("data-asset-id");
        assert.notEqual(updated, current, "Arrow key should change the gallery image.");
        await collect(dialog.locator("img:visible"), route, rows);
      }
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.ok(await launch.evaluate(el => document.activeElement === el), "Closing the viewer restores its entry focus.");
      galleries.push({ route, alternateControls: count });
    }

    try {
      const records = await catalogueCheck("fresh context", browserName === "chrome" && name === "desktop");
      for (const path of catalogueOnly ? [] : routes) {
        if (path === "/products.html") continue;
        await go(path);
        const images = [];
        await verifyHosts(path);
        if (path === "/") await checkHome(page, locator => collect(locator, path, images));
        else await collect(page.locator("main img:visible"), path, images);
        if (path.startsWith("/printers/mimaki") || path.startsWith("/machine.html")) await checkGallery(path, images);
        passes.push({ path, images, shift: await page.evaluate(() => window.veekayImageQaShift ?? null) });
      }
      await catalogueCheck("repeat same browser context", false);

      for (const galleryExample of catalogueOnly ? [] : records.filter(record => products[record.id]?.length > 1)) {
        if (galleries.some(item => item.route === galleryExample.detail)) continue;
        const capture = browserName === "chrome" && ["desktop", "mobile"].includes(name) && !galleries.length;
        await go(galleryExample.detail);
        await verifyHosts(galleryExample.detail);
        const images = [];
        await checkGallery(galleryExample.detail, images, capture);
        assert.ok(galleries.some(item => item.route === galleryExample.detail && item.alternateControls > 1), "A verified multi-image product must expose alternate view controls.");
        passes.push({ path: galleryExample.detail, galleries: true, images });
      }

      const sample = records.find(record => record.id === "mimaki-jv330-160") ?? records[0];
      const catalogueParam = hasPhoto(sample) ? "" : "view=catalogue&";
      await go(`/products.html?${catalogueParam}q=${encodeURIComponent(sample.name)}`);
      const searchMatches = await page.locator(".catalog-card").count();
      assert.ok(searchMatches > 0 && searchMatches < records.length, "Searching should narrow the catalogue.");
      searches.push({ expected: sample.id, searchMatches });
      await go(`/products.html${catalogueParam ? "?view=catalogue" : ""}#${sample.category}`);
      assert.ok(await page.locator(".catalog-card").count() > 0);
      assert.equal(await page.locator(`[data-category="${sample.category}"]`).getAttribute("aria-pressed"), "true");

      // Cross-view contract (both directions): a text-only model searched in the
      // products view stays excluded and links across with the active query.
      const textSample = records.find(record => record.id === "ysr-3224");
      if (textSample && !hasPhoto(textSample)) {
        await go(`/products.html?q=${encodeURIComponent(textSample.name)}`);
        const empty = page.locator(".catalog-empty");
        await empty.waitFor();
        const cross = empty.locator(".text-link").first();
        assert.match(await cross.getAttribute("href"), /view=catalogue/, "The empty products view must link into the catalogue.");
        await cross.click();
        assert.equal(await page.locator(".catalog-card").first().getAttribute("data-product-id"), textSample.id);
        searches.push({ expected: textSample.id, crossView: "products-to-catalogue", searchMatches: 0 });
      }
      // And the reverse: a photoed model with no text-only matches searched in
      // the catalogue view stays excluded and links back into the products view.
      const photoSample = records.find(record => record.id === "mimaki-jfx200-2513-ex");
      if (photoSample && hasPhoto(photoSample)) {
        await go(`/products.html?view=catalogue&q=${encodeURIComponent(photoSample.name)}`);
        const reverseEmpty = page.locator(".catalog-empty");
        await reverseEmpty.waitFor();
        const back = reverseEmpty.locator(".text-link").first();
        assert.match(await back.getAttribute("href"), /q=/i, "The empty catalogue view must carry the query back.");
        assert.doesNotMatch(await back.getAttribute("href"), /view=catalogue/, "The reverse link must drop the catalogue view param.");
        await back.click();
        assert.equal(await page.locator(".catalog-card").first().getAttribute("data-product-id"), photoSample.id);
        searches.push({ expected: photoSample.id, crossView: "catalogue-to-products", searchMatches: 0 });
      }

      if (!catalogueOnly && browserName === "chrome" && name === "desktop" && process.env.VEEKAY_IMAGE_DETAILS === "1") {
        for (const record of records) {
          await go(record.detail);
          const images = [];
          await verifyHosts(record.detail);
          await collect(page.locator("main img:visible"), record.detail, images);
          if (products[record.id]?.length && !images.some(image => image.assetId === products[record.id][0].id)) {
            issues.push({ route: record.detail, product: record.id, message: "Product detail lacks the expected exact primary image." });
          }
          passes.push({ path: record.detail, product: record.id, images });
        }
      }
    } finally {
      const canceledThenLoaded = networkErrors.filter(([url, code]) =>
        /ABORTED/i.test(code ?? "") && responses.get(url)?.status === 200);
      const failed = networkErrors.filter(error => !canceledThenLoaded.includes(error));
      const summary = {
        browser: browserName, version: browser.version(), profile: { name, ...profile }, base: base.href,
        manifestSha256: digest, expectedReviewProducts: Object.keys(products).length,
        routes: new Set(passes.filter(row => !row.product && !row.galleries).map(row => row.path)).size,
        imageChecks: passes.reduce((total, row) => total + row.images.length, 0),
        catalogueChecks: passes.reduce((total, row) => total + (row.checked?.length ?? 0), 0),
        distinctResponseUrls: responses.size, issues, errors, networkErrors: failed, canceledThenLoaded, searches, galleries, passes
      };
      writeFileSync(join(output, `${browserName}-${name}.json`), JSON.stringify(summary, null, 2) + "\n", "utf8");
      console.log(JSON.stringify({ ...summary, passes: undefined }));
      await context.close();
      assert.deepEqual(errors, [], "No page errors during the image review.");
      assert.deepEqual(failed, [], "No unresolved local image requests should fail.");
      assert.deepEqual(issues, [], "Resolve the recorded image defects.");
    }
  }
  assert.equal((await loadManifest()).digest, digest, "The review manifest changed during the run.");
} finally {
  await browser.close();
}
