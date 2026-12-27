// How a challenge file is taken apart, rendered and checked. Most cases here
// have come up in a generated file. The real files are not used on purpose: an
// odd one must never stop the site from being published.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseChallenge, sections, withoutBoilerplate } from "../lib/challenges.mjs";
import { checkChallenge } from "../lib/check.mjs";
import { cleanDetails, loadDetails } from "../lib/details.mjs";
import { quoteLabels } from "../lib/diagrams.mjs";
import { render } from "../lib/markdown.mjs";
import { minutes, shorten } from "../lib/text.mjs";

const FENCE = "```";

const question = (deliverables, further = "What breaks at ten times the load?") => `# 2026-01-05 — PostgreSQL

*A generated line that the page does not need.*

---

## Scenario

Your team maintains a critical backend service that stores orders. The \`orders\` table has 50 million rows.

## Constraints

- The API is public.

## Deliverables

${deliverables}

## Going further

${further}`;

const TWO = `1. **Index design:** write the DDL for the new index.
2. **Query rewrite:** change the slow query.`;

const challenge = (deliverables, answer) =>
  parseChallenge("2026-01-05", answer === undefined ? question(deliverables) : `${question(deliverables)}\n\n---\n\n## Worked answer\n\n${answer}`);

const GOOD_DETAILS = {
  title: "Orders page is slow",
  summary: "One query reads the whole table.",
  difficulty: "moderate",
  tags: ["indexing"],
  figures: [{ value: "50M", label: "rows" }],
  model: { kind: "index", variant: "filter", table: "orders", rows: 5e7 },
};

describe("sections", () => {
  it("ignores headings inside code and drops rules between sections", () => {
    const found = sections(`intro\n\n## One\n\n${FENCE}bash\n## not a heading\n${FENCE}\n\n---\n\n## Two ##\n\ntext`, 2);
    assert.deepEqual(found.map((s) => s.title), ["", "One", "Two"]);
    assert.match(found[1].body, /## not a heading/);
    assert.doesNotMatch(found[1].body, /---/);
  });
});

describe("a challenge", () => {
  it("keeps the question apart from the answer", () => {
    const c = challenge(TWO, "### 1. Index design\n\nA covering index.\n\n### 2. Query rewrite\n\nA keyset.");
    assert.equal(c.topic, "PostgreSQL");
    assert.equal(c.topicSlug, "postgresql");
    assert.deepEqual(c.problem.map((part) => part.title), ["Scenario", "Constraints"]);
    assert.doesNotMatch(c.question, /covering index|generated line/);
    assert.deepEqual(c.deliverables.items.map((item) => [item.number, item.name, item.body]), [
      [1, "Index design", "Write the DDL for the new index."],
      [2, "Query rewrite", "Change the slow query."],
    ]);
  });

  it("finds each answer by its number, in any order", () => {
    const c = challenge(TWO, "### 2. Query rewrite\n\nB\n\n### Deliverable 1: Index design\n\nA\n\n### 1) More on the index\n\nC\n\n### What breaks first\n\nD\n\n### Going further\n\nE");
    assert.deepEqual(c.deliverables.items.map((item) => item.answer.map((part) => part.body)), [["A", "C"], ["B"]]);
    assert.deepEqual(c.more, [{ title: "What breaks first", body: "D" }]);
    assert.equal(c.further.answer, "E");
  });

  it("marks a deliverable that the answer leaves out", () => {
    const c = challenge(TWO, "### 1. Index design\n\nA");
    assert.deepEqual(c.deliverables.items[1].answer, []);
  });

  it("pairs headings without numbers by order, but only if they fit", () => {
    const fits = challenge(TWO, "### The index\n\nA\n\n### The query\n\nB");
    assert.deepEqual(fits.deliverables.items.map((item) => item.answer[0].body), ["A", "B"]);

    const unclear = challenge(TWO, "### Overview\n\nA\n\n### Monitoring\n\nB");
    assert.deepEqual(unclear.deliverables.items.map((item) => item.answer), [null, null]);
    assert.equal(unclear.more.length, 2);
  });

  it("reads answers that stand below one extra heading", () => {
    const c = challenge(TWO, "### Deliverables\n\n#### 1. Index design\n\nA\n\n#### 2. Query rewrite\n\nB");
    assert.deepEqual(c.deliverables.items.map((item) => item.answer[0].body), ["A", "B"]);
  });

  it("never names a deliverable after its solution", () => {
    const spoiler = challenge("1. Make the list fast for every customer of the shop and explain your choice.", "### 1. Partial covering index\n\nA");
    assert.doesNotMatch(spoiler.deliverables.items[0].name, /covering/i);
    const neutral = challenge("1. Write down how orders are stored, and why you store them like that.", "### 1. Data model for orders\n\nA");
    assert.equal(neutral.deliverables.items[0].name, "Data model for orders");
  });

  it("keeps code and lists inside a deliverable", () => {
    const c = challenge(`1. **Query rewrite:** start from this.\n\n   ${FENCE}sql\n   SELECT 1;\n   ${FENCE}\n\n   - keep the order\n2. **Index design:** add one.`);
    assert.equal(c.deliverables.items.length, 2);
    assert.equal(c.deliverables.items[0].body, `Start from this.\n\n${FENCE}sql\nSELECT 1;\n${FENCE}\n\n- keep the order`);
  });

  it("works without an answer and with Windows line endings", () => {
    const c = parseChallenge("2026-01-05", question(TWO).replaceAll("\n", "\r\n"));
    assert.equal(c.answer, "");
    assert.deepEqual(c.deliverables.items.map((item) => item.answer), [null, null]);
  });

  it("refuses a file without the expected title", () => {
    assert.throws(() => parseChallenge("2026-01-05", "The model is overloaded. Please try again."), /2026-01-05/);
  });

  it("skips the words that start nearly every scenario", () => {
    assert.equal(withoutBoilerplate("Your team maintains a critical backend service for orders."), "Orders.");
    assert.equal(withoutBoilerplate("Checkout is slow."), "Checkout is slow.");
  });
});

describe("the details file", () => {
  const inFolder = (files, run) => {
    const folder = mkdtempSync(join(tmpdir(), "labs-"));
    mkdirSync(join(folder, "meta"));
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, "meta", name), text);
    try {
      return run(folder);
    } finally {
      rmSync(folder, { recursive: true });
    }
  };

  it("passes when it is correct", () => {
    const { details, problems } = cleanDetails(GOOD_DETAILS);
    assert.deepEqual(problems, []);
    assert.deepEqual(details, GOOD_DETAILS);
  });

  it("loses only the parts that are wrong", () => {
    const { details, problems } = cleanDetails({
      ...GOOD_DETAILS,
      difficulty: "constructor",
      tags: ["indexing", "toString", 7],
      figures: [{ value: "50M" }, { value: "2 s", label: "response time" }],
      model: { kind: "queue", variant: "teleport" },
    });
    assert.equal(details.title, GOOD_DETAILS.title);
    assert.equal(details.difficulty, undefined);
    assert.deepEqual(details.tags, ["indexing"]);
    assert.deepEqual(details.figures, [{ value: "2 s", label: "response time" }]);
    assert.equal(details.model, null);
    assert.equal(problems.length, 5);
  });

  it("drops numbers and labels that a live model cannot use", () => {
    const { details } = cleanDetails({ ...GOOD_DETAILS, model: { kind: "index", variant: "filter", table: { a: 1 }, rows: "many", reads: -5, colour: "red" } });
    assert.deepEqual(details.model, { kind: "index", variant: "filter" });
  });

  it("may be missing or broken: the title then comes from the text", () => {
    const c = challenge(TWO);
    for (const [files, problem] of [[{}, /no details file/], [{ "2026-01-05.json": "{" }, /not valid JSON/], [{ "2026-01-05.json": "[]" }, /no title/]]) {
      const details = inFolder(files, (folder) => loadDetails(folder, c));
      assert.equal(details.title, "Stores orders");
      assert.match(details.summary, /50 million rows/);
      assert.match(details.problems.join(), problem);
    }
  });
});

