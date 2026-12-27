// Finds what would look wrong on the page of a challenge. It uses the code that
// builds the page, and it cannot tell whether an answer is right.
import { render } from "./markdown.mjs";
import { eachLine } from "./text.mjs";

const isOpen = (markdown) => eachLine(markdown, () => {});

/** GitHub notifies nobody about an @name in code, and links no #12. */
const asCode = (text) => `\`${text.replace(/\s+/g, " ").replaceAll("`", "'")}\``;

/** One sentence per problem. They go into pull requests, so generated text only
 *  ever appears in them as code. */
export async function checkChallenge(challenge) {
  const { question, answer, deliverables, further } = challenge;
  const found = challenge.details.problems.map((problem) => `Details for the site: ${asCode(problem)}.`);

  if (!question) found.push("The question is empty.");
  if (!answer) return [...found, "There is no answer yet."];

  for (const [name, text] of [["question", question], ["answer", answer]]) {
    if (isOpen(text)) found.push(`A code block in the ${name} is never closed, so the text after it is shown as code.`);
    const problems = [];
    await render(text, "check", 2, problems);
    for (const problem of problems) found.push(`In the ${name}, ${problem}.`);
  }

  const { items } = deliverables;
  if (!items.length) found.push("There is no numbered list of deliverables, so the answer is shown as one piece.");
  else if (!items[0].answer) found.push("The headings of the answer do not match the deliverables, so it is shown as one piece.");
  else for (const { number, answer: parts } of items) if (!parts.length) found.push(`Deliverable ${number} has no part in the answer.`);

  if (!further.question) found.push('There is no "Going further" question.');
  else if (!further.answer) found.push('The "Going further" question is not answered.');
  return found;
}
