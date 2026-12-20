import * as hz from 'horizon/core';

/** Colored banners. Horizon's default popup is black text on a white card. */
export type CalloutKind = 'wave' | 'boss' | 'crown' | 'ammo' | 'speed' | 'back' | 'warn' | 'heal' | 'info' | 'joke' | 'jokeHit';

function look(kind: CalloutKind): Partial<hz.PopupOptions> {
  switch (kind) {
    case 'wave':
      return { fontSize: 6, fontColor: hz.Color.fromHex('#ffe08a'), backgroundColor: hz.Color.fromHex('#24180a'), playSound: true, showTimer: false };
    case 'boss':
      return { fontSize: 8, fontColor: hz.Color.fromHex('#ff5c4a'), backgroundColor: hz.Color.fromHex('#2a0909'), playSound: true, showTimer: false };
    case 'crown':
      return { fontSize: 8, fontColor: hz.Color.fromHex('#ffe9a0'), backgroundColor: hz.Color.fromHex('#2a1604'), playSound: true, showTimer: false };
    case 'joke':
      // Long joke target banner: small font so the whole line fits on screen.
      return { fontSize: 3, fontColor: hz.Color.fromHex('#ffe9a0'), backgroundColor: hz.Color.fromHex('#2a1604'), playSound: true, showTimer: false };
    case 'jokeHit':
      // Short "HIT NAME 2/5" callout: smaller than the old crown size 8.
      return { fontSize: 4, fontColor: hz.Color.fromHex('#ffe9a0'), backgroundColor: hz.Color.fromHex('#2a1604'), playSound: false, showTimer: false };
    case 'ammo':
      return { fontSize: 5, fontColor: hz.Color.fromHex('#7dffa6'), backgroundColor: hz.Color.fromHex('#0b2414'), playSound: false, showTimer: false };
    case 'speed':
      return { fontSize: 6, fontColor: hz.Color.fromHex('#67e8ff'), backgroundColor: hz.Color.fromHex('#071820'), playSound: true, showTimer: false };
    case 'back':
      return { fontSize: 6, fontColor: hz.Color.fromHex('#b6ff6a'), backgroundColor: hz.Color.fromHex('#10200c'), playSound: true, showTimer: false };
    case 'warn':
      return { fontSize: 5, fontColor: hz.Color.fromHex('#ffb020'), backgroundColor: hz.Color.fromHex('#241608'), playSound: false, showTimer: false };
    case 'heal':
      return { fontSize: 5, fontColor: hz.Color.fromHex('#5dffb0'), backgroundColor: hz.Color.fromHex('#082018'), playSound: false, showTimer: false };
    default:
      return { fontSize: 4, fontColor: hz.Color.fromHex('#d4e8ff'), backgroundColor: hz.Color.fromHex('#101820'), playSound: false, showTimer: false };
  }
}

export function showCallout(world: hz.World, player: hz.Player, text: string, seconds: number, kind: CalloutKind): void {
  try {
    world.ui.showPopupForPlayer(player, text, seconds, look(kind));
  } catch {}
}

export function showCalloutEveryone(world: hz.World, text: string, seconds: number, kind: CalloutKind): void {
  try {
    world.ui.showPopupForEveryone(text, seconds, look(kind));
  } catch {}
}
