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

type TreeNode = Id | Container;

interface Child {
  node: TreeNode;
  weight: number;
}

const isSplit = (layout: Layout) => layout === "splith" || layout === "splitv";
const isHorizontal = (layout: Layout) =>
  layout === "splith" || layout === "tabbed";
const alongX = (dir: Direction) => dir === "left" || dir === "right";
export const isForward = (dir: Direction) => dir === "right" || dir === "down";
const sum = (values: number[]) =>
  values.reduce((total, value) => total + value, 0);
const totalWeight = (c: Container) =>
  sum(c.children.map((child) => child.weight));

class Container {
  children: Child[] = [];
  focused = 0;
  lastSplit: Layout;

  constructor(public layout: Layout) {
    this.lastSplit = isSplit(layout) ? layout : "splith";
  }

  setLayout(layout: Layout): void {
    if (isSplit(layout)) this.lastSplit = layout;
    this.layout = layout;
  }

  insert(index: number, node: TreeNode): void {
    const weight = this.children.length
      ? totalWeight(this) / this.children.length
      : 1;
    this.children.splice(index, 0, { node, weight });
    this.focused = index;
  }

  remove(index: number): TreeNode {
    const [child] = this.children.splice(index, 1);
    if (this.focused > index || this.focused >= this.children.length)
      this.focused = Math.max(this.focused - 1, 0);
    return child.node;
  }

  tidy(): void {
    for (let i = 0; i < this.children.length;) {
      const { node } = this.children[i];
      if (node instanceof Container) {
        node.tidy();
        if (!node.children.length) {
          this.remove(i);
          continue;
        }
      }
      i++;
    }
    const only = this.children.length === 1 ? this.children[0].node : null;
    if (only instanceof Container) {
      this.layout = only.layout;
      this.lastSplit = only.lastSplit;
      this.children = only.children;
      this.focused = only.focused;
    }
  }
}

type Path = number[];

function find(node: TreeNode, id: Id): Path | null {
  if (!(node instanceof Container)) return node === id ? [] : null;
  for (const [i, child] of node.children.entries()) {
    const path = find(child.node, id);
    if (path) return [i, ...path];
  }
  return null;
}

function focusedWindow(node: TreeNode): Id | null {
  if (!(node instanceof Container)) return node;
  const child = node.children[node.focused];
  return child ? focusedWindow(child.node) : null;
}

export class Tree {
  private root = new Container("splith");
  private raised = 0;

  isEmpty(): boolean {
    return !this.root.children.length;
  }

  contains(id: Id): boolean {
    return find(this.root, id) !== null;
  }

  focused(): Id | null {
    return focusedWindow(this.root);
  }

  orient(portrait: boolean): void {
    if (this.isEmpty()) this.root.setLayout(portrait ? "splitv" : "splith");
  }

  private node(path: Path): TreeNode {
    return path.reduce<TreeNode>(
      (node, i) => (node as Container).children[i].node,
      this.root,
    );
  }

  private container(path: Path): Container {
    const node = this.node(path);
    if (!(node instanceof Container))
      throw new Error("path does not lead to a container");
    return node;
  }

  private replace(path: Path, node: TreeNode): void {
    this.container(path.slice(0, -1)).children[path[path.length - 1]].node =
      node;
  }

  private selected(): Path | null {
    const id = this.focused();
    const path = id === null ? null : find(this.root, id);
    return path && path.slice(0, Math.max(path.length - this.raised, 0));
  }

  private focusPath(path: Path): void {
    let node: TreeNode = this.root;
    for (const i of path) {
      const c: Container = node as Container;
      c.focused = i;
      node = c.children[i].node;
    }
  }

  focus(id: Id): void {
    if (this.focused() === id) return;
    const path = find(this.root, id);
    if (path) {
      this.focusPath(path);
      this.raised = 0;
    }
  }

  focusParent(): void {
    if (this.selected()?.length) this.raised++;
  }

  focusChild(): void {
    this.raised = Math.max(this.raised - 1, 0);
  }

  insert(id: Id): void {
    const path = this.selected();
    if (path?.length) {
      const parent = path.slice(0, -1);
      this.container(parent).insert(path[path.length - 1] + 1, id);
      this.focusPath(parent);
    } else {
      this.root.insert(this.root.children.length, id);
    }
    this.raised = 0;
  }

  remove(id: Id): boolean {
    const path = find(this.root, id);
    if (!path) return false;
    this.container(path.slice(0, -1)).remove(path[path.length - 1]);
    this.root.tidy();
    this.raised = 0;
    return true;
  }

  swap(a: Id, b: Id): void {
    const pa = find(this.root, a);
    const pb = find(this.root, b);
    if (pa && pb) {
      this.replace(pa, b);
      this.replace(pb, a);
      this.focusPath(pb);
    }
  }

