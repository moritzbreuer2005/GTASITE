# Boss Run Trainer

Übungsseite für den Boss-Run-Modus von IQMAXXING (inoffiziell, Originalspiel von jinjomaxx). Solo, Duo mit Bot oder Duo online zu zweit.

- Bauen: `python build.py`, Ergebnis ist `public/index.html` (eine einzige Datei)
- `src/sim.js`, `src/boss.js`: Spielregeln vom Originalspiel, `src/trainer.js`: Oberfläche und Online-Duo, `src/net.js`: Verbindung, `src/planner.js`: Bot
- Online-Duo: Die Browser verbinden sich direkt (WebRTC). Zum Finden dient der öffentliche PeerJS-Server, es gibt keinen eigenen Server.

## Öffentliches Leaderboard

Liegt in einer Supabase-Datenbank (`boss-run-leaderboard`). Aufbau: `db/leaderboard.sql`. `db/config.json` enthält nur Adresse und öffentlichen Schlüssel; beide stehen auch im Browser und sind kein Geheimnis. Den geheimen Schlüssel (`sb_secret_…`) nie hier ablegen. Leere Adresse = Leaderboard nur auf dem Gerät.

`db/002_names_ghosts.sql`: Namen gehören dem Code des Browsers, der sie zuerst benutzt (in der Datenbank liegt nur ein Hash). Duo-Läufe zählen erst, wenn beide sie melden. Dazu der Geist des Tages und die Tagessieger.

`db/003_weekly.sql`: Jede Woche (ab Montag, deutsche Zeit) hat ihre eigene Liste. Alte Wochen bleiben gespeichert und lassen sich auf der Seite durchblättern.
