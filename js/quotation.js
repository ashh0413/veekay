(() => {
  "use strict";

  const field = id => document.getElementById(id);
  const tool = field("quote-tool");
  if (!tool || typeof VEEKAY_PRODUCTS === "undefined" || typeof MARKET_PRODUCTS === "undefined") return;

  const maxLines = 8;
  const search = field("quote-search");
  const picker = field("quote-product");
  const listing = field("quote-lines");
  const notes = field("quote-notes");
  const draft = field("quote-draft");
  const copy = field("quote-copy");
  const download = field("quote-download");
  const print = field("quote-print");
  const scenario = field("quote-scenario");
  const testButton = field("quote-submit-test");
  const testStatus = field("quote-test-status");
  const lineStatus = field("quote-line-status");
  const briefStatus = field("quote-brief-status");
  const endpoint = new URL("../api/preview-intake", location.href);
  const roles = { alternative: "Alternative", required: "Required together" };
  let testAttempt;
  let demoSignature;
  let saving = false;

  const products = new Map([...VEEKAY_PRODUCTS, ...MARKET_PRODUCTS]
    .filter(product => product.id !== "mimaki-ts100-160" && !veekayCatalogueProductIsHeld(product.id))
    .sort((a, b) => a.name.localeCompare(b.name, "en-IN", { numeric: true }))
    .map(product => [product.id, product]));

  function key(value) {
    return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  function resolveProduct(reference) {
    if (!reference || reference.length > 120) return undefined;
    const alias = Object.hasOwn(PRODUCT_ALIASES, reference) ? PRODUCT_ALIASES[reference] : "";
    if (products.has(reference) || products.has(alias)) return products.get(reference) ?? products.get(alias);
    const matching = [...products.values()].filter(product => key(product.name) === key(reference) || key(product.id) === key(reference));
    return matching.length === 1 ? matching[0] : undefined;
  }

  function rows() {
    return Array.from(listing.children);
  }

  function renderPicker() {
    const previous = picker.value;
    const selected = new Set(rows().map(row => row.dataset.productId));
    const searchTerm = key(search.value);
    const results = [...products.values()].filter(product => !selected.has(product.id)
      && (key(product.name).includes(searchTerm) || key(product.id).includes(searchTerm)));
    const emptyLabel = results.length ? "Choose a product" : "No matching products";
    picker.replaceChildren(new Option(emptyLabel, ""));
    for (const product of results) picker.add(new Option(`${product.name} — ${product.id}`, product.id));
    if (results.some(product => product.id === previous)) picker.value = previous;
    field("quote-matches").textContent = selected.size >= maxLines
      ? `This brief can include up to ${maxLines} products.`
      : results.length ? `${results.length} catalogue ${results.length === 1 ? "reference" : "references"} to choose from.`
        : "Try another model name or ID.";
    picker.disabled = results.length === 0 || selected.size >= maxLines;
    field("quote-add-button").disabled = picker.disabled;
  }

  function appendProduct(product) {
    const row = field("quote-line-template").content.firstElementChild.cloneNode(true);
    const link = row.querySelector("[data-model-link]");
    const reviewedRoute = VEEKAY_REVIEWED_ROUTES[product.id];
    link.textContent = product.name;
    link.href = reviewedRoute ? `../${reviewedRoute}` : `../machine.html?m=${encodeURIComponent(product.id)}`;
    row.dataset.productId = product.id;
    row.querySelector("[data-model-id]").textContent = product.id;
    row.querySelector("[data-quantity]").setAttribute("aria-label", `Quantity for ${product.name}`);
    row.querySelector("[data-role]").setAttribute("aria-label", `Quote role for ${product.name}`);
    row.querySelector("[data-remove]").setAttribute("aria-label", `Remove ${product.name}`);
    listing.append(row);
  }

  function readLines() {
    const lines = [];
    for (const row of rows()) {
      const quantity = row.querySelector("[data-quantity]");
      const role = row.querySelector("[data-role]").value;
      const id = row.dataset.productId;
      if (!products.has(id) || !quantity.validity.valid || !Object.hasOwn(roles, role)) return undefined;
      lines.push({ id, qty: quantity.valueAsNumber, role });
    }
    return lines;
  }

  function refreshDraft() {
    const lines = readLines();
    const ready = Boolean(lines?.length);
    const signature = ready && scenario.value ? JSON.stringify([scenario.value, lines]) : "";
    field("quote-empty").hidden = rows().length !== 0;
    field("quote-review-link").hidden = !ready;
    copy.disabled = !ready;
    download.disabled = !ready;
    print.disabled = !ready;
    testButton.disabled = !signature || saving;
    if (demoSignature !== signature) {
      demoSignature = signature;
      testAttempt = undefined;
      testStatus.textContent = "";
    }
    if (!ready) {
      draft.value = "";
      field("quote-print-content").textContent = "";
      briefStatus.textContent = lines ? "" : "Enter a whole-number quantity from 1 to 99 on each line.";
      return;
    }
    const content = ["Hello Vee Kay Enterprises,", "", "Please prepare an itemised quotation for these products.", ""];
    for (const line of lines) {
      const product = products.get(line.id);
      content.push(`${product.name} (${line.id})`, `Quantity ${line.qty} · ${roles[line.role]}`, "");
    }
    if (notes.value.trim()) content.push("Job notes", notes.value.trim(), "");
    content.push("Please confirm the exact configuration, lead time, installation terms and quote validity.");
    draft.value = content.join("\n");
    field("quote-print-content").textContent = draft.value;
    briefStatus.textContent = "";
  }

  search.addEventListener("input", renderPicker);
  field("quote-add").addEventListener("submit", event => {
    event.preventDefault();
    const product = products.get(picker.value);
    if (!product || rows().length >= maxLines || rows().some(row => row.dataset.productId === product.id)) return;
    appendProduct(product);
    search.value = "";
    renderPicker();
    refreshDraft();
    search.focus();
    lineStatus.textContent = `Added ${product.name}.`;
  });
  listing.addEventListener("input", refreshDraft);
  listing.addEventListener("change", refreshDraft);
  listing.addEventListener("click", event => {
    const button = event.target.closest("[data-remove]");
    if (!button) return;
    const row = button.closest(".quote-line");
    const product = products.get(row.dataset.productId);
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    renderPicker();
    refreshDraft();
    (next?.querySelector("[data-remove]") ?? search).focus();
    lineStatus.textContent = `Removed ${product.name}.`;
  });
  notes.addEventListener("input", refreshDraft);
  scenario.addEventListener("change", refreshDraft);

  copy.addEventListener("click", async () => {
    const text = draft.value;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (draft.value === text) briefStatus.textContent = "Brief copied. Paste it into your message to Vee Kay when ready.";
    } catch {
      if (draft.value === text) {
        draft.focus();
        draft.select();
        briefStatus.textContent = "Brief selected. Use your device’s Copy command.";
      }
    }
  });
  download.addEventListener("click", () => {
    if (!draft.value) return;
    const url = URL.createObjectURL(new Blob([draft.value], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "vee-kay-quotation-brief.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    briefStatus.textContent = "Text download requested. Attach the file to your message to Vee Kay.";
  });
  print.addEventListener("click", () => {
    if (draft.value) window.print();
  });

  async function enableDemo() {
    if (!["127.0.0.1", "localhost", "[::1]"].includes(location.hostname) || !globalThis.crypto?.randomUUID) return;
    try {
      const response = await fetch(endpoint, {
        cache: "no-store", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(4000)
      });
      if (response.ok && (await response.json()).enabled === true) field("quote-demo").hidden = false;
    } catch {
      // The quotation brief works independently of optional local intake.
    }
  }

  field("quote-demo-form").addEventListener("submit", async event => {
    event.preventDefault();
    const lines = readLines();
    if (field("quote-demo").hidden || !lines?.length || !scenario.value || saving) return;
    testAttempt ??= { mode: "demo", key: crypto.randomUUID(), scenario: scenario.value, lines };
    const submitted = testAttempt;
    saving = true;
    testButton.disabled = true;
    testStatus.textContent = "Saving test request on this device…";
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        referrerPolicy: "no-referrer", body: JSON.stringify(submitted), signal: AbortSignal.timeout(8000)
      });
      if (testAttempt !== submitted) return;
      if (response.status === 409) {
        testAttempt = undefined;
        testStatus.textContent = "This test key is already in use. Save the local test request again to start a fresh test.";
        return;
      }
      if (!response.ok) throw new Error("Local intake returned an error");
      const result = await response.json();
      if (testAttempt !== submitted) return;
      if (result.status !== "stored_locally" || typeof result.receipt !== "string" || !result.receipt
        || typeof result.reused !== "boolean") throw new Error("Invalid local intake response");
      testStatus.textContent = result.reused
        ? `Existing test receipt ${result.receipt}. No duplicate saved.`
        : `Local test receipt ${result.receipt}. Saved on this device only.`;
    } catch {
      if (testAttempt === submitted) testStatus.textContent = "The test could not confirm a save. Retry to check the same request.";
    } finally {
      saving = false;
      testButton.disabled = !demoSignature;
    }
  });

  const params = new URLSearchParams(location.search);
  const references = [...params.getAll("item"), params.get("machine")].filter(Boolean);
  const selected = new Map();
  let skipped = false;
  for (const reference of references) {
    const product = resolveProduct(reference);
    if (product) selected.set(product.id, product);
    else skipped = true;
  }
  for (const product of [...selected.values()].slice(0, maxLines)) appendProduct(product);
  if (selected.size > maxLines) lineStatus.textContent = `Added the first ${maxLines} products from the shortlist.`;
  else if (skipped) lineStatus.textContent = selected.size
    ? "Some linked products could not be included. Review the shortlist before sharing."
    : "The linked products are unavailable for this brief. Choose a model from the catalogue.";
  renderPicker();
  refreshDraft();
  field("quote-fallback").hidden = true;
  tool.hidden = false;
  void enableDemo();
})();
