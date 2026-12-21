/** Affiché à droite dès le clic, pendant que la rubrique se charge. */
export default function Chargement() {
  return (
    <div role="status">
      <span className="sr-only">Chargement…</span>
      <div aria-hidden="true" className="flex flex-col gap-5 motion-safe:animate-pulse">
        <div className="h-8 w-56 rounded-[10px] bg-navy-100" />
        <div className="h-4 w-80 max-w-full rounded-full bg-navy-50" />
        <div className="h-32 rounded-[14px] bg-navy-50" />
        <div className="h-32 rounded-[14px] bg-navy-50" />
      </div>
    </div>
  );
}
