# The generator

`generate_challenge.py` writes the challenge of the day, its worked answer and the
details for the site.

## Running it manually

```bash
export GEMINI_API_KEY=...

python scripts/generate_challenge.py                # today's topic, with answer
python scripts/generate_challenge.py --topic Kafka  # override
python scripts/generate_challenge.py --dry-run      # print, write nothing
python scripts/generate_challenge.py --list-models  # what your key supports

# answer a challenge that already exists, or redo one that came back wrong
python scripts/generate_challenge.py --answer --date 2026-08-10

# only write its title, tags and key numbers for the site
python scripts/generate_challenge.py --describe --date 2026-08-10
```

Each full run is three API calls — one for the question, one for the answer, and
a small one for the details that the site shows. If the last one fails, the
challenge is published without them.

Standard library only — no dependencies to install or keep updated.

If the API returns a 404, the model id has been renamed or retired. Run
`--list-models` and set the `GEMINI_MODEL` repository variable to one of the
ids it prints.

## Setup

1. Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey)
2. **Settings → Secrets and variables → Actions → New repository secret**
   `GEMINI_API_KEY`
3. Optionally set a repository *variable* `GEMINI_MODEL` to pin a model
4. **Actions → Daily challenge → Run workflow** to test it without waiting for
   the 09:00 schedule
5. For the site, import the repository into Cloudflare Pages with the settings
   under [The site](../README.md#the-site)

The schedule is `30 3 * * *` (03:30 UTC = 09:00 IST). GitHub's cron is
best-effort and can lag under load, so treat it as "some time in the morning".

## How duplicates are prevented

Two separate guards, because the model has no memory and the workflow can be
re-run at any time:

| Risk | Guard |
| --- | --- |
| Two challenges for the same date | The workflow skips, and the generator exits, if `challenges/YYYY-MM-DD.md` is already on `main` |
| A second PR for a day already open | The workflow skips if the branch `challenge/YYYY-MM-DD` exists on the remote — checked before calling the API, so a re-run costs nothing |
| **The same problem set twice on different dates** | The last 40 challenges are summarised into the prompt as a "do not repeat these" list |

The second is the one that actually matters over a year. Without it the model
would happily reissue "the invoices table got slow, design the indexes" every
few Mondays, because each run is a blank slate. Feeding the history back in is
what keeps a 365-day series varied.

The history is read from `main` *and* from any open `challenge/*` branch. A day
sitting in an unmerged PR still counts as used — without that, an unmerged day
is a day the model is free to reissue.
