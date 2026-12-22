# MORAL VECTOR: Chronicles of the Zarth Collective — Story & Kit Bible

> **Format:** Turn-based 2v2 JRPG (Pokémon Double-Battle style)  
> **Campaign Scope:** Tight 5-Act campaign (~20–30 min) — 5 main zones (`Cutscene -> Repeatable Warm-Up Mob -> Boss`), Camp / Item Shop & Level-Ups between nodes.  
> **Party:** Zach ("Zarth") + 1 active partner (free bench swap on your turn, 7 naturally recruited allies = 8 playable characters).  
- **Boss Ladder:** Siegel → Ethan (Major) & Ethan (Maione) → Steven → Ayako → Emperor Maximilian Chelminski & MORAL VECTOR (Phase 1 & Phase 2).

> [!NOTE]
> **Implementation Flag (`src/types/game.ts`):** `CharacterId` currently lists 13 characters (`zach`, `ben`, `tom`, `josh`, `izzy`, `noah`, `alex`, `kent`, `siegel`, `ethan_major`, `ethan_maione`, `ayako`, `max`). **Steven** (`steven`) is the Act 3 Boss and is included below with a full 4-move kit table—add `'steven'` to `CharacterId` when wiring battle data.

---

## 1. Combat Rules & Elemental Matchup Chart

