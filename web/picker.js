// One color picker for everything: saturation/brightness square, hue slider,
// hex field, and a "was → now" preview. Emits HSL.

import { clamp, formatColor, hslToHsv, hslToRgb, hsvToHsl, parseColor, toHsl } from "./color.js";

function el(tag, props = {}, ...kids) {
    const { style, dataset, ...rest } = props;
    const node = Object.assign(document.createElement(tag), rest);
    if (style) Object.assign(node.style, style);
    if (dataset) Object.assign(node.dataset, dataset);
    node.append(...kids);
    return node;
}

export function createPicker({ onChange }) {
    let h = 0, s = 0, v = 1;
    let was = null;

    const knob = el("div", { className: "dt-knob" });
    const sv = el("div", { className: "dt-sv" }, knob);
    const hue = el("input", { type: "range", min: 0, max: 360, step: 1, className: "dt-hue", title: "Hue" });
    const hex = el("input", { type: "text", className: "dt-hex", spellcheck: false, maxLength: 7, title: "Hex color" });
    const swatchWas = el("button", { type: "button", className: "dt-swatch dt-was", title: "Click to go back to this color" });
    const swatchNow = el("div", { className: "dt-swatch dt-now", title: "Current color" });
    const root = el(
        "div",
        { className: "dt-picker" },
        sv,
        hue,
        el("div", { className: "dt-pickrow" }, swatchWas, el("span", { className: "dt-arrow", textContent: "→" }), swatchNow, hex)
    );

    const hsl = () => hsvToHsl({ h, s, v });
    const css = () => formatColor(hslToRgb(hsl()));

    function paint(skipHex = false) {
        sv.style.backgroundColor = `hsl(${h} 100% 50%)`;
        knob.style.left = `${s * 100}%`;
        knob.style.top = `${(1 - v) * 100}%`;
        hue.value = h;
        swatchNow.style.background = css();
        if (!skipHex) hex.value = css();
    }

    const emit = (skipHex) => {
        paint(skipHex);
        onChange(hsl());
    };

    let dragging = false;
    const move = (e) => {
        const r = sv.getBoundingClientRect();
        s = clamp((e.clientX - r.left) / r.width);
        v = 1 - clamp((e.clientY - r.top) / r.height);
        emit();
    };
    sv.addEventListener("pointerdown", (e) => {
        dragging = true;
        sv.setPointerCapture(e.pointerId);
        move(e);
    });
    sv.addEventListener("pointermove", (e) => dragging && move(e));
    sv.addEventListener("pointerup", () => (dragging = false));
    sv.addEventListener("pointercancel", () => (dragging = false));

    hue.addEventListener("input", () => {
        h = Number(hue.value);
        emit();
    });

    hex.addEventListener("input", () => {
        const text = hex.value.startsWith("#") ? hex.value : `#${hex.value}`;
        if (!/^#[0-9a-f]{6}$/i.test(text)) return;
        const c = toHsl(parseColor(text));
        const next = hslToHsv(c);
        if (next.s > 0.01 && next.v > 0.01) h = next.h; // greys keep the current hue
        s = next.s;
        v = next.v;
        emit(true);
    });
    hex.addEventListener("blur", () => (hex.value = css()));

    swatchWas.addEventListener("click", () => {
        if (!was) return;
        api.set(was);
        onChange(hsl());
    });

    const api = {
        el: root,
        // external color (new selection, slider moved...)
        set(color) {
            const next = hslToHsv(color);
            if (next.s > 0.01 && next.v > 0.01) h = next.h; // greys keep the current hue
            s = next.s;
            v = next.v;
            paint();
        },
        // remember the color shown as "was"
        setWas(color) {
            was = { ...color };
            swatchWas.style.background = formatColor(hslToRgb(color));
        },
    };
    return api;
}
