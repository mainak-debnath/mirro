import logging
import time

from .client import ServerClient, ServerError
from .config import Config
from .providers import MockProvider, OpenAICompatibleProvider, Provider
from .tasks import run_job

log = logging.getLogger("mirro_worker")


def make_provider(config: Config) -> Provider:
    if config.llm_key:
        return OpenAICompatibleProvider(config.llm_key, config.llm_base_url, config.llm_model)
    return MockProvider()


def handle(job: dict, client: ServerClient, provider: Provider, config: Config) -> None:
    """Run one claimed job and report how it went. Never raises: a failure is reported."""
    job_id = job["id"]

    def report(progress: int, message: str) -> None:
        try:
            client.progress(job_id, progress, message)
        except ServerError as error:
            log.warning("could not report progress: %s", error)

    try:
        result = run_job(job["kind"], job["input"], provider, report, pause=lambda: time.sleep(config.stage_delay))
        client.complete(job_id, result)
        log.info("job %s (%s) done", job_id, job["kind"])
    except Exception as error:  # noqa: BLE001 - whatever went wrong, tell the user instead of dying
        log.exception("job %s failed", job_id)
        try:
            client.fail(job_id, f"The facilitator could not finish: {error}"[:500])
        except ServerError as problem:
            log.warning("could not report failure: %s", problem)


def run_forever(config: Config) -> None:
    client = ServerClient(config.api_url, config.worker_secret)
    provider = make_provider(config)
    log.info("worker started; model: %s; server: %s", provider.name, config.api_url)
    quiet = 0
    while True:
        try:
            job = client.claim()
        except ServerError as error:
            # The server may still be starting; say so once in a while, not every second.
            if quiet % 30 == 0:
                log.warning("waiting for the server (%s)", error)
            quiet += 1
            time.sleep(config.poll_seconds * 2)
            continue
        quiet = 0
        if job:
            handle(job, client, provider, config)
        else:
            time.sleep(config.poll_seconds)
