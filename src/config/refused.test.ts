import { expect, test } from "bun:test";
import { allowRefused, readRefused } from "./refused.ts";
import type { Origin } from "./session.ts";

const BOB = "https://bob.example" as Origin;

/** bob's pocket and notifier, each with its own list, as the phone reads them. */
function bob(lists: Record<string, { origin: string; count: number; lastAt: number }[] | number>) {
  const posted: string[] = [];
  const fetchFn = async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    if (init?.method === "POST") {
      posted.push(`${url.pathname} ${url.searchParams.get("allow")}`);
      return Response.json({ refused: [] }, { status: url.pathname.startsWith("/even") ? 401 : 200 });
    }
    const list = lists[url.pathname];
    return typeof list === "number" ? new Response("", { status: list }) : Response.json({ refused: list ?? [] });
  };
  return { fetchFn, posted };
}

test("one row per origin, from either service, newest first, with the counts added and who refused it", async () => {
  const { fetchFn } = bob({
    "/t3ven/v1/refused": [{ origin: "https://even.example", count: 2, lastAt: 100 }],
    "/even/v1/refused": [
      { origin: "https://even.example", count: 3, lastAt: 300 },
      { origin: "https://other.example", count: 1, lastAt: 200 },
    ],
  });
  expect(await readRefused(BOB, fetchFn)).toEqual([
    { origin: "https://even.example", count: 5, lastAt: 300, by: ["pairing", "alerts"] },
    { origin: "https://other.example", count: 1, lastAt: 200, by: ["alerts"] },
  ]);
});

test("a service that is down, older or answers nonsense adds nothing", async () => {
  const { fetchFn } = bob({ "/t3ven/v1/refused": 404, "/even/v1/refused": [{ origin: 7, count: "x" } as never] });
  expect(await readRefused(BOB, fetchFn)).toEqual([]);
});

test("allowing asks a service that refused it, and says when bob would not", async () => {
  const pairing = bob({});
  await allowRefused(BOB, { origin: "https://even.example", count: 1, lastAt: 1, by: ["pairing", "alerts"] }, pairing.fetchFn);
  expect(pairing.posted).toEqual(["/t3ven/v1/refused https://even.example"]);
  const alerts = bob({});
  await expect(allowRefused(BOB, { origin: "https://even.example", count: 1, lastAt: 1, by: ["alerts"] }, alerts.fetchFn)).rejects.toThrow();
});
