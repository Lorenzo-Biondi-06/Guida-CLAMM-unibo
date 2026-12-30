/**
 * iOS 27 Liquid Glass Optics & Continuous Gesture Physics (Zero-Dependency ES Module)
 * Snell's-law SVG <feDisplacementMap> refraction + 1:1 spring/jelly gesture engine.
 */

const SVG_NS = "http://www.w3.org/2000/svg";
const GLASS_SELECTOR = [
  ".ios27-glass-lg", ".ios27-glass-md", ".ios27-glass-sm", ".ios27-glass-clear",
  ".ios27-tab-bar", ".ios27-tab-prominent", ".ios27-btn--glass", ".ios27-alert",
  ".ios27-action-sheet-group", ".ios27-action-sheet-cancel", ".ios27-popover",
  ".ios27-context-menu", ".ios27-search-field--glass", ".ios27-glass-group", "[data-ios27-refract]",
].join(",");

const filterCache = new Map();
const activeFilters = new WeakMap();
const initializedNodes = new WeakSet();
let svgDefs = null;
let filterSeq = 0;

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function supportsSvgBackdropFilter() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const isChromium = /Chrom(?:e|ium)\/|Edg\//.test(navigator.userAgent);
  const canBackdrop = typeof CSS !== "undefined" && typeof CSS.supports === "function" &&
    (CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)"));
  if (!isChromium || !canBackdrop) return false;
  try { return Boolean(document.createElement("canvas").getContext("2d")); } catch { return false; }
}

function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function ensureSvgContainer() {
  if (svgDefs?.isConnected) return svgDefs;
  const svg = svgEl("svg", { "aria-hidden": "true" });
  svg.style.cssText = "position:fixed;width:0;height:0;overflow:hidden;pointer-events:none;";
  const defs = svgEl("defs");
  const clip = svgEl("clipPath", { id: "ios27-squircle-clip", clipPathUnits: "objectBoundingBox" });
  clip.appendChild(svgEl("path", { d: "M 0.5,0 C 0.88,0 1,0.12 1,0.5 C 1,0.88 0.88,1 0.5,1 C 0.12,1 0,0.88 0,0.5 C 0,0.12 0.12,0 0.5,0 Z" }));
  const spec = svgEl("filter", { id: "ios27-specular-rim", "color-interpolation-filters": "sRGB" });
  spec.appendChild(svgEl("feGaussianBlur", { in: "SourceAlpha", stdDeviation: "1.5", result: "edgeBlur" }));
  const light = svgEl("feSpecularLighting", { in: "edgeBlur", surfaceScale: "2", specularConstant: "0.75", specularExponent: "24", "lighting-color": "#ffffff", result: "spec" });
  light.appendChild(svgEl("feDistantLight", { azimuth: "225", elevation: "48" }));
  spec.append(light, svgEl("feComposite", { in: "spec", in2: "SourceAlpha", operator: "in", result: "specClip" }));
  const specMerge = svgEl("feMerge");
  specMerge.append(svgEl("feMergeNode", { in: "SourceGraphic" }), svgEl("feMergeNode", { in: "specClip" }));
  spec.appendChild(specMerge);
  const merge = svgEl("filter", { id: "ios27-glass-merge", "color-interpolation-filters": "sRGB" });
  merge.append(
    svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: "8", result: "blur" }),
    svgEl("feColorMatrix", { in: "blur", type: "matrix", values: "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 19 -9", result: "goo" }),
    svgEl("feComposite", { in: "SourceGraphic", in2: "goo", operator: "atop" }),
  );
  defs.append(clip, spec, merge);
  svg.appendChild(defs);
  (document.body || document.documentElement).appendChild(svg);
  svgDefs = defs;
  return defs;
}

function toEdge(px, py, width, height, radius) {
  const reach = radius * 1.2;
  if (radius > 0 && reach <= Math.min(width, height) / 2) {
    const a = Math.abs(px) - (width / 2 - reach), b = Math.abs(py) - (height / 2 - reach);
    if (a > 0 && b > 0) {
      const u = a / reach, v = b / reach, g = Math.pow(Math.pow(u, 2.5) + Math.pow(v, 2.5), 1 / 2.5) || 1;
      const gx = Math.pow(u / g, 1.5), gy = Math.pow(v / g, 1.5), norm = Math.hypot(gx, gy) || 1;
      return { distance: ((1 - g) * reach) / norm, nx: (gx / norm) * Math.sign(px), ny: (gy / norm) * Math.sign(py) };
    }
    const dx = width / 2 - Math.abs(px), dy = height / 2 - Math.abs(py);
    return dx < dy ? { distance: dx, nx: Math.sign(px), ny: 0 } : { distance: dy, nx: 0, ny: Math.sign(py) };
  }
  const qx = Math.abs(px) - (width / 2 - radius), qy = Math.abs(py) - (height / 2 - radius);
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), len = Math.hypot(ox, oy);
  return {
    distance: radius - (len + Math.min(Math.max(qx, qy), 0)),
    nx: len > 0 ? (ox / len) * Math.sign(px) : qx > qy ? Math.sign(px) : 0,
    ny: len > 0 ? (oy / len) * Math.sign(py) : qx > qy ? 0 : Math.sign(py),
  };
}

