// Markdown to HTML. The text is written by a model, so raw HTML is never let
// through: a tag in it is shown, not run.
import hljs from "highlight.js";
import MarkdownIt from "markdown-it";
import { diagramFigure } from "./diagrams.mjs";
import { mathPlugin } from "./math.mjs";
import { escape, slugify } from "./text.mjs";

const NAMES = {
  sql: "SQL", postgresql: "SQL", plpgsql: "SQL", typescript: "TypeScript", ts: "TypeScript", tsx: "TypeScript",
  javascript: "JavaScript", js: "JavaScript", python: "Python", py: "Python", json: "JSON", yaml: "YAML", yml: "YAML",
  bash: "Shell", sh: "Shell", shell: "Shell", lua: "Lua", redis: "Redis", hcl: "Terraform", terraform: "Terraform",
  dockerfile: "Dockerfile", ini: "Config", conf: "Config", http: "HTTP", go: "Go", java: "Java", html: "HTML", xml: "XML",
};

const markdown = new MarkdownIt({ html: false, linkify: false }).use(mathPlugin);

// Boxes and arrows drawn with characters need tight lines to join up.
const isDrawing = (code) => /[─│┌┐└┘├┤┬┴┼═║▼▲►◄]/.test(code) || /\+-{3,}\+?/.test(code) || (/-{2,}>/.test(code) && /^\s*[|v^]\s*$/m.test(code));

markdown.renderer.rules.fence = (tokens, i) => {
  const { content, info, meta } = tokens[i];
  if (meta?.diagram) return meta.diagram;
  const language = info.trim().split(/\s+/)[0].toLowerCase();
  const known = language && !/^(text|txt|plaintext|ascii|diagram)$/.test(language) && hljs.getLanguage(language);
  if (!known && isDrawing(content)) {
    return `<figure class="diagram text"><pre tabindex="0">${escape(content.replace(/\s+$/, ""))}</pre></figure>\n`;
  }
  const body = known ? hljs.highlight(content, { language, ignoreIllegals: true }).value : escape(content);
  const name = NAMES[language];
  return `<div class="code"${name ? ` data-language="${name}"` : ""}><pre tabindex="0"><code>${body}</code></pre></div>\n`;
};
markdown.renderer.rules.code_block = (tokens, i) => `<div class="code"><pre tabindex="0"><code>${escape(tokens[i].content)}</code></pre></div>\n`;

// Wide tables scroll inside their own box instead of stretching the page.
markdown.renderer.rules.table_open = () => '<div class="table" tabindex="0"><table>';
markdown.renderer.rules.table_close = () => "</table></div>";

// Headings get an id, and a level that fits below the page's own heading. The
// source often starts at #### or skips a level.
markdown.core.ruler.push("headings", (state) => {
  const used = new Map();
  const open = [];
  state.tokens.forEach((token, index) => {
    if (token.type !== "heading_open") return;
    const level = Number(token.tag[1]);
    while (open.at(-1) >= level) open.pop();
    open.push(level);
    token.tag = state.tokens[index + 2].tag = `h${Math.min(state.env.below + open.length, 6)}`;
    const base = `${state.env.prefix}-${slugify(state.tokens[index + 1].content) || "part"}`;
    const count = used.get(base) ?? 0;
    used.set(base, count + 1);
    token.attrSet("id", count ? `${base}-${count}` : base);
  });
});

/** HTML for a piece of Markdown. `prefix` keeps heading ids unique on a page,
 *  `below` is the level of the heading that the text stands under, and
 *  `problems` collects what could not be shown as intended. */
export async function render(text, prefix, below = 2, problems = []) {
  const env = { prefix, below, problems };
  const tokens = markdown.parse(text, env);
  for (const token of tokens) {
    if (token.type === "fence" && /^mermaid\b/i.test(token.info.trim())) {
      token.meta = { diagram: await diagramFigure(token.content, problems) };
    }
  }
  return markdown.renderer.render(tokens, markdown.options, env);
}

export const renderLine = (text) => markdown.renderInline(text);
