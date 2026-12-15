import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  getToken,
  type AppCheck,
} from "firebase/app-check";
import { getFirestore } from "firebase/firestore";
import type { Point } from "../backend/match";
export type Listing = {
  id: string;
  name: string;
  role: "driver" | "passenger";
  location: google.maps.LatLngLiteral;
  destination: google.maps.LatLngLiteral;
  label: string;
  message: string;
  at: number;
  expires: number;
  seats?: number;
  meters: number;
  matched?: boolean;
};
export type Person = {
  invited?: boolean;
  rideId?: string;
  area?: { from: google.maps.LatLngLiteral; to: google.maps.LatLngLiteral };
  expires: number;
  meetingAt?: number;
  departAt?: number;
  id: string;
  name: string;
  state: string;
  from?: string;
  to?: string;
  meters: number;
  seconds: number;
  chat: boolean;
  meeting?: Point;
  proposal?: { point: Point; key: string; mine: boolean };
  car?: string;
  pin?: string;
  boarded?: boolean;
  seats?: number;
};
export type Ride = {
  post?: { duration: number; message: string; share: true };
  mapPath?: { from: Point; to: Point; via: Point[] };
  expires: number;
  listedUntil: number;
  departAt?: number;
  meetingAt?: number;
  waitUntil?: number;
  id: string;
  state: string;
  asDriver: boolean;
  from: string;
  to: string;
  people: Person[];
  at: number;
  seats: number;
};
export type Me = {
  guest?: boolean;
  join?: boolean;
  name?: string;
  phone?: string;
  admin?: boolean;
  seats?: number;
  car?: string;
  verified?: boolean;
  capacity?: number;
  rows?: Ride[];
};
export type Panel = {
  people: (Me & { id: string; disabled: boolean })[];
  rides: { id: string; driver: string; state: string }[];
  reports: { id: string; uid: string; target: string; value: string }[];
};
let check: AppCheck;
export function firebase() {
  const config = {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
  const site = process.env.NEXT_PUBLIC_RECAPTCHA_SITE_KEY;
  if (!site || !Object.values(config).every(Boolean))
    throw Error("Firebase тохиргоо дутуу байна.");
  const app = getApps()[0] ?? initializeApp(config);
  check ??= initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(site),
    isTokenAutoRefreshEnabled: true,
  });
  return { auth: getAuth(app), db: getFirestore(app) };
}
export async function send(
  action: string,
  data: object = {},
  signal?: AbortSignal,
) {
  const { auth } = firebase();
  await auth.authStateReady();
  const token = await auth.currentUser?.getIdToken();
  return fetch("/api", {
    signal,
    method: "POST",
    headers: {
      "X-Firebase-AppCheck": (await getToken(check)).token,
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...(data instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
    },
    body: data instanceof FormData ? data : JSON.stringify({ action, ...data }),
  });
}
export async function api<T = unknown>(
  action: string,
  data: object = {},
): Promise<T> {
  const resp = await send(action, data);
  const body = await resp.json();
  if (!resp.ok) throw Error(body.error);
  return body;
}
export const errorText = (e: unknown) =>
  e instanceof Error && /[А-Яа-яӨөҮү]/.test(e.message)
    ? e.message
    : "Холболт эсвэл оруулсан мэдээллээ шалгана уу.";
