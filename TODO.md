# Next steps

Shipped: mobile-friendly DOM battle HUD + bottom tower dock with drag-and-drop and tap-to-place, large tower action bar and Sigil sheet, full-screen DOM Campaign / Dome menu with hub shortcuts, main menu, progressive unlocks, 4 tower frames with Tier 1–3 upgrades & targeting priorities, Kingdom Rush-style 3-Dome × 12-stage Campaign Map (36 distinct stages across Ashen Vale, Blighted Mire, and Obsidian Spire with 1–3 star ratings and 3 Dome Bosses), smooth Catmull-Rom curved pathways with cached biome terrain & props, 11–15 curated stone tower build pads per stage with radial build/action rings, floating damage/crit numbers, early-wave gold bonus, 1x/2x speed & pause, sockets, Bastion loadouts with unspent Lattice badge, Relics and affixes, drops and spoils, between-wave shop, Forge currency, stash, ~40-node Ember Lattice, enemy rarity and pack mods, and stage-1 pixel sprites.

Deferred:

1. **Breach map items.** Droppable/craftable maps with mods that raise quantity and rarity.
2. **Totem frames and aura Sigils.** Lattice Totem nodes are already tagged for them.
3. Forge Relic paging when the bag is longer than one page.
4. Sound effects / ambient audio, and a narrative layer per Dome.
5. Authoritative multiplayer and player trade of currency, Sigils, Runes, and Relics.

Sprite stages 2+:

6. **Skill VFX.** Larger charges, nova petals, chain arcs, and socket-proc flourishes beyond impact bursts.
7. **Custom pixel UI frames.** Ornate panel borders and sockets as pixel art frames.

9. Make the Bastion hub tabs themselves (Loadout, Stash, Forge, Lattice content) as large and portrait-friendly as the new Campaign menu.

## Done: gradual tower & ability unlocks
- [x] Data-driven unlock curve: Ember only on Stage 1; Frost + Upgrades after Stage 1; Blood + Runes after Stage 2; Storm + Sigil/Target after Stage 3; Relics/Stash depth 4, Forge/mods depth 5, Lattice depth 6.
- [x] Dock shows only unlocked towers; action bar hides locked actions; HTML NEW UNLOCK card; old-save migration.
