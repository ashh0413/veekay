(() => {
  "use strict";

  const picker = document.getElementById("job-picker");
  const choices = {
    rigid: ["rigid-signage/", "Start with the full sheet, artwork and thickness. Compare rigid-bed limits first.", "sheet"],
    flexible: ["flexible-signage/", "Check printable width, how the media loads and whether the finished graphic needs contour cutting.", "roll"],
    textile: ["textile/", "Start with fibre, printable width and finishing. Consider whether a transfer or direct workflow fits the job.", ""],
    labels: ["labels-packaging/", "Decide whether the job is a roll label, a variable mark or a decorative transfer. Each uses different equipment.", ""],
    packaging: ["packaging-workflow/", "Prepare the flat artwork, stock and assembled pack. Identify the cutting, folding and finishing steps.", ""],
    fabrication: ["cutting-engraving/", "Define the workpiece and the cutting or marking operation before discussing tooling.", ""]
  };
  if (!picker) {
    const params = new URLSearchParams(location.search);
    const application = params.get("application");
    if (!Object.hasOwn(choices, application)) return;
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
  const guide = document.getElementById("job-guide");
  const enquiry = document.getElementById("job-enquiry");
  const initial = new URLSearchParams(location.search);
  const inputs = { application: job, format: feed, material };
  for (const [key, control] of Object.entries(inputs)) {
    const value = initial.get(key);
    if (control && Array.from(control.options).some(option => option.value === value)) control.value = value;
  }

  function update() {
    const choice = choices[job.value];
    guide.hidden = !choice;
    const context = new URLSearchParams();
    if (choice) context.set("application", job.value);
    if (feed.value) context.set("format", feed.value);
    if (material?.value) context.set("material", material.value);
    const current = new URL(location.href);
    for (const key of Object.keys(inputs)) {
      if (context.has(key)) current.searchParams.set(key, context.get(key));
      else current.searchParams.delete(key);
    }
    if (current.href !== location.href) history.replaceState(history.state, "", current);
    const query = context.size ? "?" + context : "";
    enquiry.href = "/enquiry" + query;
    if (!choice) {
      answer.textContent = "Choose the work you make to find a starting point.";
      return;
    }
    const [path, advice, commonFeed] = choice;
    guide.href = path + query;
    const mixed = commonFeed && feed.value && feed.value !== "both" && commonFeed !== feed.value;
    answer.textContent = advice + (mixed ? " You selected a different feed format. Ask the technical team which process fits." : "");
  }

  job.addEventListener("change", update);
  feed.addEventListener("change", update);
  material?.addEventListener("change", update);
  update();
  picker.hidden = false;
})();
