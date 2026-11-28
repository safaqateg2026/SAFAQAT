/* eslint-disable @next/next/no-location-assign-relative-destination -- Cross-export navigation must load a new document. */
// The production landing retains its existing button, layout, and registration handlers.
document.addEventListener("click", event => {
  const target = event.target;
  if (window.location.pathname !== "/" || !(target instanceof Element)) return;
  const button = target.closest("button.safaqat-guest");
  if (!(button instanceof HTMLButtonElement) || button.disabled) return;

  event.preventDefault();
  event.stopImmediatePropagation();
  window.location.assign("/marketplace/");
}, true);
