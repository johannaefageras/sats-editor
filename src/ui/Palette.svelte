<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { findActions, shortcut, type Action } from '../core/action.ts'
  import type { Labels } from '../core/labels/index.ts'

  let { actions, extra, labels, uid, onclose }: {
    actions: Action[]
    /** Something made from what is typed, such as a link to an address. */
    extra: (typed: string) => Action | null
    labels: Labels
    uid: string
    onclose: (action?: Action) => void
  } = $props()

  let dialog: HTMLDialogElement
  let list: HTMLElement
  let typed = $state('')
  let chosen = $state(0)

  const found = $derived.by(() => {
    const first = extra(typed)
    return [...(first ? [first] : []), ...findActions(actions, typed)]
  })

  // A modal dialog is on top of everything, also where the host cuts off what goes outside the editor.
  onMount(() => dialog.showModal())

  function key(event: KeyboardEvent) {
    if (event.isComposing) return
    const n = found.length || 1
    if (event.key === 'ArrowDown') chosen = (chosen + 1) % n
    else if (event.key === 'ArrowUp') chosen = (chosen - 1 + n) % n
    else if (event.key !== 'Enter') return
    event.preventDefault()
    if (event.key === 'Enter') return found[chosen] && onclose(found[chosen])
    void tick().then(() => list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }))
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog class="sats-palette" bind:this={dialog} aria-label={labels.commands} oncancel={e => { e.preventDefault(); onclose() }} onclick={e => e.target === dialog && onclose()}>
  <div>
    <input type="text" role="combobox" aria-expanded="true" aria-controls="{uid}-commands" aria-activedescendant={found.length ? `${uid}-command-${chosen}` : undefined} aria-label={labels.commands} autocomplete="off" autocapitalize="off" spellcheck="false" placeholder={labels.commandsHint} bind:value={typed} oninput={() => { chosen = 0; list.scrollTop = 0 }} onkeydown={key} />
    <div id="{uid}-commands" role="listbox" aria-label={labels.commands} bind:this={list}>
      {#each found as action, i (action.id)}
        {#if !typed.trim() && action.group !== found[i - 1]?.group}<div class="sats-group" role="presentation">{action.group}</div>{/if}
        <!-- svelte-ignore a11y_interactive_supports_focus -->
        <div role="option" id="{uid}-command-{i}" aria-selected={i === chosen} onclick={() => onclose(action)} onpointermove={() => (chosen = i)}>
          <span>{action.label}{#if action.pressed}<b aria-hidden="true">✓</b>{/if}</span>
          {#if action.keys}<kbd>{shortcut(action.keys)}</kbd>{:else if typed.trim()}<small>{action.group}</small>{/if}
        </div>
      {:else}
        <p>{labels.commandsNone}</p>
      {/each}
    </div>
  </div>
</dialog>

<style>
  :global(.sats.sats.sats) {
    .sats-palette { position: fixed; inset: 0; margin: min(14dvh, 120px) auto auto; width: min(520px, calc(100vw - 24px)); max-width: none; padding: 0; border: 0; outline: 1px solid transparent; border-radius: 12px; background: var(--sats-raised); color: var(--sats-ink); box-shadow: var(--sats-shadow); overflow: hidden; }
    .sats-palette::backdrop { background: rgb(0 0 0 / 0.22); }
    .sats-palette > div { display: grid; grid-template-rows: auto minmax(0, 1fr); max-height: min(460px, 70dvh); }
    input { font: inherit; font-size: 17px; color: inherit; background: none; border: 0; border-bottom: 1px solid var(--sats-line); height: 52px; padding: 0 18px; min-width: 0; outline: none; }
    /* It always has the focus. */
    .sats-palette input:focus-visible { outline: none; }
    input::placeholder { color: var(--sats-muted); opacity: 1; }
    [role='listbox'] { overflow-y: auto; padding: 6px; overscroll-behavior: contain; }
    .sats-group { padding: 10px 12px 4px; font-size: 14px; color: var(--sats-muted); }
    .sats-group:first-child { padding-top: 4px; }
    [role='option'] { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; padding: 8px 12px; border-radius: 6px; cursor: pointer; scroll-margin: 32px 0 6px; }
    [aria-selected='true'] { background: var(--sats-ink); color: var(--sats-paper); }
    b { margin-inline-start: 0.5em; font-weight: 400; }
    kbd, small { font: inherit; font-size: 14px; color: var(--sats-muted); white-space: nowrap; }
    [aria-selected='true'] :is(kbd, small) { color: inherit; }
    p { margin: 0; padding: 10px 12px; color: var(--sats-muted); }
  }
</style>
