// Palette model: reading/writing colors by key ("group.name") and the
// "move a set of colors together" logic that powers shades and group sliders.

import { clamp, fromHsl, formatColor, hueDiff, parseColor, toHsl, wrapHue } from "./color.js";

export const clone = (x) => JSON.parse(JSON.stringify(x));

export const splitKey = (key) => {
    const i = key.indexOf(".");
    return [key.slice(0, i), key.slice(i + 1)];
};

export const getRaw = (p, key) => {
    const [g, n] = splitKey(key);
    return p.colors?.[g]?.[n];
};
export function setRaw(p, key, value) {
    const [g, n] = splitKey(key);
    p.colors[g] ??= {};
    p.colors[g][n] = value;
}
export const getRgb = (p, key) => parseColor(getRaw(p, key));
export const getHsl = (p, key) => {
    const rgb = getRgb(p, key);
    return rgb ? toHsl(rgb) : null;
};
export function setHsl(p, key, hsl) {
    const [g, n] = splitKey(key);
    p.colors[g][n] = formatColor(fromHsl(hsl));
}

// shadows are overlays, not really "colors you pick"
const NOT_EDITABLE = /shadow/i;

export function editableKeys(p) {
    const out = [];
    for (const [group, entries] of Object.entries(p.colors ?? {})) {
        for (const [name, value] of Object.entries(entries ?? {})) {
            if (typeof value !== "string" || NOT_EDITABLE.test(name)) continue;
            if (!parseColor(value)) continue;
            out.push({ key: `${group}.${name}`, group, name });
        }
    }
    return out;
}

// ---- moving several colors as one ------------------------------------------
// beginEdit() remembers how every key differs from the first one (the "rep").
// applyEdit() puts the rep on a new color and keeps every key's offset, so the
// whole set of shades follows. Take the snapshot once per drag; re-taking it on
// every move would lose the offsets whenever a value hits black/white.

export function beginEdit(p, keys) {
    const present = keys.filter((k) => getRgb(p, k));
    if (!present.length) return null;
    const rep = getHsl(p, present[0]);
    return {
        rep,
        items: present.map((key) => {
            const m = getHsl(p, key);
            const grey = m.s < 0.02 || rep.s < 0.02; // hue means nothing for greys
            return { key, dh: grey ? 0 : hueDiff(m.h, rep.h), ds: m.s - rep.s, dl: m.l - rep.l, a: m.a };
        }),
    };
}

export function applyEdit(p, edit, target) {
    for (const it of edit.items) {
        setHsl(p, it.key, {
            h: wrapHue(target.h + it.dh),
            s: clamp(target.s + it.ds),
            l: clamp(target.l + it.dl),
            a: it.a,
        });
    }
}
