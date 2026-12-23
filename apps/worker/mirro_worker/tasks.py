import json
import logging
from collections.abc import Callable

from . import prompts, validation
from .providers import MockProvider, Provider, ProviderError

log = logging.getLogger("mirro_worker")
Report = Callable[[int, str], None]
MAX_ATTEMPTS = 2


def _ask(provider: Provider, system: str, payload: dict, check: Callable[[dict], dict]) -> dict:
    """Ask, parse and validate. On a bad answer, tell the model what was wrong and try once more."""
    user = json.dumps(payload)
    last_problem = ""
    for attempt in range(MAX_ATTEMPTS):
        message = user if attempt == 0 else f"{user}\n\nYour previous answer was rejected: {last_problem}. Reply again with corrected JSON only."
        raw = provider.complete(system, message)
        try:
            return check(validation.extract_json(raw))
        except validation.InvalidAnswer as problem:
            last_problem = str(problem)
    raise validation.InvalidAnswer(last_problem)


def run_job(kind: str, data: dict, provider: Provider, report: Report, pause: Callable[[], None] = lambda: None) -> dict:
    """Do one job and return its result. `report(progress, message)` keeps the user informed."""
    fallback_check = None
    if kind == "cluster":
        system = prompts.CLUSTER
        payload = {"notes": data["notes"]}
        ids = [n["id"] for n in data["notes"]]
        # With four or more notes, "everything is one theme" is not an answer. The model is asked
        # again; the built-in fallback may still return a single theme, so it is held to less.
        wanted = 2 if len(ids) >= 4 else 1
        check = lambda answer: validation.validate_cluster(answer, ids, wanted)  # noqa: E731
        fallback_check = lambda answer: validation.validate_cluster(answer, ids)  # noqa: E731
        reading, thinking = f"Reading {len(ids)} notes", "Finding themes"
    elif kind == "diagram":
        system, payload = prompts.DIAGRAM, {"prompt": data["prompt"]}
        check = validation.validate_diagram
        reading, thinking = "Reading your description", "Drawing the diagram"
    elif kind == "summary":
        system, payload = prompts.SUMMARY, {"items": data["items"]}
        check = validation.validate_summary
        reading, thinking = f"Reading {len(data['items'])} items", "Writing the summary"
    elif kind == "critique":
        system = prompts.CRITIQUE
        payload = {"nodes": data["nodes"], "edges": data["edges"]}
        ids = [n["id"] for n in data["nodes"]]
        check = lambda answer: validation.validate_critique(answer, ids)  # noqa: E731
        reading, thinking = f"Reading {len(ids)} shapes and {len(data['edges'])} arrows", "Reviewing the design"
    else:
        raise ValueError(f"unknown job kind {kind!r}")

    report(10, reading)
    pause()
    report(35, f"{thinking} with {provider.name}")
    try:
        result = _ask(provider, system, payload, check)
    except (ProviderError, validation.InvalidAnswer) as problem:
        if isinstance(provider, MockProvider):
            raise
        # The real model failed twice; the built-in one always answers, so the user still gets a result.
        log.warning("%s failed for a %s job: %s", provider.name, kind, problem)
        # The server accepts at most 200 characters of progress text.
        report(60, f"{provider.name} did not help ({problem}); using the built-in facilitator"[:200])
        result = _ask(MockProvider(), system, payload, fallback_check or check)
    pause()
    report(85, "Checking the answer")
    return result
