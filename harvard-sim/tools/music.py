"""Synthesises the launch video's score: python3 tools/music.py out.wav

No samples and no outside audio: every note is built from oscillators here. The piece is timed
to the cut list in film.cjs (bars of 2.31 s; the night section starts on bar 10 at 23.1 s and the
end card lands on bar 13).
"""
import sys
import wave
import numpy as np

SR = 44100
BAR = 2.31
BEAT = BAR / 4
TOTAL = 34.2
N = int(SR * TOTAL)
L = np.zeros(N)
R = np.zeros(N)
rng = np.random.default_rng(1636)


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def env(n, a, d, s, r, hold):
    """ADSR as an array of n samples; `hold` is the note length in seconds."""
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-4), np.where(t < a + d, 1 - (1 - s) * (t - a) / max(d, 1e-4), s))
    rel = np.clip(1 - (t - hold) / max(r, 1e-4), 0, 1)
    return e * np.where(t > hold, rel, 1.0)


def put(sig, start, pan=0.0, gain=1.0):
    i = int(start * SR)
    if i >= N:
        return
    sig = sig[: N - i] * gain
    L[i:i + len(sig)] += sig * (0.5 - pan * 0.5) ** 0.5
    R[i:i + len(sig)] += sig * (0.5 + pan * 0.5) ** 0.5


def pad(m, start, dur, gain=0.1, pan=0.0):
    n = int((dur + 1.2) * SR)
    t = np.arange(n) / SR
    f = hz(m)
    s = sum(np.sin(2 * np.pi * f * k * (1 + d) * t + ph) / k ** 1.5 for k in (1, 2, 3, 4) for d, ph in ((-0.003, 0.0), (0.003, 1.3)))
    put(s * env(n, 0.5, 0.4, 0.8, 1.2, dur), start, pan, gain)


def bell(m, start, dur=0.9, gain=0.16, pan=0.0):
    n = int((dur + 0.6) * SR)
    t = np.arange(n) / SR
    f = hz(m)
    s = np.sin(2 * np.pi * f * t + 1.6 * np.exp(-t * 6) * np.sin(2 * np.pi * f * 3.01 * t)) + 0.35 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 5)
    put(s * np.exp(-t * (3.2 / dur)) * np.minimum(1, t / 0.004), start, pan, gain)


def bass(m, start, dur, gain=0.3):
    n = int((dur + 0.15) * SR)
    t = np.arange(n) / SR
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.45 * np.sin(2 * np.pi * 2 * f * t) + 0.18 * np.sin(2 * np.pi * 3 * f * t)
    put(np.tanh(s * 1.4) * env(n, 0.008, 0.12, 0.7, 0.12, dur), start, 0, gain)


def kick(start, gain=0.55):
    n = int(0.32 * SR)
    t = np.arange(n) / SR
    put(np.sin(2 * np.pi * (48 * t + 70 * (1 - np.exp(-t * 28)) / 28)) * np.exp(-t * 11), start, 0, gain)


def hat(start, gain=0.05, pan=0.3):
    n = int(0.06 * SR)
    t = np.arange(n) / SR
    s = rng.standard_normal(n)
    s = np.diff(s, prepend=0)          # crude high-pass
    put(s * np.exp(-t * 70), start, pan, gain)


def snare(start, gain=0.16):
    n = int(0.2 * SR)
    t = np.arange(n) / SR
    put((rng.standard_normal(n) * 0.8 + np.sin(2 * np.pi * 190 * t)) * np.exp(-t * 22), start, -0.1, gain)


def swell(start, dur, gain=0.12):
    n = int(dur * SR)
    t = np.arange(n) / SR
    s = np.cumsum(rng.standard_normal(n)); s -= np.linspace(s[0], s[-1], n); s /= np.abs(s).max() + 1e-9
    put(np.diff(s, prepend=0) * 40 * (t / dur) ** 2.5, start, 0, gain)


