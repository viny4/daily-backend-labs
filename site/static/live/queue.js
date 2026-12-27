// Work that arrives faster than it can be handled.
import { Model, Recent, Slots, capital, duration, lineCells, named, percent, plural, times, whole } from "./core.js";

const PATIENCE = 2; // seconds before a call without an answer fails

/** Grows a pool of workers while work is waiting, and shrinks it when idle. */
function scale(pool, waiting, { min, max }) {
  if (waiting > pool.size && pool.size < max) pool.size += 1;
  else if (!waiting && pool.busy < pool.size - 1 && pool.size > min) pool.size -= 1;
}

/** The service does slow work before it replies. */
class Inline extends Model {
  static SLOTS = 5;
  static LINE = 10;
  static WORKERS = { min: 4, max: 16 };

  constructor({ item = "request", source = "Clients", service = "Service", target = "Database" }) {
    super();
    this.item = item;
    this.items = plural(item);
    this.nodes = [
      { id: "source", title: source, at: [1, 1] },
      { id: "service", title: service, at: [2, 1], cells: Inline.SLOTS + Inline.LINE, row: 5, widest: "5 busy, 10 waiting" },
      { id: "queue", title: "Queue", at: [3, 1], cells: 32, row: 8, only: "after", widest: "100 waiting" },
      { id: "workers", title: "Workers", at: [4, 1], cells: Inline.WORKERS.max, row: 8, only: "after" },
      { id: "target", title: target, at: [5, 1] },
    ];
    this.edges = {
      before: [["source", "service"], ["service", "target"]],
      after: [["source", "service"], ["service", "queue"], ["queue", "workers"], ["workers", "target"]],
    };
    this.designs = {
      before: "The service does the slow work before it replies.",
      after: "The service replies at once. Workers do the slow work from a queue.",
    };
    this.control = { label: "Load", min: 0.5, max: 3, step: 0.25, value: 2, text: times };
    this.action = { label: `Stop ${named(target)}`, during: "Stopped for 6 seconds", seconds: 6 };
  }

  begin() {
    this.slots = new Slots(Inline.SLOTS);
    this.line = [];
    this.jobs = [];
    this.workers = new Slots(Inline.WORKERS.min);
    this.waits = new Recent(this.flow, 5);
    this.failures = new Recent(this.flow, 5);
    this.arrive();
    if (this.fixed) {
      this.flow.every(1, () => {
        scale(this.workers, this.jobs.length, Inline.WORKERS);
        this.dispatch();
      });
    }
  }

  arrive() {
    this.flow.after(this.flow.gap(4 * this.control.value), () => {
      this.flow.travel("source", "service", () => this.receive({ at: this.flow.now }));
      this.arrive();
    });
  }

  receive(request) {
    if (this.fixed) {
      const slot = this.slots.take(request);
      this.flow.after(this.flow.between(0.03, 0.06), () => {
        this.slots.release(slot);
        this.reply(request, true);
        this.flow.travel("service", "queue", () => {
          this.jobs.push(request);
          this.dispatch();
        });
      });
    } else if (!this.handle(request)) {
      if (this.line.length < Inline.LINE) this.line.push(request);
      else this.reply(request, false);
    }
  }

  handle(request) {
    const slot = this.slots.take(request);
    if (slot < 0) return false;
    this.callTarget("service", (ok) => {
      this.slots.release(slot);
      this.reply(request, ok);
      if (this.line.length) this.handle(this.line.shift());
    });
    return true;
  }

  dispatch() {
    while (this.jobs.length) {
      const job = this.jobs[0];
      const slot = this.workers.take(job);
      if (slot < 0) return;
      this.jobs.shift();
      this.flow.travel("queue", "workers", () => {
        this.callTarget("workers", (ok) => {
          this.workers.release(slot);
          if (!ok) this.jobs.unshift(job);
          this.dispatch();
        });
      }, { seconds: 0.3 });
    }
  }

  /** One slow round trip. If the target is down, it fails after a wait. */
  callTarget(from, done) {
    const started = this.flow.now;
    this.flow.travel(from, "target", () => {
      this.flow.after(this.flow.between(0.25, 0.55), () => {
        if (this.outage) this.flow.after(Math.max(0, started + PATIENCE - this.flow.now), () => done(false));
        else this.flow.travel("target", from, () => done(true), { look: "reply", seconds: 0.25 });
      });
    }, { seconds: 0.25 });
  }

  reply(request, ok) {
    this.failures.add(!ok);
    if (ok) this.waits.add(this.flow.now - request.at);
    this.flow.travel("service", "source", undefined, { look: ok ? "reply" : "bad" });
  }

