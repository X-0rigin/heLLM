// Filter an envelope's conversation down to a user-selected subset of message
// indices, preserving order. First stage of the pre-injection pipeline:
//
//   envelope → filterBySelected → adapter.render
//
// selectedIndices:
//   null / undefined → envelope unchanged (no selection in effect)
//   []               → conversation = [] (explicit clear)
//   [0, 2, …]        → keep only those indices, in original order
//
// Always returns a deep copy so callers cannot mutate the envelope a UI holds
// across repeated transfers.

export function filterBySelected(envelope, selectedIndices) {
  const copy = structuredClone(envelope);
  if (selectedIndices === null || selectedIndices === undefined) return copy;
  const set = new Set(selectedIndices);
  copy.conversation = (copy.conversation ?? []).filter((_, i) => set.has(i));
  return copy;
}
