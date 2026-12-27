// Runs the live models on a page and connects them to their controls.

const HOLD = 2.5; // seconds a sentence stays, so that it can be read
const IDLE = 120; // seconds without any input before the model rests
const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const DARK = matchMedia("(prefers-color-scheme: dark)");

/** An SVG path through values between 0 and 1, from left to right. */
const path = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${(x * 100).toFixed(2)} ${(23 - y * 21).toFixed(2)}`).join("");

function sparkline({ series, max = 0, limit }) {
  const top = Math.max(max, limit ? limit * 1.3 : 0, ...series, 1e-6);
  // The newest value is on the right, also while the history is still short.
  const points = series.map((value, i) => [1 - (series.length - 1 - i) / 59, value / top]);
  const line = path(points);
  const area = `${line}L100 24L${(points[0][0] * 100).toFixed(2)} 24Z`;
  const mark = limit ? `<path class="limit" d="${path([[0, limit / top], [1, limit / top]])}"/>` : "";
  return `<path class="area" d="${area}"/>${mark}<path d="${line}"/>`;
}

/** Pages read against the size of the table, both on a scale of powers. */
function growth(curve, { rows, fixed }, seen) {
  const from = 6;
  const to = 9.3;
  const top = Math.log10(Math.max(curve(10 ** to, false), curve(10 ** to, true), 10));
  const place = (power, isFixed) => [(power - from) / (to - from), Math.max(0, Math.log10(curve(10 ** power, isFixed))) / top];
  const line = (isFixed) => path(Array.from({ length: 34 }, (_, i) => place(from + (i / 33) * (to - from), isFixed)));
  const [x, y] = place(Math.log10(rows), fixed);
  const other = seen ? `<path class="other" d="${line(!fixed)}"/>` : "";
  return `${other}<path d="${line(fixed)}"/><path style="stroke-width:9" d="${path([[x, y], [x + 0.0001, y]])}"/>`;
}

class Panel {
  constructor(root, model, Stage) {
    this.root = root;
    this.model = model;
    this.stage = new Stage(root.querySelector(".stage"), model);
    this.find = (selector) => root.querySelector(selector);
    this.message = this.find(".message");
    this.status = this.find("[role=status]");
    this.slider = this.find(".slider input");
    this.output = this.find(".slider output");
    this.button = this.find("[data-act]");
    this.pause = this.find("[data-pause]");
    this.tiles = [...root.querySelectorAll(".reading")].map((tile) => ({
      tile,
      label: tile.querySelector("dt span"),
      value: tile.querySelector("dd"),
      spark: tile.querySelector(".spark"),
    }));
    this.wanted = !CALM.matches;
    this.visible = false;
    this.saidAt = -HOLD;
    this.input = performance.now();
    this.clock = 0;
    this.bind();
    this.relayout();
    this.show();
    this.setWanted(this.wanted);
  }

  bind() {
    const { root, model } = this;
    root.addEventListener("change", (event) => {
      if (event.target.name === "design") this.setDesign(event.target.value, true);
    });
    this.slider.addEventListener("input", () => {
      const { control } = model;
      control.value = Number(this.slider.value);
      this.output.textContent = control.text(control.value);
      this.slider.setAttribute("aria-valuetext", control.text(control.value));
      this.leap(8);
    });
    this.button?.addEventListener("click", () => {
      if (model.outage) return;
      model.act();
      this.say(true);
      this.leap(model.action.seconds * 0.8);
    });
    this.pause.addEventListener("click", () => this.setWanted(!this.wanted));

    new ResizeObserver(() => this.relayout()).observe(this.find(".stage"));
    new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.run();
    }).observe(root);
    DARK.addEventListener("change", () => this.relayout());
    for (const type of ["pointermove", "keydown", "scroll", "touchstart"]) {
      addEventListener(type, () => this.wake(), { passive: true });
    }
    // Opening an answer shows the fixed design, unless the reader chose one.
    addEventListener("labs:answer", () => {
      if (!this.chosen) this.setDesign("after");
    });
  }

  setDesign(design, chosen = false) {
    this.chosen ||= chosen;
    if (design === this.model.design) return;
    const { root } = this;
    const height = root.offsetHeight;
    this.seenFix ||= design === "after";
    root.dataset.design = design;
    const radio = this.find(`input[value="${design}"]`);
    radio.checked = true;
    const text = radio.parentElement.querySelector("[data-text]");
    if (text) text.firstElementChild.textContent = text.dataset.text;
    this.model.open(design);
    this.relayout();
    this.say(true);
    this.show();
    if (chosen) this.report();
    // The panel may have grown above the text that is being read. Browsers that
    // do not keep that text in place by themselves need help.
    const above = root.getBoundingClientRect().bottom < 0;
    if (above && !CSS.supports("overflow-anchor", "auto")) scrollBy({ top: root.offsetHeight - height, behavior: "instant" });
  }

  /** Screen readers hear about the situation only after a change by the reader. */
  report() {
    clearTimeout(this.reporting);
    this.reporting = setTimeout(() => (this.status.textContent = this.model.message), 1200);
  }

  setWanted(wanted) {
    this.wanted = wanted;
    this.root.classList.toggle("paused", !wanted);
    this.pause.querySelector("span").textContent = wanted ? "Pause" : "Play";
    this.run();
  }

  /** While paused, a control still has to show what it does. */
  leap(seconds) {
    if (!this.wanted) this.model.advance(seconds);
    this.say(true);
    this.show();
    this.report();
  }

  wake() {
    const slept = performance.now() - this.input > IDLE * 1000;
    this.input = performance.now();
    if (slept) this.run();
  }

  relayout() {
    const style = getComputedStyle(this.root);
    const colour = (name) => style.getPropertyValue(`--${name}`).trim();
    this.stage.layout({
      ink: colour("ink"), wire: colour("wire"), bad: colour("bad"), warn: colour("warn"),
      band: colour("band"), node: colour("node"), empty: colour("band-line"), faint: colour("band-line"),
    });
    this.stage.draw();
  }

  run() {
    const active = this.wanted && this.visible;
    if (active && !this.frame) {
      this.last = performance.now();
      this.frame = requestAnimationFrame((now) => this.tick(now));
    } else if (!active && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
    }
  }

  tick(now) {
    // A slow frame must not make the model jump.
    const seconds = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.model.advance(seconds);
    this.stage.draw();
    this.clock += seconds;
    if (this.clock >= 0.25) {
      this.clock = 0;
      this.show();
      this.say();
    }
    this.frame = now - this.input > IDLE * 1000 ? null : requestAnimationFrame((next) => this.tick(next));
  }

  say(atOnce = false) {
    const { message } = this.model;
    const now = performance.now() / 1000;
    if (this.message.textContent === message || (!atOnce && now - this.saidAt < HOLD)) return;
    this.saidAt = now;
    this.message.textContent = message;
  }

  /** Everything that changes a few times a second, not on every frame. */
  show() {
    const { model } = this;
    this.stage.draw();
    model.readings().forEach((reading, i) => {
      const { tile, label, value, spark } = this.tiles[i];
      if (label.textContent !== reading.label) label.textContent = reading.label;
      if (value.textContent !== reading.value) value.textContent = reading.value;
      tile.classList.toggle("bad", Boolean(reading.bad));
      tile.classList.toggle("warn", Boolean(reading.warn && !reading.bad));
      if (reading.curve) spark.innerHTML = growth(reading.curve, model, this.seenFix);
      else if (reading.series) spark.innerHTML = sparkline(reading);
      else spark.replaceChildren();
    });
    if (!this.button) return;
    const { outage, action } = model;
    // Not `disabled`, which would take away the keyboard focus.
    this.button.setAttribute("aria-disabled", outage > 0);
    this.button.firstElementChild.textContent = outage ? action.during : action.label;
    this.button.style.setProperty("--left", outage ? outage / model.outageLength : 0);
  }
}

for (const root of document.querySelectorAll("[data-live]")) {
  const config = JSON.parse(root.dataset.live);
  const isPages = config.kind === "index";
  Promise.all([import(`./${config.kind}.js`), isPages ? import("./pages.js") : import("./flow.js")]).then(([{ create }, stages]) => {
    const model = create(config);
    model.open("before");
    root.panel = new Panel(root, model, isPages ? stages.PagesStage : stages.FlowStage);
  }).catch((error) => {
    // Without its scripts the panel still shows the opening situation as text.
    root.classList.add("still");
    console.error(error);
  });
}
