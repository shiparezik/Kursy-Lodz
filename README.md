# Kursy Łódź

**Demo: [kursy-lodz.vercel.app](https://kursy-lodz.vercel.app)**

Mapa tramwajów i autobusów MPK Łódź na żywo. Dla każdego z ~2400 przystanków aplikacja pokazuje najbliższe odjazdy — nie tylko z rozkładu, ale z uwzględnieniem tego, gdzie pojazd jest naprawdę i ile ma opóźnienia.

![Kursy Łódź — mapa z tablicą odjazdów](docs/screenshot.png)

## Funkcje

- **Mapa całego miasta** — wszystkie przystanki tramwajowe i autobusowe oraz ok. 240 pojazdów w trasie, odświeżanych co 10 sekund z płynnym przesuwaniem.
- **Tablica odjazdów** dla każdego przystanku: „za 4 min”, godzina planowa i rzeczywista, opóźnienie w minutach i wyraźne oznaczenie, czy dana pozycja jest *na żywo*, czy *z rozkładu*.
- **Kod QR i link przystanku** — adres `/przystanek/0572` (numer ze słupka) otwiera od razu tablicę tego przystanku, więc można go wydrukować lub wysłać dalej.
- **Pojazd** — linia, kierunek, numer boczny, prędkość, punktualność i przystanek, do którego jedzie.
- **Linia** — przebieg trasy na mapie i lista pojazdów w trasie z ich opóźnieniami.
- **Wyszukiwarka** po nazwie przystanku (bez polskich znaków też działa), numerze słupka albo numerze linii.
- **W pobliżu i ulubione** — lokalizacja telefonu i zapisane przystanki (w `localStorage`).
- Komunikaty ZDiT o utrudnieniach przy przystankach, których dotyczą.
- Wersja na telefon z panelem wysuwanym od dołu, jak w aplikacjach mapowych.

## Skąd są dane

Aplikacja korzysta wyłącznie z oficjalnych, otwartych danych Zarządu Dróg i Transportu w Łodzi publikowanych na [otwarte.miasto.lodz.pl](https://otwarte.miasto.lodz.pl/):

| Plik | Co zawiera | Jak często |
| --- | --- | --- |
| `GTFS.zip` | rozkład: przystanki, linie, kursy, godziny, przebiegi tras | przy każdym budowaniu |
| `trip_updates.bin` (GTFS-RT) | opóźnienie każdego kursu w trasie i przystanek, do którego jedzie | co ~10 s |
| `vehicle_positions.bin` (GTFS-RT) | położenie i prędkość pojazdów | co ~10 s |
| `alerts.bin` (GTFS-RT) | komunikaty o utrudnieniach | co ~10 s |

To ten sam system ITS, z którego korzystają tablice na przystankach i strona rozkładów, do której prowadzą kody QR na słupkach. Nie ma tu scrapowania stron — tylko oficjalny format GTFS / GTFS-Realtime.

## Jak liczony jest czas odjazdu

Najważniejsza część projektu to [`lib/arrivals.ts`](lib/arrivals.ts). Dla wybranego przystanku:

1. **Kursy na dziś.** Bierzemy kursy, które według kalendarza jeżdżą dzisiaj, oraz kursy z wczorajszego rozkładu z godzinami po północy (w GTFS zapisane jako np. `24:35:00`). Czas liczony jest w strefie `Europe/Warsaw`, niezależnie od strefy serwera.
2. **Pojazd już przejechał?** GTFS-RT podaje numer kolejny przystanku, do którego pojazd właśnie jedzie. Jeśli nasz przystanek ma niższy numer, kurs znika z listy — nawet jeśli według rozkładu jeszcze „nie odjechał”.
3. **Opóźnienie idzie dalej.** Tramwaj spóźniony 4 minuty przed przystankiem A będzie spóźniony ok. 4 minuty również na C. Dzięki temu na liście zostaje też kurs, którego planowa godzina już minęła, a który jeszcze nie dojechał.
4. **Przed czasem tylko blisko.** Jeśli pojazd jedzie przed czasem, uwzględniamy to tylko dla najbliższego przystanku — dalej kierowca i tak czeka na przystankach, żeby nie odjechać przed rozkładem.
5. **Stare dane nie udają aktualnych.** Sygnał starszy niż 3 minuty nie zmienia godziny; pozycja dostaje dopisek „brak sygnału” i wraca do rozkładu.
6. **Kursy, które jeszcze nie wyjechały,** pokazywane są według rozkładu i oznaczone szarą etykietą „rozkład”.

Każdy z tych przypadków ma osobny test w [`tests/arrivals.test.ts`](tests/arrivals.test.ts).

## Architektura

```
scripts/build-gtfs.mjs     pobiera GTFS.zip i dzieli go na małe pliki (≈3 s)
  ├─ data/meta.json          linie, kursy, kalendarz — tylko dla serwera
  ├─ data/stops/<id>.json    odjazdy z przystanku: [kurs, sekundy, numer kolejny]
  ├─ public/data/network.json  przystanki i linie dla mapy (≈220 kB)
  └─ public/data/shapes/*.json przebiegi tras uproszczone algorytmem Douglasa-Peuckera

app/api/live               pozycje pojazdów + komunikaty (GTFS-RT, bufor 8 s)
app/api/stops/[id]         odjazdy z przystanku = rozkład + GTFS-RT
app/przystanek/[code]      strona przystanku dla linków i kodów QR
components/                mapa (MapLibre GL), panele, wyszukiwarka
```

Plik `stop_times.txt` ma 1,3 mln wierszy, więc nie jest wczytywany przy każdym zapytaniu — serwer czyta tylko plik jednego przystanku (zwykle kilkadziesiąt kB) i trzyma ostatnio używane w pamięci. Dane na żywo są pobierane raz na 8 sekund niezależnie od liczby użytkowników.

## Technologie

Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS 4, MapLibre GL, `gtfs-realtime-bindings`, mapa podkładowa [OpenFreeMap](https://openfreemap.org/) (dane © OpenStreetMap).

## Uruchomienie

Wymagany Node.js 22.18 lub nowszy.

```bash
npm install
npm run dev          # przy pierwszym uruchomieniu pobierze rozkład ZDiT
```

Aplikacja będzie dostępna pod adresem http://localhost:3000. Na Windows można też uruchomić `START.bat`.

Inne polecenia:

```bash
npm run data         # pobranie aktualnego rozkładu (albo: npm run data -- ./GTFS.zip)
npm test             # testy logiki odjazdów
npm run lint
npm run build        # pobiera rozkład i buduje wersję produkcyjną
```

## Testy

```bash
npm test
```

Testy (`node:test`, bez dodatkowych bibliotek) sprawdzają m.in.: czas polski w zimie i w lecie, przenoszenie opóźnienia, pomijanie kursów, które minęły przystanek, kursy po północy, nieaktywne kalendarze i oznaczanie starych danych.

## Ograniczenia

- Prognoza jest tak dobra jak dane ZDiT: GTFS-RT podaje jedno opóźnienie na kurs, więc nie przewiduje np. korka, w który pojazd dopiero wjedzie.
- Rozkład jest pobierany przy budowaniu. Po zmianie rozkładu trzeba przebudować aplikację (na Vercel wystarczy ponowne wdrożenie).
- Nie ma planowania podróży z przesiadkami — to tablica odjazdów i mapa, nie wyszukiwarka połączeń.

## Dane

Rozkład i dane na żywo: Urząd Miasta Łodzi / Zarząd Dróg i Transportu w Łodzi, [otwarte.miasto.lodz.pl](https://otwarte.miasto.lodz.pl/). Mapa: © [OpenFreeMap](https://openfreemap.org/), © [OpenMapTiles](https://openmaptiles.org/), dane © [współtwórcy OpenStreetMap](https://www.openstreetmap.org/copyright).

Projekt nie jest oficjalną aplikacją MPK-Łódź ani ZDiT.
