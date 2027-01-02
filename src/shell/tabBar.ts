import type Meta from "gi://Meta";
import St from "gi://St";

import type { Id, Tab } from "../layout/types.js";
import type { Windows } from "./windows.js";

interface TabButton {
  id: Id;
  button: St.Button;
  active: boolean;
}

export class TabBar {
  private _tabs: TabButton[] = [];

  constructor(private _windows: Windows) {}

  // Buttons are reused by position: nested layouts can list a window twice.
  update(tabs: Tab[]) {
    this._tabs.splice(tabs.length).forEach((t) => t.button.destroy());
    tabs.forEach(({ id, x, y, w, h, active }, i) => {
      const record = this._windows.get(id);
      const tab = (this._tabs[i] ??= this._create(i));
      tab.id = id;
      tab.active = active;
      tab.button.style_class = active
        ? "tatami-tab tatami-tab-active"
        : "tatami-tab";
      tab.button.label = record?.win.title ?? "";
      tab.button.set_position(x, y);
      tab.button.set_size(w, h);
      if (active) record?.win.raise();
    });
    this.restack();
  }

  restack() {
    const shown = this._tabs
      .filter((t) => t.active)
      .map((t) =>
        this._windows.get(t.id)?.win.get_compositor_private<Meta.WindowActor>(),
      );
    const top = global.window_group
      .get_children()
      .findLast((c) => shown.includes(c as Meta.WindowActor));
    if (top)
      this._tabs.forEach((t) =>
        global.window_group.set_child_above_sibling(t.button, top),
      );
  }

  destroy() {
    this._tabs.forEach((t) => t.button.destroy());
    this._tabs = [];
  }

  private _create(index: number): TabButton {
    const button = new St.Button({ reactive: true });
    button.connect("clicked", () =>
      this._windows.activate(this._tabs[index].id),
    );
    global.window_group.add_child(button);
    return { id: 0, button, active: false };
  }
}
