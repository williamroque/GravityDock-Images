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
    },
    {
        name: 'Images: Annotate',
        packageId: 'com.gravitydock.images',
        variables: [
            {
                key: 'annotatePosition',
                label: 'Position',
                type: 'select',
                defaultValue: 'top-left',
                options: [
                    { label: 'Top Left', value: 'top-left' },
                    { label: 'Top Center', value: 'top-center' },
                    { label: 'Top Right', value: 'top-right' },
                    { label: 'Bottom Left', value: 'bottom-left' },
                    { label: 'Bottom Center', value: 'bottom-center' },
                    { label: 'Bottom Right', value: 'bottom-right' }
                ],
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateTextColor',
                label: 'Text color',
                type: 'color',
                defaultValue: '#ffffff',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateBackgroundColor',
                label: 'Background color',
                type: 'color',
                defaultValue: '#00000080',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateFontFamily',
                label: 'Font family',
                type: 'font',
                defaultValue: 'sans-serif',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateFontSize',
                label: 'Font size (px)',
                type: 'number',
                defaultValue: '18',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotatePadding',
                label: 'Padding (px)',
                type: 'number',
                defaultValue: '6',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateBorderRadius',
                label: 'Border radius (px)',
                type: 'number',
                defaultValue: '4',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateMarginX',
                label: 'Margin X (px)',
                type: 'number',
                defaultValue: '16',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            },
            {
                key: 'annotateMarginY',
                label: 'Margin Y (px)',
                type: 'number',
                defaultValue: '16',
                section: 'Images: Annotate',
                packageId: 'com.gravitydock.images'
            }
        ]
    }
];
