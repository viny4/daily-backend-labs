// The same data, read again and again.
import { Model, Recent, Slots, duration, lineCells, named, percent, times, whole } from "./core.js";

const PATIENCE = 2; // seconds before a read without an answer fails

/** Every read goes to the database. */
class Uncached extends Model {
  static SLOTS = 4;
  static LINE = 12;
  static KEYS = 12;
  static KEPT = 20; // seconds an entry stays in the cache
  static HIT = 0.002; // seconds to answer from the cache

  constructor({ source = "Clients", service = "Service", target = "PostgreSQL" }) {
    super();
    this.nodes = [
      { id: "source", title: source, at: [1, 1], tall: true },
      { id: "service", title: service, at: [2, 1], tall: true, widest: "Looks in the cache first" },
      { id: "cache", title: "Cache", at: [3, 1], cells: Uncached.KEYS, row: 12, only: "after", widest: "100% answered here" },
      { id: "target", title: target, at: [3, 2], cells: Uncached.SLOTS + Uncached.LINE, row: 16, widest: "4 running, 12 waiting" },
    ];
    this.edges = {
      before: [["source", "service"], ["service", "target"]],
      after: [["source", "service"], ["service", "cache"], ["service", "target"]],
    };
    this.designs = {
      before: "Every read runs a query, even when nothing has changed.",
      after: "Reads look in the cache first. Only a miss runs a query, and its result is kept for a while.",
    };
    this.control = { label: "Load", min: 0.5, max: 4, step: 0.25, value: 2.5, text: times };
    this.action = { label: `Stop ${named(target)}`, during: "Stopped for 6 seconds", seconds: 6 };
  }

  begin() {
    this.slots = new Slots(Uncached.SLOTS);
    this.line = [];
    this.keys = Array(Uncached.KEYS).fill(-1); // time at which each entry expires
    this.waits = new Recent(this.flow, 5);
    this.failures = new Recent(this.flow, 5);
    this.hits = new Recent(this.flow, 5);
    this.load = new Recent(this.flow, 4);
    this.flow.every(0.1, () => this.load.add(this.slots.busy / Uncached.SLOTS));
    this.arrive();
  }

  arrive() {
    this.flow.after(this.flow.gap(6 * this.control.value), () => {
      this.flow.travel("source", "service", () => this.read({ key: this.pick() }));
      this.arrive();
    });
  }

  /** Popular entries are read far more often than the rest. */
  pick() {
    return Math.floor(Uncached.KEYS * this.flow.traffic() ** 2);
  }

  read(request) {
    request.took = 0;
    if (!this.fixed) return this.query(request);
    request.took = Uncached.HIT;
    this.flow.travel("service", "cache", () => {
      const hit = this.keys[request.key] > this.flow.now;
      this.hits.add(hit);
      this.flow.travel("cache", "service", () => (hit ? this.reply(request, true) : this.query(request)), {
        look: hit ? "reply" : "",
        seconds: 0.2,
      });
    }, { seconds: 0.2 });
  }

  query(request) {
    this.flow.travel("service", "target", () => {
      request.sent = this.flow.now;
      if (this.outage) return this.fail(request);
      if (this.run(request)) return;
      if (this.line.length < Uncached.LINE) this.line.push(request);
      else this.answer(request, false);
    }, { seconds: 0.3 });
  }

  run(request) {
    const slot = this.slots.take(request);
    if (slot < 0) return false;
    this.flow.after(this.flow.between(0.25, 0.45), () => {
      this.slots.release(slot);
      if (this.outage) this.fail(request);
      else this.answer(request, true);
      while (this.line.length && this.slots.busy < Uncached.SLOTS) {
        const next = this.line.shift();
        if (this.outage) this.fail(next);
        else this.run(next);
      }
    });
    return true;
  }

  fail(request) {
    this.flow.after(Math.max(0, request.sent + PATIENCE - this.flow.now), () => this.answer(request, false));
  }

  answer(request, ok) {
    request.took += this.flow.now - request.sent;
    this.flow.travel("target", "service", () => {
      if (ok && this.fixed) {
        // Slightly different lifetimes, so the entries do not expire together.
        this.keys[request.key] = this.flow.now + Uncached.KEPT * this.flow.between(0.8, 1.2);
      }
      this.reply(request, ok);
    }, { look: ok ? "reply" : "bad", seconds: 0.3 });
  }

