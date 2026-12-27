// Builds the static site into site/dist from the merged challenge files.
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadChallenges } from "./lib/challenges.mjs";
import { loadDetails } from "./lib/details.mjs";
import { challengePage, homePage, notFoundPage, searchIndex } from "./lib/pages.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));

const FONTS = {
  "plex-sans.woff2": "@fontsource-variable/ibm-plex-sans/files/ibm-plex-sans-latin-wdth-normal.woff2",
  "plex-mono.woff2": "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2",
  "plex-mono-bold.woff2": "@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2",
  "LICENSE.txt": "@fontsource-variable/ibm-plex-sans/LICENSE",
};

/** `warn` is told about everything that made a page plainer than it could be. */
export async function build(challengeDir, outDir, warn = console.warn) {
  const challenges = loadChallenges(challengeDir, warn);
  if (!challenges.length) throw new Error(`no challenges found in ${challengeDir}`);
  for (const challenge of challenges) {
    challenge.details = loadDetails(challengeDir, challenge);
    for (const problem of challenge.details.problems) warn(`${challenge.date}: ${problem}`);
  }

  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(join(outDir, "fonts"), { recursive: true });
  cpSync(join(HERE, "static"), outDir, { recursive: true });
  for (const [name, source] of Object.entries(FONTS)) {
    cpSync(join(HERE, "node_modules", source), join(outDir, "fonts", name));
  }

  for (const challenge of challenges) {
    mkdirSync(join(outDir, challenge.date));
    writeFileSync(join(outDir, challenge.date, "index.html"), await challengePage(challenge, challenges));
  }
  writeFileSync(join(outDir, "index.html"), homePage(challenges));
  writeFileSync(join(outDir, "404.html"), notFoundPage());
  writeFileSync(join(outDir, "search.json"), searchIndex(challenges));
  return challenges;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [from = join(HERE, "../challenges"), to = join(HERE, "dist")] = process.argv.slice(2);
  const built = await build(from, to);
  console.log(`built ${built.length} challenges, latest ${built[0].date}`);
}
