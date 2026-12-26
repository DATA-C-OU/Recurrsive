# `ux.image-without-alt`

## TypeScript

As found, in `src/Product.tsx`:

```tsx
export const Product = ({ name, photo }: { name: string; photo: string }) => (
  <figure><img src={photo} /><figcaption>{name}</figcaption></figure>
);
```

As advised:

```tsx
export const Product = ({ name, photo }: { name: string; photo: string }) => (
  <figure><img src={photo} alt={`${name}, seen from the front`} /><figcaption>{name}</figcaption></figure>
);
```
