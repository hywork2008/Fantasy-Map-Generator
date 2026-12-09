import { supernaturalAttackForceMultiplier } from "@/extensions/characters/arcane";
import { getWarPreference } from "@/extensions/characters/characterMotivation";
import { getWarDriveModifiers } from "@/extensions/characters/characterSimulationHooks";
import {
  analyzeFrontiers,
  analyzeSeaFrontiers,
  appServices,
  buildSeaRouteGraph,
  findSeaRouteDistance,
  mapSetting,
  mergeFrontiers,
  type StrategicGoal,
  simulationContext
} from "@/extensions/hostCore";
import type { Burg, State } from "@/extensions/hostTypes";
import { mayAdvanceAutonomousConflict, mayAdvanceConflict } from "@/extensions/nobility/conflictDirector";
import { getRulerId, getWorldContext } from "@/extensions/nobility/nobilityContext";
import { getWarGoalPatience } from "@/simulation/warStatusSettings";
import { BattleResolutionGenerator } from "./battle-resolution";
import {
  calculateEffectiveSiegePower,
  commanderPowerMultiplier,
  estimateLocalDefendingForce,
  fortificationAttackRatio,
  isBurgFortified,
  regimentReinforcementRadius
} from "./localDefense";

/** Clears the march orders of the regiments counted toward a goal that was given up. */
function releaseGoalRegiments(state: State, targetBurg: number): void {
  for (const regiment of state.military || []) {
    if (regiment.goalTargetBurg !== targetBurg) continue;
    regiment.goalTargetBurg = undefined;
    if (regiment.destinationCell !== undefined) {
      regiment.destinationCell = undefined;
      regiment.path = undefined;
      regiment.pathIndex = undefined;
      regiment.actionStatus = "waiting";
    }
  }
}

/**
 * Attack-force multiplier required over the perceived defense. A fortified target
 * (citadel or walls) needs the classic 3x siege ratio at typical quality; an unfortified
 * town in the open only needs a solid numerical edge — sieging doctrine doesn't apply
 * to field battles. Excellent military-engineer design raises the fortified bar.
 */
const FIELD_ATTACK_RATIO = 1.3;

