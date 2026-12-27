// Filters the list of problems. The filters live in the address, so a filtered
// list can be linked to and the back button works.
const form = document.querySelector(".filters");
const rows = [...document.querySelectorAll(".row")];
const months = [...document.querySelectorAll(".month")];
const count = document.querySelector(".count");
const nothing = document.querySelector(".nothing");
const search = form.elements.q;
const total = Number(count.dataset.total);

// Until the full text has arrived, the search looks at what the list shows.
let texts = Object.fromEntries(rows.map((row) => [row.dataset.date, row.textContent.toLowerCase()]));
let loading = null;
function loadTexts() {
  loading ??= fetch("search.json")
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(response.status))))
    .then((full) => {
      texts = full;
      apply();
    })
    .catch(() => (loading = null));
}

function apply() {
  const { q, topic, level, tag, live } = Object.fromEntries(new FormData(form));
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  let shown = 0;
  for (const row of rows) {
    const { date, topic: rowTopic, level: rowLevel, tags } = row.dataset;
    const fits =
      (!topic || topic === rowTopic) &&
      (!level || level === rowLevel) &&
      (!tag || tags.split(" ").includes(tag)) &&
      (!live || "model" in row.dataset) &&
      words.every((word) => texts[date]?.includes(word));
    row.hidden = !fits;
    if (fits) shown += 1;
  }
  for (const month of months) month.hidden = !month.querySelector(".row:not([hidden])");
  nothing.hidden = shown > 0;
  count.textContent = shown === total ? `${total} problems` : `${shown} of ${total} problems`;

  const query = new URLSearchParams(Object.entries({ q: q.trim(), topic, level, tag, live }).filter(([, value]) => value));
  const address = `${location.pathname}${query.size ? `?${query}` : ""}${location.hash}`;
  history.replaceState(history.state, "", address);
}

function restore() {
  const query = new URLSearchParams(location.search);
  search.value = query.get("q") ?? "";
  for (const name of ["level", "tag"]) {
    form.elements[name].value = query.get(name) ?? "";
    // An unknown value in the address would leave the field empty.
    if (form.elements[name].selectedIndex < 0) form.elements[name].value = "";
  }
  form.elements.live.checked = query.get("live") === "1";
  const topics = [...form.elements.topic];
  (topics.find((input) => input.value === (query.get("topic") ?? "")) ?? topics[0]).checked = true;
  if (search.value) loadTexts();
  apply();
}

form.hidden = false;
form.addEventListener("input", apply);
form.addEventListener("submit", (event) => event.preventDefault());
search.addEventListener("focus", loadTexts);
document.querySelector("[data-clear]").addEventListener("click", () => {
  form.reset();
  apply();
  search.focus();
});
addEventListener("keydown", (event) => {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
  if (/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
  event.preventDefault();
  search.focus();
});
addEventListener("pageshow", restore);

// The title of the chosen problem moves into its place on the next page.
document.querySelector(".problems").addEventListener("click", (event) => {
  const title = event.target.closest(".row > a")?.querySelector(".row-title");
  if (title) title.style.viewTransitionName = "title";
});
