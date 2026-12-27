# bug-063: Worker bricht Betriebskosten mit „Werkzeug fehlt: uv" ab

## Beobachtung

Nachdem der Worker die devops.md von Betriebskostenabrechnung lesen konnte
(bug-062), endete der erste Lauf an req-001 nach einer Sekunde: „Werkzeug
fehlt (Betriebskostenabrechnung): uv — req-001-abrechnung-je-jahr.md nicht
bearbeitet". Die Requirements bleiben in `ready/`.

## Ursache

Die `delivery/stack.md` des Repos nennt `uv sync`, `uv run pytest` und
`uv run ruff`. Das Worker-Image bringt python3 und pip mit, aber kein `uv`.

## Behebung

`uv` aus den Alpine-Paketen ins Worker-Image (`Dockerfile.worker`).

## Abnahmekriterien

- [x] Im Worker-Image ist `uv` aufrufbar (`uv --version`).
