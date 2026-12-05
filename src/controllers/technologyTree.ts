import { useTechnologyTreeState } from "../store/technologyTreeState";
import { closeDialogs, openDialog } from "../ui/dialogs/dialogService";

/** Opens the technology tree, optionally colored for a State and focused on a technology. */
export function openTechnologyTree(input: { stateId?: number | null; technologyId?: string | null } = {}): void {
  useTechnologyTreeState.getState().request(input);
  closeDialogs("#technologyTree, .stable");
  openDialog("technologyTree", {
    title: "Technology Tree"
  });
}
