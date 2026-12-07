# Stammbaum (Familienseite)

Interaktiver Stammbaum als statische Webseite für GitHub Pages. Die Seite selbst enthält **keine Personendaten**. Namen, Lebensdaten und Notizen liegen in einer geschützten Datenbank und werden erst nach Eingabe des Familien-Codes geladen.

## Was die Seite kann

- Gesamtbaum zum Verschieben und Zoomen: Vorfahren oben, Nachkommen unten, das Gründerpaar in der Mitte
- Personenliste mit Suche
- Klick auf eine Person öffnet ein Fenster mit Lebensdaten, Familie, Quellen und Notizen
- Notizen und Anekdoten: sofort für alle sichtbar
- Korrekturvorschläge: gehen an die Verwaltung und werden nach Prüfung übernommen
- Verwaltung (eigener Code): Vorschläge abarbeiten, Personen anlegen und ändern, Notizen ausblenden, Sicherung herunterladen, Codes ändern
- Farbe am Kartenrand zeigt, wie sicher eine Angabe ist (Urkunde, Index, Familienangabe, Vermutung)

## Dateien

| Datei | Zweck |
|---|---|
| `index.html`, `style.css`, `app.js` | die Seite, ohne fremde Bibliotheken |
| `config.js` | Adresse der Datenbank und öffentlicher Schlüssel |
| `db/schema.sql` | Tabellen und Funktionen der Datenbank, ohne Daten |

## Veröffentlichen mit GitHub Pages

1. Neues Repository anlegen und diese Dateien hochladen.
2. Im Repository: **Settings → Pages → Build and deployment → Deploy from a branch**, Branch `main`, Ordner `/ (root)`.
3. Nach ein bis zwei Minuten ist die Seite unter `https://<benutzer>.github.io/<repository>/` erreichbar.

## Sicherheit in Kürze

- Die Tabellen liegen in einem eigenen Schema ohne API-Zugriff. Erreichbar sind nur die Funktionen `stb_*`, und jede verlangt den Familien- oder den Verwaltungs-Code.
- Gespeichert werden nur gesalzene Prüfsummen der Codes.
- Texte aus der Datenbank werden ausschließlich als Text angezeigt, nie als HTML. Eine strenge Content-Security-Policy erlaubt nur eigene Skripte und die Verbindung zur Datenbank.
- Der Schlüssel in `config.js` ist ein öffentlicher „publishable key“. Ohne Code liefert die Datenbank keine Daten.
- Zugangscodes, Personendaten und Sicherungen gehören **nicht** in dieses Repository.

## Pflege

- Regelmäßig in der Verwaltung eine Sicherung herunterladen und privat ablegen.
- Den Familien-Code ändern, wenn er außerhalb der Familie bekannt geworden sein könnte.

## Fotos

Für die Foto-Funktion wird nach `db/schema.sql` einmalig `db/fotos.sql` im SQL Editor ausgeführt. Fotos werden im Browser verkleinert (JPEG, größte Seite 1600 Punkte), liegen in der Datenbank und sind nur mit dem Familien-Code abrufbar. Grenzen: 300 Fotos, 100 MB, 30 Fotos pro Stunde.
