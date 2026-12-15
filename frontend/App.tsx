"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { onAuthStateChanged, signOut, signInAnonymously } from "firebase/auth";
import { Home, Route, UserRound, Sun, Moon, Monitor, X } from "lucide-react";
import Image from "next/image";
import { Discovery } from "./Discovery";
import { locationName } from "./Map";
import { Admin, Login, RegisterCar } from "./Account";
import { Sheet, type SheetState } from "./Sheet";
import { Trips } from "./Rides";
import { Button } from "./Button";
import { firebase, api, errorText, type Me } from "./api";
import type { Point } from "../backend/match";
const nav = ["Нүүр", "Зорчилт", "Профайл"];
export default function App({ admin = false }: { admin?: boolean }) {
  const [tab, page] = useState(0),
    [from, start] = useState<Point>(),
    [, hint] = useState(""),
    [theme, color] = useState("system"),
    [me, profile] = useState<Me>({}),
    [login, ask] = useState(admin),
    [register, car] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [notice, say] = useState("");
  const [sheet, setSheet] = useState<SheetState>("default");
  const [clock, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const pending = useRef<{ action: string; data: object } | null>(null);
  const [current, locate] = useState<Point>();
  const [address, rename] = useState("");
  const attempt = useRef(0);
  const gps = useCallback(() => {
    const id = ++attempt.current;
    rename("");
    if (!navigator.geolocation) {
      hint("Эхлэх газраа оруулна уу.");
      return;
    }
    hint("Байршил тодорхойлж байна…");
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (attempt.current !== id) return;
        const point = {
          lat: p.coords.latitude,
          lng: p.coords.longitude,
          label: "Миний байршил",
        };
        locate(point);
        start(point);
        hint("");
        void locationName({ lat: point.lat, lng: point.lng })
          .then((name) => {
            if (attempt.current === id) rename(name);
          })
          .catch(() => {
            if (attempt.current === id) rename("");
          });
      },
      () =>
        attempt.current === id &&
        hint("GPS боломжгүй. Эхлэх газраа оруулна уу."),
      { timeout: 10000, enableHighAccuracy: true },
    );
  }, []);
  function changeTheme(t: string) {
    color(t);
    localStorage.setItem("theme", t);
    document.documentElement.dataset.theme = t;
  }
  useEffect(() => {
    changeTheme(localStorage.getItem("theme") || "system");
    if (!admin) gps();
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production")
      navigator.serviceWorker
        .register("/sw.js")
        .catch(() => fail("Офлайн горим идэвхжсэнгүй."));
  }, [gps, admin]);
  const refresh = useCallback(async () => {
    const auth = firebase().auth,
      uid = auth.currentUser?.uid;
    if (!uid) return;
    const data = await api<Me>("me");
    if (auth.currentUser?.uid === uid) {
      profile(data);
      if (data.join) ask(true);
      else if (!data.guest) ask(false);
    }
  }, []);
  useEffect(() => {
    try {
      return onAuthStateChanged(firebase().auth, (user) => {
        if (user) {
          profile({});
          refresh().catch((e) => {
            fail(errorText(e));
            pending.current = null;
            if (!user.isAnonymous) void signOut(firebase().auth);
          });
        } else {
          profile({});
        }
      });
    } catch {
      if (admin) fail("Firebase тохиргоо дутуу байна.");
    }
  }, [refresh, admin]);
  useEffect(() => {
    if (!me.name || admin) return;
    const t = setInterval(
      () => {
        if (!document.hidden) refresh().catch((e) => fail(errorText(e)));
      },
      tab === 1 ? 6000 : 25000,
    );
    return () => clearInterval(t);
  }, [me.name, tab, admin, refresh]);
  const act = useCallback(
    async (action: string, data: object = {}) => {
      if (
        (!me.name && action !== "request") ||
        (me.guest && ["connect", "publish"].includes(action))
      ) {
        pending.current = { action, data };
        ask(true);
        return;
      }
      if (
        action === "connect" &&
        "role" in data &&
        data.role === "passenger" &&
        !me.verified
      ) {
        if (!me.car) car(true);
        else fail("Жолоочийн мэдээллийг шалгаж байна.");
        return;
      }
      if (action === "publish" && !me.verified) {
        if (!me.car) car(true);
        else fail("Жолоочийн мэдээллийг шалгаж байна.");
        return;
      }
      wait(true);
      fail("");
      say("");
      try {
        if (action === "request" && !me.name) {
          const auth = firebase().auth;
          await auth.authStateReady();
          if (!auth.currentUser) await signInAnonymously(auth);
        }
        if (action === "delete" && !me.guest) {
          const auth = firebase().auth;
          const last = auth.currentUser?.metadata.lastSignInTime;
          if (!last || Date.now() - Date.parse(last) > 285000) {
            await signOut(auth);
            ask(true);
            say("Устгахын өмнө дахин нэвтэрч, устгах үйлдлээ батална уу.");
            return;
          }
        }
        await api(action, data);
        if (action === "delete") {
          await signOut(firebase().auth);
          page(0);
          return;
        }
        await refresh();
        if (action === "car") {
          car(false);
          page(2);
        } else if (action === "hideUser" || action === "flagPost") {
          say(action === "hideUser" ? "Блоклосон." : "Гомдол бүртгэгдлээ.");
        } else if (action === "report" || action === "block")
          say(action === "report" ? "Гомдол бүртгэгдлээ." : "Блоклосон.");
        else {
          if (tab !== 1) setSheet("default");
          page(1);
        }
      } catch (e) {
        fail(errorText(e));
      } finally {
        wait(false);
      }
    },
    [me, refresh, tab],
  );
  useEffect(() => {
    if (me.name && !me.guest && pending.current) {
      const x = pending.current;
      pending.current = null;
      void act(x.action, x.data);
    }
  }, [me, act]);
  function navigate(i: number) {
    page(i);
    setSheet("default");
    car(false);
    ask(false);
    pending.current = null;
    fail("");
    say("");
  }
  const home = !tab && !login && !register && !admin;
  const trips = tab === 1 && !login && !register && !admin;
  const mapScreen = home || trips;
  return (
    <div className={mapScreen ? "shell map-home" : "shell"}>
      <header>
        <div className="brand">
          <Image src="/logo.svg" alt="" width={42} height={42} unoptimized />
          Хамтдаа
        </div>
        {admin ? (
          <Link href="/">Нүүр</Link>
        ) : (
          <nav>
            {nav.map((name, i) => {
              const Icon = [Home, Route, UserRound][i];
              return (
                <button
                  key={name}
                  aria-current={tab === i ? "page" : undefined}
                  onClick={() => navigate(i)}
                >
                  <Icon size={21} />
                  {name}
                </button>
              );
            })}
          </nav>
        )}
      </header>
      <main
        className={trips ? "home trips" : home ? "home discovery" : ""}
        data-sheet={sheet}
      >
        {home ? (
          <Discovery
            from={from}
            current={current}
            address={address}
            gps={gps}
            setFrom={(p) => {
              attempt.current++;
              start(p);
            }}
            me={me}
            now={clock}
            act={act}
            state={sheet}
            change={setSheet}
            busy={busy}
            error={error}
            notice={notice}
            clear={() => {
              say("");
              fail("");
            }}
            trips={() => navigate(1)}
          />
        ) : trips ? (
          <Trips
            rows={me.rows ?? []}
            now={clock}
            current={current}
            gps={gps}
            state={sheet}
            change={setSheet}
            act={act}
            busy={busy}
            error={error}
            notice={notice}
            home={() => navigate(0)}
            login={!me.name ? () => ask(true) : undefined}
          />
        ) : (
          <Sheet enabled={home} state={sheet} change={setSheet} busy={busy}>
            {(login || register) && !admin && (
              <button
                className="self-end"
                aria-label="Хаах"
                onClick={() => navigate(tab)}
              >
                <X />
              </button>
            )}
            {error && <p role="alert">{error}</p>}
            {notice && <p role="status">{notice}</p>}
            {login ? (
              <Login
                join={me.join}
                link={!!me.guest}
                done={() => refresh().catch((e) => fail(errorText(e)))}
              />
            ) : admin ? (
              <Admin me={me} />
            ) : register ? (
              <RegisterCar submit={(f) => act("car", f)} />
            ) : (
              <>
                <h1>{nav[tab]}</h1>
                {tab === 2 && (
                  <>
                    <h3>Харагдах горим</h3>
                    <div className="switch">
                      {["system", "light", "dark"].map((x, i) => {
                        const Icon = [Monitor, Sun, Moon][i];
                        return (
                          <button
                            key={x}
                            aria-pressed={theme === x}
                            onClick={() => changeTheme(x)}
                          >
                            <Icon size={18} />
                            {["Систем", "Цайвар", "Бараан"][i]}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
                {!me.name ? (
                  <>
                    <p>Зочиноор шууд зорчих боломжтой.</p>
                    <Button onClick={() => navigate(0)}>Чиглэл хайх</Button>
                    <Button variant="secondary" onClick={() => ask(true)}>
                      Нэвтрэх
                    </Button>
                  </>
                ) : (
                  <>
                    <b>{me.name}</b>
                    {me.phone}
                    {me.guest ? (
                      <small>
                        Зочны түүх зөвхөн энэ хөтчөөс харагдана. Жолоочоор
                        ашиглахад утсаар нэвтэрнэ.
                      </small>
                    ) : me.car ? (
                      <section>
                        {me.car}
                        <p>{me.verified ? "Баталгаажсан" : "Шалгаж байна"}</p>
                      </section>
                    ) : (
                      <Button variant="secondary" onClick={() => car(true)}>
                        Жолоочоор бүртгүүлэх
                      </Button>
                    )}
                    <Button variant="secondary" onClick={() => navigate(1)}>
                      Зорчилтын түүх
                    </Button>
                    {me.admin && <Link href="/admin">Удирдлага</Link>}
                    {!me.guest && (
                      <Button
                        variant="secondary"
                        onClick={() => signOut(firebase().auth)}
                      >
                        Гарах
                      </Button>
                    )}
                    {me.guest && (
                      <Button
                        variant="secondary"
                        disabled={me.rows?.some((r) =>
                          ["open", "accepted", "pending", "started"].includes(
                            r.state,
                          ),
                        )}
                        onClick={() => {
                          if (
                            confirm(
                              "Нэвтэрвэл зочны түүхэд дахин хандах боломжгүй. Үргэлжлүүлэх үү?",
                            )
                          )
                            ask(true);
                        }}
                      >
                        Утсаар нэвтрэх
                      </Button>
                    )}
                    <Button
                      variant="destructive"
                      onClick={() =>
                        confirm("Бүртгэлээ бүрмөсөн устгах уу?") &&
                        act("delete")
                      }
                    >
                      {me.guest ? "Зочны эрх устгах" : "Бүртгэл устгах"}
                    </Button>
                  </>
                )}
              </>
            )}
            {busy && <small>Түр хүлээнэ үү…</small>}
          </Sheet>
        )}
      </main>
    </div>
  );
}
