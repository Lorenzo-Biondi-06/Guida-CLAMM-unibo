(function () {
  const STORAGE_KEY_PROGRESS = "clamm_guide_progress_v1";
  const STORAGE_KEY_THEME = "clamm_guide_theme_v1";

  const courses = window.CLAMM_COURSES || [];
  const meta = window.CLAMM_META || {};

  const state = {
    query: "",
    year: "all",
    period: "all",
    status: "all",
    activeCourseId: null,
    activeTab: "overview",
    progress: loadProgress()
  };

  function loadProgress() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY_PROGRESS) || "{}");
    } catch {
      return {};
    }
  }

  function saveProgress() {
    localStorage.setItem(STORAGE_KEY_PROGRESS, JSON.stringify(state.progress));
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Theme sync with icon
  function syncThemeIcon() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    const useEl = document.querySelector("#themeIconSvg use");
    if (useEl) useEl.setAttribute("href", isDark ? "#sf-sun-max-fill" : "#sf-moon-fill");
  }

  const savedTheme = localStorage.getItem(STORAGE_KEY_THEME);
  if (savedTheme === "dark" || savedTheme === "light") {
    document.documentElement.setAttribute("data-theme", savedTheme);
  }
  syncThemeIcon();

  const themeToggleBtn = document.getElementById("themeToggleBtn");
  themeToggleBtn.addEventListener("click", () => {
    setTimeout(() => {
      const current = document.documentElement.getAttribute("data-theme") || "light";
      localStorage.setItem(STORAGE_KEY_THEME, current);
      syncThemeIcon();
    }, 0);
  });

  // Stats
  function renderStats() {
    const total = courses.length;
    const ready = courses.filter((c) => c.status === "disponibile").length;
    const pending = total - ready;
    const done = courses.filter((c) => state.progress[c.id] === "dato").length;

    document.getElementById("statTotal").textContent = total;
    document.getElementById("statReady").textContent = ready;
    document.getElementById("statPending").textContent = pending;
    document.getElementById("statDone").textContent = done;
  }

  function getPeriodShort(period) {
    if (period === "P") return "1° ciclo";
    if (period === "S") return "2° ciclo";
    if (period === "E") return "Annuale";
    if (period === "M") return "Misto";
    return `Sub ${period}`;
  }

  function getPeriodLabel(period) {
    return (meta.periodLegend && meta.periodLegend[period]) || period;
  }

  function getUserStatusBadge(courseId) {
    const st = state.progress[courseId];
    if (st === "dato") return `<span class="unibo-badge unibo-badge--ready">Dato ✓</span>`;
    if (st === "in_corso") return `<span class="unibo-badge unibo-badge--blue">In preparazione</span>`;
    return "";
  }

  function matchesFilters(course) {
    if (state.year !== "all" && String(course.year) !== state.year) return false;
    if (state.period !== "all" && course.periodGroup !== state.period) return false;
    if (state.status !== "all" && course.status !== state.status) return false;

    if (state.query.trim()) {
      const q = state.query.toLowerCase();
      const haystack = [
        course.name,
        course.code,
        course.professor,
        course.ssd,
        course.type,
        course.parentCI || ""
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  }

  function renderCatalog() {
    const container = document.getElementById("catalogSection");
    const filtered = courses.filter(matchesFilters);

    if (!filtered.length) {
      container.innerHTML = `
        <div class="unibo-empty-state">
          <h3>Nessun esame trovato</h3>
          <p>Prova a rimuovere qualche filtro o a cercare un'altra parola chiave.</p>
        </div>`;
      return;
    }

    const years = [1, 2, 3].filter((y) => filtered.some((c) => c.year === y));
    container.innerHTML = years
      .map((y) => {
        const list = filtered.filter((c) => c.year === y);
        const cardsHtml = list
          .map((c) => {
            const statusBadge =
              c.status === "disponibile"
                ? `<span class="unibo-badge unibo-badge--ready">Disponibile</span>`
                : `<span class="unibo-badge unibo-badge--pending">In aggiornamento</span>`;

            return `
              <button type="button" class="unibo-course-card" data-course-id="${c.id}">
                <div class="card-top">
                  ${statusBadge}
                  ${getUserStatusBadge(c.id)}
                </div>
                <h3 class="course-title">${escapeHtml(c.name)}</h3>
                <p class="course-prof">${escapeHtml(c.professor || "Docente da definire")}</p>
                <div class="card-meta">
                  <span class="meta-pill">${c.cfu} CFU</span>
                  <span class="meta-pill">Cod. ${escapeHtml(c.code)}</span>
                  <span class="meta-pill">${escapeHtml(getPeriodShort(c.period))}</span>
                  ${c.type !== "Obbligatorio" ? `<span class="meta-pill">${escapeHtml(c.type)}</span>` : ""}
                </div>
              </button>`;
          })
          .join("");

        return `
          <div class="unibo-year-section">
            <div class="unibo-year-header">
              <h2>${y}° Anno</h2>
              <span class="unibo-year-count">${list.length} attività</span>
            </div>
            <div class="unibo-course-grid">${cardsHtml}</div>
          </div>`;
      })
      .join("");

    container.querySelectorAll(".unibo-course-card").forEach((card) => {
      card.addEventListener("click", () => openCourseSheet(card.dataset.courseId));
    });
  }

  // Sync chip + floating dock year selection
  function setYearFilter(val) {
    state.year = val;
    document.querySelectorAll('.unibo-chip[data-filter="year"]').forEach((c) => {
      c.classList.toggle("is-active", c.dataset.value === val);
    });
    document.querySelectorAll("[data-dock-year]").forEach((btn) => {
      const active = btn.dataset.dockYear === val;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    renderCatalog();
  }

  // Search
  const searchInput = document.getElementById("searchInput");
  const clearSearchBtn = document.getElementById("clearSearchBtn");
  searchInput.addEventListener("input", (e) => {
    state.query = e.target.value;
    clearSearchBtn.hidden = !state.query;
    renderCatalog();
  });
  clearSearchBtn.addEventListener("click", () => {
    state.query = "";
    searchInput.value = "";
    clearSearchBtn.hidden = true;
    searchInput.focus();
    renderCatalog();
  });

  // Chips
  document.querySelectorAll(".unibo-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const group = chip.dataset.filter;
      const val = chip.dataset.value;
      if (group === "year") {
        setYearFilter(val);
        return;
      }
      state[group] = val;
      document
        .querySelectorAll(`.unibo-chip[data-filter="${group}"]`)
        .forEach((c) => c.classList.toggle("is-active", c === chip));
      renderCatalog();
    });
  });

  // Floating Dock
  document.querySelectorAll("[data-dock-year]").forEach((btn) => {
    btn.addEventListener("click", () => {
      setYearFilter(btn.dataset.dockYear);
      document.getElementById("catalogSection").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  document.getElementById("dockSearchBtn").addEventListener("click", () => {
    searchInput.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => searchInput.focus(), 220);
  });

  // Sheet helpers (use iOS 27 API when loaded, with clean fallback)
  const appShell = document.getElementById("appShell");
  const courseSheet = document.getElementById("courseSheet");
  const infoSheet = document.getElementById("infoSheet");

  function showSheet(el) {
    el.hidden = false;
    appShell.classList.add("is-sheet-open");
    if (window.iOS27 && typeof window.iOS27.openSheet === "function") {
      try {
        window.iOS27.openSheet(el, { detent: 1 });
      } catch {
        el.classList.add("is-open");
      }
    } else {
      el.classList.add("is-open");
    }
  }

  function hideSheet(el) {
    if (window.iOS27 && typeof window.iOS27.closeSheet === "function") {
      try {
        window.iOS27.closeSheet(el);
      } catch {
        el.classList.remove("is-open");
      }
    } else {
      el.classList.remove("is-open");
    }
    el.hidden = true;
    if (courseSheet.hidden && infoSheet.hidden) {
      appShell.classList.remove("is-sheet-open");
    }
  }

  function openCourseSheet(courseId) {
    const c = courses.find((item) => item.id === courseId);
    if (!c) return;
    state.activeCourseId = courseId;
    state.activeTab = "overview";

    document.getElementById("sheetTitle").textContent = c.name;
    document.getElementById("sheetSubtitle").textContent =
      c.parentCI ? c.parentCI : `${c.year}° anno · ${c.type}`;

    document.getElementById("sheetBadges").innerHTML = `
      <span class="unibo-badge ${c.status === "disponibile" ? "unibo-badge--ready" : "unibo-badge--pending"}">
        ${c.status === "disponibile" ? "Scheda completa" : "In aggiornamento"}
      </span>
      <span class="unibo-badge unibo-badge--neutral">${c.cfu} CFU</span>
      <span class="unibo-badge unibo-badge--neutral">Cod. ${escapeHtml(c.code)}</span>
    `;

    updateTrackerButtons();
    updateTabButtons();
    renderSheetTab(c);
    showSheet(courseSheet);
  }

  function updateTrackerButtons() {
    const current = state.progress[state.activeCourseId] || "da_dare";
    document.querySelectorAll(".unibo-tracker-btn").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.userStatus === current);
    });
  }

  document.querySelectorAll(".unibo-tracker-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (!state.activeCourseId) return;
      state.progress[state.activeCourseId] = btn.dataset.userStatus;
      saveProgress();
      updateTrackerButtons();
      renderStats();
      renderCatalog();
    });
  });

  function updateTabButtons() {
    document.querySelectorAll(".unibo-stab").forEach((t) => {
      t.classList.toggle("is-active", t.dataset.tab === state.activeTab);
    });
  }

  document.querySelectorAll(".unibo-stab").forEach((tab) => {
    tab.addEventListener("click", () => {
      state.activeTab = tab.dataset.tab;
      updateTabButtons();
      const c = courses.find((item) => item.id === state.activeCourseId);
      if (c) renderSheetTab(c);
    });
  });

  function renderPlaceholder(title, description) {
    return `
      <div class="placeholder-box">
        <h3>⏳ ${title} — In aggiornamento</h3>
        <p>${description}</p>
      </div>`;
  }

  function renderSheetTab(c) {
    const el = document.getElementById("sheetBody");

    if (state.activeTab === "overview") {
      el.innerHTML = `
        <div class="info-grid">
          <div class="info-box">
            <div class="label">Docente (A.A. 2026/27)</div>
            <div class="value">${escapeHtml(c.professor || "Da definire")}</div>
          </div>
          <div class="info-box">
            <div class="label">Periodo</div>
            <div class="value">${escapeHtml(getPeriodLabel(c.period))}</div>
          </div>
          <div class="info-box">
            <div class="label">Crediti / SSD</div>
            <div class="value">${c.cfu} CFU · ${escapeHtml(c.ssd || "—")}</div>
          </div>
          <div class="info-box">
            <div class="label">Tipologia</div>
            <div class="value">${escapeHtml(c.type)}</div>
          </div>
        </div>
        ${c.prerequisite ? `<p><strong>Nota / Propedeuticità:</strong> ${escapeHtml(c.prerequisite)}</p>` : ""}
        ${
          c.url
            ? `<p style="margin-top:16px;"><a class="unibo-cta-btn" href="${c.url}" target="_blank" rel="noopener noreferrer">Apri pagina ufficiale UniBo ↗</a></p>`
            : `<p style="color:var(--text-secondary);">Nessuna pagina insegnamento collegata al piano ufficiale.</p>`
        }
        ${
          c.status === "in_aggiornamento"
            ? `<div style="margin-top:20px;">${renderPlaceholder(
                "Scheda strategica",
                "Contiene al momento solo le informazioni ufficiali UniBo. Verrà completata non appena l'esame sarà sostenuto dall'autore o da colleghi fidati."
              )}</div>`
            : `<p style="margin-top:12px;color:var(--text-secondary);">Ultimo aggiornamento: <strong>${escapeHtml(c.lastUpdated)}</strong></p>`
        }
      `;
      return;
    }

    if (state.activeTab === "strategyA") {
      el.innerHTML =
        c.strategyA ||
        renderPlaceholder(
          "Piano A (per tempo)",
          "Strategia ideale quando hai 3–4 settimane: come seguire le lezioni, cosa conta davvero e come puntare al voto alto."
        );
      return;
    }

    if (state.activeTab === "strategyB") {
      el.innerHTML =
        c.strategyB ||
        renderPlaceholder(
          "Piano B (all'ultimo)",
          "Piano d'emergenza per preparare l'esame in pochi giorni: tagli chirurgici, argomenti ad alta resa e priorità minime per portarlo a casa."
        );
      return;
    }

    if (state.activeTab === "formatControl") {
      el.innerHTML =
        c.formatControl ||
        renderPlaceholder(
          "Svolgimento & Controllo",
          "Informazioni pratiche sul formato d'esame (scritto, crocette, aperte, orale, durata), materiali ammessi (formulario, calcolatrice, ecc.), gestione aula/sorveglianza e rigore del docente."
        );
      return;
    }

    if (state.activeTab === "booksResources") {
      el.innerHTML =
        c.booksResources ||
        renderPlaceholder(
          "Libri & Risorse",
          "Quali testi ufficiali servono davvero, quali capitoli studiare, quali puoi saltare e le risorse di biblioteca UniBo. Nessun PDF piratato di libri."
        );
      return;
    }

    if (state.activeTab === "questionsTraps") {
      el.innerHTML =
        c.questionsTraps ||
        renderPlaceholder(
          "Domande & Tranelli",
          "Domande ricorrenti degli ultimi appelli, errori tipici che fanno perdere punti e consigli post-esame."
        );
    }
  }

  document.getElementById("closeCourseSheetBtn").addEventListener("click", () => hideSheet(courseSheet));
  courseSheet.addEventListener("click", (e) => {
    if (e.target === courseSheet) hideSheet(courseSheet);
  });

  document.getElementById("openInfoBtn").addEventListener("click", () => showSheet(infoSheet));
  document.getElementById("closeInfoSheetBtn").addEventListener("click", () => hideSheet(infoSheet));
  infoSheet.addEventListener("click", (e) => {
    if (e.target === infoSheet) hideSheet(infoSheet);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!courseSheet.hidden) hideSheet(courseSheet);
      if (!infoSheet.hidden) hideSheet(infoSheet);
    }
  });

  // Initial render
  renderStats();
  renderCatalog();
})();
