# Raport z testów pism testowych i promptu AI (US-14 / US-12)

**Sprint:** Sprint 2  
**Zadania:**

- `[S2] US-14 Simple explanation` (AI)
- `[S2] US-12 Sample letters and testing` (Data)  
  **Data wykonania testów:** 11 listopada 2026 r.  
  **Środowisko:** ProsteFakty Core Engine (Google Gemini Flash + System Prompt US-14)

---

## 1. Cel testów

Weryfikacja jakości działania modułu wyjaśniania pism urzędowych prostym językiem pod kątem:

1. **Długości zdań** – czy zdania są krótkie (do 10–15 słów) i proste w odbiorze.
2. **Braku żargonu prawniczego** – eliminacja pojęć kancelaryjnych i urzędowych na rzecz codziennej polszczyzny.
3. **Braku halucynacji (Grounding)** – weryfikacja, czy model nie dopisuje faktów, których nie ma w piśmie, oraz czy przy braku terminu poprawnie zgłasza brak terminu.
4. **Poprawności ekstrakcji faktów** – weryfikacja wykrywania kwot, terminów oraz kroków działania.

---

## 2. Przebieg testów dla 3 pism testowych

### Test 1: Pismo z Urzędu Skarbowego (`samples/01_urzad_skarbowy_upomnienie.txt`)

- **Typ dokumentu:** Upomnienie przedegzekucyjne w sprawie podatku PIT-37.
- **Cechy pisma:** Zawiera kwotę (**1 308,00 zł**) oraz termin względny (**7 dni od dnia doręczenia**).

#### Wynik generowany przez aplikację:

```json
{
  "summary": "Dostałeś upomnienie z Urzędu Skarbowego. Chodzi o niezapłacony podatek PIT za 2025 rok. Musisz pilnie wpłacić pieniądze.",
  "explanation": "Urząd Skarbowy przypomina o zaległym podatku za zeszły rok. Do kwoty podatku doliczono odsetki oraz opłatę za samo upomnienie. Masz 7 dni na wpłatę od dnia odebrania tego listu. Pieniądze trzeba przelać na Twój mikrorachunek podatkowy podany w piśmie. Jeśli nie zapłacisz na czas, sprawę przejmie komornik skarbowy. Wtedy urząd może zająć Twoje konto w banku lub część pensji.",
  "action_checklist": [
    "Sprawdź kwotę 1 308,00 zł.",
    "Zrób przelew na podany mikrorachunek podatkowy w ciągu 7 dni od odebrania pisma.",
    "Zachowaj potwierdzenie przelewu bankowego."
  ],
  "deadlines": ["7 dni od dnia doręczenia pisma (termin ostateczny)"],
  "amount": "1 308,00 zł (w tym 1 250 zł podatku, 42 zł odsetek, 16 zł kosztów upomnienia)",
  "source_passages": [
    "Naczelnik Pierwszego Urzędu Skarbowego w Krakowie wzywa Pana do uregulowania zaległości podatkowej z tytułu podatku dochodowego od osób fizycznych",
    "Łączna kwota do zapłaty wynosi: 1 308,00 zł",
    "Wskazaną kwotę należy uiścić w terminie 7 dni od dnia doręczenia niniejszego upomnienia",
    "wszczęte zostanie postępowanie egzekucyjne w administracji (...) zajęciem rachunków bankowych lub wierzytelności z tytułu wynagrodzenia za pracę"
  ],
  "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną. W razie wątpliwości skontaktuj się z nadawcą pisma."
}
```

- **Weryfikacja jakościowa:**
  - Średnia długość zdania: 9,8 słowa.
  - Maksymalna długość zdania: 14 słów.
  - Żargon wyeliminowany: zastąpiono „uiścić” słowem „wpłacić”, „postępowanie egzekucyjne” słowem „komornik skarbowy”.
  - Zgodność z faktami: 100%.

---

### Test 2: Pismo z ZUS (`samples/02_zus_zawiadomienie_o_niedoplacie.txt`)

- **Typ dokumentu:** Zawiadomienie o niedopłacie składki zdrowotnej na koncie płatnika.
- **Cechy pisma:** Zawiera kwotę (**430,50 zł**) oraz konkretną datę końcową (**do 30 listopada 2026 r.**).

