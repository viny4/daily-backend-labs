// Draws a table as a field of pages, and above it the index or the ready
// result that saves most of the reading. The darker the field, the more work.
import { randomFrom } from "./core.js";

const STEP = 13; // one square and the gap to the next
const SQUARE = 10;
const TOP = 30; // below the first title
const HEIGHT = 65; // of the index or the ready result
const FIELD = 132; // below the second title
const WRITE_EVERY = 0.7;

const smooth = (from, to, value) => Math.min(1, Math.max(0, (value - from) / (to - from)));

export class PagesStage {
  constructor(element, model) {
    this.element = element;
    this.model = model;
    this.canvas = element.querySelector("canvas");
    this.context = this.canvas.getContext("2d");
    this.topTitle = element.querySelector(".pages-top");
  }

  layout(colours) {
    this.colours = colours;
    const { clientWidth: width, clientHeight: height } = this.element;
    const density = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = width * density;
    this.canvas.height = height * density;
    this.context.setTransform(density, 0, 0, density, 0, 0);
    this.size = { width, height };
    this.columns = Math.floor((width + STEP - SQUARE) / STEP);
    this.rows = Math.floor((height - FIELD + STEP - SQUARE) / STEP);
    this.count = this.columns * this.rows;
    // The order in which scattered pages are read: every square once, mixed.
    const random = randomFrom(5);
    this.mixed = Array.from({ length: this.count }, (_, i) => i);
    for (let i = this.count - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [this.mixed[i], this.mixed[j]] = [this.mixed[j], this.mixed[i]];
    }
    const { hasTop, titles } = this.model;
    this.topTitle.textContent = hasTop ? titles.top : titles.none;
    this.topTitle.classList.toggle("none", !hasTop);
  }

  square(index) {
    return { x: (index % this.columns) * STEP, y: FIELD + Math.floor(index / this.columns) * STEP };
  }
  fill(index, colour, grow = 0) {
    const { x, y } = this.square(index);
    this.context.fillStyle = colour;
    this.context.fillRect(x - grow, y - grow, SQUARE + 2 * grow, SQUARE + 2 * grow);
  }
  line(x1, y1, x2, y2, colour, width) {
    const { context } = this;
    context.strokeStyle = colour;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }

  draw() {
    const { context, colours, model, size } = this;
    context.clearRect(0, 0, size.width, size.height);
    for (let i = 0; i < this.count; i++) this.fill(i, colours.empty);

    if (!model.hasTop) this.drawNothing();
    else if (model.finds) this.drawTree();
    else this.drawSummary();
    if (!model.fixed) this.drawScan();
    else if (model.finds) this.drawHits();
    if (model.writes) this.drawWrites();
  }

  /** The slow way: page after page, or many scattered pages. */
  drawScan() {
    const { colours, model } = this;
    const scattered = Boolean(model.reads);
    const progress = scattered ? smooth(0.12, 1, model.progress) : model.progress;
    const touched = scattered ? this.count * (1 - Math.exp(-model.rowsRead(model.rows) / this.count)) : this.count;
    const read = Math.floor(progress * touched);
    for (let i = 0; i < read; i++) this.fill(scattered ? this.mixed[i] : i, colours.wire);
    if (!scattered && model.finds) {
      for (const hit of model.hits) if (hit < progress) this.fill(Math.floor(hit * this.count), colours.ink, 1);
    }
    if (progress < 1 && read < this.count) this.fill(scattered ? this.mixed[read] : read, colours.ink, 1);
  }

  /** The fast way: only the pages that hold the result. */
  drawHits() {
    const { colours, model } = this;
    const seen = smooth(0.55, 0.9, model.progress);
    const shown = model.hits.slice(0, Math.min(model.hits.length, model.returns));
    shown.forEach((hit, i) => {
      if (i / shown.length < seen) this.fill(Math.floor(hit * this.count), colours.ink, 1);
    });
  }

  /** The empty place where an index or a ready result would be. */
  drawNothing() {
    const { context, colours, size } = this;
    context.strokeStyle = colours.wire;
    context.lineWidth = 1;
    context.setLineDash([5, 5]);
    context.strokeRect(0.5, TOP + 0.5, size.width - 1, HEIGHT);
    context.setLineDash([]);
  }

