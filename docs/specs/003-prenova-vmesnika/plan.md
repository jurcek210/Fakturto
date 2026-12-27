# Načrt prenove

Issue: #38

## Implementacija

Sedanji vodoravni glavi zmanjka prostora za vse povezave. Tabele uporabljajo obrobe HTML, obrazci lokalne sloge in več seznamov med čakanjem ostane praznih. Vpeljemo temno stransko navigacijo z zložljivim menijem, svetlo delovno površino, turkizne poudarke in skupne sloge za obrazce, filtre, stanja ter tabele. Obstoječe sezname dopolnimo z vidnimi števci in besedilnimi oznakami. Na ozkih zaslonih se vrstice zložijo v kartice.

## Arhitektura in ADR

React Router obdrži obstoječe poti in varovala. Skupni prikaz seznama obravnava čakanje, napako in odgovor. Obstoječi odjemalec API, poslovna pravila in shranjevanje dokumentov po ADR 0006 ostanejo v veljavi. Nova arhitekturna odločitev ni potrebna.

## Odvisnosti

Obstoječi React, TypeScript, Vite, Vitest in Playwright. Uporabimo sistemske pisave in CSS. Integracijski testi zahtevajo ločeno testno okolje.

## Tveganja

Široke tabele lahko zakrijejo dejanja. Preverimo prelom dolgih vrednosti, vrstni red fokusa in oznake celic. Stare odgovore po menjavi filtra prezremo. Pravila za tisk ločimo od zaslonskih slogov. Pri pregledu računa preverimo dostop do izvirnika in obrazca na različnih širinah.

## Strategija preverjanja

Preverimo navigacijo po vlogah, stanja seznamov in ohranitev filtrov z Vitestom. V Chromiumu preverimo širine 360, 768 in 1440 pik, uporabo tipkovnice in tisk. Izvedemo lint, gradnjo, teste in pokritost obeh paketov, preverjanje oblikovanja zaledja ter pregled razlik. Zaledne teste izvajamo le na potrjeni namenski bazi.