function createDisplacementMap(width, height, radius, isLens) {
  const w = Math.max(16, Math.round(width)), h = Math.max(16, Math.round(height)), short = Math.min(w, h);
  const bezel = isLens ? clamp(short * 0.16, 4, 10) : clamp(2.4 + short * 0.059, 3, 12);
  const thickness = isLens ? clamp(short * 0.22, 8, 20) : Math.min(short * 0.33, 48);
  const samples = new Float32Array(64);
  let maxShift = 0.001;
  for (let i = 0; i < 64; i++) {
    const t = Math.max(0.001, i / 63);
    if (isLens) {
      const surface = Math.pow(1 - Math.pow(1 - t, 4), 0.25);
      const incident = Math.atan(Math.pow(1 - t, 3) / Math.pow(surface, 3));
      samples[i] = Math.tan(incident - Math.asin(Math.sin(incident) / 1.5)) * (thickness + surface * bezel);
    } else samples[i] = thickness * (1 - t);
    if (samples[i] > maxShift) maxShift = samples[i];
  }
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(w, h), { data } = img, dir = isLens ? 1 : -1;
  for (let y = 0; y < h; y++) {
    const py = y + 0.5 - h / 2;
    for (let x = 0; x < w; x++) {
      const edge = toEdge(x + 0.5 - w / 2, py, w, h, radius), dist = Math.max(0, edge.distance), idx = (y * w + x) * 4;
      let shift = 0;
      if (dist < bezel) {
        const pos = (dist / bezel) * 63, lo = Math.floor(pos);
        shift = samples[lo] + (samples[Math.min(lo + 1, 63)] - samples[lo]) * (pos - lo);
      }
      data[idx] = Math.round(127.5 + ((dir * edge.nx * shift) / maxShift) * 127.5);
      data[idx + 1] = Math.round(127.5 + ((dir * edge.ny * shift) / maxShift) * 127.5);
      data[idx + 2] = 128; data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { url: canvas.toDataURL("image/png"), maxShift, w, h };
}

function getOrBuildLensFilter(width, height, radius, blurStd, isLens) {
  const key = `${Math.round(width / 2) * 2}x${Math.round(height / 2) * 2}r${Math.round(radius)}b${blurStd.toFixed(1)}${isLens ? "L" : "P"}`;
  if (filterCache.has(key)) return filterCache.get(key);
  const map = createDisplacementMap(width, height, radius, isLens);
  if (!map) return null;
  const defs = ensureSvgContainer(), id = `ios27-lens-${++filterSeq}`, box = { x: 0, y: 0, width: map.w, height: map.h };
  const filter = svgEl("filter", { id, ...box, filterUnits: "userSpaceOnUse", primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB" });
  let inSrc = "SourceGraphic";
  if (blurStd > 0.1) {
    filter.appendChild(svgEl("feGaussianBlur", { in: "SourceGraphic", stdDeviation: blurStd.toFixed(2), result: "wide" }));
    const merge = svgEl("feMerge", { result: "base" });
    merge.append(svgEl("feMergeNode", { in: "SourceGraphic" }), svgEl("feMergeNode", { in: "wide" }));
    filter.appendChild(merge);
    inSrc = "base";
  }
  const baseScale = map.maxShift * (isLens ? 1.85 : 1.15);
  filter.append(
    svgEl("feImage", { href: map.url, ...box, preserveAspectRatio: "none", result: "disp" }),
    svgEl("feDisplacementMap", { in: inSrc, in2: "disp", scale: baseScale.toFixed(2), xChannelSelector: "R", yChannelSelector: "G", result: "bentR" }),
    svgEl("feDisplacementMap", { in: inSrc, in2: "disp", scale: (baseScale * 1.045).toFixed(2), xChannelSelector: "R", yChannelSelector: "G", result: "bentG" }),
    svgEl("feDisplacementMap", { in: inSrc, in2: "disp", scale: (baseScale * 1.09).toFixed(2), xChannelSelector: "R", yChannelSelector: "G", result: "bentB" }),
    svgEl("feColorMatrix", { in: "bentR", type: "matrix", values: "1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "chR" }),
    svgEl("feColorMatrix", { in: "bentG", type: "matrix", values: "0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0", result: "chG" }),
    svgEl("feColorMatrix", { in: "bentB", type: "matrix", values: "0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0", result: "chB" }),
    svgEl("feBlend", { in: "chR", in2: "chG", mode: "screen", result: "chRG" }),
    svgEl("feBlend", { in: "chRG", in2: "chB", mode: "screen", result: "dispRGB" }),
    svgEl("feGaussianBlur", { in: "dispRGB", stdDeviation: blurStd > 0.1 ? "0.3" : "0.1" }),
  );
  defs.appendChild(filter);
  if (filterCache.size >= 24) {
    const oldestKey = filterCache.keys().next().value;
    filterCache.get(oldestKey)?.el?.remove();
    filterCache.delete(oldestKey);
  }
  const entry = { url: `url("#${id}")`, el: filter };
  filterCache.set(key, entry);
  return entry;
}

export function applyRefraction(el, { isLens = false } = {}) {
  if (!el || !supportsSvgBackdropFilter()) return;
  const w = el.offsetWidth, h = el.offsetHeight;
  if (!w || !h) return;
  const cs = getComputedStyle(el), rawR = parseFloat(cs.borderTopLeftRadius) || 0;
  const radius = Math.min(w / 2, h / 2, cs.borderTopLeftRadius.endsWith("%") ? (Math.min(w, h) * rawR) / 100 : rawR);
  const rawT = parseFloat(cs.getPropertyValue("--ios27-glass-transparency"));
  const t = Number.isFinite(rawT) ? clamp(rawT, 0, 1) : 0.5;
  const baseBlur = parseFloat(cs.getPropertyValue("--ios27-glass-blur"));
  const blurStd = isLens ? 0 : (Number.isFinite(baseBlur) ? baseBlur : 6) * (0.5 + 0.8 * t);
  const entry = getOrBuildLensFilter(w, h, radius, blurStd, isLens);
  if (!entry) return;
  el.style.setProperty("--ios27-refraction-filter", entry.url);
  el.classList.add("ios27-refraction-ready");
  activeFilters.set(el, isLens);
}

function animateSpring({ from, to, initialVelocity = 0, stiffness = 225, damping = 21, onUpdate, onDone }) {
  if (reducedMotion() || (Math.abs(to - from) < 0.05 && Math.abs(initialVelocity) < 1)) {
    onUpdate(to, 0, 1); onDone?.(); return () => {};
  }
  let pos = from, vel = initialVelocity, raf = 0, last = performance.now();
  const dist = Math.max(1, Math.abs(to - from));
  const step = (now) => {
    const dt = Math.min(0.032, Math.max(0.004, (now - last) / 1000));
    last = now;
    vel += (-stiffness * (pos - to) - damping * vel) * dt;
    pos += vel * dt;
    const progress = clamp(1 - Math.abs(to - pos) / dist, 0, 1);
    if (Math.abs(pos - to) < 0.15 && Math.abs(vel) < 1.5) { onUpdate(to, 0, 1); onDone?.(); return; }
    onUpdate(pos, vel, progress);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return () => cancelAnimationFrame(raf);
}

function initTabBar(bar) {
  if (initializedNodes.has(bar)) return;
  initializedNodes.add(bar);
  let lens = bar.querySelector(".ios27-tab-lens");
  if (!lens) {
    lens = document.createElement("span"); lens.className = "ios27-tab-lens"; lens.setAttribute("aria-hidden", "true");
    bar.prepend(lens);
  }
  const items = () => [...bar.querySelectorAll(".ios27-tab-item")];
  let stopSpring = () => {}, currentX = 0, currentW = 0, drag = null, suppressClick = false;

  const paintLens = (x, w, vel = 0) => {
    currentX = x; currentW = w;
    const s = clamp(Math.abs(vel) / 1400, 0, 0.18);
    lens.style.width = `${w}px`;
    lens.style.transform = `translate3d(${x}px, 0, 0) scale(${(1 + s).toFixed(3)}, ${(1 - s * 0.4).toFixed(3)})`;
  };

  const placeLens = (target, animate = false, initialVelocity = 0) => {
    if (!target || bar.classList.contains("is-minimized")) return;
    const nextX = target.offsetLeft - 4, nextW = target.offsetWidth + 4;
    if (!animate || !currentW) return paintLens(nextX, nextW, 0);
    stopSpring();
    const startX = currentX, startW = currentW;
    bar.classList.add("is-lifting"); lens.classList.add("is-lifting");
    stopSpring = animateSpring({
      from: startX, to: nextX, initialVelocity, stiffness: 225, damping: 21,
      onUpdate: (x, vel, progress) => paintLens(x, startW + (nextW - startW) * progress, vel),
      onDone: () => {
        bar.classList.remove("is-lifting"); lens.classList.remove("is-lifting");
        paintLens(nextX, nextW, 0);
      },
    });
  };

  const selectTab = (tab, initialVelocity = 0) => {
    if (!tab || tab.disabled) return;
    for (const item of items()) {
      const active = item === tab;
      item.classList.toggle("is-active", active);
      item.setAttribute("aria-selected", active ? "true" : "false");
    }
    placeLens(tab, true, initialVelocity);
    bar.dispatchEvent(new CustomEvent("ios27:tabchange", { bubbles: true, detail: { tab, value: tab.dataset.value ?? tab.textContent.trim() } }));
  };

  bar.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0 || bar.classList.contains("is-minimized")) return;
    const list = items();
    if (!list.length) return;
    stopSpring();
    drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, lastX: e.clientX, lastT: performance.now(), velX: 0, anchorX: currentX, moved: false };
    bar.classList.add("is-lifting"); lens.classList.add("is-lifting");
  });

  bar.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
        drag = null; bar.classList.remove("is-lifting", "is-scrubbing"); lens.classList.remove("is-lifting"); return;
      }
      if (Math.abs(dx) < 4) return;
      drag.moved = true; bar.classList.add("is-scrubbing"); bar.setPointerCapture?.(e.pointerId);
    }
    const now = performance.now(), dt = Math.max(4, now - drag.lastT);
    drag.velX = drag.velX * 0.55 + (((e.clientX - drag.lastX) / dt) * 1000) * 0.45;
    drag.lastX = e.clientX; drag.lastT = now;
    const list = items(), minX = list[0].offsetLeft - 4, maxX = list[list.length - 1].offsetLeft - 4;
    const rawX = drag.anchorX + dx;
    const clampedX = rawX < minX ? minX + (rawX - minX) * 0.25 : rawX > maxX ? maxX + (rawX - maxX) * 0.25 : rawX;
    const nearest = list.reduce((a, b) => Math.abs((b.offsetLeft - 4) - clampedX) < Math.abs((a.offsetLeft - 4) - clampedX) ? b : a, list[0]);
    paintLens(clampedX, nearest.offsetWidth + 4, drag.velX);
  });

  const endScrub = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, velX } = drag;
    drag = null; bar.classList.remove("is-scrubbing");
    if (!moved) {
      bar.classList.remove("is-lifting"); lens.classList.remove("is-lifting");
      return;
    }
    suppressClick = true;
    const list = items().filter((el) => !el.disabled), projX = currentX + velX * 0.08;
    const target = list.reduce((best, item) => {
      const dist = Math.abs((item.offsetLeft - 4) - projX);
      return dist < best.dist ? { item, dist } : best;
    }, { item: list[0], dist: Infinity }).item;
    selectTab(target, velX);
  };

  bar.addEventListener("pointerup", endScrub);
  bar.addEventListener("pointercancel", endScrub);
  bar.addEventListener("click", (e) => {
    if (suppressClick) { suppressClick = false; return; }
    if (bar.classList.contains("is-minimized")) {
      bar.classList.remove("is-minimized"); bar.closest(".ios27-tab-bar-dock")?.classList.remove("is-minimized");
      requestAnimationFrame(() => placeLens(items().find((el) => el.classList.contains("is-active")) || items()[0], false));
      return bar.dispatchEvent(new CustomEvent("ios27:tabexpand", { bubbles: true }));
    }
    const tab = e.target.closest(".ios27-tab-item");
    if (tab && bar.contains(tab)) selectTab(tab);
  });
  bar.addEventListener("keydown", (e) => {
    const list = items().filter((el) => !el.disabled), idx = list.indexOf(document.activeElement);
    if (idx < 0) return;
    const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!delta && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? list[0] : e.key === "End" ? list[list.length - 1] : list[(idx + delta + list.length) % list.length];
    next?.focus(); selectTab(next);
  });
  const active = bar.querySelector('.ios27-tab-item.is-active, .ios27-tab-item[aria-selected="true"]') || items()[0];
  requestAnimationFrame(() => placeLens(active, false));
}

