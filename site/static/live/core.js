// Building blocks for the live models. Nothing here touches the page, so the
// same code draws the first frame at build time, runs in the browser and is
// tested in Node.

/** Seeded random numbers, so a page always starts from the same situation. */
export function randomFrom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Simulated time: runs timers in order, however long each step is. */
export class Flow {
  now = 0;
  dots = new Set();
  #timers = [];

  constructor(seed) {
    this.random = randomFrom(seed);
    // Traffic has its own random numbers. So both designs get exactly the same
    // requests at the same moments, and only the design makes a difference.
    this.traffic = randomFrom(seed + 1000);
  }

  after(seconds, run) {
    const timer = { at: this.now + seconds, run };
    let i = this.#timers.length;
    while (i > 0 && this.#timers[i - 1].at > timer.at) i--;
    this.#timers.splice(i, 0, timer);
  }

  every(seconds, run) {
    this.after(seconds, () => {
      run();
      this.every(seconds, run);
    });
  }

  advance(seconds) {
    const end = this.now + seconds;
    while (this.#timers.length && this.#timers[0].at <= end) {
      const timer = this.#timers.shift();
      this.now = timer.at;
      timer.run();
    }
    this.now = end;
  }

  /** Moves a dot between two nodes. `look` is "" (request), "reply" or "bad". */
  travel(from, to, arrive = () => {}, { look = "", seconds = 0.5, until = 1 } = {}) {
    const dot = { from, to, look, start: this.now, end: this.now + seconds, until };
    this.dots.add(dot);
    // `until` below 1 lets a dot disappear on the way: a message that is lost.
    this.after(seconds * until, () => {
      this.dots.delete(dot);
      arrive();
    });
    return dot;
  }

  /** Random gap between arrivals that average `perSecond`. */
  gap(perSecond) {
    return -Math.log(1 - this.traffic()) / perSecond;
  }

  between(low, high) {
    return low + (high - low) * this.random();
  }
}

/** Places that hold one item each: request slots, workers, connections. */
export class Slots {
  constructor(size) {
    this.size = size;
    this.items = [];
  }
  get busy() {
    return this.items.reduce((n, item) => n + (item ? 1 : 0), 0);
  }
  /** Index of the slot taken, or -1 when all are busy. */
  take(item) {
    for (let i = 0; i < this.size; i++) {
      if (!this.items[i]) {
        this.items[i] = item;
        return i;
      }
    }
    return -1;
  }
  release(index) {
    this.items[index] = undefined;
  }
  /** One state per cell: "on", "bad", "free" for idle, "none" for not running. */
  cells(total = this.size) {
    return Array.from({ length: total }, (_, i) => {
      const item = this.items[i];
      if (item) return item.bad ? "bad" : "on";
      return i < this.size ? "free" : "none";
    });
  }
}

/** What happened in the last few seconds. */
export class Recent {
  #entries = [];
  constructor(flow, seconds) {
    this.flow = flow;
    this.seconds = seconds;
  }
  add(value = 1) {
    this.#entries.push({ at: this.flow.now, value });
  }
  values() {
    const oldest = this.flow.now - this.seconds;
    while (this.#entries.length && this.#entries[0].at < oldest) this.#entries.shift();
    return this.#entries.map((entry) => entry.value);
  }
  get count() {
    return this.values().length;
  }
  get perSecond() {
    return this.count / Math.min(this.seconds, Math.max(this.flow.now, 1));
  }
  get mean() {
    const values = this.values();
    return values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  }
  /** Share of truthy values, 0 to 1. */
  get share() {
    const values = this.values();
    return values.length ? values.filter(Boolean).length / values.length : 0;
  }
  percentile(p) {
    const values = this.values().sort((a, b) => a - b);
    return values.length ? values[Math.min(values.length - 1, Math.floor(values.length * p))] : 0;
  }
}

/** "60 ms", "2.1 s", "3 min 10 s" */
export function duration(seconds) {
  if (!seconds) return "0 s";
  if (seconds < 0.000995) return `${trim(seconds * 1e6)} µs`;
  if (seconds < 0.9995) return `${trim(seconds * 1e3)} ms`;
  if (seconds < 99.95) return `${trim(seconds)} s`;
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)} min${whole % 60 ? ` ${whole % 60} s` : ""}`;
}
const trim = (n) => (n < 9.95 ? String(Math.round(n * 10) / 10) : String(Math.round(n)));

export const percent = (share) => `${Math.round(share * 100)}%`;
export const whole = (n) => Math.round(n).toLocaleString("en-US");

/** 50000000 → "50M" */
export function compact(n) {
  for (const [size, letter] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) {
    if (n >= size) return `${Number((n / size).toPrecision(3))}${letter}`;
  }
  return whole(n);
}

const THING = /\b(api|broker|bucket|cache|cluster|database|endpoint|engine|gateway|provider|queue|server|service|storage|store|system|table|warehouse)s?$/i;

/** "Payment gateway" → "the Payment gateway", but "PostgreSQL" is a name. */
export const named = (label) => (THING.test(label) ? `the ${label}` : label);

export const capital = (text) => text[0].toUpperCase() + text.slice(1);
export const times = (value) => `${value}× a normal day`;

/** Cells for a waiting line that may be longer than the space to draw it. */
export const lineCells = (length, space, empty = "") => Array.from({ length: space }, (_, i) => (i < length ? "on" : empty));

export function plural(word) {
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return /(s|x|ch|sh)$/.test(word) ? `${word}es` : `${word}s`;
}

const SAMPLE_EVERY = 0.5;
const SAMPLES = 60;

/**
 * Base of every model that moves requests between nodes.
 *
 * A subclass sets `nodes`, `edges` and `control`, starts its own traffic in
 * `begin()`, and answers `cells(id)`, `notes()`, `measure()` and `explain()`.
 */
export class Model {
  design = "before";
  /** Seconds simulated before the first frame, so it opens on the problem. */
  warmUp = { before: 12, after: 12 };
  seed = 7;

  restart() {
    this.flow = new Flow(this.seed);
    this.outageEnds = 0;
    this.history = [];
    this.begin();
    this.#sample();
    this.flow.every(SAMPLE_EVERY, () => this.#sample());
  }
  /** Restarts, then runs ahead so there is something to see at once. */
  open(design = this.design) {
    this.design = design;
    this.restart();
    this.flow.advance(this.warmUp[design]);
  }
  get fixed() {
    return this.design === "after";
  }
  advance(seconds) {
    this.flow.advance(seconds);
  }
  /** Seconds left of an outage started with the button, or 0. */
  get outage() {
    return Math.max(0, this.outageEnds - this.flow.now);
  }
  startOutage(seconds) {
    this.outageEnds = this.flow.now + seconds;
    this.outageLength = seconds;
  }
  #sample() {
    this.message = this.explain();
    this.history.push(this.measure().map((reading) => reading.level));
    if (this.history.length > SAMPLES) this.history.shift();
  }
  /** The value of each reading at this moment, and its recent past. */
  readings() {
    return this.measure().map((reading, i) => ({
      ...reading,
      series: this.history.map((row) => row[i]),
    }));
  }
}