  act() {
    this.startOutage(this.action.seconds);
  }

  look(id) {
    switch (id) {
      case "service": {
        if (this.fixed) return { cells: this.slots.cells(), note: "Replies at once" };
        const { busy } = this.slots;
        return {
          cells: [...this.slots.cells(), ...lineCells(this.line.length, Inline.LINE).map((c) => c && "wait")],
          note: this.line.length ? `${busy} busy, ${this.line.length} waiting` : `${busy} of ${Inline.SLOTS} slots busy`,
          bad: this.line.length === Inline.LINE,
        };
      }
      case "queue":
        return { cells: lineCells(this.jobs.length, 32), note: `${whole(this.jobs.length)} waiting` };
      case "workers":
        return { cells: this.workers.cells(Inline.WORKERS.max), note: `${this.workers.size} running` };
      case "target":
        return { note: this.outage ? "Stopped" : "Running", bad: this.outage > 0 };
      default:
        return { note: `Send ${this.items}` };
    }
  }

  measure() {
    const wait = this.waits.percentile(0.95);
    const failed = this.failures.share;
    const waiting = this.fixed ? this.jobs.length : this.line.length;
    return [
      { label: "Response time (p95)", value: wait ? duration(wait) : "No replies", level: wait, bad: wait > 1.5 || !wait },
      { label: `${capital(this.items)} refused or failed`, value: percent(failed), level: failed, bad: failed > 0.005 },
      { label: this.fixed ? "Waiting in the queue" : "Waiting in line", value: whole(waiting), level: waiting, bad: !this.fixed && waiting === Inline.LINE },
    ];
  }

  explain() {
    if (this.fixed) {
      if (this.outage) return `The queue keeps every ${this.item} safe until the work can continue. Senders notice nothing.`;
      if (this.jobs.length > this.workers.size) {
        const { max } = Inline.WORKERS;
        return this.workers.size < max ? "The queue takes the peak while more workers start." : `All ${max} workers run now and work through the queue.`;
      }
      return "Every sender gets a reply at once. Workers do the slow part in the background.";
    }
    if (this.outage) return `Every ${this.item} fails after a ${PATIENCE}-second wait, and blocks a slot meanwhile.`;
    if (this.failures.share > 0.005) {
      if (this.line.length > Inline.LINE / 2) return `All ${Inline.SLOTS} slots are busy and the waiting line keeps filling up, so new ${this.items} are refused.`;
      return `Some ${this.items} failed a moment ago. Now there is room in the waiting line again.`;
    }
    if (this.line.length) return `All ${Inline.SLOTS} slots are busy, so new ${this.items} wait in line.`;
    return `Nothing waits in line at this moment, but the sender of each ${this.item} waits for the slow work.`;
  }
}

/** Jobs already wait in a backlog, but too few workers handle them. */
class Backlog extends Model {
  static MAX = 12;
  warmUp = { before: 45, after: 14 };

  constructor({ item = "job", source = "New jobs", service = "Worker", target = "Database", workers = 3 }) {
    super();
    this.item = item;
    this.items = plural(item);
    this.team = Math.min(Math.max(Math.round(workers), 1), 6);
    this.work = this.team === 1 ? 0.35 : 0.8;
    this.nodes = [
      { id: "source", title: source, at: [1, 1] },
      { id: "queue", title: `Waiting ${this.items}`, at: [2, 1], cells: 32, row: 8, widest: "32 shown, 1,000 more" },
      { id: "workers", title: capital(plural(service)), at: [3, 1], cells: Backlog.MAX, row: 6, widest: "12 running" },
      { id: "target", title: target, at: [4, 1] },
    ];
    const path = [["source", "queue"], ["queue", "workers"], ["workers", "target"]];
    this.edges = { before: path, after: path };
    const crew = this.team === 1 ? "One worker takes" : `${this.team} workers take`;
    this.designs = {
      before: `${crew} every ${item}. One that crashes loses its work.`,
      after: `Workers start and stop with the load. A crash puts the ${item} back in the queue.`,
    };
    this.control = { label: "Load", min: 0.5, max: 3, step: 0.25, value: 1, text: times };
    this.action = { label: "Crash a worker", during: "Restarting the worker", seconds: 4 };
  }

  begin() {
    this.jobs = [];
    this.workers = new Slots(this.team);
    this.lost = 0;
    this.finished = new Recent(this.flow, 5);
    this.arrive();
    if (this.fixed) {
      this.flow.every(0.8, () => {
        scale(this.workers, this.jobs.length, { min: 2, max: Backlog.MAX });
        this.dispatch();
      });
    }
  }

