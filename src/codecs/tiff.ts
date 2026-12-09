import { unzlibSync } from 'fflate';
import { allocate, createImage, modelForChannels, type PixelBuffer, type PixelDType, type TRImage } from '../model/image';
import { assertPixelLimit } from '../runtime';
import type { CodecCapabilities, DecodeOptions, DecodedFile, ImageCodec } from './registry';

const HOST_LE = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

const TAG_NEW_SUBFILE_TYPE = 254;
const TAG_WIDTH = 256;
const TAG_HEIGHT = 257;
const TAG_BITS_PER_SAMPLE = 258;
const TAG_COMPRESSION = 259;
const TAG_PHOTOMETRIC = 262;
const TAG_STRIP_OFFSETS = 273;
const TAG_SAMPLES_PER_PIXEL = 277;
const TAG_ROWS_PER_STRIP = 278;
const TAG_STRIP_BYTE_COUNTS = 279;
const TAG_PLANAR_CONFIG = 284;
const TAG_PREDICTOR = 317;
const TAG_COLOR_MAP = 320;
const TAG_TILE_WIDTH = 322;
const TAG_TILE_HEIGHT = 323;
const TAG_TILE_OFFSETS = 324;
const TAG_TILE_BYTE_COUNTS = 325;
const TAG_SAMPLE_FORMAT = 339;

const TYPE_SIZES: Record<number, number> = {
    1: 1, 2: 1, 3: 2, 4: 4, 5: 8,
    6: 1, 7: 1, 8: 2, 9: 4, 10: 8,
    11: 4, 12: 8, 16: 8, 17: 8, 18: 8
};

function readScalar(view: DataView, offset: number, type: number, le: boolean): number {
    switch (type) {
        case 1: case 7: return view.getUint8(offset);
        case 6: return view.getInt8(offset);
        case 3: return view.getUint16(offset, le);
        case 8: return view.getInt16(offset, le);
        case 4: return view.getUint32(offset, le);
        case 9: return view.getInt32(offset, le);
        case 11: return view.getFloat32(offset, le);
        case 12: return view.getFloat64(offset, le);
        case 16: case 18: return Number(view.getBigUint64(offset, le));
        case 17: return Number(view.getBigInt64(offset, le));
        case 5: {
            const num = view.getUint32(offset, le);
            const den = view.getUint32(offset + 4, le);
            return den ? num / den : 0;
        }
        case 10: {
            const num = view.getInt32(offset, le);
            const den = view.getInt32(offset + 4, le);
            return den ? num / den : 0;
        }
        default: return 0;
    }
}

function parseIfd(
    view: DataView,
    ifdOffset: number,
    le: boolean,
    bigTiff: boolean
): { tags: Map<number, number[]>; nextIfd: number } {
    const entryCount = bigTiff
        ? Number(view.getBigUint64(ifdOffset, le))
        : view.getUint16(ifdOffset, le);
    const headerSize = bigTiff ? 8 : 2;
    const entrySize = bigTiff ? 20 : 12;
    const inlineMax = bigTiff ? 8 : 4;
    const tags = new Map<number, number[]>();

    for (let i = 0; i < entryCount; i++) {
        const base = ifdOffset + headerSize + i * entrySize;
        const tag = view.getUint16(base, le);
        const type = view.getUint16(base + 2, le);
        const count = bigTiff
            ? Number(view.getBigUint64(base + 4, le))
            : view.getUint32(base + 4, le);
        const elemSize = TYPE_SIZES[type] ?? 1;
        const totalBytes = count * elemSize;
        const valueFieldOffset = base + (bigTiff ? 12 : 8);
        const dataOffset = totalBytes <= inlineMax
            ? valueFieldOffset
            : (bigTiff ? Number(view.getBigUint64(valueFieldOffset, le)) : view.getUint32(valueFieldOffset, le));

        const values: number[] = new Array(count);
        for (let k = 0; k < count; k++) {
            values[k] = readScalar(view, dataOffset + k * elemSize, type, le);
        }
        tags.set(tag, values);
    }

    const nextPos = ifdOffset + headerSize + entryCount * entrySize;
    const nextIfd = bigTiff
        ? Number(view.getBigUint64(nextPos, le))
        : view.getUint32(nextPos, le);
    return { tags, nextIfd };
}

