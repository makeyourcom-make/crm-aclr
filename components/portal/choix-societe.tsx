"use client";

/** « Pour quelle société ? » : posée seulement au client qui en a plusieurs à l'écran. */
export function ChoixSociete({
  entreprises,
  valeur,
  onChange,
  disabled,
}: {
  entreprises: { id: string; nom: string }[];
  valeur: string;
  onChange: (id: string) => void;
  disabled: boolean;
}) {
  if (entreprises.length < 2) return null;
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      <span className="font-semibold">Pour quelle société ?</span>
      <select
        value={valeur}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-11 rounded-[12px] border border-border bg-background px-3 text-base"
      >
        <option value="" disabled>
          Choisissez la société
        </option>
        {entreprises.map((e) => (
          <option key={e.id} value={e.id}>
            {e.nom}
          </option>
        ))}
      </select>
    </label>
  );
}