  /** Jobs per second that the current team can handle. */
  get capacity() {
    return this.team / (this.work + 0.25);
  }
  /** A normal day already brings a quarter more than that. */
  get arriving() {
    return this.capacity * 1.25 * this.control.value;
  }

  arrive() {
    this.flow.after(this.flow.gap(this.arriving), () => {
      this.flow.travel("source", "queue", () => {
        this.jobs.push({ at: this.flow.now });
        this.dispatch();
      });
      this.arrive();
    });
  }

  dispatch() {
    while (this.jobs.length) {
      const job = this.jobs[0];
      const slot = this.workers.take(job);
      if (slot < 0) return;
      this.jobs.shift();
      job.slot = slot;
      const run = (job.run = {});
      const go = this.flow.between(0.7, 1.3) * this.work;
      this.flow.travel("queue", "workers", () => {
        this.flow.after(go, () => {
          if (job.run !== run) return; // this worker crashed meanwhile
          this.workers.release(slot);
          this.finished.add();
          this.flow.travel("workers", "target");
          this.dispatch();
        });
      }, { seconds: 0.25 });
    }
  }

  act() {
    const running = this.workers.items.filter((job) => job && !job.bad);
    const job = running[Math.floor(this.flow.random() * running.length)];
    const slot = job ? job.slot : 0;
    const crashed = { bad: true };
    if (job) job.run = null;
    this.workers.items[slot] = crashed;
    if (job && this.fixed) {
      this.flow.travel("workers", "queue", () => {
        this.jobs.unshift(job);
        this.dispatch();
      });
    } else if (job) {
      this.lost += 1;
      this.flow.travel("workers", "target", undefined, { look: "bad", until: 0.45 });
    }
    this.startOutage(this.action.seconds);
    this.flow.after(this.action.seconds, () => {
      if (this.workers.items[slot] === crashed) this.workers.release(slot);
      this.dispatch();
    });
  }

  get oldest() {
    return this.jobs.length ? this.flow.now - this.jobs[0].at : 0;
  }

  look(id) {
    switch (id) {
      case "queue": {
        const more = this.jobs.length - 32;
        return {
          cells: lineCells(this.jobs.length, 32),
          note: more > 0 ? `32 shown, ${whole(more)} more` : `${this.jobs.length} waiting`,
          bad: !this.fixed && this.jobs.length > 24,
        };
      }
      case "workers":
        return { cells: this.workers.cells(Backlog.MAX), note: `${this.workers.size} running`, bad: this.outage > 0 };
      case "target":
        return { note: "Receives the results" };
      default:
        return { note: `Adds ${this.items}` };
    }
  }

  measure() {
    const wait = this.oldest;
    return [
      { label: `${capital(this.items)} waiting`, value: whole(this.jobs.length), level: this.jobs.length, bad: this.jobs.length > 24 },
      { label: "Longest wait", value: duration(wait), level: wait, bad: wait > 8 },
      { label: `${capital(this.items)} lost in a crash`, value: whole(this.lost), level: this.lost, bad: this.lost > 0 },
    ];
  }

  explain() {
    const alone = this.team === 1;
    if (this.fixed) {
      if (this.outage) return `One worker crashed. Its ${this.item} went back to the queue, and another worker takes it.`;
      if (this.jobs.length > this.workers.size) {
        return this.workers.size < Backlog.MAX ? "More workers start until the queue is short again." : `All ${Backlog.MAX} workers run now and work through the queue.`;
      }
      return "The number of workers follows the load, so nothing waits for long.";
    }
    if (this.outage) return alone ? `The only worker crashed. Its ${this.item} is lost, and nothing runs until it is back.` : `A worker crashed and its ${this.item} is lost.`;
    const crew = alone ? "one worker" : `${this.team} workers`;
    if (this.arriving > this.capacity) return `${capital(this.items)} arrive faster than ${crew} can handle them, so the backlog keeps growing.`;
    if (this.jobs.length > 6) return `At this load ${crew} can keep up, so the backlog slowly gets shorter.`;
    return "The backlog stays short at this load.";
  }
}

/** Another system accepts only so many calls per second. */
class Limit extends Model {
  static PER_SECOND = 8;
  warmUp = { before: 11, after: 11 };

