import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import {
    prepareQrLogo,
    renderQrCodeSvg,
    type QrEccLevel,
    type QrFinderDotStyle,
    type QrFinderFrameStyle,
    type QrLogoShape,
    type QrModuleStyle
} from '../../core/qrcode';
import { errorTable, recordToTable } from '../../interop/dataframe';
import { describeImage } from '../../model/image';
import { rasterizeSvgToImage } from '../../svg/rasterize';

function coercePayload(raw: unknown, fallback: unknown): string {
    const candidate = raw !== undefined && raw !== null ? raw : fallback;
    if (candidate === undefined || candidate === null) return '';
    if (typeof candidate === 'string') return candidate;
    if (typeof candidate === 'number' || typeof candidate === 'boolean') return String(candidate);
    if (typeof candidate === 'object') {
        try {
            return JSON.stringify(candidate);
        } catch {
            return String(candidate);
        }
    }
    return String(candidate);
}

function resolveThemeEnum<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
    if (typeof raw === 'string') {
        let s = raw.trim();
        if (s.startsWith('custom:')) s = s.substring(7).trim();
        if (!s.startsWith('theme:') && (allowed as readonly string[]).includes(s)) {
            return s as T;
        }
    }
    return fallback;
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

const ECC_OPTIONS: readonly QrEccLevel[] = ['auto', 'L', 'M', 'Q', 'H'];
const MODULE_STYLES: readonly QrModuleStyle[] = ['square', 'rounded', 'dots', 'diamond', 'fluid'];
const FINDER_FRAME_STYLES: readonly QrFinderFrameStyle[] = ['square', 'rounded', 'circle', 'leaf'];
const FINDER_DOT_STYLES: readonly QrFinderDotStyle[] = ['square', 'rounded', 'circle', 'diamond'];
const LOGO_SHAPES: readonly QrLogoShape[] = ['none', 'square', 'rounded', 'circle'];

