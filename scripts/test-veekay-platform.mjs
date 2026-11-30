// Run against scripts/preview-veekay.py. The test never sends an enquiry.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const origin = "http://127.0.0.1:" + (process.env.VEEKAY_PREVIEW_PORT ?? "4178");
const driver = process.env.VEEKAY_CDP_DRIVER
  ?? join(homedir(), ".agents", "skills", "design-taste-frontend", "scripts", "lib", "cdp.mjs");
const { Browser } = await import(pathToFileURL(resolve(driver)).href);
const screenshots = process.env.VEEKAY_SCREENSHOTS;
if (screenshots) mkdirSync(screenshots, { recursive: true });

const routes = [
  "/", "/about.html", "/contact.html", "/products.html", "/machine.html?m=ysr-3224", "/enquiry.html",
  "/printers/uv-flatbed/", "/printers/mimaki-jfx200-2513-ex/", "/printers/dye-sublimation/",
  "/printers/mimaki-ts100-1600/", "/printers/eco-solvent/", "/printers/mimaki-jv330-160/",
  "/applications/rigid-signage/", "/resources/", "/support/"
];
const dimensions = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "laptop", width: 1280, height: 800 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "mobile", width: 390, height: 844, mobile: true, dsf: 2 }
];

for (const route of routes) {
  const response = await fetch(origin + route);
  assert.equal(response.status, 200, route);
  assert.equal(response.headers.get("x-robots-tag"), "noindex, follow", route);
  const markup = await response.text();
  assert.match(markup, /<meta name="robots" content="noindex,\s*follow"/);
  if (route.startsWith("/printers/") || route.startsWith("/applications/")) {
    assert.match(markup, /<h1>.+<\/h1>/, route);
    assert.doesNotMatch(markup, /docan|3x5|3 × 5/i, route);
  }
}
for (const route of ["/knowledge/veekay/README.md", "/docs/LOCAL_COLLABORATION.md",
  "/content/veekay-platform.json", "/js/catalogue.js", "/js/catalogue-market.js",
  "/js/CATALOGUE.js", "/js/catalogue.js.", "/js/catalogue%2dmarket.js",
  "/scripts/preview-veekay.py", "/printers/absent/", "/assets/"]) {
  assert.equal((await fetch(origin + route)).status, 404, route);
}
const catalogue = await fetch(origin + "/js/platform-catalogue.js").then(r => r.text());
assert.doesNotMatch(catalogue, /"specs"|docan-h1000|3x5-ft-uv-printer|"3x4 ft"/i);

