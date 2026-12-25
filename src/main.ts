import './styles.css';
import { PLAYABLE_IDS } from './data/characters';
import { ENCOUNTERS } from './data/enemies';
import { getStoryScene } from './data/story';
import { WORLD_NODES, getWorldNode } from './data/world';
import { AudioEngine } from './engine/audio';
import { createBattleState, resolveRound } from './engine/battle';
import {
  buyItem,
  campRest,
  getPartyMaxStats,
  grantBattleRewards,
  loadSave,
  markNodeCleared,
  recruitCharacters,
  resetSave,
  saveGame,
  setLeadSlot,
  syncPartyHpMp,
  toggleMuted,
} from './engine/progression';
import { StageRenderer } from './render/stage';
import { BattleHudController } from './ui/battleHud';
import { renderCampScreen } from './ui/campScreen';
import { renderDialogueScreen, type DialogueHandle } from './ui/dialogueScreen';
import { clearChildren, el, statusLabel } from './ui/dom';
import { renderMapScreen } from './ui/mapScreen';
import {
  assertNever,
  type ActiveStatus,
  type ArenaTheme,
  type BattleAction,
  type BattleEvent,
  type BattleState,
  type CharacterId,
  type Combatant,
  type ItemId,
  type PartyMemberState,
  type SaveState,
  type ScreenState,
  type StoryScene,
  type UnitId,
  type WorldNode,
} from './types/game';

function qaLevelForEncounter(encounterId: string): number {
  if (encounterId.startsWith('act1_')) {
    return 2;
  }
  if (encounterId.startsWith('act2_')) {
    return 6;
  }
  if (encounterId.startsWith('act3_')) {
    return 10;
  }
  if (encounterId.startsWith('act4_')) {
    return 14;
  }
  if (encounterId.startsWith('act5_')) {
    return 18;
  }
  return 10;
}

function buildQaSave(encounterId: string, muted: boolean): SaveState {
  const level = qaLevelForEncounter(encounterId);
  const party: PartyMemberState[] = PLAYABLE_IDS.map((id) => {
    const maxStats = getPartyMaxStats(id, level);
    return {
      id,
      level,
      xp: 0,
      hp: maxStats.maxHp,
      mp: maxStats.maxMp,
      recruited: true,
    };
  });
  return {
    version: 1,
    party,
    activeOrder: [...PLAYABLE_IDS],
    gold: 500,
    inventory: {
      black_coffee: 4,
      monster_green: 4,
      ointment: 3,
      baja_blast: 3,
      written_contract: 3,
      defib_pack: 2,
    },
    clearedNodeIds: [],
    muted,
  };
}

function findUnitName(state: BattleState, id: UnitId): string {
  const unit =
    state.activeParty.find((u) => u.id === id) ??
    state.bench.find((u) => u.id === id) ??
    state.enemies.find((u) => u.id === id);
  return unit?.name ?? id;
}

function updateUnitInState(
  state: BattleState,
  id: UnitId,
  updater: (unit: Combatant) => Combatant,
): BattleState {
  const mapList = (list: readonly Combatant[]): readonly Combatant[] =>
    list.map((u) => (u.id === id ? updater(u) : u));
  return {
    ...state,
    activeParty: mapList(state.activeParty),
    bench: mapList(state.bench),
    enemies: mapList(state.enemies),
  };
}

function swapUnitsInState(
  state: BattleState,
  outId: UnitId,
  inId: CharacterId,
): BattleState {
  const outIdx = state.activeParty.findIndex((u) => u.id === outId);
  const inIdx = state.bench.findIndex((u) => u.id === inId);
  const outUnit = state.activeParty[outIdx];
  const inUnit = state.bench[inIdx];
  if (outIdx === -1 || inIdx === -1 || !outUnit || !inUnit) {
    return state;
  }
  const activeParty = state.activeParty.map((u, idx) => (idx === outIdx ? inUnit : u));
  const bench = state.bench.map((u, idx) => (idx === inIdx ? outUnit : u));
  return { ...state, activeParty, bench };
}

class GameApp {
  private readonly uiRoot: HTMLElement;
  private readonly stage: StageRenderer;
  private readonly audio: AudioEngine;
  private save: SaveState;
  private screen: ScreenState = { kind: 'title' };
  private activeDialogue: DialogueHandle | null = null;
  private battleHud: BattleHudController | null = null;
  private campToast = '';
  private playbackSpeed: 1 | 2 = 1;
  private isQaMode = false;

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.uiRoot = uiRoot;
    this.stage = new StageRenderer(canvas);
    this.audio = new AudioEngine();
    this.save = loadSave();
    this.audio.setMuted(this.save.muted);

