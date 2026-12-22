/** A number naming an object for as long as it lives, so a fingerprint can tell a replaced array from the same one. */
const objectIds = new WeakMap<object, number>();
let nextObjectId = 1;

export function objectId(value: object | undefined | null): number {
  if (!value) return 0;
  let id = objectIds.get(value);
  if (id === undefined) {
    id = nextObjectId++;
    objectIds.set(value, id);
  }
  return id;
}
