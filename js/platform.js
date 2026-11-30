(() => {
  "use strict";

  for (const button of document.querySelectorAll("[data-print]")) {
    button.addEventListener("click", () => window.print());
    button.hidden = false;
  }

  const form = document.querySelector("#sheet-fit");
  if (!form) return;

  const result = document.querySelector("#sheet-result");
  const enquiry = document.querySelector("#sheet-enquiry");
  const dimensions = ["width", "depth", "thickness", "image-width", "image-depth"];
  const fits = (a, b, width, depth) => (a <= width && b <= depth) || (b <= width && a <= depth);
  const material = form.elements.material;
  const incomingMaterial = new URLSearchParams(location.search).get("material");
  if ([...material.options].some(option => option.value === incomingMaterial)) material.value = incomingMaterial;

  let checked = false;
  form.addEventListener("input", () => {
    result.textContent = checked ? "Measurements changed. Check again or continue with the updated values." : "";
  });
  form.addEventListener("invalid", () => {
    result.textContent = "Check the highlighted measurement before continuing.";
  }, true);

  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = new FormData(form);
    const measurements = new Map();
    for (const key of dimensions) {
      const field = form.elements[key];
      if (!field.value && !field.required) continue;
      const measurement = parseVeekayMillimetres(field.value);
      if (!measurement) {
        result.textContent = "Enter a positive measurement of up to 100,000 mm.";
        field.focus();
        return;
      }
      measurements.set(key, measurement);
    }
    const [width, depth, thickness, artWidth, artDepth] = dimensions.map(key => measurements.get(key)?.value);

    if (Boolean(artWidth) !== Boolean(artDepth)) {
      result.textContent = "Add both artwork dimensions to check the printed area.";
      form.elements[artWidth ? "image-depth" : "image-width"].focus();
      return;
    }

    const problems = [];
    if (!fits(width, depth, Number(form.dataset.width), Number(form.dataset.depth))) {
      problems.push("The full sheet exceeds the stated dimensions.");
    }
    if (thickness > Number(form.dataset.height)) {
      problems.push("The thickness exceeds the stated media height.");
    }
    if (artWidth && !fits(artWidth, artDepth, Number(form.dataset.artWidth), Number(form.dataset.artDepth))) {
      problems.push("The artwork exceeds the stated printable area.");
    }
    if (artWidth && !fits(artWidth, artDepth, width, depth)) {
      problems.push("The artwork is larger than your sheet.");
    }
    checked = true;
    result.textContent = problems.length
      ? problems.join(" ")
      : (artWidth ? "The sheet and artwork are within the stated limits." : "The sheet is within the stated size and thickness limits.")
        + " Confirm material compatibility, working clearance and finish with Vee Kay.";
    if (event.submitter === enquiry) {
      const destination = new URL(form.dataset.enquiryUrl, document.baseURI);
      const job = new URLSearchParams();
      for (const [key, measurement] of measurements) job.set(key, measurement.text);
      if (data.get("material")) job.set("material", data.get("material"));
      destination.hash = job.toString();
      location.assign(destination);
    }
  });
  form.hidden = false;
  enquiry.hidden = false;
})();
