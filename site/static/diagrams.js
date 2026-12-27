// Sends a request through a flow diagram, one arrow after the other.
import { stepsOf } from "./steps.js";

const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const SVG = "http://www.w3.org/2000/svg";

/** The text of a box or an arrow. Each of its lines is an element of its own. */
function textOf(group) {
  const text = group?.querySelector("text");
  if (!text) return "";
  const lines = text.children.length ? [...text.children].map((line) => line.textContent.trim()) : [text.textContent.trim()];
  // A line that ends in a hyphen was broken inside a name.
  return lines.reduce((all, line) => all + (/\S-$/.test(all) ? "" : " ") + line);
}

const arrowsOf = (svg) =>
  [...svg.querySelectorAll("g.edge[data-ast]")].flatMap((group) => {
    // "e:A>B", and "e:A>B#2" for a second arrow between the same two boxes.
    const ends = group.dataset.ast.match(/^e:(.+)>(.+?)(?:#\d+)?$/);
    const path = group.querySelector("path");
    const text = textOf(svg.querySelector(`g.edgeLabel[data-id="${CSS.escape(group.dataset.id ?? "")}"]`));
    return ends && path ? [{ group, path, from: ends[1], to: ends[2], text }] : [];
  });

function player(figure) {
  const drawing = figure.querySelector(".drawing");
  const svg = drawing.querySelector("svg");
  const steps = stepsOf(arrowsOf(svg));
  if (steps.length < 2) return;

  const node = (id) => svg.querySelector(`g.node[data-id="${CSS.escape(id)}"]`);
  const name = (id) => textOf(node(id)) || id;

  const controls = document.createElement("div");
  controls.className = "diagram-controls";
  controls.innerHTML = '<button type="button" class="button" data-play>Play the flow</button><button type="button" class="button" data-step>Next step</button><p role="status"></p>';
  figure.append(controls);
  const [play, next] = controls.querySelectorAll("button");
  const status = controls.querySelector("p");
  const intro = `${steps.length} steps`;
  status.textContent = intro;

  let at = 0;
  let playing = null; // identifies the current run, so that a new one ends it

  function reset() {
    at = 0;
    svg.querySelectorAll(".done, .reached").forEach((element) => element.classList.remove("done", "reached"));
    svg.querySelectorAll(".traveller").forEach((dot) => dot.remove());
  }

  function travel({ group, path, from, to }) {
    node(from)?.classList.add("reached");
    const arrive = () => {
      group.classList.add("done");
      node(to)?.classList.add("reached");
    };
    if (CALM.matches) return arrive();
    const dot = document.createElementNS(SVG, "circle");
    dot.setAttribute("r", "6");
    dot.setAttribute("class", "traveller");
    path.after(dot);
    const length = path.getTotalLength();
    const points = Array.from({ length: 25 }, (_, i) => path.getPointAtLength((length * i) / 24));
    const move = dot.animate(points.map(({ x, y }) => ({ transform: `translate(${x}px, ${y}px)` })), {
      duration: Math.min(1100, Math.max(450, length * 5)),
      easing: "ease-in-out",
      fill: "both",
    });
    return move.finished.catch(() => {}).then(() => {
      dot.remove();
      arrive();
    });
  }

  /** A wide diagram scrolls along with the flow. */
  function follow(edges) {
    if (drawing.scrollWidth <= drawing.clientWidth) return;
    const frame = drawing.getBoundingClientRect();
    const boxes = edges.flatMap(({ from, to }) => [node(from), node(to)]).filter(Boolean).map((box) => box.getBoundingClientRect());
    if (!boxes.length) return;
    const left = Math.min(...boxes.map((box) => box.left));
    const right = Math.max(...boxes.map((box) => box.right));
    if (left >= frame.left && right <= frame.right) return;
    const middle = right - left > frame.width ? left + frame.width / 2 - 20 : (left + right) / 2;
    drawing.scrollBy({ left: middle - (frame.left + frame.width / 2), behavior: CALM.matches ? "auto" : "smooth" });
  }

  async function step() {
    if (at >= steps.length) reset();
    const edges = steps[at];
    at += 1;
    const moves = edges.slice(0, 3).map(({ from, to }) => `${name(from)} → ${name(to)}`);
    if (edges.length > 3) moves.push(`${edges.length - 3} more`);
    if (edges.length === 1 && edges[0].text) moves[0] += ` (${edges[0].text})`;
    status.textContent = `Step ${at} of ${steps.length}: ${moves.join("; ")}`;
    follow(edges);
    await Promise.all(edges.map(travel));
  }

  async function run() {
    const mine = (playing = {});
    play.textContent = "Stop";
    reset();
    while (playing === mine && at < steps.length) {
      await step();
      await new Promise((done) => setTimeout(done, CALM.matches ? 900 : 260));
    }
    if (playing === mine) stop();
  }
  function stop() {
    playing = null;
    play.textContent = "Play the flow";
  }

  play.addEventListener("click", () => (playing ? stop() : run()));
  next.addEventListener("click", () => {
    stop();
    step();
  });

  // Plays once by itself, when the reader reaches it.
  if (CALM.matches) return;
  const watcher = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      watcher.disconnect();
      if (!playing && at === 0) run();
    },
    { threshold: 0.6 },
  );
  watcher.observe(drawing);
}

document.querySelectorAll("[data-flow]").forEach(player);
