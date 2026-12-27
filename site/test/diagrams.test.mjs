// The order in which "Play the flow" sends a request through a diagram.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { numberOf, stepsOf } from "../static/steps.js";

/** "A>B 1. text" for each arrow, to and from the form that a diagram has. */
const arrows = (...list) => list.map((line) => {
  const [, from, to, text] = line.match(/^(\w+)>(\w+) ?(.*)$/);
  return { from, to, text };
});
const order = (...list) => stepsOf(arrows(...list)).map((step) => step.map(({ from, to }) => `${from}>${to}`).join(" "));

describe("the steps of a diagram", () => {
  it("follow the arrows from where nothing leads to", () => {
    assert.deepEqual(order("client>api", "api>cache", "api>db", "cache>client2"), ["client>api", "api>cache api>db", "cache>client2"]);
  });

  it("start at the first arrow when everything is a circle", () => {
    assert.deepEqual(order("a>b", "b>c", "c>a"), ["a>b", "b>c", "c>a"]);
  });

  it("play each arrow once, also in parts that nothing points to", () => {
    const list = ["a>b", "b>a", "a>a", "x>y", "y>x", "b>c"];
    assert.deepEqual(order(...list).join(" ").split(" ").sort(), [...list].sort());
  });

  it("follow the numbers of the author", () => {
    assert.deepEqual(order("app>api 1. GET", "api>db 2. Query", "db>api 3. Rows", "api>app 4. Reply", "app>cdn 5. Download"), ["app>api", "api>db", "db>api", "api>app", "app>cdn"]);
  });

  it("play arrows without a number on the way to the next number", () => {
    assert.deepEqual(
      order("user>web", "web>api", "api>queue 1. Enqueue", "api>web 2. Reply", "queue>worker", "worker>db 3. Write", "worker>logs"),
      ["user>web", "web>api", "api>queue", "api>web", "queue>worker", "worker>db", "worker>logs"],
    );
  });

  it("keep to the arrows when only a few have a number, but in the right order", () => {
    assert.deepEqual(
      order("app>api Open", "api>db 2. Metrics", "api>search 1. IDs", "api>app Page", "db>api Rows", "search>api Found", "job>db Refresh", "job>search Refresh"),
      ["app>api job>db job>search", "api>search", "api>db", "api>app db>api search>api"].flatMap((step) => step),
    );
  });

  it("know a number when they see one", () => {
    const numbers = (...texts) => texts.map((text) => numberOf({ text }));
    assert.deepEqual(numbers("1. Send", "(2) Store", "3) Read", "Step 4: Reply", "10."), [1, 2, 3, 4, 10]);
    assert.ok(numberOf({ text: "2a. Hit" }) < numberOf({ text: "2b. Miss" }) && numberOf({ text: "2b. Miss" }) < 3);
    assert.deepEqual(numbers("", "200 OK", "2.5 MB/s", "p99", "HTTP 1.1", "5 min"), [null, null, null, null, null, null]);
  });
});
