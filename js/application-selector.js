(() => {
  "use strict";

  const picker = document.getElementById("job-picker");
  const guides = {
    rigid: "rigid-signage/", flexible: "flexible-signage/", textile: "textile/",
    labels: "labels-packaging/", packaging: "packaging-workflow/", fabrication: "cutting-engraving/"
  };
  if (!picker) {
    const params = new URLSearchParams(location.search);
    const application = params.get("application");
    if (!Object.hasOwn(guides, application)) return;
    const jobContext = new URLSearchParams({ application });
    const feed = params.get("format");
    if (["sheet", "roll", "both"].includes(feed)) jobContext.set("format", feed);
    const material = params.get("material");
    if (["acrylic", "glass", "wood", "metal", "vinyl", "polyester", "cotton", "label-stock", "paperboard", "other"].includes(material)) {
      jobContext.set("material", material);
    }
    const actions = document.querySelector(".platform-intro .platform-actions");
    let hasBriefAction = false;
    for (const link of document.querySelectorAll("main a[href]")) {
      const target = new URL(link.href);
      if (target.origin !== location.origin || !["/enquiry", "/enquiry.html"].includes(target.pathname)) continue;
      const intent = target.searchParams.get("intent") ?? "quote";
      if (!["quote", "sample", "technical"].includes(intent)) continue;
      for (const [key, value] of jobContext) target.searchParams.set(key, value);
      link.href = target;
      if (actions?.contains(link)) hasBriefAction = true;
    }
    if (actions && !hasBriefAction) {
      const link = document.createElement("a");
      link.className = "button button-outline";
      link.href = "/enquiry?" + jobContext;
      link.textContent = "Continue to enquiry with this job";
      actions.append(link);
    }
    return;
  }
  const job = document.getElementById("job-type");
  const feed = document.getElementById("job-feed");
  const material = document.getElementById("job-material");
  const answer = document.getElementById("job-answer");
  const matches = document.getElementById("job-matches");
  const title = document.getElementById("job-recommendation-title");
  const actions = document.getElementById("job-actions");
  const guide = document.getElementById("job-guide");
  const enquiry = document.getElementById("job-enquiry");
  const catalogue = new Map([...VEEKAY_PRODUCTS, ...MARKET_PRODUCTS]
    .filter(product => !veekayCatalogueProductIsHeld(product.id))
    .map(product => [product.id, product]));

  const rigidMedia = ["acrylic", "glass", "wood", "metal", "paperboard"];
  const fabric = ["cotton", "polyester"];
  const flatbeds = [
    ["mimaki-jfx200-2513-ex", "UV flatbed for rigid sheets and panels."],
    ["docan-h3000m", "Large-format UV flatbed option."]
  ];
  const hybrid = [["mimaki-uj330h-160", "Hybrid UV printer with sheet and roll feed."]];
  const directTextile = ["ysr-3224", "Direct-to-fabric reactive printing for natural fibres."];
  const dyeSublimation = ["mimaki-ts330-1600", "Dye-sublimation transfer for polyester."];
  const printAndCut = ["mimaki-ucjv330-160", "Roll-fed UV print and contour cut."];
  const filmTransfer = ["mimaki-ujv300dtf-75", "Prints to transfer film for decorating compatible hard surfaces."];

  function recommend(application, format, stock) {
    const isKnown = stock && stock !== "other";
    const isRigid = rigidMedia.includes(stock);
    const isFabric = fabric.includes(stock);
    if (application === "rigid") {
      if (format === "roll" || (isKnown && !isRigid)) {
        return { message: "For rigid panels, select sheets or rigid pieces and a rigid material. For roll vinyl, choose Flexible graphics." };
      }
      if (format === "both") {
        return { message: "Start with a hybrid UV printer if you need to feed both rigid sheets and rolls.", products: hybrid };
      }
      return { message: "Start with a UV flatbed. Check your sheet size, thickness and ink adhesion before ordering.", products: flatbeds };
    }
    if (application === "flexible") {
      if (isRigid || isFabric || format === "sheet") {
        return { message: "These flexible graphics recommendations need roll-fed sign media. Choose Rigid signage for rigid sheets or Printed textiles for fabric." };
      }
      if (format === "both") {
        return { message: "A hybrid UV printer is a starting point for both sheets and rolls.", products: hybrid };
      }
      return { message: "Compare roll-fed options for flexible graphics. Choose print and cut if your graphics need contour cutting.", products: [
        ["mimaki-jv330-160", "Eco-solvent printer for roll-fed signage and graphics."], printAndCut
      ] };
    }
    if (application === "textile") {
      if ((isKnown && !isFabric) || ["sheet", "both"].includes(format)) {
        return { message: "The textile machines here are for roll-fed fabric or transfer paper. Select a fabric and choose Rolls, or ask about your setup." };
      }
      if (stock === "cotton") return { message: "For cotton, start with direct textile printing. Confirm the fibre and finishing process.", products: [directTextile] };
      if (stock === "polyester") return { message: "For polyester, start with dye-sublimation transfer. Confirm the fabric and heat-transfer setup.", products: [dyeSublimation] };
      return { message: "The fibre determines the process. Compare direct textile printing for cotton with dye-sublimation transfer for polyester.", products: [directTextile, dyeSublimation] };
    }
    if (application === "labels") {
      if (isFabric || (isRigid && (stock === "paperboard" || format === "roll")) || (format === "sheet" && (stock === "vinyl" || stock === "label-stock"))) {
        return { message: "For roll labels, choose label stock and Rolls. For hard-surface transfers, choose the surface being decorated or leave feed unspecified." };
      }
      if (isRigid) return { message: "For transfers to hard surfaces, print onto transfer film first. Test the target surface and adhesion.", products: [filmTransfer] };
      if (stock === "label-stock" || stock === "vinyl" || format === "roll") {
        return { message: "Start with a roll-fed print-and-cut machine. Check the label stock, liner and finishing requirements.", products: [printAndCut] };
      }
      return { message: "Compare roll labels with hard-surface transfers. They use different media and finishing steps.", products: [printAndCut, filmTransfer] };
    }
    if (application === "packaging") {
      if (format === "roll" || (isKnown && stock !== "paperboard")) {
        return { message: "These packaging options are for flat paperboard samples. For roll labels or film, choose Labels or surface transfers." };
      }
      return { message: "Start with a UV flatbed for printing paperboard proofs. Plan cutting and folding separately.", products: flatbeds };
    }
    if (stock === "wood" && format !== "roll") {
      return { message: "Start with a CNC router for wood or MDF. Confirm the tooling and required finish.", products: [["cnc-wood-cutting-machine", "CNC routing and cutting for wood and sheet goods."]] };
    }
    return { message: "Choose tooling around the exact material and whether you need to cut, engrave or mark it. Share the job for a model recommendation." };
  }

  function renderMatches(recommendations) {
    matches.replaceChildren();
    for (const [id, reason] of recommendations) {
      const product = catalogue.get(id);
      const item = document.createElement("li");
      const link = document.createElement("a");
      link.className = "text-link";
      link.href = VEEKAY_REVIEWED_ROUTES[id] ? "/" + VEEKAY_REVIEWED_ROUTES[id] : "/machine?m=" + encodeURIComponent(id);
      link.textContent = product.name;
      const detail = document.createElement("p");
      detail.textContent = reason;
      item.append(link, detail);
      matches.append(item);
    }
  }

  const initial = new URLSearchParams(location.search);
  const inputs = { application: job, format: feed, material };
  for (const [key, control] of Object.entries(inputs)) {
    const value = initial.get(key);
    if (control && Array.from(control.options).some(option => option.value === value)) control.value = value;
  }

  function update() {
    const path = guides[job.value];
    const context = new URLSearchParams();
    if (path) context.set("application", job.value);
    if (feed.value) context.set("format", feed.value);
    if (material.value) context.set("material", material.value);
    const current = new URL(location.href);
    for (const key of Object.keys(inputs)) {
      if (context.has(key)) current.searchParams.set(key, context.get(key));
      else current.searchParams.delete(key);
    }
    if (current.href !== location.href) history.replaceState(history.state, "", current);

    actions.hidden = !path;
    if (!path) {
      answer.textContent = "Choose the work you make to get a recommendation.";
      title.hidden = true;
      matches.hidden = true;
      matches.replaceChildren();
      return;
    }
    const result = recommend(job.value, feed.value, material.value);
    const recommendations = (result.products ?? []).filter(([id]) => catalogue.has(id));
    title.hidden = recommendations.length === 0;
    matches.hidden = title.hidden;
    answer.textContent = result.message;
    renderMatches(recommendations);
    guide.href = path + "?" + context;
    context.set("intent", "quote");
    if (recommendations.length === 1) context.set("machine", recommendations[0][0]);
    enquiry.href = "/enquiry?" + context;
  }

  job.addEventListener("change", update);
  feed.addEventListener("change", update);
  material?.addEventListener("change", update);
  update();
  picker.hidden = false;
})();
