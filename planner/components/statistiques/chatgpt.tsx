/**
 * ChatGPT dans « Statistiques » (contrat, section 98) : combien de fois le client est cité dans les
 * réponses, les clics sur sa fiche et vers son site, et les sujets. Semaine par semaine, comme le
 * rapport de ChatGPT. Rien ne s'affiche sans rapport. Utilisable côté serveur.
 */
import { Info, MessageSquareText, MousePointerClick, Quote, Store, TrendingDown, TrendingUp } from "lucide-react";

import { CarteSection } from "@planner/components/commun/carte-section";
import { TuileStat } from "@planner/components/commun/tuile-stat";
import { CLASSE_REPLI } from "@planner/components/statistiques/repli";
import { Repliable } from "@planner/components/statistiques/repliable";
import type { ChatgptClient } from "@planner/lib/chatgpt";
import { sujetEnFrancais, type SemaineChatgpt } from "@planner/lib/chatgpt/rapport";
import { formatNombre, pluriel } from "@planner/lib/format";
import { libelleDates } from "@planner/lib/statistiques/criteres";
import { cn } from "@planner/lib/utils";

const SEMAINES_VISIBLES = 5;
type Mesure = "mentions" | "clicsFiche" | "clicsSite";

const TUILES = [
  { mesure: "mentions", libelle: "Citations dans ChatGPT", detail: "fois où ChatGPT a parlé de l'établissement", teinte: "vert", icone: Quote },
  { mesure: "clicsFiche", libelle: "Clics sur la fiche", detail: "ouvertures de la fiche dans ChatGPT", teinte: "violet", icone: Store },
  { mesure: "clicsSite", libelle: "Clics vers le site", detail: "depuis ChatGPT, comptés à part", teinte: "or", icone: MousePointerClick },
] as const satisfies readonly { mesure: Mesure; [autre: string]: unknown }[];

const dates = (s: SemaineChatgpt) => libelleDates({ debut: s.debut, fin: s.fin, nombre: 7 });

function total(semaines: readonly SemaineChatgpt[], mesure: Mesure): number | null {
  const lus = semaines.map((s) => s[mesure]).filter((v) => v !== null);
  return lus.length === 0 ? null : lus.reduce((a, b) => a + b, 0);
}

function Evolution({ valeur, suffixe }: { valeur: number | null; suffixe?: string }) {
  if (valeur === null) return null;
  const Icone = valeur > 0 ? TrendingUp : valeur < 0 ? TrendingDown : null;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5">
      <span className={cn("inline-flex items-center gap-1 font-bold tabular-nums", valeur > 0 ? "text-win-700" : valeur < 0 ? "text-alert-700" : "text-muted-foreground")}>
        {Icone && <Icone aria-hidden="true" className="size-3.5" />}
        {valeur === 0 ? "pareil" : `${valeur > 0 ? "+" : "-"}${formatNombre(Math.round(Math.abs(valeur)))} %`}
      </span>
      {suffixe && <span>{suffixe}</span>}
    </span>
  );
}

