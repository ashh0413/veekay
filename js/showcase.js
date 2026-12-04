(() => {
  "use strict";

  document.documentElement.classList.add("js");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const nav = document.querySelector("#site-nav");
  const menu = document.querySelector(".nav-toggle");
  const responsiveNav = matchMedia("(max-width: 740px)");
  const touchPointer = matchMedia("(hover: none)");
  const interactive = "button, summary";
  const headingSelector = "h1:not(#hero-title), h2, h3, h4, h5, h6";
  const presses = new WeakMap();

  function fadePageIn() {
    if (motion.matches) return;
    document.querySelector("main")?.animate?.([{ opacity: .88 }, { opacity: 1 }], {
      duration: 150, easing: "ease-out", id: "page-arrival"
    });
  }
  if (typeof window.CSSStartingStyleRule === "undefined") fadePageIn();

  window.addEventListener("pageshow", event => {
    if (!event.persisted || motion.matches) return;
    requestAnimationFrame(() => {
      if (CSS.supports("selector(:active-view-transition)") && document.documentElement.matches(":active-view-transition")) return;
      fadePageIn();
    });
  });

  if ("IntersectionObserver" in window && typeof Element.prototype.animate === "function") {
    const revealed = new WeakSet();
    const headings = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || !target.isConnected) continue;
        headings.unobserve(target);
        if (target.closest("[inert]")) continue;
        revealed.add(target);
        if (!motion.matches) revealHeading(target);
      }
    }, { threshold: .1 });

    function revealHeading(heading) {
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      const nodes = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.data.trim() && !node.parentElement.closest("svg, [aria-hidden='true']")) nodes.push(node);
      }

      let index = 0;
      for (const node of nodes) {
        const words = document.createDocumentFragment();
        for (const token of node.data.split(/([^\S\u00a0\u202f]+)/u)) {
          if (!token.trim()) {
            if (token) words.append(token);
            continue;
          }
          const word = document.createElement("span");
          word.className = "heading-reveal-word";
          word.textContent = token;
          words.append(word);
          word.animate([{ opacity: .7 }, { opacity: 1 }], {
            duration: 430, delay: Math.min(index++, 12) * 36,
            easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards"
          });
        }
        node.replaceWith(words);
      }
    }

    const headingsWithin = root => root.matches?.(headingSelector) ? [root] : root.querySelectorAll(headingSelector);
    function watchHeadings(root) {
      for (const heading of headingsWithin(root)) {
        if (heading.isConnected && !revealed.has(heading)) headings.observe(heading);
      }
    }
    watchHeadings(document);

    new MutationObserver(records => {
      for (const { addedNodes, removedNodes, type, target } of records) {
        if (type === "attributes" && !target.inert) watchHeadings(target);
        for (const node of addedNodes) {
          if (!(node instanceof Element) || node.classList.contains("heading-reveal-word")) continue;
          watchHeadings(node);
        }
        for (const node of removedNodes) {
          if (!(node instanceof Element) || node.isConnected) continue;
          for (const heading of headingsWithin(node)) headings.unobserve(heading);
        }
      }
    }).observe(document.body, { childList: true, subtree: true, attributeFilter: ["inert"] });
    motion.addEventListener("change", () => {
      if (!motion.matches) return;
      for (const word of document.querySelectorAll(".heading-reveal-word")) {
        word.getAnimations().forEach(animation => animation.cancel());
      }
    });
  }

  function animatePress(control) {
    if (typeof control.animate !== "function") return;
    presses.get(control)?.cancel();
    const frames = motion.matches
      ? [{ opacity: .74 }, { opacity: 1 }]
      : [{ scale: ".975", opacity: .76 }, { scale: "1", opacity: 1 }];
    presses.set(control, control.animate(frames, { duration: 155, easing: "ease-out" }));
  }

  document.addEventListener("click", event => {
    const control = event.target.closest(interactive);
    if (control && !control.matches(':disabled, [aria-disabled="true"], #enquiry-form summary, .enquiry-submit')) animatePress(control);
  }, { capture: true });

  menu.querySelector("span").innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path class="menu-wrap-stroke" d="M26 10H12a4 4 0 1 1 4-4v20a4 4 0 1 0 4-4H6"/>
    <path d="M6 16h20"/>
  </svg>`;

  const productMenuMode = matchMedia("(min-width: 741px) and (any-hover: hover)");
  const productLink = [...nav.querySelectorAll(":scope > a")].find(link => link.pathname === "/products");
  const productsTab = document.createElement("div");
  productsTab.className = "nav-products";
  const productLinks = document.createElement("div");
  productLinks.id = "nav-product-links";
  productLinks.className = "nav-product-links";
  productLinks.hidden = true;
  productLink.classList.add("nav-product-link");
  productLink.replaceWith(productsTab);
  productsTab.append(productLink, productLinks);
  for (const [category, label] of [
    ["uv", "UV printers"],
    ["textile", "Digital textile"],
    ["sublimation", "Dye sublimation"],
    ["solvent", "Solvent & eco-solvent"],
    ["cnc", "CNC & laser"],
    ["labels", "Labels & packaging"],
    ["consumables", "Inks"]
  ]) {
    const link = document.createElement("a");
    link.href = "/products#" + category;
    link.textContent = label;
    productLinks.append(link);
  }

  if (location.pathname === productLink.pathname) {
    const updateProductNavSelection = () => {
      for (const option of productLinks.children) {
        if (option.hash === location.hash) option.setAttribute("aria-current", "location");
        else option.removeAttribute("aria-current");
      }
    };
    updateProductNavSelection();
    window.addEventListener("hashchange", updateProductNavSelection);
  }

  function setProductsOpen(open) {
    productLinks.hidden = !open || !productMenuMode.matches;
    if (productMenuMode.matches) productLink.setAttribute("aria-expanded", String(!productLinks.hidden));
  }

  function updateProductMenuMode() {
    setProductsOpen(false);
    if (productMenuMode.matches) productLink.setAttribute("aria-controls", productLinks.id);
    else {
      productLink.removeAttribute("aria-expanded");
      productLink.removeAttribute("aria-controls");
    }
  }

  function setMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
    nav.inert = responsiveNav.matches && !open;
    if (!open) setProductsOpen(false);
  }

  updateProductMenuMode();
  productMenuMode.addEventListener("change", updateProductMenuMode);
  setMenu(false);
  menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
  productsTab.addEventListener("pointerenter", event => {
    if (event.pointerType === "mouse") setProductsOpen(true);
  });
  productsTab.addEventListener("pointerleave", () => {
    if (!productsTab.contains(document.activeElement)) setProductsOpen(false);
  });
  productLink.addEventListener("focus", () => {
    if (productLink.matches(":focus-visible")) setProductsOpen(true);
  });
  productLink.addEventListener("click", () => {
    if (responsiveNav.matches) setMenu(false);
    else setProductsOpen(false);
  });
  productsTab.addEventListener("focusout", event => {
    if (!productsTab.contains(event.relatedTarget)) setProductsOpen(false);
  });

  const navHighlight = document.createElement("span");
  navHighlight.className = "nav-indicator";
  navHighlight.setAttribute("aria-hidden", "true");
  nav.prepend(navHighlight);
  nav.addEventListener("pointerover", event => {
    if (responsiveNav.matches || event.pointerType !== "mouse") return;
    const hoveredTab = event.target.closest(".nav-products") ? productLink
      : event.target.closest("#site-nav > a:not(.mobile-quote)");
    if (!hoveredTab) return;
    const navBox = nav.getBoundingClientRect();
    const tabBox = hoveredTab.getBoundingClientRect();
    navHighlight.style.width = tabBox.width + "px";
    navHighlight.style.height = tabBox.height + "px";
    navHighlight.style.transform = `translate(${tabBox.left - navBox.left}px, ${tabBox.top - navBox.top}px)`;
    nav.classList.add("has-nav-hover");
  });
  nav.addEventListener("pointerleave", () => nav.classList.remove("has-nav-hover"));

  productLinks.addEventListener("click", event => {
    const link = event.target.closest("a");
    if (!link || link.pathname !== location.pathname || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    productLink.focus();
    setProductsOpen(false);
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".nav-island")) setMenu(false);
    else if (!productsTab.contains(event.target)) setProductsOpen(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    if (!productLinks.hidden) {
      if (productsTab.contains(document.activeElement)) productLink.focus();
      setProductsOpen(false);
    } else if (menu.getAttribute("aria-expanded") === "true") {
      setMenu(false);
      menu.focus();
    }
  });

  responsiveNav.addEventListener("change", () => {
    setMenu(false);
    nav.classList.remove("has-nav-hover");
  });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    nav.classList.remove("has-nav-hover");
    setMenu(false);
  });

  const disclosureMode = matchMedia("(max-width: 740px)");
  const fitDisclosures = () => {
    for (const disclosure of document.querySelectorAll(".responsive-disclosure")) {
      disclosure.open = !disclosureMode.matches;
      disclosure.querySelector("summary").tabIndex = disclosureMode.matches ? 0 : -1;
      disclosure.classList.toggle("disclosure-static", !disclosureMode.matches);
    }
  };
  fitDisclosures();
  disclosureMode.addEventListener("change", fitDisclosures);
  document.addEventListener("click", event => {
    if (event.target.closest(".disclosure-static > summary")) event.preventDefault();
  });

  if ("IntersectionObserver" in window && !touchPointer.matches && !motion.matches && typeof Element.prototype.animate === "function") {
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (target.dataset.reveal === "sequence") {
          if (motion.matches) continue;
          target.querySelectorAll("[data-enter]").forEach((part, index) => {
            if (part.matches(headingSelector)) return;
            const picture = part.matches(".story-picture img");
            const start = picture
              ? { clipPath: "inset(0 22% 0 0)", transform: "translateX(22px)" }
              : { transform: "translateY(12px)" };
            const end = picture ? { clipPath: "inset(0)", transform: "none" } : { transform: "none" };
            part.animate([start, end], { duration: picture ? 760 : 510, delay: index * 68, easing: "cubic-bezier(.22,.72,.27,1)", fill: "backwards" });
          });
        } else if (!motion.matches) {
          target.animate(
            [{ opacity: .38, transform: "translateY(17px)" }, { opacity: 1, transform: "translateY(0)" }],
            { duration: 580, easing: "cubic-bezier(.22,.72,.27,1)" }
          );
        }
      }
    }, { threshold: .12 });
    document.querySelectorAll("[data-reveal]").forEach(target => observer.observe(target));
  }

  const heroGallery = document.querySelector("[data-hero-gallery]");
  if (heroGallery) {
    const slides = Array.from(heroGallery.querySelectorAll(".hero-slide"));
    const nextButton = heroGallery.querySelector(".hero-next");
    const product = heroGallery.querySelector(".hero-product");
    const title = product.querySelector("[data-hero-product-name]");
    const interval = 10_000;
    let current = 0;
    let timer = 0;
    let visible = !("IntersectionObserver" in window);
    let fading = false;

    function canAutoplay() {
      return !touchPointer.matches && !motion.matches && visible && !document.hidden && document.activeElement !== product && !nextButton.matches(":focus-visible");
    }

    function schedule(delay = interval) {
      window.clearTimeout(timer);
      if (canAutoplay() && !fading) timer = window.setTimeout(() => nextSlide(true), delay);
    }

    async function nextSlide(automatic) {
      if (fading || (automatic && !canAutoplay())) return;
      window.clearTimeout(timer);
      fading = true;
      const next = (current + 1) % slides.length;
      const incoming = slides[next];
      const outgoing = slides[current];
      const deferred = incoming.querySelector("template");
      if (deferred) deferred.replaceWith(deferred.content);
      const image = incoming.querySelector("img");
      try {
        await image.decode();
      } catch {
        fading = false;
        schedule();
        return;
      }
      if (automatic && !canAutoplay()) {
        fading = false;
        schedule();
        return;
      }
      const started = performance.now();
      incoming.classList.add("is-incoming");
      const fade = incoming.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: motion.matches ? 0 : 280, easing: "ease-out", fill: "both" }
      );
      await fade.finished;
      incoming.classList.add("is-visible");
      incoming.classList.remove("is-incoming");
      outgoing.classList.remove("is-visible");
      incoming.removeAttribute("aria-hidden");
      outgoing.setAttribute("aria-hidden", "true");
      title.textContent = incoming.dataset.productName;
      product.setAttribute("href", incoming.dataset.productHref);
      fade.cancel();
      current = next;
      fading = false;
      schedule(Math.max(0, interval - (performance.now() - started)));
    }

    if (slides.length > 1 && typeof slides[0].animate === "function") {
      nextButton.hidden = false;
      nextButton.addEventListener("click", () => nextSlide(false));
      nextButton.addEventListener("focus", () => schedule());
      nextButton.addEventListener("blur", () => requestAnimationFrame(() => schedule()));
      product.addEventListener("focus", () => schedule());
      product.addEventListener("blur", () => requestAnimationFrame(() => schedule()));
      document.addEventListener("visibilitychange", () => schedule());
      if ("IntersectionObserver" in window) {
        new IntersectionObserver(([entry]) => {
          visible = entry.intersectionRatio >= .5;
          schedule();
        }, { threshold: .5 }).observe(heroGallery);
      }
      schedule();
    }
  }

  const applications = document.querySelector(".applications");
  if (applications) {
    const viewport = applications.querySelector(".application-window");
    const cards = [...applications.querySelectorAll(".application-card")];
    const images = cards.map(card => card.querySelector("img"));
    const navigation = applications.querySelector(".application-links");
    let active = -1;

    const links = cards.map((card, index) => {
      const link = document.createElement("a");
      link.className = "application-link";
      link.id = `application-link-${index + 1}`;
      link.href = card.querySelector(".application-copy a").href;
      link.textContent = card.querySelector("h3").textContent;
      card.setAttribute("aria-labelledby", link.id);

      link.addEventListener("pointerenter", event => {
        if (event.pointerType === "mouse") showApplication(index);
      });
      link.addEventListener("focus", () => showApplication(index));
      return link;
    });

    function showApplication(index) {
      if (index === active) return;
      if (active !== -1) {
        images[index].fetchPriority = "auto";
        images[index].loading = "eager";
      }
      cards[index].setAttribute("data-image-requested", "");
      active = index;
      cards.forEach((card, cardIndex) => {
        const current = cardIndex === active;
        card.classList.toggle("is-current", current);
        card.inert = !current;
        if (current) card.removeAttribute("aria-hidden");
        else card.setAttribute("aria-hidden", "true");
        links[cardIndex].classList.toggle("is-preview", current);
      });
    }

    if (links.length) {
      navigation.append(...links);
      showApplication(0);
      applications.classList.add("is-live");
      navigation.hidden = false;

      if ("IntersectionObserver" in window && !navigator.connection?.saveData) {
        const warmGallery = new IntersectionObserver(([entry], observer) => {
          if (!entry.isIntersecting) return;
          observer.disconnect();
          images.forEach((image, index) => {
            if (index === active) return;
            image.fetchPriority = "low";
            image.loading = "eager";
            cards[index].setAttribute("data-image-requested", "");
          });
        }, { rootMargin: "420px 0px" });
        warmGallery.observe(viewport);
      }
    }
  }

  const approvedMedia = window.VEEKAY_APPROVED_MEDIA?.products ?? {};
  const reviewMedia = window.VEEKAY_MEDIA_REVIEW?.products ?? {};
  const imagesFor = id => Object.hasOwn(approvedMedia, id) ? approvedMedia[id] : reviewMedia[id];
  function mountProductMedia(container) {
    const component = window.VeekayProductMedia;
    if (!component) return;
    for (const host of container.querySelectorAll("[data-product-media]:not([data-media-state])")) {
      const id = host.dataset.productMedia;
      const imageList = imagesFor(id);
      if (!Array.isArray(imageList) || imageList.length === 0) continue;
      const mode = host.dataset.mediaMode || "card";
      const mounted = component.mount(host, imageList, {
        mode, title: host.dataset.mediaTitle || imageList[0].alt, priority: mode === "detail",
        sizes: host.dataset.mediaSizes
      });
      if (mounted) {
        host.hidden = false;
        const section = host.closest("[data-media-section]");
        if (section) section.hidden = false;
      }
    }
  }
  mountProductMedia(document);

  const reviewNote = document.querySelector("[data-image-review-note]");
  if (window.VEEKAY_MEDIA_REVIEW && reviewNote) reviewNote.hidden = false;

  if (typeof VEEKAY_PRODUCTS === "undefined") return;

  const products = [...VEEKAY_PRODUCTS, ...MARKET_PRODUCTS]
    .filter(product => !veekayCatalogueProductIsHeld(product.id));
  const html = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const reviewedUrl = product => VEEKAY_REVIEWED_ROUTES[product.id];
  const productUrl = product => reviewedUrl(product) || ("/machine?m=" + encodeURIComponent(product.id));
  const quoteUrl = product => "/enquiry?machine=" + encodeURIComponent(product.id);
  const modelKey = value => String(value).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
  function lookup(key) {
    if (!key) return undefined;
    const exact = products.find(product => product.id === key || product.name === key || product.id === PRODUCT_ALIASES[key]);
    if (exact) return exact;
    const normalized = modelKey(key);
    if (!normalized) return undefined;
    return products.find(product => [product.id, product.name].some(value => modelKey(value) === normalized));
  }

  function media(product, className, lazy, photoPage) {
    const srcset = typeof CATALOGUE_IMAGE_SRCSETS === "undefined" ? "" : CATALOGUE_IMAGE_SRCSETS[product.img];
    const sizes = lazy
      ? "(max-width: 740px) calc(45vw - 16px), (max-width: 1700px) calc(29vw - 24px), 465px"
      : "(max-width: 740px) calc(90vw - 26px), (max-width: 1700px) calc(45vw - 52px), 740px";
    const image = product.img
      ? '<img src="' + html(product.img) + '" alt="' + html(product.name) + '" decoding="async"'
        + (srcset ? ' srcset="' + html(srcset) + '" sizes="' + (lazy ? 'auto, ' : '') + sizes + '"' : '')
        + (lazy ? ' loading="lazy"' : '') + '>'
      : '';
    const fallback = photoPage
      ? '<a class="text-link manufacturer-photo-link" href="' + html(photoPage) + '">View manufacturer photo</a>'
      : "Product photo unavailable";
    return '<div class="catalog-media ' + className + '" data-product-media="' + html(product.id)
      + '" data-media-mode="' + (lazy ? 'card' : 'detail') + '" data-media-title="' + html(product.name) + '">' + image
      + '<span class="image-note"' + (image ? ' hidden' : '') + '>' + fallback + '</span></div>';
  }

  function watchImages(container) {
    for (const image of container.querySelectorAll(".catalog-media img:not([data-asset-id])")) {
      const fallback = () => {
        image.hidden = true;
        image.nextElementSibling.hidden = false;
      };
      image.addEventListener("error", fallback, { once: true });
      if (image.complete && image.naturalWidth === 0) fallback();
    }
  }

  const indicativePrices = window.VEEKAY_INDICATIVE_PRICES ?? {};
  const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  function priceText(id) {
    const price = Object.hasOwn(indicativePrices, id) && indicativePrices[id];
    return price ? "Approx. " + rupees.format(price[0]) + " / " + price[1] : "Price on request";
  }

  for (const price of document.querySelectorAll("[data-product-price]")) {
    price.textContent = priceText(price.dataset.productPrice);
  }

  const grid = document.querySelector("#catalog-grid");
  if (grid) {
    const hasPhoto = product => Boolean(product.img || imagesFor(product.id)?.length);
    const search = document.querySelector("#catalog-search");
    const sort = document.querySelector("#catalog-sort");
    const brand = document.querySelector("#catalog-brand");
    const verified = document.querySelector("#catalog-reviewed");
    const status = document.querySelector("#catalog-status");
    const categories = document.querySelector("#catalog-categories");
    const categorySelect = document.querySelector("#catalog-category");
    const reset = document.querySelector("#catalog-reset");
    const more = document.querySelector("#catalog-more");
    const pageSize = 12;
    let visible = pageSize;
    let category = "all";

    for (const name of [...new Set(products.map(product => product.brand).filter(Boolean))].sort()) {
      brand.add(new Option(name, name.toLowerCase()));
    }
    categories.innerHTML = Object.entries(CATALOGUE_CATEGORIES)
      .map(([key, label]) => '<button type="button" data-category="' + key + '">' + html(label) + '</button>')
      .join("");
    for (const [key, label] of Object.entries(CATALOGUE_CATEGORIES)) {
      categorySelect.add(new Option(label, key));
    }

    const normalize = value => value.toLowerCase().normalize("NFKD")
      .replace(/[^a-z0-9]+/g, " ").trim()
      .replace(/\becho solvent\b/g, "eco solvent").replace(/\bvnyl\b/g, "vinyl");
    const searchable = products.map(product => {
      const aliases = Object.keys(PRODUCT_ALIASES).filter(alias => PRODUCT_ALIASES[alias] === product.id);
      const label = [product.name, product.id, ...aliases];
      return {
        product,
        words: normalize([...label, product.brand, product.blurb, CATALOGUE_CATEGORIES[product.category]].join(" ")),
        models: label.map(modelKey)
      };
    });

    function readFilters() {
      const hash = location.hash.slice(1).toLowerCase();
      category = Object.hasOwn(CATALOGUE_CATEGORIES, hash) ? hash : "all";
      const params = new URLSearchParams(location.search);
      search.value = params.get("q") || "";
      brand.value = [...brand.options].some(option => option.value === params.get("brand")) ? params.get("brand") : "";
      verified.checked = params.get("reviewed") === "1";
      const order = params.get("sort");
      sort.value = Array.from(sort.options).some(option => option.value === order) ? order : "featured";
    }

    function writeFilters() {
      const url = new URL(location.href);
      url.searchParams.delete("view");
      if (search.value.trim()) url.searchParams.set("q", search.value.trim());
      else url.searchParams.delete("q");
      if (sort.value === "featured") url.searchParams.delete("sort");
      else url.searchParams.set("sort", sort.value);
      if (brand.value) url.searchParams.set("brand", brand.value);
      else url.searchParams.delete("brand");
      if (verified.checked) url.searchParams.set("reviewed", "1");
      else url.searchParams.delete("reviewed");
      url.hash = category === "all" ? "" : category;
      history.replaceState(null, "", url);
    }

    function productCard(product) {
      const categoryLabel = CATALOGUE_CATEGORIES[product.category] + (product.id === "mimaki-ts100-160" ? " · Legacy reference" : "");
      return '<article class="catalog-item"><a class="catalog-card" data-product-id="' + html(product.id) + '" href="' + productUrl(product) + '">'
        + (hasPhoto(product) ? media(product, "", true) : "")
        + '<div class="catalog-body"><span class="type-note">' + html(categoryLabel) + '</span>'
        + '<h2>' + html(product.name) + '</h2><p>' + html(product.blurb) + '</p>'
        + '<span class="product-price">' + html(priceText(product.id)) + '</span>'
        + '<span class="card-detail">View details</span></div></a>'
        + '<a class="button button-outline card-quote" href="' + quoteUrl(product) + '" aria-label="Get quote for '
        + html(product.name) + '">Get quote</a></article>';
    }

    function render(appendFrom = 0) {
      const query = normalize(search.value);
      const terms = query ? query.split(" ") : [];
      const modelQuery = modelKey(search.value);
      const queryActive = search.value.trim().length > 0;
      const queryHit = ({ words, models }) =>
        terms.every(word => words.includes(word)) || models.includes(modelQuery);
      const results = searchable.filter(({ product, words, models }) =>
        (category === "all" || product.category === category)
        && (!brand.value || product.brand?.toLowerCase() === brand.value)
        && (!verified.checked || reviewedUrl(product))
        && (!queryActive || queryHit({ words, models })))
        .sort((a, b) => sort.value === "featured"
          ? (Number(b.models.includes(modelQuery)) - Number(a.models.includes(modelQuery)))
            || (query ? Number(Boolean(reviewedUrl(b.product))) - Number(Boolean(reviewedUrl(a.product))) : 0)
            || (Number(hasPhoto(b.product)) - Number(hasPhoto(a.product)))
            || (Number(b.product.featured) - Number(a.product.featured))
          : (sort.value === "name-asc" ? 1 : -1) * a.product.name.localeCompare(b.product.name, undefined, { numeric: true }))
        .map(({ product }) => product);

      categorySelect.value = category;
      for (const button of categories.children) button.setAttribute("aria-pressed", String(button.dataset.category === category));
      status.textContent = results.length
        ? "Showing " + Math.min(visible, results.length) + " of " + results.length + (results.length === 1 ? " product" : " products")
        : "0 products";
      reset.hidden = category === "all" && !search.value && sort.value === "featured" && !brand.value && !verified.checked;
      more.hidden = results.length <= visible;

      if (!results.length) {
        grid.innerHTML = '<div class="catalog-empty"><h2>No matching products</h2>'
          + '<p>Try a different model or clear your filters. <a class="text-link" href="/enquiry">Ask us about this product</a>.</p></div>';
        return;
      }

      if (appendFrom) {
        grid.insertAdjacentHTML("beforeend", results.slice(appendFrom, visible).map(productCard).join(""));
        mountProductMedia(grid);
        const firstAdded = grid.children[appendFrom];
        if (firstAdded) {
          firstAdded.querySelector(".catalog-card").focus({ preventScroll: true });
          const { top, bottom, height } = firstAdded.getBoundingClientRect();
          const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
          if (top < inset || (bottom > window.innerHeight && height > window.innerHeight - inset)) {
            window.scrollBy({ top: top - inset, behavior: "instant" });
          } else if (bottom > window.innerHeight) {
            window.scrollBy({ top: bottom - window.innerHeight + 16, behavior: "instant" });
          }
        }
      } else {
        grid.innerHTML = results.slice(0, visible).map(productCard).join("");
        mountProductMedia(grid);
      }
      watchImages(grid);
    }

    function changeFilters() {
      visible = pageSize;
      writeFilters();
      render();
    }

    categories.addEventListener("click", event => {
      const button = event.target.closest("[data-category]");
      if (!button) return;
      category = button.dataset.category;
      changeFilters();
    });
    categorySelect.addEventListener("change", () => {
      category = categorySelect.value;
      changeFilters();
    });
    search.addEventListener("input", changeFilters);
    sort.addEventListener("change", changeFilters);
    brand.addEventListener("change", changeFilters);
    verified.addEventListener("change", changeFilters);
    reset.addEventListener("click", () => {
      category = "all";
      search.value = "";
      sort.value = "featured";
      brand.value = "";
      verified.checked = false;
      changeFilters();
      search.focus();
    });
    more.addEventListener("click", () => {
      const before = visible;
      visible += pageSize;
      render(before);
    });
    window.addEventListener("hashchange", () => {
      readFilters();
      visible = pageSize;
      render();
    });
    readFilters();
    if (new URLSearchParams(location.search).has("view")) writeFilters();
    render();
    document.querySelector(".catalog-search").inert = false;
    document.querySelector(".catalog-tools").inert = false;
    grid.closest(".catalog-results").removeAttribute("aria-busy");
  }

  const detail = document.querySelector("#machine-detail");
  if (detail) {
    const manufacturerPhotoPages = {
      "docan-h-3220m": "https://www.docan.net/en-us/printers/flatbed/H3220",
      "docan-h3000m": "https://www.docan.net/en-us/printers/flatbed/H3000",
      "mimaki-cjv330-160": "https://www.mimakiusa.com/products/CJV330-160",
      "mimaki-jfx200-2531": "https://mimaki.com/product/inkjet/i-flat/jfx200-2531/",
      "mimaki-sij-320uv": "https://mimaki.com/product/inkjet/i-roll/sij-320uv/",
      "mimaki-uj330h-160": "https://mimaki.com/product/inkjet/hybrid/uj330h-160/",
      "mimaki-ujf-3042mkii-e": "https://mimaki.com/product/inkjet/i-flat/ujf-3042mkII-e/",
      "mimaki-ujf-6042mkii-e": "https://mimaki.com/product/inkjet/i-flat/ujf-6042mkII-e/",
      "mimaki-ujf-7151-plus-ii": "https://mimaki.com/product/inkjet/i-flat/ujf-7151plusII/",
      "mimaki-ujv100-160plus": "https://mimaki.com/product/inkjet/i-roll/ujv100-160plus/",
      "mimaki-ujv200-160": "https://www.mimakiusa.com/products/UJV200-160",
      "mimaki-ujv55-320": "https://mimaki.com/product/inkjet/i-roll/ujv55-320/",
    };
    const selection = new URLSearchParams(location.search).get("m");
    const product = lookup(selection);
    if (product && reviewedUrl(product)) {
      location.replace(reviewedUrl(product));
      return;
    }
    if (product) {
      document.title = product.name + " | Vee Kay Enterprises";
      const listUrl = "/products#" + product.category;
      const category = CATALOGUE_CATEGORIES[product.category];
      const machine = encodeURIComponent(product.id);
      const consumable = product.category === "consumables";
      const sampleUrl = "/enquiry?intent=" + (consumable ? "compatibility" : "sample") + "&amp;machine=" + machine;
      const source = manufacturerPhotoPages[product.id];
      detail.innerHTML =
        '<a class="text-link product-back" href="' + listUrl + '">Back to products</a>'
        + '<header class="product-hero" id="overview">'
        + '<div class="detail-copy"><p class="type-note">' + html(category) + '</p>'
        + '<h1>' + html(product.name) + '</h1><p class="product-intro">' + html(product.blurb) + '</p>'
        + '<p class="product-price">' + html(priceText(product.id)) + '</p>'
        + '<div class="product-actions"><a class="button" href="' + quoteUrl(product) + '">Get quote</a>'
        + '<a class="button button-outline" href="#specifications">View specifications</a></div>'
        + '<div class="product-secondary"><a class="text-link" href="' + sampleUrl + '">'
        + (consumable ? 'Check compatibility' : 'Discuss a material sample') + '</a>'
        + '<a class="text-link" href="/quote/?item=' + machine + '">Add to quotation brief</a></div></div>'
        + media(product, "detail-image", false, source) + '</header>'
        + '<nav class="product-sections" aria-label="On this product page"><a href="#overview">Overview</a>'
        + '<a href="#specifications">Specifications</a><a href="#planning">Job planning</a></nav>'
        + '<section class="product-specifications product-reference-section" id="specifications"><div><h2>Product specifications</h2>'
        + '<p>Request the technical sheet for the exact configuration before comparing or ordering.</p></div>'
        + '<div><dl class="product-data"><div><dt>Equipment category</dt><dd>' + html(category) + '</dd></div>'
        + (product.brand ? '<div><dt>Brand</dt><dd>' + html(product.brand) + '</dd></div>' : '')
        + '</dl>' + (source ? '<a class="text-link product-source-link" href="' + html(source) + '">Manufacturer product information</a>' : '') + '</div></section>'
        + '<section class="product-reference-section" id="planning"><div><h2>Plan your enquiry</h2><p>'
        + (consumable ? 'Share your machine model, printhead and the ink or part code you use today.' : 'Share the material, dimensions and finish you need so we can discuss the right configuration.')
        + '</p></div><div class="product-actions"><a class="button button-outline" href="' + sampleUrl + '">'
        + (consumable ? 'Ask about this supply' : 'Discuss a material sample') + '</a>'
        + '<a class="text-link" href="' + listUrl + '">Browse related products</a></div></section>';
      mountProductMedia(detail);
      watchImages(detail);
    } else {
      detail.innerHTML = '<h1>' + (selection ? 'Product reference unavailable' : 'Choose a product')
        + '</h1><p>Browse reviewed models or ask about the exact nameplate and configuration.</p>'
        + '<p class="source-note"><a class="text-link" href="/products">Browse products</a></p>';
    }
    detail.removeAttribute("aria-busy");
  }

})();