  reply(request, ok) {
    this.failures.add(!ok);
    if (ok) this.waits.add(request.took);
    this.flow.travel("service", "source", undefined, { look: ok ? "reply" : "bad" });
  }

  act() {
    this.startOutage(this.action.seconds);
  }

  look(id) {
    switch (id) {
      case "cache":
        return {
          cells: this.keys.map((expires) => (expires > this.flow.now ? "on" : "")),
          note: `${percent(this.hits.share)} answered here`,
        };
      case "target": {
        const { busy } = this.slots;
        return {
          cells: [...this.slots.cells(), ...lineCells(this.line.length, Uncached.LINE).map((c) => c && "wait")],
          note: this.outage ? "Stopped" : `${busy} running, ${this.line.length} waiting`,
          bad: this.outage > 0 || this.line.length === Uncached.LINE,
        };
      }
      case "service":
        return { note: this.fixed ? "Looks in the cache first" : "Runs a query each time" };
      default:
        return { note: "Read the same data" };
    }
  }

  measure() {
    const wait = this.waits.percentile(0.5);
    const failed = this.failures.share;
    const load = this.outage ? 0 : this.load.mean;
    return [
      { label: "Response time (median)", value: wait ? duration(wait) : "No replies", level: wait, bad: wait > 1 || !wait },
      { label: "Reads that fail", value: percent(failed), level: failed, bad: failed > 0.005 },
      { label: "Database load", value: this.outage ? "Stopped" : percent(load), level: load, max: 1, bad: this.outage > 0 || load > 0.95 },
    ];
  }

  explain() {
    if (this.fixed) {
      if (this.outage) return "Entries in the cache still answer most reads. Only the ones that expire need the database.";
      if (this.keys.every((expires) => expires < this.flow.now)) return "The cache is still empty, so the first reads fill it.";
      return "Most reads never reach the database, so it has time for everything else.";
    }
    if (this.outage) return `Every read fails after a ${PATIENCE}-second wait.`;
    if (this.failures.share > 0.005) {
      if (this.line.length > Uncached.LINE / 2) return "Every connection is in use and the waiting line keeps filling up, so reads fail. Other pages that use this database suffer too.";
      return "Some reads failed a moment ago. Now there is room in the waiting line again.";
    }
    if (this.line.length) return "Every connection is in use, so reads wait in line.";
    return "No read waits in line at this moment, but the database runs the same queries again and again.";
  }
}

/** One popular entry expires, and every request runs the same query. */
class Stampede extends Model {
  static CORES = 3;
  static POOL = 32; // queries that can run at the same time
  static COST = 0.65; // seconds the query takes on its own
  static KEPT = 9;
  static HIT = 0.002;
  static MOVING = 0.6; // seconds the dots of one query need, not part of its time
  static TICK = 0.05;
  warmUp = { before: 11.6, after: 11 };

  constructor({ source = "Clients", service = "Service", target = "PostgreSQL" }) {
    super();
    this.nodes = [
      { id: "source", title: source, at: [1, 1], tall: true },
      { id: "service", title: service, at: [2, 1], tall: true, widest: "Looks in the cache first" },
      { id: "cache", title: "Cache: one popular key", at: [3, 1], cells: 16, row: 16, widest: "Expires in 10 s" },
      { id: "target", title: target, at: [3, 2], cells: Stampede.POOL, row: 16, widest: "32 queries running" },
    ];
    const edges = [["source", "service"], ["service", "cache"], ["service", "target"]];
    this.edges = { before: edges, after: edges };
    this.designs = {
      before: "When the key expires, every request that misses runs the query itself.",
      after: "When the key expires, one request runs the query. The others wait for its result.",
    };
    this.control = { label: "Load", min: 0.5, max: 2, step: 0.25, value: 1, text: times };
    this.action = { label: "Expire the key", during: "Key expired", seconds: 2 };
  }

  begin() {
    this.expires = Stampede.KEPT;
    this.queries = []; // the same query, running several times
    this.line = []; // requests without a connection yet
    this.waiting = []; // requests that wait for another one's query
    this.loading = false; // whether one request is already getting the result
    this.waits = new Recent(this.flow, 5);
    this.load = new Recent(this.flow, 2);
    this.flow.every(Stampede.TICK, () => this.work());
    this.arrive();
  }