function initTabBarDock(dock) {
  if (initializedNodes.has(dock) || !dock.dataset.scrollTarget || dock.dataset.autoMinimize === "false") return;
  initializedNodes.add(dock);
  const scroller = document.querySelector(dock.dataset.scrollTarget), bar = dock.querySelector(".ios27-tab-bar");
  const readY = () => (scroller && scroller !== document.body ? scroller.scrollTop : window.scrollY);
  let anchorY = readY();
  (scroller || window).addEventListener("scroll", () => {
    const y = Math.max(0, readY()), delta = y - anchorY;
    if (delta > 140 && y > 140) {
      dock.classList.add("is-minimized"); bar?.classList.add("is-minimized"); anchorY = y;
    } else if (delta < -24 || y <= 20) {
      dock.classList.remove("is-minimized"); bar?.classList.remove("is-minimized"); anchorY = y;
    }
  }, { passive: true });
}

function initSwitch(el) {
  if (initializedNodes.has(el)) return;
  initializedNodes.add(el);
  applyRefraction(el.querySelector(".ios27-switch-thumb"), { isLens: true });
  const isOn = () => el.getAttribute("aria-checked") === "true" || el.classList.contains("is-checked");
  let stopSpring = () => {}, currentX = isOn() ? 23 : 0, drag = null, suppressClick = false, liftTimer = 0;

  const paintThumb = (x, vel = 0) => {
    currentX = x;
    const s = clamp(Math.abs(vel) / 1400, 0, 0.14);
    el.style.setProperty("--ios27-thumb-x", `${x.toFixed(2)}px`);
    if (s > 0.01) {
      el.style.setProperty("--ios27-thumb-sx", (1 + s).toFixed(3));
      el.style.setProperty("--ios27-thumb-sy", (1 - s * 0.45).toFixed(3));
    } else {
      el.style.removeProperty("--ios27-thumb-sx"); el.style.removeProperty("--ios27-thumb-sy");
    }
  };

  const commit = (next, initialVelocity = 0, heldAt = 0) => {
    el.setAttribute("aria-checked", next ? "true" : "false");
    el.classList.toggle("is-checked", next);
    el.dispatchEvent(new CustomEvent("ios27:change", { bubbles: true, detail: { checked: next } }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    const targetX = next ? 23 : 0;
    stopSpring();
    el.classList.add("is-animating");
    clearTimeout(liftTimer);
    liftTimer = setTimeout(() => el.classList.remove("is-dragging"), Math.max(0, 180 - (performance.now() - heldAt)));
    stopSpring = animateSpring({
      from: currentX, to: targetX, initialVelocity, stiffness: 680, damping: 42,
      onUpdate: (x, vel) => paintThumb(x, vel),
      onDone: () => {
        el.classList.remove("is-animating");
        el.style.removeProperty("--ios27-thumb-x");
        el.style.removeProperty("--ios27-thumb-sx");
        el.style.removeProperty("--ios27-thumb-sy");
        currentX = targetX;
      },
    });
  };

  el.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0 || el.disabled) return;
    stopSpring(); clearTimeout(liftTimer);
    el.setPointerCapture?.(e.pointerId); el.classList.add("is-dragging");
    drag = { id: e.pointerId, startX: e.clientX, lastX: e.clientX, lastT: performance.now(), velX: 0, fromX: isOn() ? 22 : 0, moved: false, at: performance.now() };
  });
  el.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.startX;
    if (Math.abs(dx) > 3) drag.moved = true;
    const now = performance.now(), dt = Math.max(4, now - drag.lastT);
    drag.velX = drag.velX * 0.55 + (((e.clientX - drag.lastX) / dt) * 1000) * 0.45;
    drag.lastX = e.clientX; drag.lastT = now;
    const raw = drag.fromX + dx;
    const x = raw < 0 ? raw * 0.2 : raw > 22 ? 22 + (raw - 22) * 0.2 : raw;
    paintThumb(x, drag.velX);
  });
  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, velX, at } = drag;
    drag = null; suppressClick = true;
    const next = moved ? (currentX + velX * 0.05) >= 11 : !isOn();
    commit(next, velX, at);
  };
  el.addEventListener("pointerup", endDrag);
  el.addEventListener("pointercancel", () => { drag = null; commit(isOn(), 0, 0); });
  el.addEventListener("click", () => { if (suppressClick) { suppressClick = false; return; } if (!el.disabled) commit(!isOn(), 0, performance.now()); });
}

