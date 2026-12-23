/** A binary min-heap of lattice states by their estimated cost. */
export class Heap {
  // Two plain arrays, not one of pairs: the searches push and pop millions of states.
  private readonly states: number[] = [];
  private readonly costs: number[] = [];
  push(i: number, f: number) {
    const { states, costs } = this;
    let k = states.length;
    states.push(i);
    costs.push(f);
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (costs[p] <= f) break;
      states[k] = states[p];
      costs[k] = costs[p];
      k = p;
    }
    states[k] = i;
    costs[k] = f;
  }
  pop(): number | undefined {
    const { states, costs } = this,
      n = states.length - 1;
    if (n < 0) return undefined;
    const top = states[0],
      last = states.pop()!,
      cost = costs.pop()!;
    if (n) {
      let k = 0;
      for (;;) {
        // The lesser child, the left one where they are even.
        let m = 2 * k + 1;
        if (m >= n) break;
        if (m + 1 < n && costs[m + 1] < costs[m]) m++;
        if (costs[m] >= cost) break;
        states[k] = states[m];
        costs[k] = costs[m];
        k = m;
      }
      states[k] = last;
      costs[k] = cost;
    }
    return top;
  }
}
