// Reads the PCM out of a 16 kHz, 16-bit, mono WAV file: the format the glasses mic delivers.

export function wavPcm16(file: Uint8Array): Uint8Array {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const tag = (at: number) => String.fromCharCode(...file.subarray(at, at + 4));
  if (file.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a WAV file");
  let format: { channels: number; rate: number; bits: number } | null = null;
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (tag(at) === "fmt ") {
      format = { channels: view.getUint16(body + 2, true), rate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
    } else if (tag(at) === "data") {
      if (!format || format.channels !== 1 || format.rate !== 16000 || format.bits !== 16) {
        throw new Error(`need 16 kHz 16-bit mono, got ${JSON.stringify(format)}`);
      }
      return file.subarray(body, Math.min(body + size, file.byteLength));
    }
    at = body + size + (size % 2);
  }
  throw new Error("WAV has no data chunk");
}
