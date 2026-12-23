import unittest

from mirro_worker import validation as v


class ExtractJsonTests(unittest.TestCase):
    def test_plain_json(self):
        self.assertEqual(v.extract_json('{"a": 1}'), {"a": 1})

    def test_code_fence_and_chatter(self):
        self.assertEqual(v.extract_json('Sure!\n```json\n{"a": 1}\n```\nHope it helps'), {"a": 1})
        self.assertEqual(v.extract_json('Here you go: {"a": 1} done'), {"a": 1})

    def test_rejects_non_json(self):
        with self.assertRaises(v.InvalidAnswer):
            v.extract_json("no json here")
        with self.assertRaises(v.InvalidAnswer):
            v.extract_json("[1, 2]")


class ClusterTests(unittest.TestCase):
    def test_drops_unknown_and_repeated_ids_and_keeps_forgotten_notes(self):
        data = {"themes": [{"label": "A", "noteIds": ["1", "ghost", "2"]}, {"label": "B", "noteIds": ["2", "3"]}]}
        result = v.validate_cluster(data, ["1", "2", "3", "4"])
        self.assertEqual(result["themes"][0], {"label": "A", "noteIds": ["1", "2"]})
        self.assertEqual(result["themes"][1], {"label": "B", "noteIds": ["3"]})
        self.assertEqual(result["themes"][2], {"label": "Other", "noteIds": ["4"]})

    def test_rejects_an_answer_with_no_usable_theme(self):
        with self.assertRaises(v.InvalidAnswer):
            v.validate_cluster({"themes": [{"label": "", "noteIds": ["x"]}]}, ["1"])


    def test_a_single_theme_is_rejected_when_two_are_wanted(self):
        data = {"themes": [{"label": "Ideas", "noteIds": ["1", "2", "3", "4"]}]}
        with self.assertRaises(v.InvalidAnswer) as caught:
            v.validate_cluster(data, ["1", "2", "3", "4"], min_themes=2)
        self.assertIn("at least 2 themes", str(caught.exception))
        self.assertEqual(len(v.validate_cluster(data, ["1", "2", "3", "4"])["themes"]), 1)

    def test_a_forgotten_note_does_not_turn_one_theme_into_two(self):
        data = {"themes": [{"label": "Ideas", "noteIds": ["1", "2", "3"]}]}
        with self.assertRaises(v.InvalidAnswer):
            v.validate_cluster(data, ["1", "2", "3", "4"], min_themes=2)


class DiagramTests(unittest.TestCase):
    def test_removes_edges_to_unknown_nodes_and_fixes_shapes(self):
        data = {
            "nodes": [{"id": "a", "label": "Start", "shape": "circle"}, {"id": "b", "label": "End"}],
            "edges": [{"from": "a", "to": "b", "label": "go"}, {"from": "a", "to": "zzz"}],
        }
        result = v.validate_diagram(data)
        self.assertEqual([n["shape"] for n in result["nodes"]], ["rect", "rect"])
        self.assertEqual(result["edges"], [{"from": "a", "to": "b", "label": "go"}])

    def test_needs_nodes(self):
        with self.assertRaises(v.InvalidAnswer):
            v.validate_diagram({"nodes": []})


class SummaryTests(unittest.TestCase):
    def test_cleans_action_items(self):
        result = v.validate_summary({"summary": " Good. ", "actionItems": ["Do it", "", 5]})
        self.assertEqual(result, {"summary": "Good.", "actionItems": ["Do it", "5"]})

    def test_needs_a_summary(self):
        with self.assertRaises(v.InvalidAnswer):
            v.validate_summary({"summary": " "})


if __name__ == "__main__":
    unittest.main()
