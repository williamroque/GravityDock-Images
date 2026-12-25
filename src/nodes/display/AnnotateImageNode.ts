import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { parseCssColor, rgbaToSvgPaint } from '../../core/color';
import {
    allocate,
    createImage,
    isFloatDType,
    isImage,
    modelHasAlpha,
    modelIsColor,
    rangeOf,
    type TRImage
} from '../../model/image';
import { rasterizeSvgToPixels } from '../../svg/rasterize';

type AnchorPosition =
    | 'top-left'
    | 'top-center'
    | 'top-right'
    | 'bottom-left'
    | 'bottom-center'
    | 'bottom-right';

const ANCHOR_POSITIONS: readonly AnchorPosition[] = [
    'top-left',
    'top-center',
    'top-right',
    'bottom-left',
    'bottom-center',
    'bottom-right'
];

function resolveThemeString(raw: unknown, fallback: string): string {
    if (typeof raw !== 'string') return fallback;
    let s = raw.trim();
    if (!s || s.startsWith('theme:')) return fallback;
    if (s.startsWith('custom:')) s = s.substring(7).trim();
    return s || fallback;
}

function resolveThemeEnum<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
    const s = resolveThemeString(raw, '');
    return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
}

function resolveThemeNumber(raw: unknown, fallback: number, min = 0): number {
    if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(min, raw);
    if (typeof raw === 'string' && !raw.startsWith('theme:')) {
        const cleaned = raw.startsWith('custom:') ? raw.substring(7) : raw;
        const parsed = Number(cleaned);
        if (Number.isFinite(parsed)) return Math.max(min, parsed);
    }
    return fallback;
}

function escapeXml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

interface TextMeasurement {
    width: number;
    ascent: number;
    descent: number;
}

function measureTextLines(lines: string[], fontSize: number, fontFamily: string): TextMeasurement {
    try {
        const canvas = typeof OffscreenCanvas !== 'undefined'
            ? new OffscreenCanvas(1, 1)
            : document.createElement('canvas');
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
        if (ctx) {
            ctx.font = `${fontSize}px ${fontFamily}`;
            let maxWidth = 0;
            let maxAscent = 0;
            let maxDescent = 0;
            for (const line of lines) {
                const m = ctx.measureText(line || ' ');
                if (m.width > maxWidth) maxWidth = m.width;
                const asc = m.actualBoundingBoxAscent ?? fontSize * 0.72;
                const desc = m.actualBoundingBoxDescent ?? fontSize * 0.18;
                if (asc > maxAscent) maxAscent = asc;
                if (desc > maxDescent) maxDescent = desc;
            }
            if (maxWidth > 0) {
                return { width: maxWidth, ascent: maxAscent, descent: maxDescent };
            }
        }
    } catch {
        // Fallback below when 2D canvas is unavailable
    }
    const maxChars = Math.max(1, ...lines.map((l) => l.length));
    return {
        width: maxChars * fontSize * 0.55,
        ascent: fontSize * 0.72,
        descent: fontSize * 0.18
    };
}

