# Sats

A text editor for the web that cares about how text is set. `sats-editor` is a
working name, and this is an early version: not published, and the API will
change.

It is a custom element, so it works in any framework or none. Inside it is
Svelte 5 and Tiptap 3.

```html
<script type="module" src="sats.min.js"></script>

<!-- on its own -->
<sats-editor></sats-editor>

<!-- or in place of a textarea, so the form is sent as before -->
<textarea id="body" name="body"></textarea>
<sats-editor for="body"></sats-editor>
```

## What it does

- No toolbar, unless you want one. A menu over selected text, `/` or the plus in
  the margin for new blocks, and a command palette for everything. Those who
  prefer a menu that stays can pin it to the top.
- Six dots beside each block to move it by, with a mouse, a finger or the
  keyboard. A click on them opens what can be done with that very block.
- Blocks say what a text is, not what it looks like.
- Typography as you type, by the rules of the language: Swedish from
  [tiptap-locale-typography](https://github.com/johannaefageras/tiptap-locale-typography),
  and English.
- Sliders for the axes of variable fonts. The result is CSS that looks the same
  in the editor and on the page.
- Paste from Word or Google Docs is cleaned, and the editor says what went.
- Pictures by drag, paste or `/`, with caption, three sizes and alt text. The
  editor keeps count of the pictures that still lack one.
- Tables that set themselves. A column where every cell is a number of the same
  unit is aligned to the right, with figures of equal width. Paste from Excel or
  Google Sheets keeps the content and drops the looks.
- A model's suggestions are shown as changes in the text, to accept or reject.
  They are never part of the document until accepted.

## Properties

| Property | |
| --- | --- |
| `value` | The text as HTML. |
| `for` | Id of a textarea to stand in for. |
| `lang` | The language of the text: `sv` or `en`. Decides quotes, dashes and spaces. Taken from the page if left out. Other languages are left as typed. |
| `locale` | The language of the interface: `sv` or `en`. Also taken from the page. English if there is no other. |
| `labels` | Your own words for the interface, on top of `locale`. |
| `typography` | Rules for a language of your own, as for tiptap-locale-typography. |
| `placeholder` | |
| `fonts` | `[{ name, family, axes: [{ tag, min, max, default }], oldstyle }]`. The common axes have names in both languages. Add `label` for others. |
| `theme` | The slider settings. Listen for `theme` to save them. |
| `suggest` | See below. Without it there is no review button. |
| `upload` | `async (file, { signal }) => address`. Without it there are no pictures. |
| `describe` | `async ({ image, src, prompt, signal }) => alt text`. Adds a button that suggests one. |
| `blocks`, `extensions` | Your own blocks for the menus, and Tiptap extensions for them. Set `insert: true` on a block that is something new, such as a table, and not something text can be turned into. |
| `pinned` | Starts with the menu pinned to the top. Listen for `pin` to remember what the writer chose. |

Methods: `getHTML()`, `getMarkdown()`, `getJSON()`, `getCSS(selector)`,
`getEditor()`. Events: `ready`, `change`, `theme`, `pin`, `receipt`,
`typography`, `reviewerror`.

Set `fonts` and `theme` before the text matters: they decide the CSS.

If your page has a bar of its own that stays at the top, set `--sats-top` to its
height, and the pinned menu stops under it.

## On your page

The interface looks the same on every page. Its classes begin with `sats-`, and
it takes back what the page says about buttons, labels and such, so Bootstrap,
Pico and Bulma leave it alone. Only `!important` and rules with an id reach it.
The typeface is the page's own. The text follows the page, as it will when it is
finished.

To give the interface your colours:

```css
.sats {
  --sats-paper: #fffdf7;
  --sats-ink: #22201c;
  --sats-accent: #0050d0;
}
```

## Blocks and shortcuts

| | |
| --- | --- |
| Drag the six dots | Moves a block, or an item in a list. It goes with the pointer, and the others make room. Several selected blocks go together. Escape puts them back. |
| Click the six dots | Turn into, move, duplicate and delete, and what that kind of block can do: sizes for a picture, headers for a table, a first number for a list. |
| Click the plus | A new line under the block. Alt-click for one above it. |
| Alt+Shift+↑ ↓ | Moves the block, or the row in a table. |
| ⌘K or Ctrl+K | All commands. With text selected, type an address to link it. |

Blocks glide to their new places, except for those who have asked their system for
less motion.

## Connecting a model

The editor never talks to a model itself, and never sees a key. Give it a
function that does:

```js
editor.suggest = async ({ prompt, signal }) => {
  const response = await fetch('/api/suggest', { method: 'POST', body: prompt, signal })
  return response.text()
}
```

`prompt` is ready to send. Return the model's answer as it is, or a list of
`{ block, find, replace, reason }`.

## Pictures

A picture shows at once, and goes to `upload` in the background. Until the
address is back it is not part of `getHTML()`. The HTML is a `figure`:

```html
<figure data-size="wide"><img src="…" alt="…" width="1400" height="933" loading="lazy"><figcaption>…</figcaption></figure>
```

A picture without an `alt` attribute has not been decided on. An empty one is
decoration. SVG files are refused, since they can carry scripts.

## Markdown

`getMarkdown()` writes what Markdown can say, and HTML for the rest: fact boxes,
merged cells, and bold that ends in the middle of a word. What a writer happens to
type, such as `1.` or `*`, stays text. The tests write random documents and have
both markdown-it and marked read them back.

A block of your own is written by its extension's `renderMarkdown`, as in Tiptap,
or as its HTML if it has none.

## Tables

`/table` gives three rows, three columns and a header row. Tab goes to the next
cell, and makes a new row at the end. The HTML is a plain table:

```html
<div class="table-scroll"><table>
  <tr><th scope="col"><p>Item</p></th><th scope="col" data-numeric><p>Price</p></th></tr>
  <tr><td><p>Bun</p></td><td data-numeric><p>35 kr</p></td></tr>
</table></div>
```

`data-numeric` is set by the editor and styled by `getCSS()`. Column widths are
left to the browser: there is nothing to drag, and nothing to break on a phone.
The wrapper lets a wide table scroll without the page doing so.

## Not there yet

Captions for tables, comments, several writers at once, more languages, and a
download that is smaller still (now about 200 kB with gzip).

## Develop

```bash
npm install
npm run dev    # the demo page, from source
npm test
npm run check  # types
npm run demo   # builds dist/ and a static site/
checks/run.sh  # drives the demo in real browsers, see checks/README.md
```
