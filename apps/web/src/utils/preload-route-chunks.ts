export function preloadRouteChunks(chunks: Promise<void>[], stopWatchingForLeave: () => void) {
  return Promise.all(chunks)
    .catch(() => {
      /* The router loads the chunk again, and reloads the page if it is gone. */
    })
    .finally(stopWatchingForLeave);
}
