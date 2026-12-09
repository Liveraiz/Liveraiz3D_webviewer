let tooltipSequence = 0;

// Keep the tooltip outside the scrolling panel so narrow panels cannot clip it.
export function setupVolumeNameTooltips(container) {
  const controller = new AbortController();
  const { signal } = controller;
  let activeTrigger = null;
  let tooltip = null;
  let pinned = false;

  const hide = () => {
    activeTrigger?.setAttribute("aria-expanded", "false");
    activeTrigger?.removeAttribute("aria-describedby");
    tooltip?.remove();
    activeTrigger = null;
    tooltip = null;
    pinned = false;
  };

  const show = (trigger) => {
    if (activeTrigger === trigger) return;
    hide();
    activeTrigger = trigger;
    tooltip = document.createElement("div");
    tooltip.id = `volume-name-tooltip-${++tooltipSequence}`;
    tooltip.setAttribute("role", "tooltip");
    tooltip.textContent = trigger.dataset.fullName;
    Object.assign(tooltip.style, {
      position: "fixed",
      zIndex: "10000",
      maxWidth: "min(280px, calc(100vw - 16px))",
      boxSizing: "border-box",
      padding: "8px 12px",
      borderRadius: "6px",
      background: "#263747",
      color: "#fff",
      font: "14px/1.4 Arial, sans-serif",
      overflowWrap: "anywhere",
      boxShadow: "0 3px 12px rgba(0, 0, 0, 0.25)",
    });
    document.body.appendChild(tooltip);
    trigger.setAttribute("aria-expanded", "true");
    trigger.setAttribute("aria-describedby", tooltip.id);

    const rect = trigger.getBoundingClientRect();
    const bounds = tooltip.getBoundingClientRect();
    const left = Math.max(8, Math.min(
      rect.left + (rect.width - bounds.width) / 2,
      document.documentElement.clientWidth - bounds.width - 8
    ));
    const top = rect.bottom + bounds.height + 8 <= window.innerHeight
      ? rect.bottom
      : Math.max(8, rect.top - bounds.height);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
    tooltip.addEventListener("pointerleave", (event) => {
      if (!pinned && event.relatedTarget !== activeTrigger &&
          !activeTrigger?.contains(event.relatedTarget)) hide();
    });
  };

  container.querySelectorAll(".volume-name-trigger").forEach((trigger) => {
    trigger.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "mouse" && !pinned) show(trigger);
    }, { signal });
    trigger.addEventListener("pointerleave", (event) => {
      if (activeTrigger === trigger && !pinned &&
          !tooltip?.contains(event.relatedTarget) &&
          !trigger.matches(":focus-visible")) hide();
    }, { signal });
    trigger.addEventListener("focus", () => {
      if (trigger.matches(":focus-visible")) show(trigger);
    }, { signal });
    trigger.addEventListener("blur", () => {
      if (activeTrigger === trigger) hide();
    }, { signal });
    trigger.addEventListener("click", () => {
      if (activeTrigger === trigger && pinned) {
        hide();
      } else {
        show(trigger);
        pinned = true;
      }
    }, { signal });
  });

  document.addEventListener("pointerdown", (event) => {
    if (activeTrigger && !activeTrigger.contains(event.target) &&
        !tooltip?.contains(event.target)) hide();
  }, { signal, capture: true });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hide();
  }, { signal });
  document.addEventListener("scroll", hide, { signal, capture: true });
  window.addEventListener("resize", hide, { signal });
  container.addEventListener("dismiss-volume-tooltip", hide, { signal });

  return () => {
    hide();
    controller.abort();
  };
}
