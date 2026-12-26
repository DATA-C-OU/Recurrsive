# `ux.anchor-without-href`

## TypeScript

As found, in `src/Footer.tsx`:

```tsx
export const Footer = ({ showTerms }: { showTerms: () => void }) => <footer><a onClick={showTerms}>Terms</a></footer>;
```

As advised:

```tsx
export const Footer = ({ showTerms }: { showTerms: () => void }) => <footer><button type="button" onClick={showTerms}>Terms</button></footer>;
```
