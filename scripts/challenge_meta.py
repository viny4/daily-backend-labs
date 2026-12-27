"""The details the website shows for one challenge: title, tags, key numbers.

A model writes them, so each part is checked before it is kept. A part that
fails is left out with a warning, because the site has a plainer fallback for
every one of them and a wrong number is worse than a missing one.
"""

from __future__ import annotations

import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent

# Shared with the site, so the two can never disagree about a tag or a model.
VOCABULARY = json.loads((ROOT / "site" / "vocabulary.json").read_text())

MAX_TITLE = 80
MAX_SUMMARY = 170
MAX_LABEL = 32

SCALES = {
    "k": 1e3, "K": 1e3, "M": 1e6, "B": 1e9,
    "hundred": 1e2, "thousand": 1e3, "million": 1e6, "billion": 1e9,
}
WORDS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6,
    "seven": 7, "eight": 8, "nine": 9, "ten": 10, "twelve": 12, "dozen": 12,
    "double": 2, "twice": 2, "triple": 3, "tenfold": 10,
    "tens": 10, "hundreds": 1e2, "thousands": 1e3, "millions": 1e6, "billions": 1e9,
}

DIGITS = re.compile(
    r"(?<![\w.])(\d[\d,]*(?:\.\d+)?)"
    r"(?:[\s-]*(hundred|thousand|million|billion)\b|([kKMB])\b)?"
)
SPELLED = re.compile(
    r"\b(" + "|".join(sorted(WORDS, key=len, reverse=True)) + r")"
    r"(?:[\s-]+(?:of[\s-]+)?(hundred|thousand|million|billion)s?)?\b"
)
BARE_SCALE = re.compile(r"\b(hundred|thousand|million|billion)\b")
MILLISECONDS = re.compile(r"(\d[\d,.]*)(?:\s*(?:-|–|to)\s*(\d[\d,.]*))?\s*ms\b")


def numbers_in(text: str) -> set[float]:
    """Every quantity in the text, so "tens of millions" matches "10M+"."""
    found = set()
    for digits, scale, letter in DIGITS.findall(text):
        value = float(digits.replace(",", ""))
        found.add(value * SCALES.get(scale or letter, 1))

    lowered = text.lower()
    for word, scale in SPELLED.findall(lowered):
        found.add(WORDS[word] * SCALES.get(scale, 1))
    # "a few hundred", "a million"
    found.update(SCALES[scale] for scale in BARE_SCALE.findall(lowered))
    return found


def seconds_in(text: str) -> set[float]:
    """Millisecond values in seconds: "4,500 ms" may be shown as "4.5 s"."""
    return {
        float(number.replace(",", "")) / 1000
        for pair in MILLISECONDS.findall(text)
        for number in pair
        if number
    }


def is_stated(value: str, question: str) -> bool:
    """Whether the question really mentions this figure."""
    numbers = numbers_in(value)
    if numbers:
        # "one server" and "no data loss" are often implied rather than written.
        return numbers - {0, 1} <= numbers_in(question) | seconds_in(question)
    words = re.findall(r"[a-z]{4,}", value.lower())
    return bool(words) and all(word in question.lower() for word in words)


def parse_reply(reply: str) -> dict:
    """The JSON object in a model reply, with or without a code fence."""
    start, end = reply.find("{"), reply.rfind("}")
    if start == -1 or end < start:
        raise ValueError("the reply is not JSON")
    try:
        details = json.loads(reply[start : end + 1])
    except json.JSONDecodeError as error:
        raise ValueError(f"the reply is not valid JSON ({error})") from error
    return details


def one_line(value: object) -> str:
    return re.sub(r"\s+", " ", value).strip() if isinstance(value, str) else ""


def clean_figures(raw: object, question: str, warnings: list[str]) -> list[dict]:
    figures = []
    for figure in raw if isinstance(raw, list) else []:
        value = one_line(figure.get("value")) if isinstance(figure, dict) else ""
        label = one_line(figure.get("label")) if isinstance(figure, dict) else ""
        if not value or not label or len(value) > 20 or len(label) > MAX_LABEL:
            warnings.append(f"figure {figure!r} is incomplete or too long")
        elif not is_stated(value, question):
            warnings.append(f"figure {value!r} is not in the question")
        else:
            figures.append({"value": value, "label": label})
    return figures[:4]


def clean_model(raw: object, question: str, warnings: list[str]) -> dict | None:
    if raw is None:
        return None
    kind = one_line(raw.get("kind")) if isinstance(raw, dict) else ""
    variant = one_line(raw.get("variant")) if isinstance(raw, dict) else ""
    known = VOCABULARY["models"].get(kind)
    if not known or variant not in known["variants"]:
        warnings.append(f"unknown live model {raw!r}")
        return None

    model = {"kind": kind, "variant": variant}
    for name in known["labels"]:
        if label := one_line(raw.get(name)):
            if len(label) <= MAX_LABEL:
                model[name] = label
            else:
                warnings.append(f"model {name} {label!r} is too long")
    for name in known["numbers"]:
        number = raw.get(name)
        if number is None:
            continue
        if not isinstance(number, (int, float)) or isinstance(number, bool) or number <= 0:
            warnings.append(f"model {name} {number!r} is not a positive number")
        elif number > 1 and number not in numbers_in(question):
            warnings.append(f"model {name} {number!r} is not in the question")
        else:
            model[name] = int(number) if float(number).is_integer() else number
    return model


def clean_details(raw: object, question: str) -> tuple[dict, list[str]]:
    """Checked details, plus a warning for each part that was left out.

    Raises ValueError without a usable title and summary: those two are the
    reason the file exists, and the site writes better ones from the question.
    """
    if not isinstance(raw, dict):
        raise ValueError("the reply is not a JSON object")

    title = one_line(raw.get("title")).rstrip(".")
    summary = one_line(raw.get("summary"))
    if not 10 <= len(title) <= MAX_TITLE:
        raise ValueError(f"unusable title {title!r}")
    if not 20 <= len(summary) <= MAX_SUMMARY:
        raise ValueError(f"unusable summary {summary!r}")

    warnings: list[str] = []
    details: dict = {"title": title, "summary": summary}

    difficulty = one_line(raw.get("difficulty"))
    if difficulty in VOCABULARY["difficulty"]:
        details["difficulty"] = difficulty
    else:
        warnings.append(f"unknown difficulty {raw.get('difficulty')!r}")

    tags = raw.get("tags") if isinstance(raw.get("tags"), list) else []
    tags = list(dict.fromkeys(one_line(tag) for tag in tags))
    details["tags"] = [tag for tag in tags if tag in VOCABULARY["tags"]][:4]
    warnings += [f"unknown tag {tag!r}" for tag in tags if tag not in VOCABULARY["tags"]]

    details["figures"] = clean_figures(raw.get("figures"), question, warnings)
    details["model"] = clean_model(raw.get("model"), question, warnings)
    return details, warnings


def to_json(details: dict) -> str:
    return json.dumps(details, indent=2, ensure_ascii=False) + "\n"
