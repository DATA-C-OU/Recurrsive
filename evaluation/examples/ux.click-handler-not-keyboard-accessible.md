# `ux.click-handler-not-keyboard-accessible`

## TypeScript

As found, in `src/Menu.tsx`:

```tsx
export const Menu = ({ open }: { open: () => void }) => <div className="menu" onClick={open}>Menu</div>;
```

As advised:

```tsx
export const Menu = ({ open }: { open: () => void }) => <button type="button" className="menu" onClick={open}>Menu</button>;
```
