// Exercise the published local HTML, separate browser engines and optional accessibility audit.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const root = fileURLToPath(new URL("../", import.meta.url));
const base = "http://127.0.0.1:" + (process.env.VEEKAY_PREVIEW_PORT ?? "4189");
const playwrightEntry = process.env.VEEKAY_PLAYWRIGHT_ENTRY;
assert.ok(playwrightEntry, "Set VEEKAY_PLAYWRIGHT_ENTRY to the local Playwright index.mjs");
const { chromium, firefox } = await import(pathToFileURL(playwrightEntry).href);
const mode = process.env.VEEKAY_TEST_BROWSER ?? "chrome";
const browser = mode === "firefox" ? await firefox.launch() : await chromium.launch({ channel: mode });
const resourceCode = readFileSync(join(root, "js/resource-filter.js"), "utf8");
const makeMatcher = runInNewContext(resourceCode + "\nmakeVeekayDocumentMatcher", {
  document: { querySelector: () => null }
});
for (const version of ["3.3", "v3.3", "version 3.3", "revision (3.3)"]) {
  assert.ok(makeMatcher(version)("EX operation manual", "3.3"));
  for (const wrong of ["", "3.1", "3.30", "3.3.1"]) assert.equal(makeMatcher(version)("Mimaki 330 manual", wrong), false);
}
assert.ok(makeMatcher("jfx2002513ex")("Mimaki JFX200-2513 EX"));
assert.ok(makeMatcher("330")("Mimaki 330 series"));

function nestedRoutes(rootPath) {
  return readdirSync(join(root, rootPath), { withFileTypes: true }).flatMap(entry =>
    entry.isDirectory() ? nestedRoutes(rootPath + entry.name + "/") : entry.name === "index.html" ? [rootPath] : []);
}

const routes = ["/", "/products.html", "/catalogue", "/about.html", "/contact.html", "/enquiry.html", "/machine.html?m=ysr-3224",
  ...["printers", "applications", "resources", "support", "consumables", "compare", "quote"]
    .flatMap(directory => nestedRoutes("/" + directory + "/"))];

const width = Number(process.env.VEEKAY_TEST_WIDTH ?? "390");
const context = await browser.newContext({
  viewport: { width, height: width > 1000 ? 900 : 844 }, reducedMotion: "reduce", acceptDownloads: true
});
await context.route(/https?:\/\/(?!127\.0\.0\.1:)/, request => request.abort());
await context.addInitScript(() => {
  let content = "";
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async value => { content = value; }, readText: async () => content }
  });
});
const page = await context.newPage();
const pageErrors = [];
const submissions = [];
page.on("pageerror", error => pageErrors.push(error.message));
page.on("request", request => { if (request.method() === "POST") submissions.push(request.url()); });
const field = id => page.locator("#" + id);
async function go(path) {
  const response = await page.goto(base + path);
  assert.equal(response.status(), 200, path);
  assert.equal(response.headers()["x-robots-tag"], "noindex, follow");
}
async function checkEnquiry(application, format, material, jobLabel) {
  await page.waitForURL("**/enquiry?*");
  await field("enquiry-form").waitFor();
  for (const [id, value] of Object.entries({ application, format, material })) assert.equal(await field(id).inputValue(), value);
  await page.getByRole("button", { name: "Prepare enquiry brief" }).click();
  assert.match(await field("enquiry-summary").inputValue(), new RegExp(jobLabel));
}

