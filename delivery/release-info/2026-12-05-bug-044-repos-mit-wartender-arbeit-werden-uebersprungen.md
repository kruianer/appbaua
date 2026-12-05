---
repo: AppBaua
package: bug-044-repos-mit-wartender-arbeit-werden-uebersprungen
date: 2026-12-05
---
Bei Knipsa, Uftischa und LivingGardenKeeper wartet nichts: Diese Requirements sind längst umgesetzt und stehen auf GitHub nur deshalb noch als "wartend", weil seither nichts nach prod befördert wurde. Neu ist: Legen Sie ein Requirement oder einen Bug auf dem Haupt-Branch ab, wo der Worker nicht arbeitet, steht das jetzt einmal am Tag als Fehler "Paket nur auf dem Standard-Branch" im Verlauf, statt dass es einfach liegen bleibt. Damit er es umsetzt, legen Sie es auf den Arbeits-Branch, meist `dev`.
