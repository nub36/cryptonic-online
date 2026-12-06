import { apiGet, apiPost } from "./api";

export function isPushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function getPushPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) {
    bytes[index] = raw.charCodeAt(index);
  }
  return bytes;
}

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration> {
  if (!isPushSupported()) throw new Error("Push-уведомления не поддерживаются этим браузером");
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
}

export async function getPushSubscription(): Promise<PushSubscriptionJSON | null> {
  if (!isPushSupported()) return null;
  const registration = await registerPushServiceWorker();
  const subscription = await registration.pushManager.getSubscription();
  return subscription?.toJSON() ?? null;
}

export async function enablePushNotifications(): Promise<PushSubscriptionJSON> {
  if (!isPushSupported()) throw new Error("Push-уведомления не поддерживаются этим браузером");
  const currentPermission = getPushPermission();
  if (currentPermission === "denied") {
    throw new Error("Уведомления заблокированы. Разрешите их в настройках сайта: 🔒 → Уведомления → Разрешить.");
  }
  const permission = currentPermission === "granted" ? "granted" : await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("Разрешение на уведомления не выдано. Выберите «Разрешить» в запросе браузера.");
  }

  const registration = await registerPushServiceWorker();
  const existing = await registration.pushManager.getSubscription();
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(
        (await apiGet<{ publicKey: string }>("/api/push/vapid-public-key")).publicKey
      )
    }));
  const serialized = subscription.toJSON();
  await apiPost("/api/push/subscribe", serialized);
  return serialized;
}

export async function disablePushNotifications(): Promise<void> {
  if (!isPushSupported()) return;
  const registration = await registerPushServiceWorker();
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) return;
  await apiPost("/api/push/unsubscribe", { endpoint: subscription.endpoint });
  await subscription.unsubscribe();
}
