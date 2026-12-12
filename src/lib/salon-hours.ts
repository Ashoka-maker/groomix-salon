const salonTimeFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23"
});

export function getSalonDate(date = new Date()) {
  const parts = salonTimeFormatter.formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new Error("Could not determine the salon date.");
  return `${year}-${month}-${day}`;
}

export function isSalonDateClosed(date: string) {
  return new Date(`${date}T12:00:00+05:30`).getUTCDay() === 2;
}

export function isWithinSalonHours(start: Date, durationMinutes: number) {
  if (!Number.isFinite(start.getTime()) || !Number.isInteger(durationMinutes) || durationMinutes < 1) return false;
  const startParts = salonTimeFormatter.formatToParts(start);
  const values = Object.fromEntries(startParts.map(({ type, value }) => [type, value]));
  if (values.weekday === "Tue") return false;

  const startMinutes = Number(values.hour) * 60 + Number(values.minute);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const endParts = salonTimeFormatter.formatToParts(end);
  const endValues = Object.fromEntries(endParts.map(({ type, value }) => [type, value]));
  const sameDate = values.year === endValues.year && values.month === endValues.month && values.day === endValues.day;
  const endMinutes = Number(endValues.hour) * 60 + Number(endValues.minute);
  return sameDate && startMinutes >= 360 && startMinutes < 1260 && endMinutes <= 1260;
}
