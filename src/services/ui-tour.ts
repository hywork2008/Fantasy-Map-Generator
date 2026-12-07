import { driver } from "driver.js";
import i18n from "@/i18n";
import { closeDialogs } from "@/ui/dialogs/dialogService";
import "driver.js/dist/driver.css";
import { editWorld } from "@/controllers/world-configurator";
import { viewStateStore } from "@/store";
import { EditorBus } from "@/utils/editorBus";

const byId = (id: string) => document.getElementById(id);

class UITourModule {
  start(): void {
    this.closeOptionsPanel();

    const tour = driver({
      showProgress: true,
      nextBtnText: i18n.t("messages.uiTour.buttons.next"),
      prevBtnText: i18n.t("messages.uiTour.buttons.previous"),
      doneBtnText: i18n.t("messages.uiTour.buttons.done"),
      // driver.js fills {{current}} and {{total}} itself, so they are given back as written.
      progressText: i18n.t("messages.uiTour.buttons.progress", { current: "{{current}}", total: "{{total}}" }),
      allowClose: true,
      popoverClass: "fmg-tour",
      overlayColor: "rgb(0,0,0)",
      overlayOpacity: 0.75,
      stagePadding: 4,
      stageRadius: 4,
      onPopoverRender: popover => {
        Object.assign(popover.wrapper.style, {
          backgroundColor: "#ffffff",
          color: "#000000",
          border: "1px solid #cccccc",
          fontFamily: "Georgia, serif"
        });
        popover.title.style.color = "#000000";
        popover.title.style.borderBottomColor = "#cccccc";
        popover.progress.style.color = "#666666";
        popover.closeButton.style.color = "#000000";
        for (const btn of [popover.previousButton, popover.nextButton]) {
          Object.assign(btn.style, {
            backgroundColor: "#f0f0f0",
            border: "1px solid #cccccc",
            color: "#000000"
          });
        }
      },
      onDestroyStarted: () => {
        document.removeEventListener("keydown", handleKeydown);
        this.hideHeightmapCustomizationPanel();
        closeDialogs();
        tour.destroy();
        this.closeOptionsPanel();
      },
      steps: [
        {
          element: "#map",
          popover: {
            title: i18n.t("messages.uiTour.welcomeToFantasyMapGenerator.title"),
            description: i18n.t("messages.uiTour.welcomeToFantasyMapGenerator.description"),
            side: "top",
            align: "center"
          }
        },
        {
          element: "#map",
          popover: {
            title: i18n.t("messages.uiTour.navigateTheMap.title"),
            description: i18n.t("messages.uiTour.navigateTheMap.description"),
            onNextClick: () => {
              document.body.classList.add("tour-free-roam");
              tour.moveNext();
            }
          }
        },
        {
          element: "#tooltip",
          onHighlightStarted: () => {
            document.body.classList.add("tour-free-roam");
          },
          popover: {
            title: i18n.t("messages.uiTour.hoverTooltips.title"),
            description: i18n.t("messages.uiTour.hoverTooltips.description"),
            side: "top",
            align: "center"
          }
        },
        {
          element: "#optionsHide",
          onHighlightStarted: () => {
            document.body.classList.remove("tour-free-roam");
            this.closeOptionsPanel();
          },
          popover: {
            title: i18n.t("messages.uiTour.openTheOptionsMenu.title"),
            description: i18n.t("messages.uiTour.openTheOptionsMenu.description"),
            side: "right",
            onNextClick: () => {
              this.openOptionsPanel();
              tour.moveNext();
            }
          }
        },

        // ── Layers tab ──────────────────────────────────────────────────────────
        {
          element: "#layersTab",
          onHighlightStarted: () => {
            this.clickTab("layersTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.layersTab.title"),
            description: i18n.t("messages.uiTour.layersTab.description"),
            side: "bottom"
          }
        },
        {
          element: "#layersPreset",
          onHighlightStarted: () => {
            this.clickTab("layersTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.layerPresets.title"),
            description: i18n.t("messages.uiTour.layerPresets.description"),
            side: "bottom"
          }
        },
        {
          element: "#mapLayers",
          onHighlightStarted: () => {
            this.clickTab("layersTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.toggleIndividualLayers.title"),
            description: i18n.t("messages.uiTour.toggleIndividualLayers.description"),
            side: "right"
          }
        },

        // ── Style tab ────────────────────────────────────────────────────────────
        {
          element: "#styleTab",
          onHighlightStarted: () => {
            this.clickTab("styleTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.styleTab.title"),
            description: i18n.t("messages.uiTour.styleTab.description"),
            side: "bottom"
          }
        },
        {
          element: "#stylePreset",
          onHighlightStarted: () => {
            this.clickTab("styleTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.stylePresets.title"),
            description: i18n.t("messages.uiTour.stylePresets.description"),
            side: "bottom"
          }
        },
        {
          element: "#styleElementSelect",
          onHighlightStarted: () => {
            this.clickTab("styleTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.individualStyleSettings.title"),
            description: i18n.t("messages.uiTour.individualStyleSettings.description"),
            side: "bottom"
          }
        },

        // ── Options tab ──────────────────────────────────────────────────────────
        {
          element: "#optionsTab",
          onHighlightStarted: () => {
            this.clickTab("optionsTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.optionsTab.title"),
            description: i18n.t("messages.uiTour.optionsTab.description"),
            side: "bottom"
          }
        },
        {
          element: "#optionsTabContent",
          onHighlightStarted: () => {
            this.clickTab("optionsTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.generationOptions.title"),
            description: i18n.t("messages.uiTour.generationOptions.description"),
            side: "right"
          }
        },
        {
          element: "#configureWorldButton",
          onHighlightStarted: () => {
            closeDialogs();
            this.clickTab("optionsTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.configureWorld.title"),
            description: i18n.t("messages.uiTour.configureWorld.description"),
            side: "right",
            onNextClick: () => {
              tour.moveNext();
            }
          }
        },
        {
          element: "#worldConfiguratorContainer",
          disableActiveInteraction: false,
          onHighlightStarted: () => {
            editWorld();
          },
          popover: {
            title: i18n.t("messages.uiTour.worldConfigurator.title"),
            description: i18n.t("messages.uiTour.worldConfigurator.description"),
            side: "right",
            onNextClick: () => {
              closeDialogs();
              this.clickTab("toolsTab");
              tour.moveNext();
            }
          }
        },

        // ── Tools tab ────────────────────────────────────────────────────────────
        {
          element: "#toolsTab",
          onHighlightStarted: () => {
            this.clickTab("toolsTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.toolsTab.title"),
            description: i18n.t("messages.uiTour.toolsTab.description"),
            side: "bottom"
          }
        },
        {
          element: "#editHeightmapButton",
          onHighlightStarted: () => {
            this.clickTab("toolsTab");
            this.hideHeightmapCustomizationPanel();
          },
          popover: {
            title: i18n.t("messages.uiTour.editTheHeightmap.title"),
            description: i18n.t("messages.uiTour.editTheHeightmap.description"),
            side: "right",
            onNextClick: () => {
              tour.moveNext();
            }
          }
        },
        {
          element: "#customizationMenu",
          disableActiveInteraction: false,
          onHighlightStarted: () => {
            this.showHeightmapCustomizationPanel();
          },
          onDeselected: () => {
            this.hideHeightmapCustomizationPanel();
          },
          popover: {
            title: i18n.t("messages.uiTour.heightmapEditor.title"),
            description: i18n.t("messages.uiTour.heightmapEditor.description"),
            side: "right"
          }
        },

        // ── About tab ────────────────────────────────────────────────────────────
        {
          element: "#aboutTab",
          onHighlightStarted: () => {
            this.clickTab("aboutTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.aboutTab.title"),
            description: i18n.t("messages.uiTour.aboutTab.description"),
            side: "bottom"
          }
        },
        {
          element: "#aboutContent",
          onHighlightStarted: () => {
            this.clickTab("aboutTab");
          },
          popover: {
            title: i18n.t("messages.uiTour.aboutResources.title"),
            description: i18n.t("messages.uiTour.aboutResources.description"),
            side: "right"
          }
        },

        // ── Export / Save / Load ─────────────────────────────────────────────────
        {
          element: "#exportButton",
          onHighlightStarted: () => {
            closeDialogs();
          },
          popover: {
            title: i18n.t("messages.uiTour.export.title"),
            description: i18n.t("messages.uiTour.export.description"),
            side: "top",
            onNextClick: () => {
              tour.moveNext();
            }
          }
        },
        {
          element: "#exportMapData",
          disableActiveInteraction: false,
          onHighlightStarted: () => {
            EditorBus.showExportPane();
          },
          popover: {
            title: i18n.t("messages.uiTour.exportOptions.title"),
            description: i18n.t("messages.uiTour.exportOptions.description"),
            side: "top",
            onNextClick: () => {
              closeDialogs();
              tour.moveNext();
            }
          }
        },
        {
          element: "#saveButton",
          popover: {
            title: i18n.t("messages.uiTour.saveAndLoadMaps.title"),
            description: i18n.t("messages.uiTour.saveAndLoadMaps.description"),
            side: "top",
            onNextClick: () => {
              tour.destroy();
              this.closeOptionsPanel();
            }
          }
        }
      ]
    });

    function isEditableTarget(target: EventTarget | null): boolean {
      if (!(target instanceof HTMLElement)) return false;
      if (target.isContentEditable) return true;
      return !!target.closest("input, textarea, select, [contenteditable], [contenteditable='plaintext-only']");
    }

    function handleKeydown(e: KeyboardEvent): void {
      if (!tour.isActive() || isEditableTarget(e.target)) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        document.querySelector<HTMLElement>(".driver-popover-next-btn")?.click();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        document.querySelector<HTMLElement>(".driver-popover-prev-btn")?.click();
      }
    }

    document.addEventListener("keydown", handleKeydown);
    tour.drive();
  }

  private clickTab(tabId: string): void {
    byId(tabId)?.click();
  }

  private openOptionsPanel(): void {
    if (!viewStateStore.getState().isMenuOpen) {
      byId("optionsHide")?.click();
    }
  }

  private closeOptionsPanel(): void {
    if (viewStateStore.getState().isMenuOpen) {
      byId("optionsHide")?.click();
    }
  }

  private showHeightmapCustomizationPanel(): void {
    document.dispatchEvent(new CustomEvent("react-enter-heightmap-edit"));
  }

  private hideHeightmapCustomizationPanel(): void {
    document.dispatchEvent(new CustomEvent("react-exit-heightmap-edit"));
  }
}

export type { UITourModule };
export const UITour = new UITourModule();
