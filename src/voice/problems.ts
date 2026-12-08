// Why talking did not work, in the operator's words. The glasses and the phone page say the same.
import type { TranscriberErrorKind } from "./transcriber.ts";

export type VoiceProblem = "failed" | "mic" | "no-ear" | "refused" | "silent" | "unreachable";

/** What went wrong and what to do, ASCII, a line or two on the glasses. */
export const PROBLEM_TEXT: Record<VoiceProblem, string> = {
  failed: "The ear failed.\nTap to try again.",
  mic: "The mic did not open.\nTap to try again.",
  "no-ear": "No ear. Set it up on your phone.",
  refused: "The ear refused the secret.\nEnter it again on your phone.",
  silent: "The ear stopped answering.\nTap to try again.",
  unreachable: "Can't reach the ear.\nCheck it runs, and its address on your phone.",
};

export const problemOf = (kind: Exclude<TranscriberErrorKind, "cancelled">): VoiceProblem =>
  kind === "unauthorized" ? "refused" : kind;

/** The same, on the phone page, where the operator can fix it. */
export const PROBLEM_PHONE: Record<VoiceProblem, string> = {
  failed: "The ear could not write down what was said. Check its log, then try again.",
  mic: "The glasses mic did not open. Try again, and restart the glasses app if it keeps failing.",
  "no-ear": "The glasses tried to listen, but no ear is set up. Set it up here.",
  refused: "The ear refused the secret. Enter the secret again.",
  silent: "The ear stopped answering. Check that it is running.",
  unreachable: "Can't reach the ear. Check that it is running and that the address is right.",
};
