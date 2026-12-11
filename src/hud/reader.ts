// The Thread screen's reader: where it stands in a thread's conversation, and where one swipe
// takes it. Pure. The screen supplies the entries and counts their pages.

/** Where the reader stands. */
export type Spot =
  /** The latest: the ticker while the thread works, else its newest reply, on `page`. */
  | { kind: "latest"; replyId: string; page: number }
  /** An older entry, held by its id, so nothing that lands moves it. */
  | { kind: "entry"; id: string; page: number }
  /** Before entry `before` (null: before the latest), where earlier entries load, or the thread starts. */
  | { kind: "edge"; before: string | null };

/** What the reader steps through. */
export interface Shelf {
  /** The entries before the latest, oldest first. */
  ids: readonly string[];
  /** The reply the latest shows, empty for none. A new one starts at its first page. */
  replyId: string;
  /** How many pages entry `id` takes; null: the latest. */
  pages(id: string | null): number;
}

export type Direction = "on" | "back";

const latest = (shelf: Shelf, page = 0): Spot => ({ kind: "latest", replyId: shelf.replyId, page });
const first = (id: string): Spot => ({ kind: "entry", id, page: 0 });
const clamp = (page: number, pages: number) => Math.max(0, Math.min(page, pages - 1));

/**
 * The spot as the shelf stands now. An entry stays put by id, and an edge becomes the entry that
 * landed before it. A spot whose entry is gone, or a latest whose reply changed, goes to the
 * latest's first page.
 */
export function place(spot: Spot | undefined, shelf: Shelf): Spot {
  if (!spot) return latest(shelf);
  switch (spot.kind) {
    case "latest":
      return spot.replyId === shelf.replyId ? latest(shelf, clamp(spot.page, shelf.pages(null))) : latest(shelf);
    case "entry":
      return shelf.ids.includes(spot.id) ? { ...spot, page: clamp(spot.page, shelf.pages(spot.id)) } : latest(shelf);
    case "edge": {
      const i = spot.before === null ? shelf.ids.length : shelf.ids.indexOf(spot.before);
      if (i < 0) return latest(shelf);
      return i > 0 ? first(shelf.ids[i - 1]!) : spot;
    }
  }
}

/**
 * One swipe. On pages forward through the entry, then opens the next newer one, then the latest,
 * where it stops. Back pages back through the entry, then opens the one before it on its first
 * page, so going back costs one swipe per entry. Past the oldest it reaches the edge, and stays.
 */
export function step(spot: Spot | undefined, dir: Direction, shelf: Shelf): Spot {
  const at = place(spot, shelf);
  if (at.kind === "edge") return dir === "back" ? at : at.before === null ? latest(shelf) : first(at.before);
  const id = at.kind === "entry" ? at.id : null;
  const i = id === null ? shelf.ids.length : shelf.ids.indexOf(id);
  if (dir === "on") {
    if (at.page < shelf.pages(id) - 1) return { ...at, page: at.page + 1 };
    if (id === null) return at;
    return i + 1 < shelf.ids.length ? first(shelf.ids[i + 1]!) : latest(shelf);
  }
  if (at.page > 0) return { ...at, page: at.page - 1 };
  return i > 0 ? first(shelf.ids[i - 1]!) : { kind: "edge", before: id };
}

/** How many entries lie between the spot and the oldest held: 0 on the oldest or the edge, null on the latest. */
export function depth(spot: Spot | undefined, ids: readonly string[]): number | null {
  if (spot?.kind === "edge") {
    const i = spot.before === null ? ids.length : ids.indexOf(spot.before);
    return i < 0 ? null : Math.max(0, i - 1);
  }
  if (spot?.kind !== "entry") return null;
  const i = ids.indexOf(spot.id);
  return i < 0 ? null : i;
}
