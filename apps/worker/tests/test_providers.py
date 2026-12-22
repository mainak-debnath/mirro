import io
import unittest
import urllib.error
from unittest import mock

from mirro_worker.providers import OpenAICompatibleProvider, ProviderError


class OpenAICompatibleProviderTest(unittest.TestCase):
    def test_the_services_explanation_is_kept_when_a_request_is_refused(self):
        error = urllib.error.HTTPError("u", 404, "Not Found", {}, io.BytesIO(b'{"error":"model gone"}'))
        provider = OpenAICompatibleProvider("k", "https://example.test/v1", "m")
        with mock.patch("urllib.request.urlopen", side_effect=error):
            with self.assertRaises(ProviderError) as caught:
                provider.complete("system", "user")
        self.assertIn("HTTP 404", str(caught.exception))
        self.assertIn("model gone", str(caught.exception))

    def test_posts_to_the_chat_completions_path_of_the_base_url(self):
        provider = OpenAICompatibleProvider("k", "https://example.test/v1/", "m")
        self.assertEqual(provider.url, "https://example.test/v1/chat/completions")


if __name__ == "__main__":
    unittest.main()
