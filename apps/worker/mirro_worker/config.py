import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    api_url: str
    worker_secret: str
    openrouter_key: str | None
    openrouter_model: str
    poll_seconds: float
    stage_delay: float

    @staticmethod
    def from_env(env: dict[str, str] | None = None) -> "Config":
        env = dict(os.environ) if env is None else env
        return Config(
            api_url=env.get("MIRRO_API_URL", "http://127.0.0.1:4000").rstrip("/"),
            worker_secret=env.get("WORKER_SECRET", "dev-only-worker-secret"),
            openrouter_key=env.get("OPENROUTER_API_KEY") or None,
            openrouter_model=env.get("OPENROUTER_MODEL", "meta-llama/llama-3.3-70b-instruct:free"),
            poll_seconds=float(env.get("POLL_SECONDS", "1")),
            stage_delay=float(env.get("STAGE_DELAY", "0.4")),
        )
