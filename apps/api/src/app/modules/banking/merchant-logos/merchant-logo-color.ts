import sharp from 'sharp';

import {MERCHANT_LOGO_SIZE} from './merchant-site';

const SAMPLE_SIZE = 32;
/** Below this spread between its channels a pixel is grey, black or white. */
const MIN_SPREAD = 51;
/** Below this brightness a pixel reads as black whatever its hue. */
const MIN_BRIGHTNESS = 40;
const MIN_COLOURED_SHARE = 0.12;
/** Centred on the pure hues, so a red whose pixels fall on both sides of 0° is one colour. */
const HUES = 12;

type HueVotes = {weight: number; red: number; green: number; blue: number};

/**
 * The main colour of a stored logo as `#rrggbb`, or null when too little of it has any. Each coloured pixel votes for
 * its hue by how strong its colour is, and the winning hue's pixels are averaged. Throws when the image can't be read.
 */
export async function findLogoColor(image: Buffer): Promise<string | null> {
	const pixels = await sharp(image, {limitInputPixels: MERCHANT_LOGO_SIZE * MERCHANT_LOGO_SIZE, failOn: 'error'})
		.toColourspace('srgb')
		.flatten({background: '#ffffff'})
		.resize(SAMPLE_SIZE, SAMPLE_SIZE, {fit: 'fill'})
		.raw()
		.toBuffer();
	const channels = pixels.length / (SAMPLE_SIZE * SAMPLE_SIZE);
	// A greyscale image decodes to a single channel.
	if (channels < 3) return null;
	const votes = new Map<number, HueVotes>();
	let coloured = 0;
	for (let index = 0; index < pixels.length; index += channels) {
		const [red, green, blue] = pixels.subarray(index, index + 3);
		const max = Math.max(red, green, blue);
		const spread = max - Math.min(red, green, blue);
		if (spread < MIN_SPREAD || max < MIN_BRIGHTNESS) continue;
		coloured++;
		const hue = Math.round((hueOf(red, green, blue, max, spread) * HUES) / 6) % HUES;
		const vote = votes.get(hue) ?? {weight: 0, red: 0, green: 0, blue: 0};
		vote.weight += spread;
		vote.red += red * spread;
		vote.green += green * spread;
		vote.blue += blue * spread;
		votes.set(hue, vote);
	}
	if (coloured / (SAMPLE_SIZE * SAMPLE_SIZE) < MIN_COLOURED_SHARE) return null;
	const [main] = [...votes.values()].sort((left, right) => right.weight - left.weight);
	const hex = (sum: number) =>
		Math.round(sum / main.weight)
			.toString(16)
			.padStart(2, '0');
	return `#${hex(main.red)}${hex(main.green)}${hex(main.blue)}`;
}

/** 0 to 6, a sixth of the colour circle each. */
function hueOf(red: number, green: number, blue: number, max: number, spread: number): number {
	if (max === red) return ((green - blue) / spread + 6) % 6;
	if (max === green) return (blue - red) / spread + 2;
	return (red - green) / spread + 4;
}
