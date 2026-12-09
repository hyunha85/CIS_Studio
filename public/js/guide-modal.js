(() => {
  const modal = document.getElementById("guide-modal");
  const trigger = document.getElementById("how-to-trigger");
  const closeButton = document.getElementById("guide-close");
  if (!modal || !trigger || !closeButton) return;

  let returnFocus = null;

  function open() {
    returnFocus = document.activeElement;
    modal.hidden = false;
    document.body.classList.add("guide-open");
    closeButton.focus();
  }

  function close() {
    modal.hidden = true;
    document.body.classList.remove("guide-open");
    if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus();
  }

  trigger.addEventListener("click", open);
  closeButton.addEventListener("click", close);
  modal.addEventListener("click", event => {
    if (event.target === modal) close();
  });
  document.addEventListener("keydown", event => {
    if (modal.hidden) return;
    if (event.key === "Escape") close();
  });
})();
