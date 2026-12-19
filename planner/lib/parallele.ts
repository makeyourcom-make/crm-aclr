/** Traite une liste à plusieurs, sans dépasser `nombre` travaux en même temps. */
export async function enParallele<T>(liste: readonly T[], nombre: number, travail: (element: T) => Promise<void>): Promise<void> {
  const file = [...liste];
  const ouvrier = async () => {
    for (let element = file.shift(); element !== undefined; element = file.shift()) await travail(element);
  };
  await Promise.all(Array.from({ length: Math.min(nombre, file.length) }, ouvrier));
}
