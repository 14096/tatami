import type Gio from "gi://Gio";
import Meta from "gi://Meta";
import St from "gi://St";

import type { Rect } from "../layout/types.js";
import type { Key } from "../layout/wm.js";

// Workspace and monitor numbers shift, so layouts are keyed by identity.
const workspaceIds = new Map<Meta.Workspace, number>();
let nextWorkspaceId = 0;

function workspaceId(workspace: Meta.Workspace) {
  let id = workspaceIds.get(workspace);
  if (id === undefined) {
    id = nextWorkspaceId++;
    workspaceIds.set(workspace, id);
  }
  return id;
}

function monitorId(index: number) {
  const monitor = global.backend
    .get_monitor_manager()
    .get_logical_monitors()
    ?.find((m) => m.get_number() === index);
  return (
    monitor
      ?.get_monitors()
      .map((m) => m.get_connector())
      .sort()
      .join("+") ?? String(index)
  );
}

const primaryOnly = (monitor: number) =>
  Meta.prefs_get_workspaces_only_on_primary() &&
  monitor !== global.display.get_primary_monitor();

export function keyFor(monitor: number): Key {
  if (primaryOnly(monitor)) return `all:${monitorId(monitor)}`;
  const workspace = global.workspaceManager.get_active_workspace();
  return `${workspaceId(workspace)}:${monitorId(monitor)}`;
}

export function keyOfWindow(win: Meta.Window): Key | null {
  const monitor = win.get_monitor();
  if (monitor < 0) return null;
  if (!win.is_on_all_workspaces())
    return `${workspaceId(win.get_workspace())}:${monitorId(monitor)}`;
  return primaryOnly(monitor) ? keyFor(monitor) : null;
}

export function metrics(settings: Gio.Settings) {
  return {
    gap: settings.get_int("inner-gap"),
    bar:
      settings.get_int("tab-bar-height") *
      St.ThemeContext.get_for_stage(global.stage).scale_factor,
  };
}

export function tilingArea(settings: Gio.Settings, monitor: number): Rect {
  const gap = settings.get_int("inner-gap");
  const work = global.workspaceManager
    .get_active_workspace()
    .get_work_area_for_monitor(monitor);
  return {
    x: work.x + gap,
    y: work.y + gap,
    w: work.width - 2 * gap,
    h: work.height - 2 * gap,
  };
}

export function center(win: Meta.Window, area: Rect) {
  const [w, h] = [Math.round(area.w * 0.6), Math.round(area.h * 0.7)];
  if (win.is_maximized()) win.unmaximize();
  win.move_resize_frame(
    false,
    area.x + Math.round((area.w - w) / 2),
    area.y + Math.round((area.h - h) / 2),
    w,
    h,
  );
}
