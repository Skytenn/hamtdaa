import "@fontsource-variable/noto-sans/index.css";
import "../frontend/style.css";
export const metadata = {
  title: "Хамтдаа",
  description: "Нэг чиглэл. Нэг зам. Хамтдаа.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/logo.svg", apple: "/192.png" },
};
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#18181B",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn">
      <body>{children}</body>
    </html>
  );
}
