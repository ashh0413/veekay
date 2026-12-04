(() => {
  "use strict";

  const form = document.querySelector("#contact-enquiry");
  const email = document.querySelector("#contact-email").href;
  const message = form.elements.message;
  const draft = document.querySelector("#contact-draft");
  const draftTitle = document.querySelector("#contact-draft-title");
  const draftLink = document.querySelector("#contact-draft-link");
  const draftNote = document.querySelector("#contact-draft-note");
  const copyField = document.querySelector("#contact-copy-field");

  form.addEventListener("input", () => {
    message.setCustomValidity("");
    draft.hidden = true;
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    const text = message.value.trim();
    if (!text) {
      message.setCustomValidity("Enter a short message for the team.");
      message.reportValidity();
      return;
    }

    const name = form.elements.customer.value.trim();
    const body = ["Hello Vee Kay Enterprises,", "", text];
    if (name) body.push("", name);
    const subject = form.elements.topic.value;
    const content = body.join("\r\n");
    const href = `${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(content)}`;
    const fits = href.length <= 1900;

    draftLink.href = fits ? href : `${email}?subject=${encodeURIComponent(subject)}`;
    draftLink.textContent = fits ? "Open email draft" : "Open email to paste message";
    draftNote.textContent = fits
      ? "Review and send it from your email app."
      : "Copy the message below and paste it into your email draft.";
    copyField.hidden = fits;
    copyField.querySelector("textarea").value = content;
    draft.hidden = false;
    draftTitle.focus();
  });

  form.hidden = false;
})();
