/** Milliseconds of processor time of this process. Other programs of a busy computer do not add to it. */
export function cpuTime(): number {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}
