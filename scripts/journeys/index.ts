// Every journey, by name. `bun scripts/verify.ts list` prints them. Keep the table alphabetical.
import type { Journey } from "../lib/journey.ts";
import { actions } from "./actions.ts";
import { card } from "./card.ts";
import { dayOne, dayOnePocket } from "./day-one.ts";
import { decide } from "./decide.ts";
import { demo } from "./demo.ts";
import { digest, digestDown } from "./digest.ts";
import { history, historyPocket } from "./history.ts";
import { holdOffList, holdOffText } from "./hold-off.ts";
import { machinesMovePocket, machinesMoveSim, machinesPocket, machinesSim } from "./machines.ts";
import { machinesMoveRow } from "./machines-move-row.ts";
import { menus } from "./menus.ts";
import { menusSends, menusSendsList } from "./menus-sends.ts";
import { models } from "./models.ts";
import { modelsTiming } from "./models-timing.ts";
import { notify } from "./notify.ts";
import { next } from "./next.ts";
import { now } from "./now.ts";
import { openEar } from "./open-ear.ts";
import { openEarPocket } from "./open-ear-pocket.ts";
import { pairing } from "./pairing.ts";
import { pairingTailnet, pairingTailnetGlasses } from "./pairing-tailnet.ts";
import { pocket } from "./pocket.ts";
import { pocketDrag } from "./pocket-drag.ts";
import { recorder } from "./recorder.ts";
import { refused } from "./refused.ts";
import { rest } from "./rest.ts";
import { services } from "./services.ts";
import { settleBurst, settlePocket } from "./settle.ts";
import { t3po } from "./t3po.ts";
import { t3poModel } from "./t3po-model.ts";
import { t3poReset } from "./t3po-reset.ts";
import { t3poUndo } from "./t3po-undo.ts";
import { t3poMachines } from "./t3po-machines.ts";
import { reply, thread } from "./thread.ts";
import { voice } from "./voice.ts";
import { voicePick } from "./voice-pick.ts";
import { voiceRevise } from "./voice-revise.ts";
import { voiceT3 } from "./voice-t3.ts";
import { wake } from "./wake.ts";
import { wakeDoor } from "./wake-door.ts";
import { wakePocket } from "./wake-pocket.ts";
import { words } from "./words.ts";
import { wordsRound, wordsRoundDone } from "./words-round.ts";

export const JOURNEYS: Record<string, Journey> = {
  actions,
  card,
  "day-one": dayOne,
  "day-one-pocket": dayOnePocket,
  decide,
  demo,
  digest,
  "digest-down": digestDown,
  history,
  "history-pocket": historyPocket,
  "hold-off": holdOffText,
  "hold-off-list": holdOffList,
  machines: machinesSim,
  "machines-pocket": machinesPocket,
  "machines-move": machinesMoveSim,
  "machines-move-pocket": machinesMovePocket,
  "machines-move-row": machinesMoveRow,
  menus,
  "menus-sends": menusSends,
  "menus-sends-list": menusSendsList,
  models,
  "models-timing": modelsTiming,
  notify,
  next,
  now,
  "open-ear": openEar,
  "open-ear-pocket": openEarPocket,
  pairing,
  "pairing-tailnet": pairingTailnet,
  "pairing-tailnet-glasses": pairingTailnetGlasses,
  pocket,
  "pocket-drag": pocketDrag,
  recorder,
  refused,
  reply,
  rest,
  services,
  settle: settleBurst,
  "settle-pocket": settlePocket,
  t3po,
  "t3po-model": t3poModel,
  "t3po-reset": t3poReset,
  "t3po-undo": t3poUndo,
  "t3po-machines": t3poMachines,
  thread,
  voice,
  "voice-pick": voicePick,
  "voice-revise": voiceRevise,
  "voice-t3": voiceT3,
  wake,
  "wake-door": wakeDoor,
  "wake-pocket": wakePocket,
  words,
  "words-round": wordsRound,
  "words-round-done": wordsRoundDone,
};
