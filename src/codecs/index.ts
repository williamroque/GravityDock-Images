import { browserCodecs } from './browser';
import { fitsCodec } from './fits/fitsCodec';
import { heicCodec } from './heic';
import { pngCodec } from './png';
import { registerCodec } from './registry';
import { tiffCodec } from './tiff';

export function registerBuiltinCodecs(): void {
    registerCodec(fitsCodec);
    registerCodec(pngCodec);
    registerCodec(tiffCodec);
    registerCodec(heicCodec);
    for (const codec of browserCodecs) registerCodec(codec);
}
