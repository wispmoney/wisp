import sharp from 'sharp';

export function gradientPicture(
	width: number,
	height: number,
	inside: (x: number, y: number) => boolean = () => true,
): Promise<Buffer> {
	const pixels = Buffer.alloc(width * height * 4);
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			pixels.set(
				[(x * 230) / width, (y * 230) / height, ((x + y) * 230) / (width + height), inside(x, y) ? 255 : 0],
				(y * width + x) * 4,
			);
	return sharp(pixels, {raw: {width, height, channels: 4}})
		.png()
		.toBuffer();
}
