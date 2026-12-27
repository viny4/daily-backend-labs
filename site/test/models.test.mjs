// The live models make claims about how systems behave. These tests hold them
// to it, and check that comparing the two designs is fair.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { vocabulary } from "../lib/details.mjs";
import { createModel, livePanel } from "../lib/live.mjs";
import { escape } from "../lib/text.mjs";
import { Flow, compact, duration, named, plural } from "../static/live/core.js";
import { bytes } from "../static/live/index.js";

const ALL = Object.entries(vocabulary.models).flatMap(([kind, { variants }]) => variants.map((variant) => ({ kind, variant })));

function start(kind, variant, design, load) {
  const model = createModel({ kind, variant });
  if (load !== undefined) model.control.value = load;
  model.open(design);
  return model;
}

const isBad = (model) => model.readings().some((reading) => reading.bad);

/** Runs a model second by second and collects what `see` returns. */
const watch = (model, seconds, see) => Array.from({ length: seconds }, () => (model.advance(1), see(model)));

/** Everything a reader can see at one moment. */
const state = (model) =>
  JSON.stringify([
    model.message,
    model.readings().map(({ label, value, series }) => [label, value, series]),
    model.nodes?.map(({ id }) => model.look(id)),
    model.flow ? model.flow.dots.size : [model.progress, model.hits, model.path],
  ]);

describe("every model", () => {
  for (const { kind, variant } of ALL) {
    describe(`${kind}, ${variant}`, () => {
      it("opens on the problem, and the fixed design does not have it", () => {
        assert.ok(isBad(start(kind, variant, "before")));
        const fixed = start(kind, variant, "after");
        assert.ok(!isBad(fixed));
        assert.ok(!watch(fixed, 60, isBad).includes(true));
      });

      it("recovers from its button in the fixed design", () => {
        const fixed = start(kind, variant, "after");
        if (!fixed.action) return;
        fixed.act();
        fixed.advance(fixed.action.seconds + 10);
        assert.ok(!isBad(fixed), fixed.message);
      });

      it("always has something sensible to show", () => {
        const { min, max, value } = createModel({ kind, variant }).control;
        for (const design of ["before", "after"]) {
          for (const load of [min, value, max]) {
            const model = start(kind, variant, design, load);
            model.act?.();
            watch(model, 20, () => {
              assert.ok(model.message.length > 20);
              for (const reading of model.readings()) {
                assert.match(reading.value, /^[\w<][^\n]*$/);
                assert.doesNotMatch(`${reading.label} ${reading.value}`, /NaN|undefined|Infinity/);
                assert.ok((reading.series ?? []).every(Number.isFinite), reading.label);
              }
              for (const { id, cells = 0 } of model.nodes ?? []) assert.ok((model.look(id).cells ?? []).length <= cells, id);
            });
          }
        }
      });

      it("starts afresh when the design changes, whatever happened before", () => {
        for (const [from, to] of [["before", "after"], ["after", "before"]]) {
          const fresh = start(kind, variant, to);
          fresh.advance(5);
          for (let seconds = 0; seconds < 21; seconds += 2.9) {
            for (const pressed of [false, true]) {
              const used = start(kind, variant, from);
              used.advance(seconds);
              if (pressed) {
                used.act?.();
                used.advance(0.8);
              }
              used.open(to);
              used.advance(5);
              assert.equal(state(used), state(fresh), `${from} for ${seconds.toFixed(1)} s${pressed ? " and the button" : ""}`);
            }
          }
        }
      });

      it("does not depend on how fast the screen draws", () => {
        const once = start(kind, variant, "before");
        const often = start(kind, variant, "before");
        once.advance(7.3);
        for (let i = 0; i < 730; i++) often.advance(0.01);
        // The place within a query is measured, not counted, so it differs a little.
        if (once.flow) assert.equal(state(often), state(once));
        else assert.ok(Math.abs(often.progress - once.progress) < 1e-6);
      });

      it("shows on the page what the browser then starts with", () => {
        const html = livePanel({ kind, variant });
        const model = start(kind, variant, "before");
        for (const text of [model.message, ...model.readings().flatMap(({ label, value }) => [label, value])]) assert.ok(html.includes(escape(text)), text);
      });
    });
  }

  it("sends both designs the same requests at the same moments", () => {
    const real = Flow.prototype.gap;
    let sent = [];
    Flow.prototype.gap = function (perSecond) {
      const gap = real.call(this, perSecond);
      sent.push(`${this.now.toFixed(6)} ${gap.toFixed(6)}`);
      return gap;
    };
    try {
      for (const { kind, variant } of ALL.filter(({ kind }) => kind !== "index")) {
        const [before, after] = ["before", "after"].map((design) => {
          const model = createModel({ kind, variant });
          sent = [];
          model.open(design);
          model.advance(20);
          return sent;
        });
        const shared = Math.min(before.length, after.length);
        assert.ok(shared > 30, variant);
        assert.deepEqual(before.slice(0, shared), after.slice(0, shared), variant);
      }
    } finally {
      Flow.prototype.gap = real;
    }
  });

  it("shows names from a challenge as text", () => {
    const html = livePanel({ kind: "queue", variant: "inline", item: "<b>job</b>", target: '"DB" & <i>' });
    assert.doesNotMatch(html, /<b>job|& <i>/);
    assert.match(html, /&quot;DB&quot; &amp; &lt;i&gt;/);
  });
});

