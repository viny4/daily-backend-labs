// The same message, sent more than once.
import { Model, Recent, Slots, capital, lineCells, named, percent, plural, times, whole } from "./core.js";

/** A reply gets lost, so the sender repeats an event that was already handled. */
class Duplicate extends Model {
  static SHOWN = 20;
  static PATIENCE = 2.4;
  warmUp = { before: 16, after: 16 };

  constructor({ item = "event", source = "Sender", service = "Handler", target = "Database" }) {
    super();
    this.item = item;
    this.items = plural(item);
    this.nodes = [
      { id: "source", title: source, at: [1, 1], tall: true },
      { id: "service", title: service, at: [2, 1], tall: true, widest: "Applies what arrives" },
      { id: "cache", title: "IDs already handled", at: [3, 1], cells: Duplicate.SHOWN, row: 10, only: "after", widest: "1,000 IDs stored" },
      { id: "target", title: target, at: [3, 2], cells: Duplicate.SHOWN, row: 10, large: true },
    ];
    this.edges = {
      before: [["source", "service"], ["service", "target"]],
      after: [["source", "service"], ["service", "cache"], ["service", "target"]],
    };
    this.designs = {
      before: `The handler applies every ${item} it receives.`,
      after: `The handler stores the ID of each ${item} with the change, and skips an ID it has seen.`,
    };
    this.control = { label: "Replies lost", min: 0, max: 0.6, step: 0.05, value: 0.2, text: percent };
    this.action = { label: "Cut the network", during: "All replies are lost", seconds: 3 };
  }

  begin() {
    this.sent = 0;
    this.repeats = 0;
    this.stored = 0; // events applied at least once
    this.twice = 0; // events applied more than once
    this.recent = []; // the last events applied, oldest first
    this.arrive();
  }

  arrive() {
    this.flow.after(this.flow.gap(2.4), () => {
      const event = { applied: 0, received: 0, answered: false };
      this.sent += 1;
      this.send(event);
      this.arrive();
    });
  }

  send(event) {
    this.flow.travel("source", "service", () => this.receive(event), { look: event.received ? "again" : "" });
    this.flow.after(Duplicate.PATIENCE + this.flow.between(0, 0.4), () => {
      if (!event.answered) this.send(event);
    });
  }

  receive(event) {
    event.received += 1;
    if (event.received > 1) this.repeats += 1;
    const look = event.received > 1 ? "again" : "";
    if (!this.fixed) return this.apply(event, look);
    this.flow.travel("service", "cache", () => {
      const seen = event.applied > 0;
      this.flow.travel("cache", "service", () => (seen ? this.reply(event) : this.apply(event, look)), {
        look: "reply",
        seconds: 0.2,
      });
    }, { look, seconds: 0.2 });
  }

  apply(event, look) {
    this.flow.travel("service", "target", () => {
      event.applied += 1;
      if (event.applied === 2) this.twice += 1;
      if (event.applied === 1) {
        this.stored += 1;
        this.recent.push(event);
        if (this.recent.length > Duplicate.SHOWN) this.recent.shift();
      }
      this.flow.travel("target", "service", () => this.reply(event), { look: "reply", seconds: 0.25 });
    }, { look, seconds: 0.25 });
  }

  reply(event) {
    const lost = this.outage > 0 || this.flow.random() < this.control.value;
    this.flow.travel("service", "source", () => {
      if (!lost) event.answered = true;
    }, lost ? { look: "bad", until: 0.55 } : { look: "reply" });
  }

  act() {
    this.startOutage(this.action.seconds);
  }

  look(id) {
    const { recent } = this;
    switch (id) {
      case "cache":
        return { cells: lineCells(recent.length, Duplicate.SHOWN), note: `${whole(this.stored)} IDs stored` };
      case "target":
        return {
          cells: Array.from({ length: Duplicate.SHOWN }, (_, i) => {
            const applied = recent[i]?.applied ?? 0;
            return applied > 1 ? `bad ${applied}×` : applied ? "on" : "";
          }),
          note: `The last ${Duplicate.SHOWN} changes`,
          bad: recent.some((event) => event.applied > 1),
        };
      case "service":
        return { note: this.fixed ? "Checks the ID first" : "Applies what arrives" };
      default:
        return { note: "Repeats if no reply comes" };
    }
  }

  measure() {
    const { sent, repeats, twice } = this;
    return [
      { label: `${capital(this.items)} sent`, value: whole(sent), level: sent },
      { label: "Repeated by the sender", value: whole(repeats), level: repeats },
      { label: "Applied more than once", value: whole(twice), level: twice, bad: twice > 0 },
    ];
  }

  explain() {
    if (this.fixed) {
      if (this.repeats) return `Repeated ${this.items} still arrive, but the handler knows their IDs and only repeats the reply.`;
      return `Each ${this.item} is stored with its ID.`;
    }
    if (this.twice) return `The change was made, but the reply got lost. The sender tries again, and the same ${this.item} is applied twice.`;
    return `No ${this.item} has been repeated yet.`;
  }
}

/** Immediate retries keep an overloaded database down after an outage. */
class Storm extends Model {
  static WORKERS = 40;
  static SLOTS = 4;
  static LINE = 28;
  static PATIENCE = 1; // seconds a worker waits for an answer
  static AT_ONCE = 7; // calls allowed at the same time in the fixed design
  warmUp = { before: 19, after: 13 };

