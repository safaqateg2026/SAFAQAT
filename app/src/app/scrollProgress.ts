export function scrollProgress(offset: number, scrollHeight: number, viewportHeight: number): number {
  const available = scrollHeight - viewportHeight;
  if (available <= 0 || offset <= 0) return 0;
  // Browser scroll offsets can be fractional even when the heights are integers.
  return available - offset <= 1 ? 1 : offset / available;
}
