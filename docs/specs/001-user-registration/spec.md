# 001 – Registracija novih uporabnikov

**Status:** Poslovne zahteve potrjene, tehnična odločitev odprta

## 1. Namen funkcionalnosti

Povabljena oseba si nastavi geslo in aktivira račun, ki ga je zanjo pripravil administrator. Po aktivaciji se prijavi prek obstoječe prijavne strani. Dostop do podjetij strank in njihovih računov je omejen na članstva, ki jih administrator določi ob ustvarjanju računa, skladno z obstoječimi pravili avtorizacije.

[US-09](../../05-uporabniske-zgodbe.md) in [arhitektura](../../04-arhitektura-in-tehnoloski-sklad.md) določata, da račune ustvarja administrator. Skladno z US-09 administrator ob ustvarjanju računa uporabnika stranke izbere vsaj eno obstoječe podjetje. V tem obsegu administrator povezavo posreduje ročno. Registracijska stran je dosegljiva brez prijave, aktivacija pa zahteva veljavno povabilo.

Obstoječa implementacija že omogoča prijavo z e-pošto in geslom, preverjanje gesla z Argon2, obnavljanje seje in odjavo. Zaledje preverja aktivnost uporabnika, vlogo in članstvo pri dostopu do podatkov. Registracijska stran, uporabniška pot za ustvarjanje računov in sprejem povabila še niso implementirani. [Prijava v zaledju](../../../backend/src/routes/auth.ts) · [Usmerjanje v odjemalcu](../../../frontend/src/main.tsx) · [Pravila dostopa](../../../backend/src/access.ts)

## 2. Uporabniška zgodba

Kot povabljeni uporabnik želim brez prijave odpreti povezavo iz povabila, vnesti svoje podatke in nastaviti geslo, da se lahko prijavim v Fakturto. Kot administrator želim nadzorovati, komu je dovoljeno ustvariti račun in komu je dodeljen dostop do podatkov posamezne stranke.

## 3. Funkcionalne zahteve

- **F1** Aktivni administrator vnese ime, priimek in e-pošto ter izbere najmanj eno obstoječe podjetje stranke. Sistem skupaj ustvari neaktiven račun s prazno vlogo v servisu (`firmRole = null`) in pripadajoča članstva (`ClientMembership`). Administrator prejme registracijsko povezavo, ki jo lahko ročno posreduje uporabniku.
- **F2** Prejemnik odpre registracijsko stran brez prijave. Na obrazcu vnese oziroma potrdi ime in priimek, vnese e-poštni naslov, geslo in ponovitev gesla. E-pošta se mora ujemati s povabilom. Povezava velja 72 ur od izdaje in omogoča eno uspešno aktivacijo.
- **F3** Odjemalec prikaže napake ob poljih, zaledje pa z obstoječim vzorcem Zod neodvisno preveri obvezna polja, neprazno ime po odstranitvi robnih presledkov, veljavno obliko e-pošte, vsaj 10 znakov v geslu in ujemanje obeh vnosov gesla. Geslo se ohrani v vneseni obliki.
- **F4** Sistem e-pošto normalizira enako kot prijava, z odstranitvijo robnih presledkov in pretvorbo v male črke. Ustvarjanje novega računa zavrne tudi pri obstoječem neaktivnem računu ali starejšem zapisu z drugačno velikostjo črk. Aktivacija posodobi izključno račun iz povabila.
- **F5** Zaledje pri uspešnem sprejemu povabila shrani ime in zgoščeno geslo ter aktivira račun v enem atomarnem koraku. Uporabniku potrdi uspeh in ga usmeri na obstoječo prijavo. Sejo dobi ob uspešni prijavi.
- **F6** Uporabnik na registracijskem obrazcu ne more določiti vloge ali članstva. Po prijavi se za dostop do podjetij, računov in dokumentov uporabljajo obstoječa pravila avtorizacije.
- **F7** Pooblaščenemu administratorju je ob podvojeni e-pošti prikazano sporočilo iz US-09. Registracijska stran za neveljavno, poteklo, razveljavljeno ali že uporabljeno povabilo prikaže splošno navodilo, naj se uporabnik obrne na administratorja. Ob začasni napaki prikaže možnost ponovnega poskusa.
- **F8** Za neaktiven račun, ki še čaka na prvo aktivacijo, lahko aktivni administrator ponovno izda povabilo. Nova povezava velja 72 ur od ponovne izdaje, s katero prejšnja povezava takoj izgubi veljavnost.

## 4. Nefunkcionalne zahteve

- Uporabniški vmesnik je v slovenščini, polja imajo dostopne oznake, napake so povezane s polji, obrazec pa je uporaben s tipkovnico.
- Sočasne zahteve in ponovni poskusi ohranijo enoličnost računa, celovitost članstev, veljavnost največ enega povabila in enkratnost aktivacije.
- Avtomatizirani testi z Vitestom in za zaledni API s Supertestom pokrijejo uspeh, validacijo, povabila, podvojene naslove, sočasne zahtevke in ločenost podatkov. Integracijski testi uporabljajo namensko lokalno testno bazo.

## 5. Sprejemni kriteriji

