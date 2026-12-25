# Tower Forge — The Ashen Bastion

The last fortress that still guards a gate against the Hollow mist. Dark fantasy palette: near-black charcoal ground, a dim stone path, ember, blood-red, frost cyan, and gold.

## Pillars

- **Frames, not guns.** Four playable tower frames (`Ember Spire`, `Blood Font`, `Frost Obelisk`, `Storm Pylon`) — each with sockets, base stats, role tags, Tier 1–3 in-battle upgrades, and targeting priorities (`first` / `strong` / `close` / `last`). A newly built frame auto-sockets a starter Sigil so it fires immediately.
- **Prepare in the Bastion, fight in the Breach.** Runes, Relics, and the Ember Lattice are set in the hub, per tower type. In battle only the main Sigil can be swapped.
- **Ease in.** A main menu greets the player. Features unlock one by one as Depths are cleared, so the first Breach is only frames and a Sigil. Locked Bastion tabs stay visible with a lock and a “Clear Depth N” hint. Drops never grant a type that is still locked.
- **Data-first.** Towers, Sigils, Runes, Relics, affixes, currency, drops, Depths, Atlas nodes, map layouts, Lattice nodes, unlocks, enemies, and enemy mods live in typed data files and are looked up by id.
- **Modifiable stats.** Combat is a `ResolvedAttack` from `resolveLoadout(frame, sigil, runes, relics, extra)`: damage, rate, range, projectiles, chain, pierce, conversion, and gold. Relics and Lattice nodes fold in here, scoped by tags where needed.
- **Permanent ARPG account.** Items, gems, and currency are serializable records with a `uid`, saved in `localStorage`.
- **Cheap to simulate.** Pooled enemies, projectiles, and short FX. No per-frame allocations in the hot loop.
- **Pixel art, staged.** Stage 1 uses one original 16-color-or-less spritesheet (`public/atlas.png`, built by `scripts/build-atlas.mjs` from typed pixel grids — no downloaded art). Icons are 16×16; frames ~32px; the Hollow Sovereign is 48px. The game runs with `pixelArt: true` (nearest-neighbor). Sprite keys come from data (`icon` / `sprite` / anim fields); baked shape textures remain as fallbacks if a frame is missing.

## Core loop

Main menu (Play Campaign, Bastion Hub, How to Play, Settings) → Kingdom Rush-style 3-Dome Campaign Map (`Ashen Vale`, `Blighted Mire`, `Obsidian Spire` — 12 stages per Dome = 36 unique stages) → preview smooth curved path + tower pads and click `PLAY STAGE` → click any carved stone build pad (11–15 curated pads per stage) to open the radial build ring with live range preview → click a built tower for the radial action ring (`UPGRADE` Tier 1–3, `SIGIL` swap, `TARGET` priority, `SELL` 70%) → call waves (with early-call gold bonus), toggle `1x/2x` speed or `PAUSE`, shop between waves → Victory/Defeat summary with 1–3 star rating, spoils, and `NEXT STAGE` / `CAMPAIGN` / `BASTION`. Clearing Stage 12 of a Dome defeats its Dome Boss and unlocks the next Dome.

## Unlock order

- Start: frames, main Sigil swap, Ash Gate (Depth 1) only. No shop Runes.
- Clear Depth 1: Runes, Bastion inscription, shop Runes.
- Clear Depth 2: Relics and the Stash.
- Clear Depth 3: Ember Forge (currency can drop) and enemy pack mods.
- Clear Depth 4: Ember Lattice.

Conditions and tutorial copy live in `src/data/unlocks.ts`. Existing saves inherit whatever their clear depth already implies; they are not shown catch-up popups. Old Depth progress is also mapped onto cleared Atlas nodes.

## Systems