function initSlider(root) {
  if (initializedNodes.has(root)) return;
  initializedNodes.add(root);
  const input = root.querySelector('input[type="range"]'), thumb = root.querySelector(".ios27-slider-thumb");
  if (!input) return;
  applyRefraction(thumb, { isLens: true });
  const sync = () => {
    const min = parseFloat(input.min || "0"), max = parseFloat(input.max || "100"), val = parseFloat(input.value || "0");
    root.style.setProperty("--ios27-progress", (max > min ? clamp((val - min) / (max - min), 0, 1) : 0).toFixed(4));
  };
  let releaseTimer = 0, lastX = 0;
  const startDrag = (e) => { if (!input.disabled) { clearTimeout(releaseTimer); lastX = e.clientX ?? 0; root.classList.add("is-dragging"); } };
  const moveDrag = (e) => {
    if (!root.classList.contains("is-dragging")) return;
    const dx = (e.clientX ?? lastX) - lastX; lastX = e.clientX ?? lastX;
    const s = clamp(Math.abs(dx) * 0.014, 0, 0.16);
    root.style.setProperty("--ios27-thumb-sx", (1 + s).toFixed(3));
    root.style.setProperty("--ios27-thumb-sy", (1 - s * 0.5).toFixed(3));
  };
  const stopDrag = () => {
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => { root.classList.remove("is-dragging"); root.style.removeProperty("--ios27-thumb-sx"); root.style.removeProperty("--ios27-thumb-sy"); }, 140);
  };
  input.addEventListener("input", sync); input.addEventListener("change", sync);
  input.addEventListener("pointerdown", startDrag); window.addEventListener("pointermove", moveDrag);
  window.addEventListener("pointerup", stopDrag); window.addEventListener("pointercancel", stopDrag);
  sync();
}

