// A slow query on a large table: how many pages it has to read.
//
// The numbers follow from three assumptions, shown next to the model: 80 rows
// fit on a page, a page is 8 KB, and an index page points to 300 others.
import { compact, randomFrom, whole } from "./core.js";

const ROWS_PER_PAGE = 80;
const PAGE_BYTES = 8192;
const FANOUT = 300;

export const levels = (rows) => Math.max(1, Math.ceil(Math.log(rows) / Math.log(FANOUT)));

export function bytes(n) {
  for (const [size, unit] of [[1024 ** 4, "TB"], [1024 ** 3, "GB"], [1024 ** 2, "MB"], [1024, "KB"]]) {
    if (n >= size) return `${Number((n / size).toPrecision(2))} ${unit}`;
  }
  return `${n} bytes`;
}

/** Base for both variants: a table that is read again and again. */
class Pages {
  stage = "pages";
  design = "before";
  action = null;

  constructor({ table = "the table", rows, returns = 100, reads }) {
    this.table = table;
    this.today = rows ?? 1e7;
    this.returns = returns;
    this.reads = reads;
    this.control = {
      label: "Rows in the table",
      min: 6,
      max: 9.3,
      step: 0.1,
      value: Math.min(9.3, Math.max(6, Math.log10(this.today))),
      text: (v) => (this.isToday ? compact(this.today) + (rows ? ", as in this problem" : "") : compact(10 ** v)),
    };
  }

  /** The slider cannot hit every number exactly, so its start keeps the real one. */
  get isToday() {
    return Math.abs(10 ** this.control.value / this.today - 1) < 0.02;
  }
  get rows() {
    return this.isToday ? this.today : 10 ** this.control.value;
  }
  get fixed() {
    return this.design === "after";
  }
  get pages() {
    return Math.ceil(this.rows / ROWS_PER_PAGE);
  }

  open(design = this.design) {
    this.design = design;
    this.random = randomFrom(11);
    this.time = 0;
    this.cycle = 0;
    this.next();
    // Opens in the middle of a query, so that the first frame already says something.
    this.advance(this.length * 0.55);
  }

  /** Where the rows of the next query are, as places between 0 and 1. */
  next() {
    this.start = this.time;
    this.cycle += 1;
    this.hits = Array.from({ length: 7 }, () => this.random()).sort((a, b) => a - b);
    this.path = this.random();
  }

  advance(seconds) {
    this.time += seconds;
    while (this.time - this.start >= this.length) {
      const over = this.time - this.start - this.length;
      this.time -= over;
      this.next();
      this.time += over;
    }
  }

  /** How far the current query is, 0 to 1. The end of a cycle is a pause. */
  get progress() {
    return Math.min(1, (this.time - this.start) / (this.length - this.pause));
  }

  get message() {
    return this.explain();
  }
}

/** The query reads far more rows than it returns. */
class Filter extends Pages {
  finds = true;
  constructor(config) {
    super(config);
    this.designs = {
      before: this.reads
        ? `An index finds ${compact(this.reads)} rows. All of them are read and sorted, and ${whole(this.returns)} are returned.`
        : "No index fits this query, so it reads the whole table.",
      after: `An index in the right order leads straight to the ${this.returns === 1 ? "row" : `${whole(this.returns)} rows`}.`,
    };
    this.titles = { top: "Index", none: "No index fits this query", bottom: `Table: ${this.table}` };
    this.pause = 0.5;
  }
  get length() {
    return this.fixed ? 1.7 : 4.8;
  }
  /** Every variant has a tree, except a full scan. */
  get hasTop() {
    return this.fixed || Boolean(this.reads);
  }

  rowsRead(rows, fixed = this.fixed) {
    if (fixed) return Math.min(this.returns, rows);
    return this.reads ? Math.min(this.reads, rows) : rows;
  }
  pagesRead(rows, fixed = this.fixed) {
    if (!fixed && !this.reads) return Math.ceil(rows / ROWS_PER_PAGE);
    const wanted = this.rowsRead(rows, fixed);
    return Math.min(levels(rows) + Math.floor(wanted / FANOUT) + wanted, Math.ceil(rows / ROWS_PER_PAGE));
  }

  readings() {
    const rows = this.rowsRead(this.rows);
    const pages = this.pagesRead(this.rows);
    return [
      { label: `Rows read to return ${whole(this.returns)}`, value: compact(rows), bad: rows > 20 * this.returns },
      { label: "Data read per query", value: bytes(pages * PAGE_BYTES), bad: pages > 5000 },
      { label: "Pages read as the table grows", value: compact(pages), curve: (r, fixed) => this.pagesRead(r, fixed) },
    ];
  }

  explain() {
    const some = this.returns === 1 ? "one row" : `${whole(this.returns)} rows`;
    if (this.fixed) return `The index leads straight to ${some}. The table can grow ten times, and a query still reads about the same.`;
    if (this.reads) return `The index only finds the right group of rows. Each of the ${compact(this.reads)} is on a different page and has to be read before the sort.`;
    return `The query reads every page to find ${some}, so each new row makes it slower.`;
  }
}

/** Every request adds up or joins many rows to get the same result. */
class Precompute extends Pages {
  writes = true;
  constructor(config) {
    super(config);
    this.titles = { top: config.summary ?? "Summary table", none: "No ready result", bottom: `Table: ${this.table}` };
    this.designs = {
      before: "Every request works out the result from the raw rows.",
      after: "Each new row updates a small, ready result. Requests read only that.",
    };
    this.pause = 0.5;
  }
  get length() {
    return this.fixed ? 1.5 : 4.8;
  }
  get hasTop() {
    return this.fixed;
  }
  rowsRead(rows, fixed = this.fixed) {
    if (fixed) return 1;
    return this.reads ? Math.min(this.reads, rows) : rows;
  }
  pagesRead(rows, fixed = this.fixed) {
    if (fixed) return 1;
    return this.reads ? Math.min(this.reads, Math.ceil(rows / ROWS_PER_PAGE)) : Math.ceil(rows / ROWS_PER_PAGE);
  }

  readings() {
    const rows = this.rowsRead(this.rows);
    const pages = this.pagesRead(this.rows);
    return [
      { label: "Data read per request", value: bytes(pages * PAGE_BYTES), bad: !this.fixed },
      { label: "Extra updates per new row", value: this.fixed ? "1" : "0" },
      { label: this.fixed ? "Results read per request" : "Rows read per request", value: compact(rows), bad: !this.fixed, curve: (r, fixed) => this.rowsRead(r, fixed) },
    ];
  }

  explain() {
    if (this.fixed) return "The work is done once, when a row is written. That makes each write a little more expensive, and every read cheap.";
    if (this.reads) return `Every request reads ${compact(this.reads)} rows from many places and combines them again.`;
    return "Every request goes through the raw rows again, even when almost nothing has changed.";
  }
}

const variants = { filter: Filter, precompute: Precompute };

export function create(config) {
  return new variants[config.variant](config);
}