export class StrategicPlannerGenerator {
  generate() {
    const { pack, options, populationRate, urbanization } = getWorldContext();
    const states = pack.states.filter(s => s.i && !s.removed);
    const burgs = pack.burgs.filter(b => b.i && !b.removed);
    const characters = pack.characters || [];

    // Analyze frontiers to find borders — land (adjacency-based) and sea (charted
    // sea-route-based, see docs/plan/naval-sea-lanes.md) merged into one map so the rest of
    // this method doesn't need to know which kind of border produced a given segment except
    // where target-selection/power math genuinely differs (segment.origin === "sea" below).
    // Live calendar year only (P2-10); options.year is generation starting year.
    const year = simulationContext.currentYear;
    const seaRouteGraph = buildSeaRouteGraph(pack);
    const frontiers = mergeFrontiers(analyzeFrontiers(pack, year), analyzeSeaFrontiers(pack, seaRouteGraph, year));

    // Make sure strategicGoals is initialized
    simulationContext.strategicGoals = simulationContext.strategicGoals || {};

    for (const attacker of states) {
      if (!simulationContext.strategicGoals[attacker.i]) {
        simulationContext.strategicGoals[attacker.i] = [];
      }

      // Attacker ruler personality + backstory war drive
      const ruler = characters.find(c => c.i === getRulerId(attacker));
      const boldness = ruler?.personality.boldness ?? 50;
      const caution = 100 - boldness;

      // Get perceived intelligence
      const attackerIntel = simulationContext.intelligence[attacker.i] || {};

      const segments = frontiers.get(attacker.i);

      // Calculate global power just for deterrence, but we'll calculate local power for the attack
      const globalAttackerPower = attacker.military?.reduce((sum, reg) => sum + (reg.a || 0), 0) || 0;

      this.planRebelReclaims(attacker, burgs, segments ?? [], globalAttackerPower, seaRouteGraph);
      if (!segments) continue;

      for (const segment of segments) {
        const targetStateId = segment.neighborState;
        const targetState = pack.states[targetStateId];
        if (!targetState) continue;
        if (!mayAdvanceConflict(attacker.i, targetStateId)) continue;

        // Only plan against Rivals or Enemies for now, or if bold and massive power difference
        if (segment.threatWeight < 0.5) continue;

        const intel = attackerIntel[targetStateId];
        if (!intel) continue; // No intel? can't plan

        const isSeaSegment = segment.origin === "sea";
        if (isSeaSegment) continue; // FUTURE: Naval invasions. Disable for now.

        // Find the frontier burg to target. Sea segments can only reasonably invade the
        // target's own ports (routes connect ports — see docs/plan/naval-sea-lanes.md §1.2
        // for the non-port-landfall nuance, deferred), picked by charted sea-route distance
        // instead of straight-line distance to the segment anchor.
        let targetBurg = -1;
        let minDist = Infinity;
        const candidateTargets = isSeaSegment
          ? burgs.filter(b => b.state === targetStateId && b.port)
          : burgs.filter(b => b.state === targetStateId && pack.cells.f[b.cell] === segment.landmass);

        if (isSeaSegment) {
          for (const b of candidateTargets) {
            if (b.i === undefined) continue;
            let routeDist: number | null = null;
            for (const ownPortCell of segment.cells) {
              const d = findSeaRouteDistance(seaRouteGraph, ownPortCell, b.cell);
              if (d !== null && (routeDist === null || d < routeDist)) routeDist = d;
            }
            if (routeDist !== null && routeDist < minDist) {
              minDist = routeDist;
              targetBurg = b.i;
            }
          }
        } else {
          // Reclaiming a burg that used to be ours (docs/plan/strategy.md — "十分な兵数があれば
          // 敵国に落とされた自国内の都市の再占領") outranks pure nearest-distance expansion: a
          // ruler settles old scores before picking a fresh fight. Only falls back to plain
          // nearest-enemy-burg when this segment holds no historically-own candidate.
          const historicallyOwn = candidateTargets.filter(b => b.stateHistory?.includes(attacker.i));
          const pool = historicallyOwn.length ? historicallyOwn : candidateTargets;
          for (const b of pool) {
            const dist = Math.hypot(b.x - segment.cx, b.y - segment.cy);
            if (dist < minDist && b.i !== undefined) {
              minDist = dist;
              targetBurg = b.i;
            }
          }
        }

        if (targetBurg === -1) continue;

        const targetBurgData = pack.burgs[targetBurg];
        const isFortified = isBurgFortified(targetBurgData);
        const militaryOptions = options.military || [];

        // Calculate local attacker power. Sea segments only count naval regiments (fleets,
        // which also carry any embarked marines as part of the same regiment — see
        // military-generator.ts's marine-embark logic) reachable by charted sea route to the
        // target port; land regiments can't project power across open water on their own in
        // this model. Land segments keep the original same-landmass-or-close-enough logic.
        let localAttackerPower = 0;
        if (isSeaSegment) {
          const targetPortCell = pack.burgs[targetBurg].cell;
          for (const regiment of attacker.military || []) {
            if (regiment.a <= 0 || !regiment.n) continue;
            if (findSeaRouteDistance(seaRouteGraph, regiment.cell, targetPortCell) !== null) {
              const effectivePower = calculateEffectiveSiegePower(regiment, isFortified, militaryOptions);
              localAttackerPower += effectivePower * commanderPowerMultiplier(characters, regiment);
            }
          }
        } else {
          for (const regiment of attacker.military || []) {
            if (regiment.a <= 0) continue;

            const effectivePower = calculateEffectiveSiegePower(regiment, isFortified, militaryOptions);
            localAttackerPower += effectivePower * commanderPowerMultiplier(characters, regiment);
          }
        }

        // Check retreat path (are they cornered?)
        const isCornered = candidateTargets.length === 1;

        // Calculate required force from the burg's actual local defenders (garrison +
        // nearby regiments), not the defending state's entire national military — a
        // state's total army is usually many times larger than what a single border
        // town can muster, and using it here made every burg look impregnable
        // regardless of how it was actually defended.
        const perceivedDefense = estimateLocalDefendingForce(
          pack,
          targetBurgData,
          characters,
          seaRouteGraph,
          populationRate,
          urbanization
        );

        // Fortified targets (citadel/walls) need the classic 3x siege ratio at typical
        // quality; an unfortified town in the open only needs a solid numerical edge.
        let requiredAttackForce = perceivedDefense * fortificationAttackRatio(targetBurgData, FIELD_ATTACK_RATIO);

        const historicallyOwn = !!targetBurgData?.stateHistory?.includes(attacker.i);
        // A peace commitment prevents starting an expansion, not responding to an existing war.
        if (!historicallyOwn && attacker.diplomacy?.[targetStateId] !== "Enemy" && getWarPreference(ruler) < 20)
          continue;
        const warDrive = getWarDriveModifiers(ruler, {
          isCornered,
          historicallyOwn,
          targetCulture: targetState.culture
        });
        requiredAttackForce *= warDrive.forceRequirementMultiplier;
        requiredAttackForce *= supernaturalAttackForceMultiplier(targetState, pack, year);

        let expectedCasualties: StrategicGoal["expectedCasualties"] = "moderate";
        if (isCornered) {
          expectedCasualties = "high_cornered";
          requiredAttackForce *= 2; // Need overwhelming force to crush a fight-to-the-death
        } else if (localAttackerPower >= requiredAttackForce * 1.5) {
          expectedCasualties = "low"; // Estimate from the force advantage, not risk appetite.
        }

        // Win Condition
        let willingToAttack = false;
        if (localAttackerPower >= requiredAttackForce) {
          willingToAttack = true;
        } else if (boldness > 80 && localAttackerPower >= requiredAttackForce * 0.6) {
          // Bold rulers might risk it with less than optimal force
          willingToAttack = true;
        }

        if (!willingToAttack) continue;

        // Deterrence Condition
        const remainingForce = globalAttackerPower - requiredAttackForce;
        let surroundingThreat = 0;

        segments.forEach(otherSeg => {
          if (otherSeg.neighborState !== targetStateId && otherSeg.threatWeight >= 0.2) {
            const otherIntel = attackerIntel[otherSeg.neighborState];
            if (otherIntel) {
              surroundingThreat += otherIntel.estimatedMilitaryPower;
            }
          }
        });

        const requiredDeterrence = caution > 70 ? surroundingThreat / 2 : surroundingThreat / 3;

        if (remainingForce < requiredDeterrence) {
          continue; // Can't attack because rear is vulnerable
        }

        // Both conditions met! Generate or update goal
        const existingGoal = simulationContext.strategicGoals[attacker.i].find(g => g.targetBurg === targetBurg);
        if (!existingGoal) {
          simulationContext.strategicGoals[attacker.i].push({
            targetBurg,
            targetState: targetStateId,
            type: "siege",
            tension: 10 + appServices.rng.rand() * 20 + warDrive.initialTensionBonus,
            expectedCasualties,
            justification: warDrive.justification,
            requiredAttackForce
          });
        }
      }
    }
  }

