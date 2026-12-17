"""The presentation video's music and sound effects, synthesized from scratch.

`python audio/compose-music.py` writes public/audio/music.wav and the effects
(whoosh, tick, pop, hit). Everything is generated here: no sample, no loop, no
licence to worry about. The music is 120 BPM, so one beat is 15 video frames
at 30 fps; `src/beat.ts` must agree with the numbers below.
"""

from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, fftconvolve, sosfilt

RATE = 48_000
BPM = 120
BEAT = 60 / BPM
BAR = 4 * BEAT
INTRO_BARS = 2
GROOVE_BARS = 34
# Groove bars where a new part starts: a crash, a snare roll in the bar before.
SECTIONS = (11, 19)
# From this groove bar on, a lead line over the chords.
LEAD_FROM = 19
TAIL_SECONDS = 6.0
LENGTH = (INTRO_BARS + GROOVE_BARS) * BAR + TAIL_SECONDS
OUT = Path(__file__).resolve().parent.parent / "public" / "audio"
RNG = np.random.default_rng(8)

# vi - IV - I - V in C major: the classic lift.
PROGRESSION = [(57, [57, 60, 64]), (53, [53, 57, 60]), (48, [55, 60, 64]), (55, [55, 59, 62])]


def frequency(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def seconds(count: float) -> np.ndarray:
    return np.arange(int(count * RATE)) / RATE


def filtered(signal: np.ndarray, kind: str, cutoff, order: int = 2) -> np.ndarray:
    sos = butter(order, cutoff, btype=kind, fs=RATE, output="sos")
    return sosfilt(sos, signal)


def saw(freq: float, length: float, phase: float = 0.0) -> np.ndarray:
    t = seconds(length)
    return 2 * ((t * freq + phase) % 1.0) - 1


def place(track: np.ndarray, sound: np.ndarray, at: float, gain: float = 1.0) -> None:
    start = int(at * RATE)
    if start >= len(track):
        return
    end = min(len(track), start + len(sound))
    track[start:end] += sound[: end - start] * gain


def envelope(length: float, attack: float, decay: float) -> np.ndarray:
    t = seconds(length)
    rise = np.clip(t / max(attack, 1e-4), 0, 1)
    return rise * np.exp(-np.maximum(t - attack, 0) / decay)


# --- Instruments -------------------------------------------------------------

def kick() -> np.ndarray:
    t = seconds(0.45)
    pitch = 46 + 120 * np.exp(-t / 0.035)
    body = np.sin(2 * np.pi * np.cumsum(pitch) / RATE) * np.exp(-t / 0.22)
    click = filtered(RNG.standard_normal(len(t)), "highpass", 3000) * np.exp(-t / 0.004) * 0.35
    return np.tanh(1.6 * (body + click))


def clap() -> np.ndarray:
    t = seconds(0.35)
    noise = filtered(RNG.standard_normal(len(t)), "bandpass", [900, 3500])
    bursts = sum(np.exp(-np.maximum(t - offset, 0) / 0.009) * (t >= offset) for offset in (0, 0.011, 0.022))
    tail = np.exp(-np.maximum(t - 0.022, 0) / 0.09) * (t >= 0.022)
    return noise * (0.6 * bursts + 0.5 * tail)


def hat(open_hat: bool = False) -> np.ndarray:
    t = seconds(0.3 if open_hat else 0.06)
    noise = filtered(RNG.standard_normal(len(t)), "highpass", 7500)
    return noise * np.exp(-t / (0.08 if open_hat else 0.014))


def crash() -> np.ndarray:
    t = seconds(2.5)
    noise = filtered(RNG.standard_normal(len(t)), "highpass", 4500)
    return noise * np.exp(-t / 0.7) * 0.5


def supersaw(midi: float, length: float, voices: int = 5, spread: float = 0.12) -> np.ndarray:
    tone = sum(
        saw(frequency(midi + spread * (index - voices // 2) / (voices // 2)), length, RNG.random())
        for index in range(voices)
    )
    return tone / voices


def pluck(midi: float, length: float = 0.28) -> np.ndarray:
    tone = 0.6 * saw(frequency(midi), length) + 0.4 * np.sign(np.sin(2 * np.pi * frequency(midi) * seconds(length)))
    return filtered(tone, "lowpass", 3200) * envelope(length, 0.002, 0.07)


def lead(midi: float, length: float = 0.42) -> np.ndarray:
    """A soft square lead with a little vibrato."""
    t = seconds(length)
    vibrato = 1 + 0.004 * np.sin(2 * np.pi * 5.5 * t)
    phase = np.cumsum(frequency(midi) * vibrato) / RATE
    tone = 0.55 * np.sign(np.sin(2 * np.pi * phase)) + 0.45 * np.sin(2 * np.pi * phase)
    return filtered(tone, "lowpass", 2400) * envelope(length, 0.01, 0.2)


def lead_phrase(triad: list[int], groove_bar: int) -> list[int | None]:
    """Eight eighth notes over the bar's chord; every other bar answers the first."""
    top = [note + 12 for note in triad]
    if groove_bar % 2 == 0:
        return [top[2], None, top[1], top[2], None, top[0] + 12, top[2], None]
    return [top[1], None, top[0], None, top[1], top[2], None, None]


def bass_note(midi: float, length: float) -> np.ndarray:
    t = seconds(length)
    tone = np.sin(2 * np.pi * frequency(midi) * t) + 0.35 * saw(frequency(midi), length)
    return filtered(tone, "lowpass", 420) * envelope(length, 0.004, 0.18)


def riser(length: float) -> np.ndarray:
    t = seconds(length)
    noise = RNG.standard_normal(len(t))
    out = np.zeros_like(noise)
    blocks = 40
    for index in range(blocks):
        start, end = index * len(t) // blocks, (index + 1) * len(t) // blocks
        centre = 400 * (12 ** (index / blocks))
        out[start:end] = filtered(noise, "bandpass", [centre * 0.7, min(centre * 1.4, 20_000)])[start:end]
    sweep = np.sin(2 * np.pi * np.cumsum(200 * 8 ** (t / length)) / RATE) * 0.15
    return (out * 0.5 + sweep) * (t / length) ** 2


def reverb(signal: np.ndarray, decay: float = 1.6, mix: float = 0.25) -> np.ndarray:
    t = seconds(decay * 1.5)
    impulse = RNG.standard_normal(len(t)) * np.exp(-t / (decay / 4))
    impulse = filtered(impulse, "lowpass", 6000)
    impulse /= np.sqrt(np.sum(impulse**2))
    wet = fftconvolve(signal, impulse)[: len(signal)]
    return signal * (1 - mix) + wet * mix


def echo(signal: np.ndarray, delay: float, feedback: float, repeats: int = 4) -> np.ndarray:
    out = signal.copy()
    shift = int(delay * RATE)
    for index in range(1, repeats + 1):
        out[shift * index :] += signal[: len(signal) - shift * index] * feedback**index
    return out


# --- Arrangement -------------------------------------------------------------

def compose() -> np.ndarray:
    total = int(LENGTH * RATE)
    drums, bass, chords, arp, fx = (np.zeros(total) for _ in range(5))
    groove_start = INTRO_BARS * BAR
    end_hit = (INTRO_BARS + GROOVE_BARS) * BAR
    pumping = np.ones(total)

    for bar in range(INTRO_BARS + GROOVE_BARS):
        start = bar * BAR
        root, triad = PROGRESSION[bar % 4]
        grooving = bar >= INTRO_BARS
        # Pad, all along; louder once the beat is in.
        pad = sum(supersaw(note, BAR + 0.05) for note in triad + [triad[0] + 12])
        pad = filtered(filtered(pad, "lowpass", 2600 if grooving else 900), "highpass", 180) * envelope(BAR + 0.05, 0.03, 6)
        place(chords, pad, start, 0.42 if grooving else 0.3)
        # Arpeggio: chord tones going up, a 16th each.
        pattern = triad + [triad[0] + 12, triad[1] + 12, triad[2], triad[1], triad[0] + 12]
        for step in range(16):
            if not grooving and step % 2:
                continue
            note = pattern[step % len(pattern)] + 12
            place(arp, pluck(note), start + step * BEAT / 4, 0.34 if grooving else 0.26)
        if not grooving:
            continue
        for beat in range(4):
            at = start + beat * BEAT
            place(drums, kick(), at, 0.62)
            duck = 1 - 0.55 * np.exp(-seconds(BEAT) / 0.09)
            index = int(at * RATE)
            pumping[index : index + len(duck)] = np.minimum(pumping[index : index + len(duck)], duck)
            place(drums, hat(open_hat=True), at + BEAT / 2, 0.3)
            for sixteenth in (1, 3):
                place(drums, hat(), at + sixteenth * BEAT / 4, 0.14)
            if beat in (1, 3):
                place(drums, clap(), at, 0.7)
            # Bass on the offbeats, octave jump on the last one.
            place(bass, bass_note(root - 12, BEAT / 2), at + BEAT / 2, 0.38)
            if beat == 3:
                place(bass, bass_note(root, BEAT / 4), at + 3 * BEAT / 4, 0.3)
        # A snare roll into each new part, and a longer one into the last hit.
        groove_bar = bar - INTRO_BARS
        if groove_bar + 1 in SECTIONS:
            for step in range(8):
                place(drums, clap(), start + 2 * BEAT + step * BEAT / 4, 0.12 + step * 0.05)
        if groove_bar == GROOVE_BARS - 1:
            for step in range(16):
                place(drums, clap(), start + step * BEAT / 4, 0.1 + step * 0.03)
        if groove_bar >= LEAD_FROM:
            for step, note in enumerate(lead_phrase(triad, groove_bar)):
                if note is not None:
                    place(arp, lead(note), start + step * BEAT / 2, 0.22)

    place(fx, riser(INTRO_BARS * BAR), 0, 0.5)
    place(fx, riser(2 * BAR), end_hit - 2 * BAR, 0.35)
    for at in (groove_start, *(groove_start + section * BAR for section in SECTIONS), end_hit):
        place(fx, crash(), at, 0.55)
    # The last hit: the whole chord, one kick, and a long tail.
    place(drums, kick(), end_hit, 1.0)
    final = sum(supersaw(note, TAIL_SECONDS) for note in [45, 57, 60, 64, 69])
    place(chords, filtered(final, "lowpass", 2200) * envelope(TAIL_SECONDS, 0.01, 1.6), end_hit, 0.35)
    place(bass, bass_note(33, 2.0), end_hit, 0.8)

    mix = (
        drums
        + bass * pumping
        + reverb(chords * pumping, 2.2, 0.35)
        + echo(reverb(arp, 1.2, 0.2), 3 * BEAT / 4, 0.35)
        + reverb(fx, 2.5, 0.3)
    )
    return mix


def stereo(signal: np.ndarray, width_delay_ms: float = 9.0) -> np.ndarray:
    shift = int(width_delay_ms / 1000 * RATE)
    right = np.concatenate([np.zeros(shift), signal[:-shift]])
    return np.stack([signal * 0.95 + right * 0.05, right * 0.6 + signal * 0.4], axis=1)


def master(signal: np.ndarray) -> np.ndarray:
    signal = np.tanh(signal * 1.4) / np.tanh(1.4)
    peak = np.max(np.abs(signal))
    return signal / peak * 0.89


def write(name: str, signal: np.ndarray) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    data = signal if signal.ndim == 2 else np.stack([signal, signal], axis=1)
    wavfile.write(OUT / f"{name}.wav", RATE, (np.clip(data, -1, 1) * 32767).astype(np.int16))


# --- Sound effects -----------------------------------------------------------

def whoosh() -> np.ndarray:
    length = 0.5
    t = seconds(length)
    noise = RNG.standard_normal(len(t))
    out = np.zeros_like(noise)
    blocks = 25
    for index in range(blocks):
        start, end = index * len(t) // blocks, (index + 1) * len(t) // blocks
        centre = 600 * (8 ** np.sin(np.pi * index / blocks))
        out[start:end] = filtered(noise, "bandpass", [centre * 0.6, centre * 1.6])[start:end]
    shape = np.sin(np.pi * t / length) ** 2
    return out * shape / np.max(np.abs(out * shape)) * 0.5


def tick() -> np.ndarray:
    t = seconds(0.05)
    return np.sin(2 * np.pi * 2400 * t) * np.exp(-t / 0.006) * 0.5


def pop() -> np.ndarray:
    t = seconds(0.18)
    pitch = 380 + 520 * np.exp(-t / 0.03)
    return np.sin(2 * np.pi * np.cumsum(pitch) / RATE) * np.exp(-t / 0.05) * 0.6


def main() -> None:
    write("music", master(stereo(compose())))
    write("whoosh", whoosh())
    write("tick", tick())
    write("pop", pop())
    print(f"music: {LENGTH:.1f} s at {BPM} BPM, groove from {INTRO_BARS * BAR:.1f} s, last hit at "
          f"{(INTRO_BARS + GROOVE_BARS) * BAR:.1f} s")


if __name__ == "__main__":
    main()
