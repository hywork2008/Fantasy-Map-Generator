import { closeDialogs, openDialog } from "../ui/dialogs/dialogService";

export function openTechnologyTree(): void {
  closeDialogs("#technologyTree, .stable");
  openDialog("technologyTree", {
    title: "Technology Tree"
  });
}
