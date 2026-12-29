import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { ApiError, toError, UnreachableError } from "../api/errors.ts";
import { DecodeError } from "../audio/player.ts";
import { job } from "../test/fixtures.ts";
import { en } from "./en.ts";
import { failureOf, messageOf } from "./messages.ts";
import { tr } from "./tr.ts";

/** The worker's codes from the contract, and the ones the backend sets itself. */
const REASON_CODES: string[] = [
  ...JSON.parse(
    readFileSync("../contracts/schemas/beat.job.failed.v1.schema.json", "utf8"),
  ).properties.payload.properties.errorCode.enum,
  "WORKER_CRASHED",
  "MESSAGE_REJECTED",
  "TIMED_OUT",
];

describe("answers of the server", () => {
  test("a problem keeps its code and its invalid fields", () => {
    const error = toError(400, {
      status: 400,
      code: "INVALID_REQUEST",
      errors: [{ field: "seed", message: "too big" }],
    });
    expect(error).toMatchObject({
      status: 400,
      code: "INVALID_REQUEST",
      fields: ["seed"],
    });
    expect(messageOf(error, en)).toEqual({
      ...en.problems.INVALID_REQUEST,
      code: "INVALID_REQUEST",
    });
  });

  test.each([502, 503, 504])(
    "an error page of a proxy, %i, means unreachable",
    (status) => {
      expect(toError(status, "<html>")).toBeInstanceOf(UnreachableError);
      expect(messageOf(toError(status, undefined), tr)).toBe(tr.unreachable);
    },
  );

  test("429 has its own text", () => {
    const error = toError(429, { status: 429, code: "TOO_MANY_ACTIVE_JOBS" });
    expect(messageOf(error, en).text).toContain("Wait");
  });

  test("an unknown code is shown, so that it can be found in the log", () => {
    const message = messageOf(new ApiError(500, { code: "NEW_CODE" }), en);
    expect(message).toEqual({ ...en.unknownProblem, code: "NEW_CODE" });
  });
});

test("files that cannot be used", () => {
  expect(messageOf(new DecodeError(), en)).toBe(en.decodeFailed);
});

describe("failed jobs", () => {
  test.each(REASON_CODES)("%s has a text in both languages", (code) => {
    expect(en.failures[code]?.text).toBeTruthy();
    expect(tr.failures[code]?.text).toBeTruthy();
  });

  test("the next try repeats the seed only when the song was not the reason", () => {
    const failed = (code: string) =>
      failureOf(job({ state: "FAILED", error: { code, message: "" } }), en);
    expect(failed("STORAGE_FAILED").sameSeed).toBe(true);
    expect(failed("WORKER_CRASHED").sameSeed).toBe(false);
    expect(failed("SOMETHING_NEW")).toMatchObject({
      code: "SOMETHING_NEW",
      sameSeed: true,
    });
  });
});

test("every layer and sound that a style offers has a name in both languages", () => {
  const files = readdirSync("../styles").filter((name) =>
    name.endsWith(".yaml"),
  );
  const modes = files.flatMap(
    (name) =>
      readFileSync(`../styles/${name}`, "utf8").match(/mode: \w+/g) ?? [],
  );
  for (const mode of modes)
    for (const texts of [en, tr])
      expect(texts.modes[mode.slice(6)], mode).toBeTruthy();
  const lines = files.flatMap((name) => {
    const block =
      readFileSync(`../styles/${name}`, "utf8").match(
        /^choices:\r?\n((?: +.+\r?\n)+)/m,
      )?.[1] ?? "";
    return [...block.matchAll(/^ +"?(\w+)"?: \[(.+)\]/gm)];
  });
  expect(lines.length).toBeGreaterThanOrEqual(20);
  for (const [, layer, sounds] of lines) {
    for (const texts of [en, tr]) {
      expect(texts.layerNames[layer], layer).toBeTruthy();
      const names = layer === "rhythm" ? texts.rhythmNames : texts.soundNames;
      for (const sound of sounds.split(", "))
        expect(names[sound], sound).toBeTruthy();
    }
  }
});

test("both languages have the same codes", () => {
  expect(Object.keys(tr.problems)).toEqual(Object.keys(en.problems));
  expect(Object.keys(tr.failures)).toEqual(Object.keys(en.failures));
  expect(Object.keys(tr.sectionNames)).toEqual(Object.keys(en.sectionNames));
});
