/** Simulated time since H-hour as `H+hh:mm:ss`, or `H+2d 03:04:05` past one day. */
export function formatSimTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const days = Math.floor(total / 86_400);
  const h = Math.floor((total % 86_400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const hms = [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
  return days > 0 ? `H+${days}d ${hms}` : `H+${hms}`;
}

export function formatSpeed(speed: number): string {
  return `${speed.toLocaleString("en-US")}×`;
}
