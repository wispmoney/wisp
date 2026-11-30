let regionNames: Intl.DisplayNames | undefined;

export function countryName(code: string) {
  try {
    regionNames ??= new Intl.DisplayNames(undefined, {type: 'region'});
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

export function browserRegion(isKnown: (code: string) => boolean) {
  return navigator.languages
    .map((tag) => {
      try {
        return new Intl.Locale(tag).maximize().region;
      } catch {
        return undefined;
      }
    })
    .find((region): region is string => region !== undefined && isKnown(region));
}