  split(layout: Layout): void {
    const path = this.selected();
    if (!path) {
      this.root.setLayout(layout);
      return;
    }
    if (path.length) {
      const parent = this.container(path.slice(0, -1));
      if (parent.children.length === 1) {
        parent.setLayout(layout);
        return;
      }
    }
    const wrapper = new Container(layout);
    if (path.length) {
      wrapper.insert(0, this.node(path));
      this.replace(path, wrapper);
    } else {
      wrapper.insert(0, this.root);
      this.root = wrapper;
      this.raised = 0;
    }
  }

  private parentOfSelection(): Container {
    return this.container((this.selected() ?? []).slice(0, -1));
  }

  setLayout(layout: Layout): void {
    this.parentOfSelection().setLayout(layout);
  }

  toggleSplit(): void {
    const c = this.parentOfSelection();
    const next =
      c.layout === "splith"
        ? "splitv"
        : c.layout === "splitv"
          ? "splith"
          : c.lastSplit;
    c.setLayout(next);
  }

  focusDir(dir: Direction, wrap: boolean): boolean {
    const path = this.selected();
    if (!path) return false;
    for (let depth = path.length - 1; depth >= 0; depth--) {
      const c = this.container(path.slice(0, depth));
      const len = c.children.length;
      if (isHorizontal(c.layout) !== alongX(dir) || len < 2) continue;
      const index = path[depth];
      const atEdge = isForward(dir) ? index + 1 === len : index === 0;
      if (atEdge && !wrap) continue;
      this.focusPath(path.slice(0, depth));
      c.focused = (index + (isForward(dir) ? 1 : len - 1)) % len;
      this.raised = 0;
      return true;
    }
    return false;
  }

  moveDir(dir: Direction): boolean {
    const path = this.selected();
    if (!path?.length) return false;
    const index = path[path.length - 1];
    const parentPath = path.slice(0, -1);
    const parent = this.container(parentPath);
    const step = isForward(dir) ? 1 : 0;

    if (isHorizontal(parent.layout) === alongX(dir)) {
      let other = index + (isForward(dir) ? 1 : -1);
      if (other >= 0 && other < parent.children.length) {
        const target = parent.children[other].node;
        if (target instanceof Container) {
          const node = parent.remove(index);
          if (other > index) other--;
          parent.focused = other;
          let at = target.focused + 1;
          if (isHorizontal(target.layout) === alongX(dir))
            at = isForward(dir) ? 0 : target.children.length;
          target.insert(at, node);
          this.focusPath(parentPath);
        } else {
          [parent.children[index], parent.children[other]] = [
            parent.children[other],
            parent.children[index],
          ];
          parent.focused = other;
        }
        this.finishMove();
        return true;
      }
    }

    for (let depth = parentPath.length - 1; depth >= 0; depth--) {
      const ancestor = this.container(path.slice(0, depth));
      if (isHorizontal(ancestor.layout) !== alongX(dir)) continue;
      const at = path[depth] + step;
      const node = parent.remove(index);
      this.focusPath(path.slice(0, depth));
      ancestor.insert(at, node);
      this.finishMove();
      return true;
    }

    if (
      !parentPath.length &&
      (isHorizontal(this.root.layout) === alongX(dir) ||
        this.root.children.length < 2)
    )
      return false;
    const node = parent.remove(index);
    const root = new Container(alongX(dir) ? "splith" : "splitv");
    root.insert(0, this.root);
    root.insert(step, node);
    this.root = root;
    this.finishMove();
    return true;
  }

  private finishMove(): void {
    const focused = this.focused();
    this.root.tidy();
    this.raised = 0;
    const path = focused === null ? null : find(this.root, focused);
    if (path) this.focusPath(path);
  }

  resize(
    horizontal: boolean,
    delta: number,
    area: Rect,
    gap: number,
    bar: number,
  ): void {
    const path = this.selected();
    if (!path) return;
    for (let depth = path.length - 1; depth >= 0; depth--) {
      const c = this.container(path.slice(0, depth));
      const n = c.children.length;
      if (!isSplit(c.layout) || isHorizontal(c.layout) !== horizontal || n < 2)
        continue;
      const min = minimumSize(area);
      const rect = this.rectOf(path.slice(0, depth), area, gap, bar);
      const sizes = childRects(c, rect, gap, bar, min).map((r) =>
        horizontal ? r.w : r.h,
      );
      const needs = c.children.map((child) =>
        needed(child.node, horizontal, gap, bar, min),
      );
      const space = sum(sizes);
      const index = path[depth];
      const old = sizes[index];
      const kept = Math.max(
        ...needs.map((need, i) => (i === index ? 0 : need / sizes[i])),
      );
      const max = space - (space - old) * Math.min(kept, 1);
      const size =
        delta > 0
          ? Math.max(old, Math.min(old + delta, max))
          : Math.min(old, Math.max(old + delta, needs[index]));
      if (size === old) return;
      const scale = (space - size) / (space - old);
      c.children.forEach((child, i) => {
        child.weight = i === index ? size : sizes[i] * scale;
      });
      return;
    }
  }

