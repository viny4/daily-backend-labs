// Small text helpers shared by the build.

const ENTITIES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };

export const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ENTITIES[c]);

export function slugify(text) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function shorten(text, limit) {
  if (text.length <= limit) return text;
  return `${text.slice(0, text.lastIndexOf(" ", limit)).replace(/[\s,;:.]+$/, "")}…`;
}

/** Markdown source as plain text, for titles, menus and search. */
export function plain(markdown) {
  return markdown.replace(/[*`]/g, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
}

export const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  });

export const monthName = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Calls `see(line, inCode)` for each line, knowing which ones are code.
 *  Returns true if a code block is never closed. */
export function eachLine(markdown, see) {
  let fence = null;
  for (const line of markdown.split("\n")) {
    const mark = line.match(/^\s{0,3}(`{3,}|~{3,})(.*)$/);
    const closes = mark && fence && mark[1][0] === fence[0] && mark[1].length >= fence.length && !mark[2].trim();
    see(line, Boolean(fence || mark));
    if (closes) fence = null;
    else if (mark && !fence) fence = mark[1];
  }
  return fence !== null;
}

/** Reading time in whole minutes. Code is read more slowly than prose. */
export function minutes(markdown) {
  let words = 0;
  let codeLines = 0;
  eachLine(markdown, (line, inCode) => {
    if (inCode) codeLines += line.trim() ? 1 : 0;
    else words += line.split(/\s+/).filter(Boolean).length;
  });
  return Math.max(1, Math.round(words / 220 + codeLines / 40));
}
