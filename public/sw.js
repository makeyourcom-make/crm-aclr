/*
 * Service worker — CRM Make Your Com (PWA).
 *
 * Politique VOLONTAIREMENT CONSERVATRICE : on ne met JAMAIS en cache les
 * réponses authentifiées (API, pages dynamiques) — évite toute fuite de
 * données entre sessions et tout affichage périmé. Seuls les assets statiques
 * immuables (chunks Next, icônes) sont cachés. Une page « hors ligne » minimale
 * sert de secours pour les navigations sans réseau.
 */
const STATIC_CACHE = "myc-static-v1";
const STATIC_ASSETS = [
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll(STATIC_ASSETS))
      .catch(() => {}),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== STATIC_CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/* ─── Web Push : notifications d'emails ─────────────────────────────────
 * Le serveur envoie { title, body, url, tag }. On affiche la notification
 * (obligatoire : userVisibleOnly) ; le clic ouvre/active l'onglet CRM.
 */
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Make Your Com", body: event.data ? event.data.text() : "" };
  }
  const title = payload.title || "Make Your Com";
  const hasEmail = !!(payload.emailId || payload.threadId);
  const options = {
    body: payload.body || "",
    icon: "/icons/notif-icon.png",
    badge: "/icons/notif-badge.png",
    tag: payload.tag || undefined,
    data: {
      url: payload.url || "/emails",
      emailId: payload.emailId || null,
      threadId: payload.threadId || null,
    },
    renotify: !!payload.tag,
    // Boutons d'action (Android). iOS les ignore sans casser la notif.
    actions: hasEmail
      ? [
          { action: "trash", title: "🗑️ Supprimer" },
          { action: "spam", title: "🚫 Spam" },
        ]
      : [],
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  const data = event.notification.data || {};
  const action = event.action;

  // --- Actions rapides (Supprimer / Spam) : on N'OUVRE PAS l'app. ---
  if (action === "trash" || action === "spam") {
    event.notification.close();
    event.waitUntil(
      fetch("/api/push/action", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          emailId: data.emailId,
          threadId: data.threadId,
          action,
        }),
      })
        .then((res) => {
          if (res.ok) {
            // Petit accusé visuel, auto-disparait.
            return self.registration.showNotification(
              action === "spam" ? "Classé en spam 🚫" : "Supprimé 🗑️",
              {
                body: "Traité depuis la notification.",
                icon: "/icons/notif-icon.png",
                badge: "/icons/notif-badge.png",
                tag: (data.threadId ? `thread-${data.threadId}` : "push") + "-done",
                silent: true,
              },
            );
          }
          // Échec (session expirée, etc.) : on ouvre l'app pour le faire à la main.
          return self.clients.openWindow
            ? self.clients.openWindow(data.url || "/emails")
            : undefined;
        })
        .catch(() => {
          return self.clients.openWindow
            ? self.clients.openWindow(data.url || "/emails")
            : undefined;
        }),
    );
    return;
  }

  // --- Clic normal : ouvrir / focus le CRM sur l'email. ---
  event.notification.close();
  const target = data.url || "/emails";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.includes(self.location.origin) && "focus" in client) {
          client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(target);
    }),
  );
});

const OFFLINE_HTML =
  '<!doctype html><html lang="fr"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<title>Hors ligne</title></head>" +
  '<body style="margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#0E1936;color:#fff;font-family:system-ui,-apple-system,sans-serif;text-align:center">' +
  '<div><div style="font-size:22px;font-weight:700;letter-spacing:.02em">Make Your Com</div>' +
  '<p style="opacity:.8;max-width:280px;line-height:1.5">Pas de connexion Internet. Reconnecte-toi pour accéder au CRM.</p></div>' +
  "</body></html>";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  // Assets statiques immuables → cache-first.
  if (
    url.pathname.startsWith("/_next/static") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/brand/") ||
    url.pathname === "/manifest.webmanifest"
  ) {
    event.respondWith(
      caches.match(req).then(
        (cached) =>
          cached ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
    return;
  }

  // Navigations (pages) → réseau d'abord, secours hors-ligne.
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req).catch(
        () =>
          new Response(OFFLINE_HTML, {
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }),
      ),
    );
    return;
  }

  // Tout le reste (API, données dynamiques) → réseau uniquement, jamais caché.
});
