import { expect, test } from "bun:test";
import type { Origin } from "../config/session.ts";
import { gatewayUrl, readWake, writeWake } from "./wakeClient.ts";

type Call = { url: string; init?: RequestInit };
const answering = (status: number, body: unknown, calls: Call[] = []) => async (url: string, init?: RequestInit) => {
  calls.push({ url, init });
  return Response.json(body, { status });
};

test("the gateway sits beside the paired server at /t3po", () => {
  expect(gatewayUrl("https://bob.example.ts.net/" as Origin)).toBe("https://bob.example.ts.net/t3po");
});

test("reads the phrases, and refuses an answer that is not a list of phrases", async () => {
  const calls: Call[] = [];
  expect(await readWake("https://bob/t3po", answering(200, { phrases: ["Hey Jarvis"] }, calls))).toEqual(["Hey Jarvis"]);
  expect(calls[0]!.url).toBe("https://bob/t3po/v1/wake");
  await expect(readWake("https://bob/t3po", answering(200, { phrases: "Jarvis" }))).rejects.toThrow("not a list");
  await expect(readWake("https://bob/t3po", answering(401, { error: "unauthorized" }))).rejects.toThrow("unauthorized");
});

test("writes the whole list and returns what the gateway kept, or its reason", async () => {
  const calls: Call[] = [];
  expect(await writeWake("https://bob/t3po", ["Hey Jarvis", "T-3PO"], answering(200, { phrases: ["Hey Jarvis", "T-3PO"] }, calls))).toEqual(["Hey Jarvis", "T-3PO"]);
  expect(calls[0]!.init?.method).toBe("PUT");
  expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ phrases: ["Hey Jarvis", "T-3PO"] });
  await expect(writeWake("https://bob/t3po", ["Hey"], answering(400, { error: '"Hey" names no one: add a name after it.' }))).rejects.toThrow("names no one");
});