function FicheChatgpt({ client, avecNom }: { client: ChatgptClient; avecNom: boolean }) {
  const { semaines } = client;
  const derniere = semaines[0];
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {avecNom && <h3 className="text-sm font-bold">{client.marque.nom}</h3>}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        {TUILES.map((t) => (
          <TuileStat
            key={t.mesure}
            libelle={t.libelle}
            valeur={total(semaines, t.mesure) ?? "-"}
            teinte={t.teinte}
            icone={t.icone}
            className={t.mesure === "mentions" ? "max-lg:col-span-2" : undefined}
            detail={
              <>
                <span className="block">{t.detail}</span>
                <Evolution valeur={derniere.evolution[t.mesure]} suffixe={semaines.length > 1 ? "la dernière semaine" : "sur une semaine"} />
              </>
            }
          />
        ))}
      </div>
      <div className={cn("grid items-start gap-5", semaines.length > 1 && derniere.sujets.length > 0 && "xl:grid-cols-2")}>
        {derniere.sujets.length > 0 && (
          <CarteSection titre="Pour quelles demandes" icone={MessageSquareText} teinte="bleu" description={`Les sujets où ChatGPT cite l'établissement, ${dates(derniere)}`}>
            <ul className="flex flex-col gap-3.5">
              {derniere.sujets.map((s) => (
                <li key={s.nom} className="min-w-0">
                  <p className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 font-semibold text-foreground">{sujetEnFrancais(s.nom)}</span>
                    <span className="shrink-0 font-extrabold tabular-nums">{pluriel(s.mentions, "fois", "fois")}</span>
                  </p>
                  <span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-full bg-muted">
                    <span className="block h-full rounded-full bg-info-700" style={{ width: `${Math.min(100, Math.max(2, s.part))}%` }} />
                  </span>
                </li>
              ))}
            </ul>
          </CarteSection>
        )}
        {semaines.length > 1 && (
          <CarteSection titre="Semaine par semaine" icone={Quote} teinte="vert">
            <Repliable total={semaines.length} visibles={SEMAINES_VISIBLES}>
              <ul className="flex flex-col divide-y divide-border">
                {semaines.map((s, i) => (
                  <li key={s.debut} className={cn("py-3 first:pt-0 last:pb-0", i >= SEMAINES_VISIBLES && CLASSE_REPLI)}>
                    <p className="text-[13px] font-semibold text-muted-foreground first-letter:uppercase">{dates(s)}</p>
                    <dl className="mt-1 grid grid-cols-3 gap-3 text-xs text-muted-foreground">
                      {([["mentions", "citations"], ["clicsFiche", "clics fiche"], ["clicsSite", "clics site"]] as const).map(([mesure, nom]) => (
                        <div key={mesure} className="min-w-0">
                          <dt className="sr-only">{nom}</dt>
                          <dd>
                            <span className="text-base font-extrabold text-foreground tabular-nums">{s[mesure] === null ? "-" : formatNombre(s[mesure])}</span> {nom}
                            <Evolution valeur={s.evolution[mesure]} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ul>
            </Repliable>
          </CarteSection>
        )}
      </div>
    </div>
  );
}

/** `aRelier` : la commande de l'administrateur pour les fiches sans client. */
export function SectionChatgpt({ clients, avecNoms, aRelier }: { clients: readonly ChatgptClient[]; avecNoms: boolean; aRelier?: React.ReactNode }) {
  if (clients.length === 0 && !aRelier) return null;
  const nombre = Math.max(0, ...clients.map((c) => c.semaines.length));
  return (
    <section id="chatgpt" aria-label="ChatGPT" className="flex scroll-mt-20 flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-5">
        <h2 className="flex items-center gap-2 font-display text-lg leading-tight font-extrabold text-foreground">
          <MessageSquareText aria-hidden="true" className="size-5 text-info-700" />
          ChatGPT
        </h2>
        {clients.length > 0 && (
          <span className="text-sm font-semibold text-muted-foreground">
            {clients.length === 1 && nombre === 1 ? `Semaine ${dates(clients[0].semaines[0])}` : `${pluriel(nombre, "semaine")} de rapport`}
          </span>
        )}
      </div>
      {aRelier}
      {clients.map((c) => (
        <FicheChatgpt key={c.profil} client={c} avecNom={avecNoms} />
      ))}
      {clients.length > 0 && (
        <p className="flex items-start gap-2 text-[13px] font-medium text-muted-foreground">
          <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span>Chiffres du rapport envoyé par ChatGPT chaque semaine. Une semaine compte dans la période où elle se termine. L&apos;évolution est celle donnée par ChatGPT, face à la semaine d&apos;avant.</span>
        </p>
      )}
    </section>
  );
}