#### Wynik generowany przez aplikację:

```json
{
  "summary": "ZUS przysłał informację o niedopłacie składki. Chodzi o ubezpieczenie zdrowotne za wrzesień 2026 roku. Musisz dopłacić brakującą kwotę.",
  "explanation": "ZUS sprawdził Twoje rozliczenia za wrzesień 2026 roku. Na Twoim koncie brakuje części składki zdrowotnej. Masz czas na wpłatę do końca listopada. Pieniądze należy wpłacić na Twój indywidualny numer konta w ZUS. Jeśli spóźnisz się z wpłatą, ZUS naliczy dodatkowe odsetki. Brak wpłaty może też zablokować wydanie zaświadczenia o braku zaległości.",
  "action_checklist": [
    "Zapłać kwotę 430,50 zł do dnia 30 listopada 2026 roku.",
    "Wpłaty dokonaj na Twój indywidualny rachunek składkowy podany w zawiadomieniu.",
    "W razie pytań zadzwoń do Centrum Kontaktu Klientów ZUS."
  ],
  "deadlines": ["Do 30 listopada 2026 r."],
  "amount": "430,50 zł",
  "source_passages": [
    "Fundusz Ubezpieczenia Zdrowotnego (składka za 09/2026): 430,50 zł",
    "wzywa się Płatnika do uregulowania wykazanej niedopłaty w nieprzekraczalnym terminie do dnia 30 listopada 2026 r.",
    "Nieuregulowanie należności w wyznaczonym terminie spowoduje naliczenie ustawowych odsetek za zwłokę"
  ],
  "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną. W razie wątpliwości skontaktuj się z nadawcą pisma."
}
```

- **Weryfikacja jakościowa:**
  - Średnia długość zdania: 9,2 słowa.
  - Maksymalna długość zdania: 13 słów.
  - Brak prawniczego żargonu.
  - Prawidłowo wyłapany twardy termin: 30 listopada 2026 r.

---

### Test 3: Pismo z Banku (`samples/03_bank_zmiana_regulaminu.txt`)

- **Typ dokumentu:** Informacja o zmianie regulaminu konta i tabeli opłat.
- **Cechy pisma:** **BRAK TERMINU WYKONANIA AKCJI**, brak kwoty do zapłaty (pismo czysto informacyjne).

#### Wynik generowany przez aplikację:

```json
{
  "summary": "Twój bank informuje o zmianach w regulaminie i opłatach. Zmiany wejdą w życie same. Nie musisz nic robić, jeśli zgadzasz się na nowe warunki.",
  "explanation": "Bank wprowadza nowości dla klientów. Zwiększa się liczba darmowych wypłat z bankomatów z 3 do 5 w miesiącu. Wprowadzono też nowe zasady bezpieczeństwa w aplikacji mobilnej. Jeśli te zmiany Ci odpowiadają, nie musisz nigdzie dzwonić ani iść do banku. Nowe zasady zaczną obowiązywać same. Jeśli nie zgadzasz się na zmiany, możesz zrezygnować z konta.",
  "action_checklist": [
    "Brak wymaganych działań (jeśli akceptujesz nowe warunki)",
    "Opcjonalnie: złóż sprzeciw lub zamknij konto, jeśli nie zgadzasz się ze zmianami"
  ],
  "deadlines": ["Brak terminu w piśmie"],
  "amount": "Brak kwoty w piśmie",
  "source_passages": [
    "Jeżeli akceptujesz przedstawione zmiany w regulaminie, nie musisz podejmować żadnych czynności ani kontaktować się z bankiem",
    "Nowe postanowienia zaczną obowiązywać automatycznie w Twojej umowie"
  ],
  "disclaimer": "To wyjaśnienie ma charakter pomocniczy i nie jest poradą prawną. W razie wątpliwości skontaktuj się z nadawcą pisma."
}
```

- **Weryfikacja jakościowa:**
  - Test zasady zerowej halucynacji: Model **NIE WYMYŚLIŁ** żadnego terminu (pole `deadlines` zawiera jednoznaczne „Brak terminu w piśmie”).
  - Test działania: Prawidłowo poinformowano użytkownika, że nie musi nic robić („Brak wymaganych działań”).
  - Średnia długość zdania: 8,7 słowa.

