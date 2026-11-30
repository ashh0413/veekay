function parseVeekayMillimetres(raw) {
  if (typeof raw !== "string" || raw.trim() !== raw) return null;
  if (!/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/.test(raw)) return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > 100000) return null;
  return { text: raw, value };
}
