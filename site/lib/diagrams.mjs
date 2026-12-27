// Draws Mermaid diagrams while the site is built, so readers download a small
// SVG instead of the whole drawing library.
import { readFileSync } from "node:fs";
import mermaid from "mermaid";
import { escape } from "./text.mjs";

// Letter widths of the site's own font, so that labels fit their boxes. Made with:
//   npx mermaid font-table node_modules/@fontsource-variable/ibm-plex-sans/files/\
//   ibm-plex-sans-latin-wght-normal.woff2 --family "IBM Plex Sans" --weight 400,600
const metrics = JSON.parse(readFileSync(new URL("./plex-metrics.json", import.meta.url), "utf8"));

mermaid.initialize({
  startOnLoad: false,
  securityLevel: "strict",
  fontFamily: "IBM Plex Sans",
  fontTables: [metrics],
});

/**
 * Quotes flowchart labels containing brackets. Mermaid rejects them unquoted,
 * and generated diagrams often forget the quotes: A[Queue (Kafka)].
 */
export function quoteLabels(source) {
  if (!isFlowchart(source)) return source;
  return source
    .split("\n")
    .map((line) =>
      line
        // A label starting with ( or / is a node shape such as [(Database)].
        .replace(/\[([^[\]"(/][^[\]"]*[(){}][^[\]"]*)\]/g, '["$1"]')
        .replace(/\|([^|"]*[(){}][^|"]*)\|/g, '|"$1"|')
        .replace(/(\s--\s+)([^"|>]*[(){}][^"|>]*?)(\s+-->)/g, '$1"$2"$3')
        .replace(/^(\s*subgraph\s+)([^"[\]]*\([^"[\]]*\))\s*$/, '$1"$2"'),
    )
    .join("\n");
}

const isFlowchart = (source) => /^\s*(graph|flowchart)\b/.test(source);

/** Colours in the source would ignore the page's own light and dark theme. */
const withoutStyles = (source) =>
  source
    .split("\n")
    .filter((line) => !/^\s*(style|classDef|class|linkStyle|click)\s/.test(line))
    .join("\n")
    .replace(/:::[\w-]+/g, "");

/** Backticks would show up in the boxes, except in Mermaid's own "`text`". */
const withoutTicks = (source) => (source.includes('"`') ? source : source.replaceAll("`", ""));

// The labels come from a model, so nothing that could run is ever accepted.
const UNSAFE = /<script|<foreignObject|\son\w+\s*=|javascript:/i;

let drawn = 0;

/** The SVG of a diagram, or the `error` that prevents one. */
export async function drawDiagram(source) {
  const cleaned = quoteLabels(withoutTicks(withoutStyles(source)));
  try {
    const { svg, width } = await mermaid.render(`diagram-${++drawn}`, cleaned);
    if (UNSAFE.test(svg)) return { error: "it contains something that could run" };
    return { svg, width: Math.round(width), flow: isFlowchart(cleaned) };
  } catch ({ message }) {
    // Only the place: the full message quotes the source, which a model wrote.
    return { error: message.match(/line \d+/)?.[0] ?? "unknown kind of diagram" };
  }
}

export async function diagramFigure(source, problems = []) {
  const diagram = await drawDiagram(source);
  if (diagram.error) {
    problems.push(`a diagram cannot be drawn (${diagram.error})`);
    return `<figure class="diagram broken"><pre tabindex="0"><code>${escape(source.trim())}</code></pre>
<figcaption>This diagram has an error, so its source is shown instead.</figcaption></figure>\n`;
  }
  return `<figure class="diagram"${diagram.flow ? " data-flow" : ""}>
<div class="drawing" tabindex="0" role="group" aria-label="Diagram" style="--width:${diagram.width}px">${diagram.svg}</div>
</figure>\n`;
}
