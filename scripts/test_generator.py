"""Run with: python -m unittest discover scripts"""

from __future__ import annotations

import contextlib
import io
import json
import os
import pathlib
import tempfile
import unittest
from unittest import mock

import generate_challenge as generator
from challenge_meta import clean_details, is_stated, numbers_in, parse_reply

QUESTION = """# 2026-01-05 — PostgreSQL

## Scenario

The `orders` table holds hundreds of millions of rows and gains 10,000 rows per
second. The p99 latency is 4,500ms, up from 100-200ms. Reports take hours, a
single worker runs every five minutes, and 80 million rows are active.
"""

DETAILS = {
    "title": "Reports on the orders table take hours",
    "summary": "One worker reads the whole table every five minutes and never catches up.",
    "difficulty": "moderate",
    "tags": ["indexing", "queues"],
    "figures": [{"value": "10,000/s", "label": "new rows"}],
    "model": {"kind": "index", "variant": "filter", "table": "orders", "rows": 80000000},
}


def quiet():
    return contextlib.redirect_stderr(io.StringIO())


class Numbers(unittest.TestCase):
    def test_reads_digits_scales_and_words(self):
        for text, number in [
            ("10,000 rows", 1e4), ("50M+", 5e7), ("1.2 million", 1.2e6), ("25k", 25e3),
            ("tens of thousands", 1e4), ("hundreds of millions", 1e8), ("a few hundred", 100),
            ("a 15-minute job", 15), ("ten times", 10), ("512 MB", 512),
        ]:
            self.assertIn(number, numbers_in(text), text)

    def test_ignores_digits_inside_names(self):
        self.assertEqual(numbers_in("p99 of v2"), set())

    def test_a_figure_must_come_from_the_question(self):
        for value in ["10,000/s", "100M+", "4.5 s", "100–200 ms", "Hours", "1", "80M", "5 min"]:
            self.assertTrue(is_stated(value, QUESTION), value)
        for value in ["20,000/s", "99.9%", "Weeks", "3×"]:
            self.assertFalse(is_stated(value, QUESTION), value)


class Details(unittest.TestCase):
    def test_correct_details_pass_unchanged(self):
        self.assertEqual(clean_details(DETAILS, QUESTION), (DETAILS, []))

    def test_wrong_parts_are_left_out(self):
        details, warnings = clean_details(
            {
                **DETAILS,
                "difficulty": ["hard"],
                "tags": ["indexing", "blockchain", "indexing", {}],
                "figures": [{"value": "77 s", "label": "invented"}, "nonsense"],
                "model": {"kind": "queue", "variant": "limit", "limit": 42, "item": "order"},
            },
            QUESTION,
        )
        self.assertNotIn("difficulty", details)
        self.assertEqual(details["tags"], ["indexing"])
        self.assertEqual(details["figures"], [])
        self.assertEqual(details["model"], {"kind": "queue", "variant": "limit", "item": "order"})
        self.assertEqual(len(warnings), 6)

    def test_unknown_model_becomes_none(self):
        for model in [{"kind": "queue", "variant": "filter"}, {"kind": []}, "queue"]:
            with self.subTest(model=model):
                details, warnings = clean_details({**DETAILS, "model": model}, QUESTION)
                self.assertIsNone(details["model"])
                self.assertEqual(len(warnings), 1)

    def test_no_title_or_summary_is_an_error(self):
        for broken in [{**DETAILS, "title": ""}, {**DETAILS, "summary": None}, [], None]:
            with self.assertRaises(ValueError):
                clean_details(broken, QUESTION)

    def test_reply_may_be_fenced(self):
        self.assertEqual(parse_reply('```json\n{"a": 1}\n```'), {"a": 1})
        for reply in ["", "no json", "{broken}"]:
            with self.assertRaises(ValueError):
                parse_reply(reply)


class Run(unittest.TestCase):
    """The whole script, with only the network call replaced."""

    def setUp(self):
        self.folder = pathlib.Path(tempfile.mkdtemp())
        self.challenges = self.folder / "challenges"
        for name, value in {
            "ROOT": self.folder,
            "CHALLENGES": self.challenges,
            "DETAILS": self.challenges / "meta",
            "unmerged_challenges": dict,
        }.items():
            patcher = mock.patch.object(generator, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.document = self.challenges / "2026-01-05.md"
        self.details = self.challenges / "meta" / "2026-01-05.json"

    def run_script(self, *args, replies):
        env = {"GEMINI_API_KEY": "test", "GITHUB_OUTPUT": ""}
        with (
            mock.patch.object(generator, "call_gemini", side_effect=replies) as call,
            mock.patch("sys.argv", ["generate_challenge.py", "--date", "2026-01-05", *args]),
            mock.patch.dict(os.environ, env),
            contextlib.redirect_stdout(io.StringIO()),
            quiet(),
        ):
            return generator.main(), call.call_count

    def test_writes_the_challenge_and_its_details(self):
        body = QUESTION.partition("\n\n")[2]
        code, calls = self.run_script(replies=[body, "### 1. Answer", json.dumps(DETAILS)])
        self.assertEqual((code, calls), (0, 3))
        self.assertIn("## Worked answer\n\n### 1. Answer", self.document.read_text())
        self.assertEqual(json.loads(self.details.read_text()), DETAILS)

    def test_a_failed_details_call_still_publishes_the_challenge(self):
        for failure in [SystemExit("HTTP 503"), "not json", '{"title": "x"}', TypeError("bug")]:
            with self.subTest(failure=failure):
                code, _ = self.run_script("--force", replies=["## Scenario", "### 1. A", failure])
                self.assertEqual(code, 0)
                self.assertTrue(self.document.exists())
                self.assertFalse(self.details.exists())

    def test_a_new_answer_keeps_corrected_details(self):
        self.challenges.joinpath("meta").mkdir(parents=True)
        self.document.write_text(generator.render(QUESTION, "### 1. Old"))
        self.details.write_text('{"title": "Corrected by hand"}')
        code, calls = self.run_script("--answer", replies=["### 1. New"])
        self.assertEqual((code, calls), (0, 1))
        self.assertIn("### 1. New", self.document.read_text())
        self.assertIn("Corrected by hand", self.details.read_text())

    def test_describe_changes_only_the_details(self):
        self.challenges.mkdir()
        self.document.write_text(generator.render(QUESTION, "### 1. Answer"))
        before = self.document.read_text()
        code, calls = self.run_script("--describe", replies=[json.dumps(DETAILS)])
        self.assertEqual((code, calls), (0, 1))
        self.assertEqual(self.document.read_text(), before)
        self.assertEqual(json.loads(self.details.read_text()), DETAILS)


if __name__ == "__main__":
    unittest.main()
