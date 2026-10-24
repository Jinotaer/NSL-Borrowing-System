# LabTrack interactive bench

A self-contained, accessible 4:3 SVG scene for the NSL Borrowing System. Everything is
drawn as SVG geometry; there are no images, fonts embedded in the artwork, or live
inventory records.

## Files

- `LabTrackHero.tsx` — React wrapper, hover/focus tooltip, selection panel, keyboard
  navigation, reset, and the mobile object picker.
- `LabTrackHero.css` — scoped layout, focus, tooltip, panel, touch, and reduced-motion
  styles.
- `labTrackObjects.ts` — the 12 demonstration objects and their copy.
- `../../assets/labtrack-hero.svg` — the finished inline artwork. Its internal ids are
  namespaced per component instance at runtime.

## Preview

Run the client dev server and open `/illustration`:

```powershell
cd client
npm run dev
# http://localhost:5173/illustration
```

The route is added only when `import.meta.env.DEV` is true, so this page and the raw SVG
are excluded from the production build.

## Use

```tsx
import { LabTrackHero } from '../components/illustration/LabTrackHero';

export function Example() {
  return <LabTrackHero />;
}
```

`initialSelectedId` is optional and accepts any id from `labTrackObjects.ts`. Leave it
unset for the "Explore the workbench" state.

The component renders its own bordered card. Give it a wide column (roughly 720px or
more) for the most comfortable labels and panel copy. Below 640px, or on a coarse
pointer, it switches to a native object picker and uses the detail panel instead of a
floating tooltip.

## Login integration

`AuthLayout` and `LoginPage` are intentionally untouched in this deliverable. When the
login placement is approved, choose one of these approaches:

1. **Best fit — a login-only slot in the shared auth frame.** Add an optional
   `visual?: ReactNode` prop to `AuthLayout`, render it in the left column in place of
   the existing static mark, and give the `/login` route its own `AuthLayout` instance.
   Keep `/register` and `/setup` on the default visual:

   ```tsx
   // AuthLayout.tsx, illustrative only
   type AuthLayoutProps = { visual?: ReactNode };
   // left column:
   {visual ?? <ExistingStaticVisual />}
   ```

   ```tsx
   // routes.tsx, illustrative only
   {
     element: <AuthLayout />,
     children: [registerRoute, setupRoute],
   },
   {
     element: <AuthLayout visual={<LabTrackHero />} />,
     children: [loginRoute],
   },
   ```

2. **No layout change — render inside the login card.** Place `<LabTrackHero />` above
   the form in `LoginPage`. This is simpler but constrained by the card width.

Do not place the hero inside the login `<form>`; keep it as a sibling so its object
buttons and reset control cannot participate in form submission.

The preview route is dev-only, but mounting the hero on `/login` will include the raw
SVG in that route's bundle. If login payload size matters, lazy-load the component at
that boundary.

## Interaction

- Hover or focus an object to show its name and type in a tooltip.
- Click, `Enter`, or `Space` selects it and updates the panel with name, type, and a
  short description.
- `Tab` moves through the 12 object buttons; the arrow keys move between objects;
  `Shift+Tab` follows the normal reverse tab order.
- `Escape` clears the selection. The Reset selection button does the same.
- On touch, the floating tooltip is suppressed and the object picker plus detail panel
  provide the target size and discoverability.

The SVG groups expose `role="button"`, `aria-pressed`, `aria-controls`, and a full
accessible label. Internal focus-visible outlines, reduced-motion handling, and a
screen-reader-only instruction paragraph are included. The scene copy is demonstration
data only.
