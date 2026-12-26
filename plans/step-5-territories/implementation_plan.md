# Step 5 Implementation Plan: Territories

## 1. Objective
Going around an area claims it for the squad. The squad that went around it last controls it, and the app shows who controls what. Part of the [plan for the remaining work](../remaining_work_plan.md).

## 2. Rules
- The map is divided into H3 hexagons at resolution 9, about 0.1 km² each. A loop claims every hexagon whose centre is inside it. A loop that contains no centre claims the hexagon it is in.
- A loop is closed when the route comes within 25 m of an earlier point, at least 200 m of route later. It must enclose at least 1 hectare, so running up and down one street claims nothing.
- One workout claims at most 500 hexagons, about 50 km². A loop that would go over this is ignored. Routes over 200 km claim nothing.

## 3. Design Decisions
1. **Loops are found by the ingestion service**, which stores the routes. Finished loops are cut out of the path, so detours, laps and loops within loops all work.
2. **One event per hexagon**, saved in the same transaction as the activity. This follows the existing `territory.claimed` contract.
3. **The time the loop closed decides**, not when the event arrived. Rival squads are on different Kafka partitions, so one SQL statement compares and writes. A tie goes to the higher squad ID, which gives the same result in any order.
4. **Areas are counted when read.** A stored counter would be changed by both the activity and the territory consumer. The unused column `squad_leaderboards.territories_controlled` is gone from new databases and ignored in existing ones.
5. **The map shows squads, not people.** Any signed-in user can see which squad controls an area and since when, but not who claimed it or what the squad is called.

## 4. Known Limits
- Claims need a synced GPS route. Workouts stored before this step claim nothing.
- An invented route can claim areas, as it can earn XP.
- Failed territory events go to `fitquest.territories.DLT`, but the replay endpoint handles only activities.

## 5. Exit Criteria
- [x] A loop that arrives late cannot take an area from a squad that claimed it afterwards.
- [x] A route synced by the app's own code gives its area to the squad on the full running system.
- [x] The app shows the areas of two rival squads.
