import json
import unittest

from mirro_worker.providers import MockProvider, ProviderError
from mirro_worker.tasks import run_job


class Scripted:
    """A model that returns prepared answers one after another."""

    name = "scripted"

    def __init__(self, *answers):
        self.answers = list(answers)
        self.calls = []

    def complete(self, system, user):
        self.calls.append(user)
        answer = self.answers.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


NOTES = {"notes": [{"id": "1", "text": "slow deploys"}, {"id": "2", "text": "deploys fail"}]}


class RunJobTests(unittest.TestCase):
    def test_mock_model_runs_every_kind_and_reports_progress(self):
        steps = []
        run = lambda kind, data: run_job(kind, data, MockProvider(), lambda p, m: steps.append((p, m)))  # noqa: E731
        self.assertEqual(run("cluster", NOTES)["themes"][0]["label"], "Deploy")
        self.assertEqual(len(run("diagram", {"prompt": "a -> b"})["nodes"]), 2)
        self.assertIn("summary", run("summary", {"items": [{"type": "sticky", "text": "Fix it"}]}))
        self.assertEqual([p for p, _ in steps[:3]], [10, 35, 85])

    def test_a_bad_answer_is_retried_with_the_problem_spelled_out(self):
        good = json.dumps({"themes": [{"label": "Deploys", "noteIds": ["1", "2"]}]})
        model = Scripted("not json at all", good)
        result = run_job("cluster", NOTES, model, lambda p, m: None)
        self.assertEqual(result["themes"][0]["label"], "Deploys")
        self.assertIn("previous answer was rejected", model.calls[1])

    def test_falls_back_to_the_built_in_model_when_the_real_one_keeps_failing(self):
        messages = []
        model = Scripted("nope", "still nope")
        result = run_job("cluster", NOTES, model, lambda p, m: messages.append(m))
        self.assertEqual(result["themes"][0]["label"], "Deploy")
        self.assertTrue(any("built-in" in m for m in messages))

    def test_a_one_theme_answer_for_many_notes_is_sent_back_and_the_second_try_is_used(self):
        many = {"notes": [{"id": str(i), "text": t} for i, t in enumerate(
            ["slow deploys", "ci takes forever", "great team spirit", "loved the offsite"], 1)]}
        lumped = json.dumps({"themes": [{"label": "Ideas", "noteIds": ["1", "2", "3", "4"]}]})
        split = json.dumps({"themes": [{"label": "Delivery", "noteIds": ["1", "2"]}, {"label": "Culture", "noteIds": ["3", "4"]}]})
        model = Scripted(lumped, split)
        result = run_job("cluster", many, model, lambda p, m: None)
        self.assertEqual([t["label"] for t in result["themes"]], ["Delivery", "Culture"])
        self.assertIn("at least 2 themes", model.calls[1])

    def test_a_model_that_keeps_lumping_falls_back_and_the_job_still_succeeds(self):
        # The notes share no words, so the built-in facilitator itself answers with one theme: that must not fail the job.
        many = {"notes": [{"id": str(i), "text": t} for i, t in enumerate(["alpha", "bravo", "charlie", "delta"], 1)]}
        lumped = json.dumps({"themes": [{"label": "Ideas", "noteIds": ["1", "2", "3", "4"]}]})
        messages = []
        result = run_job("cluster", many, Scripted(lumped, lumped), lambda p, m: messages.append(m))
        self.assertEqual(len(result["themes"]), 1)
        self.assertTrue(any("built-in" in m for m in messages))

    def test_two_notes_may_be_one_theme(self):
        lumped = json.dumps({"themes": [{"label": "Deploys", "noteIds": ["1", "2"]}]})
        model = Scripted(lumped)
        self.assertEqual(len(run_job("cluster", NOTES, model, lambda p, m: None)["themes"]), 1)
        self.assertEqual(len(model.calls), 1)

    def test_falls_back_when_the_model_is_unreachable(self):
        model = Scripted(ProviderError("down"))
        result = run_job("diagram", {"prompt": "a -> b"}, model, lambda p, m: None)
        self.assertEqual(len(result["nodes"]), 2)

    def test_progress_text_stays_within_the_servers_limit(self):
        reports = []
        model = Scripted(ProviderError("x" * 500), ProviderError("x" * 500))
        run_job("cluster", NOTES, model, lambda progress, message: reports.append(message))
        self.assertTrue(all(len(message) <= 200 for message in reports))

    def test_unknown_job_kind(self):
        with self.assertRaises(ValueError):
            run_job("dance", {}, MockProvider(), lambda p, m: None)


if __name__ == "__main__":
    unittest.main()


DESIGN = {
    "nodes": [
        {"id": "a", "type": "rect", "text": "Web app"},
        {"id": "b", "type": "rect", "text": "API server"},
        {"id": "c", "type": "ellipse", "text": "Postgres database"},
        {"id": "d", "type": "rect", "text": "Send email"},
    ],
    "edges": [{"from": "a", "to": "b"}, {"from": "b", "to": "c"}, {"from": "b", "to": "d"}],
}


class CritiqueTests(unittest.TestCase):
    def test_built_in_review_finds_classic_gaps_and_points_at_the_box(self):
        result = run_job("critique", DESIGN, MockProvider(), lambda p, m: None)
        by_text = " ".join(c["text"] for c in result["comments"])
        self.assertIn("cache", by_text)
        self.assertIn("queue", by_text)
        self.assertIn("monitoring", by_text)
        database_comment = next(c for c in result["comments"] if "cache" in c["text"])
        self.assertEqual(database_comment["objectId"], "c")
        self.assertLessEqual(len(result["comments"]), 6)

    def test_unknown_ids_from_a_model_become_board_level_comments(self):
        answer = json.dumps({"comments": [{"objectId": "ghost", "text": "Add a cache."}, {"objectId": "c", "text": "Add a replica."}]})
        result = run_job("critique", DESIGN, Scripted(answer), lambda p, m: None)
        self.assertEqual([c["objectId"] for c in result["comments"]], [None, "c"])

    def test_a_model_that_fails_twice_falls_back_to_the_built_in_review(self):
        model = Scripted("nope", "still nope")
        result = run_job("critique", DESIGN, model, lambda p, m: None)
        self.assertTrue(result["comments"])
