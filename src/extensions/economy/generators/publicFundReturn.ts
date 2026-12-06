/**
 * Where public money held outside the accounts (contract escrow, an expedition's outlay) goes back
 * to when its holder lets it go (docs/plan/economy/orphaned-asset-attribution.md §3.3, §4 item 1).
 */
import { getWorldContext } from "@/extensions/economy/economyContext";
import { postBurgCash, postExternal, postStateCash } from "./accounts";

/**
 * Pays `amount` to the issuing state's treasury. When that state is gone, pays the state that now
 * rules `burgId` (the posting town or home port), or the town itself when it is free (state 0).
 * With neither left, the money leaves the world through `external` under the same channel.
 * Returns the receiving state's id, 0 for a free town, or null when posted as external.
 */
export function returnPublicFunds(stateId: number, burgId: number, amount: number, channel: string): number | null {
  if (!(amount > 0)) return null;
  const { pack } = getWorldContext();
  const issuer = pack.states?.[stateId];
  if (issuer?.i && !issuer.removed) {
    postStateCash(issuer, amount, channel);
    return issuer.i;
  }
  const burg = pack.burgs?.[burgId];
  if (burg?.i && !burg.removed) {
    const ruler = burg.state ? pack.states?.[burg.state] : undefined;
    if (ruler?.i && !ruler.removed) {
      postStateCash(ruler, amount, channel);
      return ruler.i;
    }
    if (!burg.state) {
      postBurgCash(burg, amount, channel);
      return 0;
    }
  }
  postExternal(amount, channel);
  return null;
}
