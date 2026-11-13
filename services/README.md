# danaco-lynx/repository/services — usługi projektu

## Cel
Katalog `services/` monorepo `danaco-lynx`: usługi projektu (`services/<produkt>/<usługa>`) uruchamiane z wydania przez `environments/<etap>/current`.

## Kto korzysta
Jednostki systemd z `deploy/systemd`, budowa wydania.

## Wykaz
| Plik/katalog | Rola | Kto tworzy | Trwały |
|---|---|---|---|
| `README.md` | ten opis | Danaco Agent (pakiet uzupełnienia luk: README katalogów funkcjonalnych) | tak |
| `lynx/` | produkt `lynx`: `ai/` | sesje rozwoju | tak |

## Sprzątanie
Zawartość zarządzana przez git; zmiany przez commit w repozytorium projektu. Pozycję spoza wykazu dopisuje ten, kto ją zakłada.
