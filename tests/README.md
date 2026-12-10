# Tests

- `./run_node.sh` – Rechenlogik, Diagramme, Spielelemente (Node 18+)
- `python3 browser_test.py` – Abläufe im Browser (Playwright mit Chromium), Bildschirmfotos in `tests/out/`
- `python3 upgrade_test.py` – Übernahme einer alten Datenbank
- `python3 push_test.py` – Erinnerungen der App (Erlaubnis, Abo und Server werden nachgebildet)
- `node ../push-server/test/server_test.mjs` – Push-Server (Verschlüsselung gegen RFC 8291, Planung, Fehlerfälle)
- `python3 layout_test.py` – Layout bei 300 bis 1280 px Breite (Überlappung, Überstand; iPhone-Datumsfelder nachgebildet)
- `python3 report_browser_test.py` – Berichte: Ansicht, PDF (tests/out/bericht_*.pdf) und CSV
- `pdf_test.mjs` (in run_node.sh) – PDF-Erzeuger: Sonderzeichen, JPEG, gültige Querverweise
