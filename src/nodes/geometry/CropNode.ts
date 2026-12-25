import { BaseNode } from '@gravitydock/types';
import type { InputDefinition, OutputDefinition, PropertyDefinition } from '@gravitydock/types';
import { ImagesCategory } from '../../categories';
import { cropImage } from '../../core/geometry';
import { isImage, type TRImage } from '../../model/image';

export class CropNode extends BaseNode {
    readonly typeId = 'images.crop';
    readonly displayName = 'Crop';
    readonly description = 'Crops an image to a rectangular region defined by X, Y, width, and height.';
    readonly category = ImagesCategory;
    readonly visible = true;

    readonly inputs: InputDefinition[] = [
        { name: 'Image', acceptsType: 'core:image' },
        { name: 'X', acceptsType: 'core:number' },
        { name: 'Y', acceptsType: 'core:number' },
        { name: 'Width', acceptsType: 'core:number' },
        { name: 'Height', acceptsType: 'core:number' }
    ];

    readonly outputs: OutputDefinition[] = [
        { name: 'Image', outputType: 'core:image' }
    ];

    readonly properties: PropertyDefinition[] = [
        { name: 'x', label: 'X (left)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'y', label: 'Y (top)', type: 'number', defaultValue: 0, min: 0 },
        { name: 'width', label: 'Width', type: 'number', defaultValue: 512, min: 1 },
        { name: 'height', label: 'Height', type: 'number', defaultValue: 512, min: 1 }
    ];

    async evaluate(inputs: Record<string, any>, properties: Record<string, any>): Promise<Record<string, any>> {
        const image = inputs['Image'] as TRImage;
        if (!isImage(image)) return {};

        const resolveNumber = (inputVal: unknown, propVal: unknown, fallback: number): number => {
            if (inputVal !== undefined && inputVal !== null && inputVal !== '') {
                const parsed = Number(inputVal);
                if (Number.isFinite(parsed)) return parsed;
            }
            if (propVal !== undefined && propVal !== null && propVal !== '') {
                const parsed = Number(propVal);
                if (Number.isFinite(parsed)) return parsed;
            }
            return fallback;
        };

        const x = resolveNumber(inputs['X'], properties['x'], 0);
        const y = resolveNumber(inputs['Y'], properties['y'], 0);
        const width = resolveNumber(inputs['Width'], properties['width'], image.width) || image.width;
        const height = resolveNumber(inputs['Height'], properties['height'], image.height) || image.height;

        try {
            const cropped = cropImage(image, x, y, width, height);
            return { Image: cropped };
        } catch (err) {
            console.error('CropNode error:', err);
            return {};
        }
    }
}