try {
  await go("/resources/documents/");
  for (const [query, name] of [["3.3", "JFX200"], ["3.1", "TS330"], ["1.2", "UJV300"], ["JFX2002513EX v3.3", "JFX200"]]) {
    await field("document-query").fill(query);
    assert.equal(await field("document-status").textContent(), "1 reference");
    const row = page.locator("[data-revision]:visible");
    assert.match(await row.locator("h3").textContent(), new RegExp(name));
    assert.match(await row.getByRole("link").first().getAttribute("href"), /^https:\/\/india\.mimaki\.com\/archives\/.*\.pdf$/);
  }
  await field("document-query").fill("3.30");
  assert.match(await field("document-status").textContent(), /No matching/);
  await field("document-query").fill("330");
  assert.ok(await page.getByRole("link", { name: "Mimaki JV330-160", exact: true }).isVisible());

  for (const [application, format, material, label] of [
    ["rigid", "sheet", "acrylic", "Rigid signage"],
    ["flexible", "roll", "vinyl", "Flexible graphics"],
    ["textile", "roll", "cotton", "Printed textiles"],
    ["labels", "roll", "label-stock", "Labels or surface transfers"],
    ["packaging", "sheet", "paperboard", "Printed packaging"],
    ["fabrication", "sheet", "wood", "Cutting or engraving"]
  ]) {
    await go("/applications/");
    await field("job-type").selectOption(application);
    await field("job-feed").selectOption(format);
    await field("job-material").selectOption(material);
    assert.ok(await field("job-enquiry").isVisible(), label);
    assert.ok(await page.locator("#job-matches li").count(), label);
    const enquiryParams = new URL(await field("job-enquiry").getAttribute("href"), base).searchParams;
    assert.equal(enquiryParams.get("application"), application, label);
    assert.equal(enquiryParams.get("format"), format, label);
    assert.equal(enquiryParams.get("material"), material, label);
    await field("job-guide").click();
    const guideParams = new URL(page.url()).searchParams;
    assert.equal(guideParams.get("application"), application, label);
    assert.equal(guideParams.get("format"), format, label);
    assert.equal(guideParams.get("material"), material, label);
    assert.ok(await page.locator("main h1").isVisible(), label);
  }
  await go("/applications/?application=labels&format=roll&material=label-stock");
  assert.equal(await field("job-type").inputValue(), "labels");
  assert.equal(await field("job-feed").inputValue(), "roll");
  assert.equal(await field("job-material").inputValue(), "label-stock");
  await field("job-guide").click();
  await page.getByRole("link", { name: "Continue to enquiry with this job" }).click();
  await checkEnquiry("labels", "roll", "label-stock", "Labels or surface transfers");
  await field("application").selectOption("packaging");
  await field("material").selectOption("paperboard");
  await page.getByRole("button", { name: "Prepare enquiry brief" }).click();
  assert.match(await field("enquiry-summary").inputValue(), /Application — Printed packaging/);
  assert.match(await field("enquiry-summary").inputValue(), /Material — Paperboard/);

  await go("/applications/rigid-signage/?application=rigid&format=sheet&material=glass");
  assert.equal(await field("sheet-material").inputValue(), "glass");
  for (const [id, value] of Object.entries({ width: "1200.1234", depth: "800.2345", thickness: "0.1234",
    "image-width": "1000.1234", "image-depth": "700.2345" })) await field(id).fill(value);
  await page.getByRole("button", { name: "Check dimensions", exact: true }).click();
  await field("thickness").fill("0.2234");
  await field("sheet-enquiry").click();
  await checkEnquiry("rigid", "sheet", "glass", "Rigid signage");
  assert.match(await field("enquiry-summary").inputValue(), /Artwork depth — 700\.2345 mm/);
  assert.match(await field("enquiry-summary").inputValue(), /Thickness — 0\.2234 mm/);
  assert.equal(new URL(page.url()).hash, "");

  await go("/enquiry.html");
  await field("enquiry-machine-details").locator("summary").click();
  await field("machine-search").waitFor();
  assert.equal(await field("enquiry-job-details").getAttribute("open"), null);
  await field("enquiry-job-details").locator("summary").first().click();
  assert.ok(await field("application").isVisible());
  assert.equal(await field("thickness").isVisible(), false);
  await field("enquiry-dimension-details").locator("summary").click();
  assert.ok(await field("thickness").isVisible());
  await field("machine-search").fill("JV330 160");
  assert.equal(await field("machine").locator("option").count(), 2);
  await field("machine-search").press("Enter");
  assert.equal(await field("machine").inputValue(), "mimaki-jv330-160");
  assert.equal(await field("enquiry-preview").isVisible(), false);
  await field("machine-search").fill("unknown test model");
  assert.match(await field("machine-search-status").textContent(), /0 matching machines/);
  assert.equal(await field("machine").inputValue(), "mimaki-jv330-160");

  await go("/products?view=catalogue&q=YSR%203224");
  const ysrCard = page.locator('.catalog-card[data-product-id="ysr-3224"]');
  await ysrCard.waitFor();
  assert.equal(new URL(page.url()).searchParams.has("view"), false);
  assert.equal(await field("catalog-search").inputValue(), "YSR 3224");
  assert.ok(await ysrCard.locator("img").evaluate(image => image.decode().then(() => image.naturalWidth > 0)));

  await go("/products.html?reviewed=1&q=jv330160#solvent");
  await page.locator(".catalog-card").first().click();
  await page.getByRole("link", { name: "Ask a technical question" }).click();
  await field("enquiry-form").waitFor();
  assert.equal(await field("machine").inputValue(), "mimaki-jv330-160");
  assert.equal(await field("intent").inputValue(), "technical");
  assert.equal(await field("format").inputValue(), "roll");
  assert.ok(await field("enquiry-job").isVisible());
  assert.equal(await field("enquiry-location").isVisible(), false);
  await field("intent").selectOption("service");
  assert.ok(await field("enquiry-location").isVisible());
  assert.equal(await field("enquiry-job").isVisible(), false);
  await go("/support/");
  await page.getByRole("link", { name: "Look after a Mimaki TS100-1600" }).click();
  await page.getByRole("link", { name: "Discuss parts or inks" }).click();
  await field("enquiry-form").waitFor();
  assert.equal(await field("intent").inputValue(), "compatibility");
  assert.equal(await field("machine").inputValue(), "mimaki-ts100-160");
  await field("enquiry-part-details").locator("summary").click();
  assert.ok(await field("part").isVisible());
  await go("/contact.html");
  await page.locator('main a[href*="intent=showroom"]').first().click();
  await field("enquiry-form").waitFor();
  assert.equal(await field("intent").inputValue(), "showroom");

  await go("/compare/?family=uv-flatbed&model=mimaki-jfx200-1213-ex&model=mimaki-jfx600-2531");
  await field("compare-uv-example").locator("summary").click();
  assert.match(await field("compare-uv-example").textContent(), /55 mm/);
  await field("compare-quote").click();
  await page.locator("#quote-lines [data-quantity]").first().fill("2");
  await page.locator("#quote-lines [data-role]").first().selectOption("required");
  await field("quote-preview").locator("summary").click();
  await field("quote-notes").fill("Synthetic capacity test");
  const prepared = await field("quote-draft").inputValue();
  assert.match(prepared, /Quantity 2 · Required together/);
  assert.match(prepared, /Quantity 1 · Alternative/);
  await field("quote-copy").click();
  await page.waitForFunction(() => document.querySelector("#quote-brief-status").textContent.includes("Brief copied"));
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), prepared);
  assert.equal(await field("quote-download").count(), 0);
  assert.equal(await page.getByRole("link", { name: "Contact Veekay" }).count(), 0);
  assert.equal(await field("quote-send-options").isVisible(), false);
  assert.equal(await field("quote-email").getAttribute("href"), "mailto:veekayenterprises1@gmail.com");
  await field("quote-send").focus();
  await page.keyboard.press("Enter");
  assert.equal(await field("quote-send").getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Tab");
  assert.equal(await field("quote-email").evaluate(link => document.activeElement === link), true);
  const email = new URL(await field("quote-email").getAttribute("href"));
  const whatsapp = new URL(await field("quote-whatsapp").getAttribute("href"));
  assert.equal(email.protocol, "mailto:");
  assert.equal(email.pathname, "veekayenterprises1@gmail.com");
  assert.equal(email.searchParams.get("subject"), "Equipment quotation request");
  assert.equal(email.searchParams.get("body")?.replaceAll("\r\n", "\n"), prepared);
  assert.equal(whatsapp.origin, "https://wa.me");
  assert.equal(whatsapp.pathname, "/919999936706");
  assert.equal(whatsapp.searchParams.get("text"), prepared);

  await field("quote-notes").fill("🧾".repeat(1000));
  const longBrief = await field("quote-draft").inputValue();
  assert.ok(longBrief.includes("🧾".repeat(1000)));
  assert.equal(new URL(await field("quote-email").getAttribute("href")).searchParams.has("body"), false);
  assert.equal(new URL(await field("quote-whatsapp").getAttribute("href")).searchParams.has("text"), false);
  assert.match(await field("quote-send-guide").textContent(), /Copy brief first/);
  await field("quote-email").focus();
  await page.keyboard.press("Escape");
  assert.equal(await field("quote-send-options").isVisible(), false);
  assert.equal(await field("quote-send").evaluate(button => document.activeElement === button), true);
  assert.deepEqual(submissions, [], "Preparing drafts and opening the channel chooser do not submit enquiry data");
  assert.deepEqual(pageErrors, []);
  console.log(`${mode} ${browser.version()}: manual revisions, six application briefs, edited decimals, model and owner support, showroom and RFQ email/WhatsApp drafts passed.`);

  const axePath = process.env.VEEKAY_AXE_ENTRY;
  if (axePath) {
    const violations = [];
    const performance = [];
    for (const route of routes) {
      await go(route);
      await page.addScriptTag({ path: axePath });
      const results = await page.evaluate(() => window.axe.run({
        runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] }
      }));
      for (const item of results.violations) {
        violations.push({ route, rule: item.id, targets: item.nodes.map(node => node.target.join(" ")).slice(0, 5) });
      }
      if (["/", "/products.html", "/resources/documents/", "/quote/"].includes(route)) {
        performance.push(await page.evaluate(path => {
          const nav = performance.getEntriesByType("navigation")[0];
          const total = performance.getEntriesByType("resource").reduce((size, entry) => size + (entry.encodedBodySize || 0), 0);
          return { path, domReadyMs: Math.round(nav.domContentLoadedEventEnd), resourceBytes: total };
        }, route));
      }
    }
    console.log(JSON.stringify({ browser: mode, width, auditedRoutes: routes.length, performance, violations }));
    assert.equal(violations.length, 0, "Review the listed accessibility findings");
  }
} finally {
  await browser.close();
}
