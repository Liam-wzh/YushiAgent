import { Logo, Mark, Splash } from "./logo"

const docs = `### Overview
Use Mark for compact spaces, Logo for wide layouts, and Splash for startup screens.

### API
- \`Mark\`, \`Splash\`, and \`Logo\` accept a CSS class for sizing. \`Splash\` and \`Mark\` also accept a ref.

### Variants and states
- Multiple logo variants for different contexts.

### Behavior
- Pure SVG rendering.

### Accessibility
- Provide title/aria-label when logos convey meaning.

### Theming/tokens
- Uses the same grayscale artwork in both themes.

`

export default {
  title: "UI/Logo",
  id: "components-logo",
  component: Logo,
  tags: ["autodocs"],
  parameters: {
    docs: {
      description: {
        component: docs,
      },
    },
  },
}

export const Basic = {
  render: () => (
    <div style={{ display: "grid", gap: "16px", "align-items": "start" }}>
      <div>
        <div style={{ color: "var(--text-weak)", "font-size": "12px" }}>Mark</div>
        <Mark />
      </div>
      <div>
        <div style={{ color: "var(--text-weak)", "font-size": "12px" }}>Splash</div>
        <Splash class="size-20" />
      </div>
      <div>
        <div style={{ color: "var(--text-weak)", "font-size": "12px" }}>Logo</div>
        <Logo class="w-[200px]" />
      </div>
    </div>
  ),
}

export const CompactMark = { render: () => <Mark /> }

export const SplashMark = { render: () => <Splash class="size-20" /> }

export const Wordmark = { render: () => <Logo class="w-[200px]" /> }
