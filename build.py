"""Baut alles zu einer einzigen Datei zusammen: public/index.html"""
import json, os, re
from pathlib import Path
src = Path(__file__).parent / "src"
read = lambda n: (src / n).read_text(encoding="utf-8")

def patch(s, old, new):
    if s.count(old) != 1:
        raise SystemExit(f"boss.js hat sich geaendert, Stelle nicht eindeutig: {old}")
    return s.replace(old, new)

boss = read("boss.js")
boss = patch(boss, "endStep = -1; killed = 0;", "endStep = -1; killed = o.k0 | 0;")  # Start-Boss waehlbar
boss = patch(boss, "boss = genBoss(seed, 1, np); phase", "boss = genBoss(seed, killed + 1, np); phase")
boss = patch(boss, "if (hit) die(k, cause);", "if (hit && !(H.god && H.god(cause, k))) die(k, cause);")  # Unsterblich
boss = patch(boss, "const amt = C.PERFECT_DMG * boss.maxHp;", "const amt = C.PERFECT_DMG * boss.maxHp * (H.crit ? H.crit(k, steps) : 1);")  # Crit (nur mit Boost)
boss = patch(boss, "if (!alive) return;", "if (!alive || H.noRed) return;")  # Laser-Training
head = "const B = IQBoss, DT = 1 / 120, FW = IQSim.AW, FH = IQSim.AH, HR = B.CONFIG.HITBOX;\n"
page = read("page.html")
# Oeffentliches Leaderboard: nur an, wenn db/config.json ausgefuellt ist (BR_DB_CONFIG = andere Datei zum Testen)
db = json.loads(Path(os.environ.get("BR_DB_CONFIG", Path(__file__).parent / "db" / "config.json")).read_text(encoding="utf-8"))
if db["url"] and not (re.fullmatch(r"https://[a-z0-9-]+\.supabase\.co", db["url"]) and re.fullmatch(r"sb_publishable_[\w-]+", db["key"])):
    raise SystemExit("db/config.json: Adresse oder oeffentlicher Schluessel sieht falsch aus")
online = read("online.js").replace("/*DB_URL*/", db["url"]).replace("/*DB_KEY*/", db["key"])
if db["url"]:
    page = patch(page, "connect-src wss://0.peerjs.com", "connect-src wss://0.peerjs.com " + db["url"])
for name, code in {"SIM": read("sim.js"), "BOSS": boss, "PLANNER": head + read("planner.js"), "NET": read("net.js"), "SFX": read("sfx.js"), "BOARD": read("board.js"), "EXTRAS": read("extras.js"), "GFX": read("gfx.js"), "ONLINE": online, "TRAINER": read("trainer.js")}.items():
    page = patch(page, f"/*{name}*/", code)
out = Path(__file__).parent / "public"
out.mkdir(exist_ok=True)
(out / "index.html").write_text(page, encoding="utf-8", newline="\n")
print("fertig:", out / "index.html", len(page), "Zeichen")