- **Sigils & Runes.** One active Sigil per frame, swapped in battle from a short panel on the frame (plain DPS / range / rate, or “Tap to choose a Sigil” when empty). Loadout Runes apply only when every Rune tag is on the current Sigil. Gems gain XP from that frame’s kills. A frame can be sold back for 70% of its cost.
- **Shop.** Between waves, the Ashen Peddler sells basic level-1 Sigils for gold (with a short first-time explanation); Runes join the stall once unlocked. Bought Sigils go to the bag; tap a placed frame in battle to swap them on. Rare and high-level gems are drop-only.
- **Relics & affixes.** 1–2 slots per frame type. Bases have implicits. Normal / Magic (1 prefix + 1 suffix) / Rare (up to 3+3). Prefixes = damage, suffixes = utility. Affix tiers follow item level. Equipped Relics change resolved stats.
- **Drops.** Enemies drop Relics, Sigils, Runes, and currency (weights in data; rares and the boss drop more). Locked types are omitted. Loot auto-collects into spoils, shown at the end of a Breach, then moves to the stash.
- **Currency (fully random crafting).** Kindle Shard, Ash Mote, Crown Cinder, Sovereign Ember, Rift Salt, Null Ash, Blight Heart (corrupt, then locks), Unbinding Tear (Lattice respec). Used at the Ember Forge once it is open.
- **Stash & Depth.** Stash lists all items, gems, and currency. Node Depth (1–10) is data-driven: HP, counts, speed, wave density, elite chance, lives, starting gold, and boss HP. Depths 1–3 stay relaxed; the curve steps up at Depth 4 (Harsh), then Dire and Sovereign. Depth number and a difficulty mark appear on the Atlas card and the battle HUD. Clearing awards account XP and unspent Lattice points.
- **3-Dome Campaign Map & Smooth Pathways.** 3 dark-fantasy Domes × 12 unique stages = 36 stages in `src/data/domes.ts` (`Ashen Vale`, `Blighted Mire`, `Obsidian Spire`), each with its own biome palette, scenic props, smooth Catmull-Rom spline roads (`src/sim/path.ts`) cached onto an offscreen canvas (`src/game/drawMap.ts`) for 60fps performance, 11–15 non-overlapping strategic stone build pads (`src/game/PadRing.ts`), 1–3 star progression, and a unique Stage 12 Dome Boss (`Cinder Warden`, `Mire Matriarch`, `Hollow Sovereign`).
- **Ember Lattice.** ~40 nodes: Spire (projectile), Font (spell), Totem (aura, future-facing), and an economy center. Small nodes, notables, and three trade-off keystones (Ashen Volley, Sanguine Font, Crown of Cinders). Bind adjacent nodes with points. Bonuses are global or tag-scoped.
- **Enemy rarity.** After Depth 3: Normal / Magic (1–2 mods) / Rare (3–4, ember outline) / Unique packs at later Depths, plus the Unique boss (Hollow Sovereign) on wave 10. Mods: Fleet Ash, Cinder Hide, Rime Hide, Slag Plate, Smoldering, Cinder Split, Ward Shell, Haste Paean, Close Ward.

## Out of scope / deferred

Sound, aura Totem frames, multiplayer and trade. Droppable/craftable Breach map items with quantity/rarity mods are deferred — the Atlas is the campaign map for now.


## Mobile-friendly battle controls & Campaign menu (DOM shell)

- **Why DOM.** The Phaser canvas is a fixed 960×792 world scaled with FIT, so on a 390×844 portrait phone anything drawn inside the canvas shrinks to ~40%. The battle top HUD, the bottom tower dock / tower action bar, the first-battle hint, the Sigil swap sheet, and the Campaign / Dome menu are therefore crisp HTML/CSS (`src/ui/mobileShell.ts`) sized in real CSS pixels.
- **Battle layout.** In battle the unused bottom 120 world px of the old in-canvas HUD is clipped (`#app { overflow: hidden }`), and the 960×672 board is scaled to fit the space between the DOM top bar and the DOM dock. Portrait pins the board just under the top bar. Menu and Bastion keep Phaser's own FIT layout.
- **Bottom Tower Dock.** Four tower cards (Ember 40g, Blood 65g, Frost 60g, Storm 70g) with icon, name, cost, role, and affordable/unaffordable state, plus a persistent START WAVE / CALL WAVE / EARLY WAVE button. Portrait uses a 2×2 grid of large cards.
- **Drag-and-drop.** Pointer events (mouse + touch, `touch-action: none`) drag a card; a ghost icon follows, lifted 56px above the finger on touch. Empty pads pulse; within a generous snap radius (max of 52 world px and ~34 CSS px) the ghost snaps to the pad with a green/gold lock ring and shows the exact range. Release on a snapped pad builds; release elsewhere cancels. Client coordinates convert to world coordinates via `canvas.getBoundingClientRect()`.
- **Tap-to-place.** Tap a card to select it (pads pulse), then tap an empty pad to build. Tapping a card again deselects.
- **Tower Action Bar.** Tapping a built tower shows its range ring and swaps the dock for a large bar: icon, name, tier, DPS, range, Sigil, and big UPGRADE (cost), SIGIL (opens a large DOM Sigil sheet), TARGET, SELL (+refund), and ✕. START WAVE stays visible beside it.
- **Campaign menu.** Full-screen DOM Campaign Realms: three Dome tabs with stars/locks, 12 large stage nodes on a snaking trail (3×4 portrait, 6×2 landscape) with stars, locks, BOSS/NEW tags, stage info card with big PLAY / REPLAY, BASTION back button, and large LOADOUT / STASH / FORGE / LATTICE hub buttons (locked ones marked). The rotate-to-landscape banner is removed.
