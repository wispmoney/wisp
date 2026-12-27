export function everyWayToSplit<T>(sources: readonly T[], canShareUpload: (source: T) => boolean): T[][][] {
	if (sources.length === 0) return [[]];
	const subsets = sources.reduce<T[][]>((all, source) => [...all, ...all.map((some) => [...some, source])], [[]]);
	return subsets
		.filter((upload) => upload.length === 1 || (upload.length > 1 && upload.every(canShareUpload)))
		.flatMap((upload) =>
			everyWayToSplit(
				sources.filter((source) => !upload.includes(source)),
				canShareUpload,
			).map((later) => [upload, ...later]),
		);
}
