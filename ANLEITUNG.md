# Mahlzeiten-Tagebuch (Testversion 10)

## Online stellen (einmalig), z. B. mit GitHub Pages
1. Auf github.com ein Konto und ein neues, öffentliches Repository anlegen.
2. "Add file" > "Upload files": alle Dateien aus diesem Ordner hochladen.
3. Settings > Pages > "Deploy from a branch", Branch "main", Ordner "/ (root)".
4. Nach kurzer Zeit zeigt die Seite die Adresse (https://NAME.github.io/REPOSITORY/).

Öffentlich ist nur der Programmcode. Mahlzeiten und Fotos bleiben auf dem iPhone.

## Auf dem iPhone installieren
1. Adresse in Safari öffnen.
2. Teilen > "Zum Home-Bildschirm".
3. Erst dann Daten erfassen, und immer über das neue Symbol starten.

## Update
Vorher im Reiter "Daten" eine Sicherung herunterladen. Dann die geänderten Dateien erneut hochladen. App mit Internetverbindung schließen und neu öffnen.

## Sichern
Reiter "Daten" > "Sicherung herunterladen", regelmäßig und vor jedem Update.

## Hinweise
- Die App dokumentiert nur. Sie berechnet keine Insulindosis.
- Gescannte Werte immer mit der Packung vergleichen.
- Der Barcode-Scan lädt bei Bedarf eine Bibliothek von jsDelivr (barcode-detector, Version 3).

## Erinnerungen (Push)
Der Push-Server liegt im Ordner `push-server/` und wird bei jeder Änderung dort automatisch über GitHub Actions zu Cloudflare hochgeladen (Secrets `CLOUDFLARE_API_TOKEN` und `CLOUDFLARE_ACCOUNT_ID`). Die Adresse des Servers schreibt die Action in `push-config.json`.
Einschalten in der App unter "Daten" > "Erinnerungen einschalten" (nur in der App vom Home-Bildschirm).
Der Server bekommt nur Zeitpunkt und einen festen Text, keine Mahlzeiten oder Zuckerwerte.
