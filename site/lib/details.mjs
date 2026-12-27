// Title, tags, key numbers and live model of each challenge, from
// challenges/meta/YYYY-MM-DD.json. The daily job writes these files and people
// correct them by hand, so a wrong part is left out instead of breaking a page.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { shorten } from "./text.mjs";

export const vocabulary = JSON.parse(readFileSync(new URL("../vocabulary.json", import.meta.url), "utf8"));

const text = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

function cleanModel(raw, problems) {
  if (raw === null || raw === undefined) return null;
  const known = Object.hasOwn(vocabulary.models, text(raw.kind)) && vocabulary.models[raw.kind];
  if (!known || !known.variants.includes(raw.variant)) {
    problems.push(`unknown live model ${JSON.stringify(raw)}`);
    return null;
  }
  const model = { kind: raw.kind, variant: raw.variant };
  for (const name of known.labels) if (text(raw[name])) model[name] = shorten(text(raw[name]), 32);
  for (const name of known.numbers) if (Number.isFinite(raw[name]) && raw[name] > 0) model[name] = raw[name];
  return model;
}

/** Checked details, and what was wrong with the rest. */
export function cleanDetails(raw) {
  const problems = [];
  const details = { title: text(raw?.title), summary: text(raw?.summary), tags: [], figures: [], model: null };
  if (!details.title) problems.push("no title");
  if (!details.summary) problems.push("no summary");

  if (Object.hasOwn(vocabulary.difficulty, text(raw?.difficulty))) details.difficulty = raw.difficulty;
  else problems.push(`unknown difficulty ${JSON.stringify(raw?.difficulty)}`);

  for (const tag of Array.isArray(raw?.tags) ? raw.tags : []) {
    if (Object.hasOwn(vocabulary.tags, text(tag))) details.tags.push(tag);
    else problems.push(`unknown tag ${JSON.stringify(tag)}`);
  }
  for (const figure of Array.isArray(raw?.figures) ? raw.figures : []) {
    const value = text(figure?.value);
    const label = text(figure?.label);
    if (value && label) details.figures.push({ value, label });
    else problems.push(`incomplete figure ${JSON.stringify(figure)}`);
  }
  details.figures.length = Math.min(details.figures.length, 4);
  details.model = cleanModel(raw?.model, problems);
  return { details, problems };
}

/** The details of one day. Without a usable file, the title comes from the text. */
export function loadDetails(challengeDir, challenge) {
  const file = join(challengeDir, "meta", `${challenge.date}.json`);
  let raw = null;
  let problems = [];
  if (existsSync(file)) {
    try {
      raw = JSON.parse(readFileSync(file, "utf8"));
    } catch (error) {
      problems.push(`not valid JSON (${error.message})`);
    }
  } else problems.push("no details file");

  let details = { title: "", summary: "", tags: [], figures: [], model: null };
  if (raw) ({ details, problems } = cleanDetails(raw));
  const [first, ...rest] = challenge.lead.split(/(?<=[.?!])\s+/);
  if (!details.title) details.title = shorten(first ?? "", 80).replace(/\.$/, "") || challenge.topic;
  if (!details.summary) details.summary = shorten(rest.join(" ") || challenge.lead, 160);
  return { ...details, problems };
}
