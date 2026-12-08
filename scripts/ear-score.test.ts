import { expect, test } from "bun:test";
import { falseSnaps, namesRight, wordErrors, words } from "./ear-score.ts";

test("numbers, punctuation and case score the same however an engine writes them", () => {
  expect(wordErrors("I have twenty five cats and one dog", "I have 25 cats, and 1 dog.")).toBe(0);
  expect(wordErrors("the third time in nineteen ninety nine", "The 3rd time in nineteen ninety-nine")).toBe(0);
  expect(wordErrors("ten percent of two point five", "10% of 2.5")).toBe(0);
  expect(words("Okay, um, I think it's colour")).toEqual(["okay", "i", "think", "it", "is", "color"]);
  expect(wordErrors("He's not here and we're late, I can't stay", "He is not here and we are late, I cannot stay")).toBe(0);
  expect(words("the operator's thread")).toEqual(["the", "operator's", "thread"]);
});

test("compounds count as one word whether split or joined", () => {
  expect(wordErrors("refactor the websocket client on a worktree", "refactor the web socket client on a work tree")).toBe(0);
});

test("word errors count substitutions, insertions and deletions", () => {
  expect(wordErrors("run the tests again", "run tests again now")).toBe(2);
});

test("a name counts as right only when the hypothesis spells it", () => {
  expect(namesRight("tell T-3PO to open t3ven-realities", "tell T3PO to open tea seven realities", ["T-3PO", "t3ven-realities", "pstack"])).toEqual([true, false]);
});

test("a false snap is a term written where the reference has none, not letters that run together", () => {
  expect(falseSnaps("Cut the silence to 1.5 seconds.", "Cut the silenceMs 1.5 seconds.", ["silenceMs"])).toEqual(["silenceMs"]);
  expect(falseSnaps("We went in so far.", "We went in so far.", ["Inso"])).toEqual([]);
  expect(falseSnaps("Open earClient.ts now.", "Open your client.ts now.", ["earClient.ts", "client.ts"])).toEqual(["client.ts"]);
});
