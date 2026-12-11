#!/usr/bin/env python3
"""Stand-in for the meal tracker's read-only API in the demo: made-up days for the Nutrition panel.

GET /api/days?days_ago=N&count=K answers like the real bot (github.com/hexxt-git/meal-tracking-bot).
"""
import datetime, json, random
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs, urlparse

GOALS = {"kcal": 2400, "protein_g": 160, "carbs_g": 260, "fat_g": 80, "objective": "maintain"}
MEALS = [
    ("08:10", "Greek yogurt bowl", [("Greek yogurt", "250 g", 240, 25, 10, 10), ("Granola", "40 g", 180, 4, 26, 7), ("Blueberries", "80 g", 45, 1, 11, 0)]),
    ("12:45", "Chicken rice bowl", [("Grilled chicken", "180 g", 300, 54, 0, 8), ("Jasmine rice", "200 g", 260, 5, 57, 1), ("Avocado", "half", 120, 1, 6, 11)]),
    ("16:20", "Protein shake", [("Whey protein", "1 scoop", 120, 24, 3, 2), ("Banana", "1 medium", 105, 1, 27, 0)]),
    ("20:05", "Salmon and potatoes", [("Baked salmon", "160 g", 330, 34, 0, 21), ("Roast potatoes", "250 g", 230, 5, 45, 5), ("Green salad", "1 bowl", 60, 2, 6, 3)]),
]


def day(date, n):
    rnd = random.Random(date.isoformat())
    shown = MEALS[: 2 if n == 0 else 4 - rnd.randint(0, 1)]
    meals = []
    for i, (time, title, items) in enumerate(shown):
        scale = 1 if n == 0 else rnd.uniform(0.8, 1.2)
        rows = [{"name": a, "portion": b, "kcal": round(k * scale), "protein_g": round(p * scale), "carbs_g": round(c * scale), "fat_g": round(f * scale)}
                for a, b, k, p, c, f in items]
        meals.append({"id": f"{date}-{i}", "time": time, "description": title, "note": "post-run" if i == 1 and n == 0 else None, "items": rows,
                      **{key: sum(r[key] for r in rows) for key in ("kcal", "protein_g", "carbs_g", "fat_g")}})
    totals = {key: sum(m[key] for m in meals) for key in ("kcal", "protein_g", "carbs_g", "fat_g")}
    return {"date": date.isoformat(), "label": date.strftime("%a %-d %b"), "offset_minutes": 0, "goals": GOALS, "totals": totals, "meals": meals}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        if url.path != "/api/days":
            self.send_response(404)
            self.end_headers()
            return
        q = parse_qs(url.query)
        start, count = int(q.get("days_ago", ["0"])[0]), int(q.get("count", ["1"])[0])
        today = datetime.datetime.now(datetime.timezone.utc).date()
        days = [day(today - datetime.timedelta(days=n), n) for n in range(start, start + count)]
        body = json.dumps({"days": days}).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


HTTPServer(("127.0.0.1", 47613), Handler).serve_forever()
