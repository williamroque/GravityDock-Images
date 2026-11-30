import { encode, type QrCodeGenerateResult } from 'uqr';
import { pngCodec } from '../codecs/png';
import { toBase64 } from '../interop/base64';
import { isImage, type TRImage } from '../model/image';
import { prepareForEncode } from './convert';
import { contrastRatio, parseCssColor, relativeLuminance, rgbaToSvgPaint, type RgbaColor } from './color';

export type QrEccLevel = 'auto' | 'L' | 'M' | 'Q' | 'H';
export type QrModuleStyle = 'square' | 'rounded' | 'dots' | 'diamond' | 'fluid';
export type QrFinderFrameStyle = 'square' | 'rounded' | 'circle' | 'leaf';
export type QrFinderDotStyle = 'square' | 'rounded' | 'circle' | 'diamond';
export type QrLogoShape = 'none' | 'square' | 'rounded' | 'circle';

export interface QrLogoInput {
    kind: 'image' | 'svg';
    href: string;
}

export interface QrRenderOptions {
    data: string;
    size: number;
    snapToGrid?: boolean;
    ecc: QrEccLevel;
    minVersion: number;
    quietZone: number;
    foregroundColor: string;
    backgroundColor: string;
    finderColor: string;
    gradientColor?: string;
    gradientAngle: number;
    moduleStyle: QrModuleStyle;
    finderFrameStyle: QrFinderFrameStyle;
    finderDotStyle: QrFinderDotStyle;
    logo?: QrLogoInput | null;
    logoScale: number;
    logoPadding: number;
    logoShape: QrLogoShape;
    logoBackgroundColor: string;
}

export interface QrRenderResult {
    svg: string;
    pixelSize: number;
    version: number;
    matrixSize: number;
    effectiveEcc: 'L' | 'M' | 'Q' | 'H';
    maskPattern: number;
    contrastRatio: number;
    isInverted: boolean;
    warnings: string[];
}

const POSITION_MODULE_TYPE = 2;
const DEFAULT_FG: RgbaColor = { r: 17, g: 24, b: 39, a: 255 };
const DEFAULT_BG: RgbaColor = { r: 255, g: 255, b: 255, a: 255 };

function fmt(n: number): string {
    return Number.isInteger(n) ? String(n) : Number(n.toFixed(4)).toString();
}

function roundedRectPath(x: number, y: number, w: number, h: number, r: number): string {
    const cr = Math.min(r, w / 2, h / 2);
    if (cr <= 0) return `M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(h)}h${fmt(-w)}Z`;
    return [
        `M${fmt(x + cr)} ${fmt(y)}`,
        `h${fmt(w - 2 * cr)}`,
        `a${fmt(cr)} ${fmt(cr)} 0 0 1 ${fmt(cr)} ${fmt(cr)}`,
        `v${fmt(h - 2 * cr)}`,
        `a${fmt(cr)} ${fmt(cr)} 0 0 1 ${fmt(-cr)} ${fmt(cr)}`,
        `h${fmt(-(w - 2 * cr))}`,
        `a${fmt(cr)} ${fmt(cr)} 0 0 1 ${fmt(-cr)} ${fmt(-cr)}`,
        `v${fmt(-(h - 2 * cr))}`,
        `a${fmt(cr)} ${fmt(cr)} 0 0 1 ${fmt(cr)} ${fmt(-cr)}Z`
    ].join('');
}

function selectiveRoundedRectPath(
    x: number,
    y: number,
    w: number,
    h: number,
    tl: number,
    tr: number,
    br: number,
    bl: number
): string {
    const maxR = Math.min(w, h) / 2;
    const rtl = Math.min(tl, maxR);
    const rtr = Math.min(tr, maxR);
    const rbr = Math.min(br, maxR);
    const rbl = Math.min(bl, maxR);

    return [
        `M${fmt(x + rtl)} ${fmt(y)}`,
        `h${fmt(w - rtl - rtr)}`,
        rtr > 0 ? `a${fmt(rtr)} ${fmt(rtr)} 0 0 1 ${fmt(rtr)} ${fmt(rtr)}` : '',
        `v${fmt(h - rtr - rbr)}`,
        rbr > 0 ? `a${fmt(rbr)} ${fmt(rbr)} 0 0 1 ${fmt(-rbr)} ${fmt(rbr)}` : '',
        `h${fmt(-(w - rbr - rbl))}`,
        rbl > 0 ? `a${fmt(rbl)} ${fmt(rbl)} 0 0 1 ${fmt(-rbl)} ${fmt(-rbl)}` : '',
        `v${fmt(-(h - rbl - rtl))}`,
        rtl > 0 ? `a${fmt(rtl)} ${fmt(rtl)} 0 0 1 ${fmt(rtl)} ${fmt(-rtl)}` : '',
        'Z'
    ].join('');
}