describe("rendering", () => {
  const html = (text, problems) => render(text, "p", 2, problems);

  it("shows HTML from the text instead of running it", async () => {
    const page = await html('<script>alert(1)</script>\n\n<img src=x onerror="alert(1)">\n\n[a](javascript:alert(1))\n\n`<b>`');
    assert.doesNotMatch(page, /<script|<img|<b>|href="javascript/i);
    assert.match(page, /&lt;script&gt;/);
  });

  it("gives headings the right level and an id of their own", async () => {
    const page = await html("#### Step\n\n###### Detail\n\n#### Step");
    assert.deepEqual([...page.matchAll(/<h(\d) id="([^"]+)"/g)].map((m) => [m[1], m[2]]), [["3", "p-step"], ["4", "p-detail"], ["3", "p-step-1"]]);
  });

  it("tells formulas from prices", async () => {
    assert.match(await html("It takes $O(\\log n)$ steps."), /<math/);
    assert.match(await html("$$x = \\frac{50,000}{2}$$"), /<math[^>]*display="block"/);
    for (const text of ["It costs $5 a day and $10 a week.", "From $5 to $10.", "Set $HOME and $PATH."]) {
      assert.doesNotMatch(await html(text), /<math/, text);
    }
  });

  it("shows the source of a formula that has an error, and reports it", async () => {
    const problems = [];
    assert.match(await html("$\\frac{1}{$", problems), /<code>/);
    assert.deepEqual(problems, ["a formula cannot be set"]);
  });

  it("draws diagrams, even without the quotes that Mermaid asks for", async () => {
    const problems = [];
    const page = await html(`${FENCE}mermaid\ngraph TD\n  A[Queue (Kafka)] -->|p99 (ms)| B[(Database)]\n  B --> C[\`orders\`]\n  style A fill:#f00\n${FENCE}`, problems);
    assert.deepEqual(problems, []);
    assert.match(page, /<figure class="diagram" data-flow>/);
    assert.match(page, /<svg/);
    assert.match(page, /Queue \(Kafka\)/);
    assert.doesNotMatch(page, /`|#f00/);
  });

  it("leaves labels alone that are already right", () => {
    for (const line of ['A["Queue (Kafka)"]', "B[(Database)]", "C[/Input/]", "D[Plain]"]) {
      assert.equal(quoteLabels(`graph TD\n  ${line}`), `graph TD\n  ${line}`);
    }
    const sequence = "sequenceDiagram\n  A->>B: call [retry (3)]";
    assert.equal(quoteLabels(sequence), sequence);
  });

  it("shows the source of a diagram that has an error, and reports where", async () => {
    const problems = [];
    const page = await html(`${FENCE}mermaid\ngraph TD\n  A[Queue --> <b>\n${FENCE}`, problems);
    assert.match(page, /class="diagram broken"/);
    assert.match(page, /&lt;b&gt;/);
    assert.match(problems[0], /^a diagram cannot be drawn \(.+\)$/);
  });

  it("refuses a diagram with something in it that could run", async () => {
    const problems = [];
    const page = await html(`${FENCE}mermaid\nsequenceDiagram\n  A->>B: <img src=x onerror=alert(1)>\n${FENCE}`, problems);
    assert.doesNotMatch(page, /<svg|<img/);
    assert.deepEqual(problems, ["a diagram cannot be drawn (it contains something that could run)"]);
  });

  it("highlights code, and shows code in an unknown language as it is", async () => {
    assert.match(await html(`${FENCE}sql\nSELECT 1;\n${FENCE}`), /data-language="SQL".*hljs-keyword/s);
    assert.match(await html(`${FENCE}brainfuck2\na < b\n${FENCE}`), /<code>a &lt; b\n<\/code>/);
    assert.match(await html(`${FENCE}\n┌──┐\n│ A│\n└──┘\n${FENCE}`), /<figure class="diagram text">/);
  });
});

describe("text", () => {
  it("shortens at a word", () => assert.equal(shorten("one two three", 9), "one two…"));
  it("counts code as slower to read", () => {
    assert.equal(minutes(""), 1);
    assert.equal(minutes("word ".repeat(660)), 3);
    assert.equal(minutes(`${FENCE}\n${"line\n".repeat(120)}${FENCE}`), 3);
  });
});

describe("the check for pull requests", () => {
  const FULL = "### 1. Index design\n\nA\n\n### 2. Query rewrite\n\nB\n\n### Going further\n\nC";
  const check = (c, raw = GOOD_DETAILS) => checkChallenge({ ...c, details: { problems: cleanDetails(raw).problems } });

  it("finds nothing in a complete challenge", async () => {
    assert.deepEqual(await check(challenge(TWO, FULL)), []);
  });

  it("names everything that would look wrong", async () => {
    const found = async (c) => (await check(c)).join("\n");
    assert.equal(await found(challenge(TWO)), "There is no answer yet.");
    assert.match(await found(challenge(TWO, FULL.replace("### 2. Query rewrite", ""))), /^Deliverable 2 has no part in the answer\.$/);
    assert.match(await found(challenge(TWO, "### Overview\n\nA\n\n### Monitoring\n\nB")), /headings of the answer do not match/);
    assert.match(await found(challenge("Write a design.", FULL)), /no numbered list of deliverables/);
    assert.match(await found(challenge(TWO, FULL.replace("### Going further\n\nC", ""))), /"Going further" question is not answered/);
    assert.match(await found(challenge(TWO, `${FULL}\n\n${FENCE}sql\nSELECT 1;`)), /code block in the answer is never closed/);
    assert.match(await found(challenge(TWO, `${FULL}\n\n${FENCE}mermaid\ngraph TD\n A[(\n${FENCE}`)), /In the answer, a diagram cannot be drawn/);
  });

  it("shows generated text only as code, because an @name would notify somebody", async () => {
    const name = "@somebody";
    const c = challenge(`1. ${name}\n2. ${name}`, `### 1. ${name}\n\n${FENCE}mermaid\ngraph TD\n ${name}[(\n${FENCE}\n\n$\\frac{${name}$\n\n${FENCE}\n${name}`);
    const found = await check(c, { ...GOOD_DETAILS, tags: [`\`${name}\`\n\nfixes #1`], difficulty: name });
    assert.ok(found.length >= 5);
    assert.ok(found.some((line) => line.includes(name)));
    for (const line of found) {
      assert.doesNotMatch(line, /\n/);
      assert.doesNotMatch(line.replace(/`[^`]*`/g, ""), /[@#]/);
    }
  });
});