1. Administrator izbere vsaj eno obstoječe podjetje, ustvari neaktiven račun z ustreznimi članstvi in prejme povezavo za ročno posredovanje. Brez veljavne izbire podjetja sistem ne ustvari računa, članstva ali povabila. Neprijavljeni prejemnik z veljavnim povabilom in pravilnimi podatki aktivira račun ter se z izbranim geslom prijavi prek obstoječe prijave.
2. Pri manjkajočem polju, neveljavni e-pošti, prekratkem geslu ali neujemajočih se geslih uporabnik dobi pojasnilo, račun pa ostane neaktiven in povabilo uporabno do izteka.
3. Poskus ustvarjanja dodatnega računa za že uporabljeno e-pošto administratorju prikaže napako. Razlike v velikosti črk, robni presledki in sočasne zahteve ne ustvarijo dvojnikov.
4. Oddaja brez veljavnega povabila, z drugim naslovom ali s poteklo, razveljavljeno ali že uporabljeno povezavo ne spremeni računa. Neprijavljeni uporabnik in prijavljeni uporabnik brez vloge administratorja ne moreta izdati ali ponovno izdati povabila.
5. Posredovana privilegirana vloga ali identifikator podjetja ne vpliva na vlogo ali članstva. Po aktivaciji uporabnik vidi le račune podjetij, katerih član je. Z neposredno povezavo ne more pridobiti tujega računa ali dokumenta in za tujo stranko ne more naložiti računa.
6. Shranjeni zapis vsebuje Argon2 zgoščeno vrednost, prijava pa z napačnim geslom spodleti. Pri dveh sočasnih oddajah istega povabila uspe največ ena aktivacija.
7. Ob ponovni izdaji prejšnja povezava postane neveljavna, nova pa velja 72 ur in omogoča največ eno aktivacijo istega računa. Članstva ostanejo enaka.

## 6. Robni primeri

- Prazen obrazec, ime iz samih presledkov ter predolgi vnosi se zavrnejo pred aktivacijo. Geslo z natančno 10 znaki prestane preverjanje najmanjše dolžine.
- Povabilo je neveljavno od trenutka izteka dalje. Odpiranje povezave ali neuspešna validacija sama po sebi povabila ne porabi.
- Če se odgovor po uspešni aktivaciji izgubi, ponovitev ne spremeni nastavljenega gesla. Uporabnik lahko poskusi obstoječo prijavo.
- Povezava, ki je že aktivirala račun, ostane neuporabna tudi po poznejši deaktivaciji računa.
- Če administrator povezavo izgubi ali ta poteče, jo lahko za račun, ki čaka na prvo aktivacijo, ponovno izda. Račun in članstva ostanejo isti.

## 7. Varnostne zahteve

- Zaledje izdajo povabila omeji na aktivne administratorje in za vsak zaščiten dostop ohrani preverjanje vloge ter članstva. Odjemalec ne more nastaviti polj za pravice, članstva ali aktivnost.
- Povabilo je nepredvidljivo ali kriptografsko podpisano, namensko vezano na pripravljeni račun, naslov, iztek in trenutno stanje povabila. Preverjanje enkratnosti upošteva sočasnost, ponovno izdajo in poznejšo deaktivacijo. Povabilo ne daje pravic prijavne seje.
- Geslo se zgoščuje z obstoječim Argon2. Zahteve v produkciji potujejo prek HTTPS. Povezava je prikazana pooblaščenemu administratorju ob izdaji ali ponovni izdaji. Povezave, skrivnosti povabil, gesla in njihove zgoščene vrednosti se ne zapisujejo v dnevnike. Gesla in njihove zgoščene vrednosti se ne vračajo v odgovorih. Registracijska stran prepreči posredovanje povezave zunanjim storitvam.
- Zaledje omeji velikost in pogostost registracijskih zahtev pred stroškovno zahtevnim zgoščevanjem. Neprijavljenim osebam ne razkriva obstoja računov ali podrobnosti o napakah strežnika.

## 8. Omejitve in obseg funkcionalnosti

Obseg zajema ustvarjanje računa uporabnika stranke s članstvi, izdajo in ponovno izdajo povezave za ročno posredovanje, sprejem povabila brez prijave ter aktivacijo in prijavo prek obstoječega toka. Javna samoregistracija, samodejno pošiljanje elektronske pošte, ustvarjanje privilegiranih računov, poznejše upravljanje članstev, ustvarjanje podjetij in ponastavitev gesla so zunaj obsega.

Obstoječi model `User` podpira enolično e-pošto, obvezno zgoščeno geslo, neaktivnost in prazno vlogo. Članstva podpira `ClientMembership`. Shema nima namenske evidence povabil. [Podatkovni model](../../03-podatkovni-model.md) · [ADR-0001](../../adr/0001-postgresql-kot-podatkovna-baza.md) · [Prisma shema](../../../backend/prisma/schema.prisma)

### Odprta tehnična odločitev za `plan.md`

V načrtu je treba določiti, kako trajno in varno hraniti stanje povabila, razlikovati račun, ki čaka na prvo aktivacijo, od pozneje deaktiviranega računa ter zagotoviti iztek, enkratno uporabo in takojšnjo razveljavitev pri ponovni izdaji. Odločitev mora zajeti tudi sočasno aktivacijo in ponovno izdajo. Če obstoječa shema teh jamstev ne omogoča, naj načrt predvidi namensko evidenco povabil in migracijo. Varnostna jamstva imajo prednost pred izogibanjem migraciji.
