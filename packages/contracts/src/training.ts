// Shared by the training fixture's Table, Card and duration editor.
export function trainingExcess(seconds: number) {
  return Math.max(0, seconds - 8 * 3600)
}
