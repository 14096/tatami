import {
  Container,
  activeIndex,
  focusedWindow,
  isHorizontal,
  isSplit,
  shownIndices,
  sum,
  type Hidden,
  type TreeNode,
} from "./container.js";
import { arrange, childRects, minimumSize, needed } from "./geometry.js";
import type { Arrangement, Direction, Id, Layout, Rect } from "./types.js";

const alongX = (dir: Direction) => dir === "left" || dir === "right";
export const isForward = (dir: Direction) => dir === "right" || dir === "down";

type Path = number[];

function find(node: TreeNode, id: Id): Path | null {
  if (!(node instanceof Container)) return node === id ? [] : null;
  for (const [i, child] of node.children.entries()) {
    const path = find(child.node, id);
    if (path) return [i, ...path];
  }
  return null;
}

export class Tree {
  private root = new Container("splith");
  private raised = 0;

  constructor(private hidden: Hidden = new Set()) {}

  isEmpty(): boolean {
    return !this.root.children.length;
  }

  contains(id: Id): boolean {
    return find(this.root, id) !== null;
  }

  ids(node: TreeNode = this.root): Id[] {
    return node instanceof Container
      ? node.children.flatMap((child) => this.ids(child.node))
      : [node];
  }

  focused(): Id | null {
    return focusedWindow(this.root, this.hidden);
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
      const shown = shownIndices(c, this.hidden);
      const len = shown.length;
      if (isHorizontal(c.layout) !== alongX(dir) || len < 2) continue;
      const index = shown.indexOf(path[depth]);
      const atEdge = isForward(dir) ? index + 1 === len : index === 0;
      if (atEdge && !wrap) continue;
      this.focusPath(path.slice(0, depth));
      c.focused = shown[(index + (isForward(dir) ? 1 : len - 1)) % len];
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
      const shown = shownIndices(parent, this.hidden);
      let other = shown[shown.indexOf(index) + (isForward(dir) ? 1 : -1)];
      if (other !== undefined) {
        const target = parent.children[other].node;
        if (target instanceof Container) {
          const node = parent.remove(index);
          if (other > index) other--;
          parent.focused = other;
          let at = activeIndex(target, this.hidden) + 1;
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
        shownIndices(this.root, this.hidden).length < 2)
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
      const shown = shownIndices(c, this.hidden);
      const n = shown.length;
      if (!isSplit(c.layout) || isHorizontal(c.layout) !== horizontal || n < 2)
        continue;
      const children = shown.map((i) => c.children[i]);
      const min = minimumSize(area);
      const rect = this.rectOf(path.slice(0, depth), area, gap, bar);
      const sizes = childRects(c, rect, gap, bar, min, this.hidden).map((r) =>
        horizontal ? r.w : r.h,
      );
      const needs = children.map((child) =>
        needed(child.node, horizontal, gap, bar, min, this.hidden),
      );
      const space = sum(sizes);
      const index = shown.indexOf(path[depth]);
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
      // Keeps the total, so that hidden windows return at the same share.
      const unit = sum(children.map((child) => child.weight)) / space;
      children.forEach((child, i) => {
        child.weight = (i === index ? size : sizes[i] * scale) * unit;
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
      const at = shownIndices(c, this.hidden).indexOf(i);
      rect = childRects(c, rect, gap, bar, min, this.hidden)[at];
      node = c.children[i].node;
    }
    return rect;
  }

  arrange(area: Rect, gap: number, bar: number): Arrangement {
    const result: Arrangement = { windows: [], tabs: [] };
    const min = minimumSize(area);
    arrange(this.root, area, true, gap, bar, min, this.hidden, result);
    return result;
  }
}
