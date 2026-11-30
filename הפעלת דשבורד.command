#!/bin/bash
# לחיצה כפולה: מפעיל את הדשבורד בלי תוסף ופותח אותו ב־Chrome. סגירת החלון עוצרת אותו.
cd "$(dirname "$0")" || exit 1
if lsof -iTCP:8765 -sTCP:LISTEN >/dev/null 2>&1; then
  open -a "Google Chrome" "http://127.0.0.1:8765/dashboard.html"
  exit 0
fi
exec /usr/bin/python3 server.py