function initSegmented(root) {
  if (initializedNodes.has(root)) return;
  initializedNodes.add(root);
  let thumb = root.querySelector(".ios27-segmented-thumb");
  if (!thumb) {
    thumb = document.createElement("span"); thumb.className = "ios27-segmented-thumb"; thumb.setAttribute("aria-hidden", "true");
    root.prepend(thumb);
  }
  const segments = () => [...root.querySelectorAll(".ios27-segment")];
  let stopSpring = () => {}, currentX = 0;
  const moveThumb = (seg, animate = false) => {
    if (!seg) return;
    const nextX = seg.offsetLeft - 2; thumb.style.width = `${seg.offsetWidth}px`;
    if (!animate) { currentX = nextX; thumb.style.transform = `translate3d(${nextX}px, 0, 0)`; return; }
    stopSpring(); thumb.classList.add("is-lifting");
    stopSpring = animateSpring({
      from: currentX, to: nextX, stiffness: 443, damping: 34,
      onUpdate: (x) => { currentX = x; thumb.style.transform = `translate3d(${x}px, 0, 0)`; },
      onDone: () => thumb.classList.remove("is-lifting"),
    });
  };
  const choose = (seg) => {
    if (!seg || seg.disabled) return;
    for (const s of segments()) {
      const active = s === seg;
      s.classList.toggle("is-active", active); s.setAttribute("aria-checked", active ? "true" : "false"); s.tabIndex = active ? 0 : -1;
    }
    moveThumb(seg, true);
    root.dispatchEvent(new CustomEvent("ios27:change", { bubbles: true, detail: { value: seg.dataset.value ?? seg.textContent.trim() } }));
  };
  root.addEventListener("click", (e) => { const seg = e.target.closest(".ios27-segment"); if (seg && root.contains(seg)) choose(seg); });
  root.addEventListener("keydown", (e) => {
    const list = segments().filter((s) => !s.disabled), idx = list.indexOf(document.activeElement);
    if (idx < 0 || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const next = list[(idx + (e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1) + list.length) % list.length];
    next?.focus(); choose(next);
  });
  requestAnimationFrame(() => moveThumb(root.querySelector('.ios27-segment[aria-checked="true"], .ios27-segment.is-active') || segments()[0], false));
}

function initNavBar(bar) {
  if (initializedNodes.has(bar)) return;
  initializedNodes.add(bar);
  const scroller = bar.dataset.scrollTarget ? document.querySelector(bar.dataset.scrollTarget) : bar.parentElement;
  const range = Math.max(1, parseFloat(bar.dataset.scrollRange || "44"));
  const readY = () => (scroller && scroller !== document.body && scroller.scrollHeight > scroller.clientHeight ? scroller.scrollTop : window.scrollY);
  const update = () => {
    const p = clamp(Math.max(0, readY()) / range, 0, 1);
    bar.style.setProperty("--ios27-scroll-p", p.toFixed(4));
    bar.classList.toggle("is-scrolled", p >= 0.85);
  };
  (scroller || window).addEventListener("scroll", update, { passive: true });
  window.addEventListener("scroll", update, { passive: true });
  update();
}

function initSheet(backdrop) {
  if (initializedNodes.has(backdrop)) return;
  initializedNodes.add(backdrop);
  const sheet = backdrop.querySelector(".ios27-sheet");
  if (!sheet) return;
  let stopSpring = () => {}, drag = null;

  const detents = () => {
    const H = backdrop.clientHeight || window.innerHeight || 844;
    return [Math.round(H * 0.25), Math.round(H * 0.525), Math.max(280, H - 62)];
  };
  const applyHeight = (h, translateY = 0) => {
    const [, medH, largeH] = detents();
    sheet.style.height = `${h.toFixed(1)}px`;
    sheet.style.transform = translateY > 0 ? `translate3d(0, ${translateY.toFixed(1)}px, 0)` : "";
    sheet.style.setProperty("--ios27-sheet-progress", clamp((h - medH) / Math.max(1, largeH - medH), 0, 1).toFixed(3));
  };

  sheet.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0 || !backdrop.classList.contains("is-open")) return;
    const isGrabber = Boolean(e.target.closest(".ios27-sheet-grabber"));
    if (!isGrabber && e.target.closest("input, textarea, select, button, a, [role='slider'], [data-ios27-no-sheet-drag]")) return;
    stopSpring();
    drag = { id: e.pointerId, startY: e.clientY, startX: e.clientX, lastY: e.clientY, lastT: performance.now(), velY: 0, startH: sheet.getBoundingClientRect().height, curH: sheet.getBoundingClientRect().height, ty: 0, moved: false };
  });

  sheet.addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.startY, dx = e.clientX - drag.startX;
    if (!drag.moved) {
      if (Math.abs(dy) < 6 || Math.abs(dx) > Math.abs(dy)) return;
      drag.moved = true; sheet.classList.add("is-dragging"); sheet.setPointerCapture?.(e.pointerId);
    }
    const now = performance.now(), dt = Math.max(4, now - drag.lastT);
    drag.velY = drag.velY * 0.55 + (((e.clientY - drag.lastY) / dt) * 1000) * 0.45;
    drag.lastY = e.clientY; drag.lastT = now;
    const [smallH, , largeH] = detents(), wantH = drag.startH - dy;
    if (wantH > largeH) { drag.curH = largeH + (wantH - largeH) * 0.25; drag.ty = 0; }
    else if (wantH < smallH) { drag.curH = smallH; drag.ty = smallH - wantH; }
    else { drag.curH = wantH; drag.ty = 0; }
    applyHeight(drag.curH, drag.ty);
  });

  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const { moved, curH, ty, velY } = drag;
    drag = null; sheet.classList.remove("is-dragging");
    if (!moved) return;
    const list = detents(), [smallH, medH] = list, projH = (curH - ty) - velY * 0.14;
    if ((ty > 48 && velY >= -80) || (velY > 750 && curH < medH * 1.15) || projH < smallH * 0.6) {
      closeSheet(backdrop);
      setTimeout(() => { sheet.style.height = ""; sheet.style.transform = ""; sheet.style.removeProperty("--ios27-sheet-progress"); }, 320);
      return;
    }
    const targetH = list.reduce((a, b) => Math.abs(b - projH) < Math.abs(a - projH) ? b : a, medH);
    stopSpring = animateSpring({
      from: curH - ty, to: targetH, initialVelocity: -velY, stiffness: 320, damping: 32,
      onUpdate: (v) => applyHeight(Math.max(smallH, v), v < smallH ? smallH - v : 0),
      onDone: () => {
        applyHeight(targetH, 0);
        backdrop.dispatchEvent(new CustomEvent("ios27:detentchange", { bubbles: true, detail: { height: targetH, detent: list.indexOf(targetH) } }));
      },
    });
  };
  sheet.addEventListener("pointerup", endDrag);
  sheet.addEventListener("pointercancel", endDrag);
}