function buildOverlaySvg(
    width: number,
    height: number,
    text: string,
    opts: {
        position: AnchorPosition;
        marginX: number;
        marginY: number;
        fontSize: number;
        textColor: string;
        backgroundColor: string;
        padding: number;
        borderRadius: number;
        fontFamily: string;
    }
): string {
    const lines = text.split(/\r?\n/);
    const measured = measureTextLines(lines, opts.fontSize, opts.fontFamily);
    const singleLineH = measured.ascent + measured.descent;
    const lineHeight = Math.max(opts.fontSize * 1.25, singleLineH * 1.25);

    const boxW = Math.min(width, Math.ceil(measured.width) + opts.padding * 2);
    const contentH = lines.length === 1 ? singleLineH : lines.length * lineHeight;
    const boxH = Math.min(height, Math.ceil(contentH) + opts.padding * 2);

    const isRight = opts.position.endsWith('right');
    const isCenterH = opts.position.endsWith('center');
    const isBottom = opts.position.startsWith('bottom');

    const boxX = isRight
        ? Math.max(0, width - opts.marginX - boxW)
        : isCenterH
            ? Math.max(0, (width - boxW) * 0.5)
            : Math.max(0, opts.marginX);

    const boxY = isBottom
        ? Math.max(0, height - opts.marginY - boxH)
        : Math.max(0, opts.marginY);

    const textAnchor = isRight ? 'end' : isCenterH ? 'middle' : 'start';
    const textX = isRight
        ? boxX + boxW - opts.padding
        : isCenterH
            ? boxX + boxW * 0.5
            : boxX + opts.padding;

    const firstBaselineY = lines.length === 1
        ? boxY + opts.padding + measured.ascent
        : boxY + opts.padding + (lineHeight + measured.ascent - measured.descent) * 0.5;

    const tspans = lines
        .map((line, idx) => {
            const dy = idx === 0 ? 0 : lineHeight;
            return `<tspan x='${textX.toFixed(2)}' dy='${dy.toFixed(2)}'>${escapeXml(line)}</tspan>`;
        })
        .join('');

    const bgPaint = rgbaToSvgPaint(parseCssColor(opts.backgroundColor, { r: 0, g: 0, b: 0, a: 128 }));
    const fgPaint = rgbaToSvgPaint(parseCssColor(opts.textColor, { r: 255, g: 255, b: 255, a: 255 }));

    const bgRect = bgPaint !== 'none'
        ? `<rect x='${boxX.toFixed(2)}' y='${boxY.toFixed(2)}' width='${boxW.toFixed(2)}' height='${boxH.toFixed(2)}' rx='${opts.borderRadius}' ry='${opts.borderRadius}' fill='${bgPaint}'/>`
        : '';

    return `<svg xmlns='http://www.w3.org/2000/svg' width='${width}' height='${height}' viewBox='0 0 ${width} ${height}'>`
        + bgRect
        + `<text x='${textX.toFixed(2)}' y='${firstBaselineY.toFixed(2)}' text-anchor='${textAnchor}' font-family='${escapeXml(opts.fontFamily)}' font-size='${opts.fontSize}' fill='${fgPaint}'>${tspans}</text>`
        + '</svg>';
}

export class AnnotateImageNode extends BaseNode {
    readonly typeId = 'images.annotate';
    readonly displayName = 'Annotate Image';
    readonly description = 'Overlays styled text annotations onto an image at a chosen corner or edge position.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'Image', acceptsType: 'core:image' },
        { name: 'Text', acceptsType: 'core:string' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' },
        { name: 'SVG', outputType: 'core:svg' }
    ];

