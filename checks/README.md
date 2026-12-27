# Browser checks

They drive the built demo in `site/` with a real mouse, keyboard and finger, and
compare what comes out. `ok` passed, `FEL` failed. Pictures land in
`$SATS_TMP/shots` (`/tmp/sats-checks/shots`).

```bash
npm run demo          # build first
checks/run.sh chrome  # Chrome, with and without animations
checks/run.sh others  # Firefox and WebKit
```

Needs `pip install playwright selenium`, and the browsers themselves: `CHROME`,
`FIREFOX`, `GECKODRIVER` and `MINIBROWSER` say where they are. WebKit is
`webkit2gtk-driver` from apt, and needs a screen: start `Xvfb :77` and set
`DISPLAY=:77 WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS=1`.

| | |
| --- | --- |
| `blocks` | The handle, the plus, dragging, the block menu, the palette, the pinned menu |
| `touch` | The same with a finger, 390 px wide |
| `in_a_box` | The editor inside something that scrolls by itself |
| `tables`, `pictures`, `english`, `interface` | What they say |
| `smoothness` | Frame times on a slowed computer, and grabbing again before landing |
| `frameworks` | Every style of the interface, with and without Bootstrap, Pico, Bulma and a hostile page. Only heights that follow the text, and where the handle stands beside it, should differ |
| `others_basics`, `others_blocks` | Firefox and WebKit |
