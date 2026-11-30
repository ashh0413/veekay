// Run on the local preview with CHROME_PATH set to Chrome or Edge.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

const parser = readFileSync(new URL("../js/measurement-value.js", import.meta.url), "utf8");
const parse = runInNewContext(parser + "\nparseVeekayMillimetres");
for (const input of ["1200", "0.123", "0.1234", "000.123400", ".05", "2e-4", "1e+5"]) {
  assert.equal(parse(input).text, input);
  assert.equal(parse(input).value, Number(input));
}
for (const input of [null, 4, "", " 4", "4\n", "0", "-1", "+4", "1.", "1e999", "1e-999", "Infinity", "0x10", "１００", "100000.1"]) {
  assert.equal(parse(input), null, JSON.stringify(input));
}

const driver = process.env.VEEKAY_CDP_DRIVER
  ?? join(homedir(), ".agents", "skills", "design-taste-frontend", "scripts", "lib", "cdp.mjs");
const { Browser } = await import(pathToFileURL(driver).href);
const home = "http://127.0.0.1:" + (process.env.VEEKAY_PREVIEW_PORT ?? "4185");
const browser = await Browser.launch();
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
try {
  const page = await browser.newPage({width: 390, height: 844, mobile: true, reducedMotion: true});
  await page.send("Network.enable");
  await page.send("Network.setBlockedURLs", {urls: ["https://fonts.googleapis.com/*", "https://fonts.gstatic.com/*"]});
  const requests = [];
  browser.on(page.sessionId, "Network.requestWillBeSent", ({type, request}) => {
    if (type === "Document" && request.url.includes("/enquiry.html")) requests.push(request.url);
  });
  const pathname = () => page.eval(() => location.pathname);
  const contents = id => page.eval(id => document.getElementById(id).textContent, id);
  const input = id => page.eval(id => document.getElementById(id).value, id);
  async function fill(values) {
    await page.eval(values => {
      for (const [id, next] of Object.entries(values)) {
        const control = document.getElementById(id);
        control.value = next;
        control.dispatchEvent(new Event("input", {bubbles: true}));
      }
    }, values);
  }
  async function press(selector) {
    await page.eval(selector => document.querySelector(selector).focus(), selector);
    await page.send("Input.dispatchKeyEvent", {type: "keyDown", key: "Enter", code: "Enter", text: "\r", unmodifiedText: "\r", windowsVirtualKeyCode: 13});
    await page.send("Input.dispatchKeyEvent", {type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13});
    await delay(200);
  }
  async function sheet() {
    await page.goto(home + "/applications/rigid-signage/", {settleMs: 120});
  }
  const base = {"sheet-material": "acrylic", width: "1200.1234", depth: "2400.123",
    thickness: "6", "image-width": "1000", "image-depth": "2100.1234"};
  async function confirmBrief(thickness) {
    assert.equal(await pathname(), "/enquiry.html");
    assert.equal(await input("machine"), "mimaki-jfx200-2513-ex");
    assert.equal(await input("intent"), "sample");
    assert.equal(await input("format"), "sheet");
    assert.equal(await input("material"), "acrylic");
    for (const [id, expected] of Object.entries({...base, thickness})) {
      if (id !== "sheet-material") assert.equal(await input(id), expected, id);
    }
    assert.equal(await page.eval(() => location.hash), "");
    assert.equal(await page.eval(() => document.getElementById("enquiry-measurement-note").hidden), true);
    await press('#enquiry-form button[type="submit"]');
    const brief = await input("enquiry-summary");
    assert.ok(brief.includes("Thickness — " + thickness + " mm"));
    assert.ok(brief.includes("Width — 1200.1234 mm"));
    assert.ok(brief.includes("Artwork depth — 2100.1234 mm"));
  }

  for (const thickness of ["6", "0.123", "0.1234", "0.001234"]) {
    await sheet();
    await fill({...base, thickness});
    await press('#sheet-fit button[type="submit"]');
    assert.match(await contents("sheet-result"), /within the stated limits/);
    await press("#sheet-enquiry");
    await confirmBrief(thickness);
  }

  await sheet();
  await fill(base);
  await press('#sheet-fit button[type="submit"]');
  await fill({thickness: "5"});
  assert.match(await contents("sheet-result"), /changed/);
  await press("#sheet-enquiry");
  await confirmBrief("5");
  assert.doesNotMatch(await input("enquiry-summary"), /Thickness — 6 mm/);

  await sheet();
  await fill({...base, "image-depth": ""});
  await press("#sheet-enquiry");
  assert.equal(await pathname(), "/applications/rigid-signage/");
  assert.match(await contents("sheet-result"), /Add both artwork dimensions/);
  await fill({"image-depth": "2100", thickness: "0"});
  await press("#sheet-enquiry");
  assert.equal(await pathname(), "/applications/rigid-signage/");
  assert.match(await contents("sheet-result"), /positive measurement/);

  await page.goto(home + "/enquiry.html?intent=sample&format=sheet#thickness=invalid", {settleMs: 120});
  assert.equal(await page.eval(() => document.getElementById("enquiry-measurement-note").hidden), false);
  assert.ok(requests.slice(0, 5).every(url => !new URL(url).searchParams.has("thickness") && !new URL(url).searchParams.has("width")));
  assert.equal(requests.length, 6);
  console.log((process.env.CHROME_PATH ?? "Default Chromium") + ": exact decimals, changed context, invalid inputs and private URL handoff passed.");
} finally {
  await browser.close();
}