function initSearchBar(bar) {
  if (initializedNodes.has(bar)) return;
  initializedNodes.add(bar);
  const input = bar.querySelector(".ios27-search-input"), clear = bar.querySelector(".ios27-search-clear"), cancel = bar.querySelector(".ios27-search-cancel");
  if (!input) return;
  const sync = () => bar.classList.toggle("has-value", input.value.length > 0);
  input.addEventListener("focus", () => bar.classList.add("is-focused"));
  input.addEventListener("blur", () => { if (!input.value) bar.classList.remove("is-focused"); });
  input.addEventListener("input", sync);
  clear?.addEventListener("click", () => { input.value = ""; sync(); input.focus(); input.dispatchEvent(new Event("input", { bubbles: true })); });
  cancel?.addEventListener("click", () => {
    input.value = ""; sync(); bar.classList.remove("is-focused"); input.blur();
    bar.dispatchEvent(new CustomEvent("ios27:searchcancel", { bubbles: true }));
  });
  sync();
}

function initWheelPicker(picker) {
  if (initializedNodes.has(picker)) return;
  initializedNodes.add(picker);
  const track = picker.querySelector(".ios27-wheel-track"), options = [...picker.querySelectorAll(".ios27-wheel-option")];
  if (!track || !options.length) return;
  const update = () => {
    const center = track.scrollTop + track.clientHeight / 2;
    let best = options[0], bestDist = Infinity;
    for (const opt of options) {
      const optCenter = opt.offsetTop + opt.offsetHeight / 2, dist = optCenter - center, abs = Math.abs(dist);
      if (abs < bestDist) { bestDist = abs; best = opt; }
      const ratio = clamp(dist / (track.clientHeight / 2), -1, 1);
      opt.style.transform = `rotateX(${(-ratio * 42).toFixed(1)}deg) scale(${(1 - Math.abs(ratio) * 0.16).toFixed(3)})`;
    }
    for (const opt of options) opt.classList.toggle("is-selected", opt === best);
  };
  let timer = 0;
  track.addEventListener("scroll", () => {
    update();
    clearTimeout(timer);
    timer = setTimeout(() => {
      const sel = picker.querySelector(".ios27-wheel-option.is-selected");
      if (sel) picker.dispatchEvent(new CustomEvent("ios27:change", { bubbles: true, detail: { value: sel.dataset.value ?? sel.textContent.trim() } }));
    }, 90);
  }, { passive: true });
  options.forEach((opt) => opt.addEventListener("click", () => track.scrollTo({ top: opt.offsetTop + opt.offsetHeight / 2 - track.clientHeight / 2, behavior: reducedMotion() ? "auto" : "smooth" })));
  requestAnimationFrame(update);
}

