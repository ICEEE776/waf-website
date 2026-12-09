/* ========================================
   WAF — Search & filter for listing pages
   One small script for the services page and the branches page.

   Markup it expects inside [data-filter-root]:
     [data-filter-search]           text input
     [data-filter-chip][data-value]  buttons (value "" = all)
     [data-filter-select]            <select> (value "" = all)
     [data-filter-item]              each card, with data-search and data-tags
     [data-filter-group]             optional wrapper hidden when all its items are hidden
     [data-filter-empty]             "no results" box
     [data-filter-reset]             button that clears everything
     [data-filter-count]             optional live count
   ======================================== */

/* Arabic-friendly matching: ignore diacritics and common letter variants. */
const normalize = (text) =>
  (text || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/[̀-ͯ]/g, "")
    .trim();

document.querySelectorAll("[data-filter-root]").forEach((root) => {
  const search = root.querySelector("[data-filter-search]");
  const chips = [...root.querySelectorAll("[data-filter-chip]")];
  const select = root.querySelector("[data-filter-select]");
  const items = [...root.querySelectorAll("[data-filter-item]")];
  const groups = [...root.querySelectorAll("[data-filter-group]")];
  const empty = root.querySelector("[data-filter-empty]");
  const count = root.querySelector("[data-filter-count]");
  const resets = root.querySelectorAll("[data-filter-reset]");

  const index = items.map((item) => ({
    item,
    text: normalize(item.dataset.search),
    tags: (item.dataset.tags || "").split(" "),
  }));

  let activeChip = "";

  /* Chrome shows a select's focus ring after a mouse click too:
     mark pointer focus so the ring only shows for the keyboard. */
  if (select) {
    select.addEventListener("pointerdown", () => (select.dataset.pointer = ""));
    select.addEventListener("keydown", () => delete select.dataset.pointer);
    select.addEventListener("blur", () => delete select.dataset.pointer);
  }

  function apply() {
    const query = normalize(search?.value);
    const tag = select ? select.value : activeChip;
    let shown = 0;

    for (const { item, text, tags } of index) {
      const match = (!query || text.includes(query)) && (!tag || tags.includes(tag));
      item.hidden = !match;
      if (match) shown++;
    }

    for (const group of groups) {
      group.hidden = !group.querySelector("[data-filter-item]:not([hidden])");
    }

    if (empty) empty.hidden = shown > 0;
    if (count) count.textContent = String(shown);
  }

  function setChip(value) {
    activeChip = value;
    for (const chip of chips) {
      chip.setAttribute("aria-pressed", String(chip.dataset.value === value));
    }
  }

  function reset() {
    if (search) search.value = "";
    if (select) select.value = "";
    setChip("");
    apply();
  }

  search?.addEventListener("input", apply);
  select?.addEventListener("change", apply);
  chips.forEach((chip) =>
    chip.addEventListener("click", () => {
      setChip(chip.dataset.value);
      apply();
    }),
  );
  resets.forEach((button) => button.addEventListener("click", reset));

  /* A link like /services/#tire-replacement must always show its target,
     even if a filter is hiding it: clear the filters, then scroll to it. */
  function revealHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    if (!id) return;
    const target = document.getElementById(id);
    if (!target || !root.contains(target)) return;
    if (target.hidden || target.closest("[hidden]")) reset();
    target.scrollIntoView({ block: "start" });
    target.classList.add("is-highlighted");
    setTimeout(() => target.classList.remove("is-highlighted"), 2000);
  }

  window.addEventListener("hashchange", revealHash);

  apply();
  revealHash();
});
