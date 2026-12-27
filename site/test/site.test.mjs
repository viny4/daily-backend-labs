// Builds a small site from a complete day, an unanswered one, one full of
// mistakes and one that cannot be read, then follows every link in it.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { build } from "../build.mjs";

const FENCE = "```";

const COMPLETE = `# 2026-01-05 — PostgreSQL

## Scenario

Your team maintains a critical backend service that stores orders. The \`orders\` table has 50 million rows.

## Deliverables

1. **Index design:** write the DDL.
2. **Query rewrite:** change the slow query.
3. **Rollout:** plan the change.

## Going further

What breaks first?

---

## Worked answer

### 1. Index design

A secret covering index.

${FENCE}mermaid
graph TD
  A[Client] --> B[(Database)]
${FENCE}

### 2. Query rewrite

| Before | After |
| --- | --- |
| $O(n)$ | $O(\\log n)$ |

### Costs

More disk.

### Going further

The writes.
`;

const UNANSWERED = `# 2026-01-06 — Redis and caching

## Scenario

A cache is empty.

## Deliverables

1. Fill it.
`;

const MISTAKES = `# 2026-02-01 — Distributed "systems" & <evil>more</evil>

## Scenario

<script>alert("scenario")</script> A queue & a <evil>worker</evil>.

## Deliverables

- no numbers here

## Worked answer

### Overview

<script>alert("answer")</script>

${FENCE}mermaid
graph TD
  A[Queue --> <img src=x onerror=alert(1)>
${FENCE}

${FENCE}sql
SELECT '</script><evil>';
`;

const DETAILS = {
  "2026-01-05": {
    title: "Orders page is slow",
    summary: "One query reads the whole table.",
    difficulty: "moderate",
    tags: ["indexing", "queues"],
    figures: [{ value: "50M", label: "rows" }, { value: "tens of millions", label: "orders" }],
    model: { kind: "index", variant: "filter", table: "orders", rows: 5e7 },
  },
  "2026-02-01": {
    title: 'A "queue" & <evil>workers</evil>',
    summary: "<script>alert('summary')</script>",
    difficulty: "impossible",
    tags: ["queues"],
    figures: [{ value: "<evil>", label: '"&' }],
    model: { kind: "queue", variant: "inline", item: "<evil>job", target: '"DB" & <evil>' },
  },
};

let root;
let out;
let days;
const warnings = [];
const pages = new Map();

before(async () => {
  root = mkdtempSync(join(tmpdir(), "labs-site-"));
  out = join(root, "dist");
  const challenges = join(root, "challenges");
  mkdirSync(join(challenges, "meta"), { recursive: true });
  const files = { "2026-01-05.md": COMPLETE, "2026-01-06.md": UNANSWERED, "2026-02-01.md": MISTAKES, "2026-02-02.md": "The model is overloaded.", "notes.md": "# Not a challenge" };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(challenges, name), text);
  for (const [date, details] of Object.entries(DETAILS)) writeFileSync(join(challenges, "meta", `${date}.json`), JSON.stringify(details));
  mkdirSync(join(out, "2025-01-01"), { recursive: true });
  writeFileSync(join(out, "2025-01-01/index.html"), "a day that no longer exists");

  days = await build(challenges, out, (warning) => warnings.push(warning));
  for (const path of ["index.html", "404.html", ...days.map((day) => `${day.date}/index.html`)]) pages.set(path, readFileSync(join(out, path), "utf8"));
});

after(() => rmSync(root, { recursive: true, force: true }));

const attributes = (html, name) => [...html.matchAll(new RegExp(`\\s${name}="([^"]*)"`, "g"))].map((match) => match[1]);

