export function formatAlgiersDate(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Algiers',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const values = Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  );

  return `${values.day} ${values.month} ${values.hour}h`;
}