function decodePackBits(src: Uint8Array, expectedLen: number): Uint8Array {
    const out = new Uint8Array(expectedLen);
    let si = 0;
    let di = 0;
    while (si < src.length && di < expectedLen) {
        const n = (src[si++] << 24) >> 24;
        if (n >= 0) {
            const count = Math.min(n + 1, expectedLen - di, src.length - si);
            out.set(src.subarray(si, si + count), di);
            si += count;
            di += count;
        } else if (n !== -128) {
            const count = Math.min(1 - n, expectedLen - di);
            const val = src[si++];
            out.fill(val, di, di + count);
            di += count;
        }
    }
    return out;
}

function decodeLzw(src: Uint8Array, expectedLen: number): Uint8Array {
    const out = new Uint8Array(expectedLen);
    let di = 0;
    let bitPos = 0;
    const totalBits = src.length * 8;

    let codeSize = 9;
    let nextCode = 258;
    const prefix = new Int32Array(4096);
    const suffix = new Uint8Array(4096);
    const stack = new Uint8Array(4096);

    const readCode = (): number => {
        if (bitPos + codeSize > totalBits) return 257;
        const byteIdx = bitPos >> 3;
        const bitOff = bitPos & 7;
        const b0 = src[byteIdx] ?? 0;
        const b1 = src[byteIdx + 1] ?? 0;
        const b2 = src[byteIdx + 2] ?? 0;
        const raw = ((b0 << 16) | (b1 << 8) | b2) >> (24 - bitOff - codeSize);
        bitPos += codeSize;
        return raw & ((1 << codeSize) - 1);
    };

    const resetTable = () => {
        codeSize = 9;
        nextCode = 258;
    };

    let oldCode = -1;
    let firstChar = 0;

    while (di < expectedLen) {
        const code = readCode();
        if (code === 257) break;
        if (code === 256) {
            resetTable();
            oldCode = -1;
            continue;
        }

        let sp = 0;
        let cur = code;
        if (cur >= nextCode) {
            if (oldCode < 0) break;
            stack[sp++] = firstChar;
            cur = oldCode;
        }
        while (cur >= 256) {
            stack[sp++] = suffix[cur];
            cur = prefix[cur];
        }
        firstChar = cur;
        stack[sp++] = cur;

        for (let i = sp - 1; i >= 0 && di < expectedLen; i--) {
            out[di++] = stack[i];
        }

        if (oldCode >= 0 && nextCode < 4096) {
            prefix[nextCode] = oldCode;
            suffix[nextCode] = firstChar;
            nextCode++;
            if (nextCode === 511 && codeSize === 9) codeSize = 10;
            else if (nextCode === 1023 && codeSize === 10) codeSize = 11;
            else if (nextCode === 2047 && codeSize === 11) codeSize = 12;
        }
        oldCode = code;
    }

    return out;
}

function decompressBlock(src: Uint8Array, compression: number, expectedLen: number): Uint8Array {
    switch (compression) {
        case 1: return src;
        case 5: return decodeLzw(src, expectedLen);
        case 8:
        case 32946: return unzlibSync(src);
        case 32773: return decodePackBits(src, expectedLen);
        default: throw new Error(`Unsupported TIFF compression: ${compression}`);
    }
}

function applyHorizontalPredictor(
    buf: Uint8Array,
    rowWidth: number,
    rows: number,
    samplesPerRowUnit: number,
    bps: number,
    le: boolean
): void {
    const stride = samplesPerRowUnit;
    if (bps === 8) {
        const rowBytes = rowWidth * stride;
        for (let r = 0; r < rows; r++) {
            const base = r * rowBytes;
            for (let i = stride; i < rowBytes; i++) {
                buf[base + i] = (buf[base + i] + buf[base + i - stride]) & 0xff;
            }
        }
        return;
    }
    if (bps === 16) {
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const rowSamples = rowWidth * stride;
        for (let r = 0; r < rows; r++) {
            const base = r * rowSamples * 2;
            for (let i = stride; i < rowSamples; i++) {
                const pos = base + i * 2;
                const prev = view.getUint16(pos - stride * 2, le);
                const cur = view.getUint16(pos, le);
                view.setUint16(pos, (cur + prev) & 0xffff, le);
            }
        }
        return;
    }
    if (bps === 32) {
        const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
        const rowSamples = rowWidth * stride;
        for (let r = 0; r < rows; r++) {
            const base = r * rowSamples * 4;
            for (let i = stride; i < rowSamples; i++) {
                const pos = base + i * 4;
                const prev = view.getUint32(pos - stride * 4, le);
                const cur = view.getUint32(pos, le);
                view.setUint32(pos, (cur + prev) >>> 0, le);
            }
        }
    }
}

