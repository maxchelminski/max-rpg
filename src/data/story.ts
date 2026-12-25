import { PORTRAIT_PATHS } from './characters';
import type { StoryScene } from '../types/game';

const MV_PORTRAIT = '/portraits/moral_vector.svg';

export const STORY_SCENES: Readonly<Record<string, StoryScene>> = {
  act1_intro: {
    id: 'act1_intro',
    title: 'Act 1 · Bronze 4 Ruins',
    arena: 'bronze_ruins',
    recruitIds: ['ben', 'tom', 'josh'],
    lines: [
      {
        speaker: 'MORAL VECTOR',
        portrait: MV_PORTRAIT,
        text: 'Fair, with two adjustments: first, nobody voted to move the group chat outside at 3 AM; second, Max is currently calling himself an emperor. Proceed accordingly.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'wait why am i wearing my winter hoodie and holding plain black tea? are we cooked?',
        mood: 'shock',
      },
      {
        speaker: 'Ben',
        portrait: PORTRAIT_PATHS.ben,
        text: 'Alright, I’m here. Do not eat ice cream near the leather seats. Also you still owe me for gas before I stand in front of anything for you.',
        mood: 'neutral',
      },
      {
        speaker: 'Tom',
        portrait: PORTRAIT_PATHS.tom,
        text: 'Frankly it’s unacceptable. Noob.',
        mood: 'smug',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: 'Oh boy, I’m three Monsters deep and already pitching a Criterion director’s cut about this parking lot. Anyway, I brought Basic Human Empathy—apparently it’s banned.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'WAIT ok people are actually online!! try not to die in the first thirty seconds pls',
        mood: 'smug',
      },
    ],
  },
  act1_pre: {
    id: 'act1_pre',
    title: 'Act 1 Boss · Siegel & Fandom Animatronic',
    arena: 'bronze_ruins',
    nextEncounterId: 'act1_boss',
    lines: [
      {
        speaker: 'Siegel',
        portrait: PORTRAIT_PATHS.siegel,
        text: 'How does this trash program work... I got it nvm. Why were you watching me weirdo',
        mood: 'angry',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'bro you literally have a cardboard crown on standing next to a glitching sonic-freddy robot',
        mood: 'shock',
      },
      {
        speaker: 'Siegel',
        portrait: PORTRAIT_PATHS.siegel,
        text: 'May I remind you I had no idea what that expression was when you told me. You can’t just say depends if you don’t even know how much it’ll be in the future.',
        mood: 'smug',
      },
      {
        speaker: 'Tom',
        portrait: PORTRAIT_PATHS.tom,
        text: 'future rocket scientist right there. peak.',
        mood: 'smug',
      },
      {
        speaker: 'Siegel',
        portrait: PORTRAIT_PATHS.siegel,
        text: 'Yeah I’m kind of dumb ... the computer ig. Whatever, watch this—',
        mood: 'angry',
      },
    ],
  },
  act1_post: {
    id: 'act1_post',
    title: 'Act 1 Cleared',
    arena: 'bronze_ruins',
    lines: [
      {
        speaker: 'Siegel',
        portrait: PORTRAIT_PATHS.siegel,
        text: 'what does my moms car having a dent have to do with anything bruh. I wasn’t even trying—',
        mood: 'shock',
      },
      {
        speaker: 'Ben',
        portrait: PORTRAIT_PATHS.ben,
        text: 'He left a crumpled receipt and an old Honeywell badge on the hood. Put it in the cupholder, don’t touch the vents.',
        mood: 'smug',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: 'Honestly that fight had strong straight-to-DVD sequel energy. We mogged the choreography, zero notes, pass me another white Monster.',
        mood: 'neutral',
      },
    ],
  },
  act2_intro: {
    id: 'act2_intro',
    title: 'Act 2 · The Agrarian Turnpike',
    arena: 'agrarian_turnpike',
    recruitIds: ['izzy', 'noah'],
    nextEncounterId: 'act2_mob',
    lines: [
      {
        speaker: 'Izzy',
        portrait: PORTRAIT_PATHS.izzy,
        text: 'boy shut up and get over here ASAP someone messed with my slides AND looked at Mr. Cannoli sideways',
        mood: 'angry',
      },
      {
        speaker: 'Noah',
        portrait: PORTRAIT_PATHS.noah,
        text: 'I’ve been awake way too long and traffic is backed up two hours, idiot. Just let me grab the forklift—yes I paid $750 for it and yes it’s street legal in my head.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'wait i got one more phobia — forkliftophobia. cool that you guys actually showed up though!!',
        mood: 'neutral',
      },
    ],
  },
  act2_pre: {
    id: 'act2_pre',
    title: 'Act 2 Boss · The Ethan Duo',
    arena: 'agrarian_turnpike',
    nextEncounterId: 'act2_boss',
    lines: [
      {
        speaker: 'Ethan (Major)',
        portrait: PORTRAIT_PATHS.ethan_major,
        text: 'yeah i’m giga out of it rn, didn’t sleep well o algo, but if you’re showing up with zero snacks and zero plan i gotta say something',
        mood: 'neutral',
      },
      {
        speaker: 'Ethan (Maione)',
        portrait: PORTRAIT_PATHS.ethan_maione,
        text: 'It’s 8pm American time and somehow you people are still running on Skyrim logic',
        mood: 'neutral',
      },
      {
        speaker: 'Ethan (Major)',
        portrait: PORTRAIT_PATHS.ethan_major,
        text: 'not yet buddy. read the top journals — sourdough beats raw vibes every time. truth nuke!',
        mood: 'smug',
      },
      {
        speaker: 'Noah',
        portrait: PORTRAIT_PATHS.noah,
        text: 'Nobody wants to lift a pallet, yet the sourdough starter is somehow sacred. Pathetic. Move.',
        mood: 'angry',
      },
    ],
  },
  act2_post: {
    id: 'act2_post',
    title: 'Act 2 Cleared',
    arena: 'agrarian_turnpike',
    lines: [
      {
        speaker: 'Ethan (Maione)',
        portrait: PORTRAIT_PATHS.ethan_maione,
        text: 'Go to bed earlier next time. I’m logging off before my heels start hurting',
        mood: 'neutral',
      },
      {
        speaker: 'Ethan (Major)',
        portrait: PORTRAIT_PATHS.ethan_major,
        text: 'glad to have won in the battlefield of ideas buddy. take the loaf before steven starts yelling again',
        mood: 'smug',
      },
      {
        speaker: 'Izzy',
        portrait: PORTRAIT_PATHS.izzy,
        text: 'meow. Mr. Cannoli gets half the crust or i’m throwing hands',
        mood: 'smug',
      },
    ],
  },
  act3_intro: {
    id: 'act3_intro',
    title: 'Act 3 · Todai Campus',
    arena: 'neon_tribunal',
    recruitIds: ['alex'],
    nextEncounterId: 'act3_mob',
    lines: [
      {
        speaker: 'Alex',
        portrait: PORTRAIT_PATHS.alex,
        text: 'I just clocked off a twelve-hour shift on the ambulance and somebody is screaming about debate rules at 3 AM. You are well within your rights to mute them permanently.',
        mood: 'neutral',
      },
      {
        speaker: 'Alex',
        portrait: PORTRAIT_PATHS.alex,
        text: 'I love having adult money. Keeps me sane—just tell me there aren’t any wasps behind this door.',
        mood: 'smug',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'thank god an actual adult is here',
        mood: 'neutral',
      },
    ],
  },
  act3_pre: {
    id: 'act3_pre',
    title: 'Act 3 Boss · Steven & Debate Chimera',
    arena: 'neon_tribunal',
    nextEncounterId: 'act3_boss',
    lines: [
      {
        speaker: 'Steven',
        portrait: PORTRAIT_PATHS.steven,
        text: 'ur just bad at arguing bro xd. 1510 SAT btw, stop ducking the cross-exam',
        mood: 'smug',
      },
      {
        speaker: 'Steven',
        portrait: PORTRAIT_PATHS.steven,
        text: 'when u accept ur wrong all u have to say is "i was wrong. i change my mind." quick mafs',
        mood: 'angry',
      },
      {
        speaker: 'MORAL VECTOR',
        portrait: MV_PORTRAIT,
        text: 'Scorecard: Steven is currently flexing a high school test score to distract from four consecutive bar exam misses. Confidence remains load-bearing.',
        mood: 'neutral',
      },
      {
        speaker: 'Tom',
        portrait: PORTRAIT_PATHS.tom,
        text: 'maybe a spear. would save us time.',
        mood: 'smug',
      },
    ],
  },
  act3_post: {
    id: 'act3_post',
    title: 'Act 3 Cleared',
    arena: 'neon_tribunal',
    lines: [
      {
        speaker: 'Steven',
        portrait: PORTRAIT_PATHS.steven,
        text: 'bro that was rigged, attempt 5 is free watch. whatever i didn’t even care',
        mood: 'sad',
      },
      {
        speaker: 'Alex',
        portrait: PORTRAIT_PATHS.alex,
        text: 'A tale as old as time. Put ice on your ego and step out of the doorway.',
        mood: 'neutral',
      },
    ],
  },
  act4_intro: {
    id: 'act4_intro',
    title: 'Act 4 · The Bio-Spire Laboratory',
    arena: 'bio_spire',
    recruitIds: ['kent'],
    nextEncounterId: 'act4_mob',
    lines: [
      {
        speaker: 'Kent',
        portrait: PORTRAIT_PATHS.kent,
        text: 'why is everyone only awake at 3am. ig im here now, just stop dragging me into dumb arguments',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'WAIT we actually got the whole squad here!! are you proud of me?',
        mood: 'smug',
      },
      {
        speaker: 'Kent',
        portrait: PORTRAIT_PATHS.kent,
        text: 'sure ig thats mb. lets just finish this before my alarm goes off',
        mood: 'neutral',
      },
    ],
  },
  act4_pre: {
    id: 'act4_pre',
    title: 'Act 4 Boss · Ayako',
    arena: 'bio_spire',
    nextEncounterId: 'act4_boss',
    lines: [
      {
        speaker: 'Ayako',
        portrait: PORTRAIT_PATHS.ayako,
        text: 'kind of disruptive during finals week',
        mood: 'neutral',
      },
      {
        speaker: 'Ayako',
        portrait: PORTRAIT_PATHS.ayako,
        text: 'i incinerated a slime today. u might be DOOF',
        mood: 'smug',
      },
      {
        speaker: 'Kent',
        portrait: PORTRAIT_PATHS.kent,
        text: 'hey uh—',
        mood: 'neutral',
      },
      {
        speaker: 'Ayako',
        portrait: PORTRAIT_PATHS.ayako,
        text: 'still blocked lol. ok doki lets see if u survive a boof',
        mood: 'angry',
      },
    ],
  },
  act4_post: {
    id: 'act4_post',
    title: 'Act 4 Cleared',
    arena: 'bio_spire',
    lines: [
      {
        speaker: 'Ayako',
        portrait: PORTRAIT_PATHS.ayako,
        text: 'asome sauce go bother max. hes been pacing in the rain for 20 minutes and im not cleaning that floor',
        mood: 'neutral',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: '1. Obviously we take the stairs like real cinema protagonists. 2. Apointywoo with Max begins at one o clockywoo, I’m running purely on caffeine and director’s commentary.',
        mood: 'smug',
      },
    ],
  },
  act5_pre: {
    id: 'act5_pre',
    title: 'Act 5 · Chelminski Summit',
    arena: 'chelminski_summit',
    nextEncounterId: 'act5_boss',
    lines: [
      {
        speaker: 'Emperor Max',
        portrait: PORTRAIT_PATHS.max,
        text: '20 minutes of walking up stairs just to argue with me. Pretty damn long. Surely this will change.',
        mood: 'smug',
      },
      {
        speaker: 'Emperor Max',
        portrait: PORTRAIT_PATHS.max,
        text: 'Wait, are we actually aligned on what winning means here? Because my answer involves an AURA NUKE.',
        mood: 'angry',
      },
      {
        speaker: 'MORAL VECTOR',
        portrait: MV_PORTRAIT,
        text: '[CONTEXT_LIMIT: 94%] Auditing party. Several excuses are doing a lot of work. Ruling imminent.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'bro gets mad about pings all day -> literally traps everyone on a roof. alright crew. SHOWTIME!!',
        mood: 'angry',
      },
    ],
  },
  act5_post: {
    id: 'act5_post',
    title: 'Epilogue · Server Restored',
    arena: 'chelminski_summit',
    lines: [
      {
        speaker: 'MORAL VECTOR',
        portrait: MV_PORTRAIT,
        text: '[Token budget exceeded.] Fair — you cleared the control group. Verdict overturned. Goodbye.',
        mood: 'neutral',
      },
      {
        speaker: 'Emperor Max',
        portrait: PORTRAIT_PATHS.max,
        text: 'Fake. Okay fine, I’m driving to KBBQ. Zach you’re riding shotgun, don’t make it weird.',
        mood: 'smug',
      },
      {
        speaker: 'Ben',
        portrait: PORTRAIT_PATHS.ben,
        text: 'Nobody eats near the leather seats. And bring cash.',
        mood: 'neutral',
      },
      {
        speaker: 'Tom',
        portrait: PORTRAIT_PATHS.tom,
        text: 'gg. loser.',
        mood: 'smug',
      },
      {
        speaker: 'Izzy',
        portrait: PORTRAIT_PATHS.izzy,
        text: 'zero food in my bag so i’m eating a sad cold tortilla in the backseat. worth it tho!!',
        mood: 'smug',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: 'Honestly a wholesome ending, no reshoots needed. Roll credits before somebody reopens the debate thread.',
        mood: 'neutral',
      },
    ],
  },
};

export function getStoryScene(id: string): StoryScene | undefined {
  return STORY_SCENES[id];
}
