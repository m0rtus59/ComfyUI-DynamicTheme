// What the "Main" tab shows: three families (Background / Accent / Text),
// each with one main color and its shades. A slot is a named bundle of palette
// keys. Keys that a palette doesn't have are simply skipped.

import { clamp, toHsl, wrapHue } from "./color.js";
import { applyEdit, beginEdit, clone, getHsl, getRgb, setHsl } from "./model.js";

export const FAMILIES = [
    { id: "canvas", label: "Canvas" },
    { id: "ui", label: "Interface" },
    { id: "accent", label: "Accent" },
    { id: "links", label: "Links" },
    { id: "text", label: "Text" },
];

const L = (n) => `litegraph_base.${n}`;
const C = (n) => `comfy_base.${n}`;
const T = (n) => `theme.${n}`;

// The first slot of each family is its "main" color. `where` says what it styles
// in ComfyUI (from how often the frontend uses each token), shown in the editor.
export const SLOTS = [
    // the workspace behind the nodes
    {
        id: "canvas", family: "canvas", main: true, label: "Background",
        keys: [L("CLEAR_BACKGROUND_COLOR"), C("bg-color")],
        where: "The workspace behind your nodes. It's ignored while a canvas wallpaper is active (see the checks below).",
    },

    // everything drawn on top: panels, menus, cards, nodes, inputs
    {
        id: "ui", family: "ui", main: true, label: "Panels & menus",
        keys: [T("background"), C("comfy-menu-bg"), C("tr-even-bg-color")],
        where: "Panels, menus, dialogs and the top bar (popups and tooltips follow it too), and the page itself, which shows through a transparent canvas.",
    },
    {
        id: "secondary", family: "ui", label: "Sidebars & buttons",
        keys: [T("secondary"), C("content-bg"), C("tr-odd-bg-color")],
        where: "Some buttons, dropdown menus and search fields inside menus and dialogs. Not the workflow itself.",
    },
    {
        id: "hover", family: "ui", label: "Hover highlight",
        keys: [T("accent"), C("content-hover-bg"), C("comfy-menu-hover-bg")],
        where: "What lights up under the mouse in menus and sidebars.",
    },
    {
        id: "muted", family: "ui", label: "Selected & muted",
        keys: [T("muted")],
        where: "Selected buttons in menus and sidebars, and scroll indicators. Not the nodes.",
    },
    {
        id: "popover", family: "ui", label: "Popups & tooltips",
        keys: [T("popover")],
        where: "Popovers, dropdown lists and tooltips. Only present when the palette sets it; otherwise popups follow Panels & menus.",
    },
    {
        id: "cards", family: "ui", label: "Cards & legacy panels",
        keys: [T("card"), C("comfy-menu-secondary-bg")],
        where: "Card backgrounds and some buttons in extensions that use the older style (like Comfy Sidebar), and the category side panel inside Settings and Node Manager.",
    },
    {
        id: "inputs", family: "ui", label: "Inputs & widgets",
        keys: [T("input"), C("comfy-input-bg"), L("WIDGET_BGCOLOR")],
        where: "Input fields and widgets in the workflow (and in extensions that reuse them, including this editor).",
    },
    {
        id: "nodes", family: "ui", label: "Nodes",
        keys: [L("NODE_DEFAULT_BGCOLOR"), L("NODE_DEFAULT_COLOR"), T("node"), T("node-header")],
        where: "Node bodies and title bars on the canvas.",
    },
    {
        id: "border", family: "ui", label: "Borders",
        keys: [T("border"), C("border-color"), L("WIDGET_OUTLINE_COLOR"), T("node-border"), L("NODE_DEFAULT_BOXCOLOR")],
        where: "Outlines, separators and node borders.",
    },

    {
        id: "accent", family: "accent", main: true, label: "Accent",
        keys: [T("primary"), T("ring")],
        where: "Primary buttons, selections and focus rings.",
    },

    {
        id: "link", family: "links", main: true, label: "Link",
        keys: [L("LINK_COLOR")],
        where: "The default color of connections between nodes. Links of typed slots (IMAGE, LATENT…) use their own colors, found in the Extended tab under Slot types.",
    },
    { id: "linkActive", family: "links", label: "Active link", keys: [L("CONNECTING_LINK_COLOR")], where: "The link you're dragging out of a slot." },
    { id: "linkEvent", family: "links", label: "Event link", keys: [L("EVENT_LINK_COLOR")], where: "Links between event slots, which only a few nodes use." },

    {
        id: "text", family: "text", main: true, label: "Text",
        keys: [T("foreground"), C("fg-color"), C("content-fg"), C("content-hover-fg"), L("NODE_SELECTED_TITLE_COLOR"), L("NODE_TEXT_HIGHLIGHT_COLOR")],
        where: "Main text everywhere, and selected node titles.",
    },
    { id: "inputText", family: "text", label: "Input text", keys: [C("input-text"), L("WIDGET_TEXT_COLOR")], where: "Text typed into fields and widgets." },
    {
        id: "textDim", family: "text", label: "Secondary text",
        keys: [C("descrip-text"), C("drag-text"), T("muted-foreground"), T("node-foreground"), L("NODE_TEXT_COLOR"), L("NODE_TITLE_COLOR"), L("WIDGET_SECONDARY_TEXT_COLOR")],
        where: "Descriptions, hints, node titles and widget labels.",
    },
    { id: "textDisabled", family: "text", label: "Disabled text", keys: [L("WIDGET_DISABLED_TEXT_COLOR")], where: "Greyed-out widgets." },
];

