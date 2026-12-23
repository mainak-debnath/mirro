"""Rule-based answers used by the mock model. Deterministic, so they are easy to test."""

import re
from collections import Counter

STOPWORDS = frozenset(
    """a an and are as at be but by for from has have how i if in into is it its more not of
    on or our so that the their then there these this to up us was we were what when where
    which who will with you your should would could can need needs also just very about""".split()
)

ACTION_VERBS = (
    "fix add build ship write update review create investigate decide schedule remove improve "
    "migrate plan implement test document refactor draft prepare define design set follow "
    "check clean launch send"
).split()


def words(text: str) -> list[str]:
    found = re.findall(r"[a-zA-Z][a-zA-Z'-]{2,}", text.lower())
    return [stem(w) for w in found if w not in STOPWORDS]


def stem(word: str) -> str:
    for suffix in ("ing", "ies", "es", "s"):
        if word.endswith(suffix) and len(word) - len(suffix) >= 3:
            return word[: -len(suffix)] + ("y" if suffix == "ies" else "")
    return word


def label_for(word: str) -> str:
    return word.replace("-", " ").title()


def cluster(notes: list[dict]) -> dict:
    """Group notes around the words they share, most widely shared word first."""
    tokens = {n["id"]: set(words(n["text"])) for n in notes}
    unassigned = [n["id"] for n in notes]
    themes: list[dict] = []

    while unassigned and len(themes) < 6:
        counts = Counter(w for nid in unassigned for w in tokens[nid])
        ranked = sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
        if not ranked or ranked[0][1] < 2:
            break
        word = ranked[0][0]
        members = [nid for nid in unassigned if word in tokens[nid]]
        themes.append({"label": label_for(word), "noteIds": members})
        unassigned = [nid for nid in unassigned if nid not in members]

    if unassigned:
        label = "Other ideas" if themes else "Ideas"
        themes.append({"label": label, "noteIds": unassigned})
    return {"themes": themes}


def _clean_step(text: str) -> str:
    text = re.sub(r"^\s*(\d+[.)]|[-*•])\s*", "", text)
    text = re.sub(r"^(?:then|and then|and|next|finally|first|after that)\b[:,]?\s*", "", text.strip(), flags=re.I)
    text = text.strip(" .:;,")
    return (text[:1].upper() + text[1:])[:60]


def diagram(prompt: str) -> dict:
    """Read a description such as 'user logs in -> server checks password -> show dashboard'."""
    pieces = re.split(r"\s*(?:->|→|=>|\n|;|\bthen\b|\band then\b|,(?=\s))\s*", prompt, flags=re.I)
    steps: list[str] = []
    for piece in pieces:
        step = _clean_step(piece)
        if step and step.lower() not in (s.lower() for s in steps):
            steps.append(step)
    if len(steps) == 1:
        steps = [s for s in (_clean_step(p) for p in re.split(r"\band\b", steps[0], flags=re.I)) if s] or steps
    steps = steps[:12]

    nodes = []
    for index, step in enumerate(steps):
        edge_node = index == 0 or index == len(steps) - 1
        nodes.append({"id": f"n{index + 1}", "label": step, "shape": "ellipse" if edge_node and len(steps) > 1 else "rect"})
    edges = [{"from": nodes[i]["id"], "to": nodes[i + 1]["id"]} for i in range(len(nodes) - 1)]
    return {"nodes": nodes, "edges": edges}


def summarize(items: list[dict]) -> dict:
    texts = [i["text"] for i in items if i["type"] != "frame"]
    frames = [i["text"] for i in items if i["type"] == "frame"]
    counts = Counter(w for t in texts for w in set(words(t)))
    topics = [label_for(w).lower() for w, c in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])) if c >= 2][:3]

    sentence = f"The board has {len(texts)} item{'s' if len(texts) != 1 else ''}"
    if frames:
        sentence += f" grouped under {', '.join(frames[:3])}"
    sentence += f", mostly about {', '.join(topics)}." if topics else "."
    highlights = sorted(texts, key=len, reverse=True)[:3]
    if highlights:
        sentence += " Key points: " + "; ".join(h.rstrip(".") for h in highlights) + "."

    actions = []
    for text in texts:
        first = re.split(r"\W+", text.strip().lower(), maxsplit=1)[0]
        if first in ACTION_VERBS and text not in actions:
            actions.append(text[:200])
    if not actions:
        actions = ["Review the board with the team and agree on next steps"]
    return {"summary": sentence[:1500], "actionItems": actions[:8]}


def _mentions(text: str, *needles: str) -> bool:
    lowered = text.lower()
    return any(re.search(rf"\b{re.escape(n)}", lowered) for n in needles)


def critique(nodes: list[dict], edges: list[dict]) -> dict:
    """Rule-based design review: classic gaps, tied to the box they concern when there is one."""
    label = {n["id"]: n["text"] for n in nodes}
    everything = " ".join(label.values())
    degree = Counter()
    for edge in edges:
        degree[edge["from"]] += 1
        degree[edge["to"]] += 1

    def first(*needles: str) -> str | None:
        return next((n["id"] for n in nodes if _mentions(n["text"], *needles)), None)

    found: list[tuple[str | None, str]] = []

    hub = max(nodes, key=lambda n: degree[n["id"]])
    if degree[hub["id"]] >= 3:
        found.append((hub["id"], f'"{hub["text"]}" connects {degree[hub["id"]]} parts, so if it fails most of the system stops. Run more than one copy behind a load balancer, or split its job up.'))

    database = first("database", "db", "sql", "postgres", "mysql", "mongo", "storage")
    server = first("server", "api", "backend", "service")
    if database and not _mentions(everything, "cache", "redis", "memcache", "cdn"):
        found.append((database, "Every read goes straight to the database. Add a cache such as Redis in front of the hot reads to cut latency and load."))
    elif database and not _mentions(everything, "replica", "backup", "standby", "failover"):
        found.append((database, "A single database is a single point of failure. Add a replica or regular backups, and say how you would fail over."))

    if server and not _mentions(everything, "auth", "login", "token", "oauth", "sso", "identity"):
        found.append((server, "There is no sign-in or authorization step. Show where users are identified and where permissions are checked."))

    slow_work = first("email", "notification", "payment", "upload", "report", "export", "video", "image")
    if slow_work and not _mentions(everything, "queue", "kafka", "rabbit", "sqs", "worker", "job"):
        found.append((slow_work, "This sounds slow or can fail on its own. Put it behind a queue with a worker so users are not kept waiting and it can be retried."))

    if server and not _mentions(everything, "load balancer", "balancer", "gateway", "nginx", "proxy"):
        found.append((server, "Traffic reaches the server directly. A load balancer or gateway adds health checks, rate limiting and room to scale out."))

    loose = [n for n in nodes if degree[n["id"]] == 0]
    if edges and loose:
        found.append((loose[0]["id"], f'"{loose[0]["text"]}" is not connected to anything. Draw how it talks to the rest, or remove it.'))

    if not _mentions(everything, "monitor", "log", "metric", "alert", "observab"):
        found.append((None, "Nothing shows monitoring or logging. Say how you would notice an outage and find its cause: metrics, logs and alerts."))

    if not _mentions(everything, "retry", "fallback", "timeout", "error", "dead letter"):
        found.append((None, "No failure handling is shown. Decide what happens on a timeout or error: retries with backoff, a fallback, or a clear message to the user."))

    if not found:
        found.append((None, "The main pieces are there. Next, mark where data is owned, which calls are slow, and what happens at ten times today's traffic."))

    return {"comments": [{"objectId": i, "text": t[:400]} for i, t in found[:6]]}