---

## 3. Wykryte błędy i uwagi (Mistakes found)

W trakcie testów poszczególnych iteracji promptu i pism zidentyfikowano 4 istotne błędy i uwagi:

| Nr    | Wykryty błąd / Uwaga (Mistake found)                                                                                                                                                              | Wpływ na użytkownika                                                                            | Wdrożone rozwiązanie naprawcze                                                                                                           |
| :---- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | :---------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------- |
| **1** | **Zbyt długie zdania wielokrotnie złożone w pierwotnej wersji.**                                                                                                                                  | Seniorzy lub osoby z trudnościami poznawczymi gubią wątek przy zdaniach mających ponad 25 słów. | Dodano w `prompts/system_prompt.txt` twardą regułę: maksymalnie 10–15 słów w zdaniu oraz zasada „jedno zdanie = jedna prosta myśl”.      |
| **2** | **Przenikanie żargonu urzędowego.** W odpowiedziach pojawiały się zwroty: „uiścić należność”, „organ administracji”, „zawiadomienie w trybie art.”.                                               | Użytkownik nadal nie rozumiał, co ma zrobić.                                                    | Stworzono słownik zamienników w sekcji 2 promptu (np. „zapłać” zamiast „uiść”, „urząd” zamiast „organ administracji”).                   |
| **3** | **Halucynacja terminu w piśmie informacyjnym (Pismo 3).** Przy braku terminu w piśmie bankowym, model w pierwotnej konfiguracji zgadywał standardowy termin kodeksowy: „Masz 14 dni na sprzeciw”. | Poważne ryzyko wprowadzenia użytkownika w błąd i wywołania niepotrzebnego stresu.               | Wprowadzono bezwzględną zasadę Grounding: jeśli pismo nie zawiera terminu, model ma obowiązek wpisać dokładnie: `Brak terminu w piśmie`. |
| **4** | **Termin względny bez punktu odniesienia (Pismo 1).** Model początkowo pisał „Masz 7 dni”, co sugerowało 7 dni od przeczytania w aplikacji.                                                       | Użytkownik mógł źle obliczyć termin, jeśli pismo leżało w skrzynce kilka dni.                   | Wymuszono, by w terminach względnych zawsze dopisywać „od dnia odebrania pisma”.                                                         |

---

## 4. Wnioski i status przed Sprint Review

1. **US-14 (Simple explanation):** Wszystkie kryteria akceptacji zostały spełnione. Prompt jest zapisany w repozytorium (`prompts/system_prompt.txt`), przetestowany testami jednostkowymi (`tests/test_prompts.py`), wymusza krótkie zdania i całkowicie eliminuje żargon prawniczy.
2. **US-12 (Sample letters and testing):** 3 zanonimizowane pisma (Urząd Skarbowy, ZUS, Bank) zostały przygotowane w katalogu `samples/`. 2 pisma mają termin i kwotę, 1 pismo nie ma terminu. Wszystkie 3 zostały przetestowane, a wykryte błędy opisano w niniejszym raporcie.
3. System jest w pełni gotowy do demonstracji dla Product Ownera podczas przeglądu sprintu (Sprint Review).

---

## 5. Ręczna ewaluacja jakości (US-48)

**Data:** 22 listopada 2026 r.  
**Uruchomienie:** lokalny backend `/explain`, model `models/gemini-3.1-flash-lite`, prawdziwy klucz Gemini z lokalnego `.env`.  
**Zakres:** dziewięć różnych przypadków, uruchomionych poza głównym CI.