  /**
   * A State takes back by force the towns that broke away into self-rule
   * (docs/plan/burg-defection.md D2): a town of no State that left a State (`burg.defection`),
   * was once the attacker's (`stateHistory`: it may have left another State since), and whose
   * land touches the attacker's. Towns of no State are on no
   * frontier segment, so they get their own pass; the force and deterrence tests are those of
   * `generate()`. A defector to another State needs no pass of its own: its `stateHistory` makes it
   * the first target on that frontier (`historicallyOwn`).
   */
  private planRebelReclaims(
    attacker: State,
    burgs: Burg[],
    segments: { neighborState: number; threatWeight: number }[],
    globalAttackerPower: number,
    seaRouteGraph: ReturnType<typeof buildSeaRouteGraph>
  ): void {
    const { pack, options, populationRate, urbanization } = getWorldContext();
    const { cells } = pack;
    const characters = pack.characters || [];
    const goals = simulationContext.strategicGoals[attacker.i];
    if (!mayAdvanceConflict(attacker.i, 0)) return;
    const ruler = characters.find(c => c.i === getRulerId(attacker));
    const boldness = ruler?.personality.boldness ?? 50;
    for (const burg of burgs) {
      if (burg.state || !burg.defection || !burg.stateHistory?.includes(attacker.i) || burg.i === undefined) continue;
      const status = burg.independentGovernance?.autonomyStatus;
      if (status === "protectorate" || status === "tributary") continue;
      if (goals.some(goal => goal.targetBurg === burg.i)) continue;
      const held = [burg.cell, ...burg.defection.cells.filter(cellId => !cells.state[cellId])];
      if (!held.some(cellId => (cells.c[cellId] ?? []).some(next => cells.state[next] === attacker.i))) continue;

      const isFortified = isBurgFortified(burg);
      let localAttackerPower = 0;
      for (const regiment of attacker.military || []) {
        if (regiment.a <= 0 || regiment.n) continue;
        localAttackerPower +=
          calculateEffectiveSiegePower(regiment, isFortified, options.military || []) *
          commanderPowerMultiplier(characters, regiment);
      }
      const warDrive = getWarDriveModifiers(ruler, { isCornered: false, historicallyOwn: true });
      const requiredAttackForce =
        estimateLocalDefendingForce(pack, burg, characters, seaRouteGraph, populationRate, urbanization) *
        fortificationAttackRatio(burg, FIELD_ATTACK_RATIO) *
        warDrive.forceRequirementMultiplier;
      const willing =
        localAttackerPower >= requiredAttackForce || (boldness > 80 && localAttackerPower >= requiredAttackForce * 0.6);
      if (!willing) continue;

      const attackerIntel = simulationContext.intelligence[attacker.i] || {};
      let surroundingThreat = 0;
      for (const segment of segments) {
        if (segment.threatWeight >= 0.2)
          surroundingThreat += attackerIntel[segment.neighborState]?.estimatedMilitaryPower ?? 0;
      }
      const requiredDeterrence = 100 - boldness > 70 ? surroundingThreat / 2 : surroundingThreat / 3;
      if (globalAttackerPower - requiredAttackForce < requiredDeterrence) continue;

      goals.push({
        targetBurg: burg.i,
        targetState: 0,
        type: "siege",
        tension: 10 + appServices.rng.rand() * 20 + warDrive.initialTensionBonus,
        expectedCasualties: localAttackerPower >= requiredAttackForce * 1.5 ? "low" : "moderate",
        justification: warDrive.justification,
        requiredAttackForce
      });
    }
  }

