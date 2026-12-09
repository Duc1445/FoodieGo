export const PRESENT_MS = 30000;
export const isPresent = (hash, now = Date.now()) => {
  const ts = Number(hash?.ts);
  return Number.isFinite(ts) && ts > 0 && now - ts <= PRESENT_MS;
};
