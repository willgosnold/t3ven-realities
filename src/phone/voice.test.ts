import { expect, test } from "bun:test";
import type { Store } from "../config/session.ts";
import { loadVoice, saveVoice } from "./voice.ts";

const memory = (seed: Record<string, string> = {}): Store => {
  const data = new Map(Object.entries(seed));
  return { get: async (k) => data.get(k) ?? null, set: async (k, v) => void data.set(k, v) };
};

test("the ear transcribes and corrects until the operator picks T3, and the pick survives a launch", async () => {
  const store = memory();
  expect(await loadVoice(store)).toEqual({ autoSend: false, speech: "ear", correctedBy: "ear", listen: true });
  await saveVoice(store, { autoSend: true, speech: "t3", correctedBy: "t3", listen: false });
  expect(await loadVoice(store)).toEqual({ autoSend: true, speech: "t3", correctedBy: "t3", listen: false });
});

test("a setting stored before the engine choice existed, or one that is not a choice, reads as the ear", async () => {
  expect(await loadVoice(memory({ "t3ven.voice.v1": JSON.stringify({ autoSend: true }) }))).toEqual({ autoSend: true, speech: "ear", correctedBy: "ear", listen: true });
  expect(await loadVoice(memory({ "t3ven.voice.v1": JSON.stringify({ speech: "whisper", correctedBy: 1 }) }))).toEqual({ autoSend: false, speech: "ear", correctedBy: "ear", listen: true });
  expect(await loadVoice(memory({ "t3ven.voice.v1": "{" }))).toEqual({ autoSend: false, speech: "ear", correctedBy: "ear", listen: true });
});

test("listening for T-3PO's name is on until the operator turns it off; the hardware answer still gates it", async () => {
  expect((await loadVoice(memory())).listen).toBe(true);
  expect((await loadVoice(memory({ "t3ven.voice.v1": JSON.stringify({ listen: false }) }))).listen).toBe(false);
});
