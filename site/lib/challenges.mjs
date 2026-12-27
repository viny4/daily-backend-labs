// Turns challenges/YYYY-MM-DD.md into the parts a page is built from.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { eachLine, plain, shorten, slugify } from "./text.mjs";

// Must match ANSWER_HEADING in scripts/generate_challenge.py.
const ANSWER_HEADING = "\n## Worked answer";

/** Drops a "---" that only separates a section from the next one. */
const withoutLastRule = (text) => text.trim().replace(/(^|\n)(?:-{3,}|\*{3,}|_{3,})$/, "").trim();

/** Splits a text at its headings of one level. Text before the first heading
 *  comes back as a section without a title. */
export function sections(markdown, level) {
  const mark = `${"#".repeat(level)} `;
  const found = [{ title: "", lines: [] }];
  eachLine(markdown, (line, inCode) => {
    if (!inCode && line.startsWith(mark)) found.push({ title: line.slice(mark.length).replace(/[\s#]+$/, "").trim(), lines: [] });
    else found.at(-1).lines.push(line);
  });
  return found
    .map(({ title, lines }) => ({ title, body: withoutLastRule(lines.join("\n")) }))
    .filter(({ title, body }) => title || body);
}

/** "3. Data model:" → { number: 3, title: "Data model" } */
export function numbered(title) {
  const match = title.replace(/\*\*/g, "").match(/^(?:deliverable\s*)?#?(\d+)\s*[.):–—-]\s*(.*)$/i);
  const text = match ? match[2] : title;
  return { number: match ? Number(match[1]) : null, title: plain(text).replace(/:$/, "") };
}

/** The numbered points of the "Deliverables" section, and any text around them. */
function listItems(body) {
  const items = [];
  const intro = [];
  eachLine(body, (line, inCode) => {
    const start = !inCode && line.match(/^(\d+)[.)]\s+(.*)$/);
    if (start) items.push({ number: Number(start[1]), lines: [start[2]] });
    else if (items.length) items.at(-1).lines.push(line.replace(/^ {1,4}/, ""));
    else intro.push(line);
  });
  return {
    intro: intro.join("\n").trim(),
    items: items.map(({ number, lines }) => ({ number, body: lines.join("\n").trim() })),
  };
}

const IGNORED = new Set("about above after also with that this from your into using used have what when which their them they then than each only such more most must should would could will been being does make made the and for how why are not its all any can".split(" "));
const words = (text) =>
  new Set(plain(text).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !IGNORED.has(w)).map((w) => w.slice(0, 6)));

/**
 * Finds the part of the answer that belongs to each deliverable.
 *
 * The numbers decide. Answers from before the prompt asked for numbers are
 * matched by order, but only if every heading shares a word with its
 * deliverable: a wrong pair is worse than none, so otherwise this gives up and
 * the page shows the answer as one piece.
 */
export function pair(items, parts) {
  if (!items.length) return null;
  const byNumber = items.map(({ number }) => parts.filter((part) => part.number === number));
  const covered = byNumber.filter((found) => found.length).length;
  if (covered && covered >= items.length / 2) return byNumber;

  const plainParts = parts.filter((part) => part.number === null);
  if (covered || plainParts.length < items.length) return null;
  const byOrder = items.map((_, i) => plainParts[i]);
  const related = items.every((item, i) => {
    const known = words(item.body);
    return [...words(byOrder[i].title)].some((word) => known.has(word));
  });
  return related ? byOrder.map((part) => [part]) : null;
}

// Words that say what kind of thing a part is, without telling the solution.
const NEUTRAL = new Set([...words(`
  explanation explained implementation implement description definition definitions overview function
  functions statement statements code diagram diagrams component components schema design strategy
  analysis tradeoffs trade offs considerations example examples query queries optimized optimised
  solution architecture architectural high level data model structure structures flow plan approach key
  mechanism mechanisms justification reasoning rationale performance scalability impact logic pseudo
  pseudocode algorithm process details detailed technical core main proposed revised refactored new
  handling test tests demonstration benchmark complexity time space notes summary brief ddl sql api
  typescript javascript node python postgresql redis aws configuration setup module class interface
  interfaces types type step steps service services workflow specific specification choice choices`)]);

/**
 * A short name for a deliverable that does not give the solution away, and the
 * text that is left to show below it. `short` is false when the name is only
 * the beginning of that text.
 */
function nameOf(body, parts, question) {
  const lead = body.match(/^\*\*(.+?)\*\*:?\s*/);
  if (lead && lead[1].length <= 72) {
    const rest = body.slice(lead[0].length);
    return { name: plain(lead[1]).replace(/[:.]$/, ""), short: true, body: rest.charAt(0).toUpperCase() + rest.slice(1) };
  }
  const known = words(question);
  const heading = parts?.[0]?.title;
  if (heading && heading.length <= 72 && [...words(heading)].every((word) => known.has(word) || NEUTRAL.has(word))) {
    return { name: heading, short: true, body };
  }
  const start = plain(body.split(/(?<=[.:;])\s|\n/)[0]).replace(/[:.;]$/, "");
  return { name: shorten(start, 64), short: false, body };
}

/** First paragraph of prose, for when a problem has no details file. */
function firstParagraph(markdown) {
  const paragraph = markdown
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .find((block) => block && !/^(#|---|```|[*-] |\d+\. )/.test(block));
  return plain(paragraph ?? "");
}

// Nearly every scenario opens "Your team maintains a critical backend service
// for…". In a list that hides what each problem is about, so skip past it.
const BOILERPLATE =
  /^Your (?:team|company) (?:maintains|manages|operates|runs|is responsible for) (?:a|an|the) (?:(?:mission-)?critical |internal |popular |large |backend |Node\.js )*(?:(?:backend|service|microservice|platform|application|API) )?(?:that|for|responsible for|which) /;

export function withoutBoilerplate(text) {
  const rest = text.replace(BOILERPLATE, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export function parseChallenge(date, source) {
  const text = source.replace(/\r\n/g, "\n");
  const title = text.match(/^# (.+)$/m)?.[1];
  if (!title?.includes("—")) throw new Error(`${date}: expected a "# DATE — Topic" title`);

  const split = text.indexOf(ANSWER_HEADING);
  const answer = split === -1 ? "" : text.slice(split + ANSWER_HEADING.length).trim();

  // The page has its own title and date, so drop the generated ones, along
  // with the rule that separates question from answer.
  const question = (split === -1 ? text : text.slice(0, split))
    .replace(/^# .+\n+/, "")
    .replace(/^\*[^\n]+\*\n+/, "")
    .replace(/^---\n+/, "")
    .replace(/\n+---\s*$/, "")
    .trim();

  const topic = title.slice(title.indexOf("—") + 1).trim();
  // "Deliverables", but not "Deliverable 1: Index design".
  const isDeliverables = (part) => /^deliverables?\b(?!\s*#?\d)/i.test(part.title);
  const isFurther = (part) => /going further/i.test(part.title);

  const asked = sections(question, 2);
  const { intro, items } = listItems(asked.find(isDeliverables)?.body ?? "");

  // A few answers put everything below one extra heading.
  let answered = sections(answer, 3).flatMap((part) => (isDeliverables(part) ? sections(part.body, 4) : [part]));
  answered = answered.map((part) => ({ ...numbered(part.title), body: part.body }));

  const further = answered.filter(isFurther);
  const main = answered.filter((part) => !isFurther(part));
  const pairs = pair(items, main);
  const used = new Set(pairs?.flat());

  return {
    date,
    topic,
    topicSlug: slugify(topic),
    lead: withoutBoilerplate(firstParagraph(question)),
    question,
    answer,
    /** Everything to read before starting: the scenario and its requirements. */
    problem: asked
      .filter((part) => !isDeliverables(part) && !isFurther(part))
      .map((part) => ({ title: part.title || "Scenario", body: part.body })),
    deliverables: {
      intro,
      items: items.map((item, i) => ({
        number: item.number,
        ...nameOf(item.body, pairs?.[i], question),
        /** Parts of the answer, or null if the answer is shown as one piece. */
        answer: pairs ? pairs[i] : null,
      })),
    },
    further: {
      question: asked.find(isFurther)?.body ?? "",
      answer: further.map((part) => part.body).join("\n\n"),
    },
    /** Parts of the answer that belong to no single deliverable. */
    more: main.filter((part) => !used.has(part)).map((part) => ({ title: part.title || "Overview", body: part.body })),
  };
}

/** Every challenge, newest first. A file that cannot be read is reported and
 *  skipped, so one bad day never takes the whole site down. */
export function loadChallenges(directory, warn = console.warn) {
  return readdirSync(directory)
    .filter((name) => /^\d{4}-\d{2}-\d{2}\.md$/.test(name))
    .sort()
    .reverse()
    .flatMap((name) => {
      try {
        return [parseChallenge(name.slice(0, -3), readFileSync(join(directory, name), "utf8"))];
      } catch (error) {
        warn(`skipped ${name}: ${error.message}`);
        return [];
      }
    });
}
