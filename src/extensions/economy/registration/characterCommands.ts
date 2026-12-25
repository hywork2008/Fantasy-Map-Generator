import type { SimulationExtensionAPI } from "@/types/extension-api";
import {
  applyCharacterToConstructionJob,
  cancelConstructionApplication,
  resignConstructionJob
} from "../generators/constructionHire";
import { applyCharacterToEscortJob, cancelEscortApplication, resignEscortJob } from "../generators/escortHire";
import { buyOutfitterPiece } from "../generators/outfitterShop";
import { executePlayerMarketTrade } from "../generators/playerCommerce";
import { cancelInstructMission, startCopyNotes, startInstructMission } from "../generators/technologyInstruct";
import { fuelTrial, fundWorkshop, hireResearchers } from "../generators/technologyPatronage";
import {
  applyCharacterToResearchJob,
  cancelResearchApplication,
  type ResearchPlayerHireRole,
  resignResearchJob
} from "../generators/technologyResearchHire";
import { applyCharacterToCullJob, cancelCullApplication, resignCullJob } from "../generators/threatCullHire";
import { ECONOMY_EXTENSION_ID } from "./extensionEvents";
import { isOutfitterBuyRequest, isPlayerMarketTradeRequest } from "./payloads";

/** The player character's jobs, patronage and trade. Returns what removes each. */
export function registerCharacterCommands(api: SimulationExtensionAPI): (() => void)[] {
  return [
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyConstruction",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to apply for construction work");
        }
        const payload = value as { characterId?: number; burgId?: number; role?: "mason" | "carpenter" } | undefined;
        if (!payload?.characterId || !payload?.burgId) {
          throw new Error("jobs.applyConstruction requires { characterId, burgId }");
        }
        const result = applyCharacterToConstructionJob({
          characterId: payload.characterId,
          burgId: payload.burgId,
          role: payload.role
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignConstruction",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to resign construction work");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.resignConstruction requires { characterId }");
        const result = resignConstructionJob(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelConstructionApplication",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to cancel a construction application");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.cancelConstructionApplication requires { characterId }");
        const result = cancelConstructionApplication(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyCull",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to apply for cull work");
        }
        const payload = value as { characterId?: number; postingId?: number } | undefined;
        if (!payload?.characterId || !payload?.postingId) {
          throw new Error("jobs.applyCull requires { characterId, postingId }");
        }
        const result = applyCharacterToCullJob({
          characterId: payload.characterId,
          postingId: payload.postingId
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignCull",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to resign cull work");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.resignCull requires { characterId }");
        const result = resignCullJob(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelCullApplication",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to cancel a cull application");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.cancelCullApplication requires { characterId }");
        const result = cancelCullApplication(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyEscort",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to apply for escort work");
        }
        const payload = value as { characterId?: number; postingId?: number } | undefined;
        if (!payload?.characterId || !payload?.postingId) {
          throw new Error("jobs.applyEscort requires { characterId, postingId }");
        }
        const result = applyCharacterToEscortJob({
          characterId: payload.characterId,
          postingId: payload.postingId
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignEscort",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to resign escort work");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.resignEscort requires { characterId }");
        const result = resignEscortJob(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelEscortApplication",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to cancel an escort application");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.cancelEscortApplication requires { characterId }");
        const result = cancelEscortApplication(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.applyResearch",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to apply for research work");
        }
        const payload = value as
          | { characterId?: number; burgId?: number; role?: ResearchPlayerHireRole; mineOperationId?: number }
          | undefined;
        if (!payload?.characterId || !payload?.burgId || !payload?.role) {
          throw new Error("jobs.applyResearch requires { characterId, burgId, role }");
        }
        const result = applyCharacterToResearchJob({
          characterId: payload.characterId,
          burgId: payload.burgId,
          role: payload.role,
          mineOperationId: payload.mineOperationId
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.resignResearch",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to resign research work");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.resignResearch requires { characterId }");
        const result = resignResearchJob(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelResearchApplication",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to cancel a research application");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.cancelResearchApplication requires { characterId }");
        const result = cancelResearchApplication(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.instruct",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to teach");
        }
        const payload = value as { characterId?: number; burgId?: number; technologyIds?: string[] } | undefined;
        if (!payload?.characterId || !payload?.burgId || !payload.technologyIds) {
          throw new Error("jobs.instruct requires { characterId, burgId, technologyIds }");
        }
        const result = startInstructMission({
          characterId: payload.characterId,
          burgId: payload.burgId,
          technologyIds: payload.technologyIds
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.cancelInstruct",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to cancel teaching");
        }
        const payload = value as { characterId?: number } | undefined;
        if (!payload?.characterId) throw new Error("jobs.cancelInstruct requires { characterId }");
        const result = cancelInstructMission(payload.characterId);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "jobs.copyNotes",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to copy notes");
        }
        const payload = value as { characterId?: number; burgId?: number; technologyId?: string } | undefined;
        if (!payload?.characterId || !payload?.burgId || !payload.technologyId) {
          throw new Error("jobs.copyNotes requires { characterId, burgId, technologyId }");
        }
        const result = startCopyNotes({
          characterId: payload.characterId,
          burgId: payload.burgId,
          technologyId: payload.technologyId
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "patronage.fundWorkshop",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to fund a workshop");
        }
        const payload = value as { characterId?: number; burgId?: number; amount?: number } | undefined;
        if (!payload?.characterId || !payload?.burgId) {
          throw new Error("patronage.fundWorkshop requires { characterId, burgId }");
        }
        const result = fundWorkshop({
          characterId: payload.characterId,
          burgId: payload.burgId,
          amount: payload.amount
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "patronage.hireResearchers",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to hire researchers");
        }
        const payload = value as { characterId?: number; burgId?: number; count?: number } | undefined;
        if (!payload?.characterId || !payload?.burgId) {
          throw new Error("patronage.hireResearchers requires { characterId, burgId }");
        }
        const result = hireResearchers({
          characterId: payload.characterId,
          burgId: payload.burgId,
          count: payload.count
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "patronage.fuelTrial",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to fuel a trial");
        }
        const payload = value as { characterId?: number; mineOperationId?: number } | undefined;
        if (!payload?.characterId || !payload?.mineOperationId) {
          throw new Error("patronage.fuelTrial requires { characterId, mineOperationId }");
        }
        const result = fuelTrial({
          characterId: payload.characterId,
          mineOperationId: payload.mineOperationId
        });
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "commerce.trade",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to trade goods");
        }
        if (!isPlayerMarketTradeRequest(value)) {
          throw new Error("commerce.trade requires { characterId, goodId, units, direction }");
        }
        const result = executePlayerMarketTrade(value);
        return { changed: result.ok, result };
      }
    }),
    api.registerExtensionCommand({
      extensionId: ECONOMY_EXTENSION_ID,
      name: "outfitter.buy",
      execute: value => {
        if (!api.isExtensionEnabled(ECONOMY_EXTENSION_ID)) {
          throw new Error("Economy must be enabled to buy from the outfitter");
        }
        if (!isOutfitterBuyRequest(value)) {
          throw new Error("outfitter.buy requires { characterId, pieceId, count }");
        }
        const result = buyOutfitterPiece(value.characterId, value.pieceId, value.count);
        return { changed: result.ok, result };
      }
    })
  ];
}
