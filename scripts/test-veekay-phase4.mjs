// Exercises the Phase 4 site against the opt-in local preview. Only synthetic intake is submitted.
import assert from "node:assert/strict";
import { mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const base = "http://127.0.0.1:" + (process.env.VEEKAY_PREVIEW_PORT ?? "4184");
const root = fileURLToPath(new URL("../", import.meta.url));
const pathToDriver = process.env.VEEKAY_CDP_DRIVER
  ?? join(homedir(), ".agents", "skills", "design-taste-frontend", "scripts", "lib", "cdp.mjs");
const { Browser } = await import(pathToFileURL(resolve(pathToDriver)).href);
const screens = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "phone", width: 390, height: 844, mobile: true, dsf: 2 },
];
const artifacts = process.env.VEEKAY_SCREENSHOTS;
if (artifacts) mkdirSync(artifacts, { recursive: true });

function routesIn(path) {
  const entries = readdirSync(join(root, path), { withFileTypes: true });
  return entries.flatMap(entry => entry.isDirectory() ? routesIn(path + entry.name + "/") : entry.name === "index.html" ? [path] : []);
}

const routes = ["/", "/products.html", "/about.html", "/contact.html", "/enquiry.html", "/machine.html?m=ysr-3224",
  ...["printers/", "applications/", "resources/", "support/", "consumables/", "compare/", "quote/"]
    .flatMap(directory => routesIn(directory)).map(route => "/" + route)];
