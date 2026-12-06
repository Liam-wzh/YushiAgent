import { type ComponentProps } from "solid-js"
import mark from "../assets/favicon/favicon.svg"

export const Mark = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-mark"
      aria-hidden="true"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 1024 1024"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <image href={mark} width="1024" height="1024" />
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      aria-hidden="true"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 1024 1024"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <image href={mark} width="1024" height="1024" />
    </svg>
  )
}

export const Logo = (props: { class?: string }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 234 42"
      fill="none"
      aria-hidden="true"
      classList={{ [props.class ?? ""]: !!props.class }}
    >
      <image href={mark} x="96" width="42" height="42" />
    </svg>
  )
}