function resolveDType(bps: number, sampleFormat: number): PixelDType {
    if (bps === 8 && sampleFormat === 1) return 'uint8';
    if (bps === 16 && sampleFormat === 1) return 'uint16';
    if (bps === 16 && sampleFormat === 2) return 'int16';
    if (bps === 32 && sampleFormat === 2) return 'int32';
    if (bps === 32 && sampleFormat === 3) return 'float32';
    if (bps === 64 && sampleFormat === 3) return 'float64';
    throw new Error(`Unsupported TIFF sample format (${bps}-bit, format ${sampleFormat}).`);
}

function readSample(view: DataView, byteOffset: number, dtype: PixelDType, le: boolean): number {
    switch (dtype) {
        case 'uint8': return view.getUint8(byteOffset);
        case 'uint16': return view.getUint16(byteOffset, le);
        case 'int16': return view.getInt16(byteOffset, le);
        case 'int32': return view.getInt32(byteOffset, le);
        case 'float32': return view.getFloat32(byteOffset, le);
        case 'float64': return view.getFloat64(byteOffset, le);
    }
}

function decodeIfdToImage(bytes: Uint8Array, tags: Map<number, number[]>, le: boolean): TRImage {
    const width = tags.get(TAG_WIDTH)?.[0] ?? 0;
    const height = tags.get(TAG_HEIGHT)?.[0] ?? 0;
    if (width <= 0 || height <= 0) throw new Error('Invalid TIFF dimensions.');
    assertPixelLimit(width, height);

    const spp = tags.get(TAG_SAMPLES_PER_PIXEL)?.[0] ?? 1;
    const bpsArr = tags.get(TAG_BITS_PER_SAMPLE) ?? [8];
    const bps = bpsArr[0] ?? 8;
    if (bpsArr.some((b) => b !== bps)) {
        throw new Error('Uniform BitsPerSample required.');
    }

    const compression = tags.get(TAG_COMPRESSION)?.[0] ?? 1;
    const photometric = tags.get(TAG_PHOTOMETRIC)?.[0] ?? 1;
    if (photometric !== 0 && photometric !== 1 && photometric !== 2 && photometric !== 3) {
        throw new Error(`Unsupported TIFF photometric interpretation: ${photometric}`);
    }

    const planar = tags.get(TAG_PLANAR_CONFIG)?.[0] ?? 1;
    const predictor = tags.get(TAG_PREDICTOR)?.[0] ?? 1;
    if (predictor !== 1 && predictor !== 2) {
        throw new Error(`Unsupported TIFF predictor: ${predictor}`);
    }

    const sampleFormat = tags.get(TAG_SAMPLE_FORMAT)?.[0] ?? 1;
    const dtype = resolveDType(bps, sampleFormat);
    const bytesPerSample = bps >> 3;
    const outChannels = photometric === 3 ? 3 : spp;
    if (outChannels < 1 || outChannels > 4) {
        throw new Error(`Unsupported TIFF channel count: ${outChannels}`);
    }

    const colorMap = photometric === 3 ? tags.get(TAG_COLOR_MAP) : undefined;
    if (photometric === 3 && (!colorMap || colorMap.length < 3 * (1 << bps))) {
        throw new Error('Missing TIFF ColorMap.');
    }

    const outDType: PixelDType = photometric === 3 ? 'uint8' : dtype;
    const out: PixelBuffer = allocate(outDType, width * height * outChannels);
    const isTiled = tags.has(TAG_TILE_OFFSETS);

    const writeBlock = (
        raw: Uint8Array,
        blockW: number,
        blockH: number,
        dstX: number,
        dstY: number,
        planeIndex: number
    ) => {
        const copyW = Math.min(blockW, width - dstX);
        const copyH = Math.min(blockH, height - dstY);
        const samplesPerUnit = planar === 2 ? 1 : spp;

        let block = raw;
        if (predictor === 2) {
            if (block === raw && compression === 1) block = raw.slice();
            applyHorizontalPredictor(block, blockW, blockH, samplesPerUnit, bps, le);
        }

        // Fast memcpy path for chunky uncompressed/decompressed byte-compatible blocks
        if (
            planar === 1 &&
            photometric !== 0 &&
            photometric !== 3 &&
            copyW === width &&
            dstX === 0 &&
            (bps === 8 || le === HOST_LE)
        ) {
            const rowElements = width * spp;
            const elemCount = copyH * rowElements;
            const dstStart = dstY * rowElements;
            if (out instanceof Uint8Array && block.byteLength >= elemCount) {
                out.set(block.subarray(0, elemCount), dstStart);
                return;
            }
            if (block.byteOffset % bytesPerSample === 0 && block.byteLength >= elemCount * bytesPerSample) {
                const TypedCtor = out.constructor as { new(buf: ArrayBuffer, off: number, len: number): ArrayLike<number> };
                const srcTyped = new TypedCtor(block.buffer, block.byteOffset, elemCount);
                (out as any).set(srcTyped, dstStart);
                return;
            }
        }

        const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
        const rowStrideBytes = blockW * samplesPerUnit * bytesPerSample;
        const paletteEntries = 1 << bps;
        const maxVal = bps === 8 ? 255 : 65535;

        for (let r = 0; r < copyH; r++) {
            const srcRowBase = r * rowStrideBytes;
            const dstRowBase = (dstY + r) * width + dstX;
            for (let c = 0; c < copyW; c++) {
                const srcPx = srcRowBase + c * samplesPerUnit * bytesPerSample;
                const dstPx = (dstRowBase + c) * outChannels;
                if (photometric === 3 && colorMap) {
                    const idx = readSample(view, srcPx, dtype, le);
                    out[dstPx] = (colorMap[idx] ?? 0) >> 8;
                    out[dstPx + 1] = (colorMap[paletteEntries + idx] ?? 0) >> 8;
                    out[dstPx + 2] = (colorMap[paletteEntries * 2 + idx] ?? 0) >> 8;
                } else if (planar === 2) {
                    let v = readSample(view, srcPx, dtype, le);
                    if (photometric === 0 && planeIndex === 0) v = maxVal - v;
                    out[dstPx + planeIndex] = v;
                } else {
                    for (let ch = 0; ch < outChannels; ch++) {
                        let v = readSample(view, srcPx + ch * bytesPerSample, dtype, le);
                        if (photometric === 0 && ch === 0) v = maxVal - v;
                        out[dstPx + ch] = v;
                    }
                }
            }
        }
    };

    if (isTiled) {
        const tileW = tags.get(TAG_TILE_WIDTH)?.[0] ?? 0;
        const tileH = tags.get(TAG_TILE_HEIGHT)?.[0] ?? 0;
        const offsets = tags.get(TAG_TILE_OFFSETS) ?? [];
        const counts = tags.get(TAG_TILE_BYTE_COUNTS) ?? [];
        if (tileW <= 0 || tileH <= 0 || offsets.length === 0) {
            throw new Error('Invalid TIFF tile metadata.');
        }
        const tilesAcross = Math.ceil(width / tileW);
        const tilesDown = Math.ceil(height / tileH);
        const tilesPerPlane = tilesAcross * tilesDown;
        const samplesPerUnit = planar === 2 ? 1 : spp;
        const expectedTileBytes = tileW * tileH * samplesPerUnit * bytesPerSample;

        for (let i = 0; i < offsets.length; i++) {
            const plane = planar === 2 ? Math.floor(i / tilesPerPlane) : 0;
            const tileIdx = planar === 2 ? i % tilesPerPlane : i;
            const tx = (tileIdx % tilesAcross) * tileW;
            const ty = Math.floor(tileIdx / tilesAcross) * tileH;
            if (tx >= width || ty >= height) continue;
            const byteCount = counts[i] ?? (compression === 1 ? expectedTileBytes : 0);
            const compressed = bytes.subarray(offsets[i], offsets[i] + byteCount);
            const raw = decompressBlock(compressed, compression, expectedTileBytes);
            writeBlock(raw, tileW, tileH, tx, ty, plane);
        }
    } else {
        const offsets = tags.get(TAG_STRIP_OFFSETS) ?? [];
        const counts = tags.get(TAG_STRIP_BYTE_COUNTS) ?? [];
        const rowsPerStrip = Math.min(height, tags.get(TAG_ROWS_PER_STRIP)?.[0] ?? height);
        if (offsets.length === 0) throw new Error('Missing TIFF strip offsets.');
        const stripsPerPlane = Math.ceil(height / rowsPerStrip);
        const samplesPerUnit = planar === 2 ? 1 : spp;

        for (let i = 0; i < offsets.length; i++) {
            const plane = planar === 2 ? Math.floor(i / stripsPerPlane) : 0;
            const stripIdx = planar === 2 ? i % stripsPerPlane : i;
            const sy = stripIdx * rowsPerStrip;
            if (sy >= height) continue;
            const stripRows = Math.min(rowsPerStrip, height - sy);
            const expectedBytes = width * stripRows * samplesPerUnit * bytesPerSample;
            const byteCount = counts[i] ?? (compression === 1 ? expectedBytes : 0);
            const compressed = bytes.subarray(offsets[i], offsets[i] + byteCount);
            const raw = decompressBlock(compressed, compression, expectedBytes);
            writeBlock(raw, width, stripRows, 0, sy, plane);
        }
    }

    return createImage({
        width,
        height,
        model: modelForChannels(outChannels),
        dtype: outDType,
        data: out,
        meta: { source: { format: 'tiff' }, history: [] }
    });
}