  drawTree() {
    const { context, colours, model, size } = this;
    const levels = [1, Math.max(3, Math.round(size.width / 170)), Math.max(9, Math.round(size.width / 34))];
    const boxes = levels.map((count, level) => {
      const wide = [44, 34, 20][level];
      const gap = size.width / count;
      return Array.from({ length: count }, (_, i) => ({ x: gap * (i + 0.5) - wide / 2, y: TOP + level * 27, wide }));
    });
    const chosen = levels.map((count) => Math.floor(model.path * count));
    const reached = [0, 0.12, 0.28].map((from) => model.progress >= from);
    const parent = (level, i) => Math.floor(((i + 0.5) / levels[level]) * levels[level - 1]);
    for (let level = 1; level < 3; level++) {
      boxes[level].forEach((box, i) => {
        const up = boxes[level - 1][parent(level, i)];
        this.line(up.x + up.wide / 2, up.y + 11, box.x + box.wide / 2, box.y, colours.faint, 1);
      });
    }
    for (let level = 1; level < 3; level++) {
      if (!reached[level]) continue;
      const box = boxes[level][chosen[level]];
      const up = boxes[level - 1][parent(level, chosen[level])];
      this.line(up.x + up.wide / 2, up.y + 11, box.x + box.wide / 2, box.y, colours.ink, 2);
    }
    boxes.forEach((row, level) =>
      row.forEach((box, i) => {
        const on = i === chosen[level] && reached[level];
        context.fillStyle = on ? colours.ink : colours.node;
        context.strokeStyle = on ? colours.ink : colours.wire;
        context.lineWidth = 1;
        context.fillRect(box.x, box.y, box.wide, 11);
        context.strokeRect(box.x + 0.5, box.y + 0.5, box.wide - 1, 10);
      }),
    );
  }

  /** The ready result: a few small boxes that change with every new row. */
  drawSummary() {
    const { context, colours, model, size } = this;
    const count = size.width < 600 ? 6 : 12;
    const gap = size.width / count;
    const { number, phase } = this.write;
    const reading = model.progress > 0.35 && model.progress < 0.95;
    for (let i = 0; i < count; i++) {
      const x = gap * i;
      const changed = i === (number * 5) % count && phase > 0.8;
      const level = 0.25 + 0.7 * Math.abs(Math.sin(i * 2.1 + Math.floor((number + (phase > 0.8 ? 1 : 0) + i) / count)));
      context.fillStyle = colours.node;
      context.fillRect(x, TOP, gap - 6, 50);
      context.fillStyle = changed ? colours.ink : colours.wire;
      context.fillRect(x + 8, TOP + 34, (gap - 22) * level, 8);
      context.strokeStyle = reading ? colours.ink : colours.wire;
      context.lineWidth = reading ? 2 : 1;
      context.strokeRect(x + 0.5, TOP + 0.5, gap - 7, 49);
    }
  }

  get write() {
    const at = this.model.time / WRITE_EVERY;
    return { number: Math.floor(at), phase: at % 1 };
  }

  /** New rows keep arriving in the last page of the table. */
  drawWrites() {
    const { context, colours, model, size } = this;
    const { number, phase } = this.write;
    const last = this.square(this.count - 1);
    const end = { x: last.x + SQUARE / 2, y: last.y + SQUARE / 2 };
    const dot = (x, y) => {
      context.beginPath();
      context.arc(x, y, 4.2, 0, 7);
      context.fillStyle = colours.ink;
      context.fill();
      context.lineWidth = 2;
      context.strokeStyle = colours.band;
      context.stroke();
    };
    if (phase < 0.45) {
      const p = phase / 0.45;
      dot(end.x - 160 * (1 - p), end.y);
    } else if (model.fixed) {
      const p = Math.min(1, (phase - 0.45) / 0.4);
      const count = size.width < 600 ? 6 : 12;
      const x = (size.width / count) * (((number * 5) % count) + 0.45);
      if (p < 1) dot(end.x + (x - end.x) * p, end.y + (TOP + 50 - end.y) * p);
    }
  }
}
