// The order in which the arrows of a flow diagram are played. An arrow is
// { from, to, text }, and a step is a list of arrows that move together.

/** Authors often number the arrows: "3. Enqueue the job", "(2b) Retry". */
export function numberOf({ text = "" }) {
  const [, number, letter] = text.match(/^\(?(?:step )?(\d+)([a-z]?)[.):](?=\s|$)/i) ?? [];
  return number ? Number(number) + (letter ? letter.toLowerCase().charCodeAt(0) - 96 : 0) / 100 : null;
}

/** Numbered arrows, one step for each number. */
function byNumber(arrows) {
  const steps = new Map();
  for (const arrow of arrows) {
    const number = numberOf(arrow);
    if (number !== null) steps.set(number, [...(steps.get(number) ?? []), arrow]);
  }
  return [...steps].sort(([a], [b]) => a - b).map(([, step]) => step);
}

/** Every arrow leaves as soon as something has reached its start. */
function byDistance(arrows, starts) {
  const steps = [];
  const visited = new Set(starts);
  let reached = [...starts];
  let left = arrows;
  while (left.length) {
    let step = left.filter((arrow) => reached.includes(arrow.from));
    if (!step.length) step = [left[0]]; // a part that nothing points to
    left = left.filter((arrow) => !step.includes(arrow));
    const free = step.filter((arrow) => numberOf(arrow) === null);
    steps.push(...byNumber(step), ...(free.length ? [free] : []));
    reached = [...new Set(step.map((arrow) => arrow.to))].filter((id) => !visited.has(id));
    reached.forEach((id) => visited.add(id));
  }
  return steps;
}

/** The shortest way along `arrows` from one of `starts` to `goal`. */
function wayTo(goal, arrows, starts) {
  const ways = new Map([...starts].map((id) => [id, []]));
  for (const [id, way] of ways) {
    if (id === goal) return way;
    // A Map also visits what is added while it is being read.
    for (const arrow of arrows) if (arrow.from === id && !ways.has(arrow.to)) ways.set(arrow.to, [...way, arrow]);
  }
  return [];
}

/** The boxes that nothing leads to. An arrow that closes a circle is a reply,
 *  so it does not count. */
function startsOf(arrows) {
  const onward = [];
  const leads = (from, to, seen = new Set()) => {
    if (from === to) return true;
    if (seen.has(from)) return false;
    seen.add(from);
    return onward.some((arrow) => arrow.from === from && leads(arrow.to, to, seen));
  };
  for (const arrow of arrows) if (!leads(arrow.to, arrow.from)) onward.push(arrow);
  const targets = new Set(onward.map((arrow) => arrow.to));
  return [...new Set(arrows.map((arrow) => arrow.from))].filter((id) => !targets.has(id));
}

export function stepsOf(arrows) {
  const starts = startsOf(arrows);
  const numbered = byNumber(arrows);
  const labelled = arrows.filter((arrow) => arrow.text).length;
  if (numbered.length < 2 || numbered.flat().length < labelled / 2) return byDistance(arrows, starts);

  // Follow the numbers. Arrows without one are played on the way to the start
  // of the next number, and what then is left comes last.
  const steps = [];
  const reached = new Set();
  let free = arrows.filter((arrow) => numberOf(arrow) === null);
  const play = (step) => {
    steps.push(step);
    free = free.filter((arrow) => !step.includes(arrow));
    for (const { from, to } of step) reached.add(from).add(to);
  };
  for (const step of numbered) {
    for (const arrow of wayTo(step[0].from, free, reached.size ? reached : starts)) play([arrow]);
    play(step);
  }
  return [...steps, ...byDistance(free, reached)];
}