const CAPABILITIES: CodecCapabilities = {
    dtypes: ['uint8', 'uint16', 'int16', 'int32', 'float32', 'float64'],
    models: ['gray', 'graya', 'rgb', 'rgba'],
    multiFrame: true,
    lossless: true
};

export const tiffCodec: ImageCodec = {
    id: 'tiff',
    label: 'TIFF',
    extensions: ['tif', 'tiff'],
    mimeTypes: ['image/tiff'],
    capabilities: CAPABILITIES,
    sniff: (head) => {
        if (head.length < 4) return false;
        const isLe = head[0] === 0x49 && head[1] === 0x49 && (head[2] === 0x2a || head[2] === 0x2b) && head[3] === 0x00;
        const isBe = head[0] === 0x4d && head[1] === 0x4d && head[2] === 0x00 && (head[3] === 0x2a || head[3] === 0x2b);
        return isLe || isBe;
    },
    decode: async (bytes: Uint8Array, _options: DecodeOptions): Promise<DecodedFile> => {
        const le = bytes[0] === 0x49;
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const magic = view.getUint16(2, le);
        const bigTiff = magic === 43;
        if (!bigTiff && magic !== 42) throw new Error('Invalid TIFF magic.');

        let ifdOffset = bigTiff
            ? Number(view.getBigUint64(8, le))
            : view.getUint32(4, le);

        const fullResImages: TRImage[] = [];
        const fallbackImages: TRImage[] = [];

        while (ifdOffset > 0 && ifdOffset < bytes.length) {
            const { tags, nextIfd } = parseIfd(view, ifdOffset, le, bigTiff);
            const subfile = tags.get(TAG_NEW_SUBFILE_TYPE)?.[0] ?? 0;
            const image = decodeIfdToImage(bytes, tags, le);
            if ((subfile & 1) === 0) fullResImages.push(image);
            else fallbackImages.push(image);
            ifdOffset = nextIfd;
        }

        const images = fullResImages.length > 0 ? fullResImages : fallbackImages;
        const first = images[0];
        return {
            images,
            labels: images.map((_, i) => `Frame ${i + 1}`),
            info: {
                format: 'tiff',
                dtype: first?.dtype ?? 'uint8',
                frames: images.length
            }
        };
    }
};
