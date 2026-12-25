export const DEFAULT_RINGTONE_ID = 'tiktok_viral';

export const BUILTIN_RINGTONES = [
  {
    id: 'tiktok_viral',
    label: 'Viral Beat (Attached MP3)',
    url: '/assets/aistudio/tiktok_viral_ringtone_2031de17.mp3',
  },
  {
    id: 'classic_phone',
    label: 'Classic Bell',
    url: null,
  },
  {
    id: 'soft_melody',
    label: 'Soft Chime',
    url: null,
  },
  {
    id: 'retro_pulse',
    label: 'Retro Pulse',
    url: null,
  },
] as const;

let sharedCtx: AudioContext | null = null;
let unlockedOnce = false;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return null;
    if (!sharedCtx) sharedCtx = new AudioCtor();
    if (sharedCtx.state === 'suspended') {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

/**
 * Unlocks Web Audio & HTMLAudio autoplay on first user gesture so incoming calls
 * ring reliably inside desktop and mobile browsers.
 */
export function unlockRingtoneAudio() {
  if (unlockedOnce) return;
  unlockedOnce = true;
  const ctx = getAudioContext();
  if (ctx) {
    try {
      const buffer = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
  }
}

function playSynthBurst(patternId: string) {
  const ctx = getAudioContext();
  if (!ctx) return;
  const now = ctx.currentTime;

  const tone = (freq: number, start: number, dur: number, type: OscillatorType = 'sine', vol = 0.14) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + start);
    gain.gain.setValueAtTime(0.001, now + start);
    gain.gain.linearRampToValueAtTime(vol, now + start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + start);
    osc.stop(now + start + dur + 0.02);
  };

  if (patternId === 'classic_phone') {
    for (let i = 0; i < 6; i++) {
      tone(i % 2 === 0 ? 940 : 1220, i * 0.12, 0.1, 'triangle', 0.15);
    }
    return;
  }

  if (patternId === 'soft_melody') {
    tone(523.25, 0, 0.35, 'sine', 0.12);
    tone(659.25, 0.2, 0.35, 'sine', 0.12);
    tone(783.99, 0.4, 0.45, 'sine', 0.14);
    tone(1046.5, 0.65, 0.55, 'sine', 0.1);
    return;
  }

  // retro_pulse or fallback
  tone(880, 0, 0.16, 'square', 0.06);
  tone(880, 0.24, 0.16, 'square', 0.06);
  tone(1174.66, 0.52, 0.22, 'square', 0.07);
}

export function getRingtoneLabel(ringtoneId?: string): string {
  if (!ringtoneId) return BUILTIN_RINGTONES[0].label;
  if (ringtoneId.startsWith('custom:')) return 'Custom Uploaded Ringtone';
  return BUILTIN_RINGTONES.find((r) => r.id === ringtoneId)?.label || BUILTIN_RINGTONES[0].label;
}

export function resolveEffectiveRingtone(userRingtone?: string, defaultRingtone?: string): string {
  if (userRingtone && userRingtone.trim()) return userRingtone.trim();
  if (defaultRingtone && defaultRingtone.trim()) return defaultRingtone.trim();
  return DEFAULT_RINGTONE_ID;
}

export interface RingtoneHandle {
  stop: () => void;
}

/**
 * Plays the chosen ringtone in a loop until stopped.
 * Falls back cleanly to a Web Audio synth pattern if a file fails to load,
 * and invokes `onAutoplayBlocked` if the browser prevents audio without a tap.
 */
export function startRingtoneLoop(
  ringtoneId: string,
  token?: string,
  onAutoplayBlocked?: () => void,
): RingtoneHandle {
  let stopped = false;
  let audioEl: HTMLAudioElement | null = null;
  let synthTimer: ReturnType<typeof setInterval> | null = null;
  let objectUrl: string | null = null;

  const stop = () => {
    stopped = true;
    if (synthTimer) {
      clearInterval(synthTimer);
      synthTimer = null;
    }
    if (audioEl) {
      audioEl.pause();
      audioEl.currentTime = 0;
      audioEl = null;
    }
    if (objectUrl) {
      URL.revokeObjectURL(objectUrl);
      objectUrl = null;
    }
  };

  const startSynth = (pattern: string) => {
    if (stopped) return;
    playSynthBurst(pattern);
    synthTimer = setInterval(() => {
      if (!stopped) playSynthBurst(pattern);
    }, 1800);
  };

  const playUrl = (src: string, fallbackPattern: string) => {
    if (stopped) return;
    const audio = new Audio(src);
    audio.loop = true;
    audio.volume = 0.95;
    audioEl = audio;
    audio.play().catch((err: unknown) => {
      if (stopped) return;
      const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: string }).name) : '';
      if (name === 'NotAllowedError') {
        onAutoplayBlocked?.();
      } else {
        startSynth(fallbackPattern);
      }
    });
  };

  if (ringtoneId.startsWith('custom:') && token) {
    const mediaId = ringtoneId.slice(7);
    fetch(`/api/media/${encodeURIComponent(mediaId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error('Ringtone unavailable');
        return res.blob();
      })
      .then((blob) => {
        if (stopped) return;
        objectUrl = URL.createObjectURL(blob);
        playUrl(objectUrl, 'classic_phone');
      })
      .catch(() => {
        startSynth('classic_phone');
      });
    return { stop };
  }

  const preset = BUILTIN_RINGTONES.find((r) => r.id === ringtoneId) || BUILTIN_RINGTONES[0];
  if (preset.url) {
    playUrl(preset.url, 'classic_phone');
  } else {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {
        onAutoplayBlocked?.();
      });
    }
    startSynth(preset.id);
  }

  return { stop };
}
