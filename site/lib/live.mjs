// The static part of a live model. The page already shows the opening situation
// as text; static/live/panel.js then starts the same model from the same seed.
import { create as cache } from "../static/live/cache.js";
import { create as index } from "../static/live/index.js";
import { create as queue } from "../static/live/queue.js";
import { create as retries } from "../static/live/retries.js";
import { icon } from "./icons.mjs";
import { escape } from "./text.mjs";

const makers = { cache, index, queue, retries };

export function createModel(config) {
  const model = makers[config.kind](config);
  model.open("before");
  return model;
}

const cell = (state) => {
  const [look, ...text] = state.split(" ");
  return `<i${look ? ` data-s="${look}"` : ""}>${escape(text.join(" "))}</i>`;
};

function node(model, { id, title, at: [column, row], cells = 0, row: perRow, only, tall, large, widest = "" }) {
  const look = model.look(id);
  const states = Array.from({ length: cells }, (_, i) => look.cells?.[i] ?? "");
  const kind = [tall && "tall", large && "large", !cells && "plain"].filter(Boolean).join(" ");
  return `<div class="node${kind ? ` ${kind}` : ""}${look.bad ? " bad" : ""}" data-node="${id}"${only ? ` data-only="${only}"` : ""} style="--column:${column};--line:${row}">
<div class="node-text"><p class="node-title">${escape(title)}</p><p class="node-note" data-widest="${escape(widest)}"><span>${escape(look.note ?? "")}</span></p></div>
${cells ? `<div class="cells" style="--per-row:${perRow}">${states.map(cell).join("")}</div>` : ""}
</div>`;
}

function stage(model) {
  if (model.stage === "pages") {
    return `<div class="stage pages"><canvas role="img" aria-label="The pages of the table that the query reads"></canvas>
<p class="pages-top${model.hasTop ? "" : " none"}">${escape(model.hasTop ? model.titles.top : model.titles.none)}</p>
<p class="pages-bottom">${escape(model.titles.bottom)}</p></div>`;
  }
  const forked = model.nodes.some(({ tall }) => tall);
  return `<div class="stage flow${forked ? " forked" : ""}"><canvas aria-hidden="true"></canvas>
${model.nodes.map((n) => node(model, n)).join("\n")}
</div>`;
}

function reading({ label, value, bad, warn }) {
  return `<div class="reading${bad ? " bad" : warn ? " warn" : ""}"><dt>${icon("alarm")}<span>${escape(label)}</span></dt><dd>${escape(value)}</dd><svg class="spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"></svg></div>`;
}

const NOTES = {
  flow: "A simplified model. One dot stands for many requests, and times are shorter or longer than in reality.",
  pages: "A simplified model. It assumes 80 rows on a page, 8 KB per page and 300 entries on each index page.",
};

/** What the marks mean, only those that this model uses. */
function legend({ kind, variant }) {
  const marks = [["", "request"], ["reply", "reply"], ["bad", "failed or refused"]];
  if (kind === "retries") marks.splice(1, 0, ["again", "sent again"]);
  if (variant === "storm") marks.push(["late", "its sender gave up"]);
  return `<span class="legend">${marks.map(([look, text]) => `<span data-dot="${look}">${text}</span>`).join("")}</span>`;
}

/** `about` is an optional line above the model, used on the home page. */
export function livePanel(config, about = "") {
  const model = createModel(config);
  const { control, action, designs } = model;
  const kind = model.stage ?? "flow";
  return `<section class="live" id="model" data-live="${escape(JSON.stringify(config))}" data-design="before" aria-label="Live model">
<div class="live-top">
${about}
<fieldset class="designs"><legend class="unseen">Design to run</legend>
<label><input type="radio" name="design" value="before" checked><span class="design-name">Current design</span><span class="design-text">${escape(designs.before)}</span></label>
<label><input type="radio" name="design" value="after"><span class="design-name">Fixed design</span><span class="design-text" data-text="${escape(designs.after)}"><span>Shows part of the answer.</span></span></label>
</fieldset>
</div>
<div class="live-line"><p class="message">${escape(model.message)}</p></div>
<p class="unseen" role="status"></p>
${stage(model)}
<div class="controls">
<label class="slider"><span class="slider-name">${escape(control.label)}</span><input type="range" aria-label="${escape(control.label)}" aria-valuetext="${escape(control.text(control.value))}" min="${control.min}" max="${control.max}" step="${control.step}" value="${control.value}"><output>${escape(control.text(control.value))}</output></label>
<div class="live-buttons">${action ? `<button type="button" class="button" data-act><span>${escape(action.label)}</span></button>` : ""}<button type="button" class="button quiet" data-pause>${icon("pause")}${icon("play")}<span>Pause</span></button></div>
</div>
<dl class="readings">
${model.readings().map(reading).join("\n")}
</dl>
<p class="live-note"><span>${NOTES[kind]}</span>${kind === "flow" ? legend(config) : ""}</p>
</section>`;
}
