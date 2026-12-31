import { notify } from "./ui-dialog.js";

let calculatorStylePromise, calculatorModulePromise, calculatorPromise;
let calculatorModuleAttempts = 0;

function loadCalculatorStyle() {
  if (!calculatorStylePromise) {
    calculatorStylePromise = new Promise((resolve, reject) => {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = new URL("calc.css", import.meta.url).href;
      link.addEventListener("load", resolve, { once: true });
      link.addEventListener("error", () => { link.remove(); reject(new Error("Calculator stylesheet failed to load.")); }, { once: true });
      document.head.appendChild(link);
    }).catch(error => { calculatorStylePromise = undefined; throw error; });
  }
  return calculatorStylePromise;
}

function loadCalculatorModule() {
  if (!calculatorModulePromise) {
    // The literal first import keeps the complete calculator graph visible to
    // tools/offline-manifest.js. A query distinguishes retries in the module map.
    const url = new URL("./calc.js", import.meta.url);
    if (calculatorModuleAttempts) url.searchParams.set("gtnh-atlas-retry", String(calculatorModuleAttempts));
    calculatorModuleAttempts++;
    calculatorModulePromise = (calculatorModuleAttempts === 1 ? import("./calc.js") : import(url.href))
      .catch(error => { calculatorModulePromise = undefined; throw error; });
  }
  return calculatorModulePromise;
}

export function ensureCalculator() {
  if (!calculatorPromise) {
    calculatorPromise = (async () => {
      await Promise.all([loadCalculatorStyle(), loadCalculatorModule()]);
      if (!window.GTNH_CALC) throw new Error("Calculator API is unavailable.");
      return window.GTNH_CALC;
    })().catch(error => { calculatorPromise = undefined; throw error; });
  }
  return calculatorPromise;
}

async function withCalculator(action) {
  let calculator;
  try { calculator = await ensureCalculator(); }
  catch { notify("Calculator could not load. Check your connection and try again."); return false; }
  return action(calculator);
}

export function openCalculator() { return withCalculator(calculator => calculator.open()); }
export function planItem(id) { return withCalculator(calculator => calculator.planItem(id)); }
export function planRecipe(id, recipeId) { return withCalculator(calculator => calculator.planRecipe(id, recipeId)); }
export function buildCalculator() { return withCalculator(calculator => calculator.build()); }

// Shared links previously installed their notice during eager planner startup.
// Load the API for them without opening the overlay; the notice decides what
// the user loads. Ordinary startup still makes no calculator requests.
function preloadSharedPlan() { if (location.hash.startsWith("#plan=")) void withCalculator(() => undefined); }
window.addEventListener("hashchange", preloadSharedPlan);
preloadSharedPlan();