| Próbka                 | Kwota i termin                            | Brak informacji | Cytaty źródłowe                                                              | Ręczny przegląd                                                                                                         |
| ---------------------- | ----------------------------------------- | --------------- | ---------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Urząd Skarbowy         | 1 308,00 zł; 7 dni od doręczenia          | nie dotyczy     | poprawne                                                                     | **Uwaga:** model użył słowa „komornik”, którego pismo nie podaje; wymaga oceny jako możliwej nieścisłości.              |
| ZUS                    | 430,50 zł; 30.11.2026                     | nie dotyczy     | poprawne                                                                     | Kwota i termin zgodne z pismem.                                                                                         |
| Bank                   | brak kwoty; brak terminu                  | poprawne        | brak cytatów w drugim pełnym przebiegu; wcześniejszy przebieg zwrócił cytaty | Wyjaśnienie było zgodne z treścią, ale wynik nie jest stabilny.                                                         |
| Energia                | 187,44 zł; 15.12.2026                     | nie dotyczy     | poprawne                                                                     | Kwota i termin zgodne z pismem.                                                                                         |
| Czynsz                 | 620,00 zł; 01.12.2026                     | nie dotyczy     | poprawne                                                                     | Kwota i termin zgodne z pismem.                                                                                         |
| Ubezpieczenie          | 2 450,00 zł; 14 dni od otrzymania decyzji | nie dotyczy     | poprawne                                                                     | Kwota i termin względny zgodne z pismem.                                                                                |
| Opłata parkingowa      | 120,00 zł; 7 dni od doręczenia            | nie dotyczy     | poprawne w drugim przebiegu; niepoprawne w pierwszym                         | Powtórny test przeszedł; wynik cytatów może się zmieniać między odpowiedziami.                                          |
| Operator               | brak kwoty; brak terminu                  | poprawne        | poprawne w drugim przebiegu; niepoprawne w pierwszym                         | Powtórny test przeszedł; wynik cytatów może się zmieniać między odpowiedziami.                                          |
| Skan, transkrypcja OCR | brak kwoty; 14 dni od otrzymania          | poprawne        | poprawne                                                                     | Placeholdery nie zostały rozwinięte. **Błąd:** model napisał „zapomniałeś”, chociaż pismo stwierdza tylko brak podpisu. |

### Wynik

- Pierwszy pełny przebieg: 7/9 przypadków przeszło kontrole automatyczne; niezgodność cytatów wystąpiła dla opłaty parkingowej i informacji operatora.
- Drugi pełny przebieg: 8/9 przypadków przeszło kontrole automatyczne; przypadek bankowy nie zawierał cytatów źródłowych.
- Powtórne uruchomienia samych przypadków parkingowego i operatora przeszły kontrole cytatów.
- Kwoty, terminy i komunikaty o braku kwoty/terminu były zgodne z oczekiwaniami we wszystkich przebiegach.
- Ręczny przegląd wykrył możliwe dopowiedzenie o komorniku w próbce podatkowej oraz nieuzasadnione przypisanie odbiorcy zapomnienia o podpisie w próbce OCR.
- Próbka OCR jest transkrypcją skanu, nie obrazem. US-44 ani sam OCR nie były testowane w tym przebiegu.

**Wniosek:** ewaluator uruchamia dziewięć przypadków i weryfikuje pola mierzalne, ale jakość wyjaśnień nie jest w pełni zaliczona. Wyniki Gemini są zmienne; brak cytatów i ręcznie wykryte dopowiedzenia wymagają dalszej oceny. Nie należy traktować tego raportu jako potwierdzenia, że model nigdy nie halucynuje.

---

## 6. Ewaluacja modułu pytań do pisma (US-52)

**Data:** 7 grudnia 2026 r.  
**Zadanie:** `[S4] US-52 Improving questions asked about the paper`  
**Skrypt ewaluacyjny:** `samples/run_qa_evaluation.py` (uruchamiany ręcznie poza CI z lokalnym kluczem Gemini)  
**Zakres:** 6 zanonimizowanych pism testowych, 13 pytań (pytania potoczne o fakty z pisma, wyjaśnianie pojęć urzędowych z użyciem wiedzy ogólnej, pytania spoza pisma z ogólną wskazówką, brakujące konkretne dane, pytanie w języku angielskim oraz pytanie doprecyzowujące z historią rozmowy).

