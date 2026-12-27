# Naloge prenove

Issue: #38

## Naloge

- [x] T01. Uredi `Layout.tsx` in osnovne sloge. Preveri vse povezave in odjavo po vlogah.
- [x] T02. Poenoti prijavo, aktivacijo, nalaganje, izvoz arhiva, urejanje strank in povabila. Preveri oznake, napake in onemogočene gumbe.
- [x] T03. Uredi sezname računov, pregled, plačila, stranke in čakajoča povabila. Preveri prazne rezultate, filtre, statusne oznake, straničenje in prelom.
- [x] T04. Prilagodi pregled dokumenta, obrazec pregleda in okno plačila. Preveri povečavo, kopiranje ter tisk.
- [x] T05. Dodaj preizkuse navigacije in stanj ter izvedi preverjanja iz načrta. Preglej razlike in poročaj o rezultatih v PR.

## Integracijski preizkusi

- Stranka se prijavi, izbere filter in odpre izvirnik. Preveri prikaz razloga vrnitve ter tisk brez navigacije.
- Računovodja odpre pregled, izbere račun za plačilo, kopira podatke in odpre potrditev. Preveri tudi izvoz in napako pri praznem obdobju.
- Administrator dostopa do strank in povabil. Preveri dostop do dejanj na ozkem zaslonu ter omejitve povezav drugih vlog.
- Preveri prehod iz nalaganja v uspešen, prazen in neuspešen izid ter menjavo filtra med čakanjem na odgovor.

## Rezultati

- Vitest je v odjemalcu uspešno izvedel 60 testov in v zaledju 172 testov, v obeh primerih tudi s pokritostjo. Zaledni testi so uporabili izolirano lokalno bazo PostgreSQL 17 in začasno konfiguracijo Vitest z vrednostmi iz testnega procesa.
- Lint in gradnja obeh paketov, preverjanje oblikovanja zaledja in preverjanje tipov E2E so uspešni. Vseh šest scenarijev Playwright je uspelo, vključno z mobilnim menijem, kopiranjem IBAN-a in zapiranjem okna s tipko Escape.
- V Chromiumu smo z vzorčnimi podatki preverili vseh 11 strani pri širinah 320, 360, 768, 1024, 1101, 1281 in 1440 pik. Preverili smo tudi prikaz razloga vrnitve, urejanje stranke, povečavo slike ter tisk brez navigacije in kontrol.
