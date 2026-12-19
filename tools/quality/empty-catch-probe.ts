export function emptyCatchProbe(input: string): void {
  try {
    JSON.parse(input);
  } catch {}
}
