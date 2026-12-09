import { modelHasAlpha, modelIsColor, rangeOf, type ImageRef, type TRImage } from '../model/image';
import { imageStore } from '../model/store';
import { colorChannelCount } from '../core/pixels';
import { resolveInterval, stretchFn, type IntervalKind, type IntervalOptions, type StretchKind } from '../core/scale';
import { getColormapLut, type ColormapName } from '../core/colormap';
import { encodeRawPng } from '../codecs/png';
import { toBase64 } from './base64';

export type ImageRenderingMode = 'auto' | 'pixelated' | 'crisp-edges';

export interface TiledPreviewMeta {
    imageRef: ImageRef;
    tileSize: number;
    renderOptions: {
        stretch: StretchKind;
        gamma: number;
        colormap?: ColormapName;
        invertColormap: boolean;
        rendering: ImageRenderingMode;
    };
}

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
    tiled?: TiledPreviewMeta;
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
    const useColorOut = color || Boolean(lut);
    const outChannels = useColorOut ? (alpha ? 4 : 3) : (alpha ? 2 : 1);
    const pixels = src.width * src.height;
    const out = new Uint8Array(pixels * outChannels);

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
            out[o] = map(src.data[s]);
        }
        if (alpha) {
            const a = src.data[s + colors];
            out[o + (useColorOut ? 3 : 1)] = a !== a ? 0 : Math.max(0, Math.min(255, Math.round((a / alphaMax) * 255)));
        }
    }

    try {
        return { png: encodeRawPng(src.width, src.height, outChannels, out), width: src.width, height: src.height, interval: [lo, hi] };
    } catch (err: any) {
        const msg = err?.message || String(err);
        if (msg.includes('Array buffer allocation failed')) {
            throw new Error(`Image (${src.width} × ${src.height}) is too large to encode at full resolution (maxDim = 0). Try setting Max display size to 4096 or 8192.`);
        }
        throw err;
    }
}

export function renderImagePng(image: TRImage, options: DisplayOptions): { png: Uint8Array; width: number; height: number } {
    const { png, width, height } = renderImagePngInternal(image, options);
    return { png, width, height };
}

const TILED_SIDE_THRESHOLD = 4096;
const TILED_AREA_THRESHOLD = 16_777_216;
const OVERVIEW_MAX_DIM = 2048;
const DEFAULT_TILE_SIZE = 512;

export interface TileRenderParams {
    x: number;
    y: number;
    width: number;
    height: number;
    targetWidth: number;
    targetHeight: number;
    interval: [number, number];
    stretch: StretchKind;
    gamma?: number;
    colormap?: ColormapName;
    invertColormap?: boolean;
}

export function renderImagePreview(image: TRImage, options: DisplayOptions): ImagePreviewData {
    const needsTiling =
        options.maxDim <= 0 &&
        (image.width > TILED_SIDE_THRESHOLD ||
            image.height > TILED_SIDE_THRESHOLD ||
            image.width * image.height > TILED_AREA_THRESHOLD);

    const effectiveOptions = needsTiling
        ? { ...options, maxDim: OVERVIEW_MAX_DIM }
        : options;

    const { png, width, height, interval } = renderImagePngInternal(image, effectiveOptions);
    const color = modelIsColor(image.model);
    const preview: ImagePreviewData = {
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

    if (needsTiling) {
        preview.tiled = {
            imageRef: imageStore.put(image),
            tileSize: DEFAULT_TILE_SIZE,
            renderOptions: {
                stretch: options.stretch,
                gamma: options.gamma ?? 2.2,
                colormap: !color ? options.colormap : undefined,
                invertColormap: Boolean(options.invertColormap),
                rendering: options.rendering ?? 'auto'
            }
        };
    }

    return preview;
}

export function renderImageTile(image: TRImage, params: TileRenderParams): { pngBase64: string; width: number; height: number } {
    const sx0 = Math.max(0, Math.min(image.width, Math.floor(params.x)));
    const sy0 = Math.max(0, Math.min(image.height, Math.floor(params.y)));
    const sw = Math.max(1, Math.min(image.width - sx0, Math.floor(params.width)));
    const sh = Math.max(1, Math.min(image.height - sy0, Math.floor(params.height)));
    const tw = Math.max(1, Math.min(1024, Math.floor(params.targetWidth)));
    const th = Math.max(1, Math.min(1024, Math.floor(params.targetHeight)));

    const [lo, hi] = params.interval;
    const span = hi - lo || 1;
    const fn = stretchFn(params.stretch, params.gamma);
    const { channels, model, data, width: imgW } = image;
    const color = modelIsColor(model);
    const alpha = modelHasAlpha(model);
    const colors = colorChannelCount(image);
    const alphaMax = rangeOf(image)?.[1] ?? 1;

    const lut = !color && params.colormap && params.colormap !== 'greys'
        ? getColormapLut(params.colormap, Boolean(params.invertColormap))
        : null;
    const useColorOut = color || Boolean(lut);
    const outChannels = useColorOut ? (alpha ? 4 : 3) : (alpha ? 2 : 1);
    const out = new Uint8Array(tw * th * outChannels);

    const map = (v: number): number => {
        if (v !== v) return 0;
        const t = (v - lo) / span;
        const clamped = t < 0 ? 0 : t > 1 ? 1 : t;
        return Math.round(fn(clamped) * 255);
    };

    const isOneToOne = sw === tw && sh === th;

    for (let dy = 0; dy < th; dy++) {
        const yStart = isOneToOne ? sy0 + dy : sy0 + Math.floor((dy * sh) / th);
        const yEnd = isOneToOne ? yStart + 1 : Math.max(yStart + 1, sy0 + Math.ceil(((dy + 1) * sh) / th));

        for (let dx = 0; dx < tw; dx++) {
            const xStart = isOneToOne ? sx0 + dx : sx0 + Math.floor((dx * sw) / tw);
            const xEnd = isOneToOne ? xStart + 1 : Math.max(xStart + 1, sx0 + Math.ceil(((dx + 1) * sw) / tw));
            const o = (dy * tw + dx) * outChannels;

            const sampleChannel = (c: number): number => {
                if (isOneToOne) {
                    return data[(yStart * imgW + xStart) * channels + c];
                }
                let sum = 0;
                let count = 0;
                for (let yy = yStart; yy < yEnd; yy++) {
                    const rowOffset = yy * imgW;
                    for (let xx = xStart; xx < xEnd; xx++) {
                        const v = data[(rowOffset + xx) * channels + c];
                        if (v !== v) continue;
                        sum += v;
                        count++;
                    }
                }
                return count ? sum / count : NaN;
            };

            if (color) {
                out[o] = map(sampleChannel(0));
                out[o + 1] = map(sampleChannel(1));
                out[o + 2] = map(sampleChannel(2));
            } else if (lut) {
                const g = map(sampleChannel(0));
                const li = g * 3;
                out[o] = lut[li];
                out[o + 1] = lut[li + 1];
                out[o + 2] = lut[li + 2];
            } else {
                out[o] = map(sampleChannel(0));
            }

            if (alpha) {
                const a = sampleChannel(colors);
                out[o + (useColorOut ? 3 : 1)] = a !== a ? 0 : Math.max(0, Math.min(255, Math.round((a / alphaMax) * 255)));
            }
        }
    }

    const png = encodeRawPng(tw, th, outChannels, out);
    return { pngBase64: toBase64(png), width: tw, height: th };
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