  public advanceTension(): boolean {
    const { strategicGoals } = simulationContext;
    const { pack } = getWorldContext();
    const characters = pack.characters || [];
    let warOccurred = false;

    // War Frequency controls autonomous AI escalation only. A conflict explicitly approved
    // by the player must remain actionable even when autonomous escalation is set to 0.
    const frequencyMultiplier = mayAdvanceAutonomousConflict() ? (mapSetting("warFrequency") ?? 1.0) : 1;

    for (const stateIdStr in strategicGoals) {
      const stateId = Number(stateIdStr);
      const goals = strategicGoals[stateId];
      if (!goals) continue;

      const state = pack.states[stateId];
      if (!state) continue;

      // Desired policy drives escalation; willingness to risk losses is evaluated separately.
      const ruler = characters.find(c => c.i === getRulerId(state));

      // Filter out goals that are no longer valid (e.g., target already captured)
      const validGoals = [];

      for (const goal of goals) {
        if (!mayAdvanceConflict(stateId, goal.targetState)) continue;

        // If the target burg is already owned by the state, the goal is achieved/invalid
        if (pack.burgs[goal.targetBurg]?.state === stateId) {
          // Clear the stale tag from any regiments still counted toward this now-completed goal
          // (mirrors evaluatePlans()'s withdrawal cleanup below) — otherwise a regiment keeps
          // pointing at a burg that's no longer a meaningful siege target forever.
          for (const regiment of state.military || []) {
            if (regiment.goalTargetBurg === goal.targetBurg) regiment.goalTargetBurg = undefined;
          }
          continue; // Goal accomplished or invalid, drop it
        }

        const currentDiplomacy = state.diplomacy?.[goal.targetState];
        if (currentDiplomacy === "Ally" || currentDiplomacy === "Friendly") {
          for (const regiment of state.military || []) {
            if (regiment.goalTargetBurg === goal.targetBurg) regiment.goalTargetBurg = undefined;
          }
          continue; // Goal invalid due to allied/friendly status, drop it
        }

        const targetStateObj = pack.states[goal.targetState];
        const historicallyOwn = !!pack.burgs[goal.targetBurg]?.stateHistory?.includes(stateId);
        // Reevaluate saved expansion plans after a succession or a change of convictions.
        if (
          !historicallyOwn &&
          currentDiplomacy !== "Enemy" &&
          goal.justification !== "marshal_provocation" &&
          getWarPreference(ruler) < 20
        ) {
          for (const regiment of state.military || []) {
            if (regiment.goalTargetBurg === goal.targetBurg) regiment.goalTargetBurg = undefined;
          }
          continue;
        }
        const warDrive = getWarDriveModifiers(ruler, {
          isCornered: false,
          historicallyOwn,
          targetCulture: targetStateObj?.culture
        });

        // Tension calculation — top-down (ruler ambition) plus bottom-up (ground reality).
        // Base increment per year follows war appetite, not bravery.
        const baseIncrement = (1 + getWarPreference(ruler) / 25) * warDrive.tensionSpeedMultiplier;
        // Add random noise so they don't all progress identically
        const noise = appServices.rng.rand() * 4;

        // Bottom-up: if any of this goal's regiments (tagged by the arrival check below) are
        // already trading blows with the target on the ground this tick — localSkirmish.ts's
        // background attrition sets actionStatus "battled" — tension escalates faster than the
        // ruler's ambition alone would drive it. A fight already underway pushes the formal
        // declaration, rather than the sovereign's clock being the sole source of truth.
        const groundClash = (state.military || []).some(
          r => r.goalTargetBurg === goal.targetBurg && r.actionStatus === "battled"
        );
        const groundClashBonus = groundClash ? 15 : 0;

        // A goal given up for want of a siege or battle rests for the patience months, then the
        // ruler may take it up again from a fresh tension (docs/plan/war-status-review.md §5.2).
        if (goal.restingUntilMonth !== undefined) {
          const month = simulationContext.currentYear * 12 + simulationContext.currentMonth;
          if (month < goal.restingUntilMonth) {
            validGoals.push(goal);
            continue;
          }
          goal.restingUntilMonth = undefined;
          goal.tension = 10 + appServices.rng.rand() * 20;
        }

        goal.tension += (baseIncrement + noise) * frequencyMultiplier + groundClashBonus;

        if (goal.tension >= 100) {
          // A town of no State (targetState 0) has no diplomacy; States[0].diplomacy is the chronicle.
          if (state.diplomacy && goal.targetState) {
            state.diplomacy[goal.targetState] = "Enemy";
          }
          const target = pack.states[goal.targetState];
          if (target?.diplomacy && goal.targetState) {
            target.diplomacy[stateId] = "Enemy";
          }

          // Check if enough troops have arrived to initiate the siege
          let arrivedAttackerPower = 0;
          const targetBurgObj = pack.burgs[goal.targetBurg];
          const isFortified = isBurgFortified(targetBurgObj);
          const characters = pack.characters || [];
          const militaryOptions = getWorldContext().options.military || [];

          if (targetBurgObj) {
            for (const regiment of state.military || []) {
              if (regiment.a <= 0) continue;
              if (regiment.n) continue; // Skip naval for land sieges currently

              const dist = Math.hypot(regiment.x - targetBurgObj.x, regiment.y - targetBurgObj.y);
              if (dist <= regimentReinforcementRadius(regiment)) {
                const effectivePower = calculateEffectiveSiegePower(regiment, isFortified, militaryOptions);
                arrivedAttackerPower += effectivePower * commanderPowerMultiplier(characters, regiment);
                // Tag this regiment as counted toward this specific goal, so cancelling it later
                // (evaluatePlans()) only clears march orders for regiments actually tied to it.
                regiment.goalTargetBurg = goal.targetBurg;
              }
            }
          }

          // Wait until at least 50% of the originally required attack force has physically arrived
          // AND at least SOME troops must have arrived (power > 0)
          const required = (goal.requiredAttackForce || 0) * 0.5;
          if (arrivedAttackerPower > 0 && arrivedAttackerPower >= required) {
            const burgName = targetBurgObj?.name || "Unknown City";
            console.warn(
              `⚔️ WAR DECLARED & SIEGE BEGUN: State ${state.name} has laid siege to ${burgName} of State ${target?.name}!`
            );

            // Resolve the siege
            BattleResolutionGenerator.resolveSiege(goal, stateId);

            // Once war is triggered, this specific goal is "consumed"
            warOccurred = true;
          } else {
            // Troops are still marching or haven't gathered enough force yet. Wait for them, but
            // only so long: a goal with neither a siege nor a battle for the patience months is
            // given up, so an unreachable target does not keep both States at war for years
            // (docs/plan/war-status-review.md §5.2). A clash on the ground restarts the count.
            const month = simulationContext.currentYear * 12 + simulationContext.currentMonth;
            if (goal.committedMonth === undefined || groundClash) goal.committedMonth = month;
            const patience = getWarGoalPatience();
            if (month - goal.committedMonth >= patience) {
              console.log(
                `[StrategicPlanner] State ${stateId} gives up on ${targetBurgObj?.name ?? goal.targetBurg}: no siege or battle in ${month - goal.committedMonth} months`
              );
              releaseGoalRegiments(state, goal.targetBurg);
              // Kept, resting at tension 0, so the same target is not planned again at once.
              goal.tension = 0;
              goal.committedMonth = undefined;
              // Rest 0.5-1.5 times the patience, so goals given up together do not all return together
              // (docs/plan/war-status-review.md §13).
              goal.restingUntilMonth = month + Math.max(1, Math.round(patience * (0.5 + appServices.rng.rand())));
              validGoals.push(goal);
              continue;
            }
            goal.tension = 100;
            validGoals.push(goal);
          }
        } else {
          // Keep the goal
          validGoals.push(goal);
        }
      }

      // Keep only valid and unresolved goals. Safe to write back now that regiment march
      // orders are only ever cleared per-goal (evaluatePlans(), via goalTargetBurg — see §1.7)
      // rather than for the whole army, which was the "teleporting"/order-stomping problem that
      // originally motivated dropping this write-back.
      strategicGoals[stateId] = validGoals;
    }
    return warOccurred;
  }

