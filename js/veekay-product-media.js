(() => {
  "use strict";

  const mounted = new WeakMap();
  const cardSizes = "(max-width: 520px) calc(45vw - 18px), (max-width: 740px) 42vw, (max-width: 1700px) 28vw, 465px";
  const detailSizes = "(max-width: 740px) 90vw, (max-width: 1700px) 44vw, 760px";

  function localSource(value) {
    if (typeof value !== "string" || !value.trim()) return "";
    try {
      const url = new URL(value, document.baseURI);
      if (url.origin === location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password) {
        return url.pathname + url.search;
      }
    } catch { /* Treat invalid URLs as missing imagery. */ }
    return "";
  }

  function dimensions(asset) {
    return Number.isInteger(asset.width) && asset.width > 0 && Number.isInteger(asset.height) && asset.height > 0;
  }

  function normalize(asset) {
    const src = localSource(asset?.src);
    if (!src || !dimensions(asset) || typeof asset.alt !== "string" || !asset.alt.trim()) return null;
    const candidates = new Map();
    const add = (value, descriptor) => {
      const source = localSource(value);
      if (source && /^(?:[1-9]\d*w|[1-9]\d*(?:\.\d+)?x)$/.test(descriptor) && !candidates.has(descriptor)) {
        candidates.set(descriptor, source);
      }
    };
    if (Array.isArray(asset.variants)) {
      for (const variant of asset.variants) {
        if (variant && dimensions(variant)) add(variant.src, variant.width + "w");
      }
    }
    if (!candidates.size && typeof asset.srcset === "string") {
      for (const entry of asset.srcset.split(",")) {
        const [source, descriptor, extra] = entry.trim().split(/\s+/);
        if (!extra) add(source, descriptor ?? "");
      }
    }
    const responsive = [...candidates].filter(([descriptor]) => descriptor.endsWith("w"));
    const sources = responsive.length ? responsive : [...candidates];
    sources.sort(([a], [b]) => parseFloat(a) - parseFloat(b));
    return {
      id: typeof asset.id === "string" ? asset.id : src,
      src, width: asset.width, height: asset.height, alt: asset.alt.trim(),
      caption: typeof asset.caption === "string" ? asset.caption.trim() : "",
      thumbnail: sources[0]?.[1] ?? src,
      fullSize: sources.at(-1)?.[1] ?? src,
      srcset: sources.map(([descriptor, source]) => source + " " + descriptor).join(", ")
    };
  }

  function element(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function button(action, label) {
    const node = element("button", "product-media__button");
    node.type = "button";
    node.dataset.mediaAction = action;
    node.textContent = label;
    return node;
  }

  function viewer({ withCaption = false, onState, fullSize = false, fitImage = false } = {}) {
    const figure = element("figure", "product-media__figure");
    const frame = element("div", "product-media__frame");
    const caption = element("figcaption", "product-media__caption");
    const captionText = element("span");
    caption.append(captionText);
    const fullSizeLink = fullSize ? element("a", "text-link product-media__full-size") : null;
    if (fullSizeLink) {
      fullSizeLink.target = "_blank";
      fullSizeLink.rel = "noopener";
      fullSizeLink.textContent = "Open full-size photo";
      caption.append(fullSizeLink);
    }
    const message = element("p", "product-media__status");
    message.setAttribute("role", "status");
    message.hidden = true;
    figure.append(frame, caption);

    function show(asset, { loading, sizes, priority }) {
      const img = element("img");
      img.dataset.assetId = asset.id;
      img.alt = asset.alt;
      img.width = asset.width;
      img.height = asset.height;
      img.loading = loading;
      img.decoding = "async";
      if (priority) img.fetchPriority = "high";
      let retry = Boolean(asset.srcset);
      img.addEventListener("load", () => {
        if (img.parentNode === frame) onState?.("ready");
      });
      img.addEventListener("error", () => {
        if (img.parentNode !== frame) return;
        if (retry) {
          retry = false;
          img.removeAttribute("srcset");
          img.removeAttribute("sizes");
          img.src = asset.src;
          return;
        }
        img.hidden = true;
        figure.hidden = true;
        message.textContent = "This product photo could not be loaded.";
        message.hidden = false;
        onState?.("unavailable");
      });
      message.hidden = true;
      figure.hidden = false;
      captionText.textContent = asset.caption;
      captionText.hidden = !withCaption || !asset.caption;
      caption.hidden = captionText.hidden && !fullSizeLink;
      if (fullSizeLink) fullSizeLink.href = asset.fullSize;
      if (fitImage) frame.style.setProperty("--product-photo-ratio", `${asset.width} / ${asset.height}`);
      onState?.("loading");
      frame.replaceChildren(img);
      if (asset.srcset) {
        img.sizes = loading === "lazy" ? `auto, ${sizes}` : sizes;
        img.srcset = asset.srcset;
      }
      img.src = asset.src;
    }

    return { figure, message, show };
  }

  function addGallery(host, photos, main, title, sizes) {
    const gallery = element("div", "product-media__controls");
    const choices = element("div", "product-media__thumbnails");
    choices.setAttribute("role", "group");
    choices.setAttribute("aria-label", "Choose a product photo");
    const count = element("p", "product-media__position");
    count.setAttribute("role", "status");
    let selected = 0;
    let overlay;

    function select(index) {
      if (index === selected) return;
      selected = index;
      for (const [position, thumbnail] of thumbnails.entries()) {
        thumbnail.setAttribute("aria-pressed", String(position === selected));
      }
      count.textContent = `${selected + 1} of ${photos.length} photos`;
      main.show(photos[selected], { loading: "eager", sizes });
      if (overlay?.dialog.open) overlay.show();
    }

    function step(direction) {
      return (selected + direction + photos.length) % photos.length;
    }

    function listenArrows(node, focusThumbnail = false) {
      node.addEventListener("keydown", event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        select(step(event.key === "ArrowLeft" ? -1 : 1));
        if (focusThumbnail) thumbnails[selected].focus();
      });
    }

    const thumbnails = photos.map((photo, index) => {
      const thumbnail = element("button", "product-media__thumbnail");
      thumbnail.type = "button";
      thumbnail.dataset.mediaThumbnail = String(index);
      thumbnail.setAttribute("aria-label", `View photo ${index + 1}: ${photo.alt}`);
      thumbnail.setAttribute("aria-pressed", String(index === selected));
      const image = element("img");
      image.alt = "";
      image.width = photo.width;
      image.height = photo.height;
      image.loading = "lazy";
      image.decoding = "async";
      image.addEventListener("error", () => image.hidden = true, { once: true });
      image.src = photo.thumbnail;
      const number = element("span");
      number.setAttribute("aria-hidden", "true");
      number.textContent = String(index + 1);
      thumbnail.append(number, image);
      thumbnail.addEventListener("click", () => select(index));
      return thumbnail;
    });
    count.textContent = `1 of ${photos.length} photos`;
    listenArrows(choices, true);
    choices.append(...thumbnails);
    gallery.append(choices, count);
    host.append(gallery);

    if (typeof HTMLDialogElement === "undefined" || typeof HTMLDialogElement.prototype.showModal !== "function") return;
    const open = button("open", "Enlarge photo");
    open.setAttribute("aria-haspopup", "dialog");
    gallery.append(open);
    open.addEventListener("click", () => {
      if (!overlay) {
        const dialog = element("dialog", "product-media__dialog");
        dialog.setAttribute("aria-label", `Product photos: ${title}`);
        const header = element("div", "product-media__dialog-header");
        const heading = element("p");
        heading.textContent = title;
        const close = button("close", "Close");
        const previous = button("previous", "Previous photo");
        const next = button("next", "Next photo");
        const footer = element("div", "product-media__dialog-controls");
        const position = element("p", "product-media__position");
        position.setAttribute("role", "status");
        const zoom = viewer({ withCaption: true, fullSize: true, fitImage: true });
        header.append(heading, close);
        footer.append(previous, position, next);
        dialog.append(header, zoom.figure, zoom.message, footer);
        host.append(dialog);
        close.addEventListener("click", () => dialog.close());
        previous.addEventListener("click", () => select(step(-1)));
        next.addEventListener("click", () => select(step(1)));
        dialog.addEventListener("close", () => open.focus());
        listenArrows(dialog);
        overlay = { dialog, close, show() {
          position.textContent = `${selected + 1} of ${photos.length} photos`;
          zoom.show(photos[selected], { loading: "eager", sizes: "(max-width: 950px) 92vw, 900px" });
        } };
      }
      overlay.show();
      overlay.dialog.showModal();
      overlay.close.focus();
    });
  }

  function mount(host, assets, { mode = "detail", title = "Product", priority = false, sizes = "" } = {}) {
    if (!(host instanceof HTMLElement)) return false;
    if (!["card", "family", "detail"].includes(mode)) throw new RangeError("Unknown product media mode");
    const settings = [mode, title, priority, sizes];
    const previous = mounted.get(host);
    if (previous && previous.assets === assets && settings.every((value, index) => value === previous.settings[index])) return previous.available;

    const photos = Array.isArray(assets) ? assets.map(normalize).filter(Boolean) : [];
    const available = photos.length > 0;
    mounted.set(host, { assets, settings, available });
    host.classList.remove("product-media--card", "product-media--family", "product-media--detail");
    host.classList.add("product-media", `product-media--${mode}`);
    host.hidden = !available && mode !== "detail";
    host.replaceChildren();
    host.dataset.mediaState = available ? "loading" : "empty";
    if (!available) {
      if (mode === "detail") {
        const message = element("p", "product-media__status");
        message.textContent = "Product photo unavailable.";
        host.append(message);
      }
      return false;
    }

    const main = viewer({
      withCaption: mode === "detail",
      fullSize: mode === "detail" && photos.length === 1,
      onState(state) {
        host.dataset.mediaState = state;
        if (state === "unavailable" && mode !== "detail") host.hidden = true;
      }
    });
    sizes ||= mode === "card" ? cardSizes : detailSizes;
    host.append(main.figure, main.message);
    main.show(photos[0], { loading: priority ? "eager" : "lazy", sizes, priority });
    if (mode === "detail" && photos.length > 1) addGallery(host, photos, main, title, sizes);
    return true;
  }

  window.VeekayProductMedia = Object.freeze({ mount });
})();