/** The file that a link leads to. A folder stands for the page in it. */
const fileOf = (path, link) => {
  const address = link.split(/[?#]/)[0];
  if (!address) return path;
  const file = join(dirname(path), address);
  return file.endsWith("/") ? join(file, "index.html") : file;
};

/** Fails with the text that was found, not with the whole page. */
const without = (html, pattern, path) => assert.equal(html.match(pattern)?.[0], undefined, path);

describe("the site", () => {
  it("has a page for each day it can read, and says what it skipped", () => {
    assert.deepEqual(days.map((day) => day.date), ["2026-02-01", "2026-01-06", "2026-01-05"]);
    assert.ok(warnings.some((warning) => warning.startsWith("skipped 2026-02-02.md")));
    assert.ok(warnings.includes("2026-01-06: no details file"));
    assert.ok(!existsSync(join(out, "2025-01-01")), "a page of an earlier build is still there");
  });

  it("has no broken link, and only relative ones, so it works below any address", () => {
    for (const [path, html] of pages) {
      for (const link of [...attributes(html, "href"), ...attributes(html, "src")]) {
        if (/^https:\/\/github\.com\//.test(link)) continue;
        // Only the page for unknown addresses is shown at any depth.
        if (path === "404.html") assert.match(link, /^[/#]/, `${path}: ${link}`);
        else assert.doesNotMatch(link, /^(\/|[a-z]+:)/i, `${path}: ${link}`);
        assert.doesNotMatch(link, /index\.html/, `${path}: ${link} would cost a redirect`);
        const target = fileOf(path, link);
        const id = link.split("#")[1];
        assert.ok(existsSync(join(out, target)), `${path}: ${link}`);
        if (id) assert.match(pages.get(target) ?? "", new RegExp(`\\sid="${id}"`), `${path}: ${link}`);
      }
    }
  });

  it("uses each id once", () => {
    for (const [path, html] of pages) {
      const ids = attributes(html, "id");
      assert.deepEqual(ids.filter((id, i) => ids.indexOf(id) !== i), [], path);
    }
  });

  it("never runs what a challenge contains", () => {
    for (const [path, html] of pages) {
      without(html, /<\/?evil|<script>alert|<img/, path);
      const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>(.*?)<\/script>/gs)].map((match) => match[1]);
      assert.deepEqual(inline, ['document.documentElement.classList.add("js")'], path);
      without(html.replace(/&lt;img.*?&gt;/g, ""), /\son\w+=/i, path);
    }
    assert.match(pages.get("2026-02-01/index.html"), /<h1>A &quot;queue&quot; &amp; &lt;evil&gt;workers&lt;\/evil&gt;<\/h1>/);
  });

  it("leaves no trace of a missing value", () => {
    for (const [path, html] of pages) without(html, /undefined|NaN|\[object|\bnull\b/, path);
  });

  it("gives the page of a complete day all its parts", () => {
    const html = pages.get("2026-01-05/index.html");
    assert.match(html, /<title>Orders page is slow \| /);
    assert.deepEqual([...html.matchAll(/data-part="([^"]+)"/g)].map((match) => match[1]), ["scenario", "deliverable-1", "deliverable-2", "deliverable-3", "going-further", "more"]);
    assert.match(html, /id="deliverable-1".*Index design.*<details class="answer">.*secret covering index.*id="deliverable-2"/s);
    assert.match(html, /id="deliverable-3".*no separate part for this one/s);
    assert.match(html, /<svg/);
    assert.match(html, /<math/);
    assert.match(html, /data-live="[^"]*&quot;index&quot;/);
    assert.match(html, /src="\.\.\/live\/panel\.js"/);
    assert.match(html, /src="\.\.\/diagrams\.js"/);
    assert.match(html, /class="long">tens of millions</);
    assert.match(html, /Similar problems.*2026-02-01/s);
  });

  it("keeps every answer closed until the reader opens it", () => {
    for (const [path, html] of pages) without(html, /<details[^>]*\sopen/, path);
    without(pages.get("index.html"), /secret covering index/);
    without(readFileSync(join(out, "search.json"), "utf8"), /secret covering index/);
  });

  it("still shows a day without an answer, and one without a list of deliverables", () => {
    const unanswered = pages.get("2026-01-06/index.html");
    assert.match(unanswered, /<h1>A cache is empty<\/h1>/);
    assert.match(unanswered, /has not been published yet/);
    without(unanswered, /data-live|<details/);
    const mistakes = pages.get("2026-02-01/index.html");
    assert.match(mistakes, /<h2>Worked answer<\/h2>/);
    assert.match(mistakes, /This diagram has an error/);
  });

  it("lists the days by month, with a filter for each topic and tag in use", () => {
    const html = pages.get("index.html");
    assert.deepEqual([...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map((match) => match[1]), ["February 2026", "January 2026"]);
    assert.match(html, /<option value="queues">Queues \(2\)<\/option>/);
    without(html, /<option value="webhooks">/);
    assert.equal(attributes(html, "value").filter((value) => ["postgresql", "redis-and-caching"].includes(value)).length, 2);
    assert.match(html, /href="2026-02-01\/">Open the newest problem/);
  });

  it("has a text to search in for each day", () => {
    const texts = JSON.parse(readFileSync(join(out, "search.json"), "utf8"));
    assert.deepEqual(Object.keys(texts).sort(), ["2026-01-05", "2026-01-06", "2026-02-01"]);
    assert.match(texts["2026-01-05"], /orders table has 50 million rows/);
  });

  it("copies the scripts, styles and fonts that the pages load", () => {
    for (const name of ["_headers", "style.css", "home.js", "problem.js", "live/core.js", "fonts/plex-sans.woff2", "fonts/LICENSE.txt"]) assert.ok(existsSync(join(out, name)), name);
    const css = readFileSync(join(out, "style.css"), "utf8");
    for (const [, file] of css.matchAll(/url\("?([^")]+)"?\)/g)) if (!file.startsWith("data:")) assert.ok(existsSync(join(out, file)), file);
  });

  it("does not touch the last build when there is nothing to publish", async () => {
    const empty = join(root, "empty");
    mkdirSync(empty);
    await assert.rejects(build(empty, out, () => {}), /no challenges found/);
    assert.ok(readdirSync(out).includes("index.html"));
  });
});
