import { createImage, type ColorModel, type TRImage } from '../model/image';
import { assertPixelLimit } from '../runtime';
import { parseBackgroundColor, parseLength, parseViewBox, resolveCssVarsInSvg } from './svgUtils';

export interface RasterizeSvgOptions {
    width?: number;
    height?: number;
    scale?: number;
    supersample?: number;
    backgroundColor?: unknown;
    colorModel?: 'auto' | 'rgba' | 'rgb' | 'gray';
}

export interface RasterizedPixels {
    width: number;
    height: number;
    channels: 1 | 3 | 4;
    model: ColorModel;
    data: Uint8Array;
}

/**
 * Rasterizes an SVG markup string to raw pixel buffers using the browser 2D canvas.
 */
export async function rasterizeSvgToPixels(
    svgString: string,
    options: RasterizeSvgOptions = {}
): Promise<RasterizedPixels> {
    const parser = new DOMParser();
    const doc = parser.parseFromString(svgString, 'image/svg+xml');

    const parserError = doc.querySelector('parsererror');
    if (parserError) {
        throw new Error(`SVG parse error: ${parserError.textContent}`);
    }

    let svgEl = doc.documentElement;
    if (!svgEl || svgEl.tagName.toLowerCase() !== 'svg') {
        const found = doc.querySelector('svg');
        if (!found) throw new Error('No <svg> root element found in content.');
        svgEl = found;
    }

    if (!svgEl.getAttribute('xmlns')) {
        svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    }
    if (!svgEl.getAttribute('xmlns:xlink') && svgString.includes('xlink:')) {
        svgEl.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
    }

    resolveCssVarsInSvg(svgEl);

    const vb = parseViewBox(svgEl);
    const attrWidth = parseLength(svgEl.getAttribute('width'));
    const attrHeight = parseLength(svgEl.getAttribute('height'));

    const intrinsicWidth = attrWidth ?? vb?.width ?? 500;
    const intrinsicHeight = attrHeight ?? vb?.height ?? 500;

    if (!svgEl.hasAttribute('viewBox')) {
        svgEl.setAttribute('viewBox', `0 0 ${intrinsicWidth} ${intrinsicHeight}`);
    }

    const reqW = Math.max(0, Math.floor(Number(options.width) || 0));
    const reqH = Math.max(0, Math.floor(Number(options.height) || 0));
    const scale = Math.max(0.01, Number(options.scale) || 1);

    let targetWidth = 0;
    let targetHeight = 0;

    if (reqW > 0 && reqH > 0) {
        targetWidth = reqW;
        targetHeight = reqH;
    } else if (reqW > 0) {
        targetWidth = reqW;
        targetHeight = Math.max(1, Math.round(reqW * (intrinsicHeight / intrinsicWidth)));
    } else if (reqH > 0) {
        targetHeight = reqH;
        targetWidth = Math.max(1, Math.round(reqH * (intrinsicWidth / intrinsicHeight)));
    } else {
        targetWidth = Math.max(1, Math.round(intrinsicWidth * scale));
        targetHeight = Math.max(1, Math.round(intrinsicHeight * scale));
    }

    assertPixelLimit(targetWidth, targetHeight);

    const ss = Math.max(1, Math.min(4, Math.floor(Number(options.supersample) || 1)));
    const renderWidth = targetWidth * ss;
    const renderHeight = targetHeight * ss;
    if (ss > 1) {
        assertPixelLimit(renderWidth, renderHeight);
    }

    svgEl.setAttribute('width', String(renderWidth));
    svgEl.setAttribute('height', String(renderHeight));

    const serializer = new XMLSerializer();
    const finalSvg = serializer.serializeToString(svgEl);

    let srcUrl = '';
    let isBlob = false;
    try {
        const blob = new Blob([finalSvg], { type: 'image/svg+xml;charset=utf-8' });
        srcUrl = URL.createObjectURL(blob);
        isBlob = true;
    } catch {
        srcUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(finalSvg)}`;
    }

    try {
        const img = new Image();
        await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => {
                reject(new Error('SVG rasterization timed out after 10 seconds.'));
            }, 10000);
            img.onload = () => {
                clearTimeout(timeout);
                resolve();
            };
            img.onerror = () => {
                clearTimeout(timeout);
                reject(new Error('Failed to load SVG into browser image renderer.'));
            };
            img.src = srcUrl;
        });

        const createCanvas = (w: number, h: number): {
            canvas: HTMLCanvasElement | OffscreenCanvas;
            ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
        } => {
            if (typeof OffscreenCanvas !== 'undefined') {
                const c = new OffscreenCanvas(w, h);
                return { canvas: c, ctx: c.getContext('2d', { willReadFrequently: true }) };
            }
            const c = document.createElement('canvas');
            c.width = w;
            c.height = h;
            return { canvas: c, ctx: c.getContext('2d') };
        };

        const { canvas: renderCanvas, ctx: renderCtx } = createCanvas(renderWidth, renderHeight);
        if (!renderCtx) throw new Error('Canvas 2D context is unavailable.');

        const bg = parseBackgroundColor(options.backgroundColor);
        if (bg !== 'transparent') {
            renderCtx.fillStyle = bg;
            renderCtx.fillRect(0, 0, renderWidth, renderHeight);
        }

        renderCtx.drawImage(img, 0, 0, renderWidth, renderHeight);

        let finalCtx = renderCtx;
        if (ss > 1) {
            const { ctx: downCtx } = createCanvas(targetWidth, targetHeight);
            if (!downCtx) throw new Error('Canvas 2D context is unavailable.');
            downCtx.imageSmoothingEnabled = true;
            downCtx.imageSmoothingQuality = 'high';
            downCtx.drawImage(renderCanvas, 0, 0, targetWidth, targetHeight);
            finalCtx = downCtx;
        }

        const rgba = finalCtx.getImageData(0, 0, targetWidth, targetHeight).data;

        let hasAlpha = false;
        for (let i = 3; i < rgba.length; i += 4) {
            if (rgba[i] !== 255) {
                hasAlpha = true;
                break;
            }
        }

        const reqModel = String(options.colorModel || 'auto');
        let finalModel: ColorModel;
        if (reqModel === 'rgba') finalModel = 'rgba';
        else if (reqModel === 'rgb') finalModel = 'rgb';
        else if (reqModel === 'gray') finalModel = 'gray';
        else finalModel = hasAlpha ? 'rgba' : 'rgb';

        const pixels = targetWidth * targetHeight;
        let channels: 1 | 3 | 4;
        let data: Uint8Array;

        if (finalModel === 'rgba') {
            channels = 4;
            data = new Uint8Array(pixels * 4);
            data.set(rgba);
        } else if (finalModel === 'rgb') {
            channels = 3;
            data = new Uint8Array(pixels * 3);
            for (let p = 0, s = 0, d = 0; p < pixels; p++, s += 4, d += 3) {
                data[d] = rgba[s];
                data[d + 1] = rgba[s + 1];
                data[d + 2] = rgba[s + 2];
            }
        } else {
            channels = 1;
            data = new Uint8Array(pixels);
            for (let p = 0, s = 0; p < pixels; p++, s += 4) {
                data[p] = Math.round(0.299 * rgba[s] + 0.587 * rgba[s + 1] + 0.114 * rgba[s + 2]);
            }
        }

        return { width: targetWidth, height: targetHeight, channels, model: finalModel, data };
    } finally {
        if (isBlob && srcUrl) {
            try {
                URL.revokeObjectURL(srcUrl);
            } catch {
                // ignore
            }
        }
    }
}

/**
 * Rasterizes an SVG markup string directly into a TRImage.
 */
export async function rasterizeSvgToImage(
    svgString: string,
    options: RasterizeSvgOptions = {}
): Promise<TRImage> {
    const res = await rasterizeSvgToPixels(svgString, options);
    return createImage({
        width: res.width,
        height: res.height,
        model: res.model,
        dtype: 'uint8',
        data: res.data
    });
}
