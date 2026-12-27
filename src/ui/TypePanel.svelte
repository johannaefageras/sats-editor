<script lang="ts">
  import type { Labels } from '../core/labels/index.ts'
  import { findFont, type Axis, type Font, type Theme } from '../core/theme.ts'
  import Icon from './Icon.svelte'

  let { theme, fonts, labels, uid, onchange, onfix, onclose }: {
    theme: Theme
    fonts: Font[]
    labels: Labels
    uid: string
    onchange: (theme: Theme) => void
    onfix: () => void
    onclose: () => void
  } = $props()

  type Part = 'text' | 'heading'

  function set(change: (draft: Theme) => void) {
    const draft: Theme = structuredClone($state.snapshot(theme)) as Theme
    change(draft)
    onchange(draft)
  }
  const value = (part: Part, axis: Axis) => Math.min(axis.max, Math.max(axis.min, theme[part].axes[axis.tag] ?? axis.default))
  const digits = (step: number) => (step < 0.01 ? 3 : step < 1 ? 2 : 0)
</script>

{#snippet slider(id: string, label: string, value: number, min: number, max: number, step: number, unit: string, change: (n: number) => void)}
  <div class="sats-row">
    <label for="{uid}-{id}">{label}</label>
    <output for="{uid}-{id}">{labels.number(value, digits(step))}{unit && `\u00A0${unit}`}</output>
    <input id="{uid}-{id}" type="range" {min} {max} {step} {value} oninput={e => change(e.currentTarget.valueAsNumber)} />
  </div>
{/snippet}

{#snippet voice(part: Part)}
  <div class="sats-row sats-font">
    <label for="{uid}-{part}-font">{labels.font}</label>
    <select id="{uid}-{part}-font" value={findFont(fonts, theme[part].font).name} onchange={e => { const name = e.currentTarget.value; set(t => { t[part].font = name }) }}>
      {#each fonts as font (font.name)}<option value={font.name}>{font.name}</option>{/each}
    </select>
  </div>
  {#each findFont(fonts, theme[part].font).axes as axis (axis.tag)}
    {@render slider(`${part}-${axis.tag}`, axis.label ?? labels.axes[axis.tag] ?? axis.tag, value(part, axis), axis.min, axis.max, axis.step ?? 1, '', n => set(t => { t[part].axes[axis.tag] = n }))}
  {/each}
{/snippet}

<section class="sats-type" aria-label={labels.type}>
  <button type="button" class="sats-shut" aria-label={labels.close} onclick={onclose}><Icon name="close" /></button>
  <fieldset>
    <legend>{labels.headings}</legend>
    {@render voice('heading')}
    {@render slider('scale', labels.scale, theme.heading.scale, 1.05, 1.7, 0.01, '', n => set(t => { t.heading.scale = n }))}
    {@render slider('h-leading', labels.leading, theme.heading.leading, 0.85, 1.5, 0.01, '', n => set(t => { t.heading.leading = n }))}
    {@render slider('tracking', labels.tracking, theme.heading.tracking, -0.06, 0.06, 0.005, 'em', n => set(t => { t.heading.tracking = n }))}
  </fieldset>
  <fieldset>
    <legend>{labels.body}</legend>
    {@render voice('text')}
    {@render slider('size', labels.size, theme.text.size, 14, 28, 0.5, 'px', n => set(t => { t.text.size = n }))}
    {@render slider('leading', labels.leading, theme.text.leading, 1.2, 2, 0.01, '', n => set(t => { t.text.leading = n }))}
    {@render slider('measure', labels.measure, theme.text.measure, 18, 46, 1, 'em', n => set(t => { t.text.measure = n }))}
    <label class="sats-check"><input id="{uid}-hyphens" type="checkbox" checked={theme.hyphens} onchange={e => { const on = e.currentTarget.checked; set(t => { t.hyphens = on }) }} />{labels.hyphens}</label>
    {#if findFont(fonts, theme.text.font).oldstyle}
      <label class="sats-check"><input id="{uid}-oldstyle" type="checkbox" checked={theme.oldstyle} onchange={e => { const on = e.currentTarget.checked; set(t => { t.oldstyle = on }) }} />{labels.oldstyle}</label>
    {/if}
  </fieldset>
  <button type="button" class="sats-fix" onclick={onfix}>{labels.fix}</button>
</section>

<style>
  :global(.sats.sats.sats) {
    .sats-type { position: relative; padding: 16px; display: grid; gap: 20px; align-content: start; }
    fieldset { border: 0; margin: 0; padding: 0; min-width: 0; display: grid; gap: 10px; }
    legend { font-weight: 600; font-size: 16px; padding: 0; margin-bottom: 8px; }
    .sats-row { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; align-items: baseline; }
    .sats-row input { grid-column: 1 / -1; width: 100%; margin: 0; height: 28px; accent-color: var(--sats-accent); }
    .sats-row.sats-font { grid-template-columns: 1fr; }
    output { font-variant-numeric: tabular-nums; color: var(--sats-muted); }
    select { font: inherit; font-size: 16px; color: inherit; width: 100%; height: 40px; padding: 0 8px; background: var(--sats-paper); border: 1px solid var(--sats-line-strong); border-radius: 6px; }
    .sats-check { display: flex; gap: 8px; align-items: center; min-height: 32px; }
    .sats-check input { width: 18px; height: 18px; margin: 0; accent-color: var(--sats-accent); }
    .sats-type .sats-shut { position: absolute; top: 10px; right: 10px; width: 36px; padding: 0; }
    .sats-type .sats-fix { justify-self: start; border-color: var(--sats-line-strong); }
  }
</style>
