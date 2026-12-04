(() => {
  "use strict";

  const form = document.getElementById("enquiry-form");
  const field = id => document.getElementById(id);
  const intent = field("intent");
  const machine = field("machine");
  const application = field("application");
  const format = field("format");
  const material = field("material");
  const city = field("city");
  const preview = field("enquiry-preview");
  const summary = field("enquiry-summary");
  const status = field("form-status");
  const email = field("enquiry-email");
  const directEmail = email.href;
  const params = new URLSearchParams(location.search);
  const jobParams = new URLSearchParams(location.hash.slice(1));
  const dimensions = [
    ["Width", field("width")], ["Sheet depth", field("depth")], ["Thickness", field("thickness")],
    ["Artwork width", field("image-width")], ["Artwork depth", field("image-depth")]
  ];

  const allProducts = new Map([...VEEKAY_PRODUCTS, ...MARKET_PRODUCTS].map(product => [product.id, product]));
  const products = [...allProducts.values()]
    .filter(product => !veekayCatalogueProductIsHeld(product.id))
    .sort((a, b) => a.name.localeCompare(b.name, "en-IN", { numeric: true }));
  const nameCounts = new Map();
  for (const product of products) {
    nameCounts.set(product.name, (nameCounts.get(product.name) ?? 0) + 1);
  }
  const machineSearch = field("machine-search");
  const searchStatus = field("machine-search-status");
  const jobDetails = field("enquiry-job-details");
  const dimensionDetails = field("enquiry-dimension-details");
  const searchKey = value => value.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const machineChoices = products.map(product => {
    const label = nameCounts.get(product.name) === 1 ? product.name : `${product.name} (${product.id})`;
    const aliases = Object.keys(PRODUCT_ALIASES).filter(alias => PRODUCT_ALIASES[alias] === product.id);
    return {
      id: product.id, label, brand: searchKey(product.brand ?? ""),
      modelKeys: [product.name, product.id, ...aliases].map(searchKey)
    };
  });

  function filterMachines() {
    const selection = machine.value;
    const query = searchKey(machineSearch.value);
    const exactMatches = query ? machineChoices.filter(choice => choice.modelKeys.includes(query)) : [];
    const matches = exactMatches.length ? exactMatches : machineChoices.filter(choice =>
      choice.brand.includes(query) || choice.modelKeys.some(key => key.includes(query)));
    const matchingIds = new Set(matches.map(choice => choice.id));
    machine.replaceChildren(new Option("Choose later", ""));
    for (const choice of machineChoices) {
      if (matchingIds.has(choice.id) || choice.id === selection) machine.add(new Option(choice.label, choice.id));
    }
    machine.value = selection;
    searchStatus.textContent = query
      ? matches.length === 1 ? "1 matching machine. Select it below." : `${matches.length} matching machines.`
      : "";
    return matches;
  }
  filterMachines();

  function resolveMachine(key) {
    if (!key || key.length > 120) return undefined;
    const alias = Object.hasOwn(PRODUCT_ALIASES, key) ? PRODUCT_ALIASES[key] : "";
    const match = allProducts.get(key) ?? allProducts.get(alias);
    if (match) return match;
    const named = [...allProducts.values()].filter(product => product.name === key);
    return named.length === 1 ? named[0] : undefined;
  }

  function selectFromLink(control) {
    const value = (control === material ? jobParams.get("material") : null) ?? params.get(control.id);
    if (Array.from(control.options).some(option => option.value === value)) control.value = value;
  }

  function setVisible(group, visible) {
    group.hidden = !visible;
    if (group instanceof HTMLFieldSetElement) group.disabled = !visible;
  }

  function updateContext() {
    const value = intent.value;
    const isSample = value === "sample";
    form.closest("main").classList.toggle("sample-enquiry", isSample);
    field("enquiry-title").textContent = isSample ? "Discuss a material sample" : "Prepare your enquiry";
    field("sample-intro").hidden = !isSample;
    field("sample-sidebar").hidden = !isSample;
    const job = ["quote", "sample", "technical"].includes(value);
    const needsLocation = value === "quote" || value === "service";
    setVisible(jobDetails, job);
    field("enquiry-job").disabled = !job;
    setVisible(field("enquiry-part-details"), value === "compatibility");
    setVisible(field("enquiry-compatibility"), value === "compatibility");
    setVisible(field("enquiry-location"), needsLocation);
    city.disabled = !needsLocation;
    const needsDepth = job && format.value !== "roll";
    setVisible(field("enquiry-depth"), needsDepth);
    field("depth").disabled = !needsDepth;
    field("depth-slider").disabled = !needsDepth;
  }

  function updateShortlist() {
    const link = field("enquiry-shortlist");
    const selection = machine.value;
    const summary = field("enquiry-machine-summary");
    summary.textContent = selection ? "Machine: " + machine.selectedOptions[0].textContent : "Add a machine (optional)";
    link.href = selection && selection !== "mimaki-ts100-160" ? "quote/?item=" + encodeURIComponent(selection) : "quote/";
  }

  function invalidateBrief() {
    if (preview.hidden) return;
    preview.hidden = true;
    summary.value = "";
    email.href = directEmail;
    status.textContent = "Prepare the brief again to include your latest changes.";
  }

  function prepareBrief(event) {
    event.preventDefault();
    const request = intent.selectedOptions[0].textContent;
    const model = allProducts.get(machine.value);
    const subject = model ? `${request} · ${model.name}` : request;
    const content = ["Hello Vee Kay Enterprises,", "", subject];
    if (model) content.push(`Machine reference — ${model.id}`);
    if (!field("enquiry-job").disabled) {
      if (application.value) content.push(`Application — ${application.selectedOptions[0].textContent}`);
      if (format.value) content.push(`Feed format — ${format.selectedOptions[0].textContent}`);
      if (material.value) content.push(`Material — ${material.selectedOptions[0].textContent}`);
      for (const [label, control] of dimensions) {
        if (control.disabled || !control.value) continue;
        const measurement = parseVeekayMillimetres(control.value);
        if (!measurement) {
          status.textContent = `${label} needs a positive measurement up to 100,000 mm.`;
          jobDetails.open = true;
          dimensionDetails.open = true;
          control.focus();
          return;
        }
        content.push(`${label} — ${measurement.text} mm`);
      }
    }
    const details = [
      ["Installation location", city],
      ["Installed printhead", field("head")],
      ["Ink or part code", field("part")]
    ];
    for (const [label, control] of details) {
      const value = control.value.trim();
      if (!control.matches(":disabled") && value) content.push(`${label} — ${value}`);
    }
    const topics = [...form.querySelectorAll('input[name="enquiry-topic"]:checked')].map(control => control.value);
    if (topics.length) content.push("Interested in — " + topics.join(", "));
    const notes = field("message").value.trim();
    if (notes) content.push("", notes);
    if (content.length === 3) {
      status.textContent = "Add a machine or some details to prepare your brief.";
      field("message").focus();
      return;
    }
    summary.value = content.join("\n");
    const query = new URLSearchParams({ subject, body: content.join("\r\n") }).toString().replaceAll("+", "%20");
    const draft = `${directEmail}?${query}`;
    const draftFits = draft.length <= 1900;
    email.href = draftFits ? draft : directEmail;
    email.textContent = draftFits ? "Open email draft" : "Open blank email draft";
    field("enquiry-send-guide").textContent = draftFits
      ? "Copy the brief or open a draft to send from your email app."
      : "Copy the full brief and paste it into a blank email draft.";
    preview.hidden = false;
    status.textContent = "";
    field("enquiry-preview-title").focus();
  }

  const linkMachine = params.get("machine");
  const matched = resolveMachine(linkMachine);
  if (matched && !veekayCatalogueProductIsHeld(matched.id)) {
    machine.value = matched.id;
  } else if (linkMachine) {
    const note = field("enquiry-machine-note");
    note.textContent = "Choose a machine below or share the nameplate details so the team can help identify it.";
    note.hidden = false;
  }
  for (const control of [intent, application, format, material]) selectFromLink(control);
  let invalidMeasurement = false;
  for (const [, control] of dimensions) {
    const value = jobParams.get(control.id) ?? params.get(control.id) ?? "";
    if (!value) continue;
    const measurement = parseVeekayMillimetres(value);
    if (measurement) control.value = measurement.text;
    else invalidMeasurement = true;
  }
  if (jobParams.has("material") || dimensions.some(([, control]) => jobParams.has(control.id))) {
    history.replaceState(history.state, "", location.pathname + location.search);
  }
  for (const [, control] of dimensions) {
    const slider = field(control.id + "-slider");
    function describeSlider() {
      slider.setAttribute("aria-valuetext", slider.value === "0" ? "Not set" : slider.value + " mm");
    }
    function syncSlider() {
      slider.value = parseVeekayMillimetres(control.value)?.value ?? 0;
      describeSlider();
    }
    slider.addEventListener("input", () => {
      control.value = slider.value === "0" ? "" : slider.value;
      describeSlider();
    });
    control.addEventListener("input", syncSlider);
    syncSlider();
  }
  field("enquiry-measurement-note").hidden = !invalidMeasurement;
  dimensionDetails.open = invalidMeasurement || dimensions.some(([, control]) => control.value);
  jobDetails.open = dimensionDetails.open || Boolean(application.value || format.value || material.value);
  updateContext();
  updateShortlist();
  form.addEventListener("submit", prepareBrief);
  form.addEventListener("invalid", event => {
    if (!dimensionDetails.contains(event.target)) return;
    jobDetails.open = true;
    dimensionDetails.open = true;
  }, true);
  machineSearch.addEventListener("input", filterMachines);
  machineSearch.addEventListener("keydown", event => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const matches = filterMachines();
    if (matches.length === 1) {
      machine.value = matches[0].id;
      machine.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (matches.length) machine.focus();
  });
  form.addEventListener("input", event => {
    if (event.target !== machineSearch) invalidateBrief();
  });
  form.addEventListener("change", event => {
    if (event.target === machineSearch) return;
    if (event.target === intent || event.target === format) updateContext();
    if (event.target === machine) {
      machineSearch.value = "";
      filterMachines();
      field("enquiry-machine-note").hidden = true;
      updateShortlist();
    }
    invalidateBrief();
  });
  field("enquiry-copy").addEventListener("click", async () => {
    const text = summary.value;
    try {
      await navigator.clipboard.writeText(text);
      if (summary.value === text) status.textContent = "Brief copied. Paste it into your preferred contact channel.";
    } catch {
      if (summary.value === text) {
        summary.focus();
        summary.select();
        status.textContent = "Brief selected. Use your device’s Copy command.";
      }
    }
  });
  form.hidden = false;
})();
