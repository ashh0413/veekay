(() => {
  "use strict";

  const controls = document.querySelector("#compare-controls");
  if (!controls) return;
  const { families, models } = VEEKAY_COMPARISON;
  const family = document.querySelector("#compare-family");
  const options = document.querySelector("#compare-options");
  const results = document.querySelector("#compare-results");
  const status = document.querySelector("#compare-status");
  const quote = document.querySelector("#compare-quote");
  const print = document.querySelector("#compare-print");
  const uvExample = document.querySelector("#compare-uv-example");
  const params = new URLSearchParams(location.search);
  const max = 3;

  function element(tag, content) {
    const node = document.createElement(tag);
    if (content) node.textContent = content;
    return node;
  }

  function link(label, url) {
    const node = element("a", label);
    node.className = "text-link";
    node.href = url;
    return node;
  }

  function modelLink(model) {
    return link(model.name, "../" + model.url);
  }

  function appendSource(cell, model) {
    cell.append(link("Manufacturer specification", model.source.url), element("small", model.source.observed));
  }

  function mobileComparison(current, fields) {
    const comparison = element("div");
    comparison.className = "compare-breakdown";
    comparison.setAttribute("role", "group");
    comparison.setAttribute("aria-label", "Manufacturer specifications for the selected models");

    function appendMeasurement(label, fillValues, useModelLinks = false) {
      const measurement = element("section");
      const values = element("dl");
      for (const model of current) {
        const pair = element("div");
        const name = element("dt");
        name.append(useModelLinks ? modelLink(model) : model.name);
        const value = element("dd");
        fillValues(value, model);
        pair.append(name, value);
        values.append(pair);
      }
      measurement.append(element("h3", label), values);
      comparison.append(measurement);
    }

    for (const [key, label] of fields) {
      appendMeasurement(label, (value, model) => { value.textContent = model.attributes[key]; });
    }
    appendMeasurement("Manufacturer source and review date", appendSource, true);
    return comparison;
  }

  function chooseFamily(selection) {
    const ids = families[family.value].ids;
    const checked = [...new Set(selection.filter(id => ids.includes(id)))].slice(0, max);
    options.replaceChildren(...ids.map(id => {
      const label = element("label");
      const input = element("input");
      input.type = "checkbox";
      input.value = id;
      input.checked = checked.includes(id);
      label.append(input, document.createTextNode(models[id].name));
      return label;
    }));
    render();
  }

  function render() {
    const inputs = [...options.querySelectorAll("input")];
    const current = inputs.filter(input => input.checked).map(input => models[input.value]);
    const ready = current.length >= 2;
    for (const input of inputs) input.disabled = current.length === max && !input.checked;
    quote.hidden = !ready;
    print.hidden = !ready;
    if (uvExample) uvExample.hidden = !ready || family.value !== "uv-flatbed";
    results.replaceChildren();
    status.textContent = ready
      ? `${current.length} models selected. Compare matching manufacturer limits.`
      : "Choose at least two models to compare.";
    if (!ready) {
      results.append(element("p", "The comparison will place each labelled measurement beside its corresponding model."));
    } else {
      const fields = Object.entries(families[family.value].fields);
      const table = element("table");
      table.append(element("caption", "Manufacturer specifications for the selected models"));
      const header = table.createTHead().insertRow();
      const first = element("th", "Measurement");
      first.scope = "col";
      header.append(first);
      for (const model of current) {
        const cell = element("th");
        cell.scope = "col";
        cell.append(modelLink(model));
        header.append(cell);
      }
      const rows = table.createTBody();
      for (const [key, label] of fields) {
        const row = rows.insertRow();
        const heading = element("th", label);
        heading.scope = "row";
        row.append(heading);
        for (const model of current) row.insertCell().textContent = model.attributes[key];
      }
      const sources = rows.insertRow();
      const sourceLabel = element("th", "Manufacturer source and review date");
      sourceLabel.scope = "row";
      sources.append(sourceLabel);
      for (const model of current) appendSource(sources.insertCell(), model);
      const viewport = element("div");
      viewport.className = "compare-scroll";
      viewport.setAttribute("role", "region");
      viewport.setAttribute("aria-label", "Model specification comparison");
      viewport.append(table);
      results.append(viewport, mobileComparison(current, fields),
        element("p", "Confirm your material, clearance, the configuration and commercial terms with Vee Kay."));
      const quoteParams = new URLSearchParams();
      for (const model of current) quoteParams.append("item", model.id);
      quote.href = "../quote/?" + quoteParams.toString();
    }
    const address = new URL(location.href);
    address.search = "";
    address.searchParams.set("family", family.value);
    for (const model of current) address.searchParams.append("model", model.id);
    history.replaceState(history.state, "", address);
  }

  for (const [key, group] of Object.entries(families)) family.add(new Option(group.name, key));
  if (!family.options.length) {
    results.append(element("p", "No reviewed group has enough comparable models yet."));
    return;
  }
  if (family.options.length === 1) {
    family.closest("label").hidden = true;
    options.parentElement.querySelector("legend").textContent = "Choose " + families[family.options[0].value].name;
  }
  family.value = Object.hasOwn(families, params.get("family")) ? params.get("family") : family.options[0].value;
  const selected = params.getAll("model");
  const validChoice = selected.some(id => families[family.value].ids.includes(id));
  chooseFamily(validChoice ? selected : families[family.value].ids.slice(0, 2));
  family.addEventListener("change", () => chooseFamily(families[family.value].ids.slice(0, 2)));
  options.addEventListener("change", render);
  print.addEventListener("click", () => window.print());
  controls.hidden = false;
})();