  private rectOf(path: Path, area: Rect, gap: number, bar: number): Rect {
    const min = minimumSize(area);
    let node: TreeNode = this.root;
    let rect = area;
    for (const i of path) {
      const c: Container = node as Container;
      rect = childRects(c, rect, gap, bar, min)[i];
      node = c.children[i].node;
    }
    return rect;
  }

  arrange(area: Rect, gap: number, bar: number): Arrangement {
    const result: Arrangement = { windows: [], tabs: [] };
    arrange(this.root, area, true, gap, bar, minimumSize(area), result);
    return result;
  }
}

const minimumSize = (area: Rect) => ({ w: area.w * 0.05, h: area.h * 0.05 });

type Size = ReturnType<typeof minimumSize>;

function needed(
  node: TreeNode,
  horizontal: boolean,
  gap: number,
  bar: number,
  min: Size,
): number {
  if (!(node instanceof Container)) return horizontal ? min.w : min.h;
  const needs = node.children.map((child) =>
    needed(child.node, horizontal, gap, bar, min),
  );
  if (isSplit(node.layout)) {
    return isHorizontal(node.layout) === horizontal
      ? sum(needs) + gap * (needs.length - 1)
      : Math.max(...needs);
  }
  const header = node.layout === "stacked" ? bar * needs.length : bar;
  return Math.max(...needs) + (horizontal ? 0 : header);
}

function share(space: number, weights: number[], needs: number[]): number[] {
  const required = sum(needs);
  if (required >= space) return needs.map((need) => (space * need) / required);
  const fixed = new Set<number>();
  for (;;) {
    const free = space - sum(needs.filter((_, i) => fixed.has(i)));
    const total = sum(weights.filter((_, i) => !fixed.has(i)));
    const sizes = weights.map((weight, i) =>
      fixed.has(i) ? needs[i] : (free * weight) / total,
    );
    const small = sizes.flatMap((size, i) =>
      size < needs[i] && !fixed.has(i) ? [i] : [],
    );
    if (!small.length) return sizes;
    small.forEach((i) => fixed.add(i));
  }
}

function childRects(
  c: Container,
  area: Rect,
  gap: number,
  bar: number,
  min: Size,
): Rect[] {
  const n = c.children.length;
  if (!isSplit(c.layout)) {
    const header = c.layout === "stacked" ? bar * n : bar;
    return c.children.map(() => ({
      ...area,
      y: area.y + header,
      h: Math.max(area.h - header, 1),
    }));
  }
  const horizontal = isHorizontal(c.layout);
  const space = Math.max((horizontal ? area.w : area.h) - gap * (n - 1), 0);
  const sizes = share(
    space,
    c.children.map((child) => child.weight),
    c.children.map((child) => needed(child.node, horizontal, gap, bar, min)),
  );
  let used = 0;
  return sizes.map((size, i) => {
    const start = Math.round(used) + gap * i;
    used += size;
    const length = Math.max(Math.round(used) + gap * i - start, 1);
    return horizontal
      ? { ...area, x: area.x + start, w: length }
      : { ...area, y: area.y + start, h: length };
  });
}

function arrange(
  node: TreeNode,
  area: Rect,
  visible: boolean,
  gap: number,
  bar: number,
  min: Size,
  result: Arrangement,
): void {
  if (!(node instanceof Container)) {
    result.windows.push({ id: node, ...area, visible });
    return;
  }
  const n = node.children.length;
  const rects = childRects(node, area, gap, bar, min);
  node.children.forEach((child, i) => {
    const active = i === node.focused;
    const id = focusedWindow(child.node);
    if (visible && !isSplit(node.layout) && id !== null) {
      const start = Math.trunc((area.w * i) / n);
      const end = Math.trunc((area.w * (i + 1)) / n);
      const rect =
        node.layout === "stacked"
          ? { ...area, y: area.y + bar * i, h: bar }
          : { x: area.x + start, w: end - start, y: area.y, h: bar };
      result.tabs.push({ id, ...rect, active });
    }
    const shown = visible && (isSplit(node.layout) || active);
    arrange(child.node, rects[i], shown, gap, bar, min, result);
  });
}
