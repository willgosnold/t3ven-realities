// The browser's mic as the glasses' mic: getUserMedia, resampled to 16 kHz s16le mono frames.
import { pcm16k } from "./pcm.ts";

export function browserMic(emit: (frame: Uint8Array) => void, log: (msg: string) => void) {
  /** What the app asked for last. An open that finishes after an off closes again at once. */
  let wanted = false;
  let opening: Promise<boolean> | null = null;
  let stop: (() => void) | null = null;

  async function open(): Promise<boolean> {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      log(`mic refused: ${String(e)}`);
      return false;
    }
    const audio = new AudioContext();
    const source = audio.createMediaStreamSource(stream);
    // A ScriptProcessor needs no module file, so the build stays one page. It is deprecated but
    // runs wherever getUserMedia does.
    const node = audio.createScriptProcessor(4096, 1, 1);
    const convert = pcm16k(audio.sampleRate);
    node.onaudioprocess = (e) => convert(e.inputBuffer.getChannelData(0)).forEach(emit);
    source.connect(node);
    node.connect(audio.destination);
    stop = () => {
      node.onaudioprocess = null;
      source.disconnect();
      node.disconnect();
      stream.getTracks().forEach((t) => t.stop());
      void audio.close().catch(() => {});
    };
    await audio.resume().catch(() => {});
    if (!wanted) close();
    return wanted;
  }

  function close() {
    stop?.();
    stop = null;
  }

  return {
    async set(on: boolean): Promise<boolean> {
      wanted = on;
      if (!on) {
        close();
        return true;
      }
      if (stop) return true;
      opening ??= open().finally(() => (opening = null));
      return opening;
    },
  };
}