const linkDestinations = new Set();
const titles = new Set();
let productSchemas = 0;
for (const route of routes) {
  const response = await fetch(base + route);
  assert.equal(response.status, 200, route);
  assert.equal(response.headers.get("x-robots-tag"), "noindex, follow", route);
  const markup = await response.text();
  const title = markup.match(/<title>([^<]+)<\/title>/)?.[1];
  assert.ok(title && !titles.has(title), `Page title must be unique: ${route}`);
  titles.add(title);
  for (const match of markup.matchAll(/href="([^"#]+)"/g)) {
    const url = new URL(match[1].replaceAll("&amp;", "&"), base + route);
    if (url.origin === base) linkDestinations.add(url.pathname);
  }
  if (route.startsWith("/printers/mimaki-")) {
    const json = JSON.parse(markup.match(/<script type="application\/ld\+json">(.+?)<\/script>/)?.[1]);
    assert.equal(json["@type"], "Product");
    assert.equal(json.brand.name, "Mimaki");
    assert.ok(json.additionalProperty.length);
    assert.equal(Object.hasOwn(json, "offers"), false);
    assert.equal(Object.hasOwn(json, "aggregateRating"), false);
    productSchemas++;
  }
  if (route.includes("ujv300dtf-75")) {
    assert.match(markup, /650 mm/);
    assert.doesNotMatch(markup, /(?:620|640) mm/);
  }
}
for (const destination of linkDestinations) {
  assert.equal((await fetch(base + destination)).status, 200, destination);
}
assert.ok(productSchemas >= 9);
for (const route of ["/knowledge/veekay/README.md", "/content/veekay-expansion.json",
  "/docs/VEEKAY_CLIENT_VERIFICATION.md", "/js/catalogue.js", "/js/catalogue-market.js",
  "/scripts/veekay_demo_store.py", "/js/CATALOGUE.JS", "/priNotFound/"]) {
  assert.equal((await fetch(base + route)).status, 404, route);
}
const capability = await fetch(base + "/api/preview-intake").then(response => response.json());
assert.equal(capability.enabled, true, "Start preview-veekay.py with --demo-intake");

const browser = await Browser.launch();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const value = (page, selector) => page.eval(selector => document.querySelector(selector)?.value, selector);
const text = (page, selector) => page.eval(selector => document.querySelector(selector)?.textContent, selector);
async function change(page, selector, next) {
  await page.eval(([selector, next]) => {
    const input = document.querySelector(selector);
    input.value = next;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }, [selector, next]);
}
async function activate(page, selector) {
  await page.eval(selector => document.querySelector(selector).focus(), selector);
  await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13 });
  await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await wait(300);
}
let browserRoutes = 0;
try {
  for (const screen of screens) {
    const page = await browser.newPage({ ...screen, reducedMotion: screen.name === "phone" });
    const apiRequests = [], apiStatuses = [], localErrors = [];
    const performanceSamples = [];
    await page.send("Network.enable");
    await page.send("Network.setBlockedURLs", { urls: ["https://fonts.googleapis.com/*", "https://fonts.gstatic.com/*"] });
    browser.on(page.sessionId, "Network.responseReceived", ({ response }) => {
      if (response.url === base + "/api/preview-intake") apiStatuses.push(response.status);
      if (response.status >= 400 && response.url.startsWith(base)) localErrors.push(response.url);
    });
    browser.on(page.sessionId, "Network.requestWillBeSent", ({ request }) => {
      if (request.url === base + "/api/preview-intake" && request.method === "POST") apiRequests.push(JSON.parse(request.postData));
    });
    const go = route => page.goto(base + route, { settleMs: 70 });
    for (const route of routes) {
      await go(route);
      const view = await page.eval(() => ({
        headline: document.querySelectorAll("main h1").length,
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
      }));
      assert.equal(view.headline, 1, `${screen.name}: ${route}`);
      assert.ok(view.overflow <= 1, `${screen.name}: ${route} overflows by ${view.overflow}px`);
      if (["/", "/printers/mimaki-jfx200-1213-ex/", "/quote/"].includes(route)) {
        performanceSamples.push(await page.eval(route => {
          const nav = performance.getEntriesByType("navigation")[0];
          const image = document.querySelector('main img[fetchpriority="high"]');
          const imageLoad = image && performance.getEntriesByName(image.currentSrc)[0];
          return [route, Math.round(nav.domContentLoadedEventEnd), imageLoad?.encodedBodySize ?? 0];
        }, route));
      }
      browserRoutes++;
    }

    await go("/products.html?brand=mimaki&reviewed=1&q=jfx2001213ex#uv");
    assert.equal(await value(page, "#catalog-brand"), "mimaki");
    const emptyHref = await page.eval(() => document.querySelector(".catalog-empty a")?.getAttribute("href") ?? "");
    if (emptyHref) {
      // Strict no-photo build: the products view is empty, and the cross-link
      // carries every filter (brand, reviewed, query, hash) into the catalogue.
      assert.match(emptyHref, /brand=mimaki&reviewed=1&q=jfx2001213ex&view=catalogue#uv/);
      await activate(page, ".catalog-empty a");
      assert.equal(await text(page, "#catalog-heading"), "Catalogue");
    }
    assert.equal(await text(page, "#catalog-status"), "Showing 1 of 1 reference");
    await activate(page, ".catalog-card");
    assert.equal(await page.eval(() => location.pathname), "/printers/mimaki-jfx200-1213-ex/");
    assert.match(await text(page, "#specifications"), /1,270 × 1,300 mm/);
    await activate(page, '.platform-links a[href*="compare/"]');
    assert.match(await text(page, "#compare-status"), /at least two/);
    await page.eval(() => document.querySelector('#compare-options input[value="mimaki-jfx600-2531"]').click());
    assert.match(await text(page, "#compare-status"), /2 models selected/);
    assert.match(await text(page, "#compare-results"), /2,500 × 3,100 mm/);
    assert.equal(await page.eval(() => document.querySelector(".compare-scroll").tabIndex), 0);
    assert.equal(await page.eval(() => document.querySelectorAll("tbody th[scope=row]").length), 4);
    if (artifacts && screen.name === "desktop") {
      await page.screenshot({ path: join(artifacts, "compare-desktop.png"), format: "png" });
    }

    await activate(page, "#compare-quote");
    assert.equal(await page.eval(() => location.pathname), "/quote/");
    assert.equal(await page.eval(() => document.querySelectorAll("#quote-lines li").length), 2);
    await change(page, "#quote-lines [data-quantity]", "2");
    await change(page, "#quote-lines [data-role]", "required");
    await change(page, "#quote-notes", "PRIVATE_TEST_SENTINEL");
    assert.match(await value(page, "#quote-draft"), /PRIVATE_TEST_SENTINEL/);
    assert.equal(apiRequests.length, 0);
    await page.eval(() => { document.querySelector("#quote-demo").open = true; });
    await change(page, "#quote-scenario", "sheet-signage");
    await activate(page, "#quote-submit-test");
    assert.match(await text(page, "#quote-test-status"), /receipt/i);
    await activate(page, "#quote-submit-test");
    assert.equal(apiRequests.length, 2);
    assert.deepEqual(apiRequests[0], apiRequests[1]);
    assert.equal(apiRequests[0].mode, "demo");
    assert.equal(apiRequests[0].lines[0].qty, 2);
    assert.equal(apiRequests[0].lines[0].role, "required");
    assert.doesNotMatch(JSON.stringify(apiRequests), /PRIVATE_TEST_SENTINEL/);
    assert.ok(apiStatuses.includes(201) && apiStatuses.includes(200));
    if (artifacts && screen.name === "phone") {
      await page.screenshot({ path: join(artifacts, "quotation-phone.png"), format: "png", fullPage: true });
    }

    await go("/applications/");
    await change(page, "#job-type", "textile");
    await change(page, "#job-feed", "roll");
    assert.match(await text(page, "#job-answer"), /fibre/);
    await activate(page, "#job-guide");
    assert.equal(await page.eval(() => location.pathname), "/applications/textile/");
    assert.match(await text(page, "main"), /transfer/i);
    await go("/applications/printed-labels/");
    assert.match(await text(page, "main"), /registration|roll/i);
    assert.ok(await page.eval(() => [...document.querySelectorAll("main a")]
      .some(link => link.pathname === "/applications/packaging-workflow/")));
    await go("/resources/roll-width/");
    assert.match(await text(page, "main"), /1,620/);
    assert.match(await text(page, "main"), /1,610/);
    await go("/compare/?family=eco-solvent&model=mimaki-jv200-160&model=mimaki-jv330-160");
    assert.equal(await value(page, "#compare-family"), "eco-solvent");
    assert.match(await text(page, "#compare-results"), /1,610 mm/);
    assert.match(await text(page, "#compare-results"), /1,620 mm/);
    const { nodes } = await page.send("Accessibility.getFullAXTree");
    assert.ok(nodes.some(node => node.role?.value === "combobox" && node.name?.value === "Equipment family"));
    assert.ok(nodes.some(node => node.role?.value === "table" && /Manufacturer/.test(node.name?.value)));
    await go("/resources/documents/");
    await change(page, "#document-query", "jfx6002531");
    assert.match(await text(page, "#document-status"), /reference/);
    assert.ok(await page.eval(() => [...document.querySelectorAll("main .platform-rows > div, main .platform-source-list li")]
      .filter(item => !item.hidden).every(item => /2531/.test(item.textContent))));
    await change(page, "#document-query", "unknown-0000");
    assert.match(await text(page, "#document-status"), /No matching reference/);
    await go("/consumables/");
    await activate(page, 'main a[href*="intent=compatibility"]');
    assert.equal(await value(page, "#intent"), "compatibility");
    await change(page, "#head", "TEST-HEAD");
    await change(page, "#part", "TEST-INK");
    await activate(page, '#enquiry-form button[type="submit"]');
    assert.match(await value(page, "#enquiry-summary"), /TEST-INK/);
    assert.equal(apiRequests.length, 2, "Support handoff makes no intake request");
    assert.deepEqual(localErrors, []);
    assert.deepEqual(page.consoleErrors.filter(error => !/ERR_BLOCKED_BY_CLIENT/.test(String(error))), []);
    console.log(`${screen.name}: ${routes.length} routes, catalogue → quote/receipt, label and textile discovery, comparisons and parts journeys passed.`);
    console.log(`${screen.name} loopback samples [route, DOM ready ms, priority image bytes] ${JSON.stringify(performanceSamples)}`);
    await page.close();
  }
} finally {
  await browser.close();
}
console.log(`${browserRoutes} browser route checks | ${linkDestinations.size} internal link targets | ${productSchemas} product schemas validated.`);
