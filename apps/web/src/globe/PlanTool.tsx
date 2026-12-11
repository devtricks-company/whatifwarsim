import { KeyboardEventModifier, ScreenSpaceEventHandler, ScreenSpaceEventType, type Cartesian2, type Viewer } from "cesium";
import { useEffect } from "react";
import { plannedOrder } from "../planner/plannedOrder";
import { findUnit } from "../scenario/forces";
import { useAppStore } from "../state/appStore";
import { usePlannerStore } from "../state/plannerStore";
import { currentGrid, theaterBox, useScenarioStore } from "../state/scenarioStore";
import { pickLonLat } from "./createViewer";
import { flyToTheaterIfFar, idsAt } from "./PlaceTool";

/**
 * Mouse input for the Planner, as for orders in a run:
 * - left-click one of the open side's units to select it (clicking a shared
 *   mark again picks the next unit there: the flights at an airbase, say);
 *   left-click empty ground or press Esc to deselect;
 * - right-click: the selected unit's orders in the phase being planned (see
 *   `plannedOrder`); Shift + right-click adds the order after them; Alt +
 *   right-click lays mines.
 * When the Planner opens with the camera far away, it flies to the theater.
 */
export function PlanTool({ viewer }: { viewer: Viewer }) {
  const active = useAppStore((s) => s.stage === "planner");

  useEffect(() => {
    if (!active) return;
    flyToTheaterIfFar(viewer);
    const { scene } = viewer;
    const handler = new ScreenSpaceEventHandler(scene.canvas);

    handler.setInputAction((e: { position: Cartesian2 }) => {
      const { side, selected, select } = usePlannerStore.getState();
      const units = useScenarioStore.getState().units;
      const own = idsAt(viewer, e.position).units.filter((id) => findUnit(units, id)?.side === side);
      if (own.length === 0) return select(null);
      // Clicking the mark of the selected unit again picks the next unit drawn there.
      const at = selected ? own.indexOf(selected) : -1;
      select(own[(at + 1) % own.length]!);
    }, ScreenSpaceEventType.LEFT_CLICK);

    const order = (append: boolean, layMines: boolean) => (e: { position: Cartesian2 }) => {
      const planner = usePlannerStore.getState();
      if (!planner.selected) return planner.setNotice("Select a unit first: left-click it on the globe, or pick it in the list.");
      const s = useScenarioStore.getState();
      const result = plannedOrder(
        s,
        { phase: planner.phase, unit: planner.selected, clicked: idsAt(viewer, e.position).units, point: pickLonLat(viewer, e.position), append, layMines },
        theaterBox(s),
        currentGrid(s),
      );
      if (!result.ok) return planner.setNotice(result.notice);
      s.setPlanOrders(planner.phase, planner.selected, result.orders);
      planner.setNotice(result.notice ?? null);
    };
    handler.setInputAction(order(false, false), ScreenSpaceEventType.RIGHT_CLICK);
    handler.setInputAction(order(true, false), ScreenSpaceEventType.RIGHT_CLICK, KeyboardEventModifier.SHIFT);
    handler.setInputAction(order(false, true), ScreenSpaceEventType.RIGHT_CLICK, KeyboardEventModifier.ALT);

    // Right-click gives orders, so the browser's context menu stays closed over the globe.
    const noMenu = (e: Event) => e.preventDefault();
    scene.canvas.addEventListener("contextmenu", noMenu);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") usePlannerStore.getState().select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      handler.destroy();
      if (!viewer.isDestroyed()) scene.canvas.removeEventListener("contextmenu", noMenu);
    };
  }, [viewer, active]);

  return null;
}