const browser = await Browser.launch();
let checked = 0;
const pressEnter = async page => {
  for (const type of ["keyDown", "keyUp"]) {
    await page.send("Input.dispatchKeyEvent", {
      type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13,
      ...(type === "keyDown" ? { text: "\r", unmodifiedText: "\r" } : {})
    });
  }
  await new Promise(resolve => setTimeout(resolve, 120));
};
try {
  for (const size of dimensions) {
    const page = await browser.newPage({ ...size, reducedMotion: size.name === "mobile" });
    const failed = [];
    browser.on(page.sessionId, "Network.responseReceived", ({ response }) => {
      if (response.status >= 400 && response.url.startsWith(origin)) failed.push(response.url);
    });
    await page.send("Network.enable");
    await page.send("Network.setBlockedURLs", { urls: ["https://fonts.googleapis.com/*", "https://fonts.gstatic.com/*"] });

    for (const route of routes) {
      await page.goto(origin + route, { settleMs: 120 });
      const view = await page.eval(() => ({
        heading: document.querySelector("main h1")?.textContent.trim(),
        count: document.querySelectorAll("main h1").length,
        viewport: document.documentElement.clientWidth,
        content: document.documentElement.scrollWidth,
        broken: [...document.querySelectorAll("main img[fetchpriority=high]")]
          .some(image => image.complete && !image.naturalWidth)
      }));
      assert.ok(view.heading && view.count === 1, `${size.name} ${route} needs one main heading`);
      assert.ok(view.content <= view.viewport + 1, `${size.name} ${route} horizontal overflow: ${JSON.stringify(view)}`);
      assert.equal(view.broken, false, route);
      checked++;
    }

    // Strict separation: a photoed model shows its card directly; on the
    // no-photo build the products view stays empty and the cross-link carries
    // the query and hash into the catalogue view.
    await page.goto(origin + "/products.html?q=jfx2002513ex#uv", { settleMs: 180 });
    const emptyState = await page.eval(() => ({
      empty: Boolean(document.querySelector(".catalog-empty")),
      link: document.querySelector(".catalog-empty a")?.getAttribute("href")
    }));
    if (emptyState.empty) {
      assert.match(emptyState.link, /q=jfx2002513ex&view=catalogue#uv$/, "the cross-link must carry the query and hash");
      await page.goto(origin + emptyState.link, { settleMs: 180 });
      assert.equal(await page.eval(() => document.querySelector("#catalog-heading").textContent), "Catalogue");
    }
    assert.equal(await page.eval(() => document.querySelector("#catalog-status").textContent), "Showing 1 of 1 reference");
    assert.equal(await page.eval(() => document.querySelector(".catalog-card").pathname), "/printers/mimaki-jfx200-2513-ex/");
    await page.eval(() => document.querySelector(".catalog-card").focus());
    await pressEnter(page);
    await page.eval(() => document.readyState).catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 350));
    assert.equal(await page.eval(() => location.pathname), "/printers/mimaki-jfx200-2513-ex/");
    assert.match(await page.eval(() => document.querySelector("#specifications").textContent), /2,500 × 1,300 mm/);
    assert.equal(await page.eval(() => {
      const photo = document.querySelector("main figure img");
      return photo ? photo.naturalWidth > 0 : Boolean(document.querySelector(".platform-model-note a[href='#specifications']"));
    }), true);
    assert.equal(await page.eval(() => {
      let requested = false;
      const browserPrint = window.print;
      window.print = () => { requested = true; };
      document.querySelector("#specifications [data-print]").click();
      window.print = browserPrint;
      return requested;
    }), true);

    if (screenshots && ["desktop", "mobile"].includes(size.name)) {
      await page.screenshot({ path: join(screenshots, `model-${size.name}.png`), format: "png" });
    }

    // docan h1000 is a held record, so it matches no view; the no-photo build
    // offers an enquiry instead of a cross-link.
    await page.goto(origin + "/products.html?q=docan+h1000", { settleMs: 120 });
    assert.match(await page.eval(() => document.querySelector("#catalog-grid").textContent), /No products found/);
    assert.equal(await page.eval(() => document.querySelector(".catalog-empty a").pathname), "/enquiry.html");
    await page.eval(() => document.querySelector("#catalog-reset").click());
    const afterReset = await page.eval(() => ({
      status: document.querySelector("#catalog-status").textContent,
      link: document.querySelector(".catalog-empty a")?.textContent
    }));
    assert.match(afterReset.status, /0 references|Showing 12 of/, "reset returns the products view to its base state");
    if (/0 references/.test(afterReset.status)) {
      // No published photos: the products view stays empty and points at the catalogue.
      await page.goto(origin + "/products.html?view=catalogue", { settleMs: 120 });
      assert.match(await page.eval(() => document.querySelector("#catalog-status").textContent), /Showing 12 of 111/);
    }

    await page.goto(origin + "/machine.html?m=Mimaki%20TS100-160", { settleMs: 350 });
    assert.equal(await page.eval(() => location.pathname), "/printers/mimaki-ts100-1600/");
    assert.match(await page.eval(() => document.querySelector("main").textContent), /End of sale/i);
    await page.goto(origin + "/machine.html?m=mimaki-jfx200-2513-ex", { settleMs: 350 });
    assert.equal(await page.eval(() => location.pathname), "/printers/mimaki-jfx200-2513-ex/");
    await page.goto(origin + "/machine.html?m=3x5-ft-uv-printer", { settleMs: 120 });
    assert.equal(await page.eval(() => document.querySelector("main h1").textContent), "Product reference unavailable");

    await page.goto(origin + "/applications/rigid-signage/", { settleMs: 180 });
    await page.eval(() => {
      for (const [id, value] of Object.entries({
        "sheet-material": "acrylic", width: "1200", depth: "2400", thickness: "6", "image-width": "1000"
      })) document.getElementById(id).value = value;
      document.querySelector("#sheet-fit button").focus();
    });
    await pressEnter(page);
    assert.match(await page.eval(() => document.getElementById("sheet-result").textContent), /Add both artwork dimensions/);
    await page.eval(() => {
      document.getElementById("image-depth").value = "2100";
      document.querySelector("#sheet-fit button").focus();
    });
    await pressEnter(page);
    assert.match(await page.eval(() => document.getElementById("sheet-result").textContent), /within the stated limits/);
    if (screenshots && size.name === "desktop") {
      await page.screenshot({ path: join(screenshots, "sheet-check-desktop.png"), format: "png", fullPage: true });
    }
    await page.eval(() => {
      document.querySelector("#thickness").value = "51";
      document.querySelector("#sheet-fit button").focus();
    });
    await pressEnter(page);
    assert.match(await page.eval(() => document.getElementById("sheet-result").textContent), /exceeds the stated media height/);
    await page.eval(() => document.querySelector("#sheet-enquiry").focus());
    await pressEnter(page);
    await new Promise(resolve => setTimeout(resolve, 320));
    assert.deepEqual(await page.eval(() => [
      location.pathname, ...["intent", "machine", "material", "width", "depth", "thickness", "image-width", "image-depth"]
        .map(id => document.getElementById(id)?.value)
    ]), ["/enquiry.html", "sample", "mimaki-jfx200-2513-ex", "acrylic", "1200", "2400", "51", "1000", "2100"]);
    assert.equal(await page.eval(() => location.hash), "");
    assert.equal(await page.eval(() => new URL(location.href).searchParams.has("width")), false);
    await page.eval(() => document.querySelector("#enquiry-form button[type=submit]").focus());
    await pressEnter(page);
    assert.match(await page.eval(() => document.getElementById("enquiry-summary").value), /Artwork depth — 2100 mm/);
    assert.match(await page.eval(() => document.getElementById("enquiry-email").getAttribute("href")), /^mailto:.*\?subject=/);
    assert.equal(await page.eval(() => document.activeElement.id), "enquiry-preview-title");
    assert.equal(await page.eval(() => performance.getEntriesByType("resource").filter(r =>
      ["xmlhttprequest", "fetch", "beacon"].includes(r.initiatorType)).length), 0);
    if (screenshots && size.name === "mobile") {
      await page.screenshot({ path: join(screenshots, "prepared-brief-mobile.png"), format: "png", fullPage: true });
    }
    assert.deepEqual(failed, [], size.name);
    const jsErrors = page.consoleErrors.filter(message => !/ERR_BLOCKED_BY_CLIENT/.test(String(message)));
    assert.deepEqual(jsErrors, [], size.name);
    await page.close();
    console.log(`${size.name}: ${routes.length} routes and keyboard catalogue → model → fit → local brief passed.`);
  }

  const withoutJs = await browser.newPage({ width: 390, height: 844, mobile: true });
  await withoutJs.send("Emulation.setScriptExecutionDisabled", { value: true });
  await withoutJs.goto(origin + "/printers/mimaki-jfx200-2513-ex/", { settleMs: 160 });
  assert.match(await withoutJs.eval(() => document.querySelector("#specifications").textContent), /2,500 × 1,300 mm/);
  await withoutJs.goto(origin + "/enquiry.html", { settleMs: 160 });
  assert.equal(await withoutJs.eval(() => Boolean(document.querySelector("main a[href^='tel:']"))), true);
  console.log(`${checked} responsive route checks, preview boundaries and no-script model and contact verified.`);
} finally {
  await browser.close();
}
