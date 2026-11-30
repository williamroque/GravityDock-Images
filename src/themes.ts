import type { ThemeSection } from '@gravitydock/types';

export const ImageThemeSections: ThemeSection[] = [
    {
        name: 'Images: Montage',
        packageId: 'com.gravitydock.images',
        variables: [
            {
                key: 'montagePadding',
                label: 'Tile padding (px)',
                type: 'number',
                defaultValue: '4',
                section: 'Images: Montage',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'montageBackground',
                label: 'Background color',
                type: 'color',
                defaultValue: '#000000',
                section: 'Images: Montage',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'montageTileWidth',
                label: 'Tile width (px)',
                type: 'number',
                defaultValue: '0',
                section: 'Images: Montage',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'montageTileHeight',
                label: 'Tile height (px)',
                type: 'number',
                defaultValue: '0',
                section: 'Images: Montage',
                packageId: 'com.gravitydock.images'
            }
        ]
    },
    {
        name: 'Images: QR Code',
        packageId: 'com.gravitydock.images',
        variables: [
            {
                key: 'qrForegroundColor',
                label: 'Foreground color',
                type: 'color',
                defaultValue: '#111827',
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'qrBackgroundColor',
                label: 'Background color',
                type: 'color',
                defaultValue: '#ffffff',
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'qrFinderColor',
                label: 'Finder eye color',
                type: 'color',
                defaultValue: '#111827',
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'qrModuleStyle',
                label: 'Module style',
                type: 'select',
                defaultValue: 'square',
                options: [
                    { label: 'Square', value: 'square' },
                    { label: 'Rounded', value: 'rounded' },
                    { label: 'Dots', value: 'dots' },
                    { label: 'Diamond', value: 'diamond' },
                    { label: 'Fluid', value: 'fluid' }
                ],
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'qrFinderFrameStyle',
                label: 'Finder frame style',
                type: 'select',
                defaultValue: 'square',
                options: [
                    { label: 'Square', value: 'square' },
                    { label: 'Rounded', value: 'rounded' },
                    { label: 'Circle', value: 'circle' },
                    { label: 'Leaf', value: 'leaf' }
                ],
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'qrFinderDotStyle',
                label: 'Finder dot style',
                type: 'select',
                defaultValue: 'square',
                options: [
                    { label: 'Square', value: 'square' },
                    { label: 'Rounded', value: 'rounded' },
                    { label: 'Circle', value: 'circle' },
                    { label: 'Diamond', value: 'diamond' }
                ],
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'qrQuietZone',
                label: 'Quiet zone (modules)',
                type: 'number',
                defaultValue: '4',
                section: 'Images: QR Code',
                packageId: 'com.gravitydock.images'
            }
        ]
    }
];
