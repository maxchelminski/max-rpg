export type CharacterId =
  | 'zach'
  | 'ben'
  | 'tom'
  | 'josh'
  | 'izzy'
  | 'noah'
  | 'alex'
  | 'kent'
  | 'siegel'
  | 'ethan_major'
  | 'ethan_maione'
  | 'steven'
  | 'ayako'
  | 'max';

export type EnemyId =
  | CharacterId
  | 'moral_vector'
  | 'cvs_construct'
  | 'fandom_amalgam'
  | 'debate_chimera'
  | 'iron_ivan'
  | 'tribunal_drone'
  | 'bio_homunculus'
  | 'brick_golem'
  | 'bronze_slime'
  | 'doomscroll_wisp'
  | 'spite_imp';

export type UnitId = CharacterId | EnemyId;

export type ElementType = 'reality' | 'brainrot' | 'audit' | 'entropy' | 'support';

export type TargetScope = 'enemy' | 'all_enemies' | 'ally' | 'all_allies' | 'self';

export type StatusKind = 'charged' | 'stun' | 'poison' | 'def_down' | 'atk_up' | 'guard';

export interface ActiveStatus {
  readonly kind: StatusKind;
  readonly turns: number;
  readonly stacks?: number;
}

export type MoveEffect =
  | { readonly kind: 'damage'; readonly power: number; readonly hits?: number; readonly bonusVs?: ElementType }
  | { readonly kind: 'heal'; readonly amount: number; readonly cleanse?: boolean }
  | { readonly kind: 'mp_restore'; readonly amount: number }
  | { readonly kind: 'status'; readonly status: StatusKind; readonly turns: number; readonly chance: number }
  | { readonly kind: 'dispel' }
  | { readonly kind: 'drain'; readonly power: number; readonly healRatio: number };

export interface MoveDef {
  readonly id: string;
  readonly name: string;
  readonly element: ElementType;
  readonly target: TargetScope;
  readonly mpCost: number;
  readonly description: string;
  readonly effects: readonly MoveEffect[];
  readonly vfx:
    | 'slash'
    | 'vacuum'
    | 'aura'
    | 'bolt'
    | 'heal'
    | 'debuff'
    | 'burst'
    | 'prius_charge'
    | 'forklift'
    | 'crispr'
    | 'boof'
    | 'bar_fail'
    | 'sat_beam'
    | 'jumpscare'
    | 'gaster_beam'
    | 'november_rain'
    | 'h100_overdrive'
    | 'empathy'
    | 'tea_sip'
    | 'contract_seal'
    | 'coin_blitz'
    | 'invoice_beam'
    | 'terminal_hack'
    | 'cat_claws'
    | 'bubbles'
    | 'defib_shock'
    | 'chat_barrage'
    | 'spin_dash'
    | 'magelight'
    | 'queue_pop'
    | 'leather_shield'
    | 'rollback_clock'
    | 'doomer_cloud'
    | 'surreal_text'
    | 'monster_can'
    | 'cinema_reel'
    | 'hyundai_drift'
    | 'pistachio_rush'
    | 'wrench_throw'
    | 'leaf_vortex'
    | 'stanley_doors'
    | 'med_cross'
    | 'ems_triage'
    | 'mute_vanish'
    | 'fuji_slash'
    | 'halberd_cleave'
    | 'soviet_anvil'
    | 'wheat_aura'
    | 'nord_cleave'
    | 'gavel_slam'
    | 'gene_helix'
    | 'bio_plume'
    | 'gaslight_wiki'
    | 'poop_sling';
}

export type ItemId =
  | 'black_coffee'
  | 'monster_green'
  | 'ointment'
  | 'baja_blast'
  | 'written_contract'
  | 'defib_pack';

export type ItemEffect =
  | { readonly kind: 'heal_hp'; readonly amount: number }
  | { readonly kind: 'heal_mp'; readonly amount: number }
  | { readonly kind: 'revive'; readonly ratio: number }
  | { readonly kind: 'grant_charge' }
  | { readonly kind: 'cleanse_and_heal'; readonly amount: number };

export interface ItemDef {
  readonly id: ItemId;
  readonly name: string;
  readonly price: number;
  readonly description: string;
  readonly target: 'ally' | 'all_allies';
  readonly effect: ItemEffect;
}

export type MeshSpec =
  | { readonly kind: 'sprite'; readonly spriteId: UnitId; readonly fallbackPortrait: string }
  | { readonly kind: 'model'; readonly modelId: EnemyId; readonly glbPath: string; readonly color: number };

export interface CombatantStats {
  readonly maxHp: number;
  readonly maxMp: number;
  readonly atk: number;
  readonly def: number;
  readonly spd: number;
}

export interface Combatant {
  readonly id: UnitId;
  readonly name: string;
  readonly title: string;
  readonly team: 'party' | 'enemy';
  readonly element: ElementType;
  readonly weakness: ElementType;
  readonly mesh: MeshSpec;
  readonly stats: CombatantStats;
  readonly hp: number;
  readonly mp: number;
  readonly level: number;
  readonly moves: readonly MoveDef[];
  readonly statuses: readonly ActiveStatus[];
  readonly alive: boolean;
  readonly isBoss: boolean;
  readonly phase: 1 | 2;
}