export function setTransparency(value, target = document.documentElement) {
  const num = clamp(parseFloat(value), 0, 1);
  if (!Number.isFinite(num)) return;
  target.style.setProperty("--ios27-glass-transparency", String(num));
  for (const label of document.querySelectorAll("[data-ios27-transparency-value]")) label.textContent = `${Math.round(num * 100)}%`;
  for (const el of document.querySelectorAll(".ios27-refraction-ready")) applyRefraction(el, { isLens: Boolean(activeFilters.get(el)) });
}

export function setTheme(mode, target = document.documentElement) {
  if (mode === "auto" || !mode) target.removeAttribute("data-theme");
  else target.setAttribute("data-theme", mode === "dark" ? "dark" : "light");
}

const sheetBg = () => document.querySelector("[data-ios27-sheet-bg]") || document.querySelector(".ios27-sheet-bg");
const resolveEl = (el) => (typeof el === "string" ? document.querySelector(el) : el);

export const openAlert = (el) => resolveEl(el)?.classList.add("is-open");
export const closeAlert = (el) => resolveEl(el)?.classList.remove("is-open");
export const openActionSheet = (el) => resolveEl(el)?.classList.add("is-open");
export const closeActionSheet = (el) => resolveEl(el)?.classList.remove("is-open");

export const openSheet = (el, opts = {}) => {
  const bd = resolveEl(el);
  if (!bd) return;
  const sheet = bd.querySelector(".ios27-sheet");
  if (sheet && opts.detent) {
    const H = bd.clientHeight || window.innerHeight || 844;
    const map = { 0.25: Math.round(H * 0.25), 0.5: Math.round(H * 0.525), 1: Math.max(280, H - 62) };
    if (map[opts.detent]) {
      sheet.style.height = `${map[opts.detent]}px`;
      sheet.style.setProperty("--ios27-sheet-progress", opts.detent >= 1 ? "1" : "0");
    }
  }
  bd.classList.add("is-open");
  sheetBg()?.classList.add("is-sheet-open");
};

export const closeSheet = (el) => {
  const bd = resolveEl(el);
  if (!bd) return;
  bd.classList.remove("is-open");
  const sheet = bd.querySelector(".ios27-sheet");
  if (sheet) setTimeout(() => { if (!bd.classList.contains("is-open")) { sheet.style.height = ""; sheet.style.transform = ""; sheet.style.removeProperty("--ios27-sheet-progress"); } }, 350);
  if (!document.querySelector(".ios27-sheet-backdrop.is-open")) sheetBg()?.classList.remove("is-sheet-open");
};

export function openContextMenu(menu, anchorOrEvent) {
  const el = resolveEl(menu);
  if (!el) return;
  el.closest(".ios27-context-backdrop")?.classList.add("is-open");
  el.classList.add("is-open");
  if (anchorOrEvent) {
    const rect = anchorOrEvent.getBoundingClientRect ? anchorOrEvent.getBoundingClientRect() : null;
    const x = rect ? rect.left : anchorOrEvent.clientX ?? 16, y = rect ? rect.bottom + 8 : anchorOrEvent.clientY ?? 16;
    el.style.left = `${clamp(x, 16, Math.max(16, window.innerWidth - el.offsetWidth - 16))}px`;
    el.style.top = `${clamp(y, 16, Math.max(16, window.innerHeight - el.offsetHeight - 16))}px`;
  }
}
export const closeContextMenu = (menu) => {
  const el = resolveEl(menu);
  if (!el) return;
  el.classList.remove("is-open");
  el.closest(".ios27-context-backdrop")?.classList.remove("is-open");
};

export function openPopover(popover, anchor) {
  const el = resolveEl(popover);
  if (!el) return;
  el.classList.add("is-open");
  const target = resolveEl(anchor);
  if (!target?.getBoundingClientRect) return;
  const r = target.getBoundingClientRect(), pw = el.offsetWidth || 260, ph = el.offsetHeight || 160;
  const placeBelow = r.bottom + ph + 16 <= window.innerHeight || r.top < ph + 16;
  const left = clamp(r.left + r.width / 2 - pw / 2, 12, Math.max(12, window.innerWidth - pw - 12));
  const top = placeBelow ? Math.min(r.bottom + 10, window.innerHeight - ph - 12) : Math.max(12, r.top - ph - 10);
  el.classList.toggle("ios27-popover--top", placeBelow);
  el.classList.toggle("ios27-popover--bottom", !placeBelow);
  el.style.left = `${left}px`; el.style.top = `${top}px`;
  el.style.setProperty("--ios27-arrow-x", `${clamp(r.left + r.width / 2 - left, 24, pw - 24)}px`);
}
export const closePopover = (popover) => resolveEl(popover)?.classList.remove("is-open");

