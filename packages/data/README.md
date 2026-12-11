# @whatifsim/data

The equipment database the simulation runs on. Every record is plain JSON, checked by the zod schemas in `src/schema.ts`.

```
platforms/        tanks, aircraft, ships, SAM launchers…        (Platform)
weapons/          guns, missiles, bombs, torpedoes…             (Weapon)
sensors/          radars, optics, sonar…                         (Sensor)
unit-templates/   organisation of a company/battalion/squadron…  (UnitTemplate)
countries/        national inventories: counts per platform      (CountryInventory)
mobility/         march rates by mobility class and ground       (MobilityProfile)
detection/        how units spot each other (fog of war)         (DetectionModel)
combat/           how ground fire is resolved                    (CombatModel)
air/              how flights are run (fuel, turnaround, fire)   (AirModel)
naval/            how ships fight                                (NavalModel)
supply/           how land units are resupplied                  (SupplyModel)
ai/               how the computer plays a side                  (AiDoctrine)
```

`countries/sample.json` holds two made-up countries (codes `XSA` and `XSB`, from ISO's user-assigned range) for trying out force allocation; they describe no real country. `usa.json` and `irn.json` in each folder hold the United States' and Iran's land and air forces as of 2026: real equipment, its units and the counts each country owns, each value cited from public sources with its confidence. An inventory's `unlimited` lists support platforms it fields in any number (supply trucks, depots), which public counts leave out.

Each folder holds any number of `*.json` files; each file is a JSON array of records. Ids are lower-case kebab-case and unique within their collection. Country codes are ISO 3166-1 alpha-3 (`USA`, `IRN`, …).

## Data rules

- **Every record has provenance:** `sources` (at least one citation, with URL where possible), a record-level `confidence` (`high` / `medium` / `low` / `unverified`) and a `review` status (`draft` / `reviewed`).
- **Numbers that drive combat results carry their own confidence** (and optionally their own source): speed, range, kill probabilities, sensor range, inventory counts. They are written as `{ "value": 60, "confidence": "medium", "source": { … } }`.
- **Write our own records from public sources.** Do not copy tables from copyrighted datasets (e.g. the IISS *Military Balance*). Cite what each value is based on.
- **Drafted records stay `"review": "draft"`** until a person has checked them. The UI shows draft/low-confidence values clearly.
- **Generic fallbacks** (`"generic": true`) cover anything without real data. They are placeholders, not real systems.
- Any value can be overridden per scenario in the editor; the override is shown in the assumptions panel.

## Commands

```
pnpm --filter @whatifsim/data validate   # schemas + unique ids + cross-references
pnpm --filter @whatifsim/data test
```
