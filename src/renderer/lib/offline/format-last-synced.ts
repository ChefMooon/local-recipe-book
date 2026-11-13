export function formatLastSynced(
  timestamp: number | null,
  now = new Date()
): string {
  if (timestamp === null) return "an earlier session";

  const date = new Date(timestamp);
  const time = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfDate = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate()
  );
  const dayOffset = Math.round(
    (startOfToday.getTime() - startOfDate.getTime()) / 86_400_000
  );

  if (dayOffset === 0) return `today ${time}`;
  if (dayOffset === 1) return `yesterday ${time}`;
  const dateTime = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
  return dateTime;
}
