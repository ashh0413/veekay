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
  const send = field("quote-send");
  const sendOptions = field("quote-send-options");
  const email = field("quote-email");
  const whatsapp = field("quote-whatsapp");
  const sendGuide = field("quote-send-guide");
  const emailAddress = email.href;
  const whatsappAddress = whatsapp.href;
  const emailSubject = "Equipment quotation request";
  const print = field("quote-print");
  const lineStatus = field("quote-line-status");
  const briefStatus = field("quote-brief-status");
  const roles = { alternative: "Alternative", required: "Required together" };
  let sharedDraft = "";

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
    for (const product of results) picker.add(new Option(product.name, product.id));
    if (results.some(product => product.id === previous)) picker.value = previous;
    else if (searchTerm && results.length === 1) picker.value = results[0].id;
    field("quote-matches").textContent = selected.size >= maxLines
      ? `This brief can include up to ${maxLines} products.`
      : results.length ? (searchTerm ? `${results.length} matching ${results.length === 1 ? "product" : "products"}.` : "")
        : "Try another model name or ID.";
    picker.disabled = results.length === 0 || selected.size >= maxLines;
    field("quote-add-button").disabled = picker.disabled;
  }

  function appendProduct(product) {
    const row = field("quote-line-template").content.firstElementChild.cloneNode(true);
    const link = row.querySelector("[data-model-link]");
    const reviewedRoute = VEEKAY_REVIEWED_ROUTES[product.id];
    link.textContent = product.name;
    link.href = reviewedRoute ? `../${reviewedRoute}` : `/machine?m=${encodeURIComponent(product.id)}`;
    row.dataset.productId = product.id;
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

  function setSendOptions(open) {
    if (open) prepareSendLinks();
    sendOptions.hidden = !open;
    send.setAttribute("aria-expanded", String(open));
  }

  function prepareSendLinks() {
    const text = draft.value;
    if (text === sharedDraft) return;
    sharedDraft = text;
    const emailQuery = new URLSearchParams({ subject: emailSubject, body: text.replaceAll("\n", "\r\n") });
    const emailUrl = emailAddress + "?" + emailQuery.toString().replaceAll("+", "%20");
    const whatsappUrl = whatsappAddress + "?" + new URLSearchParams({ text }).toString().replaceAll("+", "%20");
    const emailFits = emailUrl.length <= 1900;
    const whatsappFits = whatsappUrl.length <= 7500;
    email.href = emailFits ? emailUrl : emailAddress + "?subject=" + encodeURIComponent(emailSubject);
    whatsapp.href = whatsappFits ? whatsappUrl : whatsappAddress;
    if (emailFits && whatsappFits) {
      sendGuide.textContent = "Review your message in the app before sending.";
    } else {
      const channel = emailFits ? "WhatsApp" : whatsappFits ? "email" : "either app";
      sendGuide.textContent = "For " + channel + ", use Copy brief first, then paste the full message in the app.";
    }
  }

  function refreshDraft() {
    const lines = readLines();
    const ready = Boolean(lines?.length);
    field("quote-empty").hidden = rows().length !== 0;
    field("quote-review-link").hidden = !ready;
    copy.disabled = !ready;
    send.disabled = !ready;
    print.disabled = !ready;
    field("quote-brief-heading").closest("section").hidden = !rows().length;
    if (!ready) {
      setSendOptions(false);
      sharedDraft = "";
      email.href = emailAddress;
      whatsapp.href = whatsappAddress;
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
    if (notes.value.trim()) content.push("Requirements", notes.value.trim(), "");
    content.push("Please confirm the exact configuration, lead time, installation terms and quote validity.");
    draft.value = content.join("\n");
    if (!sendOptions.hidden) prepareSendLinks();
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

  copy.addEventListener("click", async () => {
    const text = draft.value;
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (draft.value === text) briefStatus.textContent = "Brief copied. Paste it into your message to Vee Kay when ready.";
    } catch {
      if (draft.value === text) {
        field("quote-preview").open = true;
        draft.focus();
        draft.select();
        briefStatus.textContent = "Brief selected. Use your device’s Copy command.";
      }
    }
  });
  send.addEventListener("click", () => setSendOptions(sendOptions.hidden));
  field("quote-share-actions").addEventListener("keydown", event => {
    if (event.key !== "Escape" || sendOptions.hidden || (event.target !== send && !sendOptions.contains(event.target))) return;
    setSendOptions(false);
    send.focus();
  });
  print.addEventListener("click", () => {
    if (draft.value) window.print();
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
})();
