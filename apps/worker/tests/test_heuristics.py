import unittest

from mirro_worker import heuristics


def notes(*texts):
    return [{"id": f"n{i}", "text": t} for i, t in enumerate(texts)]


class ClusterTests(unittest.TestCase):
    def test_groups_notes_that_share_a_word(self):
        result = heuristics.cluster(
            notes("Slow deploys", "Deploys fail on Friday", "Flaky tests", "Tests take too long", "Lunch")
        )
        by_label = {t["label"]: set(t["noteIds"]) for t in result["themes"]}
        self.assertEqual(by_label["Deploy"], {"n0", "n1"})
        self.assertEqual(by_label["Test"], {"n2", "n3"})
        self.assertEqual(by_label["Other ideas"], {"n4"})

    def test_every_note_lands_in_exactly_one_theme(self):
        data = notes("alpha beta", "beta gamma", "gamma delta", "epsilon", "alpha")
        placed = [i for t in heuristics.cluster(data)["themes"] for i in t["noteIds"]]
        self.assertEqual(sorted(placed), sorted(n["id"] for n in data))

    def test_notes_with_nothing_in_common_still_get_a_group(self):
        result = heuristics.cluster(notes("apple", "river", "castle"))
        self.assertEqual(len(result["themes"]), 1)
        self.assertEqual(len(result["themes"][0]["noteIds"]), 3)


class DiagramTests(unittest.TestCase):
    def test_arrows_become_a_chain(self):
        result = heuristics.diagram("user logs in -> server checks password -> show dashboard")
        self.assertEqual([n["label"] for n in result["nodes"]], ["User logs in", "Server checks password", "Show dashboard"])
        self.assertEqual([n["shape"] for n in result["nodes"]], ["ellipse", "rect", "ellipse"])
        self.assertEqual(result["edges"], [{"from": "n1", "to": "n2"}, {"from": "n2", "to": "n3"}])

    def test_words_like_then_and_numbering_are_understood(self):
        labels = [n["label"] for n in heuristics.diagram("1. plan work\n2. build it, then ship it")["nodes"]]
        self.assertEqual(labels, ["Plan work", "Build it", "Ship it"])

    def test_a_single_idea_is_one_node(self):
        result = heuristics.diagram("checkout")
        self.assertEqual(len(result["nodes"]), 1)
        self.assertEqual(result["edges"], [])


class SummaryTests(unittest.TestCase):
    def test_picks_out_action_items_and_topics(self):
        items = [
            {"type": "sticky", "text": "Fix slow deploys"},
            {"type": "sticky", "text": "Deploys break on Friday"},
            {"type": "sticky", "text": "Great teamwork this sprint"},
            {"type": "frame", "text": "Retro"},
        ]
        result = heuristics.summarize(items)
        self.assertIn("3 items", result["summary"])
        self.assertIn("Retro", result["summary"])
        self.assertIn("deploy", result["summary"])
        self.assertEqual(result["actionItems"], ["Fix slow deploys"])

    def test_always_offers_a_next_step(self):
        result = heuristics.summarize([{"type": "sticky", "text": "Great teamwork"}])
        self.assertEqual(len(result["actionItems"]), 1)


if __name__ == "__main__":
    unittest.main()
