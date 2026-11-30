"use client";

/**
 * Activation des notifications push (emails) sur l'appareil courant.
 * Push = PAR APPAREIL : chacun active sur son iPhone / Samsung / PC.
 * Sur iOS, le push n'est possible QUE si l'app est installée à l'écran
 * d'accueil (PWA) — on le détecte et on guide l'utilisateur.
 */
import { Bell, BellOff, BellRing, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    // iOS Safari
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent);
}

/** Garde-fou : une promesse qui ne se résout jamais ne doit pas figer le bouton. */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`délai dépassé (${label})`)), ms),
    ),
  ]);
}

type State = "loading" | "unsupported" | "ios-needs-install" | "off" | "on";

export function PushToggle() {
  const [state, setState] = useState<State>("loading");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const supported =
        "serviceWorker" in navigator &&
        "PushManager" in window &&
        "Notification" in window;
      if (!supported) {
        // iOS < 16.4 ou navigateur sans push : si iOS non installé, on guide.
        setState(isIOS() && !isStandalone() ? "ios-needs-install" : "unsupported");
        return;
      }
      if (isIOS() && !isStandalone()) {
        setState("ios-needs-install");
        return;
      }
      try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        setState(sub && Notification.permission === "granted" ? "on" : "off");
      } catch {
        setState("off");
      }
    })();
  }, []);

  const activer = async () => {
    setBusy(true);
    try {
      const vapid = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
      if (!vapid) {
        toast.error("Clé push manquante côté serveur (VAPID). Préviens l'admin.");
        return;
      }

      // 1) Autorisation navigateur (peut rester « default » si la popup est fermée).
      const perm = await withTimeout(
        Notification.requestPermission(),
        30_000,
        "autorisation",
      );
      if (perm === "denied") {
        toast.error("Notifications bloquées. Autorise-les dans les réglages du navigateur/téléphone pour ce site.");
        return;
      }
      if (perm !== "granted") {
        toast.error("Autorisation non accordée. Relance et touche « Autoriser ».");
        return;
      }

      // 2) Service worker prêt.
      const reg = await withTimeout(navigator.serviceWorker.ready, 15_000, "service worker");

      // 3) Abonnement push (le point qui bloque le plus souvent).
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await withTimeout(
          reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapid) as unknown as BufferSource,
          }),
          20_000,
          "abonnement push",
        );
      }

      // 4) Enregistrement serveur.
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: sub.toJSON(), userAgent: navigator.userAgent }),
      });
      if (!res.ok) throw new Error(`serveur ${res.status}`);
      setState("on");
      toast.success("Notifications activées sur cet appareil.");
    } catch (e) {
      console.error("[push] activation", e);
      const msg = e instanceof Error ? e.message : String(e);
      toast.error(`Échec activation : ${msg}`);
    } finally {
      setBusy(false);
    }
  };

  const desactiver = async () => {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setState("off");
      toast.success("Notifications désactivées sur cet appareil.");
    } finally {
      setBusy(false);
    }
  };

  const tester = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean };
      if (j.ok) toast.success("Notification de test envoyée 📲");
      else toast.error("Aucun appareil joignable. Réactive les notifications.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-info-50 text-info-700">
          {state === "on" ? <BellRing className="size-5" /> : <Bell className="size-5" />}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-extrabold">Notifications d&apos;emails (push)</p>
          <p className="text-xs text-muted-foreground">
            Recevez une notification sur cet appareil à chaque nouvel email (expéditeur,
            objet et aperçu). À activer sur chaque téléphone / ordinateur.
          </p>
        </div>
      </div>

      {state === "loading" && (
        <p className="text-xs text-muted-foreground">
          <Loader2 className="mr-1 inline size-3.5 animate-spin" /> Vérification…
        </p>
      )}

      {state === "ios-needs-install" && (
        <p className="rounded-[12px] bg-gold-50 px-3 py-2 text-xs font-semibold text-gold-700">
          Sur iPhone, ajoute d&apos;abord le CRM à l&apos;écran d&apos;accueil : bouton{" "}
          <strong>Partager</strong> → <strong>Sur l&apos;écran d&apos;accueil</strong>, puis
          ouvre l&apos;app depuis l&apos;icône et reviens ici pour activer.
        </p>
      )}

      {state === "unsupported" && (
        <p className="rounded-[12px] bg-navy-50 px-3 py-2 text-xs text-muted-foreground">
          Les notifications push ne sont pas disponibles sur ce navigateur.
        </p>
      )}

      {state === "off" && (
        <div>
          <Button onClick={activer} disabled={busy} size="sm">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Bell className="size-4" />}
            Activer sur cet appareil
          </Button>
        </div>
      )}

      {state === "on" && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={tester} disabled={busy} size="sm" variant="outline">
            <BellRing className="size-4" /> Envoyer un test
          </Button>
          <Button
            onClick={desactiver}
            disabled={busy}
            size="sm"
            variant="ghost"
            className="text-alert-700 hover:bg-alert-50 hover:text-alert-700"
          >
            <BellOff className="size-4" /> Désactiver ici
          </Button>
        </div>
      )}
    </div>
  );
}
