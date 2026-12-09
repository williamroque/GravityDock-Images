import {
    allocate,
    createImage,
    isFloatDType,
    modelHasAlpha,
    modelIsColor,
    rangeOf,
    type PixelDType,
    type TRImage
} from '../model/image';

export interface ClaheOptions {
    clipLimit?: number;
    tilesX?: number;
    tilesY?: number;
    bins?: number;
    applyTo?: 'luminance' | 'per-channel';
    outputType?: 'preserve' | 'float32' | 'uint8' | 'uint16';
}

function buildTileCdf(
    plane: Float32Array,
    width: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    bins: number,
    clipLimit: number
): Float32Array {
    const hist = new Int32Array(bins);
    const maxBin = bins - 1;

    for (let y = y0; y < y1; y++) {
        const rowOffset = y * width;
        for (let x = x0; x < x1; x++) {
            const v = plane[rowOffset + x];
            const clamped = v < 0 ? 0 : v > 1 ? 1 : v;
            const b = Math.round(clamped * maxBin);
            hist[b]++;
        }
    }

    const tilePixels = (x1 - x0) * (y1 - y0);
    if (tilePixels === 0) {
        return new Float32Array(bins);
    }

    if (clipLimit > 0) {
        const threshold = Math.max(1, Math.round((clipLimit * tilePixels) / bins));
        let excess = 0;
        for (let i = 0; i < bins; i++) {
            if (hist[i] > threshold) {
                excess += hist[i] - threshold;
                hist[i] = threshold;
            }
        }
        const avgInc = Math.floor(excess / bins);
        let rem = excess - avgInc * bins;
        if (avgInc > 0) {
            for (let i = 0; i < bins; i++) hist[i] += avgInc;
        }
        if (rem > 0) {
            const step = Math.max(1, Math.floor(bins / rem));
            for (let i = 0; i < bins && rem > 0; i += step) {
                hist[i]++;
                rem--;
            }
        }
    }

    const cdf = new Float32Array(bins);
    let acc = 0;
    for (let i = 0; i < bins; i++) {
        acc += hist[i];
        cdf[i] = acc / tilePixels;
    }
    return cdf;
}

function equalizePlaneClahe(
    plane: Float32Array,
    width: number,
    height: number,
    tilesX: number,
    tilesY: number,
    bins: number,
    clipLimit: number
): Float32Array {
    const out = new Float32Array(plane.length);
    const maxBin = bins - 1;

    if (tilesX === 1 && tilesY === 1) {
        const cdf = buildTileCdf(plane, width, 0, 0, width, height, bins, clipLimit);
        for (let i = 0; i < plane.length; i++) {
            const v = plane[i];
            const clamped = v < 0 ? 0 : v > 1 ? 1 : v;
            out[i] = cdf[Math.round(clamped * maxBin)];
        }
        return out;
    }

    const cdfs: Float32Array[] = new Array(tilesX * tilesY);
    const centersX = new Float32Array(tilesX);
    const centersY = new Float32Array(tilesY);

    for (let ty = 0; ty < tilesY; ty++) {
        const y0 = Math.floor((ty * height) / tilesY);
        const y1 = Math.floor(((ty + 1) * height) / tilesY);
        centersY[ty] = (y0 + y1 - 1) * 0.5;
        for (let tx = 0; tx < tilesX; tx++) {
            const x0 = Math.floor((tx * width) / tilesX);
            const x1 = Math.floor(((tx + 1) * width) / tilesX);
            if (ty === 0) centersX[tx] = (x0 + x1 - 1) * 0.5;
            cdfs[ty * tilesX + tx] = buildTileCdf(plane, width, x0, y0, x1, y1, bins, clipLimit);
        }
    }

    for (let y = 0; y < height; y++) {
        let ty0 = 0;
        let ty1 = 0;
        let wy = 0;
        if (y <= centersY[0]) {
            ty0 = ty1 = 0;
        } else if (y >= centersY[tilesY - 1]) {
            ty0 = ty1 = tilesY - 1;
        } else {
            while (ty0 < tilesY - 2 && y > centersY[ty0 + 1]) ty0++;
            ty1 = ty0 + 1;
            const spanY = centersY[ty1] - centersY[ty0] || 1;
            wy = (y - centersY[ty0]) / spanY;
        }

        const rowOffset = y * width;
        const row0 = ty0 * tilesX;
        const row1 = ty1 * tilesX;

        for (let x = 0; x < width; x++) {
            let tx0 = 0;
            let tx1 = 0;
            let wx = 0;
            if (x <= centersX[0]) {
                tx0 = tx1 = 0;
            } else if (x >= centersX[tilesX - 1]) {
                tx0 = tx1 = tilesX - 1;
            } else {
                while (tx0 < tilesX - 2 && x > centersX[tx0 + 1]) tx0++;
                tx1 = tx0 + 1;
                const spanX = centersX[tx1] - centersX[tx0] || 1;
                wx = (x - centersX[tx0]) / spanX;
            }

            const idx = rowOffset + x;
            const v = plane[idx];
            const clamped = v < 0 ? 0 : v > 1 ? 1 : v;
            const b = Math.round(clamped * maxBin);

            const v00 = cdfs[row0 + tx0][b];
            const v10 = cdfs[row0 + tx1][b];
            const v01 = cdfs[row1 + tx0][b];
            const v11 = cdfs[row1 + tx1][b];

            const top = v00 + wx * (v10 - v00);
            const bot = v01 + wx * (v11 - v01);
            out[idx] = top + wy * (bot - top);
        }
    }

    return out;
}

