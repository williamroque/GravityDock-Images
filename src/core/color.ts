export interface RgbaColor {
    r: number;
    g: number;
    b: number;
    a: number;
}

function clampByte(n: number): number {
    return Math.max(0, Math.min(255, Math.round(n)));
}

/**
 * Parses a theme-resolved or raw CSS color string (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba(), transparent).
 */
export function parseCssColor(raw: unknown, fallback: RgbaColor): RgbaColor {
    if (typeof raw !== 'string') return fallback;
    let s = raw.trim();
    if (!s || s.startsWith('theme:')) return fallback;
    if (s.startsWith('custom:')) s = s.substring(7).trim();
    const lower = s.toLowerCase();

    if (lower === 'transparent' || lower === 'none' || lower === '#00000000') {
        return { r: 0, g: 0, b: 0, a: 0 };
    }

    if (lower.startsWith('#')) {
        const h = lower.slice(1);
        if (h.length === 3) {
            return {
                r: parseInt(h[0] + h[0], 16) || 0,
                g: parseInt(h[1] + h[1], 16) || 0,
                b: parseInt(h[2] + h[2], 16) || 0,
                a: 255
            };
        }
        if (h.length === 4) {
            return {
                r: parseInt(h[0] + h[0], 16) || 0,
                g: parseInt(h[1] + h[1], 16) || 0,
                b: parseInt(h[2] + h[2], 16) || 0,
                a: parseInt(h[3] + h[3], 16) || 0
            };
        }
        if (h.length === 6) {
            return {
                r: parseInt(h.slice(0, 2), 16) || 0,
                g: parseInt(h.slice(2, 4), 16) || 0,
                b: parseInt(h.slice(4, 6), 16) || 0,
                a: 255
            };
        }
        if (h.length === 8) {
            return {
                r: parseInt(h.slice(0, 2), 16) || 0,
                g: parseInt(h.slice(2, 4), 16) || 0,
                b: parseInt(h.slice(4, 6), 16) || 0,
                a: parseInt(h.slice(6, 8), 16) || 0
            };
        }
        return fallback;
    }

    const rgbMatch = lower.match(/^rgba?\(\s*([^)]+)\s*\)$/);
    if (rgbMatch) {
        const parts = rgbMatch[1].split(/[,\s/]+/).filter(Boolean);
        if (parts.length >= 3) {
            const r = clampByte(parseFloat(parts[0]));
            const g = clampByte(parseFloat(parts[1]));
            const b = clampByte(parseFloat(parts[2]));
            let a = 255;
            if (parts[3] !== undefined) {
                const rawA = parts[3].endsWith('%')
                    ? parseFloat(parts[3]) / 100
                    : parseFloat(parts[3]);
                if (Number.isFinite(rawA)) a = clampByte(rawA * 255);
            }
            if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
                return { r, g, b, a };
            }
        }
    }

    return fallback;
}

export function rgbaToSvgPaint(color: RgbaColor): string {
    if (color.a <= 0) return 'none';
    const hex = (n: number) => clampByte(n).toString(16).padStart(2, '0');
    if (color.a >= 255) {
        return `#${hex(color.r)}${hex(color.g)}${hex(color.b)}`;
    }
    const alpha = Number((color.a / 255).toFixed(3));
    return `rgba(${clampByte(color.r)},${clampByte(color.g)},${clampByte(color.b)},${alpha})`;
}

/**
 * Computes WCAG 2.1 relative luminance in [0, 1].
 */
export function relativeLuminance(color: RgbaColor): number {
    const linearize = (channel: number): number => {
        const srgb = clampByte(channel) / 255;
        return srgb <= 0.03928 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * linearize(color.r) + 0.7152 * linearize(color.g) + 0.0722 * linearize(color.b);
}

/**
 * Computes WCAG contrast ratio in [1, 21].
 */
export function contrastRatio(a: RgbaColor, b: RgbaColor): number {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    const lighter = Math.max(la, lb);
    const darker = Math.min(la, lb);
    return (lighter + 0.05) / (darker + 0.05);
}