  constructor({ item = "call", source = "Clients", service = "Service", target = "External API", limit }) {
    super();
    this.item = item;
    this.items = plural(item);
    this.nodes = [
      { id: "source", title: source, at: [1, 1] },
      { id: "service", title: service, at: [2, 1], widest: "Puts them in a queue" },
      { id: "queue", title: "Queue", at: [3, 1], cells: 32, row: 8, only: "after" },
      { id: "target", title: target, at: [4, 1], cells: Limit.PER_SECOND, row: 8 },
    ];
    this.allowed = limit ? `Allows ${whole(limit)} per second` : "Allows a fixed number per second";
    this.edges = {
      before: [["source", "service"], ["service", "target"]],
      after: [["source", "service"], ["service", "queue"], ["queue", "target"]],
    };
    this.designs = {
      before: `Every ${item} is sent on as soon as it arrives.`,
      after: `${capital(this.items)} wait in a queue and leave it at the pace the limit allows.`,
    };
    this.control = { label: "Load", min: 0.5, max: 2, step: 0.1, value: 1, text: times };
    this.action = { label: "Send a burst", during: "Burst on its way", seconds: 2 };
  }

  begin() {
    this.jobs = [];
    this.accepted = new Recent(this.flow, 1);
    this.refused = new Recent(this.flow, 8);
    this.used = new Recent(this.flow, 8);
    this.arrive();
    if (this.fixed) this.flow.every(1.02 / Limit.PER_SECOND, () => this.release());
  }

  arrive() {
    // Quiet for six seconds, then two seconds at four times that rate.
    const burst = this.flow.now % 8 > 6;
    const rate = Limit.PER_SECOND * (burst ? 2 : 0.5) * this.control.value;
    this.flow.after(this.flow.gap(rate), () => {
      this.enter();
      this.arrive();
    });
  }

  enter() {
    this.flow.travel("source", "service", () => {
      const job = { at: this.flow.now };
      if (this.fixed) this.flow.travel("service", "queue", () => this.jobs.push(job), { seconds: 0.35 });
      else this.call("service");
    });
  }

  release() {
    if (!this.jobs.length) return;
    this.jobs.shift();
    this.call("queue");
  }

  call(from) {
    this.flow.travel(from, "target", () => {
      const ok = this.accepted.count < Limit.PER_SECOND;
      if (ok) {
        this.accepted.add();
        this.used.add();
      }
      this.refused.add(!ok);
      this.flow.travel("target", from, undefined, { look: ok ? "reply" : "bad" });
    });
  }

  act() {
    this.startOutage(this.action.seconds);
    for (let i = 0; i < 24; i++) this.flow.after(i * 0.05, () => this.enter());
  }

  look(id) {
    switch (id) {
      case "service":
        return { note: this.fixed ? "Puts them in a queue" : "Sends them on" };
      case "queue":
        return { cells: lineCells(this.jobs.length, 32), note: `${whole(this.jobs.length)} waiting` };
      case "target": {
        const used = this.accepted.count;
        return { cells: lineCells(used, Limit.PER_SECOND, "free"), note: this.allowed, bad: this.refused.share > 0.01 };
      }
      default:
        return { note: `Send ${this.items}` };
    }
  }

  measure() {
    const refused = this.refused.share;
    const used = Math.min(1, this.used.perSecond / Limit.PER_SECOND);
    const wait = this.jobs.length ? this.flow.now - this.jobs[0].at : 0;
    return [
      { label: "Refused with error 429", value: percent(refused), level: refused, bad: refused > 0.005 },
      { label: "Limit in use", value: percent(used), level: used, max: 1 },
      { label: "Wait before sending", value: this.fixed ? duration(wait) : "None", level: wait, warn: wait > 10 },
    ];
  }

  explain() {
    const over = this.control.value > 1.12;
    if (this.fixed) {
      if (over) return `More ${this.items} arrive than the limit allows. Nothing is refused, but the wait keeps growing: a queue cannot raise the limit.`;
      if (this.jobs.length > 6) return "The burst waits in the queue and leaves at a steady pace.";
      return `${capital(this.items)} leave at a pace the other side accepts, so nothing is refused.`;
    }
    if (over) return `More ${this.items} arrive than the limit allows, and the rest come back with error 429.`;
    if (this.refused.share > 0.005) return `Bursts go over the limit, so ${this.items} come back with error 429. Between bursts, part of the limit is unused.`;
    return "Nothing was refused in the last few seconds, but the next burst can go over the limit.";
  }
}

/** Adding workers uses up the database connections. */
class Connections extends Model {
  static CONNECTIONS = 6;
  static MAX = 16;
  warmUp = { before: 24, after: 24 };