export class QrCodeNode extends BaseNode {
    readonly typeId = 'images.qr-code';
    readonly displayName = 'QR Code';
    readonly description = 'Generates a styled QR code as an image and SVG with optional center logo and info table.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'Data', acceptsType: ['core:string', 'core:number', 'core:boolean', 'core:any'] },
        { name: 'Logo', acceptsType: ['core:image', 'core:svg', 'svg', 'render', 'core:render'] }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' },
        { name: 'SVG', outputType: 'core:svg' },
        { name: 'Render', outputType: 'render' },
        { name: 'Info', outputType: 'core:dataframe' }
    ];

    readonly properties: PropertyDefinition[] = [
        { name: 'data', label: 'Data (fallback)', type: 'text', defaultValue: 'https://gravitydock.app', isPrimary: true },
        { name: 'size', label: 'Image size (px)', type: 'number', defaultValue: 1024, min: 32, step: 64 },
        { name: 'snapToGrid', label: 'Snap size to module grid', type: 'boolean', defaultValue: true },
        {
            name: 'ecc',
            label: 'Error correction',
            type: 'select',
            defaultValue: 'auto',
            options: [
                { label: 'Auto (M, or H with logo)', value: 'auto' },
                { label: 'L (7% recovery)', value: 'L' },
                { label: 'M (15% recovery)', value: 'M' },
                { label: 'Q (25% recovery)', value: 'Q' },
                { label: 'H (30% recovery)', value: 'H' }
            ]
        },
        { name: 'minVersion', label: 'Min version (0 = auto)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'foregroundColor', label: 'Foreground color', type: 'style', styleType: 'color', category: 'style', defaultValue: 'theme:com.gravitydock.images.qrForegroundColor' },
        { name: 'backgroundColor', label: 'Background color', type: 'style', styleType: 'color', category: 'style', defaultValue: 'theme:com.gravitydock.images.qrBackgroundColor' },
        { name: 'finderColor', label: 'Finder eye color', type: 'style', styleType: 'color', category: 'style', defaultValue: 'theme:com.gravitydock.images.qrFinderColor' },
        { name: 'gradientColor', label: 'Gradient end color (optional)', type: 'style', styleType: 'color', category: 'style', defaultValue: '' },
        { name: 'gradientAngle', label: 'Gradient angle (deg)', type: 'number', category: 'style', defaultValue: 45 },
        {
            name: 'moduleStyle',
            label: 'Module style',
            type: 'style',
            styleType: 'select',
            category: 'style',
            defaultValue: 'theme:com.gravitydock.images.qrModuleStyle',
            options: [
                { label: 'Square', value: 'square' },
                { label: 'Rounded', value: 'rounded' },
                { label: 'Dots', value: 'dots' },
                { label: 'Diamond', value: 'diamond' },
                { label: 'Fluid', value: 'fluid' }
            ]
        },
        {
            name: 'finderFrameStyle',
            label: 'Finder frame style',
            type: 'style',
            styleType: 'select',
            category: 'style',
            defaultValue: 'theme:com.gravitydock.images.qrFinderFrameStyle',
            options: [
                { label: 'Square', value: 'square' },
                { label: 'Rounded', value: 'rounded' },
                { label: 'Circle', value: 'circle' },
                { label: 'Leaf', value: 'leaf' }
            ]
        },
        {
            name: 'finderDotStyle',
            label: 'Finder dot style',
            type: 'style',
            styleType: 'select',
            category: 'style',
            defaultValue: 'theme:com.gravitydock.images.qrFinderDotStyle',
            options: [
                { label: 'Square', value: 'square' },
                { label: 'Rounded', value: 'rounded' },
                { label: 'Circle', value: 'circle' },
                { label: 'Diamond', value: 'diamond' }
            ]
        },
        { name: 'quietZone', label: 'Quiet zone (modules)', type: 'style', styleType: 'size', category: 'style', defaultValue: 'theme:com.gravitydock.images.qrQuietZone', min: 0 },
        { name: 'logoScale', label: 'Logo scale (0.08 - 0.30)', type: 'number', defaultValue: 0.20, min: 0.08, step: 0.02 },
        { name: 'logoPadding', label: 'Logo padding (modules)', type: 'number', defaultValue: 0.5, min: 0, step: 0.25 },
        {
            name: 'logoShape',
            label: 'Logo frame shape',
            type: 'select',
            defaultValue: 'rounded',
            options: [
                { label: 'None (raw logo)', value: 'none' },
                { label: 'Square', value: 'square' },
                { label: 'Rounded', value: 'rounded' },
                { label: 'Circle', value: 'circle' }
            ]
        },
        { name: 'logoBackgroundColor', label: 'Logo backing color', type: 'style', styleType: 'color', category: 'style', defaultValue: '#ffffff' }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const payload = coercePayload(inputs['Data'], properties['data']);
        if (!payload) {
            return { Info: errorTable('QR Code data is empty.') };
        }

        try {
            const logo = inputs['Logo'] ? await prepareQrLogo(inputs['Logo']) : null;
            const size = Math.max(32, Math.floor(Number(properties['size']) || 1024));
            const snapToGrid = properties['snapToGrid'] !== false;

            const rawAngle = Number(properties['gradientAngle']);
            const rawLogoPadding = Number(properties['logoPadding']);

            const qrResult = renderQrCodeSvg({
                data: payload,
                size,
                snapToGrid,
                ecc: resolveThemeEnum(properties['ecc'], ECC_OPTIONS, 'auto'),
                minVersion: Math.max(0, Math.floor(Number(properties['minVersion']) || 0)),
                quietZone: resolveThemeNumber(properties['quietZone'], 4, 0),
                foregroundColor: String(properties['foregroundColor'] ?? '#111827'),
                backgroundColor: String(properties['backgroundColor'] ?? '#ffffff'),
                finderColor: String(properties['finderColor'] ?? properties['foregroundColor'] ?? '#111827'),
                gradientColor: String(properties['gradientColor'] ?? ''),
                gradientAngle: Number.isFinite(rawAngle) ? rawAngle : 45,
                moduleStyle: resolveThemeEnum(properties['moduleStyle'], MODULE_STYLES, 'square'),
                finderFrameStyle: resolveThemeEnum(properties['finderFrameStyle'], FINDER_FRAME_STYLES, 'square'),
                finderDotStyle: resolveThemeEnum(properties['finderDotStyle'], FINDER_DOT_STYLES, 'square'),
                logo,
                logoScale: Number(properties['logoScale']) || 0.20,
                logoPadding: Number.isFinite(rawLogoPadding) ? Math.max(0, rawLogoPadding) : 0.5,
                logoShape: resolveThemeEnum(properties['logoShape'], LOGO_SHAPES, 'rounded'),
                logoBackgroundColor: String(properties['logoBackgroundColor'] ?? '#ffffff')
            });

            const px = qrResult.pixelSize;
            const image = await rasterizeSvgToImage(qrResult.svg, {
                width: px,
                height: px,
                supersample: px <= 2048 ? 2 : 1,
                backgroundColor: 'transparent',
                colorModel: 'auto'
            });
            image.meta.source = { format: 'qr-svg' };
            image.meta.history = [`Generated QR Code v${qrResult.version} (${qrResult.effectiveEcc}, ${px}x${px})`];

            const svgPayload = { type: 'core:svg', content: qrResult.svg };

            return {
                Image: image,
                SVG: svgPayload,
                Render: svgPayload,
                Info: recordToTable({
                    status: qrResult.warnings.length > 0 ? 'warning' : 'ok',
                    version: qrResult.version,
                    matrixSize: `${qrResult.matrixSize}x${qrResult.matrixSize}`,
                    ecc: qrResult.effectiveEcc,
                    maskPattern: qrResult.maskPattern,
                    contrastRatio: qrResult.contrastRatio,
                    inverted: qrResult.isInverted,
                    warnings: qrResult.warnings.join(' | '),
                    ...describeImage(image)
                })
            };
        } catch (err) {
            return { Info: errorTable(err) };
        }
    }
}
