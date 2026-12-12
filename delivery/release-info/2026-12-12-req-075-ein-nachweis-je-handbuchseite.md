---
repo: AppBaua
package: req-075-ein-nachweis-je-handbuchseite
date: 2026-12-12
---
Requirements einer Handbuchseite, die in der dev-Umgebung geprüft werden müssen, lösen keinen eigenen Deploy mehr aus. Ist die ganze Seite ausgeliefert, prüft der Worker sie in einem einzigen Durchgang und spielt dabei die Beispiele der Seite durch. Im Verlauf steht dann je Requirement, was er gesehen hat. Scheitert ein einzelnes Requirement, landet nur dieses bei den fehlgeschlagenen; ist dev nicht erreichbar, betrifft das alle zu prüfenden der Seite. Sie merken es daran, dass bei einer Handbuchseite nur noch ein Deploy und eine Prüfung im Verlauf stehen statt einer je Requirement.
