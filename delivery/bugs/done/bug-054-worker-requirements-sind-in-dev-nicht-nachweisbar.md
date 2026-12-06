---
id: bug-054
app: appbaua
req: req-059
priority: normal
created: 2026-12-06
---

# Beobachtet

req-067 war fertig gebaut — Code, Tests, CI grün —, landete aber in
`failed/`. Der Grund lag nicht am Paket:

> **K1** (volle Suite genau einmal bei drei Kriterien): ungeprüft, weil
> der dev-Worker ausgeschaltet ist (`enabled = f`) und seit dem 24.07.
> keinen Lauf gemacht hat.
> **K2, K3:** ungeprüft, derselbe Grund.

Drei von vier Laufzeit-Kriterien waren nicht prüfbar, weil in dev kein
Worker läuft, der sich beobachten ließe.

Das trifft nicht nur req-067. **Jedes Requirement, das das Verhalten des
Workers selbst beschreibt**, hat dasselbe Problem: Der Nachweis nach
req-059 verlangt, dass sich das Verhalten in der dev-Umgebung zeigt —
aber der dev-Worker ist aus, und wäre er an, würde er gegen dieselben
Repos arbeiten wie der prod-Worker (gleiche GitHub-Remotes, gleiche
Pakete in `ready/`). Zwei Worker auf denselben Warteschlangen wäre
schlimmer als keiner.

Betroffen ist die Area „Worker-Ausführung" insgesamt: req-004, req-014
bis req-022, req-025 bis req-029, req-055, req-057 bis req-062 und alles
Künftige dort.

# Erwartet

Entweder ist für Worker-Requirements ein Nachweis möglich, oder die
Einstufung sagt von vornherein, dass keiner verlangt wird — statt das
Paket nach erfolgreicher Arbeit in `failed/` zu legen.

Drei denkbare Wege, zu entscheiden ist einer:

1. **Der Lauf weist sich an sich selbst nach.** Das Verhalten, um das es
   geht, zeigt der laufende Prozess ohnehin — der Verlauf des eigenen
   Laufs ist der Beleg. Bei req-067 wäre das gewesen: „in diesem Lauf
   lief die volle Suite genau einmal, Dauer X".
2. **Ein dev-Worker mit eigenen Spielzeug-Repos**, die nichts mit den
   echten Warteschlangen zu tun haben.
3. **Einstufung erweitern:** Beschreibt ein Requirement das Verhalten
   des Workers selbst, ist `LAUFZEITVERHALTEN: nein` richtig — der
   Nachweis erfolgt am nächsten echten Lauf und wird dort festgehalten,
   nicht als Vorbedingung der Ablage.

Weg 1 wäre der sparsamste: Er braucht keine zweite Umgebung und keine
Ausnahme im Verfahren.

# Hinweis

req-067 wurde am 06.12. von Hand abgenommen und nach `done/` gelegt;
die Begründung steht in der .md. Ein Kriterium („Mitdenka-Paket unter 40
Minuten") steht dort weiterhin offen, weil es sich erst an einem echten
Lauf messen lässt — der Worker hatte es abgehakt, ohne gemessen zu
haben.

# Entscheidung

Weg 3, sichtbar gemacht. Weg 1 trägt nicht: Der Lauf, der ein
Worker-Requirement baut, läuft mit der Worker-Fassung von VOR der
Änderung — sein eigener Verlauf zeigt das alte Verhalten, nicht das neue.
Weg 2 hätte eine zweite Umgebung samt Spielzeug-Repos gebraucht.

Umgesetzt: Der Arbeitslauf hat eine dritte Einstufung
`LAUFZEITVERHALTEN: Worker`. Damit wird nichts nach dev gepusht und
kein Nachweis verlangt; das Requirement geht nach erfolgreicher Arbeit
nach `done/`, und der Verlauf sagt „kein Nachweis in dev (beschreibt den
Worker selbst) — nachzuweisen am nächsten echten Lauf". Hat ein
Requirement daneben Kriterien zu einer Seite oder einem Ablauf der App,
gilt weiter „ja".
