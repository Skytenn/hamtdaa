import { useState, useRef, useEffect } from "react";
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  linkWithPhoneNumber,
  type ConfirmationResult,
} from "firebase/auth";
import { api, firebase, type Me, type Panel, errorText } from "./api";
import { Button } from "./Button";
export function Login({
  join,
  done,
  link,
}: {
  join?: boolean;
  done: () => void;
  link?: boolean;
}) {
  const [sms, set] = useState<ConfirmationResult>(),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const verifier = useRef<RecaptchaVerifier | null>(null);
  useEffect(() => () => verifier.current?.clear(), []);
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        wait(true);
        fail("");
        const value = String(new FormData(e.currentTarget).get("value")).trim();
        try {
          if (join) {
            await api("join", { value, consent: true });
            done();
          } else if (sms) {
            const credential = await sms.confirm(value);
            await credential.user.getIdToken(true);
            done();
          } else {
            const { auth } = firebase();
            verifier.current?.clear();
            verifier.current = new RecaptchaVerifier(auth, "captcha", {
              size: "invisible",
            });
            set(
              link && auth.currentUser?.isAnonymous
                ? await linkWithPhoneNumber(
                    auth.currentUser,
                    "+976" + value,
                    verifier.current,
                  )
                : await signInWithPhoneNumber(
                    auth,
                    "+976" + value,
                    verifier.current,
                  ),
            );
          }
        } catch (e) {
          fail(errorText(e));
        } finally {
          wait(false);
        }
      }}
    >
      <h2>
        {join ? "Танилцъя" : sms ? "Баталгаажуулах код" : "Утасны дугаар"}
      </h2>
      {join ? (
        <>
          <input
            name="value"
            required
            minLength={2}
            maxLength={40}
            placeholder="Таны нэр"
          />
          <details>
            <summary>Үйлчилгээний нөхцөл</summary>Үнэн зөв мэдээлэл оруулна.
            Зөвхөн зогссон үедээ утсаа ашиглана. Чиглэл тааруулахад байршлыг
            ашиглаж, зөвшөөрсний дараа уулзах цэгийг нөгөө талд харуулна.
            Жолоочийн баримтыг админ шалгана. Зорчилтын бүртгэл болон гомдол
            данс устгасны дараа хадгалагдана.
          </details>
          <label>
            <input required type="checkbox" /> Би 18 нас хүрсэн, нөхцөлийг
            зөвшөөрч байна.
          </label>
        </>
      ) : (
        <div className="flex items-center gap-3" key={sms ? "otp" : "phone"}>
          {!sms && "+976"}
          <input
            name="value"
            autoComplete={sms ? "one-time-code" : "tel-national"}
            required
            inputMode="numeric"
            pattern={sms ? "[0-9]{6}" : "[0-9]{8}"}
            maxLength={sms ? 6 : 8}
            placeholder={sms ? "6 оронтой код" : "8 оронтой дугаар"}
          />
        </div>
      )}
      <div id="captcha" />
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy}>
        {busy
          ? "Түр хүлээнэ үү…"
          : join
            ? "Үргэлжлүүлэх"
            : sms
              ? "Батлах"
              : "Код авах"}
      </Button>
      {sms && !join && (
        <Button
          variant="secondary"
          type="button"
          onClick={() => set(undefined)}
        >
          Дугаар солих
        </Button>
      )}
    </form>
  );
}
export function RegisterCar({ submit }: { submit: (f: FormData) => void }) {
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      <h2>Жолоочийн бүртгэл</h2>
      {Object.entries({
        plate: "Улсын дугаар",
        brand: "Марк",
        model: "Загвар",
        color: "Өнгө",
      }).map(([key, label]) => (
        <input
          required
          minLength={2}
          maxLength={32}
          key={key}
          name={key}
          placeholder={label}
        />
      ))}
      <label>
        Жолоочтой нийлсэн суудлын тоо
        <input required name="capacity" type="number" min={2} max={9} />
      </label>
      <small>Зураг тус бүр 4 МБ хүртэл</small>
      {["license", "certificate"].map((k, i) => (
        <label key={k}>
          {i ? "Машины гэрчилгээ" : "Жолооны үнэмлэх"}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required
            name={k}
          />
        </label>
      ))}
      <Button>Шалгуулах</Button>
    </form>
  );
}
export function Admin({ me }: { me: Me }) {
  const [data, set] = useState<Panel>(),
    [docs, view] = useState<{ id: string; images: string[] }>(),
    [err, fail] = useState("");
  async function run(a = "admin", id?: string, value?: string) {
    try {
      fail("");
      if (a === "docs" && id) {
        view({ id, images: await api<string[]>(a, { id }) });
        return;
      }
      if (a !== "admin") await api(a, { id, value });
      set(await api<Panel>("admin"));
    } catch (e) {
      fail(errorText(e));
    }
  }
  useEffect(() => {
    if (me.admin) void run();
  }, [me.admin]);
  if (!me.admin) return <p>Админы эрх шаардлагатай.</p>;
  return (
    <div className="stack">
      <h2>Хэрэглэгчид</h2>
      {err && <p role="alert">{err}</p>}
      {data?.people.map((x) => (
        <section className="stack" key={x.id}>
          <b>{x.name}</b>
          <small>{x.id}</small>
          {x.car && (
            <>
              {x.car} · {x.capacity} суудал
              <Button variant="secondary" onClick={() => run("docs", x.id)}>
                Баримт үзэх
              </Button>
              {docs?.id === x.id && (
                <>
                  {docs.images.map((src, i) => (
                    <object
                      key={i}
                      data={src}
                      type="image/jpeg"
                      className="w-full"
                      aria-label={i ? "Гэрчилгээ" : "Үнэмлэх"}
                    />
                  ))}
                  {!x.verified && (
                    <Button onClick={() => run("verify", x.id)}>Батлах</Button>
                  )}
                </>
              )}
              {x.verified && "Баталгаажсан"}
            </>
          )}
          <Button
            variant="secondary"
            onClick={() => run("restrict", x.id, x.disabled ? "no" : "yes")}
          >
            {x.disabled ? "Эрх сэргээх" : "Эрх хязгаарлах"}
          </Button>
        </section>
      ))}
      <h2>Гомдол</h2>
      {data?.reports.map((x) => (
        <p key={x.id}>
          {x.uid} → {x.target} · {x.value}
        </p>
      ))}
      <h2>Зорчилт</h2>
      {data?.rides.map((x) => (
        <p key={x.id}>
          {x.driver} · {x.state}
        </p>
      ))}
    </div>
  );
}
