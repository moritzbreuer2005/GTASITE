# Boss Run Trainer

Übungsseite für den Boss-Run-Modus von [IQMAXXING](https://playiqmaxxing.com/) (inoffiziell). Solo, Duo mit Bot oder Duo online zu zweit.

- Bauen: `python build.py`, Ergebnis ist `public/index.html` (eine einzige Datei)
- `src/sim.js`, `src/boss.js`: Spielregeln vom Originalspiel, `src/trainer.js`: Oberfläche und Online-Duo, `src/net.js`: Verbindung, `src/planner.js`: Bot
- Online-Duo: Die Browser verbinden sich direkt (WebRTC). Zum Finden dient der öffentliche PeerJS-Server, es gibt keinen eigenen Server.
