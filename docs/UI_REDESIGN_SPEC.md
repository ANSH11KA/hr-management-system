# UI redesign spec, stage 1: shared look

## Principles
Compact and data-first. Uses the full width of the screen. White surfaces on a light grey ground. One accent colour. Base text 13px.

## Colour tokens
- ground #F4F5F7; surface #FFFFFF; surface-subtle #FAFBFC (table header, row hover)
- border #E3E6EB; divider #ECEEF2 (card header) and #EEF0F3 (rows); control border #D3D8E0, hover #A9B1BF
- text #171B26; muted text #5B6474; menu text #4A5263; label text #3D4555
- accent #1F5AE0 (placeholder until the brand colour arrives); accent hover #1747B5; accent-soft = color-mix(in srgb, accent 10%, #FFFFFF)
- status pairs (background / text): green #E6F4EC / #13693A; amber #FFF3DC / #8A4B00; red #FDECEA / #B42318; blue #E7EEFC / #1B4AB8; grey #EEF0F4 / #3D4555
- avatar #E8ECF3 / #2B3445; tooltip #171B26 / #FFFFFF; error #B42318; menu hover #F1F3F6

Status meaning: green = approved, present, complete, ready. Amber = pending, late, needs attention. Red = rejected, absent, blocked, error. Blue = in progress, on leave, info. Grey = draft, off, neutral.

## Type
Inter, system-ui, sans-serif. Weights 400, 500, 600, 700.
- base 13/18; labels and small text 12; menu label 11/14 weight 600
- page title 16/20 weight 700; card title 13 weight 600; side-panel title 15/20 weight 700; number-card value 20/26 weight 700

## Shape and spacing
- radius: cards 8, controls 6, badges 4, chips 14, avatars round
- page padding 12px 16px 20px; gap between cards 12; card header padding 10px 12px; card body padding 12; table cell 7px 9px; list row 9px 12px
- heights: buttons, inputs and selects 32; small buttons 28; chips 28; badges 20; tabs 38
- cards have a 1px border and no shadow

## Shell
The app is exactly 100vh tall. The document itself does not scroll.

1. Announcement strip: the very top, full width, above the side menu. Height 32, white, bottom border.
   - Left: megaphone icon and the word "Announcements", 12px weight 700 in accent, linking to the announcements page.
   - Middle: active announcements scrolling from right to left, linear, one pass in 45s, looping, 56px between items. Important ones start with an amber "Important" badge.
   - Right: a "Pause" checkbox.
   - Pauses while hovered and while Pause is ticked. No animation under prefers-reduced-motion.
   - Hidden when there are no active announcements. Not shown on sign-in.
2. Under it, a row: side menu, then content column.
3. Side menu: width 84, white, right border, padding 8px 6px.
   - Top: logo square 36, radius 8. Use the company logo if there is one, else initials on accent.
   - Middle: menu items. Each is a column: icon 20 (stroke 1.8) above a label 11/14 weight 600. Padding 4px 2px, radius 8, 2px between items. Colour #4A5263, hover background #F1F3F6. Active: accent text, accent-soft background, aria-current="page".
   - If items do not fit, this list alone scrolls by wheel, with the scrollbar hidden. The logo and the user block never scroll.
   - Bottom, pinned: user block with a top divider, avatar 28 with initials, name 11/14 weight 600, role 11/14 muted. Clicking it opens the existing profile and logout actions.
4. Content column:
   - Top bar: white, bottom border, padding 8px 16px, wraps. Page title with one muted line under it on the left. The page's existing actions on the right, primary action as a filled accent button. Bell, company switcher and search stay here if they exist today.
   - Tabs row, only where a menu group has more than one page or a page has sections: white, bottom border, padding 0 16px. Tab height 38, 13px weight 600, colour #4A5263. Active tab: accent text and a 2px accent underline. Scrolls sideways with no visible scrollbar.
   - Main: the only scrolling area (overflow-y auto). Padding 12px 16px 20px, 12px between blocks. No max-width.
5. At 720px or less: height auto and normal page scrolling. The side menu becomes a horizontal scrolling row at the top, items at least 64 wide.

