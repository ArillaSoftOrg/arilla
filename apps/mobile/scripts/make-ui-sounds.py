"""
ManiCepte arayüz sesleri — sıfırdan, yerel sentez (üçüncü taraf örnek yok; proje sahibine aittir).

Şu an: "yapay zekâ yanıtı tamamlandı" (A · Soft Tok), "favoriye eklendi" (C · Happy Touch; seçilen) ve iOS dikte
açılış/kapanış sesleri (Android'de sistem tanıyıcının kendi sesi kullanılır).

Çalıştırma:  python apps/mobile/scripts/make-ui-sounds.py
Çıktı:      apps/mobile/assets/sounds/*.wav  (44,1 kHz, 16 bit, stereo)
Gereksinim: python + numpy (yalnız geliştirme aracı; uygulamaya girmez). Aynı betik aynı dosyaları üretir.

Tasarım ölçütü (bildirim karakteri, rahatsız etmeyen): 250–520 ms; yumuşak giriş (≥ 4 ms, tıklama yok); tok ama
ağır olmayan gövde (alçak kesim 48 Hz, vuruşlar 130–220 Hz); parlak olmayan tını (11 kHz alçak geçiren + tonda
5–6 kHz altı ağırlık); kısa, sönümlü yansıma (≤ 0,2 sn); düşük seviye (RMS −21 dBFS, tepe ≤ −6 dBFS);
bip, robotik ton, oyun efekti ve açılış sesi karakteri yok. Ton merkezi D majör pentatonik (D E F# A B).
"""

import math
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
RNG = np.random.default_rng(20261231)

D3, A3, D4, E4, F4S, A4, B4 = 146.83, 220.00, 293.66, 329.63, 369.99, 440.00, 493.88
D5, E5, F5S, A5, B5, D6, E6, F6S, A6 = 587.33, 659.25, 739.99, 880.00, 987.77, 1174.66, 1318.51, 1479.98, 1760.00


# ----------------------------------------------------------------------------------------- temel
def T(d):
    return np.arange(int(round(d * SR))) / SR


def clamp01(x):
    return np.clip(x, 0.0, 1.0)


def smooth(x):
    x = clamp01(x)
    return x * x * (3 - 2 * x)


def rise(t, t0, t1):
    return smooth((t - t0) / (t1 - t0))


