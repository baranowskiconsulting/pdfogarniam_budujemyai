/**
 * Nagrywanie z mikrofonu do pliku WAV 16 kHz mono 16-bit (format, którego potrzebuje Whisper).
 * Dźwięk zostaje na komputerze: bajty idą tylko do lokalnego programu whisper-cli.
 */
export interface Nagranie { zatrzymaj(): Promise<Uint8Array>; anuluj(): void }

const CEL_HZ = 16_000;

export async function nagrywaj(): Promise<Nagranie> {
  const strumien = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const kontekst = new AudioContext();
  const zrodlo = kontekst.createMediaStreamSource(strumien);
  // ScriptProcessor jest przestarzały, ale działa wszędzie (WebView2, WebView Androida) bez osobnego pliku workletu
  const procesor = kontekst.createScriptProcessor(4096, 1, 1);
  const kawalki: Float32Array[] = [];
  procesor.onaudioprocess = (e) => { kawalki.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
  zrodlo.connect(procesor);
  procesor.connect(kontekst.destination);

  const sprzatnij = () => {
    procesor.disconnect();
    zrodlo.disconnect();
    strumien.getTracks().forEach((t) => t.stop());
    void kontekst.close();
  };

  return {
    anuluj: sprzatnij,
    async zatrzymaj() {
      const hz = kontekst.sampleRate;
      sprzatnij();
      const dlugosc = kawalki.reduce((n, k) => n + k.length, 0);
      const calosc = new Float32Array(dlugosc);
      let p = 0;
      for (const k of kawalki) { calosc.set(k, p); p += k.length; }
      return doWav(przeprobkuj(calosc, hz, CEL_HZ), CEL_HZ);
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
