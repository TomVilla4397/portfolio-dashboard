#!/bin/bash
# לחיצה כפולה: סורק net-net בארה"ב, אירופה וישראל ופותח דוח מחקר. אין פקודות קנייה בלי אישור (research/policy.mjs).
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "צריך Node.js 20 ומעלה: https://nodejs.org"; read -r -p "Enter לסגירה"; exit 1; }
node research/netnet.mjs
R="$(ls -t research/net-net/out/*/netnet-report.html 2>/dev/null | head -1)"
[ -n "$R" ] && open "$R"
read -r -p "Enter לסגירה"
