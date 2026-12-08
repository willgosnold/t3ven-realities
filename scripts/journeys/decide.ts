// Questions and approvals: answer a question from its choices, allow a command.
import type { Journey } from "../lib/journey.ts";

export const decide: Journey = {
  feature: "decide",
  scenario: "all",
  async run(j) {
    await j.see(/^1\/\d+ +asked[\s\S]*Squash the two billing migrations/);
    await j.press("click");
    await j.see(/^Answer\nTalk/m);
    await j.choose(/^Answer$/);
    await j.see(/^Squash\nKeep separate\nSay it$/m);
    await j.see(/Squash the two billing/);
    await j.shot("question");
    await j.choose(/^Keep separate$/);
    await j.saw(/Sent/);
    await j.shot("answered-sent");
    await j.server(/runtime-request\.respond on which migration first: \{"squash":"Keep separate"\}/);
    await j.see(/asked for OK[\s\S]*api: migrate staging/);
    await j.press("click");
    await j.choose(/^Open$/);
    await j.see(/migrate staging[\s\S]*pnpm db:migrate --env staging/);
    await j.shot("approval-thread");
    await j.press("click");
    await j.see(/^Allow\nAllow for session\nDeny/m);
    await j.shot("approval-list");
    await j.choose(/^Allow$/);
    await j.server(/runtime-request\.respond on migrate staging: "accept"/);
    await j.see(/staging migrated/, 15_000);
    await j.shot("approved-reply");
  },
};