  constructor({ item = "job", source = "Queue", service = "Workers", target = "Database" }) {
    super();
    this.item = item;
    this.items = plural(item);
    this.target = target;
    this.nodes = [
      { id: "source", title: source, at: [1, 1], widest: "1,000 waiting" },
      { id: "workers", title: service, at: [2, 1], cells: Storm.WORKERS, row: 10, widest: "40 trying again" },
      { id: "target", title: target, at: [3, 1], cells: Storm.SLOTS + Storm.LINE, row: 8, widest: "4 running, 28 waiting" },
    ];
    const path = [["source", "workers"], ["workers", "target"]];
    this.edges = { before: path, after: path };
    this.designs = {
      before: "A worker that gets no answer tries again at once.",
      after: `Only ${Storm.AT_ONCE} calls run at once. After each failure a worker waits longer, plus a random time.`,
    };
    this.control = { label: "Load", min: 0.5, max: 1.25, step: 0.05, value: 1, text: times };
    this.action = { label: `Stop ${named(target)}`, during: "Stopped for 4 seconds", seconds: 4 };
  }

  begin() {
    this.jobs = [];
    this.workers = new Slots(Storm.WORKERS);
    this.slots = new Slots(Storm.SLOTS);
    this.line = [];
    this.calls = 0; // running at this moment
    this.turns = []; // jobs that wait until a call may start
    this.attempts = new Recent(this.flow, 3);
    this.finished = new Recent(this.flow, 3);
    this.arrive();
    // Opens with the end of an outage, the moment that matters here.
    this.flow.after(7, () => this.act());
  }

  arrive() {
    this.flow.after(this.flow.gap(4.6 * this.control.value), () => {
      this.jobs.push({ tries: 0 });
      this.dispatch();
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
      this.flow.travel("source", "workers", () => this.attempt(job), { seconds: 0.3 });
    }
  }

  attempt(job) {
    if (this.fixed && this.calls >= Storm.AT_ONCE) return void this.turns.push(job);
    this.calls += 1;
    const call = { job, open: true };
    job.bad = false;
    this.attempts.add();
    this.flow.travel("workers", "target", () => {
      if (this.outage || this.line.length >= Storm.LINE) return this.refuse(call);
      this.line.push(call);
      this.serve();
    }, { seconds: 0.2, look: job.tries ? "again" : "" });
    this.flow.after(Storm.PATIENCE + 0.2, () => this.giveUp(call));
  }

  /** One call has ended, so the next one may start. */
  close(call) {
    call.open = false;
    this.calls -= 1;
    if (this.turns.length) this.attempt(this.turns.shift());
  }

  /** The database cannot know that a caller has already given up. */
  serve() {
    while (this.line.length && !this.outage) {
      const call = this.line[0];
      const slot = this.slots.take(call);
      if (slot < 0) return;
      this.line.shift();
      this.flow.after(this.flow.between(0.4, 0.6), () => {
        this.slots.release(slot);
        this.serve();
        if (!call.open || this.outage) return;
        this.close(call);
        this.finished.add();
        this.flow.travel("target", "workers", () => {
          this.workers.release(call.job.slot);
          this.dispatch();
        }, { look: "reply", seconds: 0.2 });
      });
    }
  }

  refuse(call) {
    this.flow.travel("target", "workers", () => this.giveUp(call), { look: "bad", seconds: 0.2 });
  }

  giveUp(call) {
    if (!call.open) return;
    this.close(call);
    const { job } = call;
    job.tries += 1;
    job.bad = true;
    const pause = this.fixed ? this.flow.random() * Math.min(8, 0.5 * 2 ** job.tries) : 0.05;
    this.flow.after(pause, () => this.attempt(job));
  }

  act() {
    this.startOutage(this.action.seconds);
    this.line = [];
    this.flow.after(this.action.seconds, () => this.serve());
  }

  look(id) {
    switch (id) {
      case "source":
        return { note: this.jobs.length ? `${whole(this.jobs.length)} waiting` : `Sends ${this.items}` };
      case "workers": {
        const again = this.workers.items.filter((job) => job?.tries).length;
        return { cells: this.workers.cells(), note: again ? `${again} trying again` : `${this.workers.busy} busy`, bad: again > 12 };
      }
      default:
        return {
          cells: [...this.slots.cells(), ...lineCells(this.line.length, Storm.LINE).map((c, i) => c && (this.line[i].open ? "wait" : "late"))],
          note: this.outage ? "Stopped" : `${this.slots.busy} running, ${this.line.length} waiting`,
          bad: this.outage > 0 || this.line.length > 12,
        };
    }
  }

  get unfinished() {
    return this.workers.busy + this.jobs.length;
  }
  get stuck() {
    return !this.outage && (this.unfinished > 10 || this.attempts.perSecond > 2.2 * Math.max(this.finished.perSecond, 1));
  }

  measure() {
    const attempts = this.attempts.perSecond;
    const finished = this.finished.perSecond;
    const { unfinished } = this;
    return [
      { label: "Calls to the database per second", value: whole(attempts), level: attempts, bad: attempts > 16 },
      { label: `${capital(this.items)} finished per second`, value: finished.toFixed(1), level: finished, bad: finished < 2 && unfinished > 10 },
      { label: `${capital(this.items)} not finished`, value: whole(unfinished), level: unfinished, bad: unfinished > 24 },
    ];
  }

  explain() {
    if (this.fixed) {
      if (this.outage) return `Only ${Storm.AT_ONCE} calls run at once, so far fewer calls arrive while the database is down.`;
      if (this.workers.busy > 9) return "The database is back. Every call now gets its answer in time, so no work is wasted.";
      return `Nothing has to be repeated now. Stop ${named(this.target)} to test it.`;
    }
    if (this.outage) return "The database is down, and every worker calls it again as fast as it can.";
    if (this.stuck) return `The database is running again, but it works on calls whose senders gave up after ${Storm.PATIENCE} second and called again. It cannot recover on its own.`;
    return "Everything looks healthy, until the next outage.";
  }
}

const variants = { duplicate: Duplicate, storm: Storm };

export function create(config) {
  return new variants[config.variant](config);
}
