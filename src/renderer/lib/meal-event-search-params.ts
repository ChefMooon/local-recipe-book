export const MEAL_EVENT_PARAMS = {
  event: "event",
  view: "view",
  day: "day",
} as const;

export function parseMealEventSearchParams(params: URLSearchParams) {
  return {
    eventId: params.get(MEAL_EVENT_PARAMS.event),
    view: params.get(MEAL_EVENT_PARAMS.view),
    day: params.get(MEAL_EVENT_PARAMS.day),
  };
}
