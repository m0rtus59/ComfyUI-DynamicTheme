// Pure color helpers (no DOM needed, except the optional named-color lookup).

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const wrapHue = (h) => ((h % 360) + 360) % 360;
export const hueDiff = (a, b) => {
    const d = wrapHue(a - b);
    return d > 180 ? d - 360 : d;
};

let ctx = null;
function viaCanvas(s) {
    // lets the browser resolve names like "lightgray"
    if (typeof document === "undefined" || s === "currentcolor") return null;
    ctx ??= document.createElement("canvas").getContext("2d");
    ctx.fillStyle = "#010203";
    ctx.fillStyle = s;
    const out = ctx.fillStyle;
    if (out === "#010203") return null; // rejected as invalid
    return /^(#|rgba?\()/.test(out) ? parseColor(out) : null;
}

export function parseColor(str) {
    if (typeof str !== "string") return null;
    const s = str.trim().toLowerCase();
    let m;

    if ((m = /^#([0-9a-f]+)$/.exec(s))) {
        let h = m[1];
        if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
        if (h.length !== 6 && h.length !== 8) return null;
        return {
            r: parseInt(h.slice(0, 2), 16),
            g: parseInt(h.slice(2, 4), 16),
            b: parseInt(h.slice(4, 6), 16),
            a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
        };
    }

    if ((m = /^rgba?\(([^)]+)\)$/.exec(s))) {
        const parts = m[1].split(/[\s,/]+/).filter(Boolean);
        if (parts.length < 3 || parts.length > 4) return null;
        const ch = parts.slice(0, 3).map((p) => (p.endsWith("%") ? parseFloat(p) * 2.55 : parseFloat(p)));
        let a = 1;
        if (parts[3] !== undefined) a = parts[3].endsWith("%") ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
        if ([...ch, a].some(Number.isNaN)) return null;
        return { r: Math.round(clamp(ch[0], 0, 255)), g: Math.round(clamp(ch[1], 0, 255)), b: Math.round(clamp(ch[2], 0, 255)), a: clamp(a) };
    }

    if (/^[a-z]+$/.test(s)) return viaCanvas(s);
    return null;
}

const hex2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");

export function formatColor({ r, g, b, a = 1 }) {
    if (a >= 0.995) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
    return `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${+a.toFixed(2)})`;
}

export function rgbToHsl({ r, g, b }) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0) return { h: 0, s: 0, l };
    const s = d / (1 - Math.abs(2 * l - 1));
    let h;
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return { h: wrapHue(h * 60), s: clamp(s), l };
}

export function hslToRgb({ h, s, l }) {
    h = wrapHue(h);
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r, g, b] =
        h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return { r: Math.round((r + m) * 255), g: Math.round((g + m) * 255), b: Math.round((b + m) * 255) };
}

export const toHsl = (rgb) => ({ ...rgbToHsl(rgb), a: rgb.a ?? 1 });
export const fromHsl = (hsl) => ({ ...hslToRgb(hsl), a: hsl.a ?? 1 });

export function hslToHsv({ h, s, l }) {
    const v = l + s * Math.min(l, 1 - l);
    return { h, s: v === 0 ? 0 : 2 * (1 - l / v), v };
}

export function hsvToHsl({ h, s, v }) {
    const l = v * (1 - s / 2);
    return { h, s: l === 0 || l === 1 ? 0 : (v - l) / Math.min(l, 1 - l), l };
}
