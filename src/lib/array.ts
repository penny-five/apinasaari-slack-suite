export const chunkArray = <T>(items: readonly T[], chunkSize: number): T[][] => {
  if (chunkSize <= 0) {
    throw new Error("chunkArray requires a positive chunkSize");
  }

  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += chunkSize) {
    chunks.push(items.slice(index, index + chunkSize));
  }
  return chunks;
};
