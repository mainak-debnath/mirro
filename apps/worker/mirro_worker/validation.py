"""Turns a model's raw answer into a clean, safe result, or explains what is wrong."""

import json
import re


class InvalidAnswer(Exception):
    """The answer was not usable; the message says why, so it can be fed back to the model."""


def extract_json(text: str) -> dict:
    """Parse JSON even when the model wraps it in a code fence or adds chatter around it."""
    text = text.strip()
    fenced = re.search(r"```(?:json)?\s*(.*?)```", text, flags=re.S | re.I)
    if fenced:
        text = fenced.group(1).strip()
    try:
        value = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise InvalidAnswer("The answer was not valid JSON") from None
        try:
            value = json.loads(text[start : end + 1])
        except json.JSONDecodeError as error:
            raise InvalidAnswer(f"The answer was not valid JSON: {error}") from None
    if not isinstance(value, dict):
        raise InvalidAnswer("The answer must be a JSON object")
    return value


def _text(value: object, limit: int) -> str:
    return str(value).strip()[:limit] if isinstance(value, (str, int, float)) else ""


def validate_cluster(data: dict, note_ids: list[str], min_themes: int = 1) -> dict:
    themes_in = data.get("themes")
    if not isinstance(themes_in, list) or not themes_in:
        raise InvalidAnswer('"themes" must be a non-empty list')
    valid = set(note_ids)
    seen: set[str] = set()
    themes = []
    for theme in themes_in:
        if not isinstance(theme, dict):
            continue
        label = _text(theme.get("label"), 80)
        ids = [i for i in theme.get("noteIds", []) if isinstance(i, str) and i in valid and i not in seen]
        if label and ids:
            seen.update(ids)
            themes.append({"label": label, "noteIds": ids})
    if not themes:
        raise InvalidAnswer("No theme had a label and valid note ids")
    if len(themes) < min_themes:
        # Counted before any forgotten notes are gathered under "Other", which is not a real theme.
        raise InvalidAnswer(
            f"Only {len(themes)} theme(s) found; split the notes into at least {min_themes} themes by topic"
        )
    missing = [i for i in note_ids if i not in seen]
    if missing:  # the model forgot some notes: keep them rather than lose them
        themes.append({"label": "Other", "noteIds": missing})
    return {"themes": themes[:20]}


def validate_diagram(data: dict) -> dict:
    nodes_in, edges_in = data.get("nodes"), data.get("edges", [])
    if not isinstance(nodes_in, list) or not nodes_in:
        raise InvalidAnswer('"nodes" must be a non-empty list')
    nodes, ids = [], set()
    for node in nodes_in[:40]:
        if not isinstance(node, dict):
            continue
        node_id, label = _text(node.get("id"), 40), _text(node.get("label"), 80)
        if node_id and label and node_id not in ids:
            ids.add(node_id)
            shape = node.get("shape") if node.get("shape") in ("rect", "ellipse") else "rect"
            nodes.append({"id": node_id, "label": label, "shape": shape})
    if not nodes:
        raise InvalidAnswer("No node had an id and a label")
    edges = []
    for edge in edges_in if isinstance(edges_in, list) else []:
        if isinstance(edge, dict) and edge.get("from") in ids and edge.get("to") in ids:
            item = {"from": edge["from"], "to": edge["to"]}
            if edge.get("label"):
                item["label"] = _text(edge["label"], 60)
            edges.append(item)
    return {"nodes": nodes, "edges": edges[:80]}


def validate_summary(data: dict) -> dict:
    summary = _text(data.get("summary"), 1500)
    if not summary:
        raise InvalidAnswer('"summary" must be a non-empty string')
    items_in = data.get("actionItems", [])
    items = [_text(i, 200) for i in items_in] if isinstance(items_in, list) else []
    return {"summary": summary, "actionItems": [i for i in items if i][:12]}


def validate_critique(data: dict, node_ids: list[str]) -> dict:
    comments_in = data.get("comments")
    if not isinstance(comments_in, list) or not comments_in:
        raise InvalidAnswer('"comments" must be a non-empty list')
    valid = set(node_ids)
    comments = []
    for item in comments_in:
        if not isinstance(item, dict):
            continue
        text = _text(item.get("text"), 400)
        if not text:
            continue
        object_id = item.get("objectId")
        # An unknown id means the comment is about the design as a whole.
        comments.append({"objectId": object_id if isinstance(object_id, str) and object_id in valid else None, "text": text})
    if not comments:
        raise InvalidAnswer("No comment had any text")
    return {"comments": comments[:8]}