describe("the claim of", () => {
  const reading = (model, i) => model.readings()[i].level;

  it("a queue: senders notice nothing while the database is down", () => {
    const fixed = start("queue", "inline", "after");
    fixed.act();
    const seen = watch(fixed, 20, () => [reading(fixed, 1), fixed.jobs.length]);
    assert.ok(seen.every(([failed]) => failed === 0));
    assert.ok(Math.max(...seen.map(([, waiting]) => waiting)) > 20, "the work waits meanwhile");
    assert.ok(seen.at(-1)[1] < 20, "and is caught up on afterwards");
  });

  it("a backlog: it grows without end, and a crash loses a job", () => {
    const today = start("queue", "backlog", "before");
    const [soon, later] = [0, 60].map((seconds) => (today.advance(seconds), today.jobs.length));
    assert.ok(later > soon + 20, `${soon} jobs, then ${later}`);
    today.act();
    assert.equal(today.lost, 1);
    const fixed = start("queue", "backlog", "after");
    fixed.act();
    fixed.advance(5);
    assert.equal(fixed.lost, 0);
  });

  it("a limit: bursts are refused while part of the limit is unused, and a queue cannot raise it", () => {
    const today = start("queue", "limit", "before");
    today.advance(1);
    assert.ok(reading(today, 0) > 0.1 && reading(today, 1) < 0.9);
    const overloaded = start("queue", "limit", "after", 2);
    const [soon, later] = [10, 40].map((seconds) => (overloaded.advance(seconds), reading(overloaded, 2)));
    assert.equal(reading(overloaded, 0), 0);
    assert.ok(later > soon + 10, `the wait grows from ${soon} to ${later} s`);
  });

  it("connections: more workers than connections do not finish more jobs", () => {
    const finished = ["before", "after"].map((design) => {
      const model = start("queue", "connections", design);
      const each = watch(model, 60, () => reading(model, 1));
      return each.reduce((a, b) => a + b) / each.length;
    });
    assert.ok(finished[0] <= finished[1] * 1.03, finished.join(" and "));
  });

  it("a cache: it answers most reads, also while the database is down", () => {
    const fixed = start("cache", "uncached", "after");
    assert.ok(reading(fixed, 2) < 0.5, "the database has time left");
    fixed.act();
    const failed = watch(fixed, 6, () => reading(fixed, 1));
    assert.ok(Math.max(...failed) < 0.4, `${failed}`);
    const today = start("cache", "uncached", "before");
    today.act();
    today.advance(6);
    assert.ok(reading(today, 1) > 0.9);
  });

  it("a stampede: the fixed design never runs the same query twice at once", () => {
    const most = (design) => {
      const model = start("cache", "stampede", design);
      return Math.max(...Array.from({ length: 600 }, () => (model.advance(0.1), model.queries.length)));
    };
    assert.equal(most("after"), 1);
    assert.ok(most("before") > 10);
  });

  it("an index: a table ten times as large costs a query about the same", () => {
    for (const variant of ["filter", "precompute"]) {
      const model = createModel({ kind: "index", variant });
      for (const rows of [1e6, 1e7, 1e8]) {
        assert.ok(model.pagesRead(rows * 10, true) <= model.pagesRead(rows, true) * 1.05);
        assert.ok(model.pagesRead(rows * 10, false) >= model.pagesRead(rows, false) * 9.9);
      }
    }
  });

  it("repeated messages: they still arrive, but each is applied once", () => {
    const fixed = start("retries", "duplicate", "after", 0.6);
    fixed.advance(60);
    assert.ok(fixed.repeats > 50);
    assert.equal(fixed.twice, 0);
  });

  it("a retry storm: it never ends by itself, but a limit on calls keeps it from starting", () => {
    const today = start("retries", "storm", "before");
    assert.ok(watch(today, 120, isBad).every(Boolean));
    const fixed = start("retries", "storm", "after");
    for (const model of [today, fixed]) {
      model.act();
      model.advance(4);
    }
    assert.ok(reading(fixed, 0) < reading(today, 0) / 4, `${reading(fixed, 0)} and ${reading(today, 0)} calls per second in the outage`);

    let givenUp = 0;
    const { giveUp } = fixed;
    fixed.giveUp = function (call) {
      if (call.open) givenUp += 1;
      giveUp.call(this, call);
    };
    fixed.advance(1); // the last calls that the outage has refused
    givenUp = 0;
    const calm = watch(fixed, 30, isBad).lastIndexOf(true) + 1;
    assert.ok(calm <= 8, `calm again after ${calm} s`);
    assert.equal(givenUp, 0);
  });
});

