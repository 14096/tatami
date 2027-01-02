export type Id = number;
export type Layout = "splith" | "splitv" | "stacked" | "tabbed";
export type Direction = "left" | "right" | "up" | "down";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Placement extends Rect {
  id: Id;
  visible: boolean;
}

export interface Tab extends Rect {
  id: Id;
  active: boolean;
}

export interface Arrangement {
  windows: Placement[];
  tabs: Tab[];
}