function circlePath(cx: number, cy: number, r: number, ccw = false): string {
    const sweep = ccw ? 0 : 1;
    return `M${fmt(cx - r)} ${fmt(cy)}a${fmt(r)} ${fmt(r)} 0 1 ${sweep} ${fmt(2 * r)} 0a${fmt(r)} ${fmt(r)} 0 1 ${sweep} ${fmt(-2 * r)} 0Z`;
}

function buildFinderFramePath(ox: number, oy: number, style: QrFinderFrameStyle): string {
    if (style === 'circle') {
        const cx = ox + 3.5;
        const cy = oy + 3.5;
        return `${circlePath(cx, cy, 3.5, false)}${circlePath(cx, cy, 2.5, true)}`;
    }
    if (style === 'leaf') {
        const outer = selectiveRoundedRectPath(ox, oy, 7, 7, 2.2, 0, 2.2, 0);
        const inner = selectiveRoundedRectPath(ox + 1, oy + 1, 5, 5, 1.4, 0, 1.4, 0);
        return `${outer}${inner}`;
    }
    const outerR = style === 'rounded' ? 1.6 : 0;
    const innerR = style === 'rounded' ? 0.9 : 0;
    return `${roundedRectPath(ox, oy, 7, 7, outerR)}${roundedRectPath(ox + 1, oy + 1, 5, 5, innerR)}`;
}

function buildFinderDotPath(ox: number, oy: number, style: QrFinderDotStyle): string {
    const dx = ox + 2;
    const dy = oy + 2;
    if (style === 'circle') {
        return circlePath(dx + 1.5, dy + 1.5, 1.5);
    }
    if (style === 'diamond') {
        const cx = dx + 1.5;
        const cy = dy + 1.5;
        return `M${fmt(cx)} ${fmt(dy)}L${fmt(dx + 3)} ${fmt(cy)}L${fmt(cx)} ${fmt(dy + 3)}L${fmt(dx)} ${fmt(cy)}Z`;
    }
    const r = style === 'rounded' ? 0.75 : 0;
    return roundedRectPath(dx, dy, 3, 3, r);
}

interface KnockoutBounds {
    cx: number;
    cy: number;
    halfSize: number;
    clearHalfSize: number;
    circular: boolean;
}

function isModuleInKnockout(x: number, y: number, knockout: KnockoutBounds | null): boolean {
    if (!knockout) return false;
    const mx = x + 0.5;
    const my = y + 0.5;
    if (knockout.circular) {
        const dx = mx - knockout.cx;
        const dy = my - knockout.cy;
        return Math.hypot(dx, dy) < knockout.clearHalfSize + 0.35;
    }
    return (
        Math.abs(mx - knockout.cx) < knockout.clearHalfSize + 0.35 &&
        Math.abs(my - knockout.cy) < knockout.clearHalfSize + 0.35
    );
}

function buildDataModulesPath(
    qr: QrCodeGenerateResult,
    style: QrModuleStyle,
    knockout: KnockoutBounds | null
): string {
    const { size, data, types } = qr;
    const isActiveData = (x: number, y: number): boolean => {
        if (x < 0 || y < 0 || x >= size || y >= size) return false;
        if (!data[y][x] || types[y][x] === POSITION_MODULE_TYPE) return false;
        return !isModuleInKnockout(x, y, knockout);
    };

    const parts: string[] = [];

    for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
            if (!isActiveData(x, y)) continue;

            if (style === 'square') {
                parts.push(`M${x} ${y}h1v1h-1Z`);
            } else if (style === 'rounded') {
                parts.push(roundedRectPath(x + 0.06, y + 0.06, 0.88, 0.88, 0.28));
            } else if (style === 'dots') {
                parts.push(circlePath(x + 0.5, y + 0.5, 0.42));
            } else if (style === 'diamond') {
                parts.push(`M${fmt(x + 0.5)} ${fmt(y + 0.05)}L${fmt(x + 0.95)} ${fmt(y + 0.5)}L${fmt(x + 0.5)} ${fmt(y + 0.95)}L${fmt(x + 0.05)} ${fmt(y + 0.5)}Z`);
            } else {
                const top = isActiveData(x, y - 1);
                const right = isActiveData(x + 1, y);
                const bottom = isActiveData(x, y + 1);
                const left = isActiveData(x - 1, y);
                const r = 0.45;
                parts.push(
                    selectiveRoundedRectPath(
                        x,
                        y,
                        1,
                        1,
                        !top && !left ? r : 0,
                        !top && !right ? r : 0,
                        !bottom && !right ? r : 0,
                        !bottom && !left ? r : 0
                    )
                );
            }
        }
    }

    return parts.join('');
}

/**
 * Converts a TRImage or SVG markup string into a self-contained data URI for SVG embedding.
 */
