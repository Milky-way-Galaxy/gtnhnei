/* === gtnh-flow calculator pinned export tabs v1 === */
(() => {
  if (window.__GTNH_FLOW_LAYOUT_FIX_V1__) return;
  window.__GTNH_FLOW_LAYOUT_FIX_V1__ = true;

  function norm(s) {
    return String(s || "").trim().toLowerCase();
  }

  function markExportTabs() {
    const overlay = document.getElementById("gtnhCalcOverlay");
    if (!overlay) return;

    const buttons = [...overlay.querySelectorAll("button, a")];

    for (const btn of buttons) {
      const txt = norm(btn.textContent);

      if (["summary", "json", "yaml", "gtnh-flow", "errors"].includes(txt)) {
        const row = btn.parentElement;
        if (!row) continue;

        const rowText = norm(row.textContent);

        if (
          rowText.includes("summary") &&
          rowText.includes("json") &&
          rowText.includes("yaml")
        ) {
          row.classList.add("gtnhExportTabsPinned");
        }
      }
    }
  }

  let scheduled = false;
  const scheduleMark = () => {
    if (scheduled) return;
    scheduled = true;
    (typeof requestAnimationFrame === "function" ? requestAnimationFrame : callback => setTimeout(callback, 0))(() => { scheduled = false; markExportTabs(); });
  };
  const mo = new MutationObserver(scheduleMark);
  const watchOverlay = () => {
    const overlay = document.getElementById("gtnhCalcOverlay");
    if (!overlay) return false;
    mo.observe(overlay, { childList: true, subtree: true });
    markExportTabs();
    return true;
  };
  if (!watchOverlay()) {
    const overlayWait = setInterval(() => { if (watchOverlay()) clearInterval(overlayWait); }, 500);
  }

  window.addEventListener("load", () => { if (!watchOverlay()) markExportTabs(); });
  window.addEventListener("resize", markExportTabs);
})();
