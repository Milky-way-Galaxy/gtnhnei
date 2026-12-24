// One delegated controller for item-grid and recipe slots. Per-element gesture
// state lives in a WeakMap instead of twelve listeners per rendered slot.
export function installGoodsControls(root, { showTip, copyExactName, openProduction, openUsage }) {
  const controls = new WeakMap();
  const find = event => {
    const element = event.target?.closest?.(".slot, .neiSlot"), state = element && controls.get(element);
    return state ? { element, state } : null;
  };
  function clearHold(state) {
    if (state.holdTimer) clearTimeout(state.holdTimer);
    state.holdTimer = null;
  }
  function startHold(element, state, x, y) {
    state.held = false; state.moved = false; state.startX = x; state.startY = y;
    clearHold(state);
    state.holdTimer = setTimeout(() => { state.held = true; copyExactName(state.obj, state.startX, state.startY, element); }, 560);
  }
  function moveCheck(state, x, y) {
    if (Math.abs(x - state.startX) > 10 || Math.abs(y - state.startY) > 10) { state.moved = true; clearHold(state); }
  }

  root.addEventListener("mouseover", event => {
    const found = find(event); if (!found || (event.relatedTarget && found.element.contains(event.relatedTarget))) return;
    showTip(found.state.obj, "Left click/tap: recipe • Right click/double tap: usage • Hold: copy", event.clientX, event.clientY, found.element);
  });
  root.addEventListener("mouseout", event => {
    const found = find(event); if (!found || (event.relatedTarget && found.element.contains(event.relatedTarget))) return;
    clearHold(found.state);
  });
  root.addEventListener("contextmenu", event => {
    const found = find(event); if (!found) return;
    event.preventDefault(); event.stopPropagation();
    // Android's long-press contextmenu must not cancel hold-copy or open Usage.
    if (event.pointerType && event.pointerType !== "mouse") return;
    clearHold(found.state); openUsage(found.state.obj);
  });
  root.addEventListener("mousedown", event => {
    if (event.button !== 0) return;
    const found = find(event); if (found) startHold(found.element, found.state, event.clientX, event.clientY);
  });
  root.addEventListener("mousemove", event => { const found = find(event); if (found) moveCheck(found.state, event.clientX, event.clientY); });
  root.addEventListener("mouseup", event => { const found = find(event); if (found) clearHold(found.state); });
  root.addEventListener("click", event => {
    const found = find(event); if (!found) return;
    const { state } = found;
    event.preventDefault(); event.stopPropagation();
    if (Date.now() - state.lastTouchTime < 700) return;
    if (state.held) { state.held = false; return; }
    openProduction(state.obj);
  });
  root.addEventListener("touchstart", event => {
    const found = find(event); if (!found) return;
    const touch = event.touches[0], { state, element } = found;
    state.lastTouchTime = Date.now();
    showTip(state.obj, "Tap: recipe • Double tap: usage • Hold: copy", touch.clientX, touch.clientY, element);
    startHold(element, state, touch.clientX, touch.clientY);
  }, { passive: true });
  root.addEventListener("touchmove", event => {
    const found = find(event); if (!found) return;
    const touch = event.touches[0]; moveCheck(found.state, touch.clientX, touch.clientY);
  }, { passive: true });
  root.addEventListener("pointercancel", event => { const found = find(event); if (found) clearHold(found.state); });
  root.addEventListener("touchend", event => {
    const found = find(event); if (!found) return;
    const { state } = found;
    clearHold(state);
    if (state.held) { state.held = false; state.tapCount = 0; return; }
    if (state.moved) { state.tapCount = 0; return; }
    state.tapCount++;
    if (state.tapTimer) clearTimeout(state.tapTimer);
    state.tapTimer = setTimeout(() => {
      const count = state.tapCount;
      state.tapCount = 0; state.tapTimer = null;
      if (count >= 2) openUsage(state.obj); else openProduction(state.obj);
    }, 180);
  }, { passive: true });

  return function attachControls(element, obj) {
    controls.set(element, { obj, tapCount: 0, tapTimer: null, holdTimer: null, held: false, moved: false, startX: 0, startY: 0, lastTouchTime: 0 });
  };
}
