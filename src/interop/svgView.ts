import { modelHasAlpha, modelIsColor, rangeOf, type TRImage } from '../model/image';
import { colorChannelCount } from '../core/pixels';
import { resolveInterval, stretchFn, type IntervalKind, type IntervalOptions, type StretchKind } from '../core/scale';
import { getColormapLut, type ColormapName } from '../core/colormap';
import { encodeRawPng } from '../codecs/png';
import { toBase64 } from './base64';

export type ImageRenderingMode = 'auto' | 'pixelated' | 'crisp-edges';

export interface ImagePreviewData {
    type: 'core:image-preview';
    pngBase64: string;
    displayWidth: number;
    displayHeight: number;
    sourceWidth: number;
    sourceHeight: number;
    model: TRImage['model'];
    dtype: TRImage['dtype'];
    rendering: ImageRenderingMode;
    interval: [number, number];
    stretch: string;
    colormap?: string;
}

export interface DisplayOptions {
    maxDim: number;
    stretch: StretchKind;
    interval: IntervalKind;
    intervalOptions: IntervalOptions;
    gamma?: number;
    colormap?: ColormapName;
    invertColormap?: boolean;
    rendering?: ImageRenderingMode;
}

interface Downsampled {
    data: ArrayLike<number>;
    width: number;
    height: number;
}

function downsample(image: TRImage, maxDim: number): Downsampled {
    const { width, height, channels, data } = image;
    if (maxDim <= 0 || !Number.isFinite(maxDim)) return { data, width, height };
    const longest = Math.max(width, height);
    if (longest <= maxDim) return { data, width, height };

    const scale = maxDim / longest;
    const dw = Math.max(1, Math.round(width * scale));
    const dh = Math.max(1, Math.round(height * scale));
    const out = new Float32Array(dw * dh * channels);

    for (let dy = 0; dy < dh; dy++) {
        const y0 = Math.floor((dy * height) / dh);
        const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(((dy + 1) * height) / dh)));
        for (let dx = 0; dx < dw; dx++) {
            const x0 = Math.floor((dx * width) / dw);
            const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(((dx + 1) * width) / dw)));
            const o = (dy * dw + dx) * channels;
            for (let c = 0; c < channels; c++) {
                let sum = 0;
                let count = 0;
                for (let y = y0; y < y1; y++) {
                    const rowOffset = y * width;
                    for (let x = x0; x < x1; x++) {
                        const v = data[(rowOffset + x) * channels + c];
                        if (v !== v) continue;
                        sum += v;
                        count++;
                    }
                }
                out[o + c] = count ? sum / count : NaN;
            }
        }
    }
    return { data: out, width: dw, height: dh };
}

function renderImagePngInternal(
    image: TRImage,
    options: DisplayOptions
): { png: Uint8Array; width: number; height: number; interval: [number, number] } {
    const [lo, hi] = resolveInterval(image, options.interval, options.intervalOptions);
    const span = hi - lo;
    const fn = stretchFn(options.stretch, options.gamma);
    const targetMaxDim = options.maxDim > 0 ? Math.max(16, options.maxDim) : 0;
    const src = downsample(image, targetMaxDim);

    const { channels, model } = image;
    const color = modelIsColor(model);
    const alpha = modelHasAlpha(model);
    const colors = colorChannelCount(image);
    const outChannels = alpha ? 4 : 3;
    const pixels = src.width * src.height;
    const out = new Uint8Array(pixels * outChannels);
    const alphaMax = rangeOf(image)?.[1] ?? 1;

    const map = (v: number): number => {
        if (v !== v) return 0;
        const t = (v - lo) / span;
        const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
        return Math.round(fn(clamped) * 255);
    };

    const lut = !color && options.colormap && options.colormap !== 'greys'
        ? getColormapLut(options.colormap, Boolean(options.invertColormap))
        : null;

    for (let p = 0; p < pixels; p++) {
        const s = p * channels;
        const o = p * outChannels;
        if (color) {
            out[o] = map(src.data[s]);
            out[o + 1] = map(src.data[s + 1]);
            out[o + 2] = map(src.data[s + 2]);
        } else if (lut) {
            const g = map(src.data[s]);
            const li = g * 3;
            out[o] = lut[li];
            out[o + 1] = lut[li + 1];
            out[o + 2] = lut[li + 2];
        } else {
            const g = map(src.data[s]);
            out[o] = g;
            out[o + 1] = g;
            out[o + 2] = g;
        }
        if (alpha) {
            const a = src.data[s + colors];
            out[o + 3] = a !== a ? 0 : Math.max(0, Math.min(255, Math.round((a / alphaMax) * 255)));
        }
    }

    return { png: encodeRawPng(src.width, src.height, outChannels, out), width: src.width, height: src.height, interval: [lo, hi] };
}

export function renderImagePng(image: TRImage, options: DisplayOptions): { png: Uint8Array; width: number; height: number } {
    const { png, width, height } = renderImagePngInternal(image, options);
    return { png, width, height };
}

export function renderImagePreview(image: TRImage, options: DisplayOptions): ImagePreviewData {
    const { png, width, height, interval } = renderImagePngInternal(image, options);
    const color = modelIsColor(image.model);
    return {
        type: 'core:image-preview',
        pngBase64: toBase64(png),
        displayWidth: width,
        displayHeight: height,
        sourceWidth: image.width,
        sourceHeight: image.height,
        model: image.model,
        dtype: image.dtype,
        rendering: options.rendering ?? 'auto',
        interval,
        stretch: options.stretch,
        colormap: !color ? options.colormap : undefined
    };
}

export function renderImageSvg(image: TRImage, options: DisplayOptions): string {
    const { png, width, height } = renderImagePng(image, options);
    const href = `data:image/png;base64,${toBase64(png)}`;
    const rendering = options.rendering ?? 'auto';
    return (
        `<svg xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' ` +
        `width='${width}' height='${height}' viewBox='0 0 ${width} ${height}'>` +
        `<image href='${href}' x='0' y='0' width='${width}' height='${height}' style='image-rendering:${rendering}'/>` +
        `</svg>`
    );
}
