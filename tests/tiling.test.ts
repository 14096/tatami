import assert from 'node:assert/strict';
import {test} from 'node:test';

import type {Id, Rect} from '../src/tree.js';
import {Wm} from '../src/wm.js';

const AREA: Rect = {x: 0, y: 0, w: 1200, h: 800};
const KEY = '0:0';

const add = (wm: Wm, id: Id) => wm.add(KEY, id, false, false);
const arrange = (wm: Wm) => wm.arrange(KEY, AREA, 0, 20);

function setup(n: number): Wm {
    const wm = new Wm();
    for (let id = 1; id <= n; id++)
        add(wm, id);
    return wm;
}

function rect(wm: Wm, id: Id): number[] {
    const r = arrange(wm).windows.find(w => w.id === id)!;
    return [r.x, r.y, r.w, r.h];
}

test('windows share the width', () => {
    const wm = setup(3);
    assert.deepEqual(rect(wm, 1), [0, 0, 400, 800]);
    assert.deepEqual(rect(wm, 3), [800, 0, 400, 800]);
});

test('split vertical nests the next window', () => {
    const wm = setup(2);
    wm.split(KEY, 'splitv');
    add(wm, 3);
    assert.deepEqual(rect(wm, 2), [600, 0, 600, 400]);
    assert.deepEqual(rect(wm, 3), [600, 400, 600, 400]);
});

test('focus moves, wraps and reports edges', () => {
    const wm = setup(3);
    assert.equal(wm.focusDir(3, 'right', false), null);
    assert.equal(wm.focusDir(3, 'right', true), 1);
    assert.equal(wm.focusDir(1, 'right', false), 2);
});

test('move swaps, then stops at the edge', () => {
    const wm = setup(2);
    assert.equal(wm.moveDir(2, 'left'), true);
    assert.deepEqual(rect(wm, 2), [0, 0, 600, 800]);
    assert.equal(wm.moveDir(2, 'left'), false);
});

test('move down splits the output, and back', () => {
    const wm = setup(3);
    wm.moveDir(3, 'down');
    assert.deepEqual(rect(wm, 3), [0, 400, 1200, 400]);
    assert.deepEqual(rect(wm, 2), [600, 0, 600, 400]);
    wm.moveDir(3, 'up');
    assert.equal(rect(wm, 3)[1], 0);
});

test('move enters a neighbouring container', () => {
    const wm = setup(2);
    wm.split(KEY, 'splitv');
    add(wm, 3);
    wm.moveDir(1, 'right');
    assert.equal(arrange(wm).windows.length, 3);
    assert.equal(rect(wm, 1)[2], 1200);
});

test('tabbed and stacked show one window', () => {
    const wm = setup(3);
    wm.setLayout(KEY, 'tabbed');
    const {tabs, windows} = arrange(wm);
    assert.equal(tabs.length, 3);
    assert.equal(windows.filter(w => w.visible).length, 1);
    assert.deepEqual(rect(wm, 1), [0, 20, 1200, 780]);

    wm.setLayout(KEY, 'stacked');
    assert.deepEqual(rect(wm, 1), [0, 60, 1200, 740]);

    wm.toggleSplit(KEY);
    assert.deepEqual(rect(wm, 1), [0, 0, 400, 800]);
});

test('resize is in pixels and clamped', () => {
    const wm = setup(2);
    wm.resize(1, true, 100, AREA, 0);
    assert.equal(rect(wm, 1)[2], 700);
    wm.resize(1, true, 5000, AREA, 0);
    assert.equal(rect(wm, 1)[2], 1140);
});

test('resize keeps nested windows usable', () => {
    const wm = setup(2);
    wm.split(KEY, 'splitv');
    add(wm, 3);
    wm.split(KEY, 'splith');
    add(wm, 4);
    add(wm, 5);
    for (let i = 0; i < 100; i++)
        wm.resize(1, true, 30, AREA, 40);
    for (const {w, h} of wm.arrange(KEY, AREA, 40, 20).windows)
        assert.ok(w >= 60 && h >= 40, `${w}x${h}`);
});

test('removing windows reflows', () => {
    const wm = setup(3);
    wm.remove(2);
    assert.deepEqual(rect(wm, 3), [600, 0, 600, 800]);
});

test('focus parent selects a container', () => {
    const wm = setup(2);
    wm.split(KEY, 'splitv');
    add(wm, 3);
    wm.focusParent(3);
    wm.focus(3);
    wm.moveDir(3, 'left');
    assert.deepEqual(rect(wm, 2), [0, 0, 600, 400]);
    assert.deepEqual(rect(wm, 1), [600, 0, 600, 800]);
});

test('floating windows are not tiled', () => {
    const wm = setup(2);
    assert.equal(wm.toggleFloating(2), true);
    assert.equal(arrange(wm).windows.length, 1);
});
