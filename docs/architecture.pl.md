# Danaco Lynx: Przegląd architektury

Schemat pokazuje główne części produktu i kierunek żądań. Pomija hosty, adresy i szczegóły realizacji. Opis części zawiera [wersja angielska](architecture.md).

```mermaid
flowchart LR
    U([Użytkownik])
    C0["Przeglądarka"]
    C1["Usługa AI"]
    U --> C0
    C0 --> C1
```

Części produktu:

- Przeglądarka
- Usługa AI