### Core 2v2 Mechanics
- **Active Slots:** 2 party members vs. 2 enemies (Zach starts active alongside 1 chosen partner; either slot can execute a free **Swap** with any living bench ally without spending MP, consuming only that unit's action—or keep it fast by acting immediately after swap if tuned later).
- **Turn Structure:** Command phase for both active allies → speed-ordered resolution (`spd` stat, with tie-breaker favoring the party).
- **Actions:** `Move` (4 moves/unit, MP resource), `Item` (consumable from shared inventory), `Swap` (bench rotation), `Guard` (halves incoming damage for 1 turn, restores **+8 MP**).
- **Statuses (`StatusKind`):**
  - `charged` — *Psyche Up!* Next offensive move deals **1.8× damage** and consumes the buff.
  - `atk_up` — Stackable up to **3×** (**+25% / +50% / +75% ATK**) for N turns (refreshes duration).
  - `def_down` — Stackable up to **3×** (**+25% / +50% / +75% DMG taken**) for N turns (refreshes duration).
  - `guard` — **-50% damage taken** until next turn.
  - `stun` — Skips next turn (cleared on turn end).
  - `poison` — Loses **8% max HP** at end of each turn.
- **Leveling & Camp:** Beating warm-up mobs and bosses awards XP (shared across recruited roster; bench gets 80%) and Gold (`$`). Camp heals full HP/MP for a small fee (or free after every boss clear) and opens the Shop + Party Order screen.

### Elemental Matchup Chart (`ElementType`)

Core 4-element cycle (`1.5×` **WEAK**, `0.75×` **RESIST**, `1.0×` **NEUTRAL**). UI display labels: **`NORMIE`** (`reality`), **`BRAINROT`** (`brainrot`), **`JUDGMENT`** (`audit`), **`CHAOS`** (`entropy`), **`SUPPORT`** (`support`).

| Attacker ↓ / Defender → | `NORMIE` (`reality`) | `BRAINROT` (`brainrot`) | `JUDGMENT` (`audit`) | `CHAOS` (`entropy`) | `SUPPORT` (`support`) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`NORMIE` (`reality`)** *(Grounded, Medical, Physical)* | `1.0×` | **`1.5×` WEAK** | `1.0×` | `0.75×` RESIST | `1.0×` |
| **`BRAINROT` (`brainrot`)** *(Memes, Surrealism, Irony)* | `0.75×` RESIST | `1.0×` | **`1.5×` WEAK** | `1.0×` | `1.0×` |
| **`JUDGMENT` (`audit`)** *(Receipts, Law, Lab Logic)* | `1.0×` | `0.75×` RESIST | `1.0×` | **`1.5×` WEAK** | `1.0×` |
| **`CHAOS` (`entropy`)** *(Void, Spite, Wildcards)* | **`1.5×` WEAK** | `1.0×` | `0.75×` RESIST | `1.0×` | `1.0×` |
| **`SUPPORT` (`support`)** *(Triage, Tea, Empathy)* | `1.0×` | `1.0×` | `1.0×` | `1.0×` | `1.0×` |

> **Why it reads funny *and* plays smart:** Touching grass (`reality`) shatters delusions (`brainrot`); unhinged shitposting (`brainrot`) breaks spreadsheets and rigid logic (`audit`); receipts & hard boundaries (`audit`) contain raw chaos (`entropy`); cosmic void & server rot (`entropy`) wear down real-world anchors (`reality`).

---

## 2. Tight 5-Act Campaign Outline (~20–30 Min)

**Premise:** One morning, the Discord server literally collapses into an RPG overworld governed by **MORAL VECTOR**—an overworked, hallucinating AI courtroom rebuilt by **Emperor Maximilian Chelminski** from atop the golden clouds. Zach ("Zarth"), tired of being branded Bronze, "Boosted," and the group's permanent scapegoat, discovers a cursed Summoner Contract stamped directly onto his desktop. To shut down the audit loop and reclaim the server, he has to rally the group across five escalating zones—each ruled by a familiar face with too much ego and a signature construct.

### Act 1 — *Bronze 4 Ruins & Fandom Arcade Gate*
- **Arena Theme:** `bronze_ruins` (Cracked low-elo ranked pillars, arcade neon signs, flickering CRT glow.)
- **Target Level:** Lv. 1 → Lv. 4
- **Opening Cutscene & Recruitments:**
  - **Zach** wakes up in Bronze 4 with a blank `Written Contract`, a thermos of plain black tea, and a glowing summon sigil. **Ben** rolls up in his Prius ("don't eat ice cream on the leather seats"), tossing Zach a spreadsheet invoice for his own rescue. **Ben joins (Early #1).**
  - At the busted server rack beside the ruins, **Tom** (`kubbermint`) is casually overclocking a Linux box to mute notifications. He decides ending Max's uptime is funnier than logging off. **Tom joins (Early #2).**
  - Outside the grocery dairy cooler, **Josh** arrives on two green Monsters delivering a three-paragraph monologue comparing the ruins to *The Irishman* and shouting about Guplinland. He spots Zach spiraling and sighs: *"Alright, fine. I'll keep you alive."* **Josh joins (Early #3).**
- **Repeatable Warm-Up Mob:** `bronze_slime` + `spite_imp` *(Reward: 70 XP / $50)* — Sticky low-elo blobs spamming excuses and tiny red-ping imps. Teaches `weak`/`resist`, `charged`, and free swapping.
- **Boss Encounter:** **Siegel** + **Fandom Animatronic** (`fandom_amalgam`) *(Lv. 3 Boss | Reward: 185 XP / $145)*
  - **Intro Beat:** Siegel blocks the arcade gate wearing a cardboard crown, grumbling about how the program doesn't work, flanked by an Undertale/FNAF/Sonic chimera animatronic. Ex-Honeywell N95 mask factory worker, normie Democrat-coded, trans rights supporter, rough at school, stubbornly literal, and holding a petty High School Smash Bros King rivalry with Zach.
  - **Outro Beat:** Siegel retreats demanding to know what his mom's car having a dent has to do with anything, accidentally dropping a turnpike toll pass beside his old Honeywell N95 badge. Camp unlocks before Act 2.

### Act 2 — *The Agrarian Turnpike*
- **Arena Theme:** `agrarian_turnpike` (Delaware highway interchange fused with endless tilled wheat fields, wooden watchtowers, stacked crates of pickled jars, and a shimmering Skyrim-blue lantern fog.)
- **Target Level:** Lv. 4 → Lv. 8
- **Recruitment Beats:**
  - Halfway up the on-ramp, a sputtering Hyundai pulls off smoking pistachio fumes. **Izzy** bursts out waving a glowing nail-file wand while **Mr. Cannoli** perches triumphantly on her backpack, purring like an engine block. *"The server tried to gatekeep my midterm slides AND touch my cat. Let's wreck everything."* **Izzy joins (Mid #1).**
  - Beside a flooded culvert, **Noah** is loading scrap iron onto a flatbed next to a suspiciously cheap forklift (`$750 winning bid!`). He inspects the toll gate like a Stanley Parable door, tests all three handles, shrugs, and tosses a leaf-vacuum canister over his shoulder. *"Bridge is out. Guess I'm driving logistics."* **Noah joins (Mid #2).**
- **Repeatable Warm-Up Mob:** `brick_golem` + `doomscroll_wisp` *(Reward: 120 XP / $85)* — Masonry brutes blocking progress alongside wisps spamming 3 AM hot takes. Great spot to test Izzy's kinetic multi-hits and Noah's forklift/vacuum utility.
- **Double-Boss Encounter:** **Ethan (Major)** + **Ethan (Maione)** *(Lv. 8 Double-Boss | Reward: 360 XP / $240)*
  - **Intro Beat:** The turnpike checkpoint is manned by the Ethan Duo: **Major**, bracing a medieval polearm beside a bubbling vat of artisanal sourdough starter, and **Maione**, hovering silently with a floating `Magelight` orb and Level 60 Nord spellblade enchantments humming on his blades. Major: *"You're crossing into planned agrarian territory with a boosted queue and zero logistics. Hand over the receipts."* Maione sighs from his office chair: *"Also, your schedule's a mess. Let's just get this over with so I can sleep."* Halfway through the fight (or on Major's `Call Iron Ivan` cast), **Iron Ivan** stomps onto the flavor backdrop to soak damage and swing a rusted anvil arm.
  - **Outro Beat:** Maione dispels his Magelight and checks his phone: *"Alright, fair enough. Transit's yours. Don't forget disc golf Saturday."* Major reluctantly lowers his polearm, tosses Zach a freshly baked loaf (full party HP heal), and mutters: *"Fix your server before Steven burns the whole courthouse down."*

### Act 3 — *Todai Campus*
- **Arena Theme:** `neon_tribunal` (ID retained for save compatibility — framed as Todai Campus: Akamon Courtyard & Yasuda Auditorium bathed in Tokyo midnight neon, glowing red `@everyone` ping columns, and lecture-hall witness stands.)
- **Target Level:** Lv. 8 → Lv. 12
- **Recruitment Beat:**
  - Inside Akamon Courtyard, **Alex** is calmly eating leftovers from a vacuum-sealed pouch next to a blinking slot machine wired into an EMT med-bag. *"I got off a twelve-hour shift and somebody's yelling about debate club rules outside Akamon Courtyard at 3 AM. I'm only here so I can pull the handle once and go home."* **Alex joins (Mid-Late #1).** *(Note: Alex also casually comments on being mildly afraid of one stray neon wasp hovering near the slot machine.)*
- **Repeatable Warm-Up Mob:** `Akamon Courtyard Hall Monitors` (`tribunal_drone` + `doomscroll_wisp`, *Reward: 195 XP / $135*) — Hovering gavel-bots handing out bogus citations. Rewards `brainrot` breaks against `audit` enemies and Alex's clean triage sustain.
- **Boss Encounter:** **Steven** + **Debate Chimera** (`debate_chimera`, *Destiny × Hasbulla × Karl Jobst*) *(Lv. 11 Boss at Yasuda Auditorium | Reward: 520 XP / $340)*
  - **Intro Beat:** Spotlights slam onto Yasuda Auditorium. **Steven** adjusts a gleaming titanium monocle engraved **"1510 SAT"**, snaps open a cracked Tokyo pocket watch, and rains a hundred flickering Discord ping notifications over the arena. *"Yasuda Auditorium is in session for the Liar Champion Trial! Exhibit A: Zach's match history. Exhibit B: nobody invited me to queue."* Behind him, the **Debate Chimera** winds up a `Tiny Haymaker` and a `200 WPM Debate Pervert` wall of text.
  - **Outro Beat:** Steven's pocket watch cracks, scattering unread notifications into the dark. He collapses dramatically against the podium demanding a rollback and claiming the auditorium monitors are "not even released in America," before dropping the keycard to the Imperial Bio-Spire. The party hits the Camp outside the spire elevator.

### Act 4 — *The Bio-Spire Laboratory*
- **Arena Theme:** `bio_spire` (Sterile obsidian-and-glass research tower suspended over storm clouds, glowing centrifuge tanks, hanging aviation schematics, and chalkboards full of pre-calc red marks.)
- **Target Level:** Lv. 12 → Lv. 16
- **Recruitment Beat:**
  - Near the elevator shaft, **Kent** steps out from behind a pillar wearing dark headphones, drops exactly one reaction sticker into the air, and whispers: *"Ayako still has me muted in VC. I'm getting five minutes of screen time, hitting four clean combos, and clocking out."* **Kent joins (Late #1).** *(Full 8-member roster complete!)*
- **Repeatable Warm-Up Mob:** `bio_homunculus` + `spite_imp` *(Reward: 260 XP / $180)* — Unstable petri-dish constructs paired with screeching lab imps. Prime grind spot to cap out MP, stock `Defib Packs` and `Written Contracts`, and master Kent's speed-mimic opener.
- **Penultimate Boss Encounter:** **Ayako** + **Alchemical Homunculus** (`bio_homunculus`) *(Lv. 16 Boss | Reward: 760 XP / $500)*
  - **Intro Beat:** Glass doors hiss open. **Ayako** leans over an active centrifuge wearing a crisp lab coat under a cropped leather aviation jacket, tossing a glowing buny-shaped flask beside a bubbling homunculus. She doesn't even raise her voice: *"Stop pinging me. You parked terribly, your stats are mid, and Max told me to test whether your party passes basic hygiene."* One flat blink from Kent: *"Hey, uh—"* Ayako: *"Still blocked."* She snaps her goggles down and triggers the spire lockdown.
  - **Outro Beat:** The homunculus pops into harmless soap bubbles and broccoli steam. Ayako calmly sets down her flask, peels off her gloves, and steps aside: *"Fine. Go upstairs. He's been standing in the rain yelling about vacuum waves for twenty minutes and honestly I'm not cleaning that up."* The sky elevator shoots straight up through the cloud deck.

### Act 5 — *Chelminski Summit*
- **Arena Theme:** `chelminski_summit` (Golden-ochre rocky plateau towering above a bright blue cloud-sea, two flaming iron braziers framing the arena, sharp monolith rocks at the edges—directly evoking `inspiration1.png`–`inspiration4.png`.)
- **Target Level:** Lv. 16 → Lv. 20 (Final Showdown)
- **Warm-Up Node (Optional Final Prep):** `brick_golem` + `tribunal_drone` *(Imperial Honor Guard — Reward: 340 XP / $250)* + Summit Camp (final shop & full heal).
- **Final Boss (2v2):** **Emperor Maximilian Chelminski** + **MORAL VECTOR** (`moral_vector`) *(Lv. 20 Final Boss)*
  - **Phase 1 — *Sovereign Tribunal*:**
    - **Visual Staging:** Max stands dead-center in a stark white porcelain mask, crimson tabard emblazoned with the dark circular dragon/flame crest over wide-sleeved olive-grey robes, dark leather belt & boots, gripping his iron dragon-topped staff. Floating beside him is **MORAL VECTOR**: a rotating brass-and-cyan polyhedral AI core ringed by scrolling context-window rings.
    - **Intro Beat:** Max raises one gloved hand toward the sky (`inspiration2.png` pose): *"At last… you have come. I have been waiting for a moment like this. Now, SHOW ME WHAT YOU LEARNED!"* **MORAL VECTOR** chimes flatly: *`[CONTEXT_LIMIT: 94%] Auditing party... verdict pending.`*
    - **Phase 1 Behavior:** Max alternates `Vacuum Wave` (purple-black spiraling wind vortex, `inspiration3.png`), `Psyche Up` (blazing violet aura — *"gathered strength throughout his body!"*, `inspiration4.png`), and `Spreadsheet Mandate`, while MORAL VECTOR applies `def_down`, `Context Purge` dispels, and MP tax to punish passive stalling.
  - **Phase 2 Ascension — *Context Window Overflow* (Triggered when either Max hits ≤50% HP or MORAL VECTOR hits 0 HP the first time):**
    - **Cutscene Beat:** A jagged violet shockwave erupts from Max's dragon staff. His mask cracks along one cheek, revealing a furious glare; MORAL VECTOR splits into glowing crimson-and-gold orbital rings, reviving to 60% HP if downed and shedding its neutral tone.
      - **Max:** *"Cute. You cleared the warm-up prompt. Now let's drop the guardrails—**HRE PROTOCOL: ABSOLUTE REALITY!**"*
      - **MORAL VECTOR:** *`[HALLUCINATION OVERRIDE ENGAGED] Moral compass inverted. Sentencing everyone in the call.`*
    - **Phase 2 Behavior:** Max gains permanent `atk_up` aura refreshes and unlocks **Dragon Staff: Imperial Verdict** (massive charged AoE), telegraphing `Psyche Up` one turn before nuking so players can counter with **Guard**, **Audit dispels** (`Tom`, `Ben`, `Noah`), or **Alex/Josh triage**. MORAL VECTOR shifts to **Judgment Inversion** (AoE `entropy`/`audit` alternating spikes + `poison` burnout).
  - **Ending Cutscene Beat:** The dragon staff clatters onto the golden dirt; MORAL VECTOR fizzles out with a polite *`[Token budget exceeded. Goodbye.]`* Max drops the cracked white mask, exhales, and shrugs: *"Alright, fair run. Server's back online. Someone order Korean BBQ—I'm driving, and yes, Zach, you're still riding shotgun."* Roll credits with a group roast summary screen showing MVP swaps, total `Psyche Up`s survived, and everyone's post-campaign one-liner.

---

## 3. Character & Boss Kit Tables

> **Stat Scale Legend (Lv. 1 Base Archetype — scaled cleanly by level formula):**
> - **HP Tier:** Low (`95–110`), Mid (`115–135`), High (`140–165`), Boss (`Scaled to Encounter`)
> - **SPD Tier:** Slow (`8–10`), Mid (`11–13`), Fast (`14–16`), Hyper (`17–19`)
> - Every unit has **1 free (0 MP) utility/builder move**, **2 mid-cost core moves**, and **1 high-impact signature move**.

### A. Playable Party (8 Characters: Zach + 7 Natural Story Allies)

---

#### 1. `zach` — Zach ("Zarth")
- **Title:** Reluctant Summoner / "Boosted" Squire  
- **Element:** `reality` | **Weakness:** `entropy` | **Join:** Starter (Protagonist)  
- **Profile:** Mid HP / Balanced ATK & DEF / Mid SPD — *Flexible hybrid carry & Contract buffer who scales off partner synergy.*  
- **Outfit Concept:** Oversized dark hoodie worn like a ragged squire's cloak with a taped-on paper `"BRONZE 4"` shoulder pauldron, plain black tea thermos strapped at the belt, and a glowing binder-clip Contract Grimoire hovering by his hand.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `zach_basic_coffee` | Black Tea Sip | `reality` | `enemy` | 0 | 32 | Steeped tea strike (`slash`); restores **+6 MP** to self. |
| `zach_written_contract` | Written Contract | `support` | `ally` | 10 | 0 | Grants **`charged`** (1.8× next hit) + **`guard`** (1 turn) to target ally. |
| `zach_boosted_blitz` | $10 Boosted Blitz | `brainrot` | `enemy` | 16 | 56 | Two-hit flurry (28×2, `burst`); **+25% bonus vs. `audit`** targets. |
| `zach_summoner_gambit` | Zarth's Last Queue | `entropy` | `all_enemies` | 26 | 54 | Heavy AoE wave (`vacuum`); **45% chance `def_down`** (2 turns). |

---

#### 2. `ben` — Ben
- **Title:** Ledger Paladin / "Prius Pope"  
- **Element:** `audit` | **Weakness:** `brainrot` | **Join:** Act 1 (Early #1)  
- **Profile:** High HP / High DEF / Slow-Mid SPD — *Frontline tank, itemized debt-collector, and party shield.*  
- **Outfit Concept:** Cream-and-gold papal vestment tabard clipped with receipts and a brass calculator sash over a leather driving jacket; carries a gleaming chrome Prius-badge kite shield and a heavy leather-bound ledger tome.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `ben_ledger_slam` | Ledger Slam | `audit` | `enemy` | 0 | 34 | Heavy single-target strike (`slash`); **35% chance `def_down`** (2 turns). |
| `ben_leather_seats` | Protect the Leather | `support` | `all_allies` | 12 | 0 | Grants **`guard`** (1 turn) to both active allies; restores **+8 MP** to self. |
| `ben_cedar_invoice` | $1,419.20 Invoice | `audit` | `enemy` | 18 | 64 | Piercing receipt beam (`bolt`); **`dispel`**s enemy buffs (`atk_up`/`charged`/`guard`). |
| `ben_hobbes_verdict` | Prius Charge | `reality` | `all_enemies` | 24 | 52 | High-beam headlight ram (`prius_charge`); **35% chance `stun`** (1 turn). |

---

#### 3. `tom` — Tom (`kubbermint`)
- **Title:** Hermetic Archivist / Server Necromancer  
- **Element:** `entropy` | **Weakness:** `reality` | **Join:** Act 1 (Early #2)  
- **Profile:** Low-Mid HP / High ATK / Mid-Fast SPD — *Debuffer, DoT hacker, and buff stripper.*  
- **Outfit Concept:** Matte-black Bay Area tech-trench lined with glowing emerald NVMe heatsinks, server-rack shoulder spikes, braided Ethernet stole, and a dark glass orb humming with terminal text.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `tom_sudo_ping` | `sudo rm -rf` | `entropy` | `enemy` | 0 | 30 | Crisp hex bolt (`bolt`); **40% chance `poison`** (3 turns). |
| `tom_meta_audit` | Backup Rollback | `audit` | `enemy` | 10 | 26 | `debuff` wave; **`dispel`**s all buffs + guarantees **`def_down`** (2 turns). |
| `tom_seed_oil_hex` | Doomer Manifesto | `brainrot` | `all_enemies` | 16 | 40 | AoE mental rot (`debuff`); **55% chance `poison`** (3 turns). |
| `tom_root_access` | Level 229 Overclock | `entropy` | `enemy` | 28 | 82 | Huge single-target dark beam (`vacuum`); bonus **+30% vs. `poison`ed or `def_down` targets**. |

---

#### 4. `josh` — Josh (`Jogo`)
- **Title:** Sophist Sage / Surrealist Bard  
- **Element:** `brainrot` | **Weakness:** `reality` | **Join:** Act 1 (Early #3)  
- **Profile:** Mid HP / High MP / Mid SPD — *Surrealist AoE caster and heartfelt emergency healer.*  
- **Outfit Concept:** Flowing velvet film-director scarf draped over a rumpled grocery apron, battered paperback of modernist poetry stuffed in one pocket, glowing neon-green Monster can chalice, and theatrical brass spectacles.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `josh_guplin_riff` | Guplinland Monologue | `brainrot` | `enemy` | 0 | 28 | Absurdist sonic jab (`bolt`); **30% chance `stun`** (1 turn). |
| `josh_basic_empathy` | **Basic Human Empathy** | `support` | `ally` | 14 | 75 | Restores **75 HP** (`empathy`) + **`cleanse`**s all negative statuses (`poison`, `def_down`, `stun`). |
| `josh_green_monster` | Linear Stoicism | `support` | `self` | 12 | 0 | Grants **`charged`** + **`atk_up`** (2 turns) to self (`aura`). |
| `josh_avant_garde` | 244 Farnum Finale | `brainrot` | `all_enemies` | 26 | 56 | Avant-garde fever dream (`vacuum`); **40% chance `def_down`** (2 turns). |

---

#### 5. `izzy` — Izzy *(w/ Mr. Cannoli)*
- **Title:** Chaos Beastmaster / Kinetic Gremlin  
- **Element:** `brainrot` | **Weakness:** `reality` | **Join:** Act 2 (Mid #1)  
- **Profile:** Low-Mid HP / High ATK / Fast SPD — *Volatile multi-hit striker and Mr. Cannoli tag-team beastmaster.*  
- **Outfit Concept:** Oversized punk-cozy faux-fur hood with bright painted claws, pistachio-green scarf, patched denim jacket covered in pins and starlight glitter, accompanied by **Mr. Cannoli** perched in a regal brass battle-carrier at her shoulder.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `izzy_cannoli_swipe` | Mr. Cannoli Pounce | `reality` | `enemy` | 0 | 32 | Cat-companion double claw (16×2, `slash`); fast priority feel. |
| `izzy_3am_drift` | 3 AM Hyundai Drift | `entropy` | `all_enemies` | 14 | 42 | Tire-screeching sweep (`burst`); **30% chance `stun`** (1 turn). |
| `izzy_gelato_hype` | Pistachio Sugar Rush | `support` | `self` | 10 | 0 | Grants **`charged`** (1.8× next hit) + **`atk_up`** (2 turns) to self (`aura`). |
| `izzy_bubble_pocalypse` | Bubble-Pocalypse | `brainrot` | `enemy` | 24 | 75 | Chaotic 3-hit eruption (25×3, `burst`); **+25% bonus vs. `audit`** targets. |

---

#### 6. `noah` — Noah
- **Title:** Field Artificer / Industrial Ranger  
- **Element:** `reality` | **Weakness:** `entropy` | **Join:** Act 2 (Mid #2)  
- **Profile:** High HP / Solid ATK & DEF / Mid SPD — *Blue-collar utility ranger, stun specialist, and MP quartermaster.*  
- **Outfit Concept:** High-vis safety harness belted over rugged flannel and work boots, brass tool-belt bristling with wrenches and map tubes, oversized industrial leaf-vacuum backpack blower, and a miniature die-cast forklift badge on his cap.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `noah_wrench_toss` | Torque Wrench | `reality` | `enemy` | 0 | 36 | Solid ranged bonk (`slash`); never misses, reliable chip. |
| `noah_leaf_vac` | Giant Leaf Vacuum | `reality` | `all_enemies` | 14 | 38 | Pressurized suction blast (`vacuum`); **`dispel`**s enemy `guard`/`atk_up`. |
| `noah_branch_check` | Stanley Door Check | `support` | `all_allies` | 10 | 0 | Restores **+18 MP** to both active allies (`heal`). |
| `noah_forklift_750` | $750 Forklift Drop | `reality` | `enemy` | 24 | 78 | Hydraulic pallet smash (`forklift`); **50% chance `stun`** (1 turn). |

---

#### 7. `alex` — Alex
- **Title:** Combat Medic / Slot-Machine Gambler  
- **Element:** `support` | **Weakness:** `entropy` | **Join:** Act 3 (Mid-Late #1)  
- **Profile:** High HP / High DEF / Mid SPD — *Premier EMT triage healer, AoE cleanser, and slot-machine jackpot closer.*  
- **Outfit Concept:** Crisp dark-navy EMT tactical jacket with reflective striping, glowing first-aid crossbody kit, a lucky brass casino-chip bandolier draped over one shoulder, and a tiny pocket slot-reel gauntlet on his left wrist.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `alex_sardine_check` | Clinical Triage | `reality` | `enemy` | 0 | 30 | Calm pragmatic strike (`slash`); **heals lowest ally for 18 HP** (`drain`-style utility). |
| `alex_ems_patch` | Trauma Field Patch | `support` | `all_allies` | 18 | 62 | Restores **62 HP** to both active allies (`heal`) + **`cleanse`**s statuses. |
| `alex_house_edge` | Lucky Slot Pull | `entropy` | `enemy` | 16 | 60 | Random jackpot burst (`burst`): **1×, 2×, or 3× hits** *(tuned avg ~60 power; huge high-roll crits!)*. |
| `alex_defib_shock` | Clear! Defib Discharge | `reality` | `enemy` | 22 | 68 | Electric defibrillator jolt (`bolt`); **45% chance `stun`** (1 turn). |

---

#### 8. `kent` — Kent *(REWORKED KIT — Crisp High-Speed Assassin / Mimic)*
- **Title:** Shadow Mimic / Four-Message Assassin  
- **Element:** `entropy` | **Weakness:** `audit` | **Join:** Act 4 (Late #1)  
- **Profile:** Low-Mid HP / Very High ATK / Hyper SPD — *Glass-cannon speedster built around a crisp 4-move opener-mark-vanish-execute loop.*  
- **Outfit Concept:** Sleek obsidian ninja-streetwear jacket, white cat-GIF mask visor tucked on the collar, dual short kunai shaped like Discord reply arrows, glowing slate-blue muffler trailing fading `"Typing..."` ellipses, and yen-stamped throwing coins.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `kent_four_msg` | Four-Message Strike | `entropy` | `enemy` | 0 | 36 | Lightning 4-hit micro-combo (9×4, `slash`); fast opener that restores **+8 MP**. |
| `kent_gif_mimic` | Reaction-GIF Mimic | `brainrot` | `enemy` | 12 | 48 | Copies foe's elemental pressure (`debuff`); inflicts **`def_down`** (2 turns) + grants self **`atk_up`** (2 turns). |
| `kent_ghost_step` | Mute & Vanish | `support` | `self` | 10 | 0 | Grants **`charged`** (1.8× next hit) + **`guard`** (1 turn) (`aura`) — dodge-tank setup! |
| `kent_yen_exec` | Fuji Severance | `reality` | `enemy` | 26 | 88 | High-speed execution slash (`slash`); **+35% bonus vs. `def_down` targets** (insane paired with `charged`!). |

> **Why Kent's reworked kit pops:** Turn 1 `Reaction-GIF Mimic` (breaks DEF + buffs ATK) or `Mute & Vanish` (`charged` + `guard`) → Turn 2 `Fuji Severance` executes crippled bosses for massive damage—or spam `Four-Message Strike` for flashy 4-hit crits and free MP regen. Zero filler, pure speed-assassin fantasy!

---

### B. 5-Boss Ladder + MORAL VECTOR (6 Named Boss Units)

---

#### 9. `siegel` — Siegel *(Act 1 Boss)*
- **Title:** Ex-Honeywell Smash Rival *(Normie Democrat-coded, trans rights supporter, Undertale / FNAF / Sonic superfan)*  
- **Element:** `brainrot` | **Weakness:** `reality` | **Paired With:** `fandom_amalgam` (`Fandom Animatronic`)  
- **Outfit Concept:** Slightly ill-fitting varsity esports hoodie under a lopsided cardboard gold crown, wired GameCube controller slung like a flail, ex-Honeywell N95 mask factory badge on his belt, and a stubbornly literal glare.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `siegel_spin_dash` | Spin Dash Copium | `brainrot` | `enemy` | 0 | 26 | Fast Sonic spin jab (`slash`); **30% chance `def_down`** (2 turns). |
| `siegel_n95_shift` | N95 Factory Shift | `support` | `ally` | 10 | 40 | Honeywell line grit (`heal`): heals partner **40 HP** + grants **`guard`** (1 turn). |
| `siegel_gaster_debate` | Gaster Blaster Debate | `audit` | `all_enemies` | 14 | 32 | Pedantic skull beam (`gaster_beam`); **35% chance `def_down`** (2 turns). |
| `siegel_bite_87` | Bite of '87 Jumpscare | `entropy` | `enemy` | 18 | 50 | Animatronic lunge (`jumpscare`); **30% chance `stun`** (1 turn). |

---

#### 10. `ethan_major` — Ethan (Major) *(Act 2 Double-Boss A)*
- **Title:** Vanguard Industrialist / Polearm Commissar  
- **Element:** `reality` | **Weakness:** `entropy` | **Paired With:** `ethan_maione`  
- **Outfit Concept:** Heavy olive-drab greatcoat over riveted medieval breastplate, furred commissar collar, long steel halberd polished to a mirror sheen, and leather pouches packed with sourdough starter and salt jars.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `major_halberd` | Polearm Supremacy | `reality` | `enemy` | 0 | 38 | Disciplined sweeping thrust (`slash`). |
| `major_dialectic` | Vanguard Cross-Exam | `audit` | `enemy` | 14 | 46 | Cuts through excuses (`bolt`); **`dispel`**s target buffs + `def_down` (2 turns). |
| `major_iron_ivan` | Call Iron Ivan | `reality` | `all_enemies` | 20 | 48 | **Iron Ivan** stomps in for a cameo cleave (`burst`); **35% chance `stun`** (1 turn). |
| `major_bread_tax` | Agrarian Tithe | `support` | `all_allies` | 16 | 0 | Grants **`atk_up`** (2 turns) + **`guard`** (1 turn) to both Ethans. |

---

#### 11. `ethan_maione` — Ethan (Maione) *(Act 2 Double-Boss B)*
- **Title:** Nord Spellblade / Quiet Enforcer  
- **Element:** `entropy` | **Weakness:** `audit` | **Paired With:** `ethan_major`  
- **Outfit Concept:** Sleek fur-trimmed steel Nord cloak draped over a pressed Delaware office button-down, floating glowing azure `Magelight` orb orbiting his left shoulder, rune-etched ebony spell-sword in his right hand.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `maione_ebony_cut` | Nord Spell-Blade | `reality` | `enemy` | 0 | 34 | Clean sword slash (`slash`). |
| `maione_magelight` | Magelight Exploit | `entropy` | `all_enemies` | 12 | 34 | Blinding blue alteration orb (`aura`); **50% chance `def_down`** (2 turns). |
| `maione_transit_heal` | Delaware Transit Fix | `support` | `ally` | 14 | 55 | Practical logistics heal (`heal`): **55 HP** + cleanses partner. |
| `maione_unrelenting` | Level 60 Power-Attack | `entropy` | `enemy` | 22 | 64 | Charged runic cleave (`vacuum`); heavy burst into `def_down` targets. |

---

#### 12. `steven` — Steven *(Act 3 Boss)*
- **Title:** Pingstorm Prosecutor / Dark Inquisitor  
- **Element:** `audit` | **Weakness:** `brainrot` | **Paired With:** `debate_chimera`  
- **Outfit Concept:** Tailored obsidian prosecutor's robes streaked with glowing red `@everyone` trim, titanium monocle stamped `"1510 SAT"`, floating gavels circling his shoulders, and four stamped red Bar Exam rejection slips.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `steven_pingstorm` | `@everyone Pingstorm` | `audit` | `all_enemies` | 0 | 28 | Multi-ping harassment wave (`bolt`). |
| `steven_sat_beam` | 1510 SAT Beam | `audit` | `enemy` | 14 | 52 | Score-flex laser (`sat_beam`); **`dispel`**s buffs + guarantees **`def_down`** (2 turns). |
| `steven_liar_decree` | Liar Champion Decree | `entropy` | `self` | 12 | 0 | Grants **`charged`** + **`atk_up`** (2 turns) (`aura`). |
| `steven_bar_fail` | Quadruple Bar Fail | `entropy` | `all_enemies` | 26 | 64 | 4-hit exam-fail barrage (4×16, `bar_fail`); **40% chance `poison`** (3 turns). |

---

#### 13. `ayako` — Ayako *(Act 4 Penultimate Boss)*
- **Title:** Imperial Bio-Alchemist / Chief Scientist  
- **Element:** `audit` | **Weakness:** `brainrot` | **Paired With:** `bio_homunculus` (`MEOWL`)  
- **Outfit Concept:** Tailored olive-leather aviation jacket worn over a crisp white chemistry lab coat, brass pilot goggles pushed up on her forehead, chemical flask belt glowing pastel-emerald, and glowing CRISPR gene-shears.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `ayako_crispr_cut` | CRISPR Cut | `audit` | `enemy` | 0 | 40 | Precision gene-shears incision (`crispr`). |
| `ayako_gene_splice` | Gene Splice | `support` | `self` | 12 | 30 | Heals 30 HP + **`cleanse`** + **`guard`** (1 turn) + **+20 MP** (`heal`). |
| `ayako_mutagenic` | Mutagenic Cascade | `entropy` | `all_enemies` | 18 | 48 | Mutagen wave (`debuff`); **65% chance `poison`** (3 turns). |
| `ayako_boof` | **Boof** | `reality` | `enemy` | 28 | 92 | Strongest signature move (`boof`). Peak deadpan nuke. |

---

#### 14. `max` — Emperor Maximilian Chelminski *(Act 5 Final Boss — Partner A)*
- **Title:** HRE-Parody Sovereign Archmage  
- **Element:** `entropy` | **Weakness:** `audit` | **Paired With:** `moral_vector`  
- **Outfit Concept *(directly from `inspiration1.png`–`inspiration4.png`)*:** Smooth expressionless white porcelain mask, deep crimson tabard bearing a dark circular dragon/flame crest over wide-sleeved olive-grey mage robes, worn brown leather belt and boots, gripping a towering forged-steel **dragon-topped staff** radiating violet-indigo energy.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `max_psyche_up` | Naked Outing | `support` | `self` | 10 | 0 | Freezing chill! Grants **`charged`** (2×) + **`atk_up`** (2 turns) + **+15 MP** (`november_rain`). |
| `max_vacuum_wave` | Unchecked Power | `entropy` | `all_enemies` | 16 | 54 | Swirling violet-black vortex (`vacuum`); **30% chance `def_down`** (2 turns). |
| `max_gaslight` | Poop Sling | `brainrot` | `enemy` | 14 | 50 | **`dispel`**s buffs + **45% chance `stun`** (1 turn) (`poop_sling`). |
| `max_imperial_verdict` | GPU Cluster Overdrive *(P2)* | `audit` | `all_enemies` | 28 | 84 | GPU cluster nuke (`h100_overdrive`); **`dispel`**s party `guard`. |

---

#### 15. `moral_vector` — MORAL VECTOR *(Act 5 Final Boss — Partner B)*
- **Title:** Sovereign AI Judgment Core *(Phase 2 Ascension)*  
- **Element:** `audit` | **Weakness:** `brainrot` | **Paired With:** `max`  
- **Outfit / Visual Concept:** Floating obsidian-and-brass polyhedral server core ringed by spinning cyan holographic context-window dials; in **Phase 2**, shifts to jagged crimson-gold orbital rings crackling with red warning runes.

| id | name | element | target | mpCost | power | effect summary |
| :--- | :--- | :--- | :--- | :---: | :---: | :--- |
| `mv_audit_beam` | Alignment Scan | `audit` | `enemy` | 0 | 34 | Precision laser sweep (`bolt`); **40% chance `def_down`** (2 turns). |
| `mv_context_purge` | Context Purge | `audit` | `all_enemies` | 16 | 38 | Wipes buffs (`dispel`) across both active allies (`debuff`). |
| `mv_token_throttle` | Throttle & Patch | `support` | `ally` | 18 | 90 | Restores **90 HP** to Emperor Max (`heal`) + **`cleanse`**s his debuffs. |
| `mv_hallucinate` | Hallucination Spike *(P2)* | `brainrot` | `all_enemies` | 26 | 60 | **Phase 2 overdrive** (`vacuum`): AoE chaos damage + **50% chance `poison`** (3 turns) + **30% chance `stun`** (1 turn). |

---

### C. Boss Adds & Repeatable Warm-Up Mobs (Quick Reference for `EnemyId`)

| `EnemyId` | Role / Zone | Element | Weakness | Key Signature Moves (2–3 concise moves) |
| :--- | :--- | :--- | :--- | :--- |
| `fandom_amalgam` | Act 1 Boss Add (w/ Siegel) | `entropy` | `audit` | `Jumpscare Lunge` (`jumpscare`, 25% `stun`), `Sanic Spin-Out` (`slash`, AoE 24), `Megalovania Loop` (`gaster_beam`, `def_down`). |
| `iron_ivan` | Act 2 Cameo / Act 5 Vanguard | `reality` | `entropy` | `Hammer & Sickle Cleave` (`slash`, 42), `Five-Year Fortification` (`aura`, `guard` + `atk_up`), `Seize the Means` (`burst`, AoE 32 + 30% `stun`). |
| `debate_chimera` | Act 3 Boss Add (w/ Steven) | `brainrot` | `reality` | `Tiny Haymaker` (`burst`, 32), `200 WPM Debate Pervert` (`chat_barrage`, AoE 30 + 45% `def_down`), `Absolute Legend Split` (`coin_blitz`, self `atk_up` + `charged`). |
| `tribunal_drone` | Act 3 Mob | `audit` | `brainrot` | `Bogus Citation` (`audit`, 32 + `def_down`), `Ping Barrage` (`audit`, AoE 22), `Siren Loop` (`entropy`, 25% `stun`). |
| `bio_homunculus` (`MEOWL`) | Act 4 Mob & Boss Add | `entropy` | `audit` | `Uncanny Stare` (`debuff`, `def_down` + 25% `stun`), `Feather Pounce` (`slash`, AoE 30), `CRISPR Splice` (`heal` 38 + cleanse). |
| `bronze_slime` | Act 1 Warm-Up Mob | `brainrot` | `reality` | `Elo Excuse` (`brainrot`, 18), `Sticky Queue` (`brainrot`, `def_down` 30%), `Split Blob` (`support`, heal 18). |
| `spite_imp` | Act 1 & 4 Warm-Up Mob | `entropy` | `audit` | `Red Ping` (`entropy`, 22), `Tiny Grudge` (`entropy`, `poison` 35%), `Duck & Jeer` (`brainrot`, `atk_up` self). |
| `brick_golem` | Act 2 & 5 Warm-Up Mob | `reality` | `entropy` | `Masonry Punch` (`reality`, 36), `Hardwall` (`support`, `guard`), `Rubble Slam` (`reality`, AoE 24). |
| `doomscroll_wisp` | Act 2 & 3 Warm-Up Mob | `brainrot` | `reality` | `3 AM Hot Take` (`brainrot`, 30 + `poison`), `Feed Refresh` (`audit`, `dispel`), `Brain-Fog` (`brainrot`, AoE 24). |

---

## 4. Shop & Consumable Items (`ItemId`)

All 6 items map 1-to-1 to `ItemId` in `src/types/game.ts` and are stocked at every Camp (unlocking higher-tier stock nicely by price progression).

| `ItemId` | Name | Price | Target | Effect | Flavor Text |
| :--- | :--- | :---: | :---: | :--- | :--- |
| `black_coffee` | Plain Black Tea | `$25` | `ally` | **Heal 65 HP** | Steeped, plain, zero excuses. Zach's only real defense mechanism. |
| `monster_green` | Monster Green | `$35` | `ally` | **Restore 35 MP** | Heart-palpitation nectar favored by exhausted dairy-aisle philosophers. |
| `ointment` | Trip Ointment | `$55` | `ally` | **Cleanse + Heal 95 HP** | Emergency antibiotic ointment demanded by Ben for blisters and poison debuffs. |
| `baja_blast` | Baja Blast | `$70` | `all_allies` | **Heal 75 HP (Party)** | Neon teal elixir that magically pauses arguments for thirty seconds. |
| `written_contract` | Written Contract | `$85` | `ally` | **Grant `charged` (1.8×)** | Signed, notarized agreement guaranteeing your next hit actually lands like you promised. |
| `defib_pack` | Defib Pack | `$120` | `ally` | **Revive (50% max HP)** | *"Clear!"* — Standard EMT kit borrowed from Alex's trunk. |

### Camp Economy Pacing (Quick Tuning Targets)
- **Starting Inventory:** `2× Black Coffee`, `2× Monster Green`, `1× Trip Ointment`, `$60`.
- **Camp Rest:** Free after clearing each Act boss; `$40` for optional mid-Act full HP/MP heal.
- **Act Gold Flow:** Warm-up mobs scale `$45 → $85 → $130 → $180 → $250`; bosses pay `$140 → $240 → $340 → $500` so players can easily grab 1–2 `Written Contracts` and `Defib Packs` before the Act 5 Summit without boring grinding.