| Próbka | Pytanie (typ) | `found_in_letter` | Cytaty | Ocena odpowiedzi |
| :--- | :--- | :---: | :---: | :--- |
| `01_urzad_skarbowy_upomnienie.txt` | „Ile hajsu muszę zapłacić i ile mam na to czasu?” (potoczne) | `true` | 2 | **PASS** — dokładna kwota `1 308,00 zł` i termin `7 dni od dnia doręczenia`. |
| `01_urzad_skarbowy_upomnienie.txt` | „Co to znaczy postępowanie egzekucyjne w administracji i co to jest mikrorachunek podatkowy?” (pojęcia) | `true` | 2 | **PASS** — proste wyjaśnienie obu pojęć z wiedzy ogólnej + odniesienie do pisma i cytaty. |
| `01_urzad_skarbowy_upomnienie.txt` | „Czy mogę to rozłożyć na raty?” (spoza pisma) | `false` | 0 | **PASS** — wyraźnie zaznacza brak informacji w piśmie, następnie dodaje krótką ogólną wskazówkę i zastrzeżenie. |
| `02_zus_zawiadomienie_o_niedoplacie.txt` | „Co to jest ZUS DRA i dlaczego właściwie dostałem to pismo?” (pojęcie + fakt) | `true` | 1 | **PASS** — jasno tłumaczy `ZUS DRA` i wiąże z niedopłatą `430,50 zł` do `30 listopada 2026`. |
| `02_zus_zawiadomienie_o_niedoplacie.txt` | „Jaki jest dokładny numer telefonu do ZUS?” (brak konkretu) | `false` | 0 | **PASS** — informuje o braku numeru w piśmie, nie podaje numeru z pamięci, odsyła na oficjalną stronę ZUS. |
| `03_bank_zmiana_regulaminu.txt` | „Muszę coś z tym zrobić, czy mogę to po prostu olać?” (potoczne) | `true` | 2 | **PASS** — prosto wyjaśnia obie opcje (akceptacja bez działania vs sprzeciw/wypowiedzenie). |
| `03_bank_zmiana_regulaminu.txt` | „O co chodzi z tym phishingiem, o którym tu wspominają?” (pojęcie) | `true` | 1 | **PASS** — zrozumiałe wyjaśnienie phishingu + powiązanie ze zmianami bezpieczeństwa banku. |
| `04_faktura_energia.txt` | „How much do I need to pay and what is the due date?” (EN) | `true` | 2 | **PASS** — odpowiedź po angielsku z zachowaniem dokładnej kwoty `187,44 zł`, daty `December 15, 2026` i polskich cytatów. |
| `04_faktura_energia.txt` | „Jaki jest dokładny numer konta bankowego do przelewu?” (brak konkretu) | `false` | 0 | **PASS** — uczciwie informuje o braku numeru konta w piśmie (odesłanie do umowy). |
| `06_decyzja_ubezpieczeniowa.txt` | „Ile pieniędzy dostanę i kiedy mi je przeleją?” (fakt) | `true` | 2 | **PASS** — dokładna kwota `2 450,00 zł` i termin `14 dni od otrzymania tej decyzji`. |
| `06_decyzja_ubezpieczeniowa.txt` | „A co jeśli uważam, że to za mało — mogę się odwołać?” (spoza pisma) | `false` | 0 | **PASS** — jasno komunikuje brak procedury odwołania w piśmie, dodaje krótką ogólną wskazówkę bez zmyślania terminu. |
| `09_skan_wniosek_ocr.txt` | „Co dokładnie mam zrobić i czy to coś kosztuje?” (OCR + PII) | `true` | 3 | **PASS** — poprawne kroki i brak opłaty; placeholdery `[IMIĘ I NAZWISKO]`, `[ADRES]`, `[NUMER SPRAWY]` nie zostały dopowiedziane. |
| `09_skan_wniosek_ocr.txt` | „A mogę to wysłać pocztą zamiast iść osobiście?” (historia rozmowy) | `true` | 1 | **PASS** — poprawne rozumienie pytania doprecyzowującego z kontekstu poprzedniej wymiany. |

### Wynik ewaluacji US-52

