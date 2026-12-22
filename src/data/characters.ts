import type {
  CharacterId,
  CombatantStats,
  ElementType,
  MoveDef,
  UnitId,
} from '../types/game';

export type PlayableId =
  | 'zach'
  | 'ben'
  | 'tom'
  | 'josh'
  | 'izzy'
  | 'noah'
  | 'alex'
  | 'kent';

export interface PlayableTemplate {
  readonly id: PlayableId;
  readonly name: string;
  readonly title: string;
  readonly element: ElementType;
  readonly weakness: ElementType;
  readonly portrait: string;
  readonly baseStats: CombatantStats;
  readonly growth: CombatantStats;
  readonly moves: readonly MoveDef[];
  readonly bio: string;
}

export const PORTRAIT_PATHS: Readonly<Record<CharacterId, string>> = {
  zach: '/portraits/zach_sprite.png',
  ben: '/portraits/ben_sprite.png',
  tom: '/portraits/tom_sprite.png',
  josh: '/portraits/josh_sprite.png',
  izzy: '/portraits/izzy_sprite.png',
  noah: '/portraits/noah_sprite.png',
  alex: '/portraits/alex_sprite.png',
  kent: '/portraits/kent_sprite.png',
  siegel: '/portraits/siegel_sprite.png',
  ethan_major: '/portraits/ethan_major_sprite.png',
  ethan_maione: '/portraits/ethan_maione_sprite.png',
  steven: '/portraits/steven_sprite.png',
  ayako: '/portraits/ayako_sprite.png',
  max: '/portraits/max_sprite.png',
};

export const PLAYABLE_IDS: readonly PlayableId[] = [
  'zach',
  'ben',
  'tom',
  'josh',
  'izzy',
  'noah',
  'alex',
  'kent',
];

