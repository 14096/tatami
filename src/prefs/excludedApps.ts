import Adw from "gi://Adw";
import Gio from "gi://Gio";
import Gtk from "gi://Gtk";

export function excludedAppsGroup(settings: Gio.Settings) {
  const addButton = new Gtk.Button({
    label: "Add app",
    valign: Gtk.Align.CENTER,
  });
  const group = new Adw.PreferencesGroup({
    title: "Excluded apps",
    description: "Windows of these apps float instead of being tiled",
    header_suffix: addButton,
  });
  addButton.connect("clicked", () => chooseApp(group, settings));

  let rows: Adw.ActionRow[] = [];
  const update = () => {
    rows.forEach((row) => group.remove(row));
    const apps = Gio.AppInfo.get_all();
    rows = settings.get_strv("excluded-apps").map((id) => {
      const app = apps.find((a) => a.get_id() === id);
      const row = appRow(id, app);
      const remove = new Gtk.Button({
        icon_name: "user-trash-symbolic",
        tooltip_text: "Remove",
        valign: Gtk.Align.CENTER,
        css_classes: ["flat"],
      });
      remove.connect("clicked", () =>
        settings.set_strv(
          "excluded-apps",
          settings.get_strv("excluded-apps").filter((other) => other !== id),
        ),
      );
      row.add_suffix(remove);
      group.add(row);
      return row;
    });
  };
  const signal = settings.connect("changed::excluded-apps", update);
  group.connect("destroy", () => settings.disconnect(signal));
  update();
  return group;
}

function appRow(id: string, app: Gio.AppInfo | undefined) {
  const row = new Adw.ActionRow({
    title: app?.get_display_name() ?? id,
    use_markup: false,
  });
  const icon = app?.get_icon();
  row.add_prefix(
    icon
      ? new Gtk.Image({ gicon: icon, pixel_size: 32 })
      : new Gtk.Image({
          icon_name: "application-x-executable-symbolic",
          pixel_size: 32,
        }),
  );
  return row;
}

function chooseApp(parent: Gtk.Widget, settings: Gio.Settings) {
  const excluded = settings.get_strv("excluded-apps");
  const list = new Gtk.ListBox({
    selection_mode: Gtk.SelectionMode.NONE,
    valign: Gtk.Align.START,
    css_classes: ["boxed-list"],
    margin_top: 12,
    margin_bottom: 12,
    margin_start: 12,
    margin_end: 12,
  });
  const search = new Gtk.SearchEntry({
    placeholder_text: "Search apps",
    hexpand: true,
  });
  const header = new Adw.HeaderBar({ title_widget: search });
  const view = new Adw.ToolbarView({
    content: new Gtk.ScrolledWindow({
      child: list,
      hscrollbar_policy: Gtk.PolicyType.NEVER,
    }),
  });
  view.add_top_bar(header);
  const dialog = new Adw.Dialog({
    child: view,
    content_width: 420,
    content_height: 520,
  });

  Gio.AppInfo.get_all()
    .filter((app) => app.should_show() && !excluded.includes(app.get_id()!))
    .sort((a, b) => a.get_display_name().localeCompare(b.get_display_name()))
    .forEach((app) => {
      const id = app.get_id()!;
      const row = appRow(id, app);
      row.activatable = true;
      row.connect("activated", () => {
        settings.set_strv("excluded-apps", [
          ...settings.get_strv("excluded-apps"),
          id,
        ]);
        dialog.close();
      });
      list.append(row);
    });
  list.set_filter_func((row) =>
    (row as Adw.ActionRow).title
      .toLowerCase()
      .includes(search.text.toLowerCase()),
  );
  search.connect("search-changed", () => list.invalidate_filter());
  dialog.present(parent);
}
