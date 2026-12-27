// $inline$ and $$display$$ formulas, turned into MathML while the site is built.
import katex from "katex";
import { escape } from "./text.mjs";

/** Text between dollar signs is usually a price, so it has to look like math. */
function isFormula(body) {
  if (/\\[a-z]+|[\^_]|\s[=≤≥<>]\s/i.test(body)) return true;
  return /^[a-z(]/i.test(body) && /^[A-Za-z]$|\([^)]*\)|\s[+\-*/]\s/.test(body);
}

export function formula(source, display = false, problems = []) {
  // Without the braces, 50,000 is set as "50, 000".
  const tex = source.trim().replace(/(\d),(?=\d{3})/g, "$1{,}");
  try {
    return katex.renderToString(tex, { displayMode: display, output: "mathml", throwOnError: true, trust: false, strict: "ignore" });
  } catch {
    problems.push("a formula cannot be set");
    return `<code>${escape(source.trim())}</code>`;
  }
}

function closing(src, mark, from) {
  for (let at = src.indexOf(mark, from); at !== -1; at = src.indexOf(mark, at + 1)) {
    if (src[at - 1] !== "\\") return at;
  }
  return -1;
}

function inline(state, silent) {
  const { src, pos } = state;
  if (src[pos] !== "$" || /[\w$\\]/.test(src[pos - 1] ?? "")) return false;
  const mark = src[pos + 1] === "$" ? "$$" : "$";
  const end = closing(src, mark, pos + mark.length);
  if (end === -1) return false;
  const body = src.slice(pos + mark.length, end);
  if (!body.trim() || /[\w$]/.test(src[end + mark.length] ?? "")) return false;
  if (mark === "$" && (/^\s|\s$/.test(body) || !isFormula(body))) return false;
  if (!silent) Object.assign(state.push("formula", "math", 0), { content: body, meta: { display: mark === "$$" } });
  state.pos = end + mark.length;
  return true;
}

function block(state, startLine, endLine, silent) {
  const first = state.src.slice(state.bMarks[startLine] + state.tShift[startLine], state.eMarks[startLine]);
  if (!first.startsWith("$$")) return false;
  const lines = [first.slice(2)];
  let line = startLine;
  while (!lines.at(-1).trimEnd().endsWith("$$")) {
    line += 1;
    if (line >= endLine || state.isEmpty(line)) return false;
    lines.push(state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]));
  }
  const body = lines.join("\n").trimEnd().slice(0, -2);
  if (!body.trim() || body.includes("$$")) return false;
  if (silent) return true;
  Object.assign(state.push("formula", "math", 0), { block: true, content: body, meta: { display: true } });
  state.line = line + 1;
  return true;
}

export function mathPlugin(markdown) {
  markdown.inline.ruler.before("escape", "formula", inline);
  markdown.block.ruler.before("paragraph", "formula", block, { alt: ["paragraph", "list"] });
  markdown.renderer.rules.formula = (tokens, i, options, env) => {
    const { content, meta, block: alone } = tokens[i];
    const html = formula(content, meta.display, env.problems);
    return alone ? `<p class="formula" tabindex="0">${html}</p>\n` : html;
  };
}