## Components
- Card: white, 1px border #E3E6EB, radius 8. Header: flex, wraps, gap 8, padding 10px 12px, bottom divider, title 13 weight 600.
- Button: height 32, padding 0 12, radius 6, border #D3D8E0, white, text #171B26, weight 500, icon 14 with gap 6, hover border #A9B1BF. Primary: accent background and border, white text. Small: height 28, 12px.
- Chip filter: height 28, radius 14, 12px weight 600, border #D3D8E0, white, text #3D4555. Selected: accent border, accent-soft background, accent text, aria-pressed.
- Badge: height 20, padding 0 7, radius 4, 12px weight 600, colours from the status pairs.
- Table: full width. Header cells 12px weight 600 muted, padding 7px 9px, background #FAFBFC, bottom border #E3E6EB, no wrap. Body cells padding 7px 9px, bottom border #EEF0F3, row hover #FAFBFC. Numbers right-aligned. The table sits in an overflow-x auto box. Row avatar 24.
- Inputs and selects: height 32, padding 0 9, radius 6, border #D3D8E0, 13px. Label above, 12px weight 600 #3D4555, gap 4. Error: border and message #B42318, message 12px weight 500. Hint: 12px muted. Keep the existing field width system (xs 120, s 180, m 240, l 360, xl 480, full).
- Number cards: always one row. Grid with grid-auto-flow column and equal columns of minmax(0, 1fr), gap 8. Never wraps. Each card: padding 8px 10px, label 12px weight 500 muted, value 20/26 weight 700, both on one line with ellipsis. Any extra detail is not on the card: it shows in a tooltip on hover and on keyboard focus (tabindex 0). Tooltip: #171B26, white text, radius 6, padding 6px 9px, 12/16, max-width 230, placed under the card. First line bold "Label: value", second line the detail. On the last two cards it aligns to the right edge.
- List row: flex, gap 10, padding 9px 12px, bottom divider #EEF0F3.
- Links: accent, hover #1747B5.

## Reference CSS from the approved design
Adapt this to the project's Tailwind v4 tokens and components. Do not paste it in as a second styling system.

.app{height:100vh;overflow:hidden;display:flex;flex-direction:column}
.mq{flex:none;height:32px}
.shell{flex:1 1 auto;min-height:0;display:flex}
.rail{flex:0 0 84px;display:flex;flex-direction:column;gap:2px;padding:8px 6px}
.navlist{flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:none;display:flex;flex-direction:column;gap:2px}
.navlist::-webkit-scrollbar{display:none}
.col{flex:999 1 560px;min-width:0;min-height:0;overflow:hidden;display:flex;flex-direction:column}
.col>header,.col>[role=tablist]{flex:none}
.col>main{flex:1 1 auto;min-height:0;overflow-y:auto}
[role=tablist]{overflow-x:auto;scrollbar-width:none}
@keyframes mq{from{transform:translateX(0)}to{transform:translateX(-100%)}}
.mqt{display:inline-flex;gap:56px;padding-left:100%;animation:mq 45s linear infinite}
.mq:hover .mqt,.mq:has(.mqp:checked) .mqt{animation-play-state:paused}
@media (prefers-reduced-motion:reduce){.mqt{animation:none;padding-left:0}}
.tiles{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:8px}
.tile{position:relative;padding:8px 10px}
.tip{display:none;position:absolute;left:0;top:calc(100% + 4px);z-index:6;width:max-content;max-width:230px}
.tile:hover .tip,.tile:focus .tip{display:block}
.tile:nth-last-child(-n+2) .tip{left:auto;right:0}
@media (max-width:720px){.app{height:auto;overflow:visible}.shell{flex-wrap:wrap}.col,.col>main{overflow:visible}.rail{flex:1 0 100%;flex-direction:row;overflow-x:auto}.navlist{flex-direction:row;overflow:visible}}

Two layout traps found while designing:
- The row holding the side menu and content must not wrap on desktop. With flex-wrap, the content stops scrolling and is cut off.
- The top bar, tabs row and strip must be flex: none, or they get squeezed when the page content is long.
