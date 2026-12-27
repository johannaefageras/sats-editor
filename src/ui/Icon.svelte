<script lang="ts" module>
  const paths = {
    link: 'M6.8 9.2a2.6 2.6 0 0 0 3.7 0l2.2-2.2a2.6 2.6 0 0 0-3.7-3.7l-.9.9M9.2 6.8a2.6 2.6 0 0 0-3.7 0L3.3 9a2.6 2.6 0 0 0 3.7 3.7l.9-.9',
    down: 'M4 6.5 8 10.5l4-4',
    left: 'M10 3.5 5.5 8l4.5 4.5',
    right: 'M6 3.5 10.5 8 6 12.5',
    close: 'M4 4l8 8M12 4l-8 8',
    plus: 'M8 3v10M3 8h10',
    // Dots are lines without length, with round ends.
    grip: 'M5.7 3.4h.01M10.3 3.4h.01M5.7 8h.01M10.3 8h.01M5.7 12.6h.01M10.3 12.6h.01',
    bullet: 'M7 4h6.5M7 8h6.5M7 12h6.5M3 4h.01M3 8h.01M3 12h.01',
    ordered: 'M7 4h6.5M7 8h6.5M7 12h6.5M2.3 3.2l1-.7v3M2.2 10.6a.9.9 0 0 1 1.7.4c0 .8-1.7 1.4-1.7 2.3h1.9',
    quote: 'M3 3v10M6.5 5h7M6.5 8h7M6.5 11h4',
    aside: 'M3.5 2.8h9a1 1 0 0 1 1 1v8.4a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V3.8a1 1 0 0 1 1-1ZM5.5 6.3h5M5.5 9.5h3',
    table: 'M3.3 2.8h9.4a.8.8 0 0 1 .8.8v8.8a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8V3.6a.8.8 0 0 1 .8-.8ZM2.5 6.3h11M2.5 9.7h11M8 6.3v6.9',
    image: 'M3.3 2.8h9.4a.8.8 0 0 1 .8.8v8.8a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8V3.6a.8.8 0 0 1 .8-.8ZM2.7 11.5l3.2-3.2 2.4 2.4 1.7-1.7 3.3 3.2M10.5 5.9h.01',
    undo: 'M5.5 3 2.8 5.7l2.7 2.7M3 5.7h6.3a3.5 3.5 0 0 1 0 7H6.5',
    redo: 'M10.5 3l2.7 2.7-2.7 2.7M13 5.7H6.7a3.5 3.5 0 0 0 0 7h2.8',
    pin: 'M5.8 2.5h4.4M6.5 2.5v4L4.3 9.3h7.4L9.5 6.5v-4M8 9.3v4.2',
    search: 'M7 2.8a4.2 4.2 0 1 1 0 8.4 4.2 4.2 0 0 1 0-8.4ZM10.2 10.2l3.2 3.2',
  }
  export type IconName = keyof typeof paths
</script>

<script lang="ts">
  let { name }: { name: IconName } = $props()
</script>

<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width={name === 'grip' ? 2.3 : 1.5} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>

<style>
  :global(.sats.sats.sats) {
    svg { flex: none; width: 16px; height: 16px; margin: 0; box-sizing: border-box; vertical-align: baseline; fill: none; stroke: currentColor; }
  }
</style>
