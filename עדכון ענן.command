#!/bin/bash
# מעדכן את התיק בענן (הסוד PORTFOLIO_JSON ב־GitHub) מהקובץ שייצאת מהדשבורד, ומריץ בדיקה מיידית.
cd "$(dirname "$0")" || exit 1
REPO="$(git remote get-url origin 2>/dev/null | sed -E 's#.*github.com[:/]##; s#\.git$##')"
FILE="$(ls -t ~/Downloads/portfolio-*.json 2>/dev/null | head -1)"
[ -z "$FILE" ] && FILE="portfolio.json"
echo "מאגר: $REPO"
echo "קובץ התיק: $FILE ($(date -r "$FILE" '+%d.%m.%Y %H:%M'))"
read -r -p "לעדכן את הענן מהקובץ הזה? (y/n) " a
if [ "$a" = "y" ]; then
  gh secret set PORTFOLIO_JSON -R "$REPO" < "$FILE" && gh workflow run cloud.yml -R "$REPO" && echo "עודכן. ההתראות והאתר יתעדכנו בעוד כ־2 דקות."
fi
read -r -p "Enter לסגירה"