# ---- harmony: D major for the campus, D minor after dark, back to D for the end card
D, A, Bm, G = (50, [62, 66, 69]), (45, [61, 64, 69]), (47, [62, 66, 71]), (43, [62, 67, 71])
Dm, Bb, Gm, A7 = (50, [62, 65, 69]), (46, [62, 65, 70]), (43, [62, 67, 70]), (45, [61, 64, 67])
bars = [D, D, D, A, Bm, G, D, A, Bm, G, Dm, Bb, Gm, D, D]
MELODY = {  # bar -> [(beat, midi, beats)]
    2: [(0, 78, 1.5), (1.5, 76, 0.5), (2, 74, 2)], 3: [(0, 73, 1.5), (1.5, 74, 0.5), (2, 76, 2)],
    4: [(0, 78, 1), (1, 81, 1), (2, 78, 2)], 5: [(0, 79, 1.5), (1.5, 78, 0.5), (2, 74, 2)],
    6: [(0, 81, 1.5), (1.5, 83, 0.5), (2, 81, 2)], 7: [(0, 85, 1), (1, 83, 1), (2, 81, 2)],
    8: [(0, 83, 1), (1, 81, 1), (2, 78, 2)], 9: [(0, 79, 1), (1, 81, 1), (2, 83, 1), (3, 85, 1)],
    10: [(0, 74, 1.5), (1.5, 77, 0.5), (2, 76, 2)], 11: [(0, 74, 1.5), (1.5, 70, 0.5), (2, 72, 2)], 12: [(0, 70, 1), (1, 72, 1), (2, 74, 1), (3, 73, 1)],
    13: [(0, 86, 4)],
}

for b, (root, chord) in enumerate(bars):
    t0 = b * BAR
    night = 10 <= b <= 12
    final = b >= 13
    for i, m in enumerate(chord):
        pad(m, t0, BAR * (2.4 if final and b == 13 else 1.0), 0.05 if b < 2 else 0.062, pan=(i - 1) * 0.5)
    pad(root, t0, BAR * (2.4 if final and b == 13 else 1.0), 0.07)
    if b == 14:
        continue
    # arpeggio in eighths: sparse in the intro, urgent at night
    for e in range(8):
        if b < 2 and e % 2:
            continue
        note = chord[(e * (2 if night else 1)) % 3] + (12 if e % 4 in (2, 3) else 0)
        bell(note + 12, t0 + e * BEAT / 2, 0.5, 0.05 if not night else 0.04, pan=-0.45 if e % 2 else 0.45)
    if b >= 2:
        if night:
            for e in range(8):
                bass(root - 12, t0 + e * BEAT / 2, BEAT * 0.3, 0.3)
            for q in range(4):
                kick(t0 + q * BEAT, 0.6)
            snare(t0 + BEAT); snare(t0 + 3 * BEAT)
            for e in range(16):
                hat(t0 + e * BEAT / 4, 0.03 + 0.02 * (e % 4 == 2))
        elif not final:
            bass(root - 12, t0, BEAT * 1.4); bass(root - 12, t0 + 2 * BEAT, BEAT * 0.9); bass(root - 5, t0 + 3 * BEAT, BEAT * 0.8, 0.22)
            kick(t0); kick(t0 + 2 * BEAT, 0.45)
            if b >= 4:
                snare(t0 + BEAT, 0.09); snare(t0 + 3 * BEAT, 0.11)
            for e in range(8):
                hat(t0 + e * BEAT / 2, 0.035 + 0.02 * (e % 2))
        else:
            bass(root - 12, t0, BAR * 1.6, 0.34); kick(t0, 0.7)
    for beat, m, ln in MELODY.get(b, []):
        bell(m, t0 + beat * BEAT, ln * BEAT * 1.5, 0.15 if not night else 0.13, pan=0.1)
        bell(m - 12, t0 + beat * BEAT, ln * BEAT * 1.2, 0.05, pan=-0.1)
swell(9 * BAR + BEAT * 2, BEAT * 2)                 # into the night
swell(12 * BAR + BEAT * 2, BEAT * 2, 0.16)          # into the end card
for i, m in enumerate([74, 78, 81, 86, 90]):        # final flourish
    bell(m, 13 * BAR + i * 0.09, 2.6, 0.12, pan=(i - 2) * 0.3)

# ---- a little room: feedback delays, then gentle limiting and fades
for buf, taps in ((L, (0.097, 0.211, 0.331)), (R, (0.113, 0.193, 0.353))):
    wet = np.zeros(N)
    for d, g in zip(taps, (0.3, 0.22, 0.15)):
        k = int(d * SR)
        wet[k:] += buf[:-k] * g
        wet[2 * k:] += buf[:-2 * k] * g * 0.5
    buf += wet
mix = np.stack([L, R], axis=1)
mix = np.tanh(mix / (np.abs(mix).max() * 0.7)) * 0.89
fade = np.ones(N)
fade[: int(0.4 * SR)] = np.linspace(0, 1, int(0.4 * SR))
fade[-int(2.2 * SR):] = np.linspace(1, 0, int(2.2 * SR)) ** 1.5
mix *= fade[:, None]
with wave.open(sys.argv[1] if len(sys.argv) > 1 else 'score.wav', 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((mix * 32767).astype('<i2').tobytes())
print(f'wrote {TOTAL:.1f}s, peak {np.abs(mix).max():.2f}')
