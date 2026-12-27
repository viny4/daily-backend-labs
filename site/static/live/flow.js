// Draws a model of nodes and moving requests. Nodes are HTML, so their text can
// be read and selected; the canvas behind them holds the wires and the dots.

/** Where a wire leaves one box and enters the other. */
function route(a, b) {
  const top = Math.max(a.top, b.top);
  const bottom = Math.min(a.bottom, b.bottom);
  if (bottom - top > 12) {
    const small = a.bottom - a.top < b.bottom - b.top ? a : b;
    const y = Math.min(bottom - 6, Math.max(top + 6, (small.top + small.bottom) / 2));
    return b.left >= a.right ? { x1: a.right, y1: y, x2: b.left, y2: y } : { x1: a.left, y1: y, x2: b.right, y2: y };
  }
  const small = a.right - a.left < b.right - b.left ? a : b;
  const x = (small.left + small.right) / 2;
  return { x1: x, y1: a.bottom, x2: x, y2: b.top };
}

export class FlowStage {
  constructor(element, model) {
    this.element = element;
    this.model = model;
    this.canvas = element.querySelector("canvas");
    this.context = this.canvas.getContext("2d");
    this.nodes = new Map(
      model.nodes.map(({ id }) => {
        const box = element.querySelector(`[data-node="${id}"]`);
        return [id, { box, note: box.querySelector(".node-note span"), cells: [...box.querySelectorAll(".cells i")], shown: [] }];
      }),
    );
  }

  /** Call when the size, the design or the colours change. */
  layout(colours) {
    this.colours = colours;
    const { clientWidth: width, clientHeight: height } = this.element;
    const density = Math.min(2, devicePixelRatio || 1);
    this.canvas.width = width * density;
    this.canvas.height = height * density;
    this.context.setTransform(density, 0, 0, density, 0, 0);
    this.size = { width, height };

    const place = (id) => {
      const { offsetLeft: left, offsetTop: top, offsetWidth, offsetHeight } = this.nodes.get(id).box;
      return { left, top, right: left + offsetWidth, bottom: top + offsetHeight };
    };
    this.wires = new Map();
    for (const [from, to] of this.model.edges[this.model.design]) {
      const wire = route(place(from), place(to));
      const length = Math.hypot(wire.x2 - wire.x1, wire.y2 - wire.y1) || 1;
      // Requests keep to one side of the wire and replies to the other.
      wire.side = { x: (5.5 * (wire.y2 - wire.y1)) / length, y: (-5.5 * (wire.x2 - wire.x1)) / length };
      this.wires.set(`${from} ${to}`, wire);
    }
  }

  draw() {
    this.drawNodes();
    const { context, colours, size } = this;
    context.clearRect(0, 0, size.width, size.height);
    context.lineWidth = 1.5;
    context.strokeStyle = context.fillStyle = colours.wire;
    for (const { x1, y1, x2, y2 } of this.wires.values()) {
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      context.beginPath();
      context.moveTo(x2, y2);
      context.lineTo(x2 - 8 * Math.cos(angle - 0.42), y2 - 8 * Math.sin(angle - 0.42));
      context.lineTo(x2 - 8 * Math.cos(angle + 0.42), y2 - 8 * Math.sin(angle + 0.42));
      context.fill();
    }
    for (const dot of this.model.flow.dots) this.drawDot(dot);
  }

  drawDot(dot) {
    const forward = this.wires.get(`${dot.from} ${dot.to}`);
    const wire = forward ?? this.wires.get(`${dot.to} ${dot.from}`);
    if (!wire) return;
    const { context, colours, model } = this;
    const done = Math.min(1, (model.flow.now - dot.start) / (dot.end - dot.start));
    const along = forward ? done : 1 - done;
    const side = forward ? 1 : -1;
    const x = wire.x1 + (wire.x2 - wire.x1) * along + wire.side.x * side;
    const y = wire.y1 + (wire.y2 - wire.y1) * along + wire.side.y * side;

    context.beginPath();
    if (dot.look === "bad") {
      // A cross, so that a failure can be told apart without its colour.
      context.lineWidth = 2.4;
      context.strokeStyle = colours.bad;
      context.moveTo(x - 4, y - 4);
      context.lineTo(x + 4, y + 4);
      context.moveTo(x + 4, y - 4);
      context.lineTo(x - 4, y + 4);
      context.stroke();
      return;
    }
    context.arc(x, y, dot.look === "reply" ? 3.4 : 4.2, 0, 7);
    if (dot.look === "reply") {
      context.lineWidth = 2;
      context.strokeStyle = colours.ink;
      context.fillStyle = colours.band;
      context.fill();
      context.stroke();
    } else {
      context.fillStyle = dot.look === "again" ? colours.warn : colours.ink;
      context.fill();
      if (dot.look === "again") {
        context.lineWidth = 1.5;
        context.strokeStyle = colours.ink;
        context.stroke();
      }
    }
  }

  drawNodes() {
    for (const [id, node] of this.nodes) {
      const { note = "", cells = [], bad = false } = this.model.look(id);
      if (node.note.textContent !== note) node.note.textContent = note;
      if (node.bad !== bad) node.box.classList.toggle("bad", (node.bad = bad));
      node.cells.forEach((cell, i) => {
        const state = cells[i] ?? "";
        if (node.shown[i] === state) return;
        node.shown[i] = state;
        const [look, ...text] = state.split(" ");
        if (look) cell.dataset.s = look;
        else delete cell.dataset.s;
        cell.textContent = text.join(" ");
      });
    }
  }
}
