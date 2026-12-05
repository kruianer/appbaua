---
id: bug-050
app: appbaua
priority: high
created: 2026-12-06
---

# Beobachtet

Bei Landhus hat der Worker auf `main` gearbeitet statt auf `dev` — und
dabei seine eigene Arbeit mehrfach weggeworfen. Der Reflog der
Arbeitskopie zeigt es:

```
21:13  commit: Entwurf aus Business Requirement PAR-15 (req-052…)
21:15  branch: Reset to origin/main        ← verworfen
21:20  branch: Reset to origin/main        ← achtmal in einer Minute
21:31  checkout: moving from main to dev
```

Zwischen 19:16 und 22:15 liefen vier Business-Requirements-Läufe. Der
Verlauf meldet **21 Entwürfe**; auf GitHub liegen **10**. Elf sind weg.
Zwei Läufe endeten mit „Push fehlgeschlagen: nichts gepusht" — das war
die Folge, nicht die Ursache.

Dazu kollidieren die Nummern: `req-049` bis `req-052` wurden in zwei
verschiedenen Läufen für **unterschiedliche** Business Requirements
vergeben, weil der zweite Lauf die Entwürfe des ersten nicht mehr sah.

Der Grund steht in Landhus' eigener `delivery/devops.md`:

> Der Branch `dev` existiert noch nicht und wird beim ersten Lauf
> angelegt. Ohne ihn hat der Worker keinen Platz zum Arbeiten.

Der Branch fehlte also, und der Worker landete auf dem Default-Branch
`main`. Eine Datei blieb als ungetrackte Datei in der Arbeitskopie
zurück (`req-050-fraktionsloser-parlamentarier-behaelt-seinen-sitz.md`).

# Erwartet

Fehlt der Arbeits-Branch, darf der Worker nicht auf den Default-Branch
ausweichen. Entweder legt er `dev` an und arbeitet dort, oder er beginnt
den Lauf gar nicht und sagt im Verlauf, was fehlt.

Was er auf keinen Fall tun darf: auf `main` committen und diese Commits
dann per Reset verwerfen. Das ist stiller Datenverlust — der Verlauf
meldet Erfolg, die Entwürfe existieren nicht.

Ebenso sollte ein Lauf, der nichts pushen konnte, nicht als Erfolg mit
Entwurfsliste im Verlauf stehen: Was nicht auf dem Server liegt, ist
nicht entstanden.

# Schritte

1. Repo ohne `dev`-Branch in die Repo-Liste nehmen.
2. Business-Requirements-Lauf starten.
3. Reflog der Arbeitskopie ansehen und mit dem Verlauf vergleichen.

# Umsetzung

- Fehlt `dev` und nennt die `delivery/devops.md` keinen Arbeits-Branch,
  beginnt der Lauf nicht. Der Verlauf meldet einmal am Tag je Repo „Kein
  Arbeits-Branch“ samt Abhilfe. `dev` wird dabei NICHT angelegt: Ein Repo,
  das keinen will, soll keinen bekommen (req-013). Der Chat darf weiterhin
  auf dem Default-Branch sitzen.
- Der Reflog zeigte den Verlust auch auf `dev` (22:53–22:57 UTC: drei
  Entwürfe committet, dann „Reset to origin/dev“). Deshalb setzt die
  Vorbereitung eines Laufs ungepushte Commits nicht mehr weg. Sie werden
  auf den Server-Stand gesetzt und nachgeschoben. Passen sie nicht mehr,
  landen sie auf einem eigenen Branch `worker-gesichert/<branch>-<Zeit>`.
- Ein Branch, den der Server noch nicht hat, zählt beim Push nicht mehr als
  „nichts zu pushen“.
- Ein Business-Requirements-Lauf, der nicht pushen konnte, meldet seine
  Entwürfe als „NICHT auf dem Server“, nicht als „warten auf Freigabe“.

Beobachtet beim Abarbeiten: Während dieser Lauf in der appbaua-Arbeitskopie
arbeitete, hat ein weiterer Durchgang dieselbe Kopie vorbereitet
(`reset --hard`/`clean` um 23:45:57 UTC) und die noch nicht committeten
Änderungen verworfen. Zwei Läufe teilen sich also eine Arbeitskopie. Das ist
ein eigener Bug, er ist hier nicht behoben.