export const slotById = (id) => SLOTS.find((s) => s.id === id);
export const slotsOf = (family) => SLOTS.filter((s) => s.family === family);
export const slotKeys = (p, slot) => slot.keys.filter((k) => getRgb(p, k));
export const slotColor = (p, slot) => {
    const k = slotKeys(p, slot)[0];
    return k ? getHsl(p, k) : null;
};

// keys to move when the user drags a slot's color
export function selectionKeys(p, slot, followShades) {
    if (slot.main && followShades) {
        const fam = slotsOf(slot.family);
        return [...new Set([...fam.filter((s) => s.main), ...fam.filter((s) => !s.main)].flatMap((s) => slotKeys(p, s)))];
    }
    return slotKeys(p, slot);
}

// ---- group sliders ----------------------------------------------------------
// Each slider nudges every key of one or more families. They always work on a
// snapshot ("base"), so dragging back to 0 restores the colors exactly.

export const SLIDERS = [
    { id: "uiLight", label: "Interface brightness", hint: "panels, cards, nodes… the canvas stays put", min: -30, max: 30, unit: "%" },
    { id: "uiTint", label: "Interface tint", hint: "more or less color in the greys", min: -20, max: 40, unit: "%" },
    { id: "uiHue", label: "Interface hue", hint: "spin the interface colors (greys get a light tint)", min: -180, max: 180, unit: "°" },
    { id: "canvasLight", label: "Canvas brightness", hint: "only the workspace behind the nodes", min: -30, max: 30, unit: "%" },
    { id: "contrast", label: "Contrast", hint: "text and interface move apart (or together)", min: -40, max: 40, unit: "%" },
    { id: "textSoft", label: "Text softness", hint: "secondary text fades into the interface", min: -40, max: 60, unit: "%" },
    { id: "accentSat", label: "Accent vibrancy", hint: "accent + links more / less saturated", min: -50, max: 50, unit: "%" },
    { id: "accentHue", label: "Accent hue", hint: "spin accent + links around the color wheel", min: -180, max: 180, unit: "°" },
];

const FAMILY_OF = new Map();
for (const s of SLOTS) for (const k of s.keys) if (!FAMILY_OF.has(k)) FAMILY_OF.set(k, s);