def svf(x, cutoff, q, mode):
    """Zamanla değişen TPT durum-değişkenli süzgeç (lp|bp|hp)."""
    n = len(x)
    cutoff = np.broadcast_to(np.asarray(cutoff, dtype=float), (n,))
    g = np.tan(np.pi * np.clip(cutoff, 20, SR * 0.45) / SR)
    k = 1.0 / q
    a1 = 1.0 / (1.0 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
    ic1 = ic2 = 0.0
    y = np.empty(n)
    for i in range(n):
        v3 = x[i] - ic2
        v1 = a1[i] * ic1 + a2[i] * v3
        v2 = ic2 + a2[i] * ic1 + a3[i] * v3
        ic1 = 2 * v1 - ic1
        ic2 = 2 * v2 - ic2
        y[i] = {"lp": v2, "bp": v1 * k, "hp": x[i] - k * v1 - v2}[mode]
    return y


class Mix:
    """Stereo karışım tamponu."""

    def __init__(self, dur):
        self.n = int(round(dur * SR))
        self.l = np.zeros(self.n)
        self.r = np.zeros(self.n)

    def add(self, sig, t0=0.0, pan=0.0, gain=1.0):
        """Mono sinyal ekler. pan: -1 sol … +1 sağ (sayı ya da sinyalle aynı uzunlukta dizi)."""
        i0 = int(round(t0 * SR))
        n = min(len(sig), self.n - i0)
        if n <= 0:
            return
        s = np.asarray(sig[:n]) * gain
        p = np.broadcast_to(np.asarray(pan, dtype=float), (len(sig),))[:n]
        ang = (np.clip(p, -1, 1) + 1) * np.pi / 4
        self.l[i0 : i0 + n] += s * np.cos(ang)
        self.r[i0 : i0 + n] += s * np.sin(ang)

    def add_st(self, sl, sr_, t0=0.0, gain=1.0):
        i0 = int(round(t0 * SR))
        n = min(len(sl), self.n - i0)
        if n <= 0:
            return
        self.l[i0 : i0 + n] += sl[:n] * gain
        self.r[i0 : i0 + n] += sr_[:n] * gain


# ----------------------------------------------------------------------------------------- malzemeler
def inharmonic(freq, t, ratios, amps, taus, attack=0.002):
    out = np.zeros_like(t)
    scale = (440.0 / freq) ** 0.25
    for r, a, tau in zip(ratios, amps, taus):
        f = freq * r
        if f < 13000:
            out += a * np.sin(2 * np.pi * f * t) * np.exp(-t / (tau * scale))
    return out * (1 - np.exp(-t / attack))


def glass_bell(freq, dur, vel=1.0):
    t = T(dur)
    return vel * inharmonic(freq, t, (1, 2.0, 2.76, 5.4, 8.9), (1, 0.42, 0.28, 0.1, 0.04), (0.55, 0.34, 0.2, 0.09, 0.05), 0.003)


def soft_mallet(freq, dur, vel=1.0):
    """Yumuşak, gövdeli mallet (marimba/vibrafon arası): kısa ahşap tıkırtısı + sıcak gövde."""
    t = T(dur)
    body = inharmonic(freq, t, (1, 3.93, 9.4), (1, 0.2, 0.04), (0.34, 0.08, 0.03), 0.003)
    click = svf(RNG.standard_normal(len(t)), 2400, 1.0, "bp") * np.exp(-t / 0.006) * 0.12
    return vel * (body + click)




def thump(f0, f1, tau, dur=0.3, vel=1.0):
    t = T(dur)
    f = f1 + (f0 - f1) * np.exp(-t / 0.03)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return vel * np.sin(ph) * (1 - np.exp(-t / 0.004)) * np.exp(-t / tau)


def reverb(m, rt60=0.35, wet=0.18, predelay=0.012, damp=5200):
    """Kısa, sönümlü plaka benzeri yansıma (blok-özyinelemeli comb + allpass). Uzun kuyruk yok."""

    def comb(x, d, g):
        y = np.copy(x)
        for k in range(d, len(x), d):
            y[k : k + d] += g * y[k - d : k][: len(y[k : k + d])]
        return y

    def allpass(x, d, g):
        y = np.copy(x)
        for k in range(d, len(x), d):
            seg = len(y[k : k + d])
            y[k : k + d] = -g * x[k : k + d] + x[k - d : k][:seg] + g * y[k - d : k][:seg]
        return y

    pre = int(predelay * SR)
    out = []
    for ch, (src, delays) in enumerate(((m.l, (0.0297, 0.0371, 0.0411, 0.0437)), (m.r, (0.0305, 0.0364, 0.0423, 0.0452)))):
        x = np.concatenate([np.zeros(pre), src])[: len(src)]
        acc = np.zeros(len(src))
        for dl in delays:
            d = int(dl * SR)
            acc += comb(x, d, 10 ** (-3 * dl / rt60))
        acc = allpass(allpass(acc * 0.25, int(0.0051 * SR), 0.5), int(0.0017 * SR), 0.5)
        acc = svf(acc, damp, 0.7, "lp")
        out.append(acc)
    m.l += out[0] * wet
    m.r += out[1] * wet



# ----------------------------------------------------------------------------------------- mastering
def master(m, fade_out, fade_in=0.004, lp=11500):
    outs = []
    for x in (m.l, m.r):
        x = svf(x, 48, 0.7, "hp")
        x = svf(x, lp, 0.7, "lp")
        outs.append(x)
    # yumuşak doyum (bant/ton sıcaklığı)
    outs = [np.tanh(x * 1.25) / np.tanh(1.25) for x in outs]
    n = len(outs[0])
    fi = int(fade_in * SR)
    fo = int(fade_out * SR)
    for x in outs:
        x[:fi] *= np.sin(np.linspace(0, np.pi / 2, fi)) ** 2
        x[-fo:] *= np.cos(np.linspace(0, np.pi / 2, fo)) ** 2
    return outs


# ----------------------------------------------------------------------------------------- konseptler
def done_a():
    """A — Soft Tok: yumuşak, yuvarlak "tok" + sıcak mallet gövdesi; en sade ve kısa olan."""
    d = 0.42
    m = Mix(d)
    m.add(thump(215, 140, 0.075, 0.3), 0.0, 0, 0.95)
    m.add(svf(RNG.standard_normal(int(0.05 * SR)), 900, 0.9, "lp") * np.exp(-T(0.05) / 0.012), 0.0, 0, 0.3)
    m.add(soft_mallet(D5, 0.36, 0.55), 0.012, -0.08)
    m.add(glass_bell(A5, 0.28, 0.1), 0.02, 0.1)
    reverb(m, rt60=0.16, wet=0.08, predelay=0.006)
    return master(m, 0.16, lp=6200)






def write_wav(path, l, r):
    pcm = np.int16(np.clip(np.stack([l, r], axis=1), -1, 1) * 32767)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def report(name, l, r):
    mono = (l + r) / 2
    spec = np.abs(np.fft.rfft(mono * np.hanning(len(mono)))) ** 2
    f = np.fft.rfftfreq(len(mono), 1 / SR)
    tot = spec.sum()
    both = np.concatenate([l, r])
    corr = float(np.corrcoef(l, r)[0, 1])
    print(
        f"{name:26s} {len(l) / SR * 1000:5.0f} ms  peak {20 * math.log10(np.max(np.abs(both))):5.1f}  rms {20 * math.log10(math.sqrt(np.mean(both**2))):5.1f} dBFS"
        f"  centroid {(f * spec).sum() / tot:5.0f} Hz  >8k {spec[f > 8000].sum() / tot * 100:4.2f}%  <90 {spec[f < 90].sum() / tot * 100:4.2f}%  LR-corr {corr:+.2f}"
    )



# ----------------------------------------------------------------------------------------- etkileşim sesleri
# Soft Tok ailesi: aynı mallet/cam/tok malzemesi, ≤ 0.36 sn. Favori eklenince "yukarı/pozitif", mikrofon açılırken
# "yükselen/hazırlanan", kapanırken aynı malzemenin "inen/çözülen" hali (açılış–kapanış çiftleri uyumludur).

def _tone(f0, f1, dur, glide, tau, attack, h2=0.0):
    """Sinüs + isteğe bağlı çok hafif 2. armonik; frekans `glide` sn'de f0 → f1 (üstel), sonra sabit. Metalik/cam kısmi yok."""
    t = T(dur)
    f = f0 * (f1 / f0) ** np.clip(t / glide, 0, 1)
    ph = 2 * np.pi * np.cumsum(f) / SR
    return (np.sin(ph) + h2 * np.sin(2 * ph)) * (1 - np.exp(-t / attack)) * np.exp(-t / tau)


# --- Favoriye eklendi (kalp animasyonuyla eşgüdümlü) ----------------------------------------------------------
# Kalp animasyonu zamanları (ui/favorite-heart.tsx): 0 ms dolma başlar → 120 ms ölçek tepesi (1,28) → 220 ms dolma biter →
# ≈ 350 ms yay sönümü biter. Ses bu anlara göre kurulu: tok = 0 ms, son (en belirgin) nota ≈ 110 ms, çözülme ≈ 220 ms.
# Soft Tok ailesi: yumuşak tok + sinüs/ahşabımsı gövde; en yüksek ana frekans ≤ 900 Hz (küçük hoparlörde duyulur,
# keskin değil). Cam/metalik kısmi ses ve yankı YOK.


def favorite_add():
    """C — Happy Touch: kısa, zarif, hafif neşeli ödül: tok + yükselen üç yumuşak ahşabımsı nota (D5 → F#5 → A5);
    son nota (≈ 110 ms) ölçek tepesiyle çakışır ve nazikçe söner. Cam/metalik/yankı yok."""
    d = 0.24
    m = Mix(d)
    m.add(thump(235, 170, 0.03, 0.12), 0.0, 0, 0.5)
    for f, t0, vel, tau, dur in ((D5, 0.0, 0.5, 0.04, 0.12), (F5S, 0.055, 0.55, 0.045, 0.12), (A5, 0.11, 0.72, 0.07, 0.14)):
        m.add(_tone(f, f, dur, 0.01, tau, 0.004, 0.14), t0, 0.0, vel)
    return master(m, 0.09, lp=4200)


def dictation_start():
    """Dikte açılışı (yalnız iOS; Android'de sistem tanıyıcının kendi sesi çalar): klasik, sade, yükselen iki ince ton."""
    return _dictation_pair(E5, A5, up=True)


def dictation_end():
    """Dikte kapanışı (yalnız iOS): açılışın aynası, inen iki ton."""
    return _dictation_pair(A5, E5, up=False)


def _dictation_pair(f1, f2, up):
    """İki kısa, yumuşak girişli, hızla sönen ton (sinüs + çok hafif 2. armonik). ≤ 0.2 sn; yankı yok."""
    d = 0.2
    m = Mix(d)
    for f, t0, vel in ((f1, 0.0, 0.8 if up else 0.7), (f2, 0.075, 1.0 if up else 0.9)):
        t = T(d - t0)
        tone = np.sin(2 * np.pi * f * t) + 0.12 * np.sin(4 * np.pi * f * t)
        env = (1 - np.exp(-t / 0.005)) * np.exp(-t / 0.05)
        m.add(tone * env * vel, t0, 0.0)
    return master(m, 0.07, lp=7000)


SOUNDS = {
    "ai-done": (done_a, -6.0),
    "favorite-add": (favorite_add, -3.0),
    "dictation-start": (dictation_start, -10.0),
    "dictation-end": (dictation_end, -10.0),
}


def _biquad(x, b, a):
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, v in enumerate(x):
        o = b[0] * v + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2
        x2, x1, y2, y1 = x1, v, y1, o
        y[i] = o
    return y


def momentary_lufs(x, phone=False):
    """K-ağırlıklı (BS.1770 yaklaşığı) en yüksek 100 ms'lik yükseklik (LUFS). phone=True: önce küçük telefon
    hoparlörü yaklaşığı (350 Hz altı kesik) uygulanır; alçak ağırlıklı sesler gerçekte duyulduğu kadar ölçülür."""
    mono = x.copy()
    if phone:
        w = 2 * math.pi * 350 / SR
        q = math.sin(w) / (2 * 0.707)
        cw = math.cos(w)
        pa = [1 + q, -2 * cw, 1 - q]
        pb = [(1 + cw) / 2 / pa[0], -(1 + cw) / pa[0], (1 + cw) / 2 / pa[0]]
        pa = [1, -2 * cw / pa[0], (1 - q) / pa[0]]
        mono = _biquad(_biquad(mono, pb, pa), pb, pa)
    A = 10 ** (3.9998 / 40)
    w0 = 2 * math.pi * 1681.97 / SR
    al = math.sin(w0) / (2 * 0.7072)
    c = math.cos(w0)
    sa = 2 * math.sqrt(A) * al
    b = [A * ((A + 1) + (A - 1) * c + sa), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - sa)]
    a = [(A + 1) - (A - 1) * c + sa, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - sa]
    mono = _biquad(mono, [v / a[0] for v in b], [v / a[0] for v in a])
    w0 = 2 * math.pi * 38.135 / SR
    al = math.sin(w0) / (2 * 0.5003)
    c = math.cos(w0)
    a = [1 + al, -2 * c, 1 - al]
    mono = _biquad(mono, [(1 + c) / 2 / a[0], -(1 + c) / a[0], (1 + c) / 2 / a[0]], [1, -2 * c / a[0], (1 - al) / a[0]])
    win = int(0.1 * SR)
    blocks = [np.mean(mono[i : i + win] ** 2) for i in range(0, max(1, len(mono) - win + 1), win // 2)]
    return -0.691 + 10 * math.log10(max(blocks) + 1e-12)


def finalize_loudness(x, target_lufs, peak_db):
    """Kısa sesler için: telefon hoparlörü ağırlıklı anlık yüksekliği hedefe getirir, tepe sınırını aşmaz."""
    l, r = x
    gain = 10 ** ((target_lufs - momentary_lufs((l + r) / 2, phone=True)) / 20)
    gain = min(gain, 10 ** (peak_db / 20) / np.max(np.abs(np.concatenate([l, r]))))
    return l * gain, r * gain


def finalize(x, peak_db=-6.0, rms_db=-21.0):
    l, r = x
    both = np.concatenate([l, r])
    gain = min(10 ** (rms_db / 20) / math.sqrt(np.mean(both**2)), 10 ** (peak_db / 20) / np.max(np.abs(both)))
    return l * gain, r * gain


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, (fn, peak) in SOUNDS.items():
        if name.startswith("favorite-add"):
            # Kısa ses: RMS yerine telefon ağırlıklı (350 Hz altı kesik) anlık yükseklik. Hedef −20 LUFS (Soft Tok ≈ −22).
            l, r = finalize_loudness(fn(), -20.0, peak)
        else:
            l, r = finalize(fn(), peak_db=peak)
        write_wav(OUT / f"{name}.wav", l, r)
        report(name, l, r)


if __name__ == "__main__":
    main()
