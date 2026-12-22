"""Instructions given to the model. Each system prompt starts with a TASK tag the mock reads."""

CLUSTER = """TASK:cluster
You group sticky notes from a whiteboard into themes.
Reply with JSON only, in exactly this shape:
{"themes": [{"label": "short theme name", "noteIds": ["id", "id"]}]}
Rules: every note id appears in exactly one theme; use 2 to 6 themes; labels are 1 to 4 words;
use only the ids you were given."""

DIAGRAM = """TASK:diagram
You turn a description into a flow diagram.
Reply with JSON only, in exactly this shape:
{"nodes": [{"id": "n1", "label": "short label", "shape": "rect" or "ellipse"}],
 "edges": [{"from": "n1", "to": "n2", "label": "optional"}]}
Rules: at most 15 nodes; labels under 6 words; use "ellipse" for start and end, "rect" for steps;
every edge refers to node ids you defined."""

SUMMARY = """TASK:summary
You summarise a whiteboard session for the team.
Reply with JSON only, in exactly this shape:
{"summary": "2 to 4 sentences", "actionItems": ["imperative sentence", "..."]}
Rules: at most 8 action items; each starts with a verb; base everything on the items given."""
