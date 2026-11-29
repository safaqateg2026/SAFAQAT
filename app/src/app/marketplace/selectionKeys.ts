export function nextOption(key: string, active: number, length: number): number | null {
  if (length < 1) return null;
  switch (key) {
    case "ArrowDown": return (active + 1) % length;
    case "ArrowUp": return (active + length - 1) % length;
    case "Home": return 0;
    case "End": return length - 1;
    default: return null;
  }
}