  arrive() {
    this.flow.after(this.flow.gap(14 * this.control.value), () => {
      this.flow.travel("source", "service", () => this.read({ missed: 0 }));
      this.arrive();
    });
  }

  read(request) {
    this.flow.travel("service", "cache", () => {
      const hit = this.expires > this.flow.now;
      if (!hit) request.missed = this.flow.now;
      this.flow.travel("cache", "service", () => {
        if (hit) this.reply(request);
        else if (this.fixed && this.loading) this.waiting.push(request);
        else this.query(request);
      }, { look: hit ? "reply" : "", seconds: 0.2 });
    }, { seconds: 0.2 });
  }

  query(request) {
    this.loading = true;
    this.flow.travel("service", "target", () => {
      this.line.push({ request, left: Stampede.COST });
      this.connect();
    }, { seconds: 0.3 });
  }

  connect() {
    while (this.line.length && this.queries.length < Stampede.POOL) this.queries.push(this.line.shift());
  }

  /** Running queries share the processor cores, so each extra one slows all. */
  work() {
    const running = this.queries.length;
    this.load.add(Math.min(1, running / Stampede.CORES));
    if (!running) return;
    const step = Stampede.TICK * Math.min(1, Stampede.CORES / running);
    this.queries = this.queries.filter((query) => {
      query.left -= step;
      if (query.left > 0) return true;
      this.flow.travel("target", "service", () => this.store(query.request), { look: "reply", seconds: 0.3 });
      return false;
    });
    this.connect();
  }

  store(request) {
    this.loading = false;
    if (this.expires < this.flow.now) {
      this.expires = this.flow.now + Stampede.KEPT;
      this.flow.travel("service", "cache", undefined, { seconds: 0.2 });
    }
    [request, ...this.waiting.splice(0)].forEach((r) => this.reply(r));
  }

  reply(request) {
    const waited = request.missed ? this.flow.now - request.missed - Stampede.MOVING : 0;
    this.waits.add(Math.max(Stampede.HIT, waited));
    this.flow.travel("service", "source", undefined, { look: "reply" });
  }

  act() {
    this.expires = Math.min(this.expires, this.flow.now);
    this.startOutage(this.action.seconds);
  }

  look(id) {
    const left = Math.max(0, this.expires - this.flow.now);
    switch (id) {
      case "cache":
        return {
          cells: lineCells(Math.ceil((left / Stampede.KEPT) * 16), 16),
          note: left ? `Expires in ${Math.ceil(left)} s` : "Expired",
        };
      case "target": {
        const running = this.queries.length;
        return {
          cells: lineCells(running, Stampede.POOL).map((c, i) => c && (i < Stampede.CORES ? "on" : "bad")),
          note: running === 1 ? "1 query running" : `${running} queries running`,
          bad: running > Stampede.CORES,
        };
      }
      case "service":
        return { note: this.waiting.length ? `${this.waiting.length} wait for one result` : "Looks in the cache first" };
      default:
        return { note: "Read the same data" };
    }
  }

  measure() {
    const wait = this.waits.percentile(0.95);
    const load = this.load.mean;
    const running = this.queries.length;
    return [
      { label: "Same query running", value: `${whole(running)}×`, level: running, bad: running > Stampede.CORES },
      { label: "Database load", value: percent(load), level: load, max: 1, bad: load > 0.95 },
      { label: "Response time (p95)", value: wait ? duration(wait) : "No replies", level: wait, bad: wait > 1.5 || !wait },
    ];
  }

  explain() {
    const running = this.queries.length;
    const expired = this.expires <= this.flow.now;
    if (this.fixed) {
      if (running || expired) return "The key expired. One request runs the query, and the others wait a moment for its result.";
      return "The key is in the cache. When it expires, only one query will run.";
    }
    if (running > Stampede.CORES) return `The key expired, and the same query now runs ${running} times. Each copy slows down the others.`;
    if (running || expired) return "The key expired. Every request that arrives now runs the query too.";
    return "The key is in the cache, so the database is quiet until it expires.";
  }
}

const variants = { uncached: Uncached, stampede: Stampede };

export function create(config) {
  return new variants[config.variant](config);
}
