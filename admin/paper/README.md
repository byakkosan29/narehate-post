# Newspaper maker (Staff Room > Newspaper)

Runs fully in the browser. Nothing is stored on the server. Staff paste one JSON per issue.

- Layout is automatic: items flow into columns on A5 pages. More content = more sheets (4 pages per A4 sheet).
  Less content = fewer sheets, and the text grows (up to 130%) so pages are full. Very long content shrinks the text (down to 84%).
- The masthead (page 1) and running head (other pages) are fixed in `paper.js` (`MASTHEAD`) and `paper.css`.
- Print A4 sheets: print both sides, flip on the short edge, fold in half. Pages are already in booklet order.
- Fonts are SIL OFL (see `fonts/LICENSE-*`). `hyph-en.js` is `hypher` (BSD-3) with the TeX `en-us` patterns.

## JSON

```json
{
  "meta": {"lang":"en","volume":"I","number":"1","date":"1 Jan 2027","dispatch":"001","weather":"Fair in Eastbrook."},
  "options": {"pages":0, "layouts":["three","mainside","band","sidemain","tiles","two","footerband"], "minScale":0.84, "maxScale":1.3},
  "items": [ ...blocks in reading order... ],
  "filler": [ ...optional blocks used only to fill leftover space... ]
}
```
`options` is optional. `pages` = 0 means automatic (a multiple of 4). `layouts` = the page layout for each page in turn, repeated. Choices: `three`, `two`, `mainside` (wide column + narrow side column), `sidemain`, `band` (two wide columns on top, three below), `footerband` (three on top, two below), `tiles`, `one`.
Any block can set `"lang":"id"` (Indonesian is left-aligned, no hyphenation).

Blocks (`**bold**` and `*italic*` work in all text):
`lead` (first item only: kicker, title, deck, byline, body, dropcap), `story` (kicker, title, size s/m/l, deck, byline, body, dropcap),
`text` (body), `serial` (title, chapter, body, tbc), `letter` (head, body, sig), `brief` (head, body),
`notice` (head, no, body[]), `ad` (style solid/double/dots/inverse, head, body, foot), `list` (title, items: ["a","b"] or [["left","right"]]),
`quote` (text, by), `figure` (height mm, svg or image or placeholder, caption), `puzzle` (title, text, answer), `divider`.
`body` is a list of paragraphs (or one string, paragraphs split by a blank line).

## Two languages in one file

Any text field can be `{"en": "...", "id": "..."}`. The language dropdown in Staff Room (or `options.lang`, or `meta.lang`) picks which one is printed. Fields that are the same in both languages can stay plain strings. Layout and page count are worked out separately for each language, so the Indonesian edition may use a different text size or more pages than the English one.
