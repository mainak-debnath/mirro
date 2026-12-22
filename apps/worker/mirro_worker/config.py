import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Config:
    api_url: str
    worker_secret: str
    llm_key: str | None
    llm_base_url: str
    llm_model: str
    poll_seconds: float
    stage_delay: float

    @staticmethod
    def from_env(env: dict[str, str] | None = None) -> "Config":
        env = dict(os.environ) if env is None else env
        return Config(
            api_url=env.get("MIRRO_API_URL", "http://127.0.0.1:4000").rstrip("/"),
            worker_secret=env.get("WORKER_SECRET", "dev-only-worker-secret"),
            # Any OpenAI-compatible service works. OPENROUTER_* names are still accepted.
            llm_key=env.get("LLM_API_KEY") or env.get("OPENROUTER_API_KEY") or None,
            llm_base_url=env.get("LLM_BASE_URL", "https://openrouter.ai/api/v1").rstrip("/"),
            llm_model=env.get("LLM_MODEL") or env.get("OPENROUTER_MODEL") or "meta-llama/llama-3.3-70b-instruct:free",
            poll_seconds=float(env.get("POLL_SECONDS", "1")),
            stage_delay=float(env.get("STAGE_DELAY", "0.4")),
        )
