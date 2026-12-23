import json
import re
import urllib.error
import urllib.request
from typing import Protocol

from . import heuristics


class ProviderError(Exception):
    """The model could not be reached or answered with an error."""


class Provider(Protocol):
    name: str

    def complete(self, system: str, user: str) -> str:
        """Return the model's raw text answer (expected to be JSON)."""


class MockProvider:
    """Answers with simple text heuristics. Needs no network and no key."""

    name = "built-in"

    def complete(self, system: str, user: str) -> str:
        data = json.loads(user)
        match = re.match(r"TASK:(\w+)", system)
        task = match.group(1) if match else ""
        if task == "cluster":
            return json.dumps(heuristics.cluster(data["notes"]))
        if task == "diagram":
            return json.dumps(heuristics.diagram(data["prompt"]))
        if task == "summary":
            return json.dumps(heuristics.summarize(data["items"]))
        if task == "critique":
            return json.dumps(heuristics.critique(data["nodes"], data["edges"]))
        raise ProviderError(f"mock model does not know task {task!r}")


class OpenAICompatibleProvider:
    """Talks to any chat endpoint that follows the OpenAI format (OpenRouter, Gemini, Groq, ...)."""

    def __init__(self, api_key: str, base_url: str, model: str, timeout: float = 60.0) -> None:
        self.api_key = api_key
        self.url = f"{base_url.rstrip('/')}/chat/completions"
        self.model = model
        self.timeout = timeout
        self.name = f"{model}"

    def complete(self, system: str, user: str) -> str:
        body = json.dumps(
            {
                "model": self.model,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
            }
        ).encode()
        request = urllib.request.Request(
            self.url,
            data=body,
            headers={
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
                "X-Title": "Mirro",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                payload = json.load(response)
            return payload["choices"][0]["message"]["content"]
        except urllib.error.HTTPError as error:
            # The service explains itself in the body (bad key, unknown model, quota ...).
            detail = error.read().decode("utf-8", "replace").strip().replace("\n", " ")[:300]
            raise ProviderError(f"model request failed: HTTP {error.code} {detail}") from error
        except (urllib.error.URLError, TimeoutError, KeyError, IndexError, json.JSONDecodeError) as error:
            raise ProviderError(f"model request failed: {error}") from error
