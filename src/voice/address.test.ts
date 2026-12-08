import { expect, test } from "bun:test";
import { addressOf, parseWakePhrases, WAKE_DEFAULTS, wakeNames } from "./address.ts";

const T3PO = WAKE_DEFAULTS;

test("an address at the start goes to T-3PO with the phrase taken off", () => {
  expect(addressOf("Hey T-3PO, start a thread to fix the oauth redirect", T3PO)).toEqual({ to: "t3po", text: "start a thread to fix the oauth redirect" });
  expect(addressOf("T-3PO: what's running?", T3PO)).toEqual({ to: "t3po", text: "what's running?" });
});

test("tolerates how a recogniser writes the name, with or without hey and a comma", () => {
  for (const said of ["Hey T3PO start it", "hey, T three P O start it", "Hey tee three pee oh, start it", "T 3 PO start it", "Hey T-3-P-O. start it", "Hey T3P0, start it", "Hey, tea three pea oh start it", "Hay T three P O, start it"]) {
    expect(addressOf(said, T3PO)).toEqual({ to: "t3po", text: "start it" });
  }
});

test("filler before the address is skipped", () => {
  expect(addressOf("Um, okay, hey T-3PO, undo that.", T3PO)).toEqual({ to: "t3po", text: "undo that." });
  expect(addressOf("Uh T3PO what's running", T3PO)).toEqual({ to: "t3po", text: "what's running" });
});

test("a name anywhere but the start is not an address, and the text is untouched", () => {
  for (const said of ["Tell T-3PO to start a worktree in t3ven-realities.", "Ask T-3PO what the Parakeet thread is doing. ", "Also hey T-3PO, do it", "The T3PO thread is slow"]) {
    expect(addressOf(said, T3PO)).toEqual({ to: "none", text: said });
  }
});

test("talk about T-3PO is not talk to it", () => {
  const said = "T-3PO's reply was wrong, fix the prompt";
  expect(addressOf(said, T3PO)).toEqual({ to: "none", text: said });
});

test("a word that only begins like the name is not the name", () => {
  expect(addressOf("Hey T3POS are fine", T3PO).to).toBe("none");
  expect(addressOf("Jarvisson is here", ["Hey Jarvis"]).to).toBe("none");
});

test("an address with nothing after it is a bare address", () => {
  expect(addressOf("Hey T-3PO.", T3PO)).toEqual({ to: "t3po", text: "" });
  expect(addressOf("  t three po  ", T3PO)).toEqual({ to: "t3po", text: "" });
});

test("the phrases are the operator's: another name works, and T-3PO stops when it is not in the list", () => {
  const jarvis = ["Hey Jarvis"];
  expect(addressOf("Hey Jarvis, pause the deploy", jarvis)).toEqual({ to: "t3po", text: "pause the deploy" });
  expect(addressOf("Jarvis pause the deploy", jarvis)).toEqual({ to: "t3po", text: "pause the deploy" });
  expect(addressOf("Tell Jarvis to pause the deploy", jarvis).to).toBe("none");
  expect(addressOf("Hey T-3PO, pause", jarvis).to).toBe("none");
  expect(addressOf("Hey Jarvis, pause", []).to).toBe("none");
});

test("hello and good-morning words alone never address", () => {
  for (const said of ["Hey, can you check this", "Okay so run the tests", "Hey hey"]) expect(addressOf(said, T3PO).to).toBe("none");
});

test("phrases parse from what the phone sends: trimmed, deduplicated, and each must name something", () => {
  expect(parseWakePhrases([" Hey Jarvis ", "hey jarvis", "T-3PO"])).toEqual({ ok: true, phrases: ["Hey Jarvis", "T-3PO"] });
  expect(parseWakePhrases(["Hey"])).toEqual({ ok: false, reason: '"Hey" names no one: add a name after it.' });
  expect(parseWakePhrases(["Hey Al"])).toEqual({ ok: false, reason: '"Hey Al" is too short to tell from ordinary words.' });
  expect(parseWakePhrases([])).toEqual({ ok: false, reason: "Keep at least one wake phrase." });
  expect(parseWakePhrases("T-3PO")).toEqual({ ok: false, reason: "Send a list of phrases." });
  expect(parseWakePhrases(["x".repeat(41)]).ok).toBe(false);
});

test("the names the ear should learn to spell come from the phrases, without hey", () => {
  expect(wakeNames(["Hey T-3PO", "T-3PO", "Hey Jarvis"])).toEqual(["T-3PO", "Jarvis"]);
});

test("a name heard one letter off still counts, when it keeps the name's digits", () => {
  for (const said of ["Hey T3PAO, start it", "T three p v o, start it", "Hey T3, POO. start it", "T3. Pv O. start it"]) {
    expect(addressOf(said, T3PO)).toEqual({ to: "t3po", text: "start it" });
  }
  expect(addressOf("Jervis, pause the deploy", ["Hey Jarvis"])).toEqual({ to: "t3po", text: "pause the deploy" });
});

test("a plain word one letter from the name is not the name", () => {
  for (const said of ["Typo in the readme", "T3 is down again", "Topo maps are fine", "Hey top of the file"]) expect(addressOf(said, T3PO).to).toBe("none");
  expect(addressOf("Harvest the logs", ["Hey Jarvis"]).to).toBe("none");
});