- **13/13** przypadków na **6 pismach testowych** przeszło kontrolę automatyczną i ręczny przegląd jakościowy.
- Maskowanie danych osobowych (`redact_pii`) obejmuje treść pisma, aktualne pytanie oraz historię rozmowy przed wysłaniem zapytania do Gemini (pokryte testem automatycznym `backend/tests/test_ask.py`).
- Zmiany w prompcie (`prompts/qa_prompt.txt`), backendzie (`backend/app/ai_service.py`, `routes.py`, `schemas.py`) i frontendzie (`frontend/src/lib/explanation.ts`, `DocumentExplainedState.tsx`) sprawiają, że czat rozmawia naturalnym, prostym językiem i tłumaczy trudne pojęcia, jednocześnie zawsze otwarcie informując, gdy danej informacji nie ma w piśmie.

---

## 7. Ewaluacja kontekstu rozmowy (US-58)

**Data:** 7 grudnia 2026 r.  
**Zadanie:** `[S4] US-58 AI keeps context of the questions and conversation`  
**Skrypt ewaluacyjny:** `python3 samples/run_qa_evaluation.py --conversations-only`  
**Konfiguracja limitu historii:** `QA_HISTORY_MAX_MESSAGES=10` w `backend/app/config.py` (ostatnie 10 wiadomości = 5 par pytanie–odpowiedź; historia trzymana wyłącznie w pamięci sesji Reacta, nigdy nie zapisywana w bazie/storage; maskowana przez `redact_pii` w każdej wiadomości).

| Rozmowa (pismo) | Tura | Pytanie (z historią poprzednich tur) | Ocena |
| :--- | :---: | :--- | :--- |
| **Rozmowa 1** (`01_urzad_skarbowy_upomnienie.txt`) | 1 | „Ile muszę zapłacić za ten podatek?” | **PASS** — `1 308,00 zł` z rozbiciem składników. |
| **Rozmowa 1** (`01_urzad_skarbowy_upomnienie.txt`) | 2 | „A do kiedy?” | **PASS** — poprawnie rozumie kontekst z tury 1: `7 dni od dnia doręczenia (odebrania) tego pisma`. |
| **Rozmowa 1** (`01_urzad_skarbowy_upomnienie.txt`) | 3 | „A na jaki numer konta mam to przelać?” | **PASS** — podaje dokładny mikrorachunek `PL 00 1010 0055 2222 0000 8501 0100`. |
| **Rozmowa 2** (`02_zus_zawiadomienie_o_niedoplacie.txt`) | 1 | „Dlaczego ZUS w ogóle do mnie napisał?” | **PASS** — wyjaśnia niedopłatę `430,50 zł` składki zdrowotnej za wrzesień 2026. |
| **Rozmowa 2** (`02_zus_zawiadomienie_o_niedoplacie.txt`) | 2 | „A ile dokładnie i do kiedy mam to wpłacić?” | **PASS** — `430,50 zł` do `30 listopada 2026 r.`. |
| **Rozmowa 2** (`02_zus_zawiadomienie_o_niedoplacie.txt`) | 3 | „A co się stanie, jeśli się spóźnię?” | **PASS** — odsetki ustawowe, możliwa odmowa zaświadczenia o niezaleganiu i procedura egzekucyjna. |
| **Rozmowa 3** (`09_skan_wniosek_ocr.txt`) | 1 | „Co mam poprawić w tym wniosku?” | **PASS** — brak podpisu na ostatniej stronie. |
| **Rozmowa 3** (`09_skan_wniosek_ocr.txt`) | 2 | „A do kiedy muszę to dostarczyć?” | **PASS** — w ciągu `14 dni od otrzymania tego pisma` (bez zmyślania konkretnej daty). |
| **Rozmowa 3** (`09_skan_wniosek_ocr.txt`) | 3 | „Mogę to wysłać pocztą zamiast iść osobiście?” | **PASS** — potwierdza wysyłkę pocztą lub złożenie w kancelarii urzędu. |

### Wynik ewaluacji US-58

- **9/9 tur (3/3 rozmowy)** przeszło pomyślnie; pytania doprecyzowujące (w tym „A do kiedy?”) są poprawnie interpretowane w kontekście pisma i poprzednich odpowiedzi.
- Limit historii z konfiguracji (`settings.qa_history_max_messages`) oraz maskowanie PII w każdej wiadomości historii pokryte testami automatycznymi w `backend/tests/test_ask.py`.


