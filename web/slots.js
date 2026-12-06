// What the "Main" tab shows: three families (Background / Accent / Text),
// each with one main color and its shades. A slot is a named bundle of palette
// keys. Keys that a palette doesn't have are simply skipped.

import { clamp, toHsl, wrapHue } from "./color.js";
import { applyEdit, beginEdit, clone, getHsl, getRgb, setHsl } from "./model.js";

export const FAMILIES = [
    { id: "bg", label: "Background" },
    { id: "accent", label: "Accent" },
    { id: "text", label: "Text" },
];

const L = (n) => `litegraph_base.${n}`;
const C = (n) => `comfy_base.${n}`;
const T = (n) => `theme.${n}`;

// The first slot of each family is its "main" color.
export const SLOTS = [
    { id: "bg", family: "bg", main: true, label: "Background", keys: [T("background"), C("comfy-menu-bg")] },
    { id: "canvas", family: "bg", label: "Canvas", keys: [L("CLEAR_BACKGROUND_COLOR"), C("bg-color")] },
    { id: "surface", family: "bg", label: "Cards & surfaces", keys: [T("card"), T("secondary"), C("comfy-menu-secondary-bg")] },
    { id: "nodes", family: "bg", label: "Nodes", keys: [L("NODE_DEFAULT_BGCOLOR"), L("NODE_DEFAULT_COLOR"), T("node"), T("node-header")] },
    { id: "inputs", family: "bg", label: "Inputs & widgets", keys: [C("comfy-input-bg"), L("WIDGET_BGCOLOR"), C("tr-even-bg-color")] },
    { id: "hover", family: "bg", label: "Hover & muted", keys: [T("muted"), T("accent"), C("content-bg"), C("tr-odd-bg-color"), C("content-hover-bg"), C("comfy-menu-hover-bg")] },
    { id: "border", family: "bg", label: "Borders", keys: [T("border"), C("border-color"), L("WIDGET_OUTLINE_COLOR"), T("node-border"), L("NODE_DEFAULT_BOXCOLOR")] },

    { id: "accent", family: "accent", main: true, label: "Accent", keys: [T("primary"), T("ring")] },
    { id: "link", family: "accent", label: "Link", keys: [L("LINK_COLOR")] },
    { id: "linkActive", family: "accent", label: "Active link", keys: [L("CONNECTING_LINK_COLOR")] },
    { id: "linkEvent", family: "accent", label: "Event link", keys: [L("EVENT_LINK_COLOR")] },

    {
        id: "text", family: "text", main: true, label: "Text",
        keys: [T("foreground"), C("fg-color"), C("content-fg"), C("content-hover-fg"), L("NODE_SELECTED_TITLE_COLOR"), L("NODE_TEXT_HIGHLIGHT_COLOR")],
    },
    { id: "inputText", family: "text", label: "Input text", keys: [C("input-text"), L("WIDGET_TEXT_COLOR")] },
    {
        id: "textDim", family: "text", label: "Secondary text",
        keys: [C("descrip-text"), C("drag-text"), T("muted-foreground"), T("node-foreground"), L("NODE_TEXT_COLOR"), L("NODE_TITLE_COLOR"), L("WIDGET_SECONDARY_TEXT_COLOR")],
    },
    { id: "textDisabled", family: "text", label: "Disabled text", keys: [L("WIDGET_DISABLED_TEXT_COLOR")] },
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
    { id: "bgLight", label: "Background brightness", hint: "all background shades lighter / darker", min: -30, max: 30, unit: "%" },
    { id: "bgTint", label: "Background tint", hint: "more or less color in the greys", min: -20, max: 40, unit: "%" },
    { id: "contrast", label: "Contrast", hint: "text and background move apart (or together)", min: -40, max: 40, unit: "%" },
    { id: "textSoft", label: "Text softness", hint: "secondary text fades into the background", min: -40, max: 60, unit: "%" },
    { id: "accentSat", label: "Accent vibrancy", hint: "accent + links more / less saturated", min: -50, max: 50, unit: "%" },
    { id: "accentHue", label: "Accent hue", hint: "spin accent + links around the color wheel", min: -180, max: 180, unit: "°" },
];

const FAMILY_OF = new Map();
for (const s of SLOTS) for (const k of s.keys) if (!FAMILY_OF.has(k)) FAMILY_OF.set(k, s);

export function applySliders(base, v) {
    const out = clone(base);
    if (Object.values(v).every((x) => !x)) return out;

    const bgRep = slotColor(base, slotById("bg")) ?? slotColor(base, slotById("canvas"));
    const bgL = bgRep?.l ?? 0.1;
    const dir = bgL < 0.5 ? 1 : -1; // dark theme: "more contrast" = brighter text
    const tint =
        SLOTS.filter((s) => s.family === "bg")
            .map((s) => slotColor(base, s))
            .find((c) => c && c.s > 0.05)?.h ?? 220;

    for (const [key, slot] of FAMILY_OF) {
        const c0 = getHsl(base, key);
        if (!c0) continue;
        const c = { ...c0 };

        if (slot.family === "bg") {
            c.l += (v.bgLight ?? 0) / 100 - dir * (v.contrast ?? 0) / 200;
            if (v.bgTint) {
                if (c.s < 0.02) c.h = tint;
                c.s += v.bgTint / 100;
            }
        } else if (slot.family === "text") {
            c.l += dir * (v.contrast ?? 0) / 100;
            if (slot.id === "textDim" || slot.id === "textDisabled") c.l += (bgL - c.l) * (v.textSoft ?? 0) / 100;
        } else if (slot.family === "accent" && c.s > 0.02) {
            c.s += (v.accentSat ?? 0) / 100;
            c.h = wrapHue(c.h + (v.accentHue ?? 0));
        }

        c.l = clamp(c.l);
        c.s = clamp(c.s);
        if (c.l !== c0.l || c.s !== c0.s || c.h !== c0.h) setHsl(out, key, c);
    }
    return out;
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
