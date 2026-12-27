// The page of one problem: the trace menu, the answers and the copy buttons.
const answers = [...document.querySelectorAll("details.answer")];
const openAll = document.querySelector("[data-open-all]");
const model = document.querySelector("#model");

// --- Menu: each bar fills while its part is read

const parts = [...document.querySelectorAll(".trace [data-part]")].map((item) => ({
  link: item.querySelector("a"),
  bar: item.querySelector(".trace-bar span"),
  section: document.getElementById(item.dataset.part),
  read: 0,
}));

let queued = false;
function follow() {
  queued = false;
  const line = innerHeight * 0.6;
  let current = parts[0];
  for (const part of parts) {
    const { top, height } = part.section.getBoundingClientRect();
    if (top < line) current = part;
    // An answer that is still closed has not been read.
    const closed = part.section.querySelector("details.answer:not([open])");
    const seen = Math.min(closed ? 0.12 : 1, Math.max(0, (line - top) / height));
    if (seen > part.read) {
      part.read = seen;
      part.bar.style.setProperty("--read", seen.toFixed(3));
    }
  }
  for (const part of parts) {
    if (part === current) part.link.setAttribute("aria-current", "true");
    else part.link.removeAttribute("aria-current");
  }
}
function queue() {
  if (!queued) requestAnimationFrame(follow);
  queued = true;
}
if (parts.length) {
  addEventListener("scroll", queue, { passive: true });
  addEventListener("resize", queue);
  follow();
}

// --- Answers

let hinted = false;
for (const answer of answers) {
  answer.addEventListener("toggle", () => {
    queue();
    if (openAll) openAll.textContent = answers.every((a) => a.open) ? "Close all answers" : "Open all answers";
    if (!answer.open || !model || hinted) return;
    dispatchEvent(new Event("labs:answer"));
    // A reader who has chosen a design keeps it.
    if (model.dataset.design !== "after") return;
    hinted = true;
    const hint = document.createElement("p");
    hint.className = "model-hint";
    hint.innerHTML = '<span>The live model now runs the fixed design.</span><a href="#model">Watch it</a>';
    answer.querySelector("summary").after(hint);
  });
}
openAll?.addEventListener("click", () => {
  const open = answers.some((answer) => !answer.open);
  for (const answer of answers) answer.open = open;
});

// --- Code

for (const block of document.querySelectorAll(".code")) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "copy";
  button.textContent = "Copy";
  button.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(block.querySelector("code").textContent);
      button.textContent = "Copied";
    } catch {
      button.textContent = "Not copied";
    }
    setTimeout(() => (button.textContent = "Copy"), 1600);
  });
  block.append(button);
}
