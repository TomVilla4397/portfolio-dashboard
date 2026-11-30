# DESIGN.md — דשבורד תיק

Reference: Linear, https://styles.refero.design/style/90ce5883-bb24-4466-93f7-801cd617b0d1

## Kept
- Dark layered surfaces: canvas #08090a, card #0f1011, elevated #161718. Surfaces are separated by inset 1px hairlines (#23252a), not shadows.
- Text greys: strong #fff, body #d0d6e0, muted #8a8f98.
- 4px spacing rhythm. Radii: 4 for badges, 6 for controls, 12 for cards. Weights stay at 600 or below.
- One accent-filled primary action per view ("רענון").

## Changed
- Accent: periwinkle #8fa8ff instead of the reference's acid lime, so the page has its own identity.
- Added a status palette, which the reference lacks: danger #ff6b70, warn #f2b84b, success #4cc38a, info #5cc8e0, each with a 12% tint background.
- Fonts: Heebo for Hebrew and Inter for numbers (tabular-nums), used in place of the proprietary Inter Variable.
- Display sizes are scaled down for an app screen (h1 24, h2 17, KPI 22).
- Tables are dense: 13px cells, 12px headers, hairline row dividers.

## RTL rules
- `<html dir="rtl" lang="he">`, logical properties only.
- Numbers are wrapped in LRI/PDI isolates so signs and % render correctly.
- The price track runs LTR, like a price axis: stop on the left, targets on the right.
- Every absolutely positioned helper (.sr-only) sits inside a positioned scroll container.

## Do / Don't
- Do use color for status only (stop hit = danger, raise stop = warn, target = success).
- Don't add gradients, outer shadows on cards, or a second filled button in a view.
