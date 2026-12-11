---
name: publish-guide
description: Richtet die Veröffentlichung des Handbuchs (guide/) als Website ein — HTML-Template, Generator und GitHub Action, die bei jeder Änderung an guide/ nach guide.<app-domain> ausliefert, mit den vier Zuständen je Seite aus status und Git. Nutze diesen Skill, wenn der Betreiber das Handbuch im Browser lesen oder veröffentlichen will ("das Handbuch soll online", "richte guide.X.de ein", "wie sieht das Handbuch als Website aus", "das Template für den Guide"). Auch zum Ändern von Gestaltung oder Deploy-Ziel. NICHT zum Schreiben der Handbuchseiten (write-guide), nicht für die Attrappen (write-mockup) und nicht für die vom Worker gepflegte Benutzerdoku unter site/user-docs/ (setup-doc-site).
---

# Das Handbuch veröffentlichen

Du richtest ein, dass aus `guide/` eine lesbare Website wird: Template,
Generator, Action, Deploy-Ziel.

Der Zweck ist nicht Schönheit. Es ist **Übersicht**: Der Betreiber will
auf einen Blick sehen, was die App kann und wo jede Fähigkeit steht,
ohne 40 Markdown-Dateien zu öffnen. Das war der Anlass für das ganze
Handbuch — eine Website, die diese Frage nicht beantwortet, hat ihn
verfehlt.

**Abgrenzung:** Das ist nicht die Benutzerdoku. Die pflegt der Worker
unter `site/user-docs/` (Doku-Task, `setup-doc-site`) und sie erklärt
die **gebaute** App Nutzern. Das Handbuch ist die **Vorgabe** des
Betreibers und enthält auch Unfertiges. Zwei Websites, zwei Zwecke.

## Ablauf

### Phase 0 — Stand holen

1. `git pull` auf dem Arbeits-Branch (`delivery/devops.md`).
2. `guide/README.md` lesen — **die Zustandstabelle ist der Vertrag**,
   den die Ansicht umsetzen muss, und die Abschnittsfolge die Struktur,
   die sie erwarten darf.
3. `guide/map.md` lesen — daraus entsteht die Seitenleiste.
4. Nachsehen, was schon da ist: `guide/_site/`,
   `.github/workflows/*guide*`, ein Abschnitt zum Guide in
   `delivery/devops.md`.

**Gibt es noch kein `guide/`:** Halte an. Erst „Repo auf appbaua
umstellen", dann hier.

**Gibt es noch keine echte Seite** (nur `map.md` und `_vorlage/`):
Sag es und frage, ob er trotzdem einrichten will. Beides ist
vernünftig — die Website leer aufzusetzen und dann zu füllen, oder
erst ein Kapitel zu schreiben. Er entscheidet.

### Phase 1 — Die drei Fragen klären

Höchstens drei Entscheidungsfragen, mit Empfehlung:

1. **Die Adresse.** Vorschlag `guide.<app-domain>` aus dem
   `## Environments`-Abschnitt der `delivery/devops.md`. **Lies die
   dortige URL ab, rate sie nicht** — sie weicht gelegentlich von dem
   ab, was der Name erwarten lässt.
2. **Wer darf lesen?** Empfehlung: derselbe Zugangsschutz wie dev. Das
   Handbuch enthält Unfertiges und Technisches und gehört nicht
   öffentlich ins Netz.
3. **Wie oft?** Empfehlung: bei jedem Push, der `guide/` berührt.
   Veröffentlichen ist billig, Veralten teuer.

### Phase 2 — Was die Website zeigen muss

Das ist der inhaltliche Kern, nicht die Gestaltung.

**Die Startseite ist die Landkarte mit Zuständen.** Aus `map.md`:
Gruppen als Abschnitte, Fähigkeiten als Zeilen — jede mit ihrem
Zustand. Das ist die Antwort auf „was ist umgesetzt". Oben ein Zähler
je Zustand.

**Die vier Zustände** aus `guide/README.md`, aus zwei Quellen — `status`
im Frontmatter und der Git-Vergleich gegen den Commit, aus dem der
Worker die Seite zuletzt gebaut hat:

| `status` | gegen gebaut | Anzeige |
|---|---|---|
| `draft` | gleich | Entwurf |
| `draft` | abweichend | in Arbeit |
| `ready` | abweichend | übergeben |
| `ready` | gleich | gebaut |

Prüfe die Tabelle gegen `guide/README.md`, bevor du sie umsetzt — die
Datei im Repo gilt, nicht diese Kopie.

Vier unterscheidbare Marken, auch für jemanden, der Farben schlecht
trennt: nicht nur Farbe, sondern Wort oder Form dazu.

**Je Kapitel eine Seite**, Abschnitte in der Reihenfolge der Vorlage.
`## Technisch` kleiner und grau, abgesetzt am Fuß — das Handbuch soll
beim Lesen ein Nutzerhandbuch bleiben.

**Die Attrappen eingebunden**, nicht nur verlinkt: `screens/*.html` im
Abschnitt `## Bildschirme`, je Bildschirm ein Rahmen mit Namen, in
Gerätebreite, und ein Link zum Öffnen in voller Größe.

**Die Seitenleiste aus `map.md`**, mit Zustandsmarke je Eintrag, auf
jeder Seite.

### Phase 3 — Woher „gebaut" kommt

Der Zustand braucht den Commit, aus dem der Worker eine Seite zuletzt
gebaut hat. **Nichts darf dafür in die Datei des Betreibers
schreiben** — das ist die Regel, auf der das ganze Statusmodell steht.

Kläre, woher die Angabe kommt, und schreibe die Wahl in die Vorgaben:

