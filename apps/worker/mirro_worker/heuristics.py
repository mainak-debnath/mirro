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
