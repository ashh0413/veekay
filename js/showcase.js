(() => {
  "use strict";

  document.documentElement.classList.add("js");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const nav = document.querySelector("#site-nav");
  const menu = document.querySelector(".nav-toggle");
  const responsiveNav = matchMedia("(max-width: 740px)");
  const navArrivalKey = "veekay-nav-arrival";
  const interactive = "a[href], button, select, input, textarea, summary";
  const presses = new WeakMap();
  let switching = false;
  let scrollFrame = 0;

  function stopScroll() {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
  }

  function scrollSlowlyTo(top) {
    stopScroll();
    const from = window.scrollY;
    const to = Math.max(0, Math.min(top, document.documentElement.scrollHeight - window.innerHeight));
    const distance = to - from;
    if (motion.matches || Math.abs(distance) < 2) {
      window.scrollTo({ top: to, behavior: "instant" });
      return;
    }
    const duration = Math.max(760, Math.min(1500, 540 + Math.abs(distance) * .65));
    const started = performance.now();
    function advance(now) {
      const progress = Math.min(1, (now - started) / duration);
      const eased = progress * progress * (3 - 2 * progress);
      window.scrollTo({ top: from + distance * eased, behavior: "instant" });
      scrollFrame = progress < 1 ? requestAnimationFrame(advance) : 0;
    }
    scrollFrame = requestAnimationFrame(advance);
  }

  for (const event of ["wheel", "touchstart", "pointerdown"]) {
    window.addEventListener(event, stopScroll, { passive: true });
  }
  window.addEventListener("keydown", event => {
    if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) stopScroll();
  });
  motion.addEventListener("change", stopScroll);

  function animatePress(control) {
    if (typeof control.animate !== "function") return;
    presses.get(control)?.cancel();
    const frames = motion.matches
      ? [{ opacity: .74 }, { opacity: 1 }]
      : [{ scale: ".975", opacity: .76 }, { scale: "1", opacity: 1 }];
    presses.set(control, control.animate(frames, { duration: 155, easing: "ease-out" }));
  }

  function plainLink(event, link) {
    return link && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey
      && !event.altKey && !link.target && !link.hasAttribute("download");
  }

  function navigateTo(destination, delay) {
    window.setTimeout(() => {
      try { sessionStorage.setItem(navArrivalKey, destination.pathname + destination.search); } catch { /* Storage is optional. */ }
      location.assign(destination.href);
    }, delay);
  }

  document.addEventListener("click", event => {
    const control = event.target.closest(interactive);
    if (control && !control.matches(':disabled, [aria-disabled="true"]')) animatePress(control);
  }, { capture: true });

  menu.querySelector("span").innerHTML = `<svg viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <path class="menu-wrap-stroke" d="M26 10H12a4 4 0 1 1 4-4v20a4 4 0 1 0 4-4H6"/>
    <path d="M6 16h20"/>
  </svg>`;

  function setMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
    nav.inert = responsiveNav.matches && !open;
  }

  setMenu(false);
  menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
  nav.addEventListener("click", event => {
    const link = event.target.closest("a:not(.mobile-quote)");
    if (event.defaultPrevented || !plainLink(event, link)) return;
    const destination = new URL(link.href);
    if (destination.origin !== location.origin || destination.hash || destination.href === location.href || typeof link.animate !== "function") return;
    event.preventDefault();
    if (switching) return;
    switching = true;

    const navBox = nav.getBoundingClientRect();
    const target = link.getBoundingClientRect();
    const source = nav.querySelector("a[aria-current]:not(.mobile-quote)")?.getBoundingClientRect();
    const indicator = document.createElement("span");
    indicator.className = "nav-indicator";
    indicator.setAttribute("aria-hidden", "true");
    const frame = box => ({
      transform: `translate(${box.left - navBox.left - nav.clientLeft}px, ${box.top - navBox.top - nav.clientTop}px)`,
      width: box.width + "px",
      height: box.height + "px"
    });
    const end = frame(target);
    const start = !motion.matches && source?.width ? frame(source) : { ...end, opacity: .55 };
    nav.append(indicator);
    nav.classList.add("is-switching");
    link.classList.add("nav-target");
    const duration = motion.matches ? 95 : 325;
    indicator.animate(
      [start, { ...end, opacity: 1 }], { duration, easing: "cubic-bezier(.22,1,.36,1)", fill: "both" }
    );

    navigateTo(destination, duration);
  });
  document.addEventListener("click", event => {
    if (!event.target.closest(".nav-island")) setMenu(false);
    const link = event.target.closest("a[href]");
    if (event.defaultPrevented || !plainLink(event, link) || link.matches(".skip-link") || typeof link.animate !== "function") return;
    const destination = new URL(link.href);
    if (destination.origin !== location.origin || destination.href === location.href) return;
    if (destination.pathname === location.pathname && destination.search === location.search && destination.hash) return;
    event.preventDefault();
    if (switching) return;
    switching = true;
    const dotButton = link.matches(".button, .mobile-quote");
    if (dotButton) link.classList.add("is-activating");
    navigateTo(destination, motion.matches ? 80 : dotButton ? 230 : 115);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && menu.getAttribute("aria-expanded") === "true") {
      setMenu(false);
      menu.focus();
    }
  });

  responsiveNav.addEventListener("change", () => setMenu(false));
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    switching = false;
    nav.classList.remove("is-switching");
    nav.querySelector(".nav-indicator")?.remove();
    nav.querySelector(".nav-target")?.classList.remove("nav-target");
    document.querySelector(".is-activating")?.classList.remove("is-activating");
    setMenu(false);
  });

  try {
    const arrival = sessionStorage.getItem(navArrivalKey);
    sessionStorage.removeItem(navArrivalKey);
    if (arrival === location.pathname + location.search) {
      const main = document.querySelector("main");
      main?.animate?.(
        [{ opacity: .72, transform: motion.matches ? "none" : "translateY(8px)" }, { opacity: 1, transform: "none" }],
        { duration: motion.matches ? 170 : 250, easing: "cubic-bezier(.22,.72,.27,1)" }
      );
    }
  } catch { /* Storage restrictions leave the page fully visible. */ }

  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(entries => {
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        if (target.dataset.reveal === "sequence") {
          if (motion.matches) continue;
          target.querySelectorAll("[data-enter]").forEach((part, index) => {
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

  const hero = document.querySelector("[data-hero-image]");
  if (hero) {
    const settle = () => {
      if (!motion.matches) hero.animate(
        [{ transform: "scale(1.04)" }, { transform: "scale(1)" }],
        { duration: 1350, easing: "cubic-bezier(.22,.72,.27,1)" }
      );
    };
    if (hero.complete) settle();
    else hero.addEventListener("load", settle, { once: true });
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
      return visible && !document.hidden && document.activeElement !== product && !nextButton.matches(":focus-visible");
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
      try {
        await incoming.querySelector("img").decode();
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
        { duration: motion.matches ? 500 : 1150, easing: "ease-in-out", fill: "both" }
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
    const stage = applications.querySelector(".application-stage");
    const viewport = applications.querySelector(".application-window");
    const track = applications.querySelector(".application-track");
    const cards = Array.from(track.children);
    const images = Array.from(track.querySelectorAll("img"));
    const controls = applications.querySelector(".application-controls");
    const count = controls.querySelector(".application-count");
    const [previous, next] = controls.querySelectorAll("[data-application-step]");
    const titles = cards.map(card => card.querySelector("h3").textContent);
    const dots = titles.map((title, index) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "application-dot";
      button.dataset.applicationIndex = index;
      button.setAttribute("aria-label", "Show " + title);
      button.setAttribute("aria-controls", track.id);
      return button;
    });
    controls.querySelector(".application-dots").append(...dots);
    const last = cards.length - 1;
    let stride = 0;
    let frame = 0;
    let position = -1;
    let active = -1;
    let swipe;

    applications.style.setProperty("--application-steps", String(last));

    function drawApplications() {
      frame = 0;
      if (!stride) return;

      const rawProgress = Math.max(0, Math.min(last, -applications.getBoundingClientRect().top / stride));
      const selected = Math.round(rawProgress);
      const progress = Math.abs(rawProgress - selected) * stride <= 1 ? selected : rawProgress;
      if (position === progress) return;
      position = progress;
      track.style.transform = "translate3d(" + (-100 * position) + "%, 0, 0)";

      if (selected !== active) {
        dots[active]?.removeAttribute("aria-current");
        active = selected;
        dots[active].setAttribute("aria-current", "true");
        count.textContent = titles[active] + ", " + (active + 1) + " of " + cards.length;
        previous.setAttribute("aria-disabled", String(active === 0));
        next.setAttribute("aria-disabled", String(active === last));
      }
    }

    function measureApplications() {
      const enabled = last > 0;
      applications.classList.toggle("is-live", enabled);
      controls.hidden = !enabled;
      stride = enabled ? (applications.offsetHeight - stage.offsetHeight) / last : 0;
      drawApplications();
    }

    function showApplication(index, animate) {
      const target = Math.max(0, Math.min(last, index));
      const start = window.scrollY + applications.getBoundingClientRect().top;
      const top = start + stride * target;
      if (animate) scrollSlowlyTo(top);
      else {
        stopScroll();
        window.scrollTo({ top, behavior: "instant" });
      }
    }

    controls.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (!stride || !button || button.getAttribute("aria-disabled") === "true") return;
      const target = button.dataset.applicationIndex ?? (active + Number(button.dataset.applicationStep));
      showApplication(Number(target), true);
    });
    controls.addEventListener("keydown", event => {
      if (!stride || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
      event.preventDefault();
      const target = Math.max(0, Math.min(last, active + (event.key === "ArrowRight" ? 1 : -1)));
      dots[target].focus({ preventScroll: true });
      showApplication(target, true);
    });

    viewport.addEventListener("pointerdown", event => {
      if (stride && event.isPrimary && event.pointerType === "touch" && !event.target.closest("a, button")) {
        swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }
    });
    viewport.addEventListener("pointercancel", () => { swipe = undefined; });
    viewport.addEventListener("pointerup", event => {
      if (!swipe || event.pointerId !== swipe.id) return;
      const travel = event.clientX - swipe.x;
      const drift = event.clientY - swipe.y;
      swipe = undefined;
      if (Math.abs(travel) >= 48 && Math.abs(travel) > 1.25 * Math.abs(drift)) {
        showApplication(active + (travel < 0 ? 1 : -1), true);
      }
    });

    track.addEventListener("focusin", event => {
      const index = cards.indexOf(event.target.closest(".application-card"));
      if (stride && index !== -1 && Math.abs(index - position) > .01) {
        showApplication(index, false);
        drawApplications();
      }
    });

    window.addEventListener("scroll", () => {
      if (stride && !frame) frame = requestAnimationFrame(drawApplications);
    }, { passive: true });
    window.addEventListener("resize", measureApplications, { passive: true });
    window.addEventListener("pageshow", measureApplications);
    measureApplications();

    if ("IntersectionObserver" in window) {
      const warmApplicationImages = new IntersectionObserver(([entry], observer) => {
        if (!entry.isIntersecting) return;
        images.forEach(image => image.loading = "eager");
        observer.disconnect();
      }, { rootMargin: "100% 0px" });
      warmApplicationImages.observe(applications);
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
  const productUrl = product => reviewedUrl(product) || ("machine.html?m=" + encodeURIComponent(product.id));
  const quoteUrl = product => "enquiry.html?machine=" + encodeURIComponent(product.id);
  const modelKey = value => String(value).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
  function lookup(key) {
    if (!key) return undefined;
    const exact = products.find(product => product.id === key || product.name === key || product.id === PRODUCT_ALIASES[key]);
    if (exact) return exact;
    const normalized = modelKey(key);
    if (!normalized) return undefined;
    return products.find(product => [product.id, product.name].some(value => modelKey(value) === normalized));
  }

  function media(product, className, lazy) {
    const srcset = typeof CATALOGUE_IMAGE_SRCSETS === "undefined" ? "" : CATALOGUE_IMAGE_SRCSETS[product.img];
    const sizes = lazy
      ? "(max-width: 740px) calc(45vw - 16px), (max-width: 1700px) calc(29vw - 24px), 465px"
      : "(max-width: 740px) calc(90vw - 26px), (max-width: 1700px) calc(45vw - 52px), 740px";
    const image = product.img
      ? '<img src="' + html(product.img) + '" alt="' + html(product.name) + '" decoding="async"'
        + (srcset ? ' srcset="' + html(srcset) + '" sizes="' + sizes + '"' : '')
        + (lazy ? ' loading="lazy"' : '') + '>'
      : '';
    return '<div class="catalog-media ' + className + '" data-product-media="' + html(product.id)
      + '" data-media-mode="' + (lazy ? 'card' : 'detail') + '" data-media-title="' + html(product.name) + '">' + image
      + '<span class="image-note"' + (image ? ' hidden' : '') + '>Product photo unavailable</span></div>';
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

  const grid = document.querySelector("#catalog-grid");
  if (grid) {
    const textCatalogue = new URLSearchParams(location.search).get("view") === "catalogue";
    const currentView = textCatalogue ? "catalogue" : "products";
    const hasPhoto = product => Boolean(product.img || imagesFor(product.id)?.length);
    const photographedProducts = products.filter(hasPhoto);
    // Strict separation: the products view lists photographed records only
    // and the catalogue view the text-only remainder, even while a visitor
    // searches or filters. A search that only matches the other view offers
    // a link that carries the current search and filters across.
    const inView = product => textCatalogue ? !hasPhoto(product) : hasPhoto(product);
    const viewLinks = [...document.querySelectorAll("[data-catalog-view]")];
    const otherView = document.querySelector("#catalog-other-view");
    if (textCatalogue) {
      document.title = "Catalogue | Vee Kay Enterprises";
      document.querySelector("#catalog-heading").textContent = "Catalogue";
      document.querySelector("#catalog-intro").textContent = "Search equipment references with specifications or descriptions.";
      otherView.textContent = photographedProducts.length ? "Search products with photos" : "Browse the products view";
    }
    for (const link of viewLinks) {
      if (link.dataset.catalogView === currentView) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
    function setView(url, view) {
      if (view === "catalogue") url.searchParams.set("view", view);
      else url.searchParams.delete("view");
      return url.pathname + url.search + url.hash;
    }
    function updateViewLinks() {
      for (const link of viewLinks) link.href = setView(new URL(location.href), link.dataset.catalogView);
      otherView.href = setView(new URL(location.href), textCatalogue ? "products" : "catalogue");
    }
    const search = document.querySelector("#catalog-search");
    const sort = document.querySelector("#catalog-sort");
    const brand = document.querySelector("#catalog-brand");
    const verified = document.querySelector("#catalog-reviewed");
    const status = document.querySelector("#catalog-status");
    const categories = document.querySelector("#catalog-categories");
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
      updateViewLinks();
    }

    function productCard(product) {
      const categoryLabel = CATALOGUE_CATEGORIES[product.category] + (product.id === "mimaki-ts100-160" ? " · Legacy reference" : "");
      return '<a class="catalog-card" data-product-id="' + html(product.id) + '" href="' + productUrl(product) + '">'
        + (textCatalogue ? "" : media(product, "", true))
        + '<div class="catalog-body"><span class="type-note">' + html(categoryLabel) + '</span>'
        + '<h2>' + html(product.name) + '</h2><p>' + html(product.blurb) + '</p>'
        + '<span class="card-detail">' + (reviewedUrl(product) ? 'View manufacturer specifications' : 'View catalogue reference')
        + '</span></div></a>';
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
        && inView(product)
        && (!queryActive || queryHit({ words, models })))
        .sort((a, b) => sort.value === "featured"
          ? (Number(b.models.includes(modelQuery)) - Number(a.models.includes(modelQuery)))
            || (query ? Number(Boolean(reviewedUrl(b.product))) - Number(Boolean(reviewedUrl(a.product))) : 0)
            || (Number(b.product.featured) - Number(a.product.featured))
          : (sort.value === "name-asc" ? 1 : -1) * a.product.name.localeCompare(b.product.name, undefined, { numeric: true }))
        .map(({ product }) => product);

      for (const button of categories.children) button.setAttribute("aria-pressed", String(button.dataset.category === category));
      status.textContent = results.length
        ? "Showing " + Math.min(visible, results.length) + " of " + results.length + (results.length === 1 ? " reference" : " references")
        : "0 references";
      reset.hidden = category === "all" && !search.value && sort.value === "featured" && !brand.value && !verified.checked;
      more.hidden = results.length <= visible;

      if (!results.length) {
        const oppositeView = textCatalogue ? "products" : "catalogue";
        const oppositeCount = searchable.filter(({ product, words, models }) =>
          (category === "all" || product.category === category)
          && (!brand.value || product.brand?.toLowerCase() === brand.value)
          && (!verified.checked || reviewedUrl(product))
          && !inView(product)
          && (!queryActive || queryHit({ words, models }))
        ).length;
        // A query, brand, verified or category filter changes which records a
        // search would find, while sort order does not; the heading and the
        // cross-link label read like a search result only when a narrowing
        // filter actually ran.
        const searched = search.value.trim() || brand.value || verified.checked || category !== "all";
        const heading = textCatalogue
          ? (searched ? "No catalogue matches" : "No catalogue references yet")
          : (searched ? "No products found" : "No product photos yet");
        const lead = searched
          ? (textCatalogue ? "Nothing in the catalogue matches this search. " : "No products match this search. ")
          : "";
        const crossLink = oppositeCount
          ? '<a class="text-link" href="' + html(setView(new URL(location.href), oppositeView)) + '">'
            + (searched ? "Try this search in the " : "Browse the ") + oppositeView + " view</a>."
          : '<a class="text-link" href="enquiry.html">Send us an enquiry</a> about this model.';
        grid.innerHTML = '<div class="catalog-empty"><h2>' + heading + '</h2><p>' + lead + crossLink + '</p></div>';
        return;
      }

      if (appendFrom) {
        grid.insertAdjacentHTML("beforeend", results.slice(appendFrom, visible).map(productCard).join(""));
        mountProductMedia(grid);
        const firstAdded = grid.children[appendFrom];
        if (firstAdded) {
          firstAdded.focus({ preventScroll: true });
          const { top, bottom, height } = firstAdded.getBoundingClientRect();
          const inset = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
          if (top < inset || (bottom > window.innerHeight && height > window.innerHeight - inset)) {
            scrollSlowlyTo(window.scrollY + top - inset);
          } else if (bottom > window.innerHeight) {
            scrollSlowlyTo(window.scrollY + bottom - window.innerHeight + 16);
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
    updateViewLinks();
    render();
    document.querySelector(".catalog-tools").hidden = false;
  }

  const detail = document.querySelector("#machine-detail");
  if (detail) {
    const selection = new URLSearchParams(location.search).get("m");
    const product = lookup(selection);
    if (product && reviewedUrl(product)) {
      location.replace(reviewedUrl(product));
      return;
    }
    if (product) {
      document.title = product.name + " | Vee Kay Enterprises";
      const hasPhoto = product.img || imagesFor(product.id)?.length;
      const listUrl = (hasPhoto ? "products.html" : "products.html?view=catalogue") + "#" + product.category;
      detail.innerHTML =
        '<a class="text-link" href="' + listUrl + '">' + (hasPhoto ? "Back to products" : "Back to catalogue") + '</a>'
        + '<div class="detail-layout">' + media(product, "detail-image", false)
        + '<div class="detail-copy"><p class="type-note">' + html(CATALOGUE_CATEGORIES[product.category]) + '</p>'
        + '<h1>' + html(product.name) + '</h1><p>' + html(product.blurb) + '</p>'
        + '<a class="button" href="' + quoteUrl(product) + '">Request a quote</a>'
        + '<p class="source-note"><a class="text-link" href="quote/?item=' + encodeURIComponent(product.id) + '">Add to an itemised brief</a></p></div></div>'
        + '<section class="specs"><h2>Check the exact configuration</h2>'
        + '<p>Ask for the exact model, current technical sheet and configuration before comparing or ordering.</p>'
        + '<p class="source-note"><a class="text-link" href="' + html(product.source) + '">View source listing</a></p></section>';
      mountProductMedia(detail);
      watchImages(detail);
    } else {
      detail.innerHTML = '<h1>' + (selection ? 'Product reference unavailable' : 'Choose a product')
        + '</h1><p>Browse reviewed models or ask about the exact nameplate and configuration.</p>'
        + '<p class="source-note"><a class="text-link" href="products.html?view=catalogue">Browse the catalogue</a></p>';
    }
  }

})();
