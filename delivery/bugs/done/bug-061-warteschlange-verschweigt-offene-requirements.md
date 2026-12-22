# bug-061: Warteschlange verschweigt offene Requirements, nachdem eines gescheitert ist

## Beobachtung

In der Warteschlange der App fehlten bei Mitdenka req-098, req-099 und
req-100, obwohl sie in `ready/` lagen — auf GitHub wie in der Arbeitskopie des
Workers. Gezeigt wurden nur Requirements anderer Repos (LGT, Gmoand) und die
wiederkehrenden Aufgaben.

## Ursache

Um 20:46 scheiterte Mitdenka req-097 im Nachweis und wanderte nach `failed/`.
Der Durchgang (req-079) sperrte daraufhin nicht nur dieses eine Requirement,
sondern Mitdenka × Requirements als Ganzes, bis der Durchgang endet. Er endete
aber nicht, weil LGT und Gmoand laufend Arbeit hatten. Solange blieben die
übrigen Mitdenka-Requirements aus Folge und Warteliste ausgeschlossen.

## Behebung

Liegt die .md eines gescheiterten Laufs danach in `failed/`, sperrt der Fehler
nur dieses Paket (das schon beim Start des Laufs vermerkt wird). Die übrigen
Pakete des Repos bleiben in Folge und Warteliste. Alle anderen Fehler —
Repo nicht vorbereitet, kein Arbeits-Branch, Push gescheitert, .md bleibt in
`ready/` — sperren weiter das Repo × Task-Typ für den Durchgang.

## Abnahmekriterien

- [x] Scheitert ein Requirement und liegt danach in `failed/`, laufen die
      übrigen Requirements desselben Repos noch im selben Durchgang.
- [x] Sie stehen nach dem Fehler in der Warteliste.
- [x] Ein Fehler, bei dem die .md in `ready/` bleibt, sperrt das Repo × Task-Typ
      weiter bis zum Ende des Durchgangs.