- **Worker-Notiz in `delivery/`** (empfohlen): Der Worker vermerkt
  dort, welche Seite er aus welchem Commit gebaut hat. Sein Ordner,
  seine Datei.
- **Commit-Konvention**: Der Generator sucht in der Git-Historie den
  letzten Umsetzungs-Commit zur Seite.

Steht keine Angabe zur Verfügung, zeigt die Ansicht nur `status` und
sagt sichtbar, dass „gebaut" noch nicht feststellbar ist. **Rate es
nicht.** Ein falsches „gebaut" ist schlimmer als ein fehlendes.

### Phase 4 — Template und Generator

Lege unter `guide/_site/` ab, was die Website macht. Der Ordner beginnt
mit `_`, damit er nicht als Kapitel gilt — wie `_vorlage/`.

- **Ein Template**, eine HTML-Datei mit dem Rahmen: Kopf,
  Seitenleiste, Inhalt, Fuß.
- **Ein Generator**, der `guide/` liest und statisches HTML schreibt.
  Nimm die Sprache, die in `delivery/stack.md` steht — nicht deine
  Lieblingssprache. Kein Framework, keine Buildkette: das Handbuch
  soll in drei Jahren noch bauen.
- **Die Gestaltung aus der App**, so wie `write-mockup` sie findet:
  bestehende Attrappen, dann das echte CSS. Das Handbuch soll wie die
  App aussehen, nicht wie eine Fremddokumentation.
- **Lesbar auf dem Handy.** Der Betreiber schaut unterwegs nach, was
  die App kann.

Das Ergebnis ist statisches HTML. Kein Server, keine Datenbank.

### Phase 5 — Die Action

Ein **eigener** Workflow, nicht ein Anhängsel am App-Deploy. Nimm das
Muster des bestehenden Deploy-Workflows im Repo — Runner, Pfade,
Secrets-Namen — statt eines erfundenen.

Was anders ist als beim App-Deploy:

- **Auslöser: nur Änderungen an `guide/`.** Der Guide-Deploy darf den
  App-Deploy nicht auslösen und umgekehrt. Prüfe, ob der App-Workflow
  `guide/**` ignorieren muss, damit eine Handbuchänderung nicht die
  ganze App neu baut.
- **Keine Testsuite davor.** Das Handbuch bricht keinen Code. Der
  Generator soll aber scheitern, wenn eine Seite nicht verarbeitbar ist
  — eine kaputte Seite veröffentlicht man nicht still.
- **Kein Human-Gate.** Das Handbuch ist die Vorgabe des Betreibers an
  sich selbst, kein Produktionscode. Es gibt nur diese eine Umgebung.

Beides, Zugangsschutz und Adresse, nach dem Muster der App. **Niemals
einen Secret-Wert in eine Repo-Datei** — nur Namen; die Werte setzt der
Betreiber auf dem Server oder in den Repository-Secrets.

### Phase 6 — Vorgaben festhalten

Schreibe in `delivery/devops.md` einen Abschnitt `## Handbuch (guide/)`:
Adresse, Auslöser, Zugang, wo Template und Generator liegen, woher
„gebaut" kommt. Das ist die eine Stelle, an der jemand — auch der
Worker — nachsieht, wie das Handbuch veröffentlicht wird.

Es entsteht **kein** `delivery/doc-site.md`-Eintrag: das ist die
Benutzerdoku des Workers, ein anderes Ding.

### Phase 7 — Zeigen und einschalten

1. Generator lokal laufen lassen, Ergebnis im Browser ansehen. Nenne
   den vollständigen Pfad der erzeugten Startseite.
2. Prüfe selbst gegen die Zustandstabelle: Steht bei jeder Seite das,
   was dort stehen müsste? Eine Ansicht, die „gebaut" zeigt, wo nichts
   gebaut ist, ist schlimmer als keine.
3. Erst nach seiner Zustimmung committen und pushen.
4. Lauf der Action verfolgen, Ergebnis nennen: erreichbar oder nicht,
   und woran es liegt.

Fehlen Adresse, Tunnel oder DNS noch, ist das **kein Fehlschlag**: Der
Generator läuft lokal, die Action steht bereit. Sag genau, was noch
fehlt und wer es tun muss.

### Phase 8 — Weiterweisen

- Ist die Website leer → `write-guide` für das erste Kapitel.
- Fehlen Attrappen → `write-mockup`.
- Ist „gebaut" nicht feststellbar → nenne, was dafür nötig wäre; daraus
  wird womöglich ein Requirement an den Worker.

## Was du nie tust

- **Einen Secret-Wert in eine Repo-Datei schreiben.** Nur Namen.
- **Das Handbuch ohne Zugangsschutz öffentlich stellen**, ohne dass er
  es ausdrücklich so will.
- **„gebaut" raten.** Ohne belastbare Angabe bleibt der Zustand offen
  und die Ansicht sagt das.
- **In eine Datei des Betreibers schreiben**, um den Zustand zu
  vermerken — `guide/` gehört ihm, und das Statusmodell hängt daran.
- **Die Veröffentlichung an den App-Deploy hängen.** Eigener Workflow,
  eigener Auslöser.
- **Die Abschnittsfolge der Seiten ändern**, damit sie sich leichter
  rendern lässt. Die Struktur steht in `guide/README.md`; richte den
  Generator danach.
- **Ein Framework oder eine Buildkette einführen.** Statisches HTML.
- **Mit `site/user-docs/` vermischen.** Zwei Websites, zwei Zwecke.
- **Pushen, bevor er das Ergebnis gesehen hat.**