export interface PartyMemberState {
  readonly id: CharacterId;
  readonly level: number;
  readonly xp: number;
  readonly hp: number;
  readonly mp: number;
  readonly recruited: boolean;
}

export type BattleAction =
  | { readonly kind: 'move'; readonly actorId: UnitId; readonly moveId: string; readonly targetId: UnitId }
  | { readonly kind: 'item'; readonly actorId: UnitId; readonly itemId: ItemId; readonly targetId: UnitId }
  | { readonly kind: 'swap'; readonly actorId: UnitId; readonly benchId: CharacterId }
  | { readonly kind: 'guard'; readonly actorId: UnitId };

export type BattlePhase =
  | { readonly kind: 'command'; readonly activeActorIndex: number; readonly queued: readonly BattleAction[] }
  | { readonly kind: 'animating' }
  | { readonly kind: 'victory'; readonly xpGain: number; readonly goldGain: number; readonly leveledUp: readonly CharacterId[] }
  | { readonly kind: 'defeat' };

export type BattleEvent =
  | { readonly kind: 'log'; readonly text: string }
  | { readonly kind: 'cast'; readonly actorId: UnitId; readonly moveName: string; readonly vfx: MoveDef['vfx']; readonly element: ElementType }
  | { readonly kind: 'damage'; readonly targetId: UnitId; readonly amount: number; readonly effective: 'weak' | 'normal' | 'resist'; readonly charged: boolean }
  | { readonly kind: 'heal'; readonly targetId: UnitId; readonly amount: number; readonly resource: 'hp' | 'mp' }
  | { readonly kind: 'status_add'; readonly targetId: UnitId; readonly status: StatusKind; readonly stacks?: number }
  | { readonly kind: 'status_remove'; readonly targetId: UnitId; readonly status: StatusKind }
  | { readonly kind: 'swap'; readonly outId: UnitId; readonly inId: CharacterId }
  | { readonly kind: 'ko'; readonly unitId: UnitId }
  | { readonly kind: 'phase_shift'; readonly unitId: UnitId; readonly title: string; readonly dialogue: string };

export type ArenaTheme =
  | 'bronze_ruins'
  | 'agrarian_turnpike'
  | 'neon_tribunal'
  | 'bio_spire'
  | 'chelminski_summit';

export interface EncounterDef {
  readonly id: string;
  readonly name: string;
  readonly arena: ArenaTheme;
  readonly isBoss: boolean;
  readonly enemies: readonly EnemyId[];
  readonly enemyLevel: number;
  readonly xpReward: number;
  readonly goldReward: number;
}

export interface BattleState {
  readonly encounter: EncounterDef;
  readonly turn: number;
  readonly activeParty: readonly Combatant[];
  readonly bench: readonly Combatant[];
  readonly enemies: readonly Combatant[];
  readonly inventory: Readonly<Record<ItemId, number>>;
  readonly phase: BattlePhase;
  readonly log: readonly string[];
}

export interface DialogueLine {
  readonly speaker: string;
  readonly portrait: string;
  readonly text: string;
  readonly mood?: 'neutral' | 'angry' | 'smug' | 'shock' | 'sad';
}

export interface StoryScene {
  readonly id: string;
  readonly title: string;
  readonly arena: ArenaTheme;
  readonly lines: readonly DialogueLine[];
  readonly recruitIds?: readonly CharacterId[];
  readonly nextEncounterId?: string;
}

export interface WorldNode {
  readonly id: string;
  readonly act: 1 | 2 | 3 | 4 | 5;
  readonly name: string;
  readonly subtitle: string;
  readonly x: number;
  readonly y: number;
  readonly arena: ArenaTheme;
  readonly kind: 'story' | 'grind' | 'boss' | 'camp';
  readonly sceneId?: string;
  readonly postSceneId?: string;
  readonly encounterId?: string;
  readonly requiresNodeId?: string;
}

export interface SaveState {
  readonly version: 1;
  readonly party: readonly PartyMemberState[];
  readonly activeOrder: readonly CharacterId[];
  readonly gold: number;
  readonly inventory: Readonly<Record<ItemId, number>>;
  readonly clearedNodeIds: readonly string[];
  readonly muted: boolean;
}

export type ScreenState =
  | { readonly kind: 'title' }
  | { readonly kind: 'map' }
  | { readonly kind: 'camp' }
  | { readonly kind: 'dialogue'; readonly scene: StoryScene; readonly returnNodeId?: string; readonly isPostBattle?: boolean }
  | { readonly kind: 'battle'; readonly nodeId: string; readonly state: BattleState };

export function assertNever(x: never): never {
  throw new Error(`Unhandled discriminated union variant: ${JSON.stringify(x)}`);
}