export function applySliders(base, v) {
    const out = clone(base);
    if (Object.values(v).every((x) => !x)) return out;

    const ref = slotColor(base, slotById("ui")) ?? slotColor(base, slotById("canvas"));
    const uiL = ref?.l ?? 0.1;
    const dir = uiL < 0.5 ? 1 : -1; // dark theme: "more contrast" = brighter text
    const tintBase =
        slotsOf("ui")
            .map((s) => slotColor(base, s))
            .find((c) => c && c.s > 0.05)?.h ?? 220;
    const tintHue = wrapHue(tintBase + (v.uiHue ?? 0));

    for (const [key, slot] of FAMILY_OF) {
        const c0 = getHsl(base, key);
        if (!c0) continue;
        const c = { ...c0 };

        if (slot.family === "canvas") {
            c.l += (v.canvasLight ?? 0) / 100;
        } else if (slot.family === "ui") {
            c.l += (v.uiLight ?? 0) / 100 - (dir * (v.contrast ?? 0)) / 200;
            if (v.uiHue) {
                c.h = c.s > 0.02 ? wrapHue(c.h + v.uiHue) : tintHue;
                // stock "greys" are only ~4% saturated; spinning their hue would show nothing
                c.s = Math.max(c.s, 0.12);
            } else if (v.uiTint && c.s < 0.02) {
                c.h = tintHue; // greys have no hue, so tint needs one
            }
            if (v.uiTint) c.s += v.uiTint / 100;
        } else if (slot.family === "text") {
            c.l += (dir * (v.contrast ?? 0)) / 100;
            if (slot.id === "textDim" || slot.id === "textDisabled") c.l += ((uiL - c.l) * (v.textSoft ?? 0)) / 100;
        } else if ((slot.family === "accent" || slot.family === "links") && c.s > 0.02) {
            c.s += (v.accentSat ?? 0) / 100;
            c.h = wrapHue(c.h + (v.accentHue ?? 0));
        }

        c.l = clamp(c.l);
        c.s = clamp(c.s);
        if (c.l !== c0.l || c.s !== c0.s || c.h !== c0.h) setHsl(out, key, c);
    }
    return out;
}

// Flip lightness of every color in a family (white text -> black text, ...).
export function invertFamily(p, familyId) {
    const keys = new Set(slotsOf(familyId).flatMap((s) => slotKeys(p, s)));
    for (const key of keys) {
        const c = getHsl(p, key);
        setHsl(p, key, { ...c, l: 1 - c.l });
    }
}

// ---- color theory -----------------------------------------------------------
// Re-colors the three link slots from the accent's hue.

export const HARMONIES = [
    { id: "mono", label: "Monochrome", offsets: [0, 0, 0], hint: "all links share the accent hue" },
    { id: "analogous", label: "Analogous", offsets: [-30, 0, 30], hint: "neighbours on the color wheel" },
    { id: "complementary", label: "Complementary", offsets: [0, 180, 180], hint: "opposite the accent" },
    { id: "split", label: "Split-complementary", offsets: [0, 150, 210], hint: "the two colors flanking the opposite" },
    { id: "triadic", label: "Triadic", offsets: [0, 120, 240], hint: "evenly spaced, 120° apart" },
];

const HARMONY_TARGETS = ["link", "linkActive", "linkEvent"];

export function applyHarmony(p, harmony) {
    const accent = slotColor(p, slotById("accent"));
    if (!accent) return;
    HARMONY_TARGETS.forEach((id, i) => {
        const slot = slotById(id);
        const edit = beginEdit(p, slotKeys(p, slot));
        if (!edit) return;
        applyEdit(p, edit, {
            h: wrapHue(accent.h + harmony.offsets[i]),
            s: clamp(accent.s * 0.9, 0.35, 0.9),
            l: clamp(accent.l, 0.4, 0.7),
        });
    });
}
