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
