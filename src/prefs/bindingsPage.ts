import Adw from "gi://Adw";
import Gdk from "gi://Gdk";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";

const DIRECTIONS = ["left", "down", "up", "right"];
const NUMBERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

type Binding = [key: string, title: string];

const BINDING_GROUPS: [string, Binding[]][] = [
  [
    "Applications and windows",
    [
      ["terminal", "Open terminal"],
      ["launcher", "Open application launcher"],
    ],
  ],
  [
    "Focus",
    [
      ...DIRECTIONS.map((d): Binding => [`focus-${d}`, `Focus ${d}`]),
      ["focus-parent", "Focus parent container"],
    ],
  ],
  ["Move", DIRECTIONS.map((d): Binding => [`move-${d}`, `Move window ${d}`])],
  [
    "Layout",
    [
      ["split-horizontal", "Split horizontally"],
      ["split-vertical", "Split vertically"],
      ["layout-stacked", "Stacking layout"],
      ["layout-tabbed", "Tabbed layout"],
      ["layout-toggle-split", "Toggle split layout"],
      ["fullscreen", "Toggle fullscreen"],
      ["floating-toggle", "Toggle floating"],
    ],
  ],
  [
    "Workspaces",
    NUMBERS.map((n): Binding => [`workspace-${n}`, `Go to workspace ${n}`]),
  ],
  [
    "Send to workspace",
    NUMBERS.map((n): Binding => [
      `send-to-workspace-${n}`,
      `Send window to workspace ${n}`,
    ]),
  ],
  [
    "Resize mode",
    [
      ["resize-mode", "Enter resize mode"],
      ["resize-shrink-width", "Shrink width"],
      ["resize-grow-width", "Grow width"],
      ["resize-shrink-height", "Shrink height"],
      ["resize-grow-height", "Grow height"],
      ["resize-exit", "Leave resize mode"],
    ],
  ],
];

const inResizeMode = (key: string) =>
  key.startsWith("resize-") && key !== "resize-mode";

const schemaKey = (key: string) => `tatami-${key}`;

const canonical = (accelerator: string) => {
  const [, keyval, mods] = Gtk.accelerator_parse(accelerator);
  return Gtk.accelerator_name(keyval, mods ?? 0);
};

export function bindingsPage(
  window: Adw.PreferencesWindow,
  settings: Gio.Settings,
) {
  const page = new Adw.PreferencesPage({
    title: "Key Bindings",
    icon_name: "input-keyboard-symbolic",
  });
  const keys = BINDING_GROUPS.flatMap(([, rows]) => rows);

  const resetAll = new Gtk.Button({
    label: "Reset all",
    valign: Gtk.Align.CENTER,
  });
  resetAll.connect("clicked", () =>
    keys.forEach(([key]) => settings.reset(schemaKey(key))),
  );
  const intro = new Adw.PreferencesGroup({
    description:
      "Click an action to replace its shortcut, or + to add another.",
    header_suffix: resetAll,
  });
  page.add(intro);

  for (const [title, rows] of BINDING_GROUPS) {
    const group = new Adw.PreferencesGroup({ title });
    rows.forEach(([key, name]) =>
      group.add(bindingRow(window, settings, keys, key, name)),
    );
    page.add(group);
  }
  return page;
}

function bindingRow(
  window: Adw.PreferencesWindow,
  settings: Gio.Settings,
  keys: Binding[],
  key: string,
  title: string,
) {
  const row = new Adw.ActionRow({ title, activatable: true });
  const shortcuts = new Gtk.Box({ spacing: 12 });
  row.add_suffix(shortcuts);

  const button = (icon: string, tooltip: string, handler: () => void) => {
    const b = new Gtk.Button({
      icon_name: icon,
      tooltip_text: tooltip,
      valign: Gtk.Align.CENTER,
      css_classes: ["flat"],
    });
    b.connect("clicked", handler);
    row.add_suffix(b);
  };
  const startCapture = (replace: boolean) =>
    capture(window, title, inResizeMode(key), (accel) => {
      for (const [other, name] of keys) {
        const values = settings.get_strv(schemaKey(other));
        const kept = values.filter((a) => canonical(a) !== accel);
        if (
          other !== key &&
          inResizeMode(other) === inResizeMode(key) &&
          kept.length < values.length
        ) {
          settings.set_strv(schemaKey(other), kept);
          window.add_toast(new Adw.Toast({ title: `Removed from “${name}”` }));
        }
      }
      const kept = replace
        ? []
        : settings
            .get_strv(schemaKey(key))
            .filter((a) => canonical(a) !== accel);
      settings.set_strv(schemaKey(key), [...kept, accel]);
    });

  row.connect("activated", () => startCapture(true));
  button("list-add-symbolic", "Add shortcut", () => startCapture(false));
  button("edit-clear-symbolic", "Remove shortcuts", () =>
    settings.set_strv(schemaKey(key), []),
  );
  button("edit-undo-symbolic", "Restore default", () =>
    settings.reset(schemaKey(key)),
  );

  const update = () => {
    let child;
    while ((child = shortcuts.get_first_child())) shortcuts.remove(child);
    const values = settings.get_strv(schemaKey(key));
    for (const accelerator of values)
      shortcuts.append(
        new Gtk.ShortcutLabel({ accelerator, valign: Gtk.Align.CENTER }),
      );
    if (!values.length)
      shortcuts.append(
        new Gtk.Label({ label: "Disabled", css_classes: ["dim-label"] }),
      );
  };
  const id = settings.connect(`changed::${schemaKey(key)}`, update);
  window.connect("close-request", () => {
    settings.disconnect(id);
    return false;
  });
  update();
  return row;
}

function capture(
  window: Adw.PreferencesWindow,
  title: string,
  bare: boolean,
  done: (accelerator: string) => void,
) {
  const dialog = new Adw.AlertDialog({
    heading: title,
    body: bare
      ? "Press the new key"
      : "Press the new shortcut, or Escape to cancel",
  });
  dialog.add_response("cancel", "Cancel");

  const controller = new Gtk.EventControllerKey({
    propagation_phase: Gtk.PropagationPhase.CAPTURE,
  });
  controller.connect("key-pressed", (_c, keyval, keycode, state) => {
    let mask = state & Gtk.accelerator_get_default_mod_mask();
    if (keyval === Gdk.KEY_Escape && !mask && !bare) {
      dialog.close();
      return Gdk.EVENT_STOP;
    }
    const [ok, base] = window.get_display().translate_key(keycode, 0, 0);
    const lower = Gdk.keyval_to_lower(ok ? base : keyval);
    const functionKey = lower >= Gdk.KEY_F1 && lower <= Gdk.KEY_F35;
    if (
      !Gtk.accelerator_valid(lower, mask) &&
      !(bare && lower === Gdk.KEY_Escape)
    )
      return Gdk.EVENT_STOP;
    if (!bare && !functionKey && !(mask & ~Gdk.ModifierType.SHIFT_MASK))
      return Gdk.EVENT_STOP;
    done(Gtk.accelerator_name(lower, mask));
    dialog.close();
    return Gdk.EVENT_STOP;
  });
  dialog.add_controller(controller);

  const surface = window.get_surface() as Gdk.Toplevel;
  surface.inhibit_system_shortcuts(null);
  dialog.connect("closed", () => surface.restore_system_shortcuts());
  dialog.present(window);
}
