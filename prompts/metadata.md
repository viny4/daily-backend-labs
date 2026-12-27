You are preparing one page of a website that backend engineers all over the
world read. Below are an exercise and its worked answer. Describe them in the
fields listed here.

Write simple English: short sentences, common words, no idioms, no marketing.

Return one JSON object and nothing else, in exactly this shape:

{
  "title": "The latest-products query takes 500 ms on 50 million rows",
  "summary": "Every homepage view asks for the 100 most recently updated products, while a sync keeps changing them.",
  "difficulty": "straightforward",
  "tags": ["indexing", "query-planning"],
  "figures": [
    {"value": "50M+", "label": "products"},
    {"value": "300–500 ms", "label": "query today"},
    {"value": "100 ms", "label": "budget"}
  ],
  "model": {"kind": "index", "variant": "filter", "table": "products", "rows": 50000000, "returns": 100}
}

## Fields

- **title**: what goes wrong, in at most 65 characters. Sentence case, no full
  stop. Use a number from the scenario when there is a good one. Never the topic
  name alone, and never the solution.
- **summary**: one or two sentences, at most 125 characters, on why this is
  hard. Do not repeat the title, and do not give the solution away.
- **difficulty**: `straightforward` (one known technique solves it), `moderate`
  (two or three parts have to work together) or `hard` (real trade-offs under
  failure, scale or concurrency).
- **tags**: two to four, most important first, only from this list:
  {{TAGS}}
- **figures**: up to four numbers that define the problem, most important first.
  `value` is the number with its unit, such as `10,000/s`, `50M+`, `5–10 s` or
  `<200 ms`. `label` is at most four words. Use only numbers written in the
  exercise. Return an empty list if it has none.
- **model**: the interactive model that shows the main fix in the worked
  answer, or `null`. Use `null` unless one of these is what the problem is
  really about. A wrong model is worse than none.

## Models

`queue`, for work that arrives faster than it can be handled:

- `inline`: the service does slow work before it replies. The fix is to reply at
  once, put the work in a queue and do it in the background.
- `backlog`: jobs already wait in a backlog, but too few workers handle them.
  The fix is more workers taking jobs from a queue, with retries.
- `limit`: another system accepts only so many calls per second. The fix is to
  queue the calls and send them at that pace.
- `connections`: adding workers uses up the database connections. The fix is a
  limit on workers, or a connection pooler.

`cache`, for the same data being read again and again:

- `uncached`: every read goes to the database. The fix is a cache in front.
- `stampede`: a popular key expires and every request runs the same query. The
  fix is to let one request rebuild it.

`index`, for a slow query on a large table:

- `filter`: the query reads far more rows than it returns. The fix is an index.
- `precompute`: every read adds up or joins many rows. The fix is to keep the
  result ready in a summary table, a materialized view or Redis.

`retries`, for repeated messages:

- `duplicate`: the same event is applied twice. The fix is an idempotency key.
- `storm`: immediate retries keep an overloaded system down. The fix is a limit
  on calls that run at once, and backoff with jitter.

Add the names and numbers the model needs. Names are short, at most 25
characters, and come from the exercise. Leave out what the exercise does not
say.

- `queue`: `item` (one unit of work, such as `payment`), `source`, `service`,
  `target`, and `limit` (per second) or `workers` when stated. For `backlog`,
  `service` is the name of the worker.
- `cache`: `source`, `service`, `target`.
- `index`: `table`, `rows`, `returns` when stated, and `reads` when an index
  already exists but still reads that many rows. For `precompute`, `summary` is
  the name of the place that keeps the ready result.
- `retries`: `item`, `source`, `service`, `target`.

`source` is who sends the work. `target` is the slow system behind the service,
such as `PostgreSQL` or `Payment gateway`. Readers can stop it in the model, so
it must be something that can stop.

## The exercise

{{CHALLENGE}}

## The worked answer

{{SOLUTION}}
