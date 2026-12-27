// Lists what would look wrong on the site, as Markdown for a pull request:
//   node check.mjs 2026-08-07      one day
//   node check.mjs                 every day in ../challenges
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadChallenges } from "./lib/challenges.mjs";
import { checkChallenge } from "./lib/check.mjs";
import { loadDetails } from "./lib/details.mjs";

const directory = join(dirname(fileURLToPath(import.meta.url)), "../challenges");
const wanted = process.argv.slice(2);
const skipped = [];
const challenges = loadChallenges(directory, (problem) => skipped.push(problem));

const lines = skipped.filter((problem) => !wanted.length || wanted.some((date) => problem.includes(date)));
for (const date of wanted) {
  if (!challenges.some((c) => c.date === date) && !lines.some((line) => line.includes(date))) lines.push(`There is no challenge for ${date}.`);
}
for (const challenge of challenges) {
  if (wanted.length && !wanted.includes(challenge.date)) continue;
  challenge.details = loadDetails(directory, challenge);
  for (const problem of await checkChallenge(challenge)) lines.push(wanted.length === 1 ? problem : `${challenge.date}: ${problem}`);
}

console.log(lines.length ? lines.map((line) => `- ${line}`).join("\n") : "- Nothing found.");
process.exitCode = lines.length ? 1 : 0;
