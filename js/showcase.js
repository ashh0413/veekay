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

  function setMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    nav.classList.toggle("is-open", open);
  }

  menu.addEventListener("click", () => setMenu(menu.getAttribute("aria-expanded") !== "true"));
  nav.addEventListener("click", event => {
    const link = event.target.closest("a");
    if (event.defaultPrevented || !plainLink(event, link)) return;
    const destination = new URL(link.href);
    if (destination.origin !== location.origin || destination.hash || destination.href === location.href || typeof link.animate !== "function") return;
    event.preventDefault();
    if (switching) return;
    switching = true;

    const navBox = nav.getBoundingClientRect();
    const target = link.getBoundingClientRect();
    const source = nav.querySelector("a[aria-current]")?.getBoundingClientRect();
    const canSlide = !responsiveNav.matches && !motion.matches && source?.width > 0;
    const indicator = document.createElement("span");
    indicator.className = "nav-indicator";
    indicator.setAttribute("aria-hidden", "true");
    indicator.style.width = target.width + "px";
    indicator.style.height = target.height + "px";
    const end = "translate(" + (target.left - navBox.left) + "px, " + (target.top - navBox.top) + "px)";
    const start = canSlide
      ? "translate(" + (source.left - navBox.left + (source.width - target.width) / 2) + "px, " + (source.top - navBox.top) + "px) scaleX(" + source.width / target.width + ")"
      : end;
    nav.append(indicator);
    nav.classList.add("is-switching");
    link.classList.add("nav-target");
    const duration = motion.matches ? 130 : 190;
    indicator.animate(
      [{ transform: start, opacity: canSlide ? 1 : .35 }, { transform: end, opacity: 1 }],
      { duration, easing: "cubic-bezier(.22,.72,.27,1)", fill: "both" }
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
    navigateTo(destination, motion.matches ? 80 : 115);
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
          target.querySelectorAll("[data-enter]").forEach((part, index) => {
            const picture = part.matches(".story-picture img") && !motion.matches;
            const start = picture
              ? { clipPath: "inset(0 22% 0 0)", transform: "translateX(22px)" }
              : { opacity: motion.matches ? .75 : .48, transform: motion.matches ? "none" : "translateY(12px)" };
            const end = picture ? { clipPath: "inset(0)", transform: "none" } : { opacity: 1, transform: "none" };
            part.animate([start, end], { duration: picture ? 760 : motion.matches ? 280 : 510, delay: index * (motion.matches ? 30 : 68), easing: "cubic-bezier(.22,.72,.27,1)", fill: "backwards" });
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
    const track = applications.querySelector(".application-track");
    const cards = Array.from(track.children);
    const images = Array.from(track.querySelectorAll("img"));
    const controls = applications.querySelector(".application-controls");
    const count = controls.querySelector(".application-count");
    const [previous, next] = controls.querySelectorAll("button");
    const last = cards.length - 1;
    const supported = last > 0 && typeof track.animate === "function";
    const beat = 1000;
    let stride = 0;
    let frame = 0;
    let position = -1;
    let active = -1;
    let animations = [];

    applications.style.setProperty("--application-steps", String(last));

    function pausedTranslation(element, from, to, duration) {
      const animation = element.animate([
        { transform: "translate3d(" + from + "%, 0, 0)" },
        { transform: "translate3d(" + to + "%, 0, 0)" }
      ], { duration, fill: "both" });
      animation.pause();
      return animation;
    }

    function drawApplications() {
      frame = 0;
      if (!stride) return;

      const progress = Math.max(0, Math.min(last, -applications.getBoundingClientRect().top / stride));
      const panel = Math.floor(progress);
      // Brief holds at each end let a whole card settle before the next one slides in.
      const t = Math.max(0, Math.min(1, (progress - panel - .16) / .68));
      const eased = panel + t * t * (3 - 2 * t);
      if (position === eased) return;
      position = eased;
      animations[0].currentTime = position * beat;
      for (let index = 0; index < images.length; index++) {
        const offset = Math.max(-1, Math.min(1, position - index));
        animations[index + 1].currentTime = (1 + offset) * beat;
      }

      const selected = Math.round(position);
      if (selected !== active) {
        active = selected;
        count.textContent = (active + 1) + " of " + cards.length;
        previous.setAttribute("aria-disabled", String(active === 0));
        next.setAttribute("aria-disabled", String(active === last));
      }
    }

    function measureApplications() {
      const enabled = supported;
      applications.classList.toggle("is-live", enabled);
      applications.classList.toggle("is-rest", !enabled);
      controls.hidden = !enabled;
      stride = enabled ? (applications.offsetHeight - stage.offsetHeight) / last : 0;
      if (stride) {
        if (!animations.length) {
          animations = [
            pausedTranslation(track, 0, -100 * last, last * beat),
            ...images.map(image => pausedTranslation(image, -5, 5, 2 * beat))
          ];
        }
        drawApplications();
      } else {
        position = -1;
        animations.forEach(animation => animation.cancel());
        animations = [];
      }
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
      const button = event.target.closest("[data-application-step]");
      if (stride && button && button.getAttribute("aria-disabled") !== "true") {
        showApplication(active + Number(button.dataset.applicationStep), true);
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

  if (typeof VEEKAY_PRODUCTS === "undefined") return;

  const products = [...VEEKAY_PRODUCTS, ...MARKET_PRODUCTS];
  const html = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
  const productUrl = product => "machine.html?m=" + encodeURIComponent(product.id);
  const quoteUrl = product => "enquiry.html?machine=" + encodeURIComponent(product.id);
  const lookup = key => products.find(product => product.id === key || product.name === key)
    || products.find(product => product.id === PRODUCT_ALIASES[key]);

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
    return '<div class="catalog-media ' + className + '">' + image
      + '<span class="image-note"' + (image ? ' hidden' : '') + '>Product photo unavailable</span></div>';
  }

  function watchImages(container) {
    for (const image of container.querySelectorAll(".catalog-media img")) {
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
    const search = document.querySelector("#catalog-search");
    const sort = document.querySelector("#catalog-sort");
    const status = document.querySelector("#catalog-status");
    const categories = document.querySelector("#catalog-categories");
    const reset = document.querySelector("#catalog-reset");
    const more = document.querySelector("#catalog-more");
    const pageSize = 12;
    let visible = pageSize;
    let category = "all";

    categories.innerHTML = Object.entries(CATALOGUE_CATEGORIES)
      .map(([key, label]) => '<button type="button" data-category="' + key + '">' + html(label) + '</button>')
      .join("");

    const normalize = value => value.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
    const searchable = products.map(product => ({
      product,
      words: normalize([product.name, product.blurb, CATALOGUE_CATEGORIES[product.category], ...Object.entries(product.specs).flat()].join(" "))
    }));

    function readFilters() {
      const hash = location.hash.slice(1).toLowerCase();
      category = Object.hasOwn(CATALOGUE_CATEGORIES, hash) ? hash : "all";
      const params = new URLSearchParams(location.search);
      search.value = params.get("q") || "";
      const order = params.get("sort");
      sort.value = Array.from(sort.options).some(option => option.value === order) ? order : "featured";
    }

    function writeFilters() {
      const url = new URL(location.href);
      if (search.value.trim()) url.searchParams.set("q", search.value.trim());
      else url.searchParams.delete("q");
      if (sort.value === "featured") url.searchParams.delete("sort");
      else url.searchParams.set("sort", sort.value);
      url.hash = category === "all" ? "" : category;
      history.replaceState(null, "", url);
    }

    function productCard(product) {
      return '<a class="catalog-card" href="' + productUrl(product) + '">'
        + media(product, "", true)
        + '<div class="catalog-body"><span class="type-note">' + html(CATALOGUE_CATEGORIES[product.category]) + '</span>'
        + '<h2>' + html(product.name) + '</h2><p>' + html(product.blurb) + '</p>'
        + '<span class="card-detail">View product</span></div></a>';
    }

    function render(appendFrom = 0) {
      const query = normalize(search.value);
      const terms = query ? query.split(" ") : [];
      const results = searchable.filter(({ product, words }) =>
        (category === "all" || product.category === category) && terms.every(word => words.includes(word)))
        .map(({ product }) => product);
      if (sort.value === "featured") results.sort((a, b) => Number(b.featured) - Number(a.featured));
      else results.sort((a, b) => (sort.value === "name-asc" ? 1 : -1) * a.name.localeCompare(b.name, undefined, { numeric: true }));

      for (const button of categories.children) button.setAttribute("aria-pressed", String(button.dataset.category === category));
      status.textContent = results.length
        ? "Showing " + Math.min(visible, results.length) + " of " + results.length + (results.length === 1 ? " product" : " products")
        : "0 products";
      reset.hidden = category === "all" && !search.value && sort.value === "featured";
      more.hidden = results.length <= visible;

      if (!results.length) {
        grid.innerHTML = '<div class="catalog-empty"><h2>No products found</h2><p>Try a different model name, material or category.</p></div>';
        return;
      }

      if (appendFrom) {
        grid.insertAdjacentHTML("beforeend", results.slice(appendFrom, visible).map(productCard).join(""));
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
    reset.addEventListener("click", () => {
      category = "all";
      search.value = "";
      sort.value = "featured";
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
    render();
    document.querySelector(".catalog-tools").hidden = false;
  }

  const detail = document.querySelector("#machine-detail");
  if (detail) {
    const selection = new URLSearchParams(location.search).get("m");
    const product = lookup(selection);
    if (product) {
      document.title = product.name + " | Vee Kay Enterprises";
      const specs = Object.entries(product.specs);
      detail.innerHTML =
        '<a class="text-link" href="products.html#' + product.category + '">Back to catalogue</a>'
        + '<div class="detail-layout">' + media(product, "detail-image", false)
        + '<div class="detail-copy"><p class="type-note">' + html(CATALOGUE_CATEGORIES[product.category]) + '</p>'
        + '<h1>' + html(product.name) + '</h1><p>' + html(product.blurb) + '</p>'
        + '<a class="button" href="' + quoteUrl(product) + '">Request a quote</a></div></div>'
        + '<section class="specs"><h2>Specifications</h2>'
        + (specs.length ? '<dl>' + specs.map(([key, value]) =>
          '<div><dt>' + html(key) + '</dt><dd>' + html(value) + '</dd></div>').join("") + '</dl>'
          : '<p>Ask us for the specification sheet and available configurations.</p>')
        + '<p class="source-note"><a class="text-link" href="' + html(product.source) + '">View source listing</a></p></section>';
      watchImages(detail);
    } else {
      detail.innerHTML = '<h1>' + (selection ? 'Product not found' : 'Choose a product')
        + '</h1><p class="source-note"><a class="text-link" href="products.html">Browse the catalogue</a></p>';
    }
  }

  const form = document.querySelector("#enquiry-form");
  if (form) {
    const select = form.elements.machine;
    const selection = new URLSearchParams(location.search).get("machine");
    const product = lookup(selection);
    const names = [...new Set(products.map(entry => entry.name))];
    names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    names.forEach(name => select.add(new Option(name, name)));
    if (product) select.value = product.name;

    form.addEventListener("submit", event => {
      event.preventDefault();
      const fields = new FormData(form);
      const subject = fields.get("machine") ? "Quote request for " + fields.get("machine") : "Industrial printing equipment enquiry";
      const body = [
        ["Name", fields.get("name")], ["Company", fields.get("company")],
        ["Email", fields.get("email")], ["Phone", fields.get("phone")],
        ["City", fields.get("city")], ["Product", fields.get("machine")]
      ].filter(([, value]) => value).map(([key, value]) => key + ": " + value)
        .concat("", fields.get("message")).join("\n");
      document.querySelector("#form-status").textContent = "Your email app will open with the draft. Send it there when you’re ready.";
      window.location.href = "mailto:veekayenterprises1@gmail.com?subject="
        + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
    });
    form.querySelector('button[type="submit"]').hidden = false;
  }
})();
