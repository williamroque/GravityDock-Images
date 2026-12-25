import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { errorTable, recordToTable } from '../../interop/dataframe';
import { createImage, describeImage } from '../../model/image';
import { rasterizeSvgToPixels } from '../../svg/rasterize';
import { extractSvgString } from '../../svg/svgUtils';

export class RasterizeNode extends BaseNode {
    readonly typeId = 'images.rasterize';
    readonly displayName = 'Rasterize';
    readonly description = 'Rasterizes SVG markup, a rendered SVG, or an SVG file into a uint8 image with metadata.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        {
            name: 'SVG',
            acceptsType: ['core:svg', 'svg', 'render', 'core:render', 'core:string', 'core:path', 'string']
        }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' },
        { name: 'Info', outputType: 'core:dataframe' }
    ];

    readonly properties: PropertyDefinition[] = [
        {
            name: 'scale',
            label: 'Scale factor',
            type: 'number',
            defaultValue: 1,
            min: 0.1,
            step: 0.5
        },
        {
            name: 'width',
            label: 'Width (px, 0 = auto)',
            type: 'number',
            defaultValue: 0,
            min: 0,
            step: 1
        },
        {
            name: 'height',
            label: 'Height (px, 0 = auto)',
            type: 'number',
            defaultValue: 0,
            min: 0,
            step: 1
        },
        {
            name: 'backgroundColor',
            label: 'Background color',
            type: 'string',
            defaultValue: 'transparent'
        },
        {
            name: 'colorModel',
            label: 'Color model',
            type: 'select',
            defaultValue: 'auto',
            options: [
                { label: 'Auto (RGB if opaque, RGBA if transparent)', value: 'auto' },
                { label: 'RGBA (Preserve transparency)', value: 'rgba' },
                { label: 'RGB (Solid / no alpha)', value: 'rgb' },
                { label: 'Grayscale', value: 'gray' }
            ]
        },
        {
            name: 'svg',
            label: 'SVG markup (fallback)',
            type: 'text',
            defaultValue: ''
        },
        {
            name: 'filePath',
            label: 'SVG file path (fallback)',
            type: 'filepath',
            defaultValue: '',
            filters: [{ name: 'SVG Images', extensions: ['svg'] }]
        }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const rawInput = inputs['SVG'] ?? inputs['Render'] ?? inputs['Input'] ?? (inputs && Object.values(inputs)[0]);
        let svgString = await extractSvgString(rawInput);

        if (!svgString && properties['svg']) {
            svgString = await extractSvgString(properties['svg']);
        }
        if (!svgString && properties['filePath']) {
            svgString = await extractSvgString(properties['filePath']);
        }

        if (!svgString) return {};

        try {
            const { width, height, channels, model, data } = await rasterizeSvgToPixels(svgString, properties);
            const image = createImage({
                width,
                height,
                model,
                dtype: 'uint8',
                data,
                range: [0, 255],
                meta: {
                    source: { format: 'svg' },
                    history: [`Rasterized from SVG (${width}x${height}, ${model})`]
                }
            });

            const scale = Number(properties['scale']) || 1;
            return {
                Image: image,
                Info: recordToTable({
                    status: 'ok',
                    width,
                    height,
                    channels,
                    model,
                    dtype: 'uint8',
                    scale,
                    ...describeImage(image)
                })
            };
        } catch (err) {
            console.error('Failed to rasterize SVG:', err);
            return { Info: errorTable(err) };
        }
    }
}