    const params = new URLSearchParams(window.location.search);
    const qaModelId = params.get('qa_model');
    if (qaModelId !== null && qaModelId.length > 0) {
      this.isQaMode = true;
      this.stage.showModelGallery([qaModelId], true);
      const label = el('div', 'qa-model-badge', `MODEL: ${qaModelId}`);
      label.style.position = 'fixed';
      label.style.bottom = '16px';
      label.style.left = '50%';
      label.style.transform = 'translateX(-50%)';
      label.style.padding = '8px 18px';
      label.style.background = 'rgba(15, 23, 42, 0.85)';
      label.style.border = '2px solid #f5c451';
      label.style.color = '#fef08a';
      label.style.fontFamily = 'monospace';
      label.style.fontSize = '16px';
      label.style.fontWeight = '700';
      label.style.letterSpacing = '1px';
      label.style.pointerEvents = 'none';
      this.uiRoot.appendChild(label);
      return;
    }

    const qaGallery = params.get('qa_gallery');
    if (qaGallery === '1' || qaGallery === '2') {
      this.isQaMode = true;
      const ids =
        qaGallery === '1'
          ? ['iron_ivan', 'fandom_amalgam', 'debate_chimera', 'bio_homunculus', 'moral_vector', 'brick_golem']
          : ['cvs_construct', 'tribunal_drone', 'bronze_slime', 'doomscroll_wisp', 'spite_imp'];
      this.stage.showModelGallery(ids, false);
      const bar = el('div', 'qa-gallery-bar');
      bar.style.position = 'fixed';
      bar.style.bottom = '14px';
      bar.style.left = '50%';
      bar.style.transform = 'translateX(-50%)';
      bar.style.display = 'flex';
      bar.style.gap = '18px';
      bar.style.padding = '8px 18px';
      bar.style.background = 'rgba(15, 23, 42, 0.85)';
      bar.style.border = '2px solid #f5c451';
      bar.style.color = '#f8fafc';
      bar.style.fontFamily = 'monospace';
      bar.style.fontSize = '13px';
      bar.style.fontWeight = '700';
      bar.style.pointerEvents = 'none';
      for (const id of ids) {
        bar.appendChild(el('span', undefined, id));
      }
      this.uiRoot.appendChild(bar);
      return;
    }

    const qaEncounterId = params.get('qa_encounter');
    if (qaEncounterId !== null && qaEncounterId in ENCOUNTERS) {
      this.isQaMode = true;
      this.save = buildQaSave(qaEncounterId, this.save.muted);
      const matchNode = WORLD_NODES.find((n) => n.encounterId === qaEncounterId);
      this.startBattle(matchNode?.id ?? qaEncounterId, qaEncounterId);
      return;
    }

