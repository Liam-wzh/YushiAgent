import { createUniqueId, Show, type ComponentProps } from "solid-js"
import mark from "../../assets/favicon/favicon.svg"

export function Wordmark(
  props: Pick<ComponentProps<"svg">, "class"> & { fade?: boolean; muted?: boolean; outline?: boolean },
) {
  const mask = createUniqueId()
  const maskGradient = createUniqueId()

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 720 129"
      fill="none"
      aria-hidden="true"
      classList={{
        [props.class ?? ""]: !!props.class,
        "overflow-visible [&_path]:[vector-effect:non-scaling-stroke]": props.outline,
      }}
    >
      <g opacity={props.muted === false ? 1 : 0.6} class="[[data-color-scheme=dark]_&]:opacity-100">
        <g mask={props.fade === false ? undefined : `url(#${mask})`}>
          <Show when={props.outline} fallback={<image href={mark} x="295.5" width="129" height="129" />}>
            <g transform="translate(295.5 0) scale(0.1259765625)" stroke="currentColor" stroke-width="1">
              <path
                pathLength="1"
                d="M166 0H858A166 166 0 0 1 1024 166V858A166 166 0 0 1 858 1024H166A166 166 0 0 1 0 858V166A166 166 0 0 1 166 0Z"
              />
              <path pathLength="1" d="M689 228A335 335 0 1 0 812 360L754 414A260 260 0 1 1 638 283Z" />
              <path pathLength="1" d="M300 320L512 531L719 326M512 531V809" stroke-linejoin="round" />
              <path pathLength="1" d="M806 261A29 29 0 1 1 748 261A29 29 0 1 1 806 261Z" />
            </g>
          </Show>
        </g>
      </g>
      <defs>
        <mask id={mask} style="mask-type:alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="720" height="129">
          <rect width="720" height="129" fill={`url(#${maskGradient})`} />
        </mask>
        <linearGradient id={maskGradient} x1="360" y1="68" x2="360" y2="129" gradientUnits="userSpaceOnUse">
          <stop stop-color="white" stop-opacity="0.7" />
          <stop offset="1" stop-color="white" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
  )
}