export const PLAYABLE_CHARACTERS: Readonly<Record<PlayableId, PlayableTemplate>> = {
  zach: {
    id: 'zach',
    name: 'Zach',
    title: 'Reluctant Summoner',
    element: 'reality',
    weakness: 'entropy',
    portrait: PORTRAIT_PATHS.zach,
    baseStats: { maxHp: 128, maxMp: 52, atk: 24, def: 16, spd: 13 },
    growth: { maxHp: 18, maxMp: 5, atk: 4, def: 2, spd: 1 },
    bio: 'Armed with plain black tea, a taped Bronze 4 pauldron, and a glowing Contract Grimoire.',
    moves: [
      {
        id: 'zach_basic_coffee',
        name: 'Black Tea Sip',
        element: 'reality',
        target: 'enemy',
        mpCost: 0,
        description: 'Steeped tea strike; restores +6 MP to self.',
        effects: [
          { kind: 'damage', power: 32 },
          { kind: 'mp_restore', amount: 6 },
        ],
        vfx: 'tea_sip',
      },
      {
        id: 'zach_written_contract',
        name: 'Written Contract',
        element: 'support',
        target: 'ally',
        mpCost: 10,
        description: 'Grants Charged (2× dmg) & Guard.',
        effects: [
          { kind: 'status', status: 'charged', turns: 2, chance: 1 },
          { kind: 'status', status: 'guard', turns: 1, chance: 1 },
        ],
        vfx: 'contract_seal',
      },
      {
        id: 'zach_boosted_blitz',
        name: '$10 Boosted Blitz',
        element: 'brainrot',
        target: 'enemy',
        mpCost: 16,
        description: '2-hit flurry; bonus vs. Judgment.',
        effects: [{ kind: 'damage', power: 28, hits: 2, bonusVs: 'audit' }],
        vfx: 'coin_blitz',
      },
      {
        id: 'zach_summoner_gambit',
        name: "Zarth's Last Queue",
        element: 'entropy',
        target: 'all_enemies',
        mpCost: 26,
        description: 'Heavy AoE wave; 45% Def Down.',
        effects: [
          { kind: 'damage', power: 54 },
          { kind: 'status', status: 'def_down', turns: 2, chance: 0.45 },
        ],
        vfx: 'queue_pop',
      },
    ],
  },
  ben: {
    id: 'ben',
    name: 'Ben',
    title: 'Prius Paladin',
    element: 'audit',
    weakness: 'brainrot',
    portrait: PORTRAIT_PATHS.ben,
    baseStats: { maxHp: 158, maxMp: 44, atk: 22, def: 22, spd: 10 },
    growth: { maxHp: 22, maxMp: 4, atk: 3, def: 4, spd: 1 },
    bio: 'Frontline tank defending the leather seats with chrome shields and itemized invoices.',
    moves: [
      {
        id: 'ben_ledger_slam',
        name: 'Ledger Slam',
        element: 'audit',
        target: 'enemy',
        mpCost: 0,
        description: 'Heavy strike; 35% Def Down.',
        effects: [
          { kind: 'damage', power: 34 },
          { kind: 'status', status: 'def_down', turns: 2, chance: 0.35 },
        ],
        vfx: 'invoice_beam',
      },
      {
        id: 'ben_leather_seats',
        name: 'Protect the Leather',
        element: 'support',
        target: 'all_allies',
        mpCost: 12,
        description: 'Party Guard (1 turn); +8 MP self.',
        effects: [
          { kind: 'status', status: 'guard', turns: 1, chance: 1 },
          { kind: 'mp_restore', amount: 8 },
        ],
        vfx: 'leather_shield',
      },
      {
        id: 'ben_cedar_invoice',
        name: '$1,419.20 Invoice',
        element: 'audit',
        target: 'enemy',
        mpCost: 18,
        description: 'Receipt beam; dispels enemy buffs.',
        effects: [
          { kind: 'dispel' },
          { kind: 'damage', power: 64 },
        ],
        vfx: 'invoice_beam',
      },
      {
        id: 'ben_hobbes_verdict',
        name: 'Prius Charge',
        element: 'reality',
        target: 'all_enemies',
        mpCost: 24,
        description: 'AoE ram; 35% Stun chance.',
        effects: [
          { kind: 'damage', power: 52 },
          { kind: 'status', status: 'stun', turns: 1, chance: 0.35 },
        ],
        vfx: 'prius_charge',
      },
    ],
  },
  tom: {
    id: 'tom',
    name: 'Tom',
    title: 'Server Necromancer',
    element: 'entropy',
    weakness: 'reality',
    portrait: PORTRAIT_PATHS.tom,
    baseStats: { maxHp: 112, maxMp: 60, atk: 28, def: 13, spd: 14 },
    growth: { maxHp: 15, maxMp: 6, atk: 5, def: 2, spd: 1 },
    bio: 'Dry-humored Linux tinkerer who strips buffs, stacks Poison, and ends uptime.',
    moves: [
      {
        id: 'tom_sudo_ping',
        name: 'sudo rm -rf',
        element: 'entropy',
        target: 'enemy',
        mpCost: 0,
        description: 'Hex bolt; 40% Poison (3 turns).',
        effects: [
          { kind: 'damage', power: 30 },
          { kind: 'status', status: 'poison', turns: 3, chance: 0.4 },
        ],
        vfx: 'terminal_hack',
      },
      {
        id: 'tom_meta_audit',
        name: 'Backup Rollback',
        element: 'audit',
        target: 'enemy',
        mpCost: 10,
        description: 'Dispel buffs + guaranteed Def Down.',
        effects: [
          { kind: 'dispel' },
          { kind: 'damage', power: 26 },
          { kind: 'status', status: 'def_down', turns: 2, chance: 1 },
        ],
        vfx: 'rollback_clock',
      },
      {
        id: 'tom_seed_oil_hex',
        name: 'Doomer Manifesto',
        element: 'brainrot',
        target: 'all_enemies',
        mpCost: 16,
        description: 'AoE hex; 55% Poison (3 turns).',
        effects: [
          { kind: 'damage', power: 40 },
          { kind: 'status', status: 'poison', turns: 3, chance: 0.55 },
        ],
        vfx: 'doomer_cloud',
      },
      {
        id: 'tom_root_access',
        name: 'Level 229 Overclock',
        element: 'entropy',
        target: 'enemy',
        mpCost: 28,
        description: 'Huge beam; hits hardest on marked foes.',
        effects: [{ kind: 'damage', power: 82 }],
        vfx: 'terminal_hack',
      },
    ],
  },
  josh: {
    id: 'josh',
    name: 'Josh',
    title: 'Surrealist Bard',
    element: 'brainrot',
    weakness: 'reality',
    portrait: PORTRAIT_PATHS.josh,
    baseStats: { maxHp: 124, maxMp: 64, atk: 24, def: 15, spd: 12 },
    growth: { maxHp: 17, maxMp: 7, atk: 4, def: 2, spd: 1 },
    bio: 'Two Monsters deep, pitching avant-garde cinema while keeping the party alive.',
    moves: [
      {
        id: 'josh_guplin_riff',
        name: 'Guplinland Monologue',
        element: 'brainrot',
        target: 'enemy',
        mpCost: 0,
        description: 'Absurdist jab; 30% Stun.',
        effects: [
          { kind: 'damage', power: 28 },
          { kind: 'status', status: 'stun', turns: 1, chance: 0.3 },
        ],
        vfx: 'surreal_text',
      },
      {
        id: 'josh_basic_empathy',
        name: 'Basic Human Empathy',
        element: 'support',
        target: 'ally',
        mpCost: 14,
        description: 'Heal 75 HP & cleanse all debuffs.',
        effects: [{ kind: 'heal', amount: 75, cleanse: true }],
        vfx: 'empathy',
      },
      {
        id: 'josh_green_monster',
        name: 'Linear Stoicism',
        element: 'support',
        target: 'self',
        mpCost: 12,
        description: 'Grants Charged (2×) & Atk Up.',
        effects: [
          { kind: 'status', status: 'charged', turns: 2, chance: 1 },
          { kind: 'status', status: 'atk_up', turns: 2, chance: 1 },
        ],
        vfx: 'monster_can',
      },
      {
        id: 'josh_avant_garde',
        name: '244 Farnum Finale',
        element: 'brainrot',
        target: 'all_enemies',
        mpCost: 26,
        description: 'AoE fever dream; 40% Def Down.',
        effects: [
          { kind: 'damage', power: 56 },
          { kind: 'status', status: 'def_down', turns: 2, chance: 0.4 },
        ],
        vfx: 'cinema_reel',
      },
    ],
  },
  izzy: {
    id: 'izzy',
    name: 'Izzy',
    title: 'Chaos Beastmaster',
    element: 'brainrot',
    weakness: 'reality',
    portrait: PORTRAIT_PATHS.izzy,
    baseStats: { maxHp: 114, maxMp: 50, atk: 29, def: 13, spd: 16 },
    growth: { maxHp: 16, maxMp: 5, atk: 5, def: 2, spd: 2 },
    bio: 'Kinetic gremlin fighting alongside Mr. Cannoli with a nail-file wand and pure spite.',
    moves: [
      {
        id: 'izzy_cannoli_swipe',
        name: 'Mr. Cannoli Pounce',
        element: 'reality',
        target: 'enemy',
        mpCost: 0,
        description: 'Fast 2-hit cat claw combo.',
        effects: [{ kind: 'damage', power: 16, hits: 2 }],
        vfx: 'cat_claws',
      },
      {
        id: 'izzy_3am_drift',
        name: '3 AM Hyundai Drift',
        element: 'entropy',
        target: 'all_enemies',
        mpCost: 14,
        description: 'Tire-screech AoE; 30% Stun.',
        effects: [
          { kind: 'damage', power: 42 },
          { kind: 'status', status: 'stun', turns: 1, chance: 0.3 },
        ],
        vfx: 'hyundai_drift',
      },
      {
        id: 'izzy_gelato_hype',
        name: 'Pistachio Sugar Rush',
        element: 'support',
        target: 'self',
        mpCost: 10,
        description: 'Grants Charged (2×) & Atk Up.',
        effects: [
          { kind: 'status', status: 'charged', turns: 2, chance: 1 },
          { kind: 'status', status: 'atk_up', turns: 2, chance: 1 },
        ],
        vfx: 'pistachio_rush',
      },
      {
        id: 'izzy_bubble_pocalypse',
        name: 'Bubble-Pocalypse',
        element: 'brainrot',
        target: 'enemy',
        mpCost: 24,
        description: '3-hit flurry; bonus vs. Judgment.',
        effects: [{ kind: 'damage', power: 25, hits: 3, bonusVs: 'audit' }],
        vfx: 'bubbles',
      },
    ],
  },
  noah: {
    id: 'noah',
    name: 'Noah',
    title: 'Field Artificer',
    element: 'reality',
    weakness: 'entropy',
    portrait: PORTRAIT_PATHS.noah,
    baseStats: { maxHp: 144, maxMp: 48, atk: 25, def: 19, spd: 12 },
    growth: { maxHp: 20, maxMp: 5, atk: 4, def: 3, spd: 1 },
    bio: 'Exhausted logistics specialist wielding a leaf vacuum and a $750 winning-bid forklift.',
    moves: [
      {
        id: 'noah_wrench_toss',
        name: 'Torque Wrench',
        element: 'reality',
        target: 'enemy',
        mpCost: 0,
        description: 'Reliable high-impact bonk.',
        effects: [{ kind: 'damage', power: 36 }],
        vfx: 'wrench_throw',
      },
      {
        id: 'noah_leaf_vac',
        name: 'Giant Leaf Vacuum',
        element: 'reality',
        target: 'all_enemies',
        mpCost: 14,
        description: 'AoE suction; dispels enemy buffs.',
        effects: [
          { kind: 'dispel' },
          { kind: 'damage', power: 38 },
        ],
        vfx: 'leaf_vortex',
      },
      {
        id: 'noah_branch_check',
        name: 'Stanley Door Check',
        element: 'support',
        target: 'all_allies',
        mpCost: 10,
        description: 'Restores +18 MP to both allies.',
        effects: [{ kind: 'mp_restore', amount: 18 }],
        vfx: 'stanley_doors',
      },
      {
        id: 'noah_forklift_750',
        name: '$750 Forklift Drop',
        element: 'reality',
        target: 'enemy',
        mpCost: 24,
        description: 'Pallet smash; 50% Stun chance.',
        effects: [
          { kind: 'damage', power: 78 },
          { kind: 'status', status: 'stun', turns: 1, chance: 0.5 },
        ],
        vfx: 'forklift',
      },
    ],
  },
  alex: {
    id: 'alex',
    name: 'Alex',
    title: 'Combat Medic',
    element: 'support',
    weakness: 'entropy',
    portrait: PORTRAIT_PATHS.alex,
    baseStats: { maxHp: 148, maxMp: 58, atk: 23, def: 20, spd: 12 },
    growth: { maxHp: 20, maxMp: 6, atk: 3, def: 3, spd: 1 },
    bio: 'Twelve-hour-shift EMT bringing calm triage, clean wipes, and a lucky slot gauntlet.',
    moves: [
      {
        id: 'alex_sardine_check',
        name: 'Clinical Triage',
        element: 'reality',
        target: 'enemy',
        mpCost: 0,
        description: 'Pragmatic drain strike that heals self.',
        effects: [{ kind: 'drain', power: 30, healRatio: 0.6 }],
        vfx: 'med_cross',
      },
      {
        id: 'alex_ems_patch',
        name: 'Trauma Field Patch',
        element: 'support',
        target: 'all_allies',
        mpCost: 18,
        description: 'Heal 62 HP & cleanse party.',
        effects: [{ kind: 'heal', amount: 62, cleanse: true }],
        vfx: 'ems_triage',
      },
      {
        id: 'alex_house_edge',
        name: 'Lucky Slot Pull',
        element: 'entropy',
        target: 'enemy',
        mpCost: 16,
        description: 'High-roll 2-hit jackpot burst.',
        effects: [{ kind: 'damage', power: 32, hits: 2 }],
        vfx: 'coin_blitz',
      },
      {
        id: 'alex_defib_shock',
        name: 'Clear! Defib Discharge',
        element: 'reality',
        target: 'enemy',
        mpCost: 22,
        description: 'Electric jolt; 45% Stun.',
        effects: [
          { kind: 'damage', power: 68 },
          { kind: 'status', status: 'stun', turns: 1, chance: 0.45 },
        ],
        vfx: 'defib_shock',
      },
    ],
  },
  kent: {
    id: 'kent',
    name: 'Kent',
    title: 'Shadow Mimic',
    element: 'entropy',
    weakness: 'audit',
    portrait: PORTRAIT_PATHS.kent,
    baseStats: { maxHp: 118, maxMp: 50, atk: 32, def: 13, spd: 18 },
    growth: { maxHp: 15, maxMp: 5, atk: 6, def: 2, spd: 2 },
    bio: 'Hyper-fast assassin running a crisp opener, mark, vanish, and execute combo loop.',
    moves: [
      {
        id: 'kent_four_msg',
        name: 'Four-Message Strike',
        element: 'entropy',
        target: 'enemy',
        mpCost: 0,
        description: '4-hit micro-combo; +8 MP self.',
        effects: [
          { kind: 'damage', power: 9, hits: 4 },
          { kind: 'mp_restore', amount: 8 },
        ],
        vfx: 'chat_barrage',
      },
      {
        id: 'kent_gif_mimic',
        name: 'Reaction-GIF Mimic',
        element: 'brainrot',
        target: 'enemy',
        mpCost: 12,
        description: 'Inflicts Def Down & buffs own Atk.',
        effects: [
          { kind: 'damage', power: 48 },
          { kind: 'status', status: 'def_down', turns: 2, chance: 1 },
          { kind: 'status', status: 'atk_up', turns: 2, chance: 1 },
        ],
        vfx: 'gaslight_wiki',
      },
      {
        id: 'kent_ghost_step',
        name: 'Mute & Vanish',
        element: 'support',
        target: 'self',
        mpCost: 10,
        description: 'Dodge-tank setup: Charged (2×) + Guard.',
        effects: [
          { kind: 'status', status: 'charged', turns: 2, chance: 1 },
          { kind: 'status', status: 'guard', turns: 1, chance: 1 },
        ],
        vfx: 'mute_vanish',
      },
      {
        id: 'kent_yen_exec',
        name: 'Fuji Severance',
        element: 'reality',
        target: 'enemy',
        mpCost: 26,
        description: 'Lethal execution slash; crushes Def Down foes.',
        effects: [{ kind: 'damage', power: 88 }],
        vfx: 'fuji_slash',
      },
    ],
  },
};

export function isPlayableId(id: UnitId): id is PlayableId {
  return (
    id === 'zach' ||
    id === 'ben' ||
    id === 'tom' ||
    id === 'josh' ||
    id === 'izzy' ||
    id === 'noah' ||
    id === 'alex' ||
    id === 'kent'
  );
}

export function getPlayableTemplate(id: CharacterId): PlayableTemplate {
  if (isPlayableId(id)) {
    return PLAYABLE_CHARACTERS[id];
  }
  return PLAYABLE_CHARACTERS.zach;
}
