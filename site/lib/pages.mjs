// HTML templates. All links are relative, so the site works at a domain root
// or under /repo-name/. They name folders, not the index.html in them, because
// Cloudflare Pages answers the long form with a redirect.
import { vocabulary } from "./details.mjs";
import { icon } from "./icons.mjs";
import { livePanel } from "./live.mjs";
import { render, renderLine } from "./markdown.mjs";
import { escape, longDate, minutes, monthName, slugify } from "./text.mjs";

const NAME = "Daily Backend Labs";
export const REPO = "https://github.com/viny4/daily-backend-labs";

const MODEL_NAMES = {
  queue: "a queue under load",
  cache: "a cache",
  index: "a table and its index",
  retries: "repeated messages",
};

function layout({ title, description, root, body, scripts = [] }) {
  const home = root || "./";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<meta name="description" content="${escape(description)}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:type" content="website">
<meta name="color-scheme" content="light dark">
<link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
<link rel="preload" href="${root}fonts/plex-sans.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${root}style.css">
<script>document.documentElement.classList.add("js")</script>
${scripts.map((name) => `<script type="module" src="${root}${name}"></script>`).join("\n")}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="bar"><div class="wrap"><a class="brand" href="${home}">${NAME}</a><nav aria-label="Site"><a href="${home}#problems">All problems</a><a href="${REPO}">GitHub</a></nav></div></header>
<main id="main">
${body}
</main>
<footer class="foot"><div class="wrap"><p>The problems and answers are written by an AI model and can be wrong. If you find a mistake, <a href="${REPO}/issues">report it on GitHub</a>.</p></div></footer>
</body>
</html>
`;
}

const level = (c) => (c.details.difficulty ? vocabulary.difficulty[c.details.difficulty] : "");

const figureList = (figures) =>
  figures.length
    ? `<dl class="figures">${figures.map(({ value, label }) => `<div><dt>${escape(label)}</dt><dd${value.length > 11 ? ' class="long"' : ""}>${escape(value)}</dd></div>`).join("")}</dl>`
    : "";

// ---------------------------------------------------------------- home page

function row(c) {
  const { details } = c;
  const facts = details.figures.slice(0, 2);
  return `<li class="row" data-date="${c.date}" data-topic="${c.topicSlug}" data-level="${details.difficulty ?? ""}" data-tags="${details.tags.join(" ")}"${details.model ? " data-model" : ""}>
<a href="${c.date}/"><span class="row-title">${escape(details.title)}</span></a>
<p class="row-text">${escape(details.summary)}</p>
<p class="row-facts">${facts.map(({ value, label }) => `<span><b>${escape(value)}</b> ${escape(label)}</span>`).join(" ")}</p>
<p class="row-meta"><span>${escape(c.topic)}</span>${level(c) ? `<span>${level(c)}</span>` : ""}<time datetime="${c.date}">${longDate(c.date).replace(/ \d{4}$/, "")}</time>${details.model ? `<span class="has-model">${icon(details.model.kind)}Live model</span>` : ""}</p>
</li>`;
}

export function homePage(challenges) {
  const months = [];
  for (const c of challenges) {
    const name = monthName(c.date);
    if (months.at(-1)?.name !== name) months.push({ name, days: [] });
    months.at(-1).days.push(c);
  }
  const topics = [...new Map(challenges.map((c) => [c.topicSlug, c.topic]))].sort((a, b) => a[1].localeCompare(b[1]));
  const shown = challenges.find((c) => c.details.model);
  const [latest] = challenges;

  const about = shown
    ? `<p class="live-about">From the problem <a href="${shown.date}/">${escape(shown.details.title)}</a></p>`
    : "";

  return layout({
    title: `${NAME}: backend problems with worked answers`,
    description: "Practical backend engineering problems from production situations. Each one has a worked answer, and many have a live model of the system.",
    root: "",
    scripts: ["home.js", ...(shown ? ["live/panel.js"] : [])],
    body: `<div class="band">
<div class="wrap hero">
<h1>Backend problems with worked answers</h1>
<div class="hero-side">
<p>Slow queries, full queues, lost messages. Each problem starts from a production situation. Try it yourself first, then compare your design with the answer.</p>
<p><a class="button strong" href="${latest.date}/">Open the newest problem</a></p>
</div>
</div>
${shown ? `<div class="wrap">${livePanel(shown.details.model, about)}</div>` : ""}
</div>
<section class="wrap problems" id="problems" aria-labelledby="problems-title">
<h2 id="problems-title">All problems</h2>
<form class="filters" role="search" hidden>
<label class="field search"><span>Search</span><input type="search" name="q" placeholder="duplicate webhooks, index, Kafka" autocomplete="off" aria-keyshortcuts="/"></label>
<label class="field"><span>Difficulty</span><select name="level"><option value="">Any</option>${Object.entries(vocabulary.difficulty)
      .map(([value, name]) => `<option value="${value}">${name}</option>`)
      .join("")}</select></label>
<label class="field"><span>Tag</span><select name="tag"><option value="">Any</option>${Object.entries(vocabulary.tags)
      .map(([value, name]) => [value, name, challenges.filter((c) => c.details.tags.includes(value)).length])
      .filter(([, , count]) => count)
      .map(([value, name, count]) => `<option value="${value}">${escape(name)} (${count})</option>`)
      .join("")}</select></label>
<label class="check"><input type="checkbox" name="live" value="1"><span>With a live model</span></label>
<fieldset class="topics"><legend class="unseen">Topic</legend>
${[["", "All topics"], ...topics]
      .map(([slug, name]) => `<label><input type="radio" name="topic" value="${slug}"${slug ? "" : " checked"}><span>${escape(name)}</span></label>`)
      .join("\n")}
</fieldset>
</form>
<p class="count" role="status" data-total="${challenges.length}">${challenges.length} problems</p>
${months
      .map(
        ({ name, days }) => `<section class="month"><h3>${name}</h3><ol>
${days.map(row).join("\n")}
</ol></section>`,
      )
      .join("\n")}
<p class="nothing" hidden>No problem matches these filters. <button type="button" class="link" data-clear>Clear the filters</button></p>
</section>`,
  });
}

// ------------------------------------------------------------- problem page

/** `to` says which question it answers. It is only read out, because the page
 *  shows the question right above. */
const answerBox = (html, time, to) =>
  `<details class="answer"><summary><span class="when-closed">Show the answer</span><span class="when-open">Hide the answer</span><span class="unseen"> to ${to}</span><span class="time">${time} min read</span>${icon("chevron")}</summary><div class="prose">${html}</div></details>`;

/** The menu: each part is drawn like a step in a request trace. */
function trace(entries) {
  const total = entries.reduce((sum, entry) => sum + entry.time, 0);
  let start = 0;
  const items = entries.map((entry) => {
    const from = (start / total) * 100;
    start += entry.time;
    return `<li data-part="${entry.id}"><a href="#${entry.id}"><span class="trace-name">${entry.number ? `<b>${entry.number}</b> ` : ""}${escape(entry.name)}</span><span class="trace-lane"><span class="trace-bar" style="left:${from.toFixed(2)}%;width:${((entry.time / total) * 100).toFixed(2)}%"><span></span></span></span></a></li>`;
  });
  return `<nav class="trace" aria-label="On this page">
<p class="trace-total">${total} min to read everything</p>
<ol>
${items.join("\n")}
</ol>
</nav>`;
}

async function deliverable(item) {
  const { number, name, short, body } = item;
  const id = `deliverable-${number}`;
  const title = short ? escape(name) : renderLine(body.split("\n\n")[0].replace(/\n/g, " "));
  const rest = short ? body : body.split("\n\n").slice(1).join("\n\n");
  let answer = "";
  if (item.answer?.length) {
    const text = item.answer.map((part, i) => (i ? `#### ${part.title}\n\n${part.body}` : part.body)).join("\n\n");
    answer = answerBox(await render(text, `a${number}`, 3), minutes(text), `deliverable ${number}`);
  } else if (item.answer) {
    answer = `<p class="missing">The answer has no separate part for this one. The other answers may cover it.</p>`;
  }
  return `<section class="part" id="${id}">
<h3${short ? "" : ' class="long"'}><span class="number">${number}</span><span>${title}</span></h3>
<div class="part-body">${rest ? `<div class="prose">${await render(rest, `d${number}`, 3)}</div>` : ""}${answer}</div>
</section>`;
}

