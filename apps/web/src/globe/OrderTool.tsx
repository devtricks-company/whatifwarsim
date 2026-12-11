import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { Entity, KeyboardEventModifier, ScreenSpaceEventHandler, ScreenSpaceEventType, type Cartesian2, type Viewer } from "cesium";
import { useEffect } from "react";
import { simClient } from "../run/simClient";
import { useAppStore } from "../state/appStore";
import { useRunStore } from "../state/runStore";
import { isFixed } from "../run/supply";
import { SIM_RULES } from "../run/simRules";
import { pickLonLat } from "./createViewer";
import { sightOf } from "./UnitLayer";

/**
 * Mouse input for giving orders while the Run stage is open:
 * - left-click a unit to select it (in one side's view, only that side's units);
 *   left-click empty ground or press Esc to deselect
 * - right-click: send the selected unit there (replaces its orders); a flight
 *   patrols over the point instead; on an enemy unit the side has spotted:
 *   attack it; a land unit on a friendly landing ship: embark on it;
 *   transport helicopters on a friendly land unit: pick it up; a landing ship
 *   or helicopter flight with troops aboard (or, added after its orders, a
 *   pickup before) on a point ashore: land them there
 * - Shift + right-click: add the order after its current orders
 * - Alt + right-click: a ship with mines aboard sails there and lays them
 * Fixed installations (depots) and units of a side the computer plays take no orders here.
 * Camera controls stay on: Cesium reports a click only when the mouse did not drag.
 */
export function OrderTool({ viewer }: { viewer: Viewer }) {
  const stage = useAppStore((s) => s.stage);
  const hasRun = useRunStore((s) => s.snapshot !== null);
  const active = stage === "run" && hasRun;

  useEffect(() => {
    if (!active) return;
    const { scene } = viewer;
    const handler = new ScreenSpaceEventHandler(scene.canvas);

    /** The unit drawn at a screen position, if any, even under something else drawn there (a missile salvo flying past). */
    const unitAt = (position: Cartesian2) => {
      const snapshot = useRunStore.getState().snapshot;
      for (const picked of scene.drillPick(position, 8) as unknown[]) {
        const entity = picked && typeof picked === "object" && "id" in picked ? picked.id : undefined;
        const id = entity instanceof Entity ? entity.id : "";
        if (id.startsWith("unit:")) return snapshot?.units.find((u) => u.id === id.slice("unit:".length));
      }
      return undefined;
    };

    handler.setInputAction((e: { position: Cartesian2 }) => {
      const { view, selectUnit } = useRunStore.getState();
      const unit = unitAt(e.position);
      // In one side's view only that side's own units can be selected and given orders.
      selectUnit(unit && (view === "all" || unit.side === view) ? unit.id : null);
    }, ScreenSpaceEventType.LEFT_CLICK);

    const sendTo = (append: boolean, layMines = false) => (e: { position: Cartesian2 }) => {
      const { selectedUnitId, theater, setNotice, snapshot } = useRunStore.getState();
      if (!selectedUnitId) {
        setNotice("Select a unit first: left-click it on the globe.");
        return;
      }
      const kind = append ? "addOrders" : "setOrders";
      const selected = snapshot?.units.find((u) => u.id === selectedUnitId);
      if (selected && snapshot?.ai[selected.side]) {
        setNotice(`${selected.name} is played by the computer: take over the ${selected.side} under Sides to give it orders.`);
        return;
      }
      if (selected && isFixed(selected)) {
        setNotice(`${selected.name} is a fixed installation: it cannot be given orders.`);
        return;
      }
      if (layMines && !(selected?.mobility === "sea" && selected.stores.some((s) => SIM_RULES.weapons[s.weapon]?.mine && s.rounds > 0))) {
        setNotice(`Alt + right-click lays mines: only for a ship with mines aboard.`);
        return;
      }
      const clicked = layMines ? undefined : unitAt(e.position);
      if (selected && clicked && clicked.side !== selected.side && sightOf(clicked.id).kind !== "hidden") {
        // The engine checks the rest (spotted by the side, weapons that can hurt it) and says why if not.
        setNotice(null);
        simClient.command({ kind, unit: selectedUnitId, orders: [{ kind: "attack", target: clicked.id }] });
        return;
      }
      if (selected && clicked && clicked.side === selected.side && clicked.lift && clicked.id !== selected.id && isLandUnit(selected)) {
        if (clicked.flight) {
          setNotice(`Helicopters come for their troops: select ${clicked.name} and right-click ${selected.name} to have it picked up.`);
          return;
        }
        // The engine checks there is room aboard, and says why not.
        setNotice(null);
        simClient.command({ kind, unit: selectedUnitId, orders: [{ kind: "embark", ship: clicked.id }] });
        return;
      }
      if (selected?.flight && selected.lift && clicked && clicked.side === selected.side && isLandUnit(clicked)) {
        // The engine checks the unit is light enough and there is room, and says why not.
        setNotice(null);
        simClient.command({ kind, unit: selectedUnitId, orders: [{ kind: "pickup", troops: clicked.id }] });
        return;
      }
      const to = pickLonLat(viewer, e.position);
      if (!to) return;
      if (selected?.flight) {
        // Helicopters with troops aboard (or added after a pickup) set them down on a point ashore inside the theater.
        const troops = selected.embarked.length > 0 || (append && selected.orders.some((o) => o.kind === "pickup"));
        if (troops && onLand(theater, to)) {
          setNotice(null);
          simClient.command({ kind, unit: selectedUnitId, orders: [{ kind: "land", to }] });
          return;
        }
        // Aircraft fly over anything, inside the theater or not.
        setNotice(null);
        simClient.command({ kind, unit: selectedUnitId, orders: [{ kind: "patrol", to }] });
        return;
      }
      if (theater && !inside(theater.bbox, to)) {
        setNotice("That point is outside the theater. Units can only be sent inside it.");
        return;
      }
      setNotice(null);
      // A landing ship sent to a point ashore with troops aboard lands them there.
      const land = !layMines && selected?.mobility === "sea" && selected.embarked.length > 0 && onLand(theater, to);
      simClient.command({ kind, unit: selectedUnitId, orders: [{ kind: layMines ? "layMines" : land ? "land" : "move", to }] });
    };
    handler.setInputAction(sendTo(false), ScreenSpaceEventType.RIGHT_CLICK);
    handler.setInputAction(sendTo(true), ScreenSpaceEventType.RIGHT_CLICK, KeyboardEventModifier.SHIFT);
    handler.setInputAction(sendTo(false, true), ScreenSpaceEventType.RIGHT_CLICK, KeyboardEventModifier.ALT);

    // Right-click gives orders, so the browser's context menu stays closed over the globe.
    const noMenu = (e: Event) => e.preventDefault();
    scene.canvas.addEventListener("contextmenu", noMenu);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") useRunStore.getState().selectUnit(null);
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

/** Moves over the ground: not a ship, an aircraft or a fixed installation. */
function isLandUnit(u: { mobility: string | null; flight: unknown }): boolean {
  return u.mobility !== null && u.mobility !== "sea" && !u.flight;
}

/** On a land cell of the baked grid (false without one). */
function onLand(theater: TheaterGrid | null, p: { lon: number; lat: number }): boolean {
  if (!theater) return false;
  const i = cellIndexAt(theater, p);
  return i >= 0 && theater.terrain[i] !== TerrainClass.Water;
}

function inside(b: { west: number; south: number; east: number; north: number }, p: { lon: number; lat: number }): boolean {
  return p.lon >= b.west && p.lon <= b.east && p.lat >= b.south && p.lat <= b.north;
}