export async function prepareQrLogo(rawLogo: unknown): Promise<QrLogoInput | null> {
    if (isImage(rawLogo)) {
        if (!pngCodec.encode) throw new Error('PNG encoder is unavailable for logo embedding.');
        const prepared = prepareForEncode(rawLogo, pngCodec.capabilities, 'auto', pngCodec.label);
        const bytes = await pngCodec.encode([prepared.image], {});
        return {
            kind: 'image',
            href: `data:image/png;base64,${toBase64(bytes)}`
        };
    }

    if (typeof rawLogo === 'string' && rawLogo.includes('<svg')) {
        return {
            kind: 'svg',
            href: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(rawLogo)}`
        };
    }

    if (rawLogo && typeof rawLogo === 'object') {
        const obj = rawLogo as Record<string, any>;
        const content = obj.type === 'core:svg' && typeof obj.content === 'string'
            ? obj.content
            : typeof obj.content === 'string' && obj.content.includes('<svg')
                ? obj.content
                : typeof obj.svg === 'string'
                    ? obj.svg
                    : null;
        if (content) {
            return {
                kind: 'svg',
                href: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(content)}`
            };
        }
    }

    return null;
}

/**
 * Encodes a QR payload with uqr and renders a themed, scannable SVG document.
 */
export function renderQrCodeSvg(options: QrRenderOptions): QrRenderResult {
    const border = Math.max(0, Math.floor(options.quietZone));
    const hasLogo = Boolean(options.logo);
    const effectiveEcc: 'L' | 'M' | 'Q' | 'H' = options.ecc === 'auto'
        ? (hasLogo ? 'H' : 'M')
        : options.ecc;

    const minVersion = Math.max(1, Math.min(40, Math.floor(options.minVersion) || 1));
    const qr = encode(options.data, {
        ecc: effectiveEcc,
        border,
        minVersion,
        maxVersion: 40,
        maskPattern: -1
    });

    const fg = parseCssColor(options.foregroundColor, DEFAULT_FG);
    const bg = parseCssColor(options.backgroundColor, DEFAULT_BG);
    const finder = parseCssColor(options.finderColor, fg);
    const logoBg = parseCssColor(options.logoBackgroundColor, bg.a > 0 ? bg : DEFAULT_BG);
    const hasGradient = Boolean(options.gradientColor && options.gradientColor.trim() && !options.gradientColor.startsWith('theme:'));
    const gradEnd = hasGradient ? parseCssColor(options.gradientColor, fg) : fg;

    const warnings: string[] = [];
    const ratio = bg.a > 0 ? contrastRatio(fg, bg) : 21;
    const isInverted = bg.a > 0 && relativeLuminance(fg) > relativeLuminance(bg);

    if (bg.a > 0 && ratio < 3.0) {
        warnings.push(`Low foreground/background contrast (${ratio.toFixed(2)}:1). Recommend >= 3.0:1 for reliable scanning.`);
    }
    if (isInverted) {
        warnings.push('Inverted polarity (light modules on dark background) may fail on older scanners.');
    }
    if (border < 2) {
        warnings.push(`Quiet zone is ${border} modules; ISO/IEC 18004 recommends >= 4 modules.`);
    }

    const contentModules = qr.size - border * 2;
    let knockout: KnockoutBounds | null = null;

    if (options.logo) {
        const clampedScale = Math.max(0.08, Math.min(0.30, options.logoScale));
        if (clampedScale > 0.24 && (effectiveEcc === 'L' || effectiveEcc === 'M')) {
            warnings.push(`Logo covers ${Math.round(clampedScale * 100)}% with ECC ${effectiveEcc}; recommend ECC Q or H.`);
        }
        const halfSize = (contentModules * clampedScale) / 2;
        const pad = Math.max(0, options.logoPadding);
        knockout = {
            cx: qr.size / 2,
            cy: qr.size / 2,
            halfSize,
            clearHalfSize: halfSize + pad,
            circular: options.logoShape === 'circle'
        };
    }

    const fgPaint = rgbaToSvgPaint(fg);
    const bgPaint = rgbaToSvgPaint(bg);
    const finderPaint = rgbaToSvgPaint(finder);
    const gradEndPaint = rgbaToSvgPaint(gradEnd);
    const useGrad = hasGradient && gradEndPaint !== 'none' && gradEndPaint !== fgPaint;

    const defsParts: string[] = [];
    if (useGrad) {
        const rad = ((options.gradientAngle % 360) * Math.PI) / 180;
        const x1 = 0.5 - Math.cos(rad) * 0.5;
        const y1 = 0.5 - Math.sin(rad) * 0.5;
        const x2 = 0.5 + Math.cos(rad) * 0.5;
        const y2 = 0.5 + Math.sin(rad) * 0.5;
        defsParts.push(
            `<linearGradient id='qr-grad' x1='${fmt(x1)}' y1='${fmt(y1)}' x2='${fmt(x2)}' y2='${fmt(y2)}'>` +
            `<stop offset='0%' stop-color='${fgPaint}'/>` +
            `<stop offset='100%' stop-color='${gradEndPaint}'/>` +
            `</linearGradient>`
        );
    }

    const dataPath = buildDataModulesPath(qr, options.moduleStyle, knockout);
    const finderOrigins: [number, number][] = [
        [border, border],
        [qr.size - border - 7, border],
        [border, qr.size - border - 7]
    ];

    const finderPaths = finderOrigins.map(([ox, oy]) => {
        const frame = buildFinderFramePath(ox, oy, options.finderFrameStyle);
        const dot = buildFinderDotPath(ox, oy, options.finderDotStyle);
        return `<path d='${frame}' fill-rule='evenodd'/><path d='${dot}'/>`;
    }).join('');

    let logoMarkup = '';
    if (options.logo && knockout) {
        const d = knockout.halfSize * 2;
        const lx = knockout.cx - knockout.halfSize;
        const ly = knockout.cy - knockout.halfSize;
        const cd = knockout.clearHalfSize * 2;
        const clx = knockout.cx - knockout.clearHalfSize;
        const cly = knockout.cy - knockout.clearHalfSize;
        const bgLogoPaint = rgbaToSvgPaint(logoBg);

        if (options.logoShape !== 'none' && bgLogoPaint !== 'none') {
            if (options.logoShape === 'circle') {
                logoMarkup += `<circle cx='${fmt(knockout.cx)}' cy='${fmt(knockout.cy)}' r='${fmt(knockout.clearHalfSize)}' fill='${bgLogoPaint}'/>`;
            } else {
                const rx = options.logoShape === 'rounded' ? cd * 0.16 : 0;
                logoMarkup += `<rect x='${fmt(clx)}' y='${fmt(cly)}' width='${fmt(cd)}' height='${fmt(cd)}' rx='${fmt(rx)}' fill='${bgLogoPaint}'/>`;
            }
        }

        if (options.logoShape === 'circle') {
            defsParts.push(`<clipPath id='qr-logo-clip'><circle cx='${fmt(knockout.cx)}' cy='${fmt(knockout.cy)}' r='${fmt(knockout.halfSize)}'/></clipPath>`);
            logoMarkup += `<image href='${options.logo.href}' x='${fmt(lx)}' y='${fmt(ly)}' width='${fmt(d)}' height='${fmt(d)}' preserveAspectRatio='xMidYMid meet' clip-path='url(#qr-logo-clip)'/>`;
        } else if (options.logoShape === 'rounded') {
            defsParts.push(`<clipPath id='qr-logo-clip'><rect x='${fmt(lx)}' y='${fmt(ly)}' width='${fmt(d)}' height='${fmt(d)}' rx='${fmt(d * 0.14)}'/></clipPath>`);
            logoMarkup += `<image href='${options.logo.href}' x='${fmt(lx)}' y='${fmt(ly)}' width='${fmt(d)}' height='${fmt(d)}' preserveAspectRatio='xMidYMid meet' clip-path='url(#qr-logo-clip)'/>`;
        } else {
            logoMarkup += `<image href='${options.logo.href}' x='${fmt(lx)}' y='${fmt(ly)}' width='${fmt(d)}' height='${fmt(d)}' preserveAspectRatio='xMidYMid meet'/>`;
        }
    }

    const requestedPx = Math.max(32, Math.floor(options.size) || 1024);
    const pxSize = options.snapToGrid !== false
        ? Math.max(1, Math.round(requestedPx / qr.size)) * qr.size
        : requestedPx;
    const defsBlock = defsParts.length > 0 ? `<defs>${defsParts.join('')}</defs>` : '';
    const bgBlock = bgPaint !== 'none' ? `<rect width='${qr.size}' height='${qr.size}' fill='${bgPaint}'/>` : '';
    const dataFill = useGrad ? 'url(#qr-grad)' : fgPaint;

    const svg = [
        `<svg xmlns='http://www.w3.org/2000/svg' width='${pxSize}' height='${pxSize}' viewBox='0 0 ${qr.size} ${qr.size}' shape-rendering='geometricPrecision'>`,
        defsBlock,
        bgBlock,
        dataPath ? `<path d='${dataPath}' fill='${dataFill}'/>` : '',
        `<g fill='${finderPaint}'>${finderPaths}</g>`,
        logoMarkup,
        '</svg>'
    ].join('');

    return {
        svg,
        pixelSize: pxSize,
        version: qr.version,
        matrixSize: qr.size,
        effectiveEcc,
        maskPattern: qr.maskPattern,
        contrastRatio: Number(ratio.toFixed(2)),
        isInverted,
        warnings
    };
}