    readonly properties: PropertyDefinition[] = [
        { name: 'text', label: 'Text', type: 'string', defaultValue: 'Label' },
        {
            name: 'position',
            label: 'Position',
            type: 'style',
            styleType: 'select',
            category: 'style',
            defaultValue: 'theme:com.gravitydock.images.annotatePosition',
            options: [
                { label: 'Top Left', value: 'top-left' },
                { label: 'Top Center', value: 'top-center' },
                { label: 'Top Right', value: 'top-right' },
                { label: 'Bottom Left', value: 'bottom-left' },
                { label: 'Bottom Center', value: 'bottom-center' },
                { label: 'Bottom Right', value: 'bottom-right' }
            ]
        },
        { name: 'textColor', label: 'Text color', type: 'style', styleType: 'color', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateTextColor' },
        { name: 'backgroundColor', label: 'Background color', type: 'style', styleType: 'color', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateBackgroundColor' },
        { name: 'fontFamily', label: 'Font family', type: 'style', styleType: 'font', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateFontFamily' },
        { name: 'fontSize', label: 'Font size (px)', type: 'style', styleType: 'size', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateFontSize', min: 6, step: 1 },
        { name: 'padding', label: 'Padding (px)', type: 'style', styleType: 'size', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotatePadding', min: 0, step: 1 },
        { name: 'borderRadius', label: 'Border radius (px)', type: 'style', styleType: 'size', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateBorderRadius', min: 0, step: 1 },
        { name: 'marginX', label: 'Margin X (px)', type: 'style', styleType: 'size', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateMarginX', min: 0, step: 2 },
        { name: 'marginY', label: 'Margin Y (px)', type: 'style', styleType: 'size', category: 'style', defaultValue: 'theme:com.gravitydock.images.annotateMarginY', min: 0, step: 2 }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const image = inputs['Image'] as TRImage;
        if (!isImage(image)) return {};

        const textInput = inputs['Text'];
        const text = typeof textInput === 'string' && textInput.length > 0
            ? textInput
            : String(properties['text'] ?? '');

        if (!text.trim()) {
            return { Image: image };
        }

        const position = resolveThemeEnum(properties['position'], ANCHOR_POSITIONS, 'top-left');
        const svg = buildOverlaySvg(image.width, image.height, text, {
            position,
            marginX: resolveThemeNumber(properties['marginX'], 16, 0),
            marginY: resolveThemeNumber(properties['marginY'], 16, 0),
            fontSize: resolveThemeNumber(properties['fontSize'], 18, 6),
            textColor: typeof properties['textColor'] === 'string' ? properties['textColor'] : '#ffffff',
            backgroundColor: typeof properties['backgroundColor'] === 'string' ? properties['backgroundColor'] : '#00000080',
            padding: resolveThemeNumber(properties['padding'], 6, 0),
            borderRadius: resolveThemeNumber(properties['borderRadius'], 4, 0),
            fontFamily: resolveThemeString(properties['fontFamily'], 'sans-serif')
        });

        try {
            const overlay = await rasterizeSvgToPixels(svg, {
                width: image.width,
                height: image.height,
                backgroundColor: 'transparent',
                colorModel: 'rgba'
            });

            const { width, height, channels, data } = image;
            const outData = allocate(image.dtype, data.length);
            const isFloat = isFloatDType(image.dtype);
            const srcRange = rangeOf(image) ?? (isFloat ? [0, 1] : [0, 255]);
            const scaleMax = srcRange[1] > srcRange[0] ? srcRange[1] : (isFloat ? 1 : 255);
            const hasAlpha = modelHasAlpha(image.model);
            const isColor = modelIsColor(image.model);
            const pixelCount = width * height;

            for (let p = 0; p < pixelCount; p++) {
                const ovIdx = p * 4;
                const ovA = overlay.data[ovIdx + 3] / 255;
                const dstIdx = p * channels;

                if (ovA <= 0) {
                    for (let c = 0; c < channels; c++) {
                        outData[dstIdx + c] = data[dstIdx + c];
                    }
                    continue;
                }

                const invA = 1 - ovA;
                if (isColor) {
                    for (let c = 0; c < 3; c++) {
                        const ovVal = (overlay.data[ovIdx + c] / 255) * scaleMax;
                        const bgVal = Number.isFinite(data[dstIdx + c]) ? data[dstIdx + c] : 0;
                        const blended = bgVal * invA + ovVal * ovA;
                        outData[dstIdx + c] = isFloat ? blended : Math.round(blended);
                    }
                } else {
                    const ovLum = (0.2126 * overlay.data[ovIdx] + 0.7152 * overlay.data[ovIdx + 1] + 0.0722 * overlay.data[ovIdx + 2]) / 255 * scaleMax;
                    const bgVal = Number.isFinite(data[dstIdx]) ? data[dstIdx] : 0;
                    const blended = bgVal * invA + ovLum * ovA;
                    outData[dstIdx] = isFloat ? blended : Math.round(blended);
                }

                if (hasAlpha) {
                    const alphaCh = channels - 1;
                    const bgA = (Number.isFinite(data[dstIdx + alphaCh]) ? data[dstIdx + alphaCh] : scaleMax) / scaleMax;
                    const outA = (ovA + bgA * invA) * scaleMax;
                    outData[dstIdx + alphaCh] = isFloat ? outA : Math.round(outA);
                }
            }

            const annotated = createImage({
                width,
                height,
                model: image.model,
                dtype: image.dtype,
                data: outData,
                range: image.range,
                nodata: image.nodata,
                meta: {
                    ...image.meta,
                    history: [...image.meta.history, `Annotated (${position})`]
                }
            });

            return { Image: annotated, SVG: svg };
        } catch (err) {
            console.error('AnnotateImageNode error:', err);
            return {};
        }
    }
}
