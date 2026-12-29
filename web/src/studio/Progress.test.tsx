import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { en } from "../i18n/en.ts";
import { job } from "../test/fixtures.ts";
import { Progress } from "./Progress.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const wait = (seconds: number) =>
  act(() => vi.advanceTimersByTime(seconds * 1000));

test("explains a long wait in the queue, and starts to count again in the next state", () => {
  const { rerender } = render(<Progress job={job({ attempt: 0 })} connected />);
  wait(29);
  expect(screen.queryByText(en.slow)).toBeNull();
  wait(2);
  expect(screen.getByText(en.slow)).toBeInTheDocument();

  rerender(<Progress job={job({ state: "RENDERING" })} connected />);
  expect(screen.getByText(en.states.RENDERING)).toBeInTheDocument();
  expect(screen.queryByText(en.slow)).toBeNull();
});

test("says that the loop can be heard while the song is rendered", () => {
  const artifacts = [
    { type: "loop" as const, url: "/loop", contentType: "audio/wav" },
  ];
  render(<Progress job={job({ state: "RENDERING", artifacts })} connected />);
  expect(screen.getByText(en.previewReady)).toBeInTheDocument();
});

test("says that the connection is lost and that an earlier attempt did not finish", () => {
  render(
    <Progress
      job={job({ state: "GENERATING", attempt: 2 })}
      connected={false}
    />,
  );
  expect(screen.getByText(en.reconnecting)).toBeInTheDocument();
  expect(screen.getByText(en.attempt(2))).toBeInTheDocument();
});
