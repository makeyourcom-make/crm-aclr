"use client";

/**
 * « Télécharger l'application » : l'icône de l'espace client sur le téléphone.
 *
 * - Android : l'installation du navigateur s'ouvre au clic quand il la propose.
 * - iPhone, iPad : Apple ne permet pas de la lancer, on montre les étapes.
 * - Ordinateur : un QR code amène l'espace client sur le téléphone.
 * - Déjà ouvert comme une application sur le téléphone : le bouton disparaît. Sur
 *   ordinateur il reste, car le QR code sert toujours pour le téléphone.
 */
import { X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type RefObject } from "react";

interface InviteInstallation extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

// Le navigateur n'envoie son invitation qu'une fois par chargement, parfois dès la
// page de connexion : elle est gardée ici, hors des composants.
let invite: InviteInstallation | null = null;
let installee = false;
const abonnes = new Set<() => void>();
const prevenir = () => abonnes.forEach((f) => f());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    invite = e as InviteInstallation;
    prevenir();
  });
  window.addEventListener("appinstalled", () => {
    invite = null;
    installee = true;
    prevenir();
  });
}

const sAbonner = (f: () => void) => {
  abonnes.add(f);
  return () => void abonnes.delete(f);
};

const dejaSurLeTelephone = () =>
  appareil() !== "ordinateur" &&
  (installee ||
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

/** Posé dans la mise en page de l'espace client, connexion comprise, pour ne pas manquer l'invitation. */
export function EcouteInstallation() {
  return null;
}

export const useDejaInstallee = () => useSyncExternalStore(sAbonner, dejaSurLeTelephone, () => false);

type Appareil = "iphone" | "android" | "ordinateur";

function appareil(): Appareil {
  const { userAgent, maxTouchPoints } = window.navigator;
  if (/android/i.test(userAgent)) return "android";
  // Un iPad récent se présente comme un Mac.
  if (/iphone|ipad|ipod/i.test(userAgent) || (/macintosh/i.test(userAgent) && maxTouchPoints > 1)) return "iphone";
  return "ordinateur";
}

async function installer(): Promise<void> {
  const actuelle = invite;
  if (!actuelle) return;
  invite = null; // une invitation ne sert qu'une fois
  await actuelle.prompt();
  if ((await actuelle.userChoice).outcome === "accepted") installee = true;
  prevenir();
}

/** Ouvre l'installation du téléphone si elle est prête, sinon la fenêtre d'explication. */
export function lancerInstallation(fenetre: RefObject<HTMLDialogElement | null>, preview: boolean) {
  if (!preview && invite && appareil() === "android") void installer();
  else fenetre.current?.showModal();
}

const ETAPES: Record<"iphone" | "android", string[]> = {
  iphone: [
    "Touchez « Partager » (le carré avec une flèche). S'il n'est pas visible, touchez d'abord les trois points.",
    "Choisissez « Sur l'écran d'accueil » dans la liste.",
    "Touchez « Ajouter » : l'icône apparaît sur votre téléphone.",
  ],
  android: [
    "Ouvrez le menu du navigateur (les trois points ou les trois traits).",
    "Choisissez « Installer l'application » ou « Ajouter à l'écran d'accueil ».",
    "Confirmez : l'icône apparaît sur votre téléphone.",
  ],
};

export function FenetreInstallation({ ref, preview }: { ref: RefObject<HTMLDialogElement | null>; preview: boolean }) {
  const type = useSyncExternalStore<Appareil>(sAbonner, appareil, () => "ordinateur");
  const inviteOrdinateur = useSyncExternalStore(sAbonner, () => invite !== null, () => false);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    if (type !== "ordinateur") return;
    let actif = true;
    void import("qrcode")
      .then((m) => m.default.toDataURL(`${window.location.origin}/espace-client`, { margin: 1, width: 400 }))
      .then((image) => actif && setQr(image))
      .catch(() => {}); // l'adresse écrite suffit
    return () => {
      actif = false;
    };
  }, [type]);

  const fermer = () => ref.current?.close();

  return (
    <dialog
      ref={ref}
      aria-labelledby="titre-installation"
      onClick={(e) => {
        if (e.target === e.currentTarget) fermer();
      }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-[18px] bg-background p-0 text-foreground backdrop:bg-navy-700/50"
    >
      <div className="flex flex-col gap-4 p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="titre-installation" className="text-lg font-bold">
            L&apos;application sur votre téléphone
          </h2>
          <button
            type="button"
            onClick={fermer}
            aria-label="Fermer"
            className="-mt-2 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-[12px] text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-foreground/40"
          >
            <X aria-hidden="true" className="size-5" />
          </button>
        </div>

        {type === "ordinateur" ? (
          <>
            <p className="text-sm text-muted-foreground">
              Scannez ce code avec l&apos;appareil photo de votre téléphone, connectez-vous, puis touchez de nouveau «
              Télécharger l&apos;application » dans le menu.
            </p>
            {qr && (
              // eslint-disable-next-line @next/next/no-img-element -- image fabriquée sur place
              <img src={qr} alt="QR code vers votre espace client" className="size-48 self-center rounded-[12px] bg-white p-2" />
            )}
            <p className="text-center text-sm font-semibold break-all">crm.makeyourcom.ch/espace-client</p>
            {inviteOrdinateur && !preview && (
              <button
                type="button"
                onClick={() => {
                  fermer();
                  void installer();
                }}
                className="min-h-11 rounded-[10px] border border-border px-4 text-sm font-semibold hover:bg-muted"
              >
                Installer aussi sur cet ordinateur
              </button>
            )}
          </>
        ) : (
          <>
            <ol className="flex flex-col gap-3">
              {ETAPES[type].map((etape, i) => (
                <li key={etape} className="flex gap-3 text-sm">
                  <span
                    aria-hidden="true"
                    className="flex size-6 shrink-0 items-center justify-center rounded-full bg-navy-700 text-xs font-bold text-white"
                  >
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{etape}</span>
                </li>
              ))}
            </ol>
            <p className="text-sm text-muted-foreground">
              À la première ouverture, votre e-mail et votre mot de passe peuvent être demandés une fois de plus.
            </p>
          </>
        )}
      </div>
    </dialog>
  );
}
