/**
 * Nagrywanie z mikrofonu do pliku WAV 16 kHz mono 16-bit (format, którego potrzebuje Whisper).
 * Dźwięk zostaje na komputerze: bajty idą tylko do lokalnego programu whisper-cli.
 */
export interface Nagranie {
  /** WAV i największa głośność w nagraniu (0–1): blisko 0 = mikrofon nic nie słyszał. */
  zatrzymaj(): Promise<{ wav: Uint8Array; maks: number }>;
  anuluj(): void;
  /** Nazwa mikrofonu, z którego nagrywamy. */
  mikrofon: string;
}

export interface Mikrofon { id: string; nazwa: string }

/** Mikrofony w systemie (nazwy są znane dopiero po zgodzie na mikrofon). */
export async function listaMikrofonow(): Promise<Mikrofon[]> {
  const urz = await navigator.mediaDevices.enumerateDevices();
  return urz
    // bez „Stereomix” (to dźwięk z głośników, nie mikrofon)
    .filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications' && !/stereo ?mix/i.test(d.label))
    .map((d, i) => ({ id: d.deviceId, nazwa: d.label || `Mikrofon ${i + 1}` }));
}

export interface OpcjeNagrania {
  /** deviceId mikrofonu; puste = domyślny mikrofon systemu. */
  urzadzenie?: string;
  poLimicie?: () => void;
  /** Bieżąca głośność 0–1 (kilka razy na sekundę) — do wskaźnika „słyszę Cię”. */
  poziom?: (p: number) => void;
}

const CEL_HZ = 16_000;

/** Najdłużej 90 s nagrania: rozpoznawanie na słabszym komputerze musi zmieścić się w 2 minutach. */
const MAKS_SEKUND = 90;

export async function nagrywaj(opcje: OpcjeNagrania = {}): Promise<Nagranie> {
  const dzwiek = { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  let strumien: MediaStream;
  try {
    strumien = await navigator.mediaDevices.getUserMedia({
      audio: opcje.urzadzenie ? { ...dzwiek, deviceId: { exact: opcje.urzadzenie } } : dzwiek,
    });
  } catch (e) {
    if (!opcje.urzadzenie) throw e;
    // wybranego mikrofonu już nie ma (odłączony): bierzemy domyślny
    strumien = await navigator.mediaDevices.getUserMedia({ audio: dzwiek });
  }
  const mikrofon = strumien.getAudioTracks()[0]?.label ?? 'mikrofon';
  let kontekst: AudioContext;
  let zrodlo: MediaStreamAudioSourceNode;
  let procesor: ScriptProcessorNode;
  try {
    kontekst = new AudioContext();
    // po oczekiwaniu na zgodę kontekst bywa wstrzymany (zasady autoodtwarzania) — wtedy nagrywałby ciszę
    if (kontekst.state === 'suspended') await kontekst.resume();
    zrodlo = kontekst.createMediaStreamSource(strumien);
    // ScriptProcessor jest przestarzały, ale działa wszędzie (WebView2, WebView Androida) bez osobnego pliku workletu
    procesor = kontekst.createScriptProcessor(4096, 1, 1);
  } catch (e) {
    strumien.getTracks().forEach((t) => t.stop()); // nie zostawiaj włączonego mikrofonu
    throw e;
  }
  const kawalki: Float32Array[] = [];
  let probek = 0;
  let limit = false;
  let maks = 0;
  let ostatniPoziom = 0;
  procesor.onaudioprocess = (e) => {
    if (probek >= MAKS_SEKUND * kontekst.sampleRate) {
      if (!limit) { limit = true; opcje.poLimicie?.(); }
      return;
    }
    const k = new Float32Array(e.inputBuffer.getChannelData(0));
    let szczyt = 0;
    for (let i = 0; i < k.length; i++) { const a = Math.abs(k[i]); if (a > szczyt) szczyt = a; }
    if (szczyt > maks) maks = szczyt;
    const teraz = performance.now();
    if (opcje.poziom && teraz - ostatniPoziom > 150) { ostatniPoziom = teraz; opcje.poziom(szczyt); }
    probek += k.length;
    kawalki.push(k);
  };
  zrodlo.connect(procesor);
  procesor.connect(kontekst.destination);

  const sprzatnij = () => {
    procesor.disconnect();
    zrodlo.disconnect();
    strumien.getTracks().forEach((t) => t.stop());
    void kontekst.close();
  };

  return {
    mikrofon,
    anuluj: sprzatnij,
    async zatrzymaj() {
      const hz = kontekst.sampleRate;
      sprzatnij();
      const dlugosc = kawalki.reduce((n, k) => n + k.length, 0);
      const calosc = new Float32Array(dlugosc);
      let p = 0;
      for (const k of kawalki) { calosc.set(k, p); p += k.length; }
      return { wav: doWav(przeprobkuj(calosc, hz, CEL_HZ), CEL_HZ), maks };
    },
  };
}

/** Zmiana częstotliwości próbkowania (uśrednianie przy zmniejszaniu — bez przesterów aliasingu). */
function przeprobkuj(we: Float32Array, z: number, na: number): Float32Array {
  if (z === na) return we;
  const stosunek = z / na;
  const wy = new Float32Array(Math.floor(we.length / stosunek));
  for (let i = 0; i < wy.length; i++) {
    const od = Math.floor(i * stosunek);
    const doo = Math.min(we.length, Math.floor((i + 1) * stosunek));
    let suma = 0;
    for (let j = od; j < doo; j++) suma += we[j];
    wy[i] = suma / Math.max(1, doo - od);
  }
  return wy;
}

function doWav(probki: Float32Array, hz: number): Uint8Array {
  const bufor = new ArrayBuffer(44 + probki.length * 2);
  const d = new DataView(bufor);
  const napis = (o: number, t: string) => { for (let i = 0; i < t.length; i++) d.setUint8(o + i, t.charCodeAt(i)); };
  napis(0, 'RIFF');
  d.setUint32(4, 36 + probki.length * 2, true);
  napis(8, 'WAVE');
  napis(12, 'fmt ');
  d.setUint32(16, 16, true);
  d.setUint16(20, 1, true); // PCM
  d.setUint16(22, 1, true); // mono
  d.setUint32(24, hz, true);
  d.setUint32(28, hz * 2, true);
  d.setUint16(32, 2, true);
  d.setUint16(34, 16, true);
  napis(36, 'data');
  d.setUint32(40, probki.length * 2, true);
  for (let i = 0; i < probki.length; i++) {
    const s = Math.max(-1, Math.min(1, probki[i]));
    d.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(bufor);
}
