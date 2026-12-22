import unittest

from mirro_worker.config import Config
from mirro_worker.providers import MockProvider
from mirro_worker.runner import handle


class FakeClient:
    def __init__(self):
        self.progress_calls, self.completed, self.failed = [], None, None

    def progress(self, job_id, progress, message):
        self.progress_calls.append((progress, message))

    def complete(self, job_id, result):
        self.completed = (job_id, result)

    def fail(self, job_id, error):
        self.failed = (job_id, error)


CONFIG = Config.from_env({"STAGE_DELAY": "0"})


class HandleTests(unittest.TestCase):
    def test_posts_the_result(self):
        client = FakeClient()
        job = {"id": "j1", "kind": "diagram", "input": {"prompt": "a -> b -> c"}}
        handle(job, client, MockProvider(), CONFIG)
        self.assertEqual(client.completed[0], "j1")
        self.assertEqual(len(client.completed[1]["nodes"]), 3)
        self.assertIsNone(client.failed)
        self.assertTrue(client.progress_calls)

    def test_reports_a_failure_instead_of_crashing(self):
        client = FakeClient()
        handle({"id": "j2", "kind": "dance", "input": {}}, client, MockProvider(), CONFIG)
        self.assertIsNone(client.completed)
        self.assertEqual(client.failed[0], "j2")
        self.assertIn("could not finish", client.failed[1])


class ConfigTests(unittest.TestCase):
    def test_defaults_and_overrides(self):
        config = Config.from_env({"MIRRO_API_URL": "http://x:1/", "OPENROUTER_API_KEY": "k"})
        self.assertEqual(config.api_url, "http://x:1")
        self.assertEqual(config.llm_key, "k")
        self.assertEqual(config.llm_base_url, "https://openrouter.ai/api/v1")
        self.assertIsNone(Config.from_env({}).llm_key)

    def test_any_openai_compatible_service_can_be_configured(self):
        config = Config.from_env(
            {
                "LLM_API_KEY": "g",
                "LLM_BASE_URL": "https://generativelanguage.googleapis.com/v1beta/openai/",
                "LLM_MODEL": "gemini-2.0-flash",
            }
        )
        self.assertEqual(config.llm_key, "g")
        self.assertEqual(config.llm_base_url, "https://generativelanguage.googleapis.com/v1beta/openai")
        self.assertEqual(config.llm_model, "gemini-2.0-flash")


if __name__ == "__main__":
    unittest.main()