  constructor({ item = "job", source = "New jobs", service = "Workers", target = "Database" }) {
    super();
    this.item = item;
    this.items = plural(item);
    this.nodes = [
      { id: "source", title: source, at: [1, 1] },
      { id: "queue", title: `Waiting ${this.items}`, at: [2, 1], cells: 32, row: 8 },
      { id: "workers", title: service, at: [3, 1], cells: Connections.MAX, row: 8 },
      { id: "target", title: target, at: [4, 1], cells: Connections.CONNECTIONS, row: 6, widest: "6 of 6 connections in use" },
    ];
    const path = [["source", "queue"], ["queue", "workers"], ["workers", "target"]];
    this.edges = { before: path, after: path };
    this.designs = {
      before: "Workers are added whenever the queue grows. Each one opens its own connection.",
      after: "There are never more workers than the database has connections.",
    };
    this.control = { label: "Load", min: 0.5, max: 2, step: 0.1, value: 1.5, text: times };
    this.action = { label: "Send a burst", during: "Burst on its way", seconds: 2 };
  }

  begin() {
    this.jobs = [];
    this.workers = new Slots(4);
    this.refused = new Recent(this.flow, 6);
    this.finished = new Recent(this.flow, 6);
    this.arrive();
    const max = this.fixed ? Connections.CONNECTIONS : Connections.MAX;
    this.flow.every(0.8, () => {
      scale(this.workers, this.jobs.length, { min: 4, max });
      this.dispatch();
    });
  }

  arrive() {
    this.flow.after(this.flow.gap(3.3 * this.control.value), () => {
      this.enter();
      this.arrive();
    });
  }

  enter() {
    this.flow.travel("source", "queue", () => {
      this.jobs.push({});
      this.dispatch();
    });
  }

  dispatch() {
    while (this.jobs.length) {
      const job = { bad: false };
      const slot = this.workers.take(job);
      if (slot < 0) return;
      this.jobs.shift();
      this.flow.travel("queue", "workers", () => this.work(job, slot), { seconds: 0.25 });
    }
  }

  work(job, slot) {
    const done = () => {
      this.workers.release(slot);
      this.dispatch();
    };
    // A worker keeps its connection while it runs, so only the first ones to
    // start have one. The others fail on every job they pick up.
    const connected = slot < Connections.CONNECTIONS;
    this.flow.travel("workers", "target", () => {
      this.refused.add(!connected);
      if (!connected) {
        job.bad = true;
        this.flow.travel("target", "workers", () => this.jobs.push({}), { look: "bad", seconds: 0.25 });
        this.flow.after(1, done);
        return;
      }
      this.flow.after(this.flow.between(0.35, 0.55), () => {
        this.finished.add();
        this.flow.travel("target", "workers", done, { look: "reply", seconds: 0.2 });
      });
    }, { seconds: 0.2 });
  }

  act() {
    this.startOutage(this.action.seconds);
    for (let i = 0; i < 30; i++) this.flow.after(i * 0.05, () => this.enter());
  }

  look(id) {
    switch (id) {
      case "queue":
        return { cells: lineCells(this.jobs.length, 32), note: `${whole(this.jobs.length)} waiting` };
      case "workers":
        return { cells: this.workers.cells(Connections.MAX), note: `${this.workers.size} running` };
      case "target": {
        const open = Math.min(this.workers.size, Connections.CONNECTIONS);
        return {
          cells: lineCells(open, Connections.CONNECTIONS, "free"),
          note: `${open} of ${Connections.CONNECTIONS} connections in use`,
          bad: this.refused.share > 0.02,
        };
      }
      default:
        return { note: `Send ${this.items}` };
    }
  }

  measure() {
    const refused = this.refused.share;
    const finished = this.finished.perSecond;
    return [
      { label: "Failed: no connection left", value: percent(refused), level: refused, bad: refused > 0.02 },
      { label: `${capital(this.items)} finished per second`, value: finished.toFixed(1), level: finished },
      { label: "Workers running", value: whole(this.workers.size), level: this.workers.size, limit: Connections.CONNECTIONS, bad: this.workers.size > Connections.CONNECTIONS },
    ];
  }

  explain() {
    if (this.fixed) {
      if (this.control.value > 1.6) return `More ${this.items} arrive than the database can finish. Nothing fails, but the queue keeps growing.`;
      if (this.jobs.length > 10) return "The queue is longer for a while, but nothing fails and the database works at full speed.";
      return "Every worker has a connection, so no work is wasted on failed attempts.";
    }
    if (this.workers.size <= Connections.CONNECTIONS) return "Every worker has a connection at this moment. When the queue grows, more workers start.";
    if (this.refused.share > 0.02) return `The database allows ${Connections.CONNECTIONS} connections. The extra workers do not finish more ${this.items}: they fail, and the ${this.items} go back to the queue.`;
    return "There are now more workers than connections.";
  }
}

const variants = { inline: Inline, backlog: Backlog, limit: Limit, connections: Connections };

export function create(config) {
  return new variants[config.variant](config);
}
