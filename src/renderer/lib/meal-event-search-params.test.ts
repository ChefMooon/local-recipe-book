import { expect, it } from "vitest";
import {
  MEAL_EVENT_PARAMS,
  parseMealEventSearchParams,
} from "./meal-event-search-params";

it("parses event, view and day and returns null for missing parameters", () => {
  expect(
    parseMealEventSearchParams(
      new URLSearchParams("event=abc&view=list&day=2026-12-04")
    )
  ).toEqual({ eventId: "abc", view: "list", day: "2026-12-04" });
  expect(parseMealEventSearchParams(new URLSearchParams())).toEqual({
    eventId: null,
    view: null,
    day: null,
  });
  expect(MEAL_EVENT_PARAMS).toEqual({
    event: "event",
    view: "view",
    day: "day",
  });
});
