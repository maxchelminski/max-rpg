import './styles.css';
import { ENCOUNTERS } from './data/enemies';
import { getStoryScene } from './data/story';
import { getWorldNode } from './data/world';
import { AudioEngine } from './engine/audio';
import { createBattleState, resolveRound } from './engine/battle';
import {
  buyItem,
  campRest,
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
import { clearChildren, el } from './ui/dom';
import { renderMapScreen } from './ui/mapScreen';
import type {
  ArenaTheme,
  BattleAction,
  BattleState,
  CharacterId,
  ItemId,
  SaveState,
  ScreenState,
  StoryScene,
  WorldNode,
} from './types/game';

class GameApp {
  private readonly uiRoot: HTMLElement;
  private readonly stage: StageRenderer;
  private readonly audio: AudioEngine;
  private save: SaveState;
  private screen: ScreenState = { kind: 'title' };
  private activeDialogue: DialogueHandle | null = null;
  private battleHud: BattleHudController | null = null;
  private campToast = '';

  constructor(canvas: HTMLCanvasElement, uiRoot: HTMLElement) {
    this.uiRoot = uiRoot;
    this.stage = new StageRenderer(canvas);
    this.audio = new AudioEngine();
    this.save = loadSave();
    this.audio.setMuted(this.save.muted);

    this.stage.setArena('chelminski_summit');
    this.stage.setCameraMode('title');
    this.render();
  }

  private persist(next: SaveState): void {
    this.save = next;
    saveGame(this.save);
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

    // Trigger hit/weak/heal/ko SFX from resolved events
    for (const ev of result.events) {
      if (ev.kind === 'damage') {
        this.audio.playSfx(ev.effective === 'weak' ? 'weak' : 'hit');
      } else if (ev.kind === 'heal') {
        this.audio.playSfx('heal');
      } else if (ev.kind === 'status_add') {
        this.audio.playSfx('buff');
      } else if (ev.kind === 'ko') {
        this.audio.playSfx('ko');
      }
    }

    this.battleHud?.spawnPopups(result.events);
    await this.stage.playEvents(result.events, nextState);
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
