/* Shared option sheet for selects whose native popup does not fit the app.
   Keep the hidden select as the single source of truth for existing settings. */
(() => {
  const box = document.getElementById("choice-sheet");
  const list = box.querySelector("[role=listbox]");
  const title = box.querySelector("h2");
  const close = box.querySelector("[data-choice-close]");
  const buttons = new WeakMap();
  let active = null;
  let entries = [];
  let prefix = "";
  let typedAt = 0;
  const label = select => document.getElementById(select.dataset.choice)?.textContent.trim() || "";

  function optionName(select, option) {
    if (!option) return "—";
    if (select.dataset.choiceFont !== undefined && !option.value)
      return document.documentElement.lang === "en" ? "Golos Text (default)" : "Golos Text (по умолчанию)";
    return option.textContent.trim();
  }

  function sync(select) {
    const button = buttons.get(select);
    if (!button) return;
    button.firstElementChild.textContent = optionName(select, select.selectedOptions[0]);
    button.disabled = select.disabled || !select.options.length;
  }

  function focus(index) {
    if (!entries.length) return;
    const i = Math.max(0, Math.min(entries.length - 1, index));
    entries.forEach((entry, pos) => entry.node.tabIndex = pos === i ? 0 : -1);
    entries[i].node.focus({ preventScroll: true });
    entries[i].node.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  function show(select, button, last = false) {
    if (box.open || button.disabled) return;
    active = { select, button };
    prefix = "";
    title.textContent = label(select);
    close.setAttribute("aria-label", document.documentElement.lang === "en" ? "Close" : "Закрыть");
    entries = Array.from(select.options).filter(opt => !opt.disabled && !opt.hidden).map((opt) => {
      const node = document.createElement("button");
      node.type = "button";
      node.setAttribute("role", "option");
      node.setAttribute("aria-selected", String(opt.selected));
      node.tabIndex = -1;
      const name = document.createElement("span");
      name.textContent = optionName(select, opt);
      if (select.dataset.choiceFont !== undefined) name.style.fontFamily = JSON.stringify(opt.value || "Golos Text") + ", system-ui, sans-serif";
      const icon = document.createElement("span");
      icon.className = "choice-check";
      icon.setAttribute("aria-hidden", "true");
      icon.textContent = "✓";
      node.append(name, icon);
      node.addEventListener("click", () => {
        if (select.value !== opt.value) {
          select.value = opt.value;
          select.dispatchEvent(new Event("input", { bubbles: true }));
          select.dispatchEvent(new Event("change", { bubbles: true }));
          sync(select);
        }
        box.close();
      });
      return { node, opt };
    });
    const selected = entries.findIndex(entry => entry.opt.selected);
    list.replaceChildren(...entries.map(entry => entry.node));
    const i = selected < 0 ? (last ? entries.length - 1 : 0) : selected;
    if (entries[i]) entries[i].node.tabIndex = 0;
    button.setAttribute("aria-expanded", "true");
    box.showModal();
    focus(i);
  }

  box.addEventListener("close", () => {
    const previous = active;
    active = null;
    entries = [];
    list.replaceChildren();
    if (previous) {
      previous.button.setAttribute("aria-expanded", "false");
      if (previous.button.isConnected && !previous.button.disabled)
        previous.button.focus({ preventScroll: true });
    }
  });
  box.addEventListener("click", event => {
    if (event.target === close || event.target === box || close.contains(event.target)) box.close();
  });
  box.addEventListener("keydown", event => {
    // Layer-local keys. Escape closes only this sheet, not the player/settings
    // or the download dialog underneath. Arrow navigation never commits.
    event.stopPropagation();
    if (event.key === "Escape") { event.preventDefault(); box.close(); return; }
    const at = entries.findIndex(entry => entry.node === document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      focus(at < 0 ? (event.key === "ArrowUp" ? entries.length - 1 : 0)
                   : at + (event.key === "ArrowDown" ? 1 : -1));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      focus(event.key === "Home" ? 0 : entries.length - 1);
    } else if (event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      const now = performance.now();
      prefix = (now - typedAt < 700 ? prefix : "") + event.key.toLocaleLowerCase();
      typedAt = now;
      const index = entries.findIndex(({node}) => node.textContent.trim().toLocaleLowerCase().startsWith(prefix));
      if (index >= 0) focus(index);
    }
  });

  document.querySelectorAll("select[data-choice]").forEach(select => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "choice-trigger";
    button.dataset.choiceTrigger = select.id || select.name;
    const value = document.createElement("span");
    value.id = "choice-value-" + button.dataset.choiceTrigger;
    const chevron = document.createElement("span");
    chevron.className = "choice-chevron";
    chevron.setAttribute("aria-hidden", "true");
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-expanded", "false");
    button.setAttribute("aria-controls", box.id);
    button.setAttribute("aria-labelledby", select.dataset.choice + " " + value.id);
    button.append(value, chevron);
    select.after(button);
    select.hidden = true;
    buttons.set(select, button);
    select.addEventListener("change", () => sync(select));
    button.addEventListener("click", () => show(select, button));
    button.addEventListener("keydown", event => {
      if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
      event.stopPropagation();
      event.preventDefault();
      show(select, button, event.key === "ArrowUp");
    });
    sync(select);
  });
  new MutationObserver(() => {
    document.querySelectorAll("select[data-choice-font]").forEach(sync);
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  window.MWChoice = { sync };
})();
