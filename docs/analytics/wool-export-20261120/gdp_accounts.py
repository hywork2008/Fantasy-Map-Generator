"""GDP of a probe snapshot (docs/plan/rent-and-services-1300.md): goods value added + staple + service
income + the farm houses' imputed rent. Mirrors src/extensions/economy/generators/gdpAccounts.ts for runs
recorded before the probe kept serviceIncome and ruralRent."""

RURAL_IMPUTED_RENT = 0.1  # marketSettings ruralImputedRent default


def service_income(snap):
    if "serviceIncome" in snap:
        return snap["serviceIncome"]
    total = 0.0
    for step, v in snap["householdFlows"].items():
        if step.startswith(("taxes:", "nobility:")):
            total += max(0.0, v["rural"]) + max(0.0, v["urban"])
        elif step in ("production:ruralSpending", "production:townWorks", "production:marketMaintenance"):
            total += max(0.0, v["urban"])
        elif step == "production:householdSpending":
            total += max(0.0, -v["urban"])
    # Characters' pay from the state and nobility steps is only in the old services field.
    return total + snap["services"] - sum(
        max(0.0, v["urban"]) for k, v in snap["householdFlows"].items() if k.startswith(("taxes:", "nobility:")))


def rural_rent(snap):
    if "ruralRent" in snap:
        return snap["ruralRent"]
    # Older runs: the rural share of the staple need, the town staple at retail counted in too.
    rural_share = 1 - snap["urbanFood"]["need"] / (snap["heads"] * 0.43 / 12)
    return snap["staple"] * rural_share * RURAL_IMPUTED_RENT


def gdp(snap):
    return snap["goodsVA"] + snap["staple"] + service_income(snap) + rural_rent(snap)
