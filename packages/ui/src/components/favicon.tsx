import { Link, Meta } from "@solidjs/meta"
import favicon from "../assets/favicon/favicon.svg"
import faviconPng from "../assets/favicon/favicon-96x96.png"
import faviconIco from "../assets/favicon/favicon.ico"
import appleTouchIcon from "../assets/favicon/apple-touch-icon.png"

export const Favicon = () => {
  return (
    <>
      <Link rel="icon" type="image/svg+xml" href={favicon} />
      <Link rel="icon" type="image/png" href={faviconPng} sizes="96x96" />
      <Link rel="shortcut icon" href={faviconIco} />
      <Link rel="apple-touch-icon" sizes="180x180" href={appleTouchIcon} />
      <Link rel="manifest" href="/site.webmanifest" />
      <Meta name="apple-mobile-web-app-title" content="Yushi" />
    </>
  )
}
