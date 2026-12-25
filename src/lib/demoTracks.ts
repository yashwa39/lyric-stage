import type { LyricStatus, PlaybackSnapshot } from './types';

export interface DemoTrack {
  playback: Omit<PlaybackSnapshot, 'isPlaying' | 'progressMs' | 'serverTimestampMs'>;
  lyricStatus: LyricStatus;
  syncedLyrics?: string;
  plainLyrics?: string;
}

// Original placeholder sentences with timestamps — no real song lyrics.
export const DEMO_TRACKS: DemoTrack[] = [
  {
    playback: {
      empty: false,
      trackId: 'demo-velvet-metronome',
      title: 'Paper Metronome (Demo)',
      artists: 'Lyric Stage Studio',
      album: 'Kinetic Specimen No. 1',
      durationMs: 74_000,
      coverUrl: null,
      trackUrl: null,
      type: 'track',
    },
    lyricStatus: 'synced',
    syncedLyrics: `[00:00.80] Quiet
[00:03.60] We arrange the room in flat maroon and dust
[00:08.40] Every letter steps forward on the count
[00:13.20] Hold
[00:16.40] Shadows stay behind the curtain tonight
[00:21.60]
[00:28.40] Slow ink gathers across the wide window
[00:33.50] Notice how the margin breathes between words
[00:38.80] Stillness
[00:42.20] Turn the paper edge until the morning arrives
[00:47.60] We measure silence by three steady dots
[00:52.80] Soft phrases linger longer than neon signs
[00:58.20] Return
[01:02.00] When the desk goes quiet the stage wakes up
[01:07.80] Move the pointer once and everything folds away`,
  },
  {
    playback: {
      empty: false,
      trackId: 'demo-instrumental-study',
      title: 'Nocturne in Two Tones (Demo)',
      artists: 'Lyric Stage Studio',
      album: 'Ambient Studies',
      durationMs: 42_000,
      coverUrl: null,
      trackUrl: null,
      type: 'track',
    },
    lyricStatus: 'instrumental',
  },
  {
    playback: {
      empty: false,
      trackId: 'demo-unsynced-sheet',
      title: 'Notebook Draft (Demo)',
      artists: 'Lyric Stage Studio',
      album: 'Unsynced Specimen',
      durationMs: 60_000,
      coverUrl: null,
      trackUrl: null,
      type: 'track',
    },
    lyricStatus: 'unsynced',
    plainLyrics: `This demo sheet shows unsynced lyrics mode.
When timestamps are unavailable, you can read at your own pace.

Two flat colors hold the entire frame without distraction.
Scroll smoothly with the wheel, trackpad, or arrow keys.

Press T to switch between Maroon/Pink, Ink/Cream, and Navy/Sky.
Press S to open the idle screen saver settings and Mac wrapper kit.
Press H anytime to view all keyboard shortcuts.`,
  },
  {
    playback: {
      empty: false,
      trackId: 'demo-multilingual',
      title: 'World Scripts Specimen (Demo)',
      artists: 'Lyric Stage Studio',
      album: 'Multilingual Demo',
      durationMs: 42_000,
      coverUrl: null,
      trackUrl: null,
      type: 'track',
    },
    lyricStatus: 'synced',
    syncedLyrics: `[00:00.80] La música llena el silencio esta noche
[00:06.00] 静かな夜に言葉がゆっくり浮かぶ
[00:12.00] في هذه اللحظة الهادئة تضيء الكلمات
[00:18.00] खामोश रात में हर शब्द धीरे से चमकता है
[00:24.00] 조용한 밤에 노래가 화면을 채운다
[00:30.00] 每一个字都随节奏轻轻落下
[00:36.00] Une phrase douce flotte sans bruit`,
  },
  {
    playback: {
      empty: false,
      trackId: 'demo-missing-lyrics',
      title: 'Untitled Tape Loop (Demo)',
      artists: 'Lyric Stage Studio',
      album: 'Not Found Specimen',
      durationMs: 45_000,
      coverUrl: null,
      trackUrl: null,
      type: 'track',
    },
    lyricStatus: 'not_found',
  },
];

// Dedicated Doom Mode specimen used when Spotify isn't actively playing ALL CAPS.
// Uses only original placeholder sentences — never copyrighted song lyrics.
export const DOOM_DEMO_TRACK: DemoTrack = {
  playback: {
    empty: false,
    trackId: 'demo-doom-specimen',
    title: 'ALL CAPS',
    artists: 'MF DOOM',
    album: 'Madvillainy — Doom Stage',
    durationMs: 48_000,
    coverUrl: '/assets/aistudio/WhatsApp_Image_2026-12-25_at_18.17.22_36b04d80.jpeg',
    trackUrl: 'https://open.spotify.com/search/ALL%20CAPS%20MF%20DOOM',
    type: 'track',
  },
  lyricStatus: 'synced',
  syncedLyrics: `[00:00.20] FOR I AM DOOM
[00:03.60] Emerald fire rises across the iron mask
[00:07.80] Green lightning gathers at the edge of both gauntlets
[00:12.00] ALL CAPS
[00:15.20] Remember the name when the smoke clears the room
[00:19.60] Sparks of sorcery fracture the quiet dark
[00:24.00] Connect Spotify to play the real track live
[00:28.40] DOOM
[00:31.60] Hold up the sketch again to summon the surge
[00:36.00] Acid green embers orbit every syllable
[00:40.40] Iron will meets the cadence of the beat
[00:44.40] FOR I AM DOOM`,
};

