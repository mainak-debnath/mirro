import json
import urllib.error
import urllib.request


class ServerError(Exception):
    pass


class ServerClient:
    """The worker's view of the server: claim a job, report progress, post the outcome."""

    def __init__(self, base_url: str, secret: str, timeout: float = 15.0) -> None:
        self.base_url = base_url
        self.secret = secret
        self.timeout = timeout

    def _post(self, path: str, body: dict | None = None) -> dict | None:
        request = urllib.request.Request(
            f"{self.base_url}/api/internal/ai{path}",
            data=json.dumps(body or {}).encode(),
            headers={"Content-Type": "application/json", "X-Worker-Secret": self.secret},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read()
                return json.loads(raw) if raw else None
        except urllib.error.HTTPError as error:
            raise ServerError(f"{path} -> HTTP {error.code}") from error
        except (urllib.error.URLError, TimeoutError) as error:
            raise ServerError(f"{path} -> {error}") from error

    def claim(self) -> dict | None:
        reply = self._post("/claim")
        return reply.get("job") if reply else None

    def progress(self, job_id: str, progress: int, message: str) -> None:
        self._post(f"/jobs/{job_id}/progress", {"progress": progress, "message": message})

    def complete(self, job_id: str, result: dict) -> None:
        self._post(f"/jobs/{job_id}/complete", {"result": result})

    def fail(self, job_id: str, error: str) -> None:
        self._post(f"/jobs/{job_id}/fail", {"error": error})