/** What has to be true while a model shows a sentence. */
const RULES = [
  ["queue", "inline", /keeps filling up/, (m) => m.line.length > 5],
  ["queue", "inline", /room in the waiting line/, (m) => m.line.length <= 5],
  ["queue", "inline", /Nothing waits in line/, (m) => !m.line.length],
  ["queue", "inline", /more workers start/, (m) => m.workers.size < 16],
  ["queue", "backlog", /keeps growing/, (m) => m.arriving > m.capacity],
  ["queue", "backlog", /stays short|gets shorter/, (m) => m.arriving <= m.capacity],
  ["queue", "backlog", /More workers start/, (m) => m.workers.size < 12],
  ["queue", "limit", /Nothing was refused/, (m) => m.readings()[0].level < 0.01],
  ["queue", "connections", /Every worker has a connection/, (m) => m.workers.size <= 6],
  ["queue", "connections", /extra workers/, (m) => m.workers.size > 6],
  ["cache", "uncached", /keeps filling up/, (m) => m.line.length > 6],
  ["cache", "uncached", /No read waits/, (m) => !m.line.length],
  ["cache", "stampede", /The key is in the cache/, (m) => m.expires > m.flow.now && !m.queries.length],
  ["cache", "stampede", /The key expired/, (m) => m.expires <= m.flow.now || m.queries.length],
  ["retries", "storm", /looks healthy|Nothing has to be repeated/, (m) => m.unfinished <= 10],
];

describe("the sentence above a model", () => {
  it("fits the numbers next to it, wherever the slider stands", () => {
    const shown = new Set();
    for (const { kind, variant } of ALL.filter(({ kind }) => kind !== "index")) {
      const rules = RULES.filter(([k, v]) => k === kind && v === variant);
      const { min, max } = createModel({ kind, variant }).control;
      for (const design of ["before", "after"]) {
        for (const load of [min, 0.75, 1, 1.5, max].filter((value) => value >= min && value <= max)) {
          const model = start(kind, variant, design, load);
          // Look when the sentence is chosen, not some time later.
          const { explain } = model;
          model.explain = function () {
            const text = explain.call(this);
            for (const [, , pattern, holds] of rules) {
              if (!pattern.test(text)) continue;
              shown.add(pattern);
              assert.ok(holds(this), `${variant}, ${design}, load ${load}: ${text}`);
            }
            return text;
          };
          model.advance(12);
          model.act?.();
          model.advance(25);
        }
      }
    }
    assert.deepEqual(RULES.map(([, , pattern]) => pattern).filter((pattern) => !shown.has(pattern)), [], "never shown, so never checked");
  });
});

describe("names and numbers", () => {
  it("reads well", () => {
    assert.deepEqual([0, 0.0000004, 0.0021, 0.06, 0.9996, 2.13, 99.96, 190, 3600].map(duration), ["0 s", "0.4 µs", "2.1 ms", "60 ms", "1 s", "2.1 s", "1 min 40 s", "3 min 10 s", "60 min"]);
    assert.deepEqual([950, 1500, 5e7, 1.234e9].map(compact), ["950", "1.5K", "50M", "1.23B"]);
    assert.deepEqual([900, 8192, 1.5 * 1024 ** 3].map(bytes), ["900 bytes", "8 KB", "1.5 GB"]);
    assert.deepEqual(["job", "query", "batch", "delay"].map(plural), ["jobs", "queries", "batches", "delays"]);
    assert.deepEqual(["Payment gateway", "PostgreSQL", "External API"].map(named), ["the Payment gateway", "PostgreSQL", "the External API"]);
  });
});
