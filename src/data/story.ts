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
        text: 'Fair, with two adjustments: first, the server collapsed into a turn-based realm at 3 AM; second, Emperor Maximilian Chelminski has placed your party under audit.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'wait why did i spawn in bronze 4 ruins with a glowing binder clip and a thermos of plain black tea? are we cooked?',
        mood: 'shock',
      },
      {
        speaker: 'Ben',
        portrait: PORTRAIT_PATHS.ben,
        text: 'Alright, I’m here. Do not eat ice cream near the leather seats, and sign this itemized invoice before I tank anything for you.',
        mood: 'neutral',
      },
      {
        speaker: 'Tom',
        portrait: PORTRAIT_PATHS.tom,
        text: 'Frankly it’s unacceptable. Noob. I overclocked the rack to mute the pings so ending Max’s uptime seems funnier than logging off.',
        mood: 'smug',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: 'My mind is open to storming this dungeon, though dragging an unconsenting slime into combat feels selfish. Alright, fine. I brought Basic Human Empathy.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'WAIT we actually have a real squad!! okay warm up at the quarry or push straight to the arcade gate?',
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
        text: 'How does this trash program work? This is unreal... I got it nvm. Also why were you watching me weirdo',
        mood: 'angry',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'bro you are literally standing in front of an Undertale-FNAF-Sonic robot with a cardboard crown talking about the high school smash bracket',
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
        text: 'future archmage or rocket scientist right there. we are witnessing the peak.',
        mood: 'smug',
      },
      {
        speaker: 'Siegel',
        portrait: PORTRAIT_PATHS.siegel,
        text: 'Yeah I’m kind of dumb ... the computer ig. Whatever, Fandom Animatronic — hit them with the Bite of ’87!',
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
        text: 'what does my moms car having a dent have to do with anything bruh. I didn’t even warm up my hands—',
        mood: 'shock',
      },
      {
        speaker: 'Ben',
        portrait: PORTRAIT_PATHS.ben,
        text: 'He dropped a turnpike toll pass right next to his old Honeywell N95 badge. Grab it before he asks for a refund.',
        mood: 'smug',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: 'All I know is that our victory mogs. The animatronic arcade gate was purely performative.',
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
        text: 'boy shut yo ass up and get in the dungeon party ASAP. the server messed with my slides AND looked at Mr. Cannoli sideways',
        mood: 'angry',
      },
      {
        speaker: 'Noah',
        portrait: PORTRAIT_PATHS.noah,
        text: 'There’s an ambush on the north bridge and a slowdown at the toll gate, idiot. It’s a 1 hour and 53 minute detour. Good thing I won a forklift for $750.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'wait i got one more phobia — turnpikeophobia. thanks for joining though!!',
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
        text: 'yeah i’m giga out of it rn, didn’t sleep well o algo, but if you’re crossing agrarian territory with zero logistics i have to pull up',
        mood: 'neutral',
      },
      {
        speaker: 'Ethan (Maione)',
        portrait: PORTRAIT_PATHS.ethan_maione,
        text: 'Half this party is on some weird nocturnal schedule or something. Raid at exactly 8pm American time today',
        mood: 'neutral',
      },
      {
        speaker: 'Ethan (Major)',
        portrait: PORTRAIT_PATHS.ethan_major,
        text: 'not yet buddy. we read the top alchemy journals — truth nuke!',
        mood: 'smug',
      },
      {
        speaker: 'Noah',
        portrait: PORTRAIT_PATHS.noah,
        text: 'Nobody wants to maintain a bridge, yet a sourdough starter is somehow sacred. Pathetic. Let’s clear this gate.',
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
        text: 'Go to bed earlier and maybe we actually beat the real boss. Transit is yours',
        mood: 'neutral',
      },
      {
        speaker: 'Ethan (Major)',
        portrait: PORTRAIT_PATHS.ethan_major,
        text: 'glad to have met you in the battlefield of ideas. take this loaf before steven burns Yasuda Auditorium down',
        mood: 'smug',
      },
      {
        speaker: 'Izzy',
        portrait: PORTRAIT_PATHS.izzy,
        text: 'meow. Mr. Cannoli approves of the bread',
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
        text: 'I got off a twelve-hour shift on the ambulance and somebody is yelling about debate club rules outside Akamon Courtyard at 3 AM. You are well within your rights to throw them through a wall.',
        mood: 'neutral',
      },
      {
        speaker: 'Alex',
        portrait: PORTRAIT_PATHS.alex,
        text: 'I love having adult gold. Makes buying real medkits a lot easier — just keep any wasps away from my slot gauntlet.',
        mood: 'smug',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'literally the only adult in the room thank god',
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
        text: 'ur just bad at arguing bro xd. 1510 SAT btw, Yasuda Auditorium is in session for the liar champion trial',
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
        text: 'Scorecard: Steven brought a Debate Chimera and is flexing a high school standardized score while sitting on a 4× bar exam failure streak.',
        mood: 'neutral',
      },
      {
        speaker: 'Tom',
        portrait: PORTRAIT_PATHS.tom,
        text: 'me = better party member than you. maybe a spear.',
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
        text: 'bro that was rigged, ill pass the bar on attempt 5 watch. whatever take the spire keycard',
        mood: 'sad',
      },
      {
        speaker: 'Alex',
        portrait: PORTRAIT_PATHS.alex,
        text: 'A tale as old as time. Clearing out corruption is forever. Let’s hit the elevator.',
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
        text: 'why does everyone only raid at night. whatever, ayako still has me muted so im getting 5 minutes of screen time, hitting four clean combos, and clocking out',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'WAIT full 8-member roster!! are you proud of me?',
        mood: 'smug',
      },
      {
        speaker: 'Kent',
        portrait: PORTRAIT_PATHS.kent,
        text: 'sure ig thats mb, let’s just stop gettn hit by arbitary debuffs and go up',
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
        text: 'kind of disruptive to summon an elder god during finals week...',
        mood: 'neutral',
      },
      {
        speaker: 'Ayako',
        portrait: PORTRAIT_PATHS.ayako,
        text: 'i incinerated a slime today. i already had the burner set up. u might be DOOF!',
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
        text: 'still blocked. ok doki MEOWL get ready, lets see if u survive a boof',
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
        text: 'asome sauce fine go upstairs. max has been standing in the rain yelling about vacuum waves for 20 minutes and im not cleaning that up',
        mood: 'neutral',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: '1. Yes, riding the sky elevator is optimal. 2. Apointywoo with the Emperor begins at one o clockywoo.',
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
        text: 'At last… you have come. 20 minutes of boss runback for one crown. Pretty damn long. Surely this will change.',
        mood: 'smug',
      },
      {
        speaker: 'Emperor Max',
        portrait: PORTRAIT_PATHS.max,
        text: 'Wait, before we start — are we actually aligned on what "win condition" means here? Because I’m charging an AURA NUKE.',
        mood: 'angry',
      },
      {
        speaker: 'MORAL VECTOR',
        portrait: MV_PORTRAIT,
        text: '[CONTEXT_LIMIT: 94%] Auditing party... load-bearing excuses detected. Sentencing pending.',
        mood: 'neutral',
      },
      {
        speaker: 'Zach',
        portrait: PORTRAIT_PATHS.zach,
        text: 'gets mad at dark magic in act 1 -> uses dark magic on a floating cloud summit. alright crew. SHOWTIME!!',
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
        text: 'Fake. Actually fine, fair run. Server’s back online. Someone order Korean BBQ — I’m driving, and yes Zach, you’re still riding shotgun.',
        mood: 'smug',
      },
      {
        speaker: 'Ben',
        portrait: PORTRAIT_PATHS.ben,
        text: 'Just nobody eat on the leather seats.',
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
        text: 'no potions left so i’m eating a sad cold victory tortilla. we DID that tho!!',
        mood: 'smug',
      },
      {
        speaker: 'Josh',
        portrait: PORTRAIT_PATHS.josh,
        text: 'Wholesome ending. Roll credits before someone re-opens the audit thread.',
        mood: 'neutral',
      },
    ],
  },
};

export function getStoryScene(id: string): StoryScene | undefined {
  return STORY_SCENES[id];
}