export function initIOS27(root = document) {
  ensureSvgContainer();
  const canRefract = supportsSvgBackdropFilter();
  let resizeObserver = null;
  if (canRefract && typeof ResizeObserver === "function") {
    let raf = 0; const queued = new Set();
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) queued.add(entry.target);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; queued.forEach((t) => applyRefraction(t, { isLens: Boolean(activeFilters.get(t)) })); queued.clear(); });
    });
  }
  for (const glass of root.querySelectorAll(GLASS_SELECTOR)) if (canRefract) { applyRefraction(glass, { isLens: false }); resizeObserver?.observe(glass); }
  for (const dock of root.querySelectorAll(".ios27-tab-bar-dock")) initTabBarDock(dock);
  for (const bar of root.querySelectorAll(".ios27-tab-bar")) initTabBar(bar);
  for (const sw of root.querySelectorAll(".ios27-switch")) initSwitch(sw);
  for (const sl of root.querySelectorAll(".ios27-slider")) initSlider(sl);
  for (const seg of root.querySelectorAll(".ios27-segmented")) initSegmented(seg);
  for (const nav of root.querySelectorAll(".ios27-nav-bar")) initNavBar(nav);
  for (const sh of root.querySelectorAll(".ios27-sheet-backdrop")) initSheet(sh);
  for (const sb of root.querySelectorAll(".ios27-search-bar")) initSearchBar(sb);
  for (const wp of root.querySelectorAll(".ios27-wheel-picker")) initWheelPicker(wp);
  for (const ctrl of root.querySelectorAll("[data-ios27-transparency-control]")) {
    if (!initializedNodes.has(ctrl)) { initializedNodes.add(ctrl); ctrl.addEventListener("input", () => setTransparency(ctrl.value)); }
  }
  if (!initializedNodes.has(document)) {
    initializedNodes.add(document);
    document.addEventListener("click", (e) => {
      const openTrig = e.target.closest("[data-ios27-open]");
      if (openTrig) {
        const target = document.querySelector(openTrig.dataset.ios27Open);
        if (target?.classList.contains("ios27-sheet-backdrop")) openSheet(target);
        else if (target?.classList.contains("ios27-action-sheet-backdrop")) openActionSheet(target);
        else if (target?.classList.contains("ios27-popover")) openPopover(target, openTrig);
        else if (target?.classList.contains("ios27-context-menu")) openContextMenu(target, openTrig);
        else openAlert(target);
        return;
      }
      const closeTrig = e.target.closest("[data-ios27-close]");
      if (closeTrig) {
        closeSheet(closeTrig.closest(".ios27-sheet-backdrop"));
        closeActionSheet(closeTrig.closest(".ios27-action-sheet-backdrop"));
        closeAlert(closeTrig.closest(".ios27-alert-backdrop"));
        closePopover(closeTrig.closest(".ios27-popover"));
        closeContextMenu(closeTrig.closest(".ios27-context-menu"));
        return;
      }
      const themeBtn = e.target.closest("[data-ios27-theme]");
      if (themeBtn) {
        const mode = themeBtn.dataset.ios27Theme;
        if (mode === "toggle") {
          const attr = document.documentElement.getAttribute("data-theme");
          setTheme((attr ? attr === "dark" : matchMedia("(prefers-color-scheme: dark)").matches) ? "light" : "dark");
        } else setTheme(mode);
        return;
      }
      if (e.target.classList?.contains("ios27-sheet-backdrop")) closeSheet(e.target);
      if (e.target.classList?.contains("ios27-action-sheet-backdrop")) closeActionSheet(e.target);
      if (e.target.classList?.contains("ios27-alert-backdrop")) closeAlert(e.target);
      for (const menu of document.querySelectorAll(".ios27-context-menu.is-open")) if (!menu.contains(e.target)) closeContextMenu(menu);
      for (const pop of document.querySelectorAll(".ios27-popover.is-open")) if (!pop.contains(e.target)) closePopover(pop);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      document.querySelectorAll(".ios27-context-menu.is-open").forEach(closeContextMenu);
      document.querySelectorAll(".ios27-popover.is-open").forEach(closePopover);
      document.querySelectorAll(".ios27-action-sheet-backdrop.is-open").forEach(closeActionSheet);
      document.querySelectorAll(".ios27-alert-backdrop.is-open").forEach(closeAlert);
      document.querySelectorAll(".ios27-sheet-backdrop.is-open").forEach(closeSheet);
    });
  }
  return { destroy: () => resizeObserver?.disconnect(), refresh: () => initIOS27(root) };
}

const api = { initIOS27, applyRefraction, supportsSvgBackdropFilter, setTransparency, setTheme, openAlert, closeAlert, openActionSheet, closeActionSheet, openSheet, closeSheet, openPopover, closePopover, openContextMenu, closeContextMenu };
if (typeof window !== "undefined") {
  window.iOS27 = api;
  if (!document.documentElement.hasAttribute("data-ios27-no-auto")) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => initIOS27(document), { once: true });
    else initIOS27(document);
  }
}
export default api;
