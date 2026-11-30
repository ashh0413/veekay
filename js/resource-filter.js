function makeVeekayDocumentMatcher(query) {
  const compact = value => value.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const tokens = query.toLowerCase().split(/\s+/)
    .map(token => token.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")).filter(Boolean);
  const revisionToken = /^v?\d+(?:\.\d+)+$/;
  const revisions = tokens.filter(token => revisionToken.test(token)).map(token => token.replace(/^v/, ""));
  const words = tokens.filter(token => !revisionToken.test(token)
    && !(revisions.length && ["version", "revision"].includes(token))).map(compact).filter(Boolean);
  return (text, revision = "") => revisions.every(value => revision === value)
    && words.every(word => compact(text).includes(word));
}

(() => {
  "use strict";
  const search = document.querySelector("#document-query");
  if (!search) return;
  const groups = [...document.querySelectorAll("main .platform-rows, main .platform-source-list")];
  const status = document.querySelector("#document-status");
  const records = groups.map(group => [...group.children].map(entry => [entry, entry.textContent]));

  function filter() {
    const matches = makeVeekayDocumentMatcher(search.value);
    let total = 0;
    records.forEach((rows, index) => {
      let count = 0;
      for (const [row, text] of rows) {
        row.hidden = !matches(text, row.dataset.revision);
        if (!row.hidden) count++;
      }
      groups[index].parentElement.hidden = count === 0;
      total += count;
    });
    status.textContent = total
      ? `${total} ${total === 1 ? "reference" : "references"}`
      : "No matching reference. Try a model code, an exact revision or a shorter search.";
  }

  search.addEventListener("input", filter);
  search.closest("section").hidden = false;
  filter();
})();