/** Problems that share tags. A tag that few others have counts for more. */
function related(c, challenges) {
  const uses = new Map();
  for (const other of challenges) for (const tag of other.details.tags) uses.set(tag, (uses.get(tag) ?? 0) + 1);
  return challenges
    .filter((other) => other !== c)
    .map((other) => ({
      other,
      score: other.details.tags.filter((tag) => c.details.tags.includes(tag)).reduce((sum, tag) => sum + 1 / uses.get(tag), 0),
    }))
    .filter(({ score }) => score)
    .sort((a, b) => b.score - a.score || b.other.date.localeCompare(a.other.date))
    .slice(0, 3)
    .map(({ other }) => other);
}

export async function challengePage(c, challenges) {
  const { details, deliverables, further } = c;
  const place = challenges.indexOf(c);
  const [newer, older] = [challenges[place - 1], challenges[place + 1]];
  const inPieces = deliverables.items.some((item) => item.answer);

  const entries = [];
  const parts = [];

  for (const { title, body } of c.problem) {
    const id = slugify(title);
    entries.push({ id, name: title, time: minutes(body) });
    parts.push(`<section class="part-plain" id="${id}"><h2>${escape(title)}</h2><div class="prose">${await render(body, id)}</div></section>`);
  }

  if (deliverables.items.length) {
    const cards = [];
    for (const item of deliverables.items) {
      cards.push(await deliverable(item));
      const answer = item.answer?.map((part) => part.body).join("\n") ?? "";
      entries.push({ id: `deliverable-${item.number}`, number: item.number, name: item.name, time: minutes(`${item.body}\n${answer}`) });
    }
    parts.push(`<section class="deliverables" id="deliverables"><div class="with-action"><h2>Deliverables</h2>${
      inPieces ? '<button type="button" class="button quiet" data-open-all>Open all answers</button>' : ""
    }</div>
${deliverables.intro ? `<div class="prose">${await render(deliverables.intro, "deliverables")}</div>` : ""}
${cards.join("\n")}</section>`);
  }

  if (further.question || further.answer) {
    entries.push({ id: "going-further", name: "Going further", time: minutes(`${further.question}\n${further.answer}`) });
    parts.push(`<section class="part-plain" id="going-further"><h2>Going further</h2><div class="prose">${await render(further.question, "further")}</div>
${further.answer ? answerBox(await render(further.answer, "further-answer"), minutes(further.answer), "the last question") : ""}</section>`);
  }

  if (c.more.length) {
    const title = inPieces ? "More from the answer" : "Worked answer";
    const boxes = [];
    for (const [i, part] of c.more.entries()) {
      boxes.push(
        `<details class="answer titled"><summary><span>${escape(part.title)}</span><span class="time">${minutes(part.body)} min read</span>${icon("chevron")}</summary><div class="prose">${await render(part.body, `m${i}`)}</div></details>`,
      );
    }
    entries.push({ id: "more", name: title, time: minutes(c.more.map((part) => part.body).join("\n")) });
    parts.push(`<section class="part-plain" id="more"><h2>${title}</h2>${boxes.join("\n")}</section>`);
  }
  if (!c.answer) parts.push("<p>The worked answer has not been published yet.</p>");

  const neighbour = (other, label, side) =>
    other ? `<a class="${side}" href="../${other.date}/"><span>${label}</span><b>${escape(other.details.title)}</b></a>` : "<span></span>";
  const alike = related(c, challenges);

  const about = details.model ? `<h2 class="live-about">Live model of ${MODEL_NAMES[details.model.kind]}</h2>` : "";
  const hasFlow = parts.some((html) => html.includes("data-flow"));

  return layout({
    title: `${details.title} | ${NAME}`,
    description: details.summary,
    root: "../",
    scripts: ["problem.js", ...(details.model ? ["live/panel.js"] : []), ...(hasFlow ? ["diagrams.js"] : [])],
    body: `<article>
<div class="band">
<header class="wrap heading">
<div>
<p class="meta"><a href="../?topic=${c.topicSlug}#problems">${escape(c.topic)}</a>${level(c) ? `<span>${level(c)}</span>` : ""}<time datetime="${c.date}">${longDate(c.date)}</time></p>
<h1>${escape(details.title)}</h1>
<p class="summary">${escape(details.summary)}</p>
</div>
${figureList(details.figures)}
</header>
${details.model ? `<div class="wrap">${livePanel(details.model, about)}</div>` : ""}
</div>
<div class="wrap split">
${trace(entries)}
<div class="content">
${parts.join("\n")}
<footer class="after">
${details.tags.length ? `<p class="tags">Tags: ${details.tags.map((tag) => `<a href="../?tag=${tag}#problems">${escape(vocabulary.tags[tag])}</a>`).join(", ")}</p>` : ""}
<p>Something wrong? <a href="${REPO}/blob/main/challenges/${c.date}.md">Correct this page on GitHub</a>.</p>
${
  alike.length
    ? `<section class="alike"><h2>Similar problems</h2><ul>${alike
        .map((other) => `<li><a href="../${other.date}/">${escape(other.details.title)}</a><span>${escape(other.topic)}</span></li>`)
        .join("")}</ul></section>`
    : ""
}
<nav class="pager" aria-label="Older and newer problems">${neighbour(older, "Older", "older")}${neighbour(newer, "Newer", "newer")}</nav>
</footer>
</div>
</div>
</article>`,
  });
}

// --------------------------------------------------------------- not found

/** Shown for every address that does not exist, at any depth. That is why its
 *  links start at the root of the site. */
export const notFoundPage = () =>
  layout({
    title: `Page not found | ${NAME}`,
    description: "There is no page at this address.",
    root: "/",
    body: `<div class="band">
<div class="wrap hero">
<h1>Page not found</h1>
<div class="hero-side">
<p>There is no page at this address. If you followed a link to a new problem, it may not be published yet.</p>
<p><a class="button strong" href="/#problems">See all problems</a></p>
</div>
</div>
</div>`,
  });

/** Text to search in, loaded only when somebody searches. */
export const searchIndex = (challenges) =>
  JSON.stringify(
    Object.fromEntries(
      challenges.map((c) => [
        c.date,
        [c.date, c.topic, c.details.title, c.details.summary, ...c.details.tags.map((tag) => vocabulary.tags[tag]), c.question]
          .join(" ")
          .toLowerCase()
          .replace(/[*`#|]/g, "")
          .replace(/\s+/g, " "),
      ]),
    ),
  );