    this.stage.setArena('chelminski_summit');
    this.stage.setCameraMode('title');
    this.render();
  }

  private persist(next: SaveState): void {
    this.save = next;
    if (!this.isQaMode) {
      saveGame(this.save);
    }
  }

  private cleanupView(): void {
    if (this.activeDialogue) {
      this.activeDialogue.dispose();
      this.activeDialogue = null;
    }
    if (this.battleHud) {
      this.battleHud.dispose();
      this.battleHud = null;
    }
    clearChildren(this.uiRoot);
  }

  private goToMap(): void {
    this.screen = { kind: 'map' };
    this.stage.setArena(this.pickMapArena());
    this.stage.setCameraMode('map');
    this.audio.playMusic('map');
    this.render();
  }

  private pickMapArena(): ArenaTheme {
    if (this.save.clearedNodeIds.includes('act4_boss')) {
      return 'chelminski_summit';
    }
    if (this.save.clearedNodeIds.includes('act3_boss')) {
      return 'bio_spire';
    }
    if (this.save.clearedNodeIds.includes('act2_boss')) {
      return 'neon_tribunal';
    }
    if (this.save.clearedNodeIds.includes('act1_boss')) {
      return 'agrarian_turnpike';
    }
    return 'bronze_ruins';
  }

  private openCamp(freeHeal?: boolean): void {
    this.campToast = '';
    if (freeHeal) {
      const rested = campRest(this.save, true);
      this.persist(rested.save);
      this.campToast = rested.message;
    }
    this.screen = { kind: 'camp' };
    this.stage.setCameraMode('map');
    this.audio.playMusic('map');
    this.render();
  }

  private startDialogue(
    scene: StoryScene,
    returnNodeId?: string,
    isPostBattle?: boolean,
  ): void {
    if (scene.recruitIds && scene.recruitIds.length > 0) {
      this.persist(recruitCharacters(this.save, scene.recruitIds));
    }
    this.stage.setArena(scene.arena);
    this.stage.setCameraMode('overview');
    this.audio.playMusic('map');
    const nextScreen: ScreenState = {
      kind: 'dialogue',
      scene,
      ...(returnNodeId !== undefined ? { returnNodeId } : {}),
      ...(isPostBattle !== undefined ? { isPostBattle } : {}),
    };
    this.screen = nextScreen;
    this.render();
  }

  private startBattle(nodeId: string, encounterId: string): void {
    const encounter = ENCOUNTERS[encounterId];
    if (!encounter) {
      this.goToMap();
      return;
    }
    const state = createBattleState(encounter, this.save);
    this.stage.setArena(encounter.arena);
    this.stage.setCameraMode('overview');
    this.stage.syncBattle(state);
    this.audio.playMusic(encounter.isBoss ? 'boss' : 'battle');
    this.screen = { kind: 'battle', nodeId, state };
    this.render();
  }

  private handleSelectNode(node: WorldNode): void {
    this.audio.unlock();
    this.audio.playSfx('select');

    if (node.kind === 'camp') {
      this.openCamp(false);
      return;
    }

    if (node.sceneId) {
      const scene = getStoryScene(node.sceneId);
      const alreadyCleared = this.save.clearedNodeIds.includes(node.id);
      if (scene && !(node.kind === 'grind' && alreadyCleared)) {
        this.startDialogue(scene, node.id, false);
        return;
      }
    }

    if (node.encounterId) {
      this.startBattle(node.id, node.encounterId);
      return;
    }

    this.goToMap();
  }

  private handleDialogueComplete(
    scene: StoryScene,
    returnNodeId?: string,
    isPostBattle?: boolean,
  ): void {
    if (isPostBattle) {
      this.openCamp(true);
      return;
    }

    if (returnNodeId && !scene.nextEncounterId) {
      this.persist(markNodeCleared(this.save, returnNodeId));
      this.goToMap();
      return;
    }

    if (returnNodeId && scene.nextEncounterId) {
      this.startBattle(returnNodeId, scene.nextEncounterId);
      return;
    }

    this.goToMap();
  }

  private async handleSubmitRound(
    nodeId: string,
    state: BattleState,
    actions: readonly BattleAction[],
  ): Promise<void> {
    const result = resolveRound(state, actions);
    let nextState = result.state;

    let displayState: BattleState = state;
    this.battleHud?.updateDisplayState(displayState);

    await this.stage.playEvents(result.events, nextState, (ev: BattleEvent) => {
      switch (ev.kind) {
        case 'cast': {
          const actorName = findUnitName(displayState, ev.actorId);
          this.battleHud?.setBanner(`${actorName} used ${ev.moveName}!`);
          this.audio.playSfx('select');
          break;
        }
        case 'damage': {
          this.audio.playSfx(ev.effective === 'weak' ? 'weak' : 'hit');
          this.battleHud?.spawnEventPopup(ev);
          displayState = updateUnitInState(displayState, ev.targetId, (unit) => ({
            ...unit,
            hp: Math.max(0, unit.hp - ev.amount),
          }));
          this.battleHud?.updateDisplayState(displayState);
          if (ev.effective === 'weak') {
            this.battleHud?.setBanner("It's super effective!");
          } else if (ev.effective === 'resist') {
            this.battleHud?.setBanner('Not very effective...');
          }
          break;
        }
        case 'heal': {
          this.audio.playSfx('heal');
          this.battleHud?.spawnEventPopup(ev);
          displayState = updateUnitInState(displayState, ev.targetId, (unit) => {
            if (ev.resource === 'hp') {
              const nextHp = Math.min(unit.stats.maxHp, unit.hp + ev.amount);
              return { ...unit, hp: nextHp, alive: unit.alive || nextHp > 0 };
            }
            return { ...unit, mp: Math.min(unit.stats.maxMp, unit.mp + ev.amount) };
          });
          this.battleHud?.updateDisplayState(displayState);
          break;
        }
        case 'status_add': {
          this.audio.playSfx('buff');
          const targetName = findUnitName(displayState, ev.targetId);
          const stacks = ev.stacks ?? 1;
          displayState = updateUnitInState(displayState, ev.targetId, (unit) => {
            const existing = unit.statuses.find((s) => s.kind === ev.status);
            const rest = unit.statuses.filter((s) => s.kind !== ev.status);
            const nextStatus: ActiveStatus =
              stacks > 1
                ? { kind: ev.status, turns: Math.max(existing?.turns ?? 1, 1), stacks }
                : { kind: ev.status, turns: Math.max(existing?.turns ?? 1, 1) };
            return {
              ...unit,
              statuses: [...rest, nextStatus],
            };
          });
          const label = statusLabel(ev.status);
          const stackSuffix = stacks > 1 ? ` (×${String(stacks)})` : '';
          const msg =
            ev.status === 'atk_up'
              ? `${targetName}'s ${label} rose!${stackSuffix}`
              : ev.status === 'def_down'
                ? `${targetName}'s ${label} deepened!${stackSuffix}`
                : `${targetName} gained ${label}!`;
          this.battleHud?.setBanner(msg);
          this.battleHud?.updateDisplayState(displayState);
          break;
        }
        case 'status_remove': {
          displayState = updateUnitInState(displayState, ev.targetId, (unit) => ({
            ...unit,
            statuses: unit.statuses.filter((s) => s.kind !== ev.status),
          }));
          this.battleHud?.updateDisplayState(displayState);
          break;
        }
        case 'ko': {
          this.audio.playSfx('ko');
          const unitName = findUnitName(displayState, ev.unitId);
          displayState = updateUnitInState(displayState, ev.unitId, (unit) => ({
            ...unit,
            alive: false,
            hp: 0,
          }));
          this.battleHud?.setBanner(`${unitName} was knocked out!`);
          this.battleHud?.updateDisplayState(displayState);
          break;
        }
        case 'swap': {
          const inName = findUnitName(displayState, ev.inId);
          displayState = swapUnitsInState(displayState, ev.outId, ev.inId);
          this.battleHud?.setBanner(`Swapped in ${inName}!`);
          this.battleHud?.updateDisplayState(displayState);
          break;
        }
        case 'phase_shift': {
          this.audio.playSfx('weak');
          this.battleHud?.spawnEventPopup(ev);
          this.battleHud?.setBanner(ev.title);
          break;
        }
        case 'log': {
          this.battleHud?.setBanner(ev.text);
          break;
        }
        default:
          assertNever(ev);
      }
    });
    this.stage.syncBattle(nextState);

    if (nextState.phase.kind === 'victory') {
      const synced = syncPartyHpMp(this.save, [
        ...nextState.activeParty,
        ...nextState.bench,
      ]);
      const withInv: SaveState = {
        ...synced,
        inventory: { ...nextState.inventory },
      };
      const activeIds: CharacterId[] = [];
      for (const unit of nextState.activeParty) {
        const match = withInv.party.find((m) => m.id === unit.id);
        if (match) {
          activeIds.push(match.id);
        }
      }
      const rewarded = grantBattleRewards(
        withInv,
        activeIds,
        nextState.phase.xpGain,
        nextState.phase.goldGain,
      );
      this.persist(markNodeCleared(rewarded.save, nodeId));
      nextState = {
        ...nextState,
        phase: {
          kind: 'victory',
          xpGain: nextState.phase.xpGain,
          goldGain: nextState.phase.goldGain,
          leveledUp: rewarded.leveledUp,
        },
      };
      this.stage.setCameraMode('victory');
      this.audio.playMusic('victory');
      this.audio.playSfx('victory');
    }

    this.screen = { kind: 'battle', nodeId, state: nextState };
    this.battleHud?.updateState(nextState, false);
  }

  private handleVictoryContinue(nodeId: string): void {
    this.audio.playSfx('select');
    const node = getWorldNode(nodeId);
    if (node?.postSceneId) {
      const post = getStoryScene(node.postSceneId);
      if (post) {
        this.startDialogue(post, node.id, true);
        return;
      }
    }
    this.goToMap();
  }

  private renderTitle(): void {
    const wrap = el('div', 'screen title-screen');
    const card = el('div', 'title-card');
    card.append(
      el('div', 'title-eyebrow', 'Chronicles of the Zarth Collective'),
      el('h1', 'title-logo', 'MORAL VECTOR'),
      el(
        'div',
        'title-sub',
        'A 2v2 Turn-Based Discord JRPG · 5 Acts · Zero Mercy',
      ),
    );
    const btns = el('div', 'title-btns');
    const hasProgress = this.save.clearedNodeIds.length > 0;
    const playBtn = el(
      'button',
      'btn btn-gold title-btn',
      hasProgress ? 'Continue Campaign' : 'Begin Campaign',
    );
    playBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.playSfx('select');
      this.goToMap();
    });
    btns.appendChild(playBtn);

    if (hasProgress) {
      const newBtn = el('button', 'btn btn-ghost title-btn', 'New Game');
      newBtn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.playSfx('select');
        this.save = resetSave();
        this.goToMap();
      });
      btns.appendChild(newBtn);
    }

    card.appendChild(btns);
    wrap.appendChild(card);
    this.uiRoot.appendChild(wrap);
  }

  private render(): void {
    this.cleanupView();

    switch (this.screen.kind) {
      case 'title':
        this.renderTitle();
        return;
      case 'map': {
        const view = renderMapScreen(this.save, {
          onSelectNode: (node) => {
            this.handleSelectNode(node);
          },
          onOpenCamp: () => {
            this.audio.unlock();
            this.audio.playSfx('select');
            this.openCamp(false);
          },
          onToggleMute: () => {
            const next = toggleMuted(this.save);
            this.persist(next);
            this.audio.setMuted(next.muted);
            this.render();
          },
          onResetSave: () => {
            this.save = resetSave();
            this.audio.setMuted(this.save.muted);
            this.goToMap();
          },
        });
        this.uiRoot.appendChild(view);
        return;
      }
      case 'camp': {
        const view = renderCampScreen(this.save, this.campToast, {
          onBackToMap: () => {
            this.audio.playSfx('select');
            this.goToMap();
          },
          onBuyItem: (itemId: ItemId) => {
            const res = buyItem(this.save, itemId);
            this.campToast = res.message;
            if (res.ok) {
              this.persist(res.save);
              this.audio.playSfx('select');
            }
            this.render();
          },
          onRest: () => {
            const res = campRest(this.save, false);
            this.campToast = res.message;
            if (res.ok) {
              this.persist(res.save);
              this.audio.playSfx('heal');
            }
            this.render();
          },
          onAssignLead: (slot, charId) => {
            this.persist(setLeadSlot(this.save, slot, charId));
            this.audio.playSfx('select');
            this.campToast = 'Lead party order updated!';
            this.render();
          },
        });
        this.uiRoot.appendChild(view);
        return;
      }
      case 'dialogue': {
        const current = this.screen;
        this.activeDialogue = renderDialogueScreen(
          current.scene,
          () => {
            this.handleDialogueComplete(
              current.scene,
              current.returnNodeId,
              current.isPostBattle,
            );
          },
          () => {
            this.audio.unlock();
            this.audio.playSfx('select');
          },
        );
        this.uiRoot.appendChild(this.activeDialogue.element);
        return;
      }
      case 'battle': {
        const { nodeId, state } = this.screen;
        this.battleHud = new BattleHudController(state, {
          onSubmitRound: (actions) => {
            const current = this.screen;
            if (current.kind === 'battle') {
              void this.handleSubmitRound(current.nodeId, current.state, actions);
            }
          },
          onVictoryContinue: () => {
            this.handleVictoryContinue(nodeId);
          },
          onRetryBattle: () => {
            this.audio.playSfx('select');
            this.startBattle(nodeId, state.encounter.id);
          },
          onReturnMap: () => {
            this.audio.playSfx('select');
            this.goToMap();
          },
          onSelectSfx: () => {
            this.audio.unlock();
            this.audio.playSfx('select');
          },
          onToggleSpeed: () => {
            this.playbackSpeed = this.playbackSpeed === 1 ? 2 : 1;
            this.stage.setPlaybackSpeed(this.playbackSpeed);
            return this.playbackSpeed;
          },
          initialSpeed: this.playbackSpeed,
          getAnchor: (unitId) => this.stage.getUnitScreenAnchor(unitId),
        });
        this.uiRoot.appendChild(this.battleHud.element);
        return;
      }
    }
  }
}

const canvas = document.getElementById('stage-canvas');
const uiRoot = document.getElementById('ui-root');
if (canvas instanceof HTMLCanvasElement && uiRoot instanceof HTMLElement) {
  new GameApp(canvas, uiRoot);
} else {
  throw new Error('Missing #stage-canvas or #ui-root container.');
}
