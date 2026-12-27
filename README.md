# Daily Backend Labs

One backend engineering challenge every morning — with a worked answer. A daily
job generates both and opens them as a pull request for you to review and merge.

**Read the question, try it yourself, then read the answer.** Everything is
published so anyone can learn from it, not just the person who set it up.

The question and the answer are two separate API calls. The first writes the
problem from a production scenario; the second is handed that problem and has to
solve it. Generating both at once produces a question shaped around a convenient
answer, which is backwards — the scenario should come first and the answer
should have to deal with it. A third, small call then writes the title, tags and
key numbers that the site shows.

Answers are generated, so they are occasionally confidently wrong. The pull
request is where that gets caught — read the answer critically rather than
merging on sight, and fix the ones that are wrong before they are public.

---

## The week

| Day | Topic |
| --- | --- |
| Monday | PostgreSQL |
| Tuesday | TypeScript and Node.js |
| Wednesday | Redis and caching |
| Thursday | System design |
| Friday | AWS and cloud infrastructure |
| Saturday | Data structures and algorithms |
| Sunday | Distributed systems |

Challenges are grounded in production situations rather than puzzles — *"this
invoices query got slow at 40 million rows"* rather than *"reverse a linked
list"*. Each one states its constraints, lists concrete deliverables, and ends
with a "going further" question that probes whether the solution is understood
or just copied.

The question prompt is forbidden from including its own answer — that is the
second call's job, working only from the finished question. All prompts are
editable: [`prompts/challenge.md`](prompts/challenge.md),
[`prompts/solution.md`](prompts/solution.md) and
[`prompts/metadata.md`](prompts/metadata.md).

The answer has to address every deliverable, show the real SQL or code rather
than describe it, name the trade-offs it accepted, and say what breaks first at
ten times the scale in the scenario.

## Layout

```
challenges/2026-08-07.md        the question, then the worked answer
challenges/meta/2026-08-07.json its title, tags, key numbers and live model
prompts/challenge.md            how the question is written
prompts/solution.md             how the answer is written
prompts/metadata.md             how the details for the site are written
scripts/generate_challenge.py   the generator
site/                           turns the challenges into the public site
solutions/2026-08-07/           optional: your own code, if you work through one
```

## The site

`site/` turns every merged challenge into a page. The answer to each deliverable
stays closed until the reader opens it. Where a problem fits one of the **live
models** — a queue, a cache, a table with an index, repeated messages — the page
starts with a small simulation of the system: change the load, stop the database,
then switch to the fixed design and see what is different.

**Cloudflare** publishes it. It is connected to this repository and builds `main`
after each merge. Each pull request gets a preview with its own address, so a
challenge can be read as a page before it is merged.
[`site/wrangler.jsonc`](site/wrangler.jsonc) says what to upload. The rest is set
in the dashboard, under **Workers & Pages → Create application → From Git
repository**:

| Setting | Value |
| --- | --- |
| Project name | `daily-backend-labs` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Enable Preview builds | on |
| Advanced settings → Path | `site` |

`.github/workflows/site.yml` only tests. Cloudflare does not wait for it. When a
build fails, the last version of the site stays online.

```bash
cd site
npm ci
npm test
npm run preview                # http://127.0.0.1:4173
node check.mjs 2026-08-07      # what would look wrong on that page
```

Everything around the text comes from `challenges/meta/YYYY-MM-DD.json`, which
is meant to be corrected by hand. [`site/vocabulary.json`](site/vocabulary.json)
lists the difficulties, tags and live models it can use. Whatever is wrong or
missing in the file is left out, and the rest of the page still works.

A page has the best shape when the headings of the answer carry the numbers of
the deliverables (`### 2. Retry policy`), which the prompt asks for. Diagrams are
written as Mermaid and drawn while the site is built.

## Daily loop

A pull request appears each morning, titled with the date and topic.

1. Read the question. Have a go at it yourself before scrolling down.
2. Read the answer, and check it is actually right. If it is not, fix it on the
   branch — a wrong answer published is worse than no answer. The pull request
   lists what would look wrong on the site, such as a diagram with an error or a
   deliverable without an answer. It cannot tell whether an answer is right.
3. Merge it with **Create a merge commit**. A few minutes later it is on the
   site.

Step 3 is specific on purpose. The merge commit is authored by whoever clicks
the button, on the day they click it, so merging is a real commit of yours.
**Squash and rebase are disabled on this repo** — squash re-authors the merge as
the bot, which is why four days in August earned nothing after being merged that
way. Merge the same day you want the square; the date comes from the click, not
from the challenge.

Miss a day and the PR just waits. The next morning's run opens its own PR
regardless, so nothing is lost but that day's square.

## Answering a challenge that has none

**Actions → Answer a challenge → Run workflow**, give it one date or several
separated by spaces. It writes the answers and opens a single PR.

For days generated before answers were part of the daily run, and for replacing
an answer that came back wrong — it overwrites the existing one rather than
adding a second below it.

## Setting it up

[`scripts/README.md`](scripts/README.md) says how to set up the daily job, how to
run it by hand, and how it avoids setting the same problem twice.

## A note on what the commits mean

The commits inside each PR are authored by `github-actions[bot]`, because the
bot wrote the question and the answer and neither is my work. The merge commit
is mine — reviewing a generated answer and accepting it is a real thing I did,
on the day I did it.

That is the honest version of the daily square, and it is one per day: it comes
from the review, not from the volume of generated text underneath it. The rest
of the graph is the code under `solutions/YYYY-MM-DD/` and the corrections to
answers that came back wrong.