export function applyClahe(image: TRImage, options: ClaheOptions = {}): TRImage {
    const clipLimit = options.clipLimit ?? 2.0;
    const tilesX = Math.max(1, Math.round(options.tilesX ?? 8));
    const tilesY = Math.max(1, Math.round(options.tilesY ?? 8));
    const bins = Math.max(16, Math.round(options.bins ?? 256));
    const applyTo = options.applyTo ?? 'luminance';

    const requestedOut = options.outputType ?? 'preserve';
    const outType: PixelDType = requestedOut === 'preserve'
        ? (isFloatDType(image.dtype) ? image.dtype : image.dtype === 'uint16' ? 'uint16' : 'uint8')
        : requestedOut;

    const { width, height, channels, data } = image;
    const pixelCount = width * height;
    const hasAlpha = modelHasAlpha(image.model);
    const isColor = modelIsColor(image.model);
    const colorChannels = hasAlpha ? channels - 1 : channels;

    const srcRange = rangeOf(image) ?? (isFloatDType(image.dtype) ? [0, 1] : [0, 255]);
    const srcLo = srcRange[0];
    const srcSpan = srcRange[1] - srcRange[0] || 1;

    const outData = allocate(outType, data.length);
    const outMax = outType === 'uint8' ? 255 : outType === 'uint16' ? 65535 : 1;
    const isOutFloat = isFloatDType(outType);

    const toNorm = (v: number): number => {
        if (!Number.isFinite(v)) return 0;
        const n = (v - srcLo) / srcSpan;
        return n < 0 ? 0 : n > 1 ? 1 : n;
    };

    if (isColor && applyTo === 'luminance') {
        const lum = new Float32Array(pixelCount);
        for (let p = 0; p < pixelCount; p++) {
            const idx = p * channels;
            const r = toNorm(data[idx]);
            const g = toNorm(data[idx + 1]);
            const b = toNorm(data[idx + 2]);
            lum[p] = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }

        const lumEq = equalizePlaneClahe(lum, width, height, tilesX, tilesY, bins, clipLimit);

        for (let p = 0; p < pixelCount; p++) {
            const idx = p * channels;
            const r = toNorm(data[idx]);
            const g = toNorm(data[idx + 1]);
            const b = toNorm(data[idx + 2]);
            const gain = lumEq[p] / (lum[p] + 1e-8);

            const rOut = Math.min(1, Math.max(0, r * gain));
            const gOut = Math.min(1, Math.max(0, g * gain));
            const bOut = Math.min(1, Math.max(0, b * gain));

            outData[idx] = isOutFloat ? rOut : Math.round(rOut * outMax);
            outData[idx + 1] = isOutFloat ? gOut : Math.round(gOut * outMax);
            outData[idx + 2] = isOutFloat ? bOut : Math.round(bOut * outMax);

            if (hasAlpha) {
                const aNorm = toNorm(data[idx + colorChannels]);
                outData[idx + colorChannels] = isOutFloat ? aNorm : Math.round(aNorm * outMax);
            }
        }
    } else {
        for (let c = 0; c < colorChannels; c++) {
            const plane = new Float32Array(pixelCount);
            for (let p = 0; p < pixelCount; p++) {
                plane[p] = toNorm(data[p * channels + c]);
            }
            const eq = equalizePlaneClahe(plane, width, height, tilesX, tilesY, bins, clipLimit);
            for (let p = 0; p < pixelCount; p++) {
                const v = eq[p] < 0 ? 0 : eq[p] > 1 ? 1 : eq[p];
                outData[p * channels + c] = isOutFloat ? v : Math.round(v * outMax);
            }
        }
        if (hasAlpha) {
            for (let p = 0; p < pixelCount; p++) {
                const idx = p * channels + colorChannels;
                const aNorm = toNorm(data[idx]);
                outData[idx] = isOutFloat ? aNorm : Math.round(aNorm * outMax);
            }
        }
    }

    return createImage({
        width,
        height,
        model: image.model,
        dtype: outType,
        data: outData,
        range: [0, outMax],
        nodata: image.nodata,
        meta: {
            ...image.meta,
            history: [...image.meta.history, `CLAHE (clip=${clipLimit}, tiles=${tilesX}x${tilesY}, ${applyTo})`]
        }
    });
}
