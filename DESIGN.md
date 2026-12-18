# DESIGN.md — דשבורד תיק (גרסה 3)

Reference: Bencho (bencho.dev, public tokens and blocks in github.com/cabralorenzo/bencho). The previous base was Linear.

## Structure
- **Sheets (tabs)** instead of one long page: סקירה · פקודות לברוקר · מניות · תוכנית ירידה · כסף פנוי · מדדים וקרנות · יומן · הגדרות וגיבוי. Each sheet has its own URL (`#/orders`). Keys 1–8 switch between them, and ← → move along the tab bar.
- **Command palette** (Ctrl/⌘+K or `/`): jump to a sheet, a pending order, a stock, trade/edit a stock, refresh, export/import, theme.
- **Order tickets** (פקודות לברוקר): each rule event becomes numbered broker steps (ביטול / מכירה / הצבה / שינוי) with a copy button per step, plus one confirm button (עדכנתי בברוקר / בוצע: רישום מכירה). The logic mirrors core.js alerts; nothing new is decided in the UI.
- Count badges on the tabs show what needs attention. Red means danger only.

## Kept from Bencho
- Quiet layered surfaces; 1px hairlines drawn as spread shadows (`0 0 0 1px var(--edge)`), never borders or drop shadows on cards.
- Ink in steps (`--ink`, `--ink-2`…`--ink-4`) and translucent washes for tints (`--wash`, `--wash-2`).
- Primary action is a solid ink "slab" (white on dark, black on light), not a colored button.
- Radii: 20 cards, 14 inner panels, 10 controls, pill chips. Motion: `cubic-bezier(.22,1,.36,1)`, entry stagger once per load (`.settled` turns it off for background refreshes). `prefers-reduced-motion` disables everything.
- Light and dark themes. Dark is the default; the toggle is stored in `localStorage.theme` and applied in boot.js before first paint.

## Ours
- Status palette (danger / warn / success / info) with a 12% wash, always paired with an icon or a text label.
- Allocation bar: tall segmented bar, categorical slots 1–4 of the validated dataviz palette (light and dark steps), legend with amounts.
- Hero figure: portfolio value, 56px, proportional figures. Tables keep tabular figures.
- Fonts: Heebo (Hebrew) + Inter (numbers).

## RTL rules
- `<html dir="rtl" lang="he">`, logical properties only.
- Numbers are wrapped in LRI/PDI isolates; mixed strings in the palette use `<bdi>`.
- The price track runs LTR, like a price axis: stop on the left, targets on the right.

## Do / Don't
- Do use color for status only (stop hit = danger, raise stop = warn, target = success).
- Don't add gradients to data, outer shadows on cards, or more than one slab button per view.
