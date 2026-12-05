---
repo: AppBaua
package: bug-049-rate-limit-verbrennt-die-warteschlange
date: 2026-12-05
---
Wenn das Claude-Konto sein 5-Stunden- oder Wochenlimit erreicht, legt der Worker die wartenden Aufgaben nicht mehr als fehlgeschlagen ab. Sie bleiben in der Warteschlange, und er pausiert bis zur genannten Uhrzeit. Das merkst du daran, dass im Verlauf dann ein Eintrag „Rate-Limit“ steht und der Worker als pausiert angezeigt wird, statt dass eine Aufgabe nach der anderen scheitert. Das gilt auch, wenn die Limit-Meldung später anders formuliert wird. Du musst dafür nichts einstellen.