  public evaluatePlans(): void {
    const { strategicGoals } = simulationContext;
    const { pack, options } = getWorldContext();
    const characters = pack.characters || [];
    const militaryOptions = options.military || [];
    const seaRouteGraph = buildSeaRouteGraph(pack);

    for (const stateIdStr in strategicGoals) {
      const stateId = Number(stateIdStr);
      const goals = strategicGoals[stateId];
      if (!goals || goals.length === 0) continue;

      const attacker = pack.states[stateId];
      if (!attacker || attacker.removed) continue;

      for (let i = goals.length - 1; i >= 0; i--) {
        const goal = goals[i];
        if (!mayAdvanceConflict(stateId, goal.targetState)) {
          goals.splice(i, 1);
          continue;
        }
        const targetBurgObj = pack.burgs[goal.targetBurg];
        if (!targetBurgObj || targetBurgObj.state === stateId) {
          goals.splice(i, 1);
          continue;
        }

        const currentDiplomacy = attacker.diplomacy?.[goal.targetState];
        if (currentDiplomacy === "Ally" || currentDiplomacy === "Friendly") {
          goals.splice(i, 1);
          for (const regiment of attacker.military || []) {
            if (regiment.goalTargetBurg === goal.targetBurg) {
              regiment.goalTargetBurg = undefined;
              if (regiment.destinationCell !== undefined) {
                regiment.destinationCell = undefined;
                regiment.path = undefined;
                regiment.pathIndex = undefined;
                regiment.actionStatus = "waiting";
              }
            }
          }
          continue;
        }

        const isFortified = isBurgFortified(targetBurgObj);

        let localAttackerPower = 0;
        for (const regiment of attacker.military || []) {
          if (regiment.a <= 0) continue;

          const effectivePower = calculateEffectiveSiegePower(regiment, isFortified, militaryOptions);
          localAttackerPower += effectivePower * commanderPowerMultiplier(characters, regiment);
        }

        // Just like in generate(), but we recalculate to see if situation changed
        const { populationRate, urbanization } = getWorldContext();
        const perceivedDefense = estimateLocalDefendingForce(
          pack,
          targetBurgObj,
          characters,
          seaRouteGraph,
          populationRate,
          urbanization
        );
        const requiredAttackForce = perceivedDefense * fortificationAttackRatio(targetBurgObj, FIELD_ATTACK_RATIO);

        // If the attacker force is less than 80% of required, cancel the goal
        if (localAttackerPower < requiredAttackForce * 0.8) {
          console.log(
            `[StrategicPlanner] State ${stateId} withdrawing troops from siege of ${targetBurgObj.name} (Power: ${localAttackerPower.toFixed()} vs Req: ${requiredAttackForce.toFixed()})`
          );
          goals.splice(i, 1);

          // Only release regiments actually tied to *this* goal (goalTargetBurg, set by
          // advanceTension() above) — a state running two sieges at once must not have the
          // still-valid one's marching regiments yanked back to "waiting" as collateral (see
          // docs/plan/military-time-advance-review-findings.md §1.7). Released regiments aren't
          // immediately re-tasked either: clearing their march order just lets the normal
          // per-tick reaction layer (regimentMovement.ts) decide their next move locally until
          // the ruler assigns a new goal.
          for (const regiment of attacker.military || []) {
            if (regiment.goalTargetBurg !== goal.targetBurg) continue;
            regiment.goalTargetBurg = undefined;
            if (regiment.destinationCell !== undefined) {
              regiment.destinationCell = undefined;
              regiment.path = undefined;
              regiment.pathIndex = undefined;
              regiment.actionStatus = "waiting";
            }
          }
        }
      }
    }
  }

  /**
   * Every state's currently-committed siege targets (`goal.tension >= 100` — the point at which
   * `advanceTension()` above already flips diplomacy to Enemy), keyed by attacker state id. Fed
   * into `regimentMovement.ts`'s `advanceAllRegimentMovement()` so Generator-layer march-order
   * logic can actually send regiments toward a goal instead of the goal sitting at tension=100
   * forever with no one marching to make it happen (docs/plan/strategy.md).
   */
  public getActiveSiegeTargets(): Map<number, number[]> {
    const { strategicGoals } = simulationContext;
    const result = new Map<number, number[]>();
    for (const stateIdStr in strategicGoals) {
      const stateId = Number(stateIdStr);
      const targets = (strategicGoals[stateId] ?? [])
        .filter(g => g.tension >= 100 && mayAdvanceConflict(stateId, g.targetState))
        .map(g => g.targetBurg);
      if (targets.length) result.set(stateId, targets);
    }
    return result;
  }
}

export const StrategicPlanner = new StrategicPlannerGenerator();
